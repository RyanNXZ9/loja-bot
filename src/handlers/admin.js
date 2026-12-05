// Painel do DONO: tudo por botões, menus e formulários.
//
// Regras para não dar erro de interação:
//  - Tela que só lê dados da memória  -> i.update(tela)            (resposta imediata)
//  - Abrir formulário                 -> i.showModal(form)          (primeira e única resposta)
//  - Qualquer coisa que grava/envia   -> ack(i) e depois i.editReply(tela)

const db = require('../db');
const ui = require('../ui');
const loja = require('../loja');
const pixlib = require('../pix');
const admin2 = require('./admin2');
const { ErroLoja } = db;
const { isOwner, parsePreco, parseEstoque, parseCor, urlValida, avisoUrl, brl } = require('../config');

const campo = (i, id) => String(i.fields.getTextInputValue(id) || '').trim();

async function ack(i) {
  if (i.isModalSubmit() && !i.isFromMessage()) await i.deferReply({ ephemeral: true });
  else await i.deferUpdate();
}

// ---- atalhos de telas ----
const telaProdutos = (aviso = '') => ui.admProdutos(db.getProdutos(), db.getConfig(), aviso);
const telaPedidos = (aviso = '') => ui.admPedidos(db.getPedidosAtivos(), db.getConfig(), aviso);
const telaAparencia = (aviso = '') => ui.admAparencia(db.getConfig(), aviso);
const telaPix = (aviso = '') => ui.admPix(db.getConfig(), loja.getPix(), aviso);
const telaAvisos = (aviso = '') => ui.admAvisos(db.getConfig(), aviso);
function telaProduto(id, aviso = '') {
  const p = db.getProduto(id);
  return p ? ui.admProduto(p, db.getConfig(), aviso) : telaProdutos('❌ Produto não encontrado (talvez já tenha sido excluído).');
}

// ---- validações dos formulários ----
function validarDados(nome, preco, descricao, estoque) {
  const erros = [];
  if (!nome) erros.push('• Informe o nome do produto.');
  if (preco === null) erros.push('• Preço inválido. Use números, por exemplo: 29,90');
  if (!descricao) erros.push('• Informe uma descrição.');
  if (!estoque.ok) erros.push('• Estoque inválido. Use um número (ou deixe vazio para ilimitado).');
  return erros;
}

function lerUrl(i, id, nomeCampo, erros) {
  const v = campo(i, id);
  if (!v) return null;
  if (!urlValida(v)) { erros.push(`• ${nomeCampo}: o link precisa começar com http:// ou https://`); return null; }
  return v;
}

// =====================================================================
// PRODUTOS
// =====================================================================

