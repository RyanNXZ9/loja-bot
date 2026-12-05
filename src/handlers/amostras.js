// Verificação de amostras grátis.
// Cliente: toca em "Pegar amostra" -> tópico privado com as etapas -> envia o print -> "Já enviei".
// Equipe: recebe o aviso com Aprovar / Rejeitar / Pedir info.
// O bot NÃO analisa a imagem (não gasta RAM/CPU): quem confere o print é você.

const db = require('../db');
const ui = require('../ui');
const ui2 = require('../ui2');
const loja = require('../loja');
const keys = require('../keys');
const { ownerIds, isOwner, cortar } = require('../config');
const { ack, campo } = require('./util');

const msg = (titulo, texto, cor = ui.COR_INFO) => ({ content: '', embeds: [ui.embedMensagem(titulo, texto, cor)], components: [] });

// Entrega efetiva da campanha: do produto escolhido ou a própria
function resolverEntrega(c) {
  const p = c.produtoId ? db.getProduto(c.produtoId) : null;
  if (p) return { mensagem: p.msgEntrega, link: p.link, keyHoras: p.keyHoras, cargoId: p.cargoId };
  return { mensagem: c.mensagem, link: c.link, keyHoras: c.keyHoras, cargoId: c.cargoId };
}

async function avisarEquipe(client, payload) {
  const cfg = db.getConfig();
  try {
    if (!cfg.canalAvisos) throw new Error('sem canal de avisos');
    const canal = await client.channels.fetch(cfg.canalAvisos);
    await canal.send(payload);
  } catch {
    // sem canal de avisos: vai por mensagem privada ao dono
    await loja.tentarDM(client, ownerIds()[0], payload);
  }
}

// ---------------- cliente ----------------

async function pegar(i, client, campId) {
  await i.deferReply({ ephemeral: true });
  const camp = db.obter('campanha', campId);
  if (!camp || !camp.ativo) return i.editReply(msg('Campanha encerrada', 'Esta campanha não está ativa no momento.', ui.COR_ERRO));

  const minhas = db.listar('amostra').filter(a => a.campId === camp.id && a.userId === i.user.id);
  if (minhas.some(a => a.status === 'aprovado')) return i.editReply(msg('Você já pegou esta amostra', 'Cada pessoa pode pegar a amostra **uma vez**. 😉', ui.COR_AVISO));
  const aberta = minhas.find(a => a.status === 'aberto' || a.status === 'enviado');
  if (aberta) return i.editReply(msg('Você já tem um pedido aberto', `Continue por aqui: <#${aberta.threadId}>`, ui.COR_AVISO));

  // Diagnóstico: confere se o MEMBRO consegue mandar print no tópico (permissões do canal onde ele clicou).
  const { PermissionFlagsBits: P, ChannelType } = require('discord.js');
  const faltaMembro = [['SendMessagesInThreads', 'Enviar mensagens em tópicos'], ['AttachFiles', 'Anexar arquivos'], ['EmbedLinks', 'Incorporar links'], ['ReadMessageHistory', 'Ver histórico de mensagens']]
    .filter(([k]) => i.memberPermissions && !i.memberPermissions.has(P[k], false)).map(([, nome]) => nome);
  if (faltaMembro.length && !isOwner(i.user)) {
    console.error(`[amostra] membro sem permissão em <#${i.channelId}>: ${faltaMembro.join(', ')}`);
    await avisarEquipe(client, { content: '', embeds: [ui.embedMensagem('⚠️ Cliente sem permissão para enviar print', `No canal <#${i.channelId}> o cargo do cliente está sem: **${faltaMembro.join(', ')}**.\nLiberar essas permissões para o cargo Membro (veja o guia) ou o print não vai chegar.`, ui.COR_AVISO)], components: [] });
    return i.editReply(msg('Ainda não dá para abrir seu tópico', 'A equipe já foi avisada. Tente de novo em alguns minutos. 🙏', ui.COR_AVISO));
  }

  let thread;
  try {
    const canal = await client.channels.fetch(i.channelId);
    thread = await canal.threads.create({
      name: cortar(`amostra-${i.user.username || i.user.tag}`, 90),
      type: ChannelType.PrivateThread, // privado: só quem for adicionado enxerga
      invitable: false,                // membros NÃO podem convidar outras pessoas
      autoArchiveDuration: 1440,
      reason: 'Verificação de amostra',
    });
    await thread.members.add(i.user.id);
  } catch (err) {
    console.error('[amostra] não consegui criar o tópico:', err.message);
    return i.editReply(msg('Não consegui abrir seu tópico', 'Avise a equipe: o bot precisa das permissões **Criar tópicos privados**, **Enviar mensagens em tópicos** e **Gerenciar tópicos** neste canal.', ui.COR_ERRO));
  }
  for (const id of ownerIds()) await thread.members.add(id).catch(() => {});

  const req = await db.criar('amostra', { campId: camp.id, campTitulo: camp.titulo, userId: i.user.id, tag: i.user.tag || i.user.username, threadId: thread.id, canalId: i.channelId, status: 'aberto' }, 'S', 3);
  await thread.send({
    content: `<@${i.user.id}>`,
    embeds: [ui2.embedEtapas(camp, db.getConfig())],
    components: [ui2.botaoEnviei(req.id)],
    allowedMentions: { users: [i.user.id] },
  });
  return i.editReply(msg('🎁 Tópico criado!', `Siga as etapas em <#${thread.id}>, envie o print lá e toque em **Já enviei meu print**.`, ui.COR_OK));
}

