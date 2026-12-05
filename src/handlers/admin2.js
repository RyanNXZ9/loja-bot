// Painel do dono, parte 2: cargo/key por produto, keys, anúncios, amostras e vídeos.
// Mesmas regras do admin.js: ler da memória -> i.update(); gravar/enviar -> ack(i) e depois i.editReply().

const db = require('../db');
const ui = require('../ui');
const ui2 = require('../ui2');
const loja = require('../loja');
const keys = require('../keys');
const anuncios = require('../anuncios');
const videos = require('../videos');
const { ErroLoja } = db;
const { urlValida, avisoUrl, cortar, parsePreco, brl } = require('../config');
const { campo, ack, lerUrl } = require('./util');

const quando = (c, fn) => (c ? fn(c) : null);

// =====================================================================
// PRODUTO: entrega (link/mensagem), cargo e key
// =====================================================================

function telaProduto(id, aviso = '') {
  const p = db.getProduto(id);
  return p ? ui.admProduto(p, db.getConfig(), aviso) : ui.admProdutos(db.getProdutos(), db.getConfig(), '❌ Produto não encontrado (talvez já tenha sido excluído).');
}

async function produtoExtra(i, client, acao, id) {
  const p = db.getProduto(id);
  const semProduto = () => ui.admProdutos(db.getProdutos(), db.getConfig(), '❌ Produto não encontrado.');

  switch (acao) {
    case 'ent':
      return p ? i.showModal(ui.modalEntrega(p)) : i.update(semProduto());
    case 'cargo':
      return i.update(p ? ui2.admCargoProduto(p) : semProduto());
    case 'cargosel': {
      await ack(i);
      if (!p) return i.editReply(semProduto());
      const r = await loja.checarCargo(client, i.values[0]);
      if (!r.ok) return i.editReply(ui2.admCargoProduto(p, `❌ ${r.texto}`));
      await db.editarProduto(p.id, { cargoId: i.values[0] });
      return i.editReply(telaProduto(p.id, `✅ Quem comprar **${p.nome}** vai receber o cargo **${r.nome}**.`));
    }
    case 'cargooff': {
      await ack(i);
      if (!p) return i.editReply(semProduto());
      await db.editarProduto(p.id, { cargoId: null });
      return i.editReply(telaProduto(p.id, '🚫 Cargo removido deste produto.'));
    }
    case 'key':
      return i.update(p ? ui2.admKeyProduto(p, keys.saltOk()) : semProduto());
    case 'keysel': {
      await ack(i);
      if (!p) return i.editReply(semProduto());
      const horas = parseInt(i.values[0], 10) || 0;
      if (horas && !keys.saltOk()) return i.editReply(ui2.admKeyProduto(p, false, '❌ Defina **LICENSE_SALT** no `.env` antes de ligar a key.'));
      await db.editarProduto(p.id, { keyHoras: horas || null });
      return i.editReply(telaProduto(p.id, horas ? `✅ Este produto agora gera key de **${keys.nomeDuracao(horas)}**.` : '🚫 Este produto não gera mais key.'));
    }
    case 'planos':
      return i.update(p ? ui2.admPlanosProduto(p, keys.saltOk()) : semProduto());
    case 'planosel': {
      // abre o formulário de preço do plano escolhido (primeira e única resposta)
      if (!p) return i.update(semProduto());
      const horas = parseInt(i.values[0], 10);
      if (!keys.DURACOES.some(d => d.horas === horas)) return i.update(ui2.admPlanosProduto(p, keys.saltOk(), '❌ Duração inválida.'));
      return i.showModal(ui2.modalPlano(p, horas));
    }
    case 'planosoff': {
      await ack(i);
      if (!p) return i.editReply(semProduto());
      const novo = await db.editarProduto(p.id, { planos: null });
      const n = await loja.atualizarCards(client, novo);
      return i.editReply(telaProduto(p.id, `🚫 Planos removidos: o produto volta a ser vendido por um preço só.${n ? ` ${n} card(s) atualizado(s).` : ''}`));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

// Formulário de preço de um plano: preço vazio remove o plano
async function modalPlano(i, client, id, horasTxt) {
  await ack(i);
  const p = db.getProduto(id);
  if (!p) return i.editReply(ui.admProdutos(db.getProdutos(), db.getConfig(), '❌ Produto não encontrado.'));
  const horas = parseInt(horasTxt, 10);
  if (!keys.DURACOES.some(d => d.horas === horas)) return i.editReply(ui2.admPlanosProduto(p, keys.saltOk(), '❌ Duração inválida.'));

  const txt = campo(i, 'preco');
  const atuais = p.planos.filter(x => x.h !== horas).map(x => [x.h, x.p]);
  let aviso;
  if (!txt) {
    aviso = `🗑️ Plano de **${keys.nomeDuracao(horas)}** removido.`;
  } else {
    const preco = parsePreco(txt);
    if (preco === null) return i.editReply(ui2.admPlanosProduto(p, keys.saltOk(), '❌ Preço inválido. Use números, por exemplo: 29,90'));
    atuais.push([horas, preco]);
    aviso = `✅ Plano de **${keys.nomeDuracao(horas)}** salvo por **${brl(preco)}**.`;
  }
  atuais.sort((a, b) => a[0] - b[0]);
  try {
    const novo = await db.editarProduto(p.id, { planos: atuais.length ? atuais : null });
    const n = await loja.atualizarCards(client, novo);
    return i.editReply(ui2.admPlanosProduto(novo, keys.saltOk(), `${aviso}${n ? ` ${n} card(s) atualizado(s).` : ''}`));
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(ui2.admPlanosProduto(p, keys.saltOk(), `❌ ${err.message}`));
    throw err;
  }
}

async function modalProdutoEntrega(i, client, id) {
  await ack(i);
  const p = db.getProduto(id);
  if (!p) return i.editReply(ui.admProdutos(db.getProdutos(), db.getConfig(), '❌ Produto não encontrado.'));
  const erros = [];
  const link = lerUrl(i, 'link', 'Link do produto', erros);
  const msgEntrega = campo(i, 'msgEntrega') || null;
  if (erros.length) return i.editReply(telaProduto(p.id, `❌ Não salvei:\n${erros.join('\n')}`));
  try {
    await db.editarProduto(p.id, { link, msgEntrega });
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaProduto(p.id, `❌ ${err.message}`));
    throw err;
  }
  return i.editReply(telaProduto(p.id, `✅ Entrega salva.${link ? ' O link só é enviado por mensagem privada.' : ''}`));
}

// =====================================================================
// KEYS
// =====================================================================

function itensKeys() {
  const pedidos = db.listar('pedido').filter(p => p.keyHoras && p.status === 'entregue')
    .map(p => ({ id: p.id, titulo: p.produto, usuario: p.usuarioTag, gerada: Boolean(p.key), ts: p.entregueEm || p.timestamp }));
  const amostras = db.listar('amostra').filter(a => a.keyHoras && a.status === 'aprovado')
    .map(a => ({ id: a.id, titulo: a.campTitulo || 'Amostra', usuario: a.tag, gerada: Boolean(a.key), ts: a.aprovadoEm || a.criadoEm }));
  return [...pedidos, ...amostras].sort((a, b) => b.ts - a.ts);
}

function telaKey(id, aviso = '') {
  const reg = db.acharRegistroKey(id);
  if (!reg) return ui2.admKeys(itensKeys(), '❌ Pedido não encontrado.');
  return ui2.admKeyDetalhe(reg, reg.produto || reg.campTitulo || 'Amostra', aviso);
}

// Gerador rápido do dono: sem pedido, sem compra
async function modalGerarKey(i, horasTxt) {
  await ack(i);
  const horas = parseInt(horasTxt, 10);
  const voltaTela = aviso => i.editReply(ui2.admGerarKey(keys.saltOk(), aviso));
  if (!keys.DURACOES.some(d => d.horas === horas)) return voltaTela('❌ Duração inválida.');
  if (!keys.saltOk()) return voltaTela('❌ Defina **LICENSE_SALT** no `.env` antes de gerar keys.');
  const machineId = keys.validarId(campo(i, 'machineId'));
  if (!machineId) return voltaTela('❌ ID inválido. Copie o ID do programa exatamente como aparece (letras de A a F e números, normalmente 32 caracteres).');
  const g = keys.gerarKey(machineId, horas);
  return i.editReply(ui2.admKeyGerada(g.key, machineId, horas, g.expiraEm));
}

async function rotaKeys(i, client, acao, id) {
  switch (acao) {
    case undefined: return i.update(ui2.admKeys(itensKeys()));
    case 'gerar': return i.update(ui2.admGerarKey(keys.saltOk()));
    case 'gdur': {
      // escolheu a duração: abre o formulário do ID do PC
      const horas = parseInt(i.values[0], 10);
      if (!keys.DURACOES.some(d => d.horas === horas)) return i.update(ui2.admGerarKey(keys.saltOk(), '❌ Duração inválida.'));
      return i.showModal(ui2.modalGerarKey(horas));
    }
    case 'sel': return i.update(telaKey(i.values[0]));
    case 'lib': {
      await ack(i);
      const r = await db.liberarKey(id);
      return i.editReply(telaKey(id, r ? '🔓 Pronto: o cliente pode informar um novo ID. A key anterior continua valendo no PC antigo até vencer.' : '❌ Pedido não encontrado.'));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

// =====================================================================
// ANÚNCIOS
// =====================================================================

function telaAnuncio(id, aviso = '') {
  const a = db.obter('anuncio', id);
  if (!a) return ui2.admAnuncios(db.listar('anuncio'), '❌ Anúncio não encontrado.');
  const p = a.produtoId ? db.getProduto(a.produtoId) : null;
  return ui2.admAnuncio(a, p && p.nome, aviso);
}

// Avisos extras mostrados depois de salvar (sempre que for @everyone)
const avisoEveryone = a => (a.mencao === 'everyone' ? `\n${ui2.AVISO_EVERYONE}${(a.horarios || (a.intervaloMin < 1440)) ? '\nEste anúncio se repete mais de 1 vez por dia.' : ''}` : '');

async function rotaAnuncio(i, client, acao, id) {
  const a = id ? db.obter('anuncio', id) : null;
  const sem = () => ui2.admAnuncios(db.listar('anuncio'), '❌ Anúncio não encontrado.');

  switch (acao) {
    case undefined: return i.update(ui2.admAnuncios(db.listar('anuncio')));
    case 'sel': return i.update(telaAnuncio(i.values[0]));
    case 'ver': return i.update(telaAnuncio(id));
    case 'novo': return i.showModal(ui2.modalAnuncio());
    case 'edit': return a ? i.showModal(ui2.modalAnuncio(a)) : i.update(sem());
    case 'canal': return i.update(a ? ui2.admAnuncioCanal(a) : sem());
    case 'mencao': return i.update(a ? ui2.admAnuncioMencao(a) : sem());
    case 'prod': return i.update(a ? ui2.admAnuncioProduto(a, db.getProdutos()) : sem());

    case 'canalsel': {
      await ack(i);
      if (!a) return i.editReply(sem());
      const canalId = i.values[0];
      await db.atualizar('anuncio', a.id, { canalId });
      const aviso = await loja.checarCanal(client, canalId, { mencionarTodos: a.mencao === 'everyone' || a.mencao === 'cargo' });
      return i.editReply(telaAnuncio(a.id, `✅ Canal definido: <#${canalId}>.${aviso ? '\n' + aviso : ''}`));
    }
    case 'mencaosel': {
      await ack(i);
      if (!a) return i.editReply(sem());
      const v = i.values[0] === 'everyone' ? 'everyone' : null;
      const novo = await db.atualizar('anuncio', a.id, { mencao: v, cargoId: null });
      let extra = avisoEveryone(novo);
      if (v && novo.canalId) extra += '\n' + (await loja.checarCanal(client, novo.canalId, { mencionarTodos: true }));
      return i.editReply(telaAnuncio(a.id, v ? `✅ Menção: @everyone.${extra}` : '✅ Sem menção.'));
    }
    case 'cargosel': {
      await ack(i);
      if (!a) return i.editReply(sem());
      const teste = { ...a, mencao: 'cargo', cargoId: i.values[0] };
      const erro = anuncios.validarFrequencia(teste);
      if (erro) return i.editReply(ui2.admAnuncioMencao(a, `❌ ${erro} Aumente o intervalo em ✏️ Texto e horários e tente de novo.`));
      await db.atualizar('anuncio', a.id, { mencao: 'cargo', cargoId: i.values[0] });
      const aviso = a.canalId ? await loja.checarCanal(client, a.canalId, { mencionarTodos: true }) : '';
      return i.editReply(telaAnuncio(a.id, `✅ Menção no cargo <@&${i.values[0]}>.${aviso ? '\n' + aviso : ''}`));
    }
    case 'prodsel': {
      await ack(i);
      if (!a) return i.editReply(sem());
      const v = i.values[0] === 'none' ? null : i.values[0];
      await db.atualizar('anuncio', a.id, { produtoId: v });
      return i.editReply(telaAnuncio(a.id, v ? '✅ O anúncio vai repostar o card do produto.' : '✅ O anúncio volta a usar o texto.'));
    }
    case 'toggle': {
      await ack(i);
      if (!a) return i.editReply(sem());
      if (a.ativo) {
        await db.atualizar('anuncio', a.id, { ativo: false, proxEnvio: null });
        return i.editReply(telaAnuncio(a.id, '⏸️ Anúncio pausado.'));
      }
      if (!a.canalId || !(a.texto || a.produtoId)) return i.editReply(telaAnuncio(a.id, '❌ Falta o canal e o texto (ou um card de produto) para ativar.'));
      const erro = anuncios.validarFrequencia(a);
      if (erro) return i.editReply(telaAnuncio(a.id, `❌ ${erro}`));
      const novo = await db.atualizar('anuncio', a.id, { ativo: true, proxEnvio: anuncios.calcProx(a) });
      return i.editReply(telaAnuncio(a.id, `▶️ Anúncio ativado. O primeiro envio é <t:${Math.floor(novo.proxEnvio / 1000)}:R>.${avisoEveryone(novo)}`));
    }
    case 'agora': {
      await ack(i);
      if (!a) return i.editReply(sem());
      try {
        await anuncios.enviarAnuncio(client, a);
        return i.editReply(telaAnuncio(a.id, `📨 Enviado em <#${a.canalId}>.${avisoEveryone(a)}`));
      } catch (err) {
        console.error('[anúncio agora]', err.message);
        return i.editReply(telaAnuncio(a.id, `❌ Não consegui enviar: ${err.message}`));
      }
    }
    case 'del': return i.update(a ? ui2.admConfirmar('🗑️ Excluir anúncio?', `**${cortar(a.nome, 100)}** será apagado e deixará de ser postado.`, `adm:anu:delok:${a.id}`, `adm:anu:ver:${a.id}`) : sem());
    case 'delok': {
      await ack(i);
      if (a) await db.remover('anuncio', a.id);
      return i.editReply(ui2.admAnuncios(db.listar('anuncio'), '🗑️ Anúncio excluído.'));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

async function modalAnuncio(i, client, id) {
  await ack(i);
  const atual = id ? db.obter('anuncio', id) : null;
  const voltarLista = aviso => i.editReply(atual ? telaAnuncio(atual.id, aviso) : ui2.admAnuncios(db.listar('anuncio'), aviso));
  if (id && !atual) return i.editReply(ui2.admAnuncios(db.listar('anuncio'), '❌ Anúncio não encontrado.'));

  const erros = [];
  const nome = campo(i, 'nome');
  const texto = campo(i, 'texto') || null;
  const rep = anuncios.parseRepeticao(campo(i, 'repeticao'));
  const jan = anuncios.parseJanela(campo(i, 'janela'));
  const imagem = lerUrl(i, 'imagem', 'Imagem', erros);
  if (!nome) erros.push('• Informe um nome.');
  if (!rep) erros.push('• Repetição inválida. Use horas (6), minutos (30min) ou horários (12:00, 20:00).');
  if (!jan) erros.push('• Horário permitido inválido. Use por exemplo 9-22 (ou 0-0 para o dia todo).');
  if (erros.length) return voltarLista(`❌ Não salvei:\n${erros.join('\n')}`);

  const dados = {
    nome, texto, imagem, janelaIni: jan.janelaIni, janelaFim: jan.janelaFim,
    horarios: rep.horarios || null, intervaloMin: rep.intervaloMin || null,
  };
  const erroFreq = anuncios.validarFrequencia({ ...(atual || {}), ...dados });
  if (erroFreq) return voltarLista(`❌ ${erroFreq}`);

  try {
    if (atual) {
      const novo = await db.atualizar('anuncio', atual.id, { ...dados, ...(atual.ativo ? { proxEnvio: anuncios.calcProx({ ...atual, ...dados }) } : {}) });
      return i.editReply(telaAnuncio(novo.id, `✅ Anúncio salvo.${avisoEveryone(novo)}`));
    }
    const novo = await db.criar('anuncio', { ...dados, ativo: false, apagarAnterior: true }, 'N', 3);
    return i.editReply(telaAnuncio(novo.id, '✅ Anúncio criado (pausado). Escolha o **canal** e a **menção** e depois toque em **▶️ Ativar**.'));
  } catch (err) {
    if (err instanceof ErroLoja) return voltarLista(`❌ ${err.message}`);
    throw err;
  }
}

// =====================================================================
// AMOSTRAS (campanhas)
// =====================================================================

function telaCampanha(id, aviso = '') {
  const c = db.obter('campanha', id);
  if (!c) return ui2.admAmostras(db.listar('campanha'), '❌ Campanha não encontrada.');
  const p = c.produtoId ? db.getProduto(c.produtoId) : null;
  return ui2.admCampanha(c, p && p.nome, null, aviso);
}

async function atualizarCardCampanha(client, c) {
  if (!c || !c.card) return;
  try {
    const canal = await client.channels.fetch(c.card.c);
    const msg = await canal.messages.fetch(c.card.m);
    await msg.edit(ui2.cardCampanha(c, db.getConfig()));
  } catch {}
}

async function rotaAmostra(i, client, acao, id) {
  const c = id ? db.obter('campanha', id) : null;
  const sem = () => ui2.admAmostras(db.listar('campanha'), '❌ Campanha não encontrada.');

  switch (acao) {
    case undefined: return i.update(ui2.admAmostras(db.listar('campanha')));
    case 'sel': return i.update(telaCampanha(i.values[0]));
    case 'ver': return i.update(telaCampanha(id));
    case 'novo': return i.showModal(ui2.modalCampanha());
    case 'edit': return c ? i.showModal(ui2.modalCampanha(c)) : i.update(sem());
    case 'ent': return c ? i.showModal(ui2.modalCampanhaEntrega(c)) : i.update(sem());

    case 'pub': return i.update(c ? ui2.telaSelecao({
      titulo: '📢 Publicar campanha', texto: `Em qual canal o card de **${cortar(c.titulo, 100)}** será postado?\nO bot precisa criar **tópicos privados** nesse canal: dê a ele **Ver canal**, **Enviar mensagens**, **Criar tópicos privados**, **Enviar mensagens em tópicos** e **Gerenciar tópicos**.`,
      comps: [ui2.selCanal(`adm:amo:pubsel:${c.id}`, 'Escolha o canal')], voltarId: `adm:amo:ver:${c.id}`,
    }) : sem());

    case 'pubsel': {
      await ack(i);
      if (!c) return i.editReply(sem());
      try {
        const canal = await client.channels.fetch(i.values[0]);
        const msg = await canal.send(ui2.cardCampanha(c, db.getConfig()));
        if (c.card) await anuncios_apagar(client, c.card);
        await db.atualizar('campanha', c.id, { card: { c: canal.id, m: msg.id } });
        return i.editReply(telaCampanha(c.id, `✅ Publicado em <#${canal.id}>!`));
      } catch (err) {
        console.error('[amostra publicar]', err.message);
        return i.editReply(telaCampanha(c.id, `❌ Não consegui publicar em <#${i.values[0]}>. Dê ao bot as permissões **Ver canal**, **Enviar mensagens** e **Inserir links** nesse canal.`));
      }
    }
    case 'toggle': {
      await ack(i);
      if (!c) return i.editReply(sem());
      const novo = await db.atualizar('campanha', c.id, { ativo: !c.ativo });
      await atualizarCardCampanha(client, novo);
      return i.editReply(telaCampanha(c.id, novo.ativo ? '▶️ Campanha ativa.' : '⏸️ Campanha pausada: o botão do card foi desativado.'));
    }
    case 'auto': {
      await ack(i);
      if (!c) return i.editReply(sem());
      const novo = await db.atualizar('campanha', c.id, { autoAprovar: c.autoAprovar ? null : true });
      return i.editReply(telaCampanha(c.id, novo.autoAprovar
        ? `🤖 Auto-verificação **ligada**: quem enviar ${ui2.AUTO_MIN_PRINTS} imagens no tópico e tocar em **Já enviei meu print** é aprovado sozinho. Com menos imagens, o pedido chega para você analisar.\n⚠️ Ligue a **Message Content Intent** no Developer Portal (aba Bot), senão o bot não enxerga as imagens e tudo cai na análise manual.`
        : '👤 Auto-verificação **desligada**: você volta a aprovar ou rejeitar cada comprovante.'));
    }
    case 'prod': {
      if (!c) return i.update(sem());
      const opcoes = [{ label: 'Entrega própria da campanha', value: 'none', default: !c.produtoId },
        ...db.getProdutos().slice(0, 24).map(p => ({ label: cortar(p.nome, 100), value: String(p.id), description: 'Usa mensagem, link, key e cargo deste produto', default: c.produtoId === p.id }))];
      return i.update(ui2.telaSelecao({
        titulo: '🛍️ Produto da amostra', texto: 'A amostra pode entregar **o mesmo que um produto da loja** (mensagem, link, key e cargo dele) ou ter entrega própria.',
        comps: [ui2.selTexto(`adm:amo:prodsel:${c.id}`, 'Escolha o produto', opcoes)], voltarId: `adm:amo:ver:${c.id}`,
      }));
    }
    case 'prodsel': {
      await ack(i);
      if (!c) return i.editReply(sem());
      await db.atualizar('campanha', c.id, { produtoId: i.values[0] === 'none' ? null : i.values[0] });
      return i.editReply(telaCampanha(c.id, '✅ Entrega atualizada.'));
    }
    case 'cargo': return i.update(c ? ui2.telaSelecao({
      titulo: '🏷️ Cargo da amostra', texto: `Cargo dado a quem for aprovado em **${cortar(c.titulo, 100)}**. ${c.produtoId ? '(Com um produto escolhido, vale o cargo do produto.)' : ''}`,
      comps: [ui2.selCargo(`adm:amo:cargosel:${c.id}`, 'Escolha o cargo'), ...(c.cargoId ? [ui.row(ui.btn('🚫 Remover cargo', `adm:amo:cargooff:${c.id}`, 4))] : [])], voltarId: `adm:amo:ver:${c.id}`,
    }) : sem());
    case 'cargosel': {
      await ack(i);
      if (!c) return i.editReply(sem());
      const r = await loja.checarCargo(client, i.values[0]);
      if (!r.ok) return i.editReply(telaCampanha(c.id, `❌ ${r.texto}`));
      await db.atualizar('campanha', c.id, { cargoId: i.values[0] });
      return i.editReply(telaCampanha(c.id, `✅ Quem for aprovado recebe o cargo **${r.nome}**.`));
    }
    case 'cargooff': {
      await ack(i);
      if (!c) return i.editReply(sem());
      await db.atualizar('campanha', c.id, { cargoId: null });
      return i.editReply(telaCampanha(c.id, '🚫 Cargo removido.'));
    }
    case 'key': return i.update(c ? ui2.telaSelecao({
      titulo: '🔑 Key da amostra', texto: (keys.saltOk() ? '' : '⚠️ **LICENSE_SALT** não está configurado no `.env`.\n\n') + 'Se a amostra gera key, depois de aprovada o cliente informa o ID do programa e recebe a key (uma por aprovação).',
      comps: [ui2.selTexto(`adm:amo:keysel:${c.id}`, 'Duração da key', [
        { label: 'Sem key', value: '0', default: !c.keyHoras },
        ...keys.DURACOES.map(d => ({ label: d.nome, value: String(d.horas), default: c.keyHoras === d.horas })),
      ])], voltarId: `adm:amo:ver:${c.id}`,
    }) : sem());
    case 'keysel': {
      await ack(i);
      if (!c) return i.editReply(sem());
      const horas = parseInt(i.values[0], 10) || 0;
      if (horas && !keys.saltOk()) return i.editReply(telaCampanha(c.id, '❌ Defina **LICENSE_SALT** no `.env` antes de ligar a key.'));
      await db.atualizar('campanha', c.id, { keyHoras: horas || null });
      return i.editReply(telaCampanha(c.id, horas ? `✅ A amostra gera key de **${keys.nomeDuracao(horas)}**.` : '🚫 A amostra não gera key.'));
    }
    case 'del': return i.update(c ? ui2.admConfirmar('🗑️ Excluir campanha?', `**${cortar(c.titulo, 100)}** será apagada e o card sai do canal. Amostras já entregues continuam registradas.`, `adm:amo:delok:${c.id}`, `adm:amo:ver:${c.id}`) : sem());
    case 'delok': {
      await ack(i);
      if (c) {
        if (c.card) await anuncios_apagar(client, c.card);
        await db.remover('campanha', c.id);
      }
      return i.editReply(ui2.admAmostras(db.listar('campanha'), '🗑️ Campanha excluída.'));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

async function anuncios_apagar(client, ref) {
  try {
    const canal = await client.channels.fetch(ref.c);
    const msg = await canal.messages.fetch(ref.m);
    await msg.delete();
  } catch {}
}

async function modalCampanha(i, client, id) {
  await ack(i);
  const atual = id ? db.obter('campanha', id) : null;
  if (id && !atual) return i.editReply(ui2.admAmostras(db.listar('campanha'), '❌ Campanha não encontrada.'));
  const titulo = campo(i, 'titulo');
  const etapas = campo(i, 'etapas');
  const erros = [];
  if (!titulo) erros.push('• Informe o título.');
  if (!etapas) erros.push('• Informe pelo menos uma etapa.');
  if (erros.length) return i.editReply(atual ? telaCampanha(atual.id, `❌ Não salvei:\n${erros.join('\n')}`) : ui2.admAmostras(db.listar('campanha'), `❌ Não criei:\n${erros.join('\n')}`));
  try {
    if (atual) {
      const novo = await db.atualizar('campanha', atual.id, { titulo, etapas });
      await atualizarCardCampanha(client, novo);
      return i.editReply(telaCampanha(novo.id, '✅ Campanha salva.'));
    }
    const novo = await db.criar('campanha', { titulo, etapas, ativo: true, aprovados: 0 }, 'M', 3);
    return i.editReply(telaCampanha(novo.id, '✅ Campanha criada! Defina a **📦 Entrega** e toque em **📢 Publicar**.'));
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(ui2.admAmostras(db.listar('campanha'), `❌ ${err.message}`));
    throw err;
  }
}

async function modalCampanhaEntrega(i, client, id) {
  await ack(i);
  const c = db.obter('campanha', id);
  if (!c) return i.editReply(ui2.admAmostras(db.listar('campanha'), '❌ Campanha não encontrada.'));
  const erros = [];
  const link = lerUrl(i, 'link', 'Link', erros);
  if (erros.length) return i.editReply(telaCampanha(c.id, `❌ Não salvei:\n${erros.join('\n')}`));
  try {
    await db.atualizar('campanha', c.id, { mensagem: campo(i, 'mensagem') || null, link });
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaCampanha(c.id, `❌ ${err.message}`));
    throw err;
  }
  return i.editReply(telaCampanha(c.id, '✅ Entrega salva.'));
}

// =====================================================================
// VÍDEOS
// =====================================================================

const telaVideos = (aviso = '') => ui2.admVideos(db.getConfig(), db.listar('fonte'), aviso);
function telaFonte(id, aviso = '') {
  const f = db.obter('fonte', id);
  return f ? ui2.admFonte(f, aviso) : telaVideos('❌ Canal não encontrado.');
}

async function rotaVideos(i, client, acao, id) {
  const f = id ? db.obter('fonte', id) : null;
  switch (acao) {
    case undefined: return i.update(telaVideos());
    case 'sel': return i.update(telaFonte(i.values[0]));
    case 'novo': return i.showModal(ui2.modalFonte());
    case 'link': return i.showModal(ui2.modalLinkVideo());
    case 'edit': return f ? i.showModal(ui2.modalFonte(f)) : i.update(telaVideos('❌ Canal não encontrado.'));
    case 'canal': return i.update(ui2.telaSelecao({
      titulo: '📍 Canal #videos', texto: 'Escolha o canal onde os vídeos serão postados.',
      comps: [ui2.selCanal('adm:vid:canalsel', 'Escolha o canal')], voltarId: 'adm:vid',
    }));
    case 'canalsel': {
      await ack(i);
      const canalId = i.values[0];
      await db.salvarConfig({ canalVideos: canalId });
      const aviso = await loja.checarCanal(client, canalId);
      return i.editReply(telaVideos(`✅ Os vídeos serão postados em <#${canalId}>.${aviso ? '\n' + aviso : ''}`));
    }
    case 'check': {
      await ack(i);
      if (!db.getConfig().canalVideos) return i.editReply(telaVideos('❌ Defina o canal #videos primeiro.'));
      const r = await videos.verificarTodas(client);
      return i.editReply(telaVideos(r.erros.length ? `⚠️ ${r.total} vídeo(s) novo(s). Problemas:\n${r.erros.join('\n')}` : `✅ Conferido: ${r.total} vídeo(s) novo(s).`));
    }
    case 'chk': {
      await ack(i);
      if (!f) return i.editReply(telaVideos('❌ Canal não encontrado.'));
      if (!db.getConfig().canalVideos) return i.editReply(telaFonte(f.id, '❌ Defina o canal #videos primeiro.'));
      const r = await videos.verificarFonte(client, f);
      return i.editReply(telaFonte(f.id, r.erro ? `❌ ${r.erro}` : `✅ Conferido: ${r.novos} vídeo(s) novo(s).`));
    }
    case 'ultimo': {
      await ack(i);
      if (!f) return i.editReply(telaVideos('❌ Canal não encontrado.'));
      try {
        const v = await videos.postarUltimo(client, f);
        return i.editReply(telaFonte(f.id, `📤 Postado: ${cortar(v.titulo, 150)}`));
      } catch (err) {
        return i.editReply(telaFonte(f.id, `❌ ${err instanceof ErroLoja ? err.message : 'Não consegui buscar o vídeo (' + err.message + ').'}`));
      }
    }
    case 'del': return i.update(f ? ui2.admConfirmar('🗑️ Remover canal?', `**${cortar(f.nome, 100)}** deixa de ser conferido. Vídeos já postados continuam no canal.`, `adm:vid:delok:${f.id}`, `adm:vid:ver:${f.id}`, '🗑️ Sim, remover') : telaVideos('❌ Canal não encontrado.'));
    case 'ver': return i.update(telaFonte(id));
    case 'delok': {
      await ack(i);
      if (f) await db.remover('fonte', f.id);
      return i.editReply(telaVideos('🗑️ Canal removido.'));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

function lerIntervalo(txt) {
  const n = Number(String(txt).trim().replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 168 ? n : null;
}
const lerSimNao = txt => {
  const s = String(txt).trim().toLowerCase().replace('ã', 'a');
  if (['sim', 's', 'yes'].includes(s)) return true;
  if (['nao', 'n', 'no'].includes(s)) return false;
  return null;
};

async function modalFonte(i, client, id) {
  await ack(i);
  const atual = id ? db.obter('fonte', id) : null;
  if (id && !atual) return i.editReply(telaVideos('❌ Canal não encontrado.'));
  const intervaloH = lerIntervalo(campo(i, 'intervalo'));
  const aprovar = lerSimNao(campo(i, 'aprovar'));
  const erros = [];
  if (intervaloH === null) erros.push('• Intervalo inválido. Use um número de horas (0 = só quando você mandar).');
  if (aprovar === null) erros.push('• Responda "sim" ou "não" em aprovar.');
  if (erros.length) return i.editReply(atual ? telaFonte(atual.id, `❌ Não salvei:\n${erros.join('\n')}`) : telaVideos(`❌ Não cadastrei:\n${erros.join('\n')}`));

  try {
    if (atual) {
      await db.atualizar('fonte', atual.id, { intervaloH, aprovar, proxCheck: intervaloH > 0 ? Date.now() + intervaloH * 3600 * 1000 : null });
      return i.editReply(telaFonte(atual.id, '✅ Salvo.'));
    }
    const f = await videos.cadastrarFonte(campo(i, 'canal'), { intervaloH, aprovar });
    return i.editReply(telaVideos(`✅ **${f.nome}** cadastrado. Os vídeos que já existem não serão postados; só os novos.${db.getConfig().canalVideos ? '' : '\n⚠️ Falta definir o canal #videos.'}`));
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaVideos(`❌ ${err.message}`));
    console.error('[vídeos]', err.message);
    return i.editReply(telaVideos('❌ Não consegui acessar o YouTube agora. Tente de novo em alguns minutos ou use o ID do canal (UC…).'));
  }
}

async function modalLinkVideo(i, client) {
  await ack(i);
  const url = campo(i, 'url');
  if (!urlValida(url)) return i.editReply(telaVideos('❌ O link precisa começar com http:// ou https://'));
  try {
    await videos.publicar(client, url);
    return i.editReply(telaVideos('✅ Link postado no #videos.'));
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaVideos(`❌ ${err.message}`));
    console.error('[vídeos link]', err.message);
    return i.editReply(telaVideos('❌ Não consegui postar no canal #videos. Confira as permissões do bot nele.'));
  }
}

// Botões de aprovação de vídeo (vid:ok / vid:no), na mensagem enviada à equipe
async function aprovacaoVideo(i, client, acao, id) {
  await i.deferUpdate();
  const pend = db.obter('videoPend', id);
  const final = (t, txt, cor) => i.editReply({ content: '', embeds: [ui.embedMensagem(t, txt, cor)], components: [] });
  if (!pend) return final('Já resolvido', 'Este vídeo já foi aprovado ou ignorado.', ui.COR_INFO);
  if (acao === 'ok') {
    try {
      await videos.publicarVideo(client, pend.canalNome, pend.videoId);
    } catch (err) {
      return i.followUp({ content: `❌ ${err instanceof ErroLoja ? err.message : 'Não consegui postar no #videos.'}`, ephemeral: true });
    }
    await db.remover('videoPend', pend.id);
    return final('✅ Publicado', `**${cortar(pend.titulo, 200)}** foi publicado no #videos por <@${i.user.id}>.`, ui.COR_OK);
  }
  await db.remover('videoPend', pend.id);
  return final('Ignorado', `**${cortar(pend.titulo, 200)}** foi ignorado por <@${i.user.id}>.`, ui.COR_CINZA);
}

// =====================================================================

async function rotaModal(i, client, [alvo, acao, id, extra]) {
  if (alvo === 'prod' && acao === 'ent') return modalProdutoEntrega(i, client, id);
  if (alvo === 'anu') return modalAnuncio(i, client, acao === 'edit' ? id : null);
  if (alvo === 'keys' && acao === 'gen') return modalGerarKey(i, id);
  if (alvo === 'prod' && acao === 'plano') return modalPlano(i, client, id, extra);
  if (alvo === 'amo' && acao === 'ent') return modalCampanhaEntrega(i, client, id);
  if (alvo === 'amo') return modalCampanha(i, client, acao === 'edit' ? id : null);
  if (alvo === 'vid' && acao === 'link') return modalLinkVideo(i, client);
  if (alvo === 'vid') return modalFonte(i, client, acao === 'edit' ? id : null);
  return i.reply({ content: '❌ Formulário desatualizado. Use /painel de novo.', ephemeral: true });
}

module.exports = { produtoExtra, rotaKeys, rotaAnuncio, rotaAmostra, rotaVideos, rotaModal, aprovacaoVideo };