async function rotaProduto(i, client, acao, id) {
  switch (acao) {
    case 'sel': return i.update(telaProduto(i.values[0]));
    case 'ver': return i.update(telaProduto(id));
    case 'novo': return i.showModal(ui.modalProduto());

    case 'edit': {
      const p = db.getProduto(id);
      if (!p) return i.update(telaProdutos('❌ Produto não encontrado.'));
      return i.showModal(ui.modalProduto(p));
    }
    case 'look': {
      const p = db.getProduto(id);
      if (!p) return i.update(telaProdutos('❌ Produto não encontrado.'));
      return i.showModal(ui.modalAparenciaProduto(p));
    }
    case 'pub': {
      const p = db.getProduto(id);
      if (!p) return i.update(telaProdutos('❌ Produto não encontrado.'));
      return i.update(ui.admPublicar(p));
    }
    case 'pubsel': {
      await ack(i);
      const p = db.getProduto(id);
      if (!p) return i.editReply(telaProdutos('❌ Produto não encontrado.'));
      const canalId = i.values[0];
      try {
        const canal = await client.channels.fetch(canalId);
        const msg = await canal.send(ui.cardProduto(p, db.getConfig()));
        await db.adicionarCard(p.id, { c: canal.id, m: msg.id });
        return i.editReply(telaProduto(p.id, `✅ Publicado em <#${canal.id}>!`));
      } catch (err) {
        console.error('[publicar]', err.message);
        return i.editReply(ui.admPublicar(p, `❌ Não consegui publicar em <#${canalId}>. Dê ao bot as permissões **Ver canal**, **Enviar mensagens** e **Inserir links** nesse canal.`));
      }
    }
    case 'del': {
      const p = db.getProduto(id);
      if (!p) return i.update(telaProdutos('❌ Produto não encontrado.'));
      return i.update(ui.admConfirmarExcluir(p));
    }
    case 'delok': {
      await ack(i);
      const p = db.getProduto(id);
      if (!p) return i.editReply(telaProdutos('❌ Produto não encontrado.'));
      await loja.removerCardsPublicados(client, p);
      await db.deletarProduto(p.id);
      return i.editReply(telaProdutos(`🗑️ **${p.nome}** foi excluído.`));
    }
    case 'ent': case 'cargo': case 'cargosel': case 'cargooff': case 'key': case 'keysel':
    case 'planos': case 'planosel': case 'planosoff':
      return admin2.produtoExtra(i, client, acao, id);
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

// =====================================================================
// PEDIDOS
// =====================================================================

async function rotaPedido(i, client, acao, id) {
  switch (acao) {
    case 'sel': {
      const p = db.getPedido(i.values[0]);
      return i.update(p ? ui.admPedido(p) : telaPedidos('❌ Esse pedido não existe mais.'));
    }
    case 'ok': {
      await ack(i);
      const r = await loja.entregarPedido(client, id);
      if (!r.ok) return i.editReply(telaPedidos(`❌ ${r.erro}`));
      const estoque = r.produto && r.produto.estoque !== null ? `\nEstoque restante: **${Math.max(0, r.produto.estoque)}**.` : '';
      return i.editReply(ui.admResultado(`✅ Pedido **#${r.pedido.id}** (${r.pedido.produto} • ${brl(r.pedido.valor)}) confirmado e entregue.\n${loja.textoResultadoEntrega(r)}${estoque}`));
    }
    case 'no': {
      await ack(i);
      const r = await db.cancelarPedido(id);
      return i.editReply(telaPedidos(r.ok ? `✅ Pedido **#${r.pedido.id}** cancelado.` : `❌ ${r.erro}`));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

// Botões da mensagem de aviso no canal da equipe
async function rotaAvisoEquipe(i, client, acao, id) {
  await i.deferUpdate();
  const final = texto => i.editReply({ content: '', embeds: [ui.embedMensagem(texto.titulo, texto.corpo, texto.cor)], components: [] });

  if (acao === 'ok') {
    const r = await loja.entregarPedido(client, id);
    if (r.ok) {
      return final({ titulo: '✅ Entregue', corpo: `Pedido **#${r.pedido.id}** (${r.pedido.produto} • ${brl(r.pedido.valor)}) entregue por <@${i.user.id}>.\n${loja.textoResultadoEntrega(r)}`, cor: ui.COR_OK });
    }
    const atual = db.getPedido(id);
    if (!atual || atual.status === 'entregue' || atual.status === 'cancelado') {
      return final({ titulo: 'Pedido já resolvido', corpo: r.erro, cor: ui.COR_INFO });
    }
    return i.followUp({ content: `❌ ${r.erro}`, ephemeral: true });
  }

  if (acao === 'no') {
    const r = await db.cancelarPedido(id);
    if (r.ok) return final({ titulo: '❌ Cancelado', corpo: `Pedido **#${r.pedido.id}** cancelado por <@${i.user.id}>.`, cor: ui.COR_ERRO });
    return final({ titulo: 'Pedido já resolvido', corpo: r.erro, cor: ui.COR_INFO });
  }

  return i.followUp({ content: '❌ Botão desatualizado.', ephemeral: true });
}

// =====================================================================
// APARÊNCIA, PIX E AVISOS
// =====================================================================

async function rotaLoja(i, client, acao) {
  switch (acao) {
    case undefined: return i.update(telaAparencia());
    case 'edit': return i.showModal(ui.modalLoja(db.getConfig()));
    case 'cor': {
      await ack(i);
      await db.salvarConfig({ cor: parseCor(i.values[0]) });
      loja.atualizarTodosCards(client).catch(() => {});
      return i.editReply(telaAparencia('✅ Cor atualizada. Os cards publicados estão sendo atualizados.'));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

async function rotaPix(i, client, acao) {
  switch (acao) {
    case undefined: return i.update(telaPix());
    case 'edit': return i.showModal(ui.modalPix(loja.getPix()));
    case 'teste': {
      await i.deferReply({ ephemeral: true });
      const pix = loja.getPix();
      if (!pix) return i.editReply(ui.telaMensagem('Pix não configurado', 'Configure o Pix primeiro.', ui.COR_ERRO));
      const codigo = pixlib.gerarPayload({ chave: pix.chave, nome: pix.nome, cidade: pix.cidade, valor: 1, txid: 'TESTE' });
      return i.editReply(ui.telaTestePix(pix, codigo, pix.qr || null));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

async function rotaAvisos(i, client, acao) {
  switch (acao) {
    case undefined: return i.update(telaAvisos());
    case 'sel': {
      await ack(i);
      const canalId = i.values[0];
      try {
        const canal = await client.channels.fetch(canalId);
        await canal.send({ content: '✅ Canal de avisos da loja configurado. Os pagamentos para conferir vão aparecer aqui.' });
      } catch (err) {
        console.error('[avisos]', err.message);
        return i.editReply(telaAvisos(`❌ Não consegui enviar mensagem em <#${canalId}>. Dê ao bot as permissões **Ver canal**, **Enviar mensagens** e **Inserir links** e tente de novo.`));
      }
      await db.salvarConfig({ canalAvisos: canalId });
      return i.editReply(telaAvisos(`✅ Avisos serão enviados em <#${canalId}>.`));
    }
    case 'off': {
      await ack(i);
      await db.salvarConfig({ canalAvisos: null });
      return i.editReply(telaAvisos('🚫 Avisos no canal desativados.'));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

// =====================================================================
// FORMULÁRIOS ENVIADOS
// =====================================================================

async function modalProdutoNovo(i) {
  await ack(i);
  const nome = campo(i, 'nome');
  const preco = parsePreco(campo(i, 'preco'));
  const descricao = campo(i, 'descricao');
  const estoque = parseEstoque(campo(i, 'estoque'));

  const erros = validarDados(nome, preco, descricao, estoque);
  if (erros.length) return i.editReply(telaProdutos(`❌ Não criei o produto:\n${erros.join('\n')}`));

  try {
    const p = await db.criarProduto({ nome, preco, descricao, estoque: estoque.valor });
    return i.editReply(ui.admProduto(p, db.getConfig(), '✅ Produto criado! Toque em **🎨 Aparência** para colocar imagem e cor, e em **📢 Publicar** para postar no canal.'));
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaProdutos(`❌ ${err.message}`));
    throw err;
  }
}

async function modalProdutoEditar(i, client, id) {
  await ack(i);
  const p = db.getProduto(id);
  if (!p) return i.editReply(telaProdutos('❌ Produto não encontrado.'));

  const nome = campo(i, 'nome');
  const preco = parsePreco(campo(i, 'preco'));
  const descricao = campo(i, 'descricao');
  const estoque = parseEstoque(campo(i, 'estoque'));

  const erros = validarDados(nome, preco, descricao, estoque);
  if (erros.length) return i.editReply(telaProduto(p.id, `❌ Não salvei:\n${erros.join('\n')}`));

  try {
    const novo = await db.editarProduto(p.id, { nome, preco, descricao, estoque: estoque.valor });
    const n = await loja.atualizarCards(client, novo);
    return i.editReply(telaProduto(p.id, `✅ Dados salvos.${n ? ` ${n} card(s) publicado(s) atualizado(s).` : ''}`));
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaProduto(p.id, `❌ ${err.message}`));
    throw err;
  }
}

async function modalProdutoAparencia(i, client, id) {
  await ack(i);
  const p = db.getProduto(id);
  if (!p) return i.editReply(telaProdutos('❌ Produto não encontrado.'));

  const erros = [];
  const corTxt = campo(i, 'cor');
  const cor = corTxt ? parseCor(corTxt) : null;
  if (corTxt && !cor) erros.push('• Cor inválida. Use um nome (azul, roxo…) ou código como #2196f3');
  const imagem = lerUrl(i, 'imagem', 'Imagem grande', erros);
  const miniatura = lerUrl(i, 'miniatura', 'Miniatura', erros);
  const textoBotao = campo(i, 'textoBotao') || null;

  if (erros.length) return i.editReply(telaProduto(p.id, `❌ Não salvei:\n${erros.join('\n')}`));

  try {
    const novo = await db.editarProduto(p.id, { cor, imagem, miniatura, textoBotao });
    const n = await loja.atualizarCards(client, novo);
    const aviso = avisoUrl(imagem) || avisoUrl(miniatura);
    return i.editReply(telaProduto(p.id, `✅ Aparência salva.${n ? ` ${n} card(s) atualizado(s).` : ''}${aviso}`));
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaProduto(p.id, `❌ ${err.message}`));
    throw err;
  }
}

async function modalLoja(i, client) {
  await ack(i);
  const erros = [];
  const nome = campo(i, 'nome');
  const cor = parseCor(campo(i, 'cor'));
  if (!nome) erros.push('• Informe o nome da loja.');
  if (!cor) erros.push('• Cor inválida. Use um nome (azul, roxo…) ou código como #2196f3');
  const logo = lerUrl(i, 'logo', 'Logo', erros);
  if (erros.length) return i.editReply(telaAparencia(`❌ Não salvei:\n${erros.join('\n')}`));

  try {
    await db.salvarConfig({ nome, cor, logo, rodape: campo(i, 'rodape') || null, textoBotao: campo(i, 'textoBotao') || null });
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaAparencia(`❌ ${err.message}`));
    throw err;
  }
  loja.atualizarTodosCards(client).catch(() => {});
  return i.editReply(telaAparencia(`✅ Aparência salva. Os cards publicados estão sendo atualizados.${avisoUrl(logo)}`));
}

async function modalPix(i) {
  await ack(i);
  const erros = [];
  const chave = pixlib.normalizarChave(campo(i, 'chave'));
  const nome = campo(i, 'nome');
  const cidade = campo(i, 'cidade');
  if (!chave) erros.push('• Informe a chave Pix.');
  if (chave.length > 77) erros.push('• Chave Pix longa demais.');
  if (!nome) erros.push('• Informe o nome do recebedor.');
  if (!cidade) erros.push('• Informe a cidade.');
  const qr = lerUrl(i, 'qr', 'Imagem do QR Code', erros);
  if (erros.length) return i.editReply(telaPix(`❌ Não salvei:\n${erros.join('\n')}`));

  const pix = { chave, nome, cidade };
  if (qr) pix.qr = qr;
  try {
    await db.salvarConfig({ pix });
  } catch (err) {
    if (err instanceof ErroLoja) return i.editReply(telaPix(`❌ ${err.message}`));
    throw err;
  }
  return i.editReply(telaPix(`✅ Pix salvo (chave: \`${chave}\`). Toque em **🧪 Testar** para conferir no app do seu banco.${avisoUrl(qr)}`));
}

async function rotaModal(i, client, partes) {
  const [alvo, acao, id, extra] = partes;
  if (alvo === 'anu' || alvo === 'amo' || alvo === 'vid' || alvo === 'keys' || (alvo === 'prod' && (acao === 'ent' || acao === 'plano'))) {
    // ids de formulário: adm:m:anu:edit:<id> -> partes = [anu, edit, <id>]
    return admin2.rotaModal(i, client, [alvo, acao, id, extra]);
  }
  if (alvo === 'prod' && acao === 'novo') return modalProdutoNovo(i);
  if (alvo === 'prod' && acao === 'edit') return modalProdutoEditar(i, client, id);
  if (alvo === 'prod' && acao === 'look') return modalProdutoAparencia(i, client, id);
  if (alvo === 'loja') return modalLoja(i, client);
  if (alvo === 'pix') return modalPix(i);
  return i.reply({ content: '❌ Formulário desatualizado. Use /painel de novo.', ephemeral: true });
}

// =====================================================================

async function tratar(i, client) {
  if (!isOwner(i.user)) {
    return i.reply({ content: '❌ Só o dono da loja pode usar isso.', ephemeral: true });
  }
  if (await loja.bloquearSeNaoPronto(i, client)) return;

  const [ns, a, b, c, d, e] = i.customId.split(':');

  if (ns === 'avs') return rotaAvisoEquipe(i, client, a, b);
  if (ns === 'vid') return admin2.aprovacaoVideo(i, client, a, b);

  switch (a) {
    case 'home': return i.update(loja.telaHome());
    case 'prods': return i.update(telaProdutos());
    case 'prod': return rotaProduto(i, client, b, c);
    case 'pedidos': return i.update(telaPedidos());
    case 'ped': return rotaPedido(i, client, b, c);
    case 'rel': return i.update(ui.admRelatorio(loja.calcularRelatorio(), db.getConfig()));
    case 'loja': return rotaLoja(i, client, b);
    case 'pix': return rotaPix(i, client, b);
    case 'avisos': return rotaAvisos(i, client, b);
    case 'feedbacks': return rotaFeedbacks(i, client, b);
    case 'keys': return admin2.rotaKeys(i, client, b, c);
    case 'anu': return admin2.rotaAnuncio(i, client, b, c);
    case 'amo': return admin2.rotaAmostra(i, client, b, c);
    case 'vid': return admin2.rotaVideos(i, client, b, c);
    case 'm': return rotaModal(i, client, [b, c, d, e]);
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

// =====================================================================
// CANAL DE FEEDBACKS
// =====================================================================

async function rotaFeedbacks(i, client, acao) {
  const telaFb = (aviso = '') => ui.admFeedbacks(db.getConfig(), aviso);
  switch (acao) {
    case undefined: return i.update(telaFb());
    case 'sel': {
      await ack(i);
      const canalId = i.values[0];
      try {
        const canal = await client.channels.fetch(canalId);
        await canal.send({ content: '✅ Canal de feedbacks configurado! As vendas confirmadas serão anunciadas aqui automaticamente.' });
      } catch (err) {
        console.error('[feedbacks]', err.message);
        return i.editReply(telaFb(`❌ Não consegui enviar mensagem em <#${canalId}>. Dê ao bot as permissões **Ver canal** e **Enviar mensagens** e tente de novo.`));
      }
      await db.salvarConfig({ canalFeedbacks: canalId });
      return i.editReply(telaFb(`✅ Anúncios de venda serão postados em <#${canalId}>.`));
    }
    case 'off': {
      await ack(i);
      await db.salvarConfig({ canalFeedbacks: null });
      return i.editReply(telaFb('🚫 Canal de feedbacks desativado.'));
    }
    default:
      return i.reply({ content: '❌ Botão desatualizado. Use /painel de novo.', ephemeral: true });
  }
}

module.exports = { tratar };
