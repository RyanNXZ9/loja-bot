// Armazenamento da loja.
//
// Não é um banco de dados de verdade: tudo fica na memória do bot e é salvo como mensagens
// JSON num canal PRIVADO do Discord ("loja-dados", criado automaticamente). Assim os dados
// sobrevivem a reinícios e a novos uploads no Discloud. Só este bot escreve ali, então a
// memória é a fonte da verdade e as telas respondem na hora (sem esperar a API do Discord).

const crypto = require('crypto');
const { nomeDuracao } = require('./keys');

class ErroLoja extends Error {} // erro com mensagem segura para mostrar ao usuário

const EXPIRA_PENDENTE_MS = 48 * 3600 * 1000;
const MAX_PAGINAS = 200; // 20 mil mensagens
const MAX_CARDS = 8; // cards publicados que o bot atualiza sozinho, por produto

let canalDados = null;
let pronto = false;
let ultimoErro = null;
let iniciando = null;
let ultimaTentativa = 0;
const regs = new Map(); // idDaMensagem -> dados
let fila = Promise.resolve();

function comLock(fn) {
  const r = fila.then(fn);
  fila = r.catch(() => {});
  return r;
}

// ---------- Inicialização ----------

async function resolverCanal(client) {
  if (process.env.DB_CHANNEL_ID) {
    const c = await client.channels.fetch(process.env.DB_CHANNEL_ID).catch(() => null);
    if (!c) throw new Error('DB_CHANNEL_ID não aponta para um canal que o bot enxerga.');
    return c;
  }

  if (!process.env.GUILD_ID) throw new Error('GUILD_ID não configurado.');
  const guild = await client.guilds.fetch(process.env.GUILD_ID);
  const canais = await guild.channels.fetch();
  const existente = canais.find(c => c && c.name === 'loja-dados' && c.type === 0);
  if (existente) return existente;

  const { PermissionFlagsBits: P } = require('discord.js');
  return guild.channels.create({
    name: 'loja-dados',
    type: 0,
    topic: 'Dados da loja. Não apague este canal nem escreva nele.',
    permissionOverwrites: [
      { id: guild.id, type: 0, deny: [P.ViewChannel] },
      { id: client.user.id, type: 1, allow: [P.ViewChannel, P.SendMessages, P.ReadMessageHistory] },
    ],
  });
}

async function carregarTudo(client) {
  const novo = new Map();
  let before;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const lote = await canalDados.messages.fetch({ limit: 100, before });
    if (lote.size === 0) break;
    for (const msg of lote.values()) {
      if (msg.author.id !== client.user.id) continue;
      try {
        const data = JSON.parse(msg.content);
        if (data && data.__tipo) novo.set(msg.id, data);
      } catch {}
    }
    if (lote.size < 100) break;
    before = lote.last().id;
  }

  // Limpeza: pedidos cancelados e pendentes que expiraram só ocupam espaço
  const agora = Date.now();
  for (const [msgId, d] of [...novo]) {
    if (d.__tipo !== 'pedido') continue;
    const morto = d.status === 'cancelado' || (d.status === 'pendente' && agora - d.timestamp > EXPIRA_PENDENTE_MS);
    if (!morto) continue;
    try {
      const m = await canalDados.messages.fetch(msgId);
      await m.delete();
    } catch {}
    novo.delete(msgId);
  }

  regs.clear();
  for (const [k, v] of novo) regs.set(k, v);
}

function iniciar(client) {
  if (iniciando) return iniciando;
  ultimaTentativa = Date.now();
  iniciando = (async () => {
    try {
      canalDados = await resolverCanal(client);
      await carregarTudo(client);
      pronto = true;
      ultimoErro = null;
      console.log(`[db] pronto: ${regs.size} registro(s) carregado(s).`);
    } catch (err) {
      pronto = false;
      ultimoErro = err.message;
      console.error('[db] falha ao iniciar:', err.message);
    } finally {
      iniciando = null;
    }
    return pronto;
  })();
  return iniciando;
}

