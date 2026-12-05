// Regras da loja que misturam banco + Discord (entrega, avisos, cards publicados)

const axios = require('axios');
const db = require('./db');
const ui = require('./ui');
const pixlib = require('./pix');
const keys = require('./keys');
const anuncios = require('./anuncios');
const videos = require('./videos');
const { ownerIds, brl, cortar, inicioDoDia, inicioDoMes } = require('./config');

// ---------- Pix ----------

// Pix configurado no painel (ou, como reserva, nas variáveis PIX_KEY/PIX_NOME/PIX_CIDADE)
function getPix() {
  const c = db.getConfig();
  if (c.pix && c.pix.chave) return c.pix;
  if (process.env.PIX_KEY && process.env.PIX_NOME && process.env.PIX_CIDADE) {
    return { chave: process.env.PIX_KEY, nome: process.env.PIX_NOME, cidade: process.env.PIX_CIDADE, qr: process.env.PIX_QR_URL };
  }
  return null;
}

function codigoPix(pedido) {
  const p = getPix();
  if (!p) return null;
  return pixlib.gerarPayload({ chave: p.chave, nome: p.nome, cidade: p.cidade, valor: pedido.valor, txid: pedido.id });
}

// ---------- Resumos ----------

function resumoLoja() {
  const ativos = db.getPedidosAtivos();
  const vendas = db.getVendas();
  const dia = inicioDoDia();
  const mes = inicioDoMes();
  const soma = l => l.reduce((s, v) => s + Number(v.valor), 0);
  const cfg = db.getConfig();
  return {
    pixOk: Boolean(getPix()),
    produtos: db.getProdutos().length,
    avisosOk: Boolean(cfg.canalAvisos),
    pendentes: ativos.length,
    avisaram: ativos.filter(p => p.status === 'avisou').length,
    hoje: soma(vendas.filter(v => v.timestamp >= dia)),
    mes: soma(vendas.filter(v => v.timestamp >= mes)),
  };
}

function calcularRelatorio() {
  const vendas = db.getVendas();
  const ativos = db.getPedidosAtivos();
  const dia = inicioDoDia();
  const mes = inicioDoMes();
  const agrupa = l => ({ n: l.length, total: l.reduce((s, v) => s + Number(v.valor), 0) });

  const contagem = {};
  for (const v of vendas) contagem[v.produto] = (contagem[v.produto] || 0) + 1;
  const top = Object.entries(contagem)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([nome, qtd], i) => `${i + 1}. **${nome}** — ${qtd}x`)
    .join('\n');

  return {
    hoje: agrupa(vendas.filter(v => v.timestamp >= dia)),
    mes: agrupa(vendas.filter(v => v.timestamp >= mes)),
    geral: agrupa(vendas),
    pendentes: agrupa(ativos),
    amostras: db.listar('amostra').filter(a => a.status === 'aprovado').length,
    top,
  };
}

const telaHome = (aviso = '') => ui.admHome(db.getConfig(), resumoLoja(), aviso);

// Responde ao usuário e devolve true se a loja ainda não carregou os dados
async function bloquearSeNaoPronto(i, client) {
  if (db.estaPronto()) return false;
  db.tentarNovamente(client);
  const motivo = db.erroInicio() ? `\n\nMotivo: ${db.erroInicio()}` : '';
  await i.reply({ content: `⏳ A loja ainda está carregando os dados. Tente de novo em instantes.${motivo}`, ephemeral: true });
  return true;
}

// ---------- Avisos para o dono ----------

async function enviarNtfy(pedido) {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return;
  await axios.post(
    `https://ntfy.sh/${encodeURIComponent(topic)}`,
    `Pedido #${pedido.id}\nCliente: ${pedido.usuarioTag}\nProduto: ${pedido.produto}\nValor: ${brl(pedido.valor)}\n\nConfira o pagamento e confirme no Discord.`,
    {
      // Cabeçalhos HTTP só aceitam ASCII: emoji aqui derrubaria a requisição.
      headers: { Title: 'Pagamento para conferir', Priority: 'high', Tags: 'shopping,moneybag' },
      timeout: 5000,
    }
  );
}

async function enviarCanalAvisos(client, pedido) {
  const cfg = db.getConfig();
  if (!cfg.canalAvisos) return;
  const canal = await client.channels.fetch(cfg.canalAvisos);
  const ids = ownerIds().filter(x => /^\d{15,25}$/.test(x));
  const payload = { ...ui.avisoEquipe(pedido), allowedMentions: { users: ids } };
  if (ids.length) payload.content = ids.map(x => `<@${x}>`).join(' ');
  await canal.send(payload);
}

