// Anúncios programados. Um único relógio (a cada 60 s) confere o que está na hora de postar.
// A programação fica salva no canal de dados, então reiniciar o bot não perde nada.

const db = require('./db');
const ui = require('./ui');
const ui2 = require('./ui2');
const { inicioDoDia } = require('./config');

const BR = -3 * 3600 * 1000;
const ESPACO_ENTRE_ENVIOS_MS = 5 * 60 * 1000; // nunca dois anúncios colados
const MIN_CARGO_MIN = 60; // menção em cargo: no mínimo 1 h entre envios
const MIN_GERAL_MIN = 1;
let ultimoEnvio = 0;

const horaBRT = ms => {
  const d = new Date(ms + BR);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
};

// "6" | "6h" | "0,5" (horas) | "30min" | "12:00, 20:00" (horários fixos)
function parseRepeticao(txt) {
  const s = String(txt || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (s.includes(':')) {
    const partes = s.split(/[,;\s]+/).filter(Boolean);
    const horarios = [];
    for (const p of partes) {
      const m = p.match(/^(\d{1,2}):(\d{2})$/);
      if (!m || +m[1] > 23 || +m[2] > 59) return null;
      horarios.push(`${m[1].padStart(2, '0')}:${m[2]}`);
    }
    if (!horarios.length || horarios.length > 12) return null;
    return { horarios: [...new Set(horarios)].sort() };
  }
  const min = s.match(/^(\d{1,5})\s*(min|m)$/);
  if (min) return +min[1] >= MIN_GERAL_MIN ? { intervaloMin: +min[1] } : null;
  const h = s.match(/^(\d+(?:[.,]\d+)?)\s*h?$/);
  if (h) {
    const m = Math.round(parseFloat(h[1].replace(',', '.')) * 60);
    return m >= MIN_GERAL_MIN && m <= 60 * 24 * 30 ? { intervaloMin: m } : null;
  }
  return null;
}

// "9-22" | "9h-22h" | "0-0" (o dia todo) | vazio = 9-22
function parseJanela(txt) {
  const s = String(txt || '').trim().toLowerCase();
  if (!s) return { janelaIni: 9, janelaFim: 22 };
  const m = s.replace(/h/g, '').match(/^(\d{1,2})\s*[-–a]\s*(\d{1,2})$/);
  if (!m || +m[1] > 24 || +m[2] > 24) return null;
  const ini = +m[1] % 24;
  const fim = +m[2] % 24;
  return { janelaIni: ini, janelaFim: fim };
}

function dentroDaJanela(ms, ini, fim) {
  if (ini === fim) return true;
  const h = horaBRT(ms);
  return ini < fim ? h >= ini && h < fim : h >= ini || h < fim;
}

// Primeiro instante permitido a partir de ms
function ajustarJanela(ms, ini, fim) {
  if (dentroDaJanela(ms, ini, fim)) return ms;
  let dia = inicioDoDia(ms);
  for (let i = 0; i < 3; i++) {
    const cand = dia + ini * 3600 * 1000;
    if (cand >= ms) return cand;
    dia += 86400 * 1000;
  }
  return ms;
}

function proximoHorario(horarios, agora) {
  const dia = inicioDoDia(agora);
  for (let d = 0; d < 2; d++) {
    for (const h of horarios) {
      const [hh, mm] = h.split(':').map(Number);
      const t = dia + d * 86400 * 1000 + (hh * 60 + mm) * 60 * 1000;
      if (t > agora) return t;
    }
  }
  return agora + 86400 * 1000;
}

function calcProx(a, agora = Date.now()) {
  if (a.horarios && a.horarios.length) return proximoHorario(a.horarios, agora);
  return ajustarJanela(agora + a.intervaloMin * 60 * 1000, a.janelaIni, a.janelaFim);
}

// Regras de frequência. @everyone: sem limite (só avisa). Cargo: mínimo de 1 h.
function validarFrequencia(a) {
  if (a.mencao === 'cargo' && a.cargoId) {
    const min = a.horarios && a.horarios.length ? 1440 / a.horarios.length : a.intervaloMin;
    if (min < MIN_CARGO_MIN) return 'Para menção em cargo, o intervalo mínimo é de 1 hora.';
  }
  return null;
}

async function apagarRef(client, ref) {
  if (!ref) return;
  try {
    const canal = await client.channels.fetch(ref.c);
    const msg = await canal.messages.fetch(ref.m);
    await msg.delete();
  } catch {}
}

async function enviarAnuncio(client, a, agora = Date.now()) {
  const cfg = db.getConfig();
  const canal = await client.channels.fetch(a.canalId);

  let payload;
  if (a.produtoId) {
    const p = db.getProduto(a.produtoId);
    if (!p) throw new db.ErroLoja('O produto deste anúncio foi excluído.');
    payload = ui.cardProduto(p, cfg);
  } else {
    payload = { embeds: [ui2.embedAnuncio(a, cfg)] };
  }

  if (a.mencao === 'everyone') {
    payload.content = '@everyone';
    payload.allowedMentions = { parse: ['everyone'] };
  } else if (a.mencao === 'cargo' && a.cargoId) {
    payload.content = `<@&${a.cargoId}>`;
    payload.allowedMentions = { roles: [a.cargoId] };
  } else {
    payload.allowedMentions = { parse: [] };
  }

  const msg = await canal.send(payload);
  if (a.apagarAnterior !== false) await apagarRef(client, a.ultimo); // só depois de o novo sair
  ultimoEnvio = agora;
  return db.atualizar('anuncio', a.id, { ultimo: { c: canal.id, m: msg.id }, enviadoEm: agora, proxEnvio: calcProx(a, agora), ultimoErro: null });
}

async function tick(client, agora = Date.now()) {
  if (!db.estaPronto()) return;

  if (agora - ultimoEnvio >= ESPACO_ENTRE_ENVIOS_MS) {
    const devidos = db.listar('anuncio').filter(a => a.ativo && a.canalId && a.proxEnvio && a.proxEnvio <= agora).sort((x, y) => x.proxEnvio - y.proxEnvio);
    const a = devidos[0];
    if (a) {
      // fora da janela (por exemplo, o bot ficou desligado): só reagenda
      if (!(a.horarios && a.horarios.length) && !dentroDaJanela(agora, a.janelaIni, a.janelaFim)) {
        await db.atualizar('anuncio', a.id, { proxEnvio: ajustarJanela(agora, a.janelaIni, a.janelaFim) });
      } else {
        try {
          await enviarAnuncio(client, a, agora);
        } catch (err) {
          console.error(`[anúncio ${a.nome}]`, err.message);
          await db.atualizar('anuncio', a.id, { ultimoErro: err.message, proxEnvio: agora + 30 * 60 * 1000 }).catch(() => {});
        }
      }
    }
  }
}

module.exports = {
  parseRepeticao, parseJanela, dentroDaJanela, ajustarJanela, calcProx, validarFrequencia,
  enviarAnuncio, tick, _zerarEspaco: () => { ultimoEnvio = 0; },
};