function tentarNovamente(client) {
  if (!pronto && !iniciando && Date.now() - ultimaTentativa > 30_000) iniciar(client);
}

const estaPronto = () => pronto;
const erroInicio = () => ultimoErro;

// ---------- Persistência ----------

function limpo(d) {
  const o = {};
  for (const [k, v] of Object.entries(d)) if (v !== null && v !== undefined) o[k] = v;
  return o;
}

function serializar(d) {
  const s = JSON.stringify(limpo(d));
  if (s.length > 2000) throw new ErroLoja('Os dados ficaram grandes demais para salvar. Use textos e links menores.');
  return s;
}

async function inserir(dados) {
  const msg = await canalDados.send(serializar(dados));
  regs.set(msg.id, limpo(dados));
  return msg.id;
}

// Se alguém apagou a mensagem do registro, recria em vez de falhar.
async function gravar(msgId, dados) {
  const s = serializar(dados);
  let msg = null;
  try { msg = await canalDados.messages.fetch(msgId); } catch {}
  if (msg) {
    await msg.edit(s);
    regs.set(msgId, limpo(dados));
    return msgId;
  }
  const nova = await canalDados.send(s);
  regs.delete(msgId);
  regs.set(nova.id, limpo(dados));
  return nova.id;
}

async function apagarMsg(msgId) {
  try {
    const m = await canalDados.messages.fetch(msgId);
    await m.delete();
  } catch (err) {
    if (err && err.code !== 10008 && !/404|Unknown Message/i.test(String(err.message))) throw err;
  }
  regs.delete(msgId);
}

function entradas(tipo) {
  const r = [];
  for (const [msgId, data] of regs) if (data.__tipo === tipo) r.push({ msgId, data });
  return r;
}

// ---------- Configuração da loja ----------

const CONFIG_PADRAO = { nome: 'Minha Loja', cor: '#00c853' };

function entradaConfig() {
  const todas = entradas('config');
  if (todas.length === 0) return null;
  return todas.reduce((a, b) => (BigInt(b.msgId) > BigInt(a.msgId) ? b : a));
}

function getConfig() {
  const e = entradaConfig();
  return { ...CONFIG_PADRAO, ...(e ? e.data : {}) };
}

function salvarConfig(mudanca) {
  return comLock(async () => {
    const e = entradaConfig();
    if (e) await gravar(e.msgId, { ...e.data, ...mudanca });
    else await inserir({ __tipo: 'config', ...mudanca });
    return getConfig();
  });
}

// ---------- Produtos ----------

// Produtos antigos (sem v:2) usavam estoque 0 = ilimitado.
function normalizarProduto(data, msgId) {
  const p = { ...data, id: data.id || msgId, _msgId: msgId };
  if (data.v !== 2 && (p.estoque === 0 || p.estoque === undefined)) p.estoque = null;
  if (p.estoque === undefined) p.estoque = null;
  p.cards = Array.isArray(data.cards) ? data.cards : [];
  // Planos: guardados como [[horas, preço], ...] (compacto, o registro tem limite de 2000 caracteres)
  p.planos = Array.isArray(data.planos)
    ? data.planos.filter(x => Array.isArray(x) && x[0] > 0 && x[1] > 0).map(([h, pr]) => ({ h, p: pr })).sort((a, b) => a.h - b.h)
    : [];
  return p;
}

function semEstoque(p) {
  return p.estoque !== null && p.estoque <= 0;
}

function entradaProduto(id) {
  const alvo = String(id);
  return entradas('produto').find(e => (e.data.id || e.msgId) === alvo) || null;
}

function getProdutos() {
  return entradas('produto')
    .map(e => normalizarProduto(e.data, e.msgId))
    .sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0) || (BigInt(a._msgId) > BigInt(b._msgId) ? 1 : -1));
}

// Busca por id ou, se não achar, pelo nome
function getProduto(ref) {
  const alvo = String(ref ?? '').trim().toLowerCase();
  if (!alvo) return null;
  const todos = getProdutos();
  return todos.find(p => String(p.id).toLowerCase() === alvo) || todos.find(p => p.nome.toLowerCase() === alvo) || null;
}