// Nunca lança erro: o cliente não pode ser prejudicado por falha no aviso
async function notificarEquipe(client, pedido) {
  const r = await Promise.allSettled([enviarNtfy(pedido), enviarCanalAvisos(client, pedido)]);
  r.forEach((x, n) => {
    if (x.status === 'rejected') console.error(`[aviso ${n === 0 ? 'ntfy' : 'canal'}]`, x.reason && x.reason.message);
  });
}

// ---------- Cards publicados ----------

const MORTO = new Set([10008, 10003]); // mensagem ou canal não existem mais

// Atualiza todos os cards publicados do produto (preço, estoque, cor...). Devolve quantos atualizou.
async function atualizarCards(client, produto) {
  if (!produto || !produto.cards.length) return 0;
  const cfg = db.getConfig();
  const mortos = [];
  let ok = 0;
  await Promise.all(
    produto.cards.map(async ref => {
      try {
        const canal = await client.channels.fetch(ref.c);
        const msg = await canal.messages.fetch(ref.m);
        await msg.edit(ui.cardProduto(produto, cfg));
        ok++;
      } catch (err) {
        if (MORTO.has(err && err.code)) mortos.push(ref);
        else console.error('[cards] não consegui atualizar um card:', err && err.message);
      }
    })
  );
  if (mortos.length) await db.removerCards(produto.id, mortos).catch(() => {});
  return ok;
}

async function atualizarTodosCards(client) {
  for (const p of db.getProdutos()) {
    try { await atualizarCards(client, p); } catch (err) { console.error('[cards]', err.message); }
  }
}

// Ao excluir um produto, tira os cards dos canais (senão ficariam com botão morto)
async function removerCardsPublicados(client, produto) {
  for (const ref of produto.cards) {
    try {
      const canal = await client.channels.fetch(ref.c);
      const msg = await canal.messages.fetch(ref.m);
      await msg.delete();
    } catch {}
  }
}

// ---------- Cargos ----------

// Dá um cargo ao cliente. Nunca lança erro: devolve {ok, texto} para o painel mostrar.
async function darCargo(client, userId, roleId) {
  try {
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
    if (!role) return { ok: false, texto: 'o cargo não existe mais' };
    const me = await guild.members.fetchMe();
    const { PermissionFlagsBits: P } = require('discord.js');
    if (!me.permissions.has(P.ManageRoles)) return { ok: false, texto: 'o bot não tem a permissão **Gerenciar cargos**' };
    if (me.roles.highest.comparePositionTo(role) <= 0) return { ok: false, texto: `o cargo do bot precisa estar **acima** de **${role.name}** na lista de cargos` };
    const membro = await guild.members.fetch(userId).catch(() => null);
    if (!membro) return { ok: false, texto: 'o cliente não está mais no servidor' };
    await membro.roles.add(roleId, 'Compra confirmada');
    return { ok: true, texto: `cargo **${role.name}** dado` };
  } catch (err) {
    return { ok: false, texto: err.message };
  }
}


// Confere se o cargo escolhido pode ser dado pelo bot
async function checarCargo(client, roleId) {
  try {
    const guild = await client.guilds.fetch(process.env.GUILD_ID);
    const role = guild.roles.cache.get(roleId) || (await guild.roles.fetch(roleId).catch(() => null));
    if (!role) return { ok: false, texto: 'Cargo não encontrado.' };
    if (role.id === guild.id) return { ok: false, texto: 'O cargo @everyone não pode ser dado.' };
    if (role.managed) return { ok: false, texto: 'Esse cargo é gerenciado por um bot/integração e não pode ser dado.' };
    const me = await guild.members.fetchMe();
    const { PermissionFlagsBits: P } = require('discord.js');
    if (!me.permissions.has(P.ManageRoles)) return { ok: false, texto: 'O bot precisa da permissão **Gerenciar cargos**.' };
    if (me.roles.highest.comparePositionTo(role) <= 0) return { ok: false, texto: `O cargo do bot precisa estar **acima** de **${role.name}** na lista de cargos do servidor.` };
    return { ok: true, nome: role.name };
  } catch (err) {
    return { ok: false, texto: err.message };
  }
}

