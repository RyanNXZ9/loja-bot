// Utilidades compartilhadas (sem dependências)

// OWNER_ID aceita vários IDs separados por vírgula (ex.: você e um sócio).
function ownerIds() {
  return (process.env.OWNER_ID || '').split(/[,\s]+/).filter(Boolean);
}
function isOwner(user) {
  return ownerIds().includes(user.id);
}

function urlValida(s) {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

// Links de upload do Discord expiram depois de um tempo.
function avisoUrl(url) {
  if (!url) return '';
  try {
    const h = new URL(url).hostname;
    if (h.includes('discordapp.') || h === 'discord.com' || h.endsWith('.discord.com')) {
      return '\n⚠️ Links do Discord **expiram** com o tempo. Para ficar permanente, hospede a imagem em imgur.com, imgbb.com ou postimages.org.';
    }
  } catch {}
  return '';
}

function brl(v) {
  return `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
}

// Preço para listas: produto com planos mostra "a partir de" o plano mais barato
function precoResumo(p) {
  const pl = (p && p.planos) || [];
  if (!pl.length) return brl(p.preco);
  return `a partir de ${brl(Math.min(...pl.map(x => x.p)))}`;
}

function cortar(s, n) {
  s = String(s ?? '');
  return s.length <= n ? s : s.slice(0, Math.max(0, n - 1)) + '…';
}

// ---- Entradas digitadas pelo dono nos formulários ----

// "29,90" | "R$ 29,90" | "1.250,50" | "1.250" (= 1250) | "10.5"
function parsePreco(txt) {
  let s = String(txt ?? '').toLowerCase().replace(/r\$/g, '').replace(/\s/g, '');
  if (!s || !/^[\d.,]+$/.test(s)) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  if (!(n >= 0.01 && n <= 999999.99)) return null;
  return Math.round(n * 100) / 100;
}

// vazio = ilimitado | número = quantidade (0 = esgotado)
function parseEstoque(txt) {
  const s = String(txt ?? '').trim();
  if (s === '') return { ok: true, valor: null };
  if (/^\d{1,6}$/.test(s)) return { ok: true, valor: parseInt(s, 10) };
  return { ok: false };
}

const COR_NOMES = {
  verde: '#00c853', azul: '#2196f3', roxo: '#9c27b0', vermelho: '#f44336',
  amarelo: '#ffc107', dourado: '#f5b301', laranja: '#ff9800', rosa: '#e91e63',
  preto: '#212121', branco: '#f5f5f5', cinza: '#9e9e9e', ciano: '#00bcd4',
};

// "azul" | "#2196f3" | "2196f3" | "#fff" -> "#2196f3"
function parseCor(txt) {
  const s = String(txt ?? '').trim().toLowerCase();
  if (COR_NOMES[s]) return COR_NOMES[s];
  const m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  return '#' + h;
}

function corInt(hex, padrao = 0x00c853) {
  return /^#[0-9a-f]{6}$/i.test(hex || '') ? parseInt(hex.slice(1), 16) : padrao;
}

// ---- Horário de Brasília (UTC-3, sem horário de verão) ----
const BR_OFFSET = -3 * 3600 * 1000;
function inicioDoDia(agora = Date.now()) {
  return Math.floor((agora + BR_OFFSET) / 86400000) * 86400000 - BR_OFFSET;
}
function inicioDoMes(agora = Date.now()) {
  const d = new Date(agora + BR_OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - BR_OFFSET;
}

module.exports = {
  ownerIds, isOwner, urlValida, avisoUrl, brl, cortar, precoResumo,
  parsePreco, parseEstoque, parseCor, corInt, COR_NOMES,
  inicioDoDia, inicioDoMes,
};