function nomeEmUso(nome, exceto) {
  return getProdutos().some(p => p.id !== exceto && p.nome.toLowerCase() === nome.toLowerCase());
}

function criarProduto(dados) {
  return comLock(async () => {
    if (nomeEmUso(dados.nome)) throw new ErroLoja('Já existe um produto com esse nome.');
    const id = crypto.randomBytes(4).toString('hex');
    await inserir({ __tipo: 'produto', v: 2, id, ...dados, criadoEm: Date.now() });
    return getProduto(id);
  });
}

// mudanca: objeto com os campos a alterar (null remove o campo)
async function editarProdutoInterno(id, mudanca) {
  const e = entradaProduto(id);
  if (!e) throw new ErroLoja('Produto não encontrado (talvez já tenha sido excluído).');
  const p = normalizarProduto(e.data, e.msgId);
  if (mudanca.nome && nomeEmUso(mudanca.nome, p.id)) throw new ErroLoja('Já existe outro produto com esse nome.');

  const base = { ...e.data, v: 2, id: p.id, estoque: p.estoque, cards: e.data.cards };
  await gravar(e.msgId, { ...base, ...mudanca });
  return getProduto(p.id);
}

function editarProduto(id, mudanca) {
  return comLock(() => editarProdutoInterno(id, mudanca));
}

function deletarProduto(id) {
  return comLock(async () => {
    const e = entradaProduto(id);
    if (!e) throw new ErroLoja('Produto não encontrado.');
    await apagarMsg(e.msgId);
  });
}

function adicionarCard(id, ref) {
  return comLock(async () => {
    const p = getProduto(id);
    if (!p) throw new ErroLoja('Produto não encontrado.');
    const cards = [...p.cards.filter(c => c.m !== ref.m), ref].slice(-MAX_CARDS);
    return editarProdutoInterno(p.id, { cards });
  });
}

function removerCards(id, refs) {
  return comLock(async () => {
    const p = getProduto(id);
    if (!p) return null;
    const mortos = new Set(refs.map(r => r.m));
    const cards = p.cards.filter(c => !mortos.has(c.m));
    return editarProdutoInterno(p.id, { cards: cards.length ? cards : null });
  });
}

// ---------- Pedidos ----------
// pendente  -> cliente abriu o Pix
// avisou    -> cliente tocou em "Já paguei"
// entregue  -> dono confirmou (estoque baixa aqui e a venda entra no relatório)
// cancelado -> cliente ou dono cancelou

function normalizarPedido(data, msgId) {
  return { ...data, _msgId: msgId };
}

function entradaPedido(id) {
  const alvo = String(id ?? '').replace('#', '').toUpperCase();
  return entradas('pedido').find(e => e.data.id === alvo) || null;
}

function getPedido(id) {
  const e = entradaPedido(id);
  return e ? normalizarPedido(e.data, e.msgId) : null;
}

function pedidoAtivo(p, agora = Date.now()) {
  return p.status === 'avisou' || (p.status === 'pendente' && agora - p.timestamp < EXPIRA_PENDENTE_MS);
}

// "avisou" primeiro; depois os mais recentes
function getPedidosAtivos() {
  return entradas('pedido')
    .map(e => normalizarPedido(e.data, e.msgId))
    .filter(p => pedidoAtivo(p))
    .sort((a, b) => (a.status === 'avisou' ? 0 : 1) - (b.status === 'avisou' ? 0 : 1) || b.timestamp - a.timestamp);
}

async function mudarPedido(id, mudanca) {
  const e = entradaPedido(id);
  if (!e) throw new ErroLoja('Pedido não encontrado ou expirado.');
  await gravar(e.msgId, { ...e.data, ...mudanca });
  return getPedido(id);
}