// O bot consegue ver e escrever nesse canal? (devolve texto de aviso ou '')
async function checarCanal(client, canalId, { mencionarTodos = false } = {}) {
  try {
    const canal = await client.channels.fetch(canalId);
    if (!canal.permissionsFor) return '';
    const me = await canal.guild.members.fetchMe();
    const perms = canal.permissionsFor(me);
    const { PermissionFlagsBits: P } = require('discord.js');
    if (!perms || !perms.has(P.ViewChannel) || !perms.has(P.SendMessages)) return '⚠️ O bot não consegue **ver ou enviar mensagens** em <#' + canalId + '>.';
    if (mencionarTodos && !perms.has(P.MentionEveryone)) return '⚠️ O bot não tem a permissão **Mencionar @everyone, @here e todos os cargos** neste canal: o texto aparece, mas **ninguém é notificado**.';
    return '';
  } catch {
    return '⚠️ Não consegui verificar as permissões do canal.';
  }
}

// ---------- Anúncio automático no canal de feedbacks ----------

// Posta um embed no canal de feedbacks (cfg.canalFeedbacks) ao confirmar entrega.
// Se não estiver configurado, não faz nada.
async function anunciarVendaFeedback(client, pedido, produto) {
  const cfg = db.getConfig();
  if (!cfg.canalFeedbacks) return;
  try {
    const canal = await client.channels.fetch(cfg.canalFeedbacks);
    const embed = {
      title: '✅ Venda confirmada!',
      color: 0x00c853,
      fields: [
        { name: '📦 Produto', value: cortar(pedido.produto, 256), inline: true },
        { name: '💰 Valor', value: brl(pedido.valor), inline: true },
        { name: '👤 Cliente', value: `<@${pedido.usuarioId}> · ${cortar(pedido.usuarioTag, 64)}`, inline: false },
      ],
      timestamp: new Date().toISOString(),
    };
    if (cfg.logo) embed.thumbnail = { url: cfg.logo };
    await canal.send({ embeds: [embed] });
  } catch (err) {
    console.error('[feedback] erro ao anunciar venda:', err.message);
  }
}

// ---------- Entrega ----------

async function tentarDM(client, userId, payload) {
  try {
    const usuario = await client.users.fetch(userId);
    await usuario.send(payload);
    return true;
  } catch {
    return false;
  }
}

// Confirma o pagamento, baixa estoque, dá cargo, avisa o cliente e atualiza os cards.
// Link e key vão só por mensagem privada: nunca são postados em canal público.
async function entregarPedido(client, id) {
  const r = await db.confirmarPedido(id);
  if (!r.ok) return r;

  const cfg = db.getConfig();
  const { pedido, produto } = r;
  const avisos = [];

  // Pedido de um plano: a key tem a duração do plano comprado; senão, a do produto.
  const horasKey = pedido.planoH || (produto && produto.keyHoras) || 0;
  const temKey = Boolean(horasKey);
  const comKey = temKey && keys.saltOk();
  if (temKey && !comKey) avisos.push('⚠️ O produto gera key, mas **LICENSE_SALT** não está configurado no `.env`: a entrega saiu sem key.');
  if (comKey) await db.atualizar('pedido', pedido.id, { keyHoras: horasKey });

  const campos = [
    { name: '📦 Produto', value: cortar(pedido.produto, 1024), inline: true },
    { name: '💰 Valor', value: brl(pedido.valor), inline: true },
    { name: '🧾 Pedido', value: `#${pedido.id}`, inline: true },
  ];
  const payload = ui.payloadEntrega(cfg, { titulo: '✅ Pedido entregue!', texto: produto && produto.msgEntrega, campos, link: produto && produto.link, comKey, refId: pedido.id });
  const sensivel = Boolean(produto && produto.link) || comKey;

  let via = null;
  if (await tentarDM(client, pedido.usuarioId, payload)) via = 'dm';

  if (!via && pedido.canalId) {
    try {
      const canal = await client.channels.fetch(pedido.canalId);
      if (!sensivel) {
        await canal.send({ content: `<@${pedido.usuarioId}>`, ...payload, allowedMentions: { users: [pedido.usuarioId] } });
        via = 'canal';
      } else if (comKey) {
        // DM fechada: no canal vai só o botão para gerar a key, sem o link
        const minimo = ui.payloadEntrega(cfg, { titulo: '✅ Pedido confirmado!', texto: 'O vendedor vai enviar o produto. Quando receber, toque no botão abaixo e informe o ID do programa para gerar a sua key.', campos: [], comKey: true, refId: pedido.id });
        await canal.send({ content: `<@${pedido.usuarioId}>`, ...minimo, allowedMentions: { users: [pedido.usuarioId] } });
        via = 'canal-key';
      }
    } catch {}
  }
  if (!via) via = 'manual';

  let cargo = null;
  if (produto && produto.cargoId) cargo = await darCargo(client, pedido.usuarioId, produto.cargoId);

  if (produto) await atualizarCards(client, produto).catch(() => {});
  await anunciarVendaFeedback(client, pedido, produto).catch(() => {});
  return { ...r, via, cargo, avisos };
}

