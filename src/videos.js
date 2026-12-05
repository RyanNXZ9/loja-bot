// Vídeos do YouTube pelo feed RSS público (sem chave de API e sem biblioteca extra).
// Só guarda os ids dos últimos vídeos vistos. Confere quando você manda ou a cada X horas.

const axios = require('axios');
const db = require('./db');
const ui2 = require('./ui2');
const { ownerIds } = require('./config');

const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; LojaBot/3)', 'Accept-Language': 'pt-BR,pt;q=0.9' };
const MAX_POR_CONFERENCIA = 3;
const MAX_VISTOS = 15;

const decodificar = s => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function lerFeed(xml) {
  const texto = String(xml || '');
  const partes = texto.split('<entry>');
  const nome = decodificar(((partes[0].match(/<title>([^<]*)<\/title>/) || [])[1]) || '');
  const videos = [];
  for (const e of partes.slice(1)) {
    const id = (e.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/) || [])[1];
    if (!id) continue;
    videos.push({
      id,
      titulo: decodificar((e.match(/<title>([^<]*)<\/title>/) || [])[1] || 'Vídeo novo'),
      publicado: (e.match(/<published>([^<]*)<\/published>/) || [])[1] || '',
    });
  }
  return { nome, videos };
}

async function buscarFeed(canalYt) {
  const r = await axios.get(`https://www.youtube.com/feeds/videos.xml?channel_id=${canalYt}`, {
    timeout: 10000, responseType: 'text', maxContentLength: 600000, headers: UA,
  });
  return lerFeed(r.data);
}

// Aceita: ID (UC…), link /channel/UC…, @nome ou link do canal
async function resolverCanal(txt) {
  const t = String(txt || '').trim();
  const direto = t.match(/(UC[\w-]{22})/);
  if (direto) return direto[1];
  let url = null;
  if (/^@[\w.-]+$/.test(t)) url = `https://www.youtube.com/${t}`;
  else if (/youtube\.com\//i.test(t)) url = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  if (!url) return null;
  const r = await axios.get(url, { timeout: 10000, responseType: 'text', maxContentLength: 4_000_000, headers: UA });
  const html = String(r.data);
  const m = html.match(/"channelId":"(UC[\w-]{22})"/) || html.match(/channel_id=(UC[\w-]{22})/) || html.match(/youtube\.com\/channel\/(UC[\w-]{22})/);
  return m ? m[1] : null;
}

const linkVideo = id => `https://www.youtube.com/watch?v=${id}`;

async function publicar(client, texto) {
  const cfg = db.getConfig();
  if (!cfg.canalVideos) throw new db.ErroLoja('Defina o canal #videos primeiro (📺 Vídeos → 📍 Canal #videos).');
  const canal = await client.channels.fetch(cfg.canalVideos);
  return canal.send({ content: texto, allowedMentions: { parse: [] } });
}

const publicarVideo = (client, nomeCanal, id) => publicar(client, `🎬 **${nomeCanal}** lançou um vídeo novo!\n${linkVideo(id)}`);

async function enviarParaAprovacao(client, fonte, video) {
  const pend = await db.criar('videoPend', { videoId: video.id, titulo: video.titulo, canalNome: fonte.nome }, 'V', 4);
  const payload = ui2.avisoVideo(pend);
  const cfg = db.getConfig();
  try {
    if (!cfg.canalAvisos) throw new Error('sem canal de avisos');
    const canal = await client.channels.fetch(cfg.canalAvisos);
    await canal.send(payload);
  } catch {
    // sem canal de avisos: manda por mensagem privada ao dono
    const dono = await client.users.fetch(ownerIds()[0]);
    await dono.send(payload);
  }
}

// Confere uma fonte e publica (ou manda para aprovação) o que for novo. Devolve quantos vídeos novos achou.
async function verificarFonte(client, fonte, agora = Date.now()) {
  let feed;
  try {
    feed = await buscarFeed(fonte.canalYt);
  } catch (err) {
    await db.atualizar('fonte', fonte.id, { ultimoErro: `Não consegui ler o feed: ${err.message}`, ultimaCheck: agora, proxCheck: agora + Math.max(fonte.intervaloH, 1) * 3600 * 1000 });
    return { novos: 0, erro: err.message };
  }

  const vistos = new Set(fonte.vistos || []);
  const novos = feed.videos.filter(v => !vistos.has(v.id)).slice(0, MAX_POR_CONFERENCIA).reverse(); // mais antigo primeiro
  for (const v of novos) {
    if (fonte.aprovar) await enviarParaAprovacao(client, fonte, v);
    else await publicarVideo(client, fonte.nome, v.id);
  }

  const todos = [...new Set([...feed.videos.map(v => v.id), ...(fonte.vistos || [])])].slice(0, MAX_VISTOS);
  await db.atualizar('fonte', fonte.id, {
    vistos: todos, ultimaCheck: agora, ultimoErro: null, nome: feed.nome || fonte.nome,
    proxCheck: fonte.intervaloH > 0 ? agora + fonte.intervaloH * 3600 * 1000 : null,
  });
  return { novos: novos.length };
}

// Cadastro: marca os vídeos atuais como "já vistos" para não postar vídeos antigos
async function cadastrarFonte(texto, { intervaloH, aprovar }) {
  const canalYt = await resolverCanal(texto);
  if (!canalYt) throw new db.ErroLoja('Não consegui descobrir o ID desse canal. Cole o ID que começa com **UC…** (em youtube.com/account_advanced) ou o link completo do canal.');
  if (db.listar('fonte').some(f => f.canalYt === canalYt)) throw new db.ErroLoja('Esse canal já está cadastrado.');
  let feed;
  try { feed = await buscarFeed(canalYt); } catch (err) { throw new db.ErroLoja(`Não consegui ler o feed desse canal (${err.message}).`); }
  const agora = Date.now();
  return db.criar('fonte', {
    canalYt, nome: feed.nome || canalYt, intervaloH, aprovar, vistos: feed.videos.map(v => v.id).slice(0, MAX_VISTOS), ultimaCheck: agora,
    proxCheck: intervaloH > 0 ? agora + intervaloH * 3600 * 1000 : null,
  }, 'Y', 3);
}

// Posta o vídeo mais recente da fonte, mesmo que já tenha sido visto
async function postarUltimo(client, fonte) {
  const feed = await buscarFeed(fonte.canalYt);
  if (!feed.videos.length) throw new db.ErroLoja('Esse canal não tem vídeos no feed.');
  await publicarVideo(client, fonte.nome, feed.videos[0].id);
  return feed.videos[0];
}

async function verificarTodas(client) {
  let total = 0;
  const erros = [];
  for (const f of db.listar('fonte')) {
    const r = await verificarFonte(client, f);
    total += r.novos;
    if (r.erro) erros.push(`${f.nome}: ${r.erro}`);
  }
  return { total, erros };
}

async function tick(client, agora = Date.now()) {
  if (!db.estaPronto()) return;
  const cfg = db.getConfig();
  if (!cfg.canalVideos) return;
  for (const f of db.listar('fonte')) {
    if (f.intervaloH > 0 && f.proxCheck && f.proxCheck <= agora) {
      try { await verificarFonte(client, f, agora); } catch (err) { console.error(`[vídeos ${f.nome}]`, err.message); }
    }
  }
}

module.exports = { lerFeed, resolverCanal, cadastrarFonte, verificarFonte, verificarTodas, postarUltimo, publicar, publicarVideo, tick, linkVideo };