// Reaproveita o pedido aberto do mesmo cliente para o mesmo produto (evita pedidos duplicados)
// opts.planoH: horas do plano escolhido (produto com planos). O preço do plano vem em produto.preco.
function criarPedido(produto, usuario, canalId, opts = {}) {
  const planoH = opts.planoH || 0;
  return comLock(async () => {
    const existente = getPedidosAtivos().find(p => p.usuarioId === usuario.id && p.produtoId === produto.id && (p.planoH || 0) === planoH);
    if (existente) {
      if (existente.status === 'avisou' || existente.valor === produto.preco) {
        return { pedido: existente, jaExistia: true };
      }
      await mudarPedido(existente.id, { status: 'cancelado' }); // preço mudou: gera um novo
    }

    const id = crypto.randomBytes(3).toString('hex').toUpperCase();
    await inserir({
      __tipo: 'pedido',
      id,
      produtoId: produto.id,
      produto: planoH ? `${produto.nome} · ${nomeDuracao(planoH)}` : produto.nome,
      ...(planoH ? { planoH } : {}),
      valor: produto.preco,
      usuarioId: usuario.id,
      usuarioTag: usuario.tag || usuario.username || usuario.id,
      canalId,
      status: 'pendente',
      timestamp: Date.now(),
    });
    return { pedido: getPedido(id), jaExistia: false };
  });
}

function marcarAvisou(id) {
  return comLock(async () => {
    const p = getPedido(id);
    if (!p) throw new ErroLoja('Pedido não encontrado ou expirado.');
    if (p.status !== 'pendente') return { pedido: p, mudou: false };
    return { pedido: await mudarPedido(id, { status: 'avisou', avisouEm: Date.now() }), mudou: true };
  });
}

function cancelarPedido(id) {
  return comLock(async () => {
    const p = getPedido(id);
    if (!p) return { ok: false, erro: 'Pedido não encontrado ou expirado.' };
    if (p.status === 'entregue') return { ok: false, erro: 'Esse pedido já foi entregue.' };
    if (p.status === 'cancelado') return { ok: false, erro: 'Esse pedido já estava cancelado.' };
    return { ok: true, pedido: await mudarPedido(id, { status: 'cancelado' }) };
  });
}

// Confirma o pagamento: baixa o estoque e marca como entregue
function confirmarPedido(id) {
  return comLock(async () => {
    const p = getPedido(id);
    if (!p) return { ok: false, erro: 'Pedido não encontrado ou expirado.' };
    if (p.status === 'entregue') return { ok: false, erro: 'Esse pedido já foi entregue.' };
    if (p.status === 'cancelado') return { ok: false, erro: 'Esse pedido foi cancelado.' };

    const produto = getProduto(p.produtoId);
    let baixou = false;
    if (produto) {
      if (semEstoque(produto)) return { ok: false, erro: 'O produto está **sem estoque**.' };
      if (produto.estoque !== null) {
        await editarProdutoInterno(produto.id, { estoque: produto.estoque - 1 });
        baixou = true;
      }
    }

    try {
      const pedido = await mudarPedido(id, { status: 'entregue', entregueEm: Date.now() });
      return { ok: true, pedido, produto: produto ? getProduto(produto.id) : null };
    } catch (err) {
      if (baixou) await editarProdutoInterno(produto.id, { estoque: produto.estoque }).catch(() => {});
      throw err;
    }
  });
}

// ---------- Registros genéricos (anúncios, campanhas, amostras, fontes de vídeo...) ----------
// Cada registro tem um "id" próprio. Prefixos de letras que não são hexadecimais evitam
// colisão com ids de pedido (que são hexadecimais).

function novoId(prefixo = '', bytes = 3) {
  return prefixo + crypto.randomBytes(bytes).toString('hex').toUpperCase();
}

function listar(tipo) {
  return entradas(tipo).map(e => ({ ...e.data, _msgId: e.msgId }));
}

function obter(tipo, id) {
  const e = entradas(tipo).find(x => x.data.id === id);
  return e ? { ...e.data, _msgId: e.msgId } : null;
}

function criar(tipo, dados, prefixo = '', bytes = 3) {
  return comLock(async () => {
    const id = novoId(prefixo, bytes);
    await inserir({ __tipo: tipo, id, ...dados, criadoEm: Date.now() });
    return obter(tipo, id);
  });
}