// Texto para o dono saber o que aconteceu com a entrega
function textoResultadoEntrega(res) {
  const l = [];
  if (res.via === 'dm') l.push('O cliente foi avisado por mensagem privada.');
  else if (res.via === 'canal') l.push('A DM do cliente está fechada, então avisei no canal onde ele comprou.');
  else if (res.via === 'canal-key') l.push(`A DM do cliente está fechada. Por segurança **não postei o link** no canal: só o botão para ele gerar a key. Envie o produto por outro meio: <@${res.pedido.usuarioId}>.`);
  else l.push(`⚠️ A DM do cliente está fechada e o produto tem link, então **não postei nada no canal**. Envie manualmente: <@${res.pedido.usuarioId}>.`);
  if (res.cargo) l.push(res.cargo.ok ? `🏷️ ${res.cargo.texto[0].toUpperCase()}${res.cargo.texto.slice(1)}.` : `⚠️ Não consegui dar o cargo: ${res.cargo.texto}.`);
  for (const a of res.avisos || []) l.push(a);
  return l.join('\n');
}

// ---------- Keys ----------

async function notificarKeyGerada(client, reg, titulo) {
  const cfg = db.getConfig();
  if (!cfg.canalAvisos) return;
  try {
    const canal = await client.channels.fetch(cfg.canalAvisos);
    await canal.send({ embeds: [ui.embedMensagem('🔑 Key gerada', `#${reg.id} · ${cortar(titulo, 100)} · <@${reg.usuarioId || reg.userId}>\nA key e o ID ficam em **/painel → 🔑 Keys**.`, ui.COR_OK)] });
  } catch {}
}

// Chamada pelo formulário do cliente. Devolve {ok, payload} ou {ok:false, erro}.
async function gerarKeyCliente(client, refId, user, texto) {
  const reg = db.acharRegistroKey(refId);
  if (!reg || (reg.usuarioId || reg.userId) !== user.id) return { ok: false, erro: 'Pedido não encontrado.' };
  if (!keys.saltOk()) return { ok: false, erro: 'O vendedor ainda não configurou as keys. Avise-o, por favor.' };
  const id = keys.validarId(texto);
  if (!id) return { ok: false, erro: 'ID inválido. Abra o programa e copie o ID exatamente como aparece (letras de A a F e números, normalmente 32 caracteres).' };

  const r = await db.travarKey(refId, id, (m, h) => keys.gerarKey(m, h));
  if (!r.ok) return r;
  if (r.novo) {
    await notificarKeyGerada(client, r.reg, r.reg.produto || r.reg.campTitulo || 'Amostra');
    if (r.reg.__tipo === 'amostra' && r.reg.threadId) await arquivarThread(client, r.reg.threadId);
  }
  return { ok: true, payload: ui.embedKey(r.reg.key, keys.nomeDuracao(r.reg.keyHoras), r.reg.keyExpira, !r.novo, db.getConfig()) };
}

async function arquivarThread(client, threadId) {
  try {
    const t = await client.channels.fetch(threadId);
    await t.setArchived(true);
  } catch {}
}

// ---------- Relógio (anúncios e vídeos) ----------

let rodando = false;
function iniciarRelogio(client) {
  return setInterval(async () => {
    if (rodando) return;
    rodando = true;
    try {
      await anuncios.tick(client);
      await videos.tick(client);
    } catch (err) {
      console.error('[relógio]', err.message);
    } finally {
      rodando = false;
    }
  }, 60 * 1000);
}

module.exports = {
  getPix, codigoPix, resumoLoja, calcularRelatorio, telaHome, bloquearSeNaoPronto,
  notificarEquipe, atualizarCards, atualizarTodosCards, removerCardsPublicados, entregarPedido,
  checarCargo, checarCanal, darCargo, textoResultadoEntrega, gerarKeyCliente, notificarKeyGerada,
  arquivarThread, tentarDM, iniciarRelogio, anunciarVendaFeedback,
};