async function enviei(i, client, reqId) {
  await i.deferUpdate();
  const req = db.obter('amostra', reqId);
  if (!req || req.userId !== i.user.id) return i.followUp({ content: '❌ Este pedido não é seu ou não existe mais.', ephemeral: true });
  if (req.status === 'aprovado') return i.editReply(msg('✅ Já aprovado', 'Sua amostra já foi liberada.', ui.COR_OK));

  const camp = db.obter('campanha', req.campId);
  const recebido = msg('📬 Comprovante recebido!', `Olá <@${i.user.id}>! Recebemos seu comprovante.\n\nNossa equipe irá analisar e responder em breve. Aguarde com paciência.`, ui.COR_OK);

  if (req.status === 'enviado') return i.editReply(recebido); // toque repetido: não avisa a equipe de novo

  // Auto-verificação (campanha com 🤖 ligada): com 3 imagens do cliente no tópico, aprova sozinho.
  // Com menos imagens (ou se não der para ver o tópico), cai na análise manual normal.
  let nota = '';
  let registro = null; // pedido já marcado como "enviado"
  if (camp && camp.autoAprovar) {
    const prints = await contarPrints(client, req);
    if (prints.total >= ui2.AUTO_MIN_PRINTS) {
      registro = await db.mudarSeStatus('amostra', req.id, 'aberto', { status: 'enviado', enviadoEm: Date.now() });
      if (!registro) return i.editReply(recebido);
      const r = await liberar(client, req.id, null);
      if (r.ok) {
        await avisarEquipe(client, ui2.avisoAmostraAuto(registro, camp, prints.total, r.resumo));
        return i.editReply(msg('🎁 Amostra liberada!', `Recebemos seus **${prints.total} prints** e sua amostra já foi liberada. Confira sua mensagem privada (ou este tópico, se a DM estiver fechada).`, ui.COR_OK));
      }
      // não conseguiu liberar: o pedido continua "enviado" e vai para a análise manual
      nota = `⚠️ A auto-verificação não conseguiu liberar: ${r.texto}`;
    } else if (prints.erro) {
      nota = `🤖 Auto-verificação ligada, mas não consegui ler o tópico (${prints.erro}). Confira manualmente.`;
    } else if (prints.semAcesso) {
      nota = '🤖 Auto-verificação ligada, mas o bot **não está enxergando os arquivos** do tópico. Ligue a **Message Content Intent** no Developer Portal (aba Bot). Confira manualmente.';
    } else {
      nota = `🤖 Auto-verificação ligada, mas encontrei só **${prints.total}** de ${ui2.AUTO_MIN_PRINTS} imagens do cliente. Confira manualmente.`;
    }
  }

  if (!registro) {
    registro = await db.mudarSeStatus('amostra', req.id, 'aberto', { status: 'enviado', enviadoEm: Date.now() });
    if (!registro) return i.editReply(recebido);
  }

  await avisarEquipe(client, ui2.avisoAmostra(registro, camp || { titulo: req.campTitulo }, nota));
  return i.editReply(recebido);
}