// mudanca: objeto ou função (atual) => objeto. null remove o campo.
// (atualizarInterno NÃO usa a fila: só chame de dentro de uma função que já esteja nela)
async function atualizarInterno(tipo, id, mudanca) {
  const e = entradas(tipo).find(x => x.data.id === id);
  if (!e) throw new ErroLoja('Registro não encontrado (talvez já tenha sido apagado).');
  const m = typeof mudanca === 'function' ? mudanca(e.data) : mudanca;
  await gravar(e.msgId, { ...e.data, ...m });
  return obter(tipo, id);
}

function atualizar(tipo, id, mudanca) {
  return comLock(() => atualizarInterno(tipo, id, mudanca));
}

// Só altera se o status atual for o esperado (evita aprovar/entregar duas vezes). Devolve o registro ou null.
function mudarSeStatus(tipo, id, deStatus, mudanca) {
  return comLock(async () => {
    const e = entradas(tipo).find(x => x.data.id === id);
    if (!e || e.data.status !== deStatus) return null;
    await gravar(e.msgId, { ...e.data, ...mudanca });
    return obter(tipo, id);
  });
}

function remover(tipo, id) {
  return comLock(async () => {
    const e = entradas(tipo).find(x => x.data.id === id);
    if (!e) return;
    await apagarMsg(e.msgId);
  });
}

// ---------- Keys de licença (uma por pedido/amostra) ----------

function acharRegistroKey(refId) {
  const alvo = String(refId);
  return obter('pedido', alvo.toUpperCase()) || obter('amostra', alvo.toUpperCase());
}

// Gera a key UMA vez por registro. Reenviar o mesmo ID devolve a mesma key;
// outro ID é recusado até o dono liberar.
function travarKey(refId, machineId, gerar) {
  return comLock(async () => {
    const reg = acharRegistroKey(refId);
    if (!reg) return { ok: false, erro: 'Pedido não encontrado ou expirado.' };
    if (!reg.keyHoras) return { ok: false, erro: 'Este pedido não tem key.' };
    if (reg.key) {
      if (reg.machineId === machineId) return { ok: true, novo: false, reg };
      return { ok: false, travado: true, erro: 'Este pedido já gerou a key para outro ID. Fale com o vendedor se precisar trocar.' };
    }
    const g = gerar(machineId, reg.keyHoras);
    const tipo = reg.__tipo;
    const atualizado = await atualizarInterno(tipo, reg.id, { machineId, key: g.key, keyEm: Date.now(), keyExpira: g.expiraEm });
    return { ok: true, novo: true, reg: atualizado };
  });
}

function liberarKey(refId) {
  return comLock(async () => {
    const reg = acharRegistroKey(refId);
    if (!reg) return null;
    const total = (reg.keysLiberadas || 0) + 1;
    return atualizarInterno(reg.__tipo, reg.id, { machineId: null, key: null, keyEm: null, keyExpira: null, keysLiberadas: total });
  });
}

// ---------- Vendas / relatório ----------

function getVendas() {
  const vendas = [];
  for (const { data } of entradas('pedido')) {
    if (data.status === 'entregue') {
      vendas.push({ produto: data.produto, valor: data.valor, usuario: data.usuarioTag, timestamp: data.entregueEm || data.timestamp });
    }
  }
  for (const { data } of entradas('venda')) vendas.push(data); // vendas da versão antiga
  return vendas;
}

module.exports = {
  ErroLoja,
  iniciar, tentarNovamente, estaPronto, erroInicio,
  getConfig, salvarConfig,
  getProdutos, getProduto, criarProduto, editarProduto, deletarProduto, semEstoque,
  adicionarCard, removerCards,
  getPedido, getPedidosAtivos, criarPedido, marcarAvisou, cancelarPedido, confirmarPedido,
  getVendas,
  novoId, listar, obter, criar, atualizar, remover, mudarSeStatus,
  acharRegistroKey, travarKey, liberarKey,
};