// Conta as imagens que o próprio cliente enviou no tópico (a mesma imagem repetida conta uma vez só).
// Nunca lança erro: se não der para ler o tópico, devolve { total: 0, erro }.
const ehImagem = a => /^image\//i.test(a.contentType || '') || /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(a.name || '');

async function contarPrints(client, req) {
  try {
    const thread = await client.channels.fetch(req.threadId);
    const msgs = await thread.messages.fetch({ limit: 100 });
    const vistas = new Set();
    let deUsuario = 0;
    let vazias = 0;
    for (const m of msgs.values()) {
      if (m.author.id !== req.userId) continue;
      deUsuario++;
      if (!m.content && m.attachments.size === 0 && m.embeds.length === 0 && m.stickers.size === 0) vazias++;
      for (const a of m.attachments.values()) {
        if (ehImagem(a)) vistas.add(`${a.size}:${a.width || 0}x${a.height || 0}`);
      }
    }
    // Sem a Message Content Intent o Discord entrega as mensagens do cliente sem conteúdo nem anexos
    return { total: vistas.size, semAcesso: deUsuario > 0 && vistas.size === 0 && vazias === deUsuario };
  } catch (err) {
    console.error('[amostra auto] não consegui ler o tópico:', err.message);
    return { total: 0, erro: cortar(err.message, 120) };
  }
}

// ---------------- equipe ----------------

function final(i, titulo, texto, cor) {
  return i.editReply(msg(titulo, texto, cor));
}

// Entrega a amostra (mensagem, link, key e cargo). Usada pelo botão Aprovar e pela auto-verificação.
// quem = menção de quem aprovou; null = automático. Nunca usa a interação: devolve { ok, titulo, texto, cor, resumo }.
async function liberar(client, reqId, quem) {
  const res = (ok, titulo, texto, cor, resumo = '') => ({ ok, titulo, texto, cor, resumo });
  const req = db.obter('amostra', reqId);
  if (!req) return res(false, 'Já resolvido', 'Esse pedido não existe mais.', ui.COR_INFO);
  const camp = db.obter('campanha', req.campId);
  if (!camp) return res(false, 'Campanha apagada', 'A campanha deste pedido foi excluída.', ui.COR_ERRO);

  const ent = resolverEntrega(camp);
  const comKey = Boolean(ent.keyHoras) && keys.saltOk();
  // troca de status atômica: dois toques seguidos não entregam duas vezes
  const ok = await db.mudarSeStatus('amostra', req.id, 'enviado', { status: 'aprovado', aprovadoEm: Date.now(), ...(comKey ? { keyHoras: ent.keyHoras } : {}) });
  if (!ok) return res(false, 'Já resolvido', `Este pedido já está **${req.status}** (só dá para aprovar um comprovante enviado).`, ui.COR_INFO);
  await db.atualizar('campanha', camp.id, c => ({ aprovados: (c.aprovados || 0) + 1 }));

  const cfg = db.getConfig();
  const payload = ui.payloadEntrega(cfg, {
    titulo: '🎁 Amostra liberada!', texto: ent.mensagem || 'Amostra liberada! Aproveite.',
    campos: [{ name: '🎁 Campanha', value: cortar(camp.titulo, 1024) }], link: ent.link, comKey, refId: req.id,
  });

  let via = 'manual';
  if (await loja.tentarDM(client, req.userId, payload)) via = 'dm';
  else {
    try { // DM fechada: entrega dentro do tópico privado (só a pessoa e a equipe veem)
      const thread = await client.channels.fetch(req.threadId);
      await thread.send({ content: `<@${req.userId}>`, ...payload, allowedMentions: { users: [req.userId] } });
      via = 'topico';
    } catch {}
  }

  const extras = [];
  if (ent.cargoId) {
    const r = await loja.darCargo(client, req.userId, ent.cargoId);
    extras.push(r.ok ? `🏷️ ${r.texto}.` : `⚠️ Não consegui dar o cargo: ${r.texto}.`);
  }
  if (ent.keyHoras && !comKey) extras.push('⚠️ A amostra tem key, mas **LICENSE_SALT** não está configurado: saiu sem key.');
  if (!comKey) await loja.arquivarThread(client, req.threadId);

  const onde = via === 'dm' ? 'Entregue por mensagem privada.' : via === 'topico' ? 'DM fechada: entreguei dentro do tópico privado.' : `⚠️ Não consegui entregar (DM fechada e tópico indisponível). Envie manualmente: <@${req.userId}>.`;
  const resumo = `${onde}${extras.length ? '\n' + extras.join('\n') : ''}`;
  const por = quem ? `aprovado por ${quem}` : 'aprovado automaticamente';
  return res(true, '✅ Aprovado', `<@${req.userId}> · **${cortar(camp.titulo, 100)}** ${por}.\n${resumo}`, ui.COR_OK, resumo);
}

async function aprovar(i, client, reqId) {
  await i.deferUpdate();
  const r = await liberar(client, reqId, `<@${i.user.id}>`);
  return final(i, r.titulo, r.texto, r.cor);
}

async function postarNoTopico(client, req, embed) {
  try {
    const thread = await client.channels.fetch(req.threadId);
    await thread.send({ content: `<@${req.userId}>`, embeds: [embed], components: [ui2.botaoEnviei(req.id)], allowedMentions: { users: [req.userId] } });
    return true;
  } catch {
    return false;
  }
}

async function pedirInfo(i, client, reqId) {
  await i.deferUpdate();
  const req = db.obter('amostra', reqId);
  const volta = await db.mudarSeStatus('amostra', reqId, 'enviado', { status: 'aberto' });
  if (!req || !volta) return final(i, 'Já resolvido', 'Este pedido já foi tratado.', ui.COR_INFO);
  const ok = await postarNoTopico(client, req, ui.embedMensagem('ℹ️ Precisamos de mais informações', 'Seu print não foi suficiente. Envie um print que mostre **todas** as etapas concluídas e toque novamente em **Já enviei meu print**.', ui.COR_AVISO));
  return final(i, 'ℹ️ Pedido de informação', `Enviei o pedido ao <@${req.userId}> no tópico.${ok ? '' : ' ⚠️ Não consegui postar no tópico.'}\nPor <@${i.user.id}>.`, ui.COR_AVISO);
}

async function rejeitarComMotivo(i, client, reqId) {
  await ack(i);
  const req = db.obter('amostra', reqId);
  const volta = await db.mudarSeStatus('amostra', reqId, 'enviado', { status: 'aberto' });
  if (!req || !volta) return final(i, 'Já resolvido', 'Este pedido já foi tratado.', ui.COR_INFO);
  const motivo = campo(i, 'motivo');
  const ok = await postarNoTopico(client, req, ui.embedMensagem('❌ Comprovante rejeitado', `${cortar(motivo, 600)}\n\nEnvie um print novo e toque em **Já enviei meu print**.`, ui.COR_ERRO));
  return final(i, '❌ Rejeitado', `Pedido de <@${req.userId}> rejeitado por <@${i.user.id}>.\n**Motivo:** ${cortar(motivo, 300)}${ok ? '' : '\n⚠️ Não consegui avisar no tópico.'}`, ui.COR_ERRO);
}

// ---------------- roteador ----------------

async function tratar(i, client) {
  if (!db.estaPronto()) {
    db.tentarNovamente(client);
    return i.reply({ content: '⏳ A loja está iniciando. Tente de novo em alguns segundos.', ephemeral: true });
  }
  const [, acao, a, b] = i.customId.split(':');

  if (acao === 'pegar') return pegar(i, client, a);
  if (acao === 'enviei') return enviei(i, client, a);

  // daqui para baixo: só o dono
  if (!isOwner(i.user)) return i.reply({ content: '❌ Só o dono da loja pode usar isso.', ephemeral: true });
  switch (acao) {
    case 'ok': return aprovar(i, client, a);
    case 'info': return pedirInfo(i, client, a);
    case 'no': return i.showModal(ui2.modalMotivo(a));
    case 'm': return a === 'no' ? rejeitarComMotivo(i, client, b) : i.reply({ content: '❌ Formulário desatualizado.', ephemeral: true });
    default: return i.reply({ content: '❌ Botão desatualizado.', ephemeral: true });
  }
}

module.exports = { tratar };
