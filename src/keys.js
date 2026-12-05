// Gerador de keys de licença, compatível com o KeyGenerator.cs / LicenseManager.cs do programa.
// key = SHA256(idDoPC + dataDeExpiração + horas + SALT), 20 primeiros caracteres em 5 blocos de 4.
// O SALT vem de LICENSE_SALT (.env): nunca fica escrito no código do bot.

const crypto = require('crypto');

const DURACOES = [
  { horas: 24,   nome: '1 dia' },
  { horas: 168,  nome: '7 dias' },
  { horas: 720,  nome: '1 mês (30 dias)' },
  { horas: 2160, nome: '3 meses (90 dias)' },
  { horas: 4320, nome: '6 meses (180 dias)' },
  { horas: 8760, nome: '1 ano (365 dias)' },
];

const nomeDuracao = h => (DURACOES.find(d => d.horas === h) || { nome: `${h} horas` }).nome;

// O dotenv corta o valor no primeiro "#" quando ele nao esta entre aspas
// (ex.: LICENSE_SALT=AbC#123... vira "AbC"). Por isso limpamos espacos/aspas e
// exigimos um tamanho plausivel: o SALT do programa tem 20 caracteres.
const SALT_MIN = 16;
function salt() {
  let s = String(process.env.LICENSE_SALT || '').trim();
  if (s.length >= 2) {
    const a = s[0], b = s[s.length - 1];
    if ((a === '"' && b === '"') || (a === "'" && b === "'")) s = s.slice(1, -1);
  }
  return s;
}
const saltOk = () => salt().length >= SALT_MIN;

// O ID que aparece no programa: 32 caracteres hexadecimais (aceita 16 também)
function validarId(txt) {
  const s = String(txt || '').trim().toUpperCase();
  return /^([0-9A-F]{16}|[0-9A-F]{32})$/.test(s) ? s : null;
}

// Retorna a data no formato YYYY-MM-DD no fuso de Brasília (UTC-3, sem horário de verão).
// O C# usa DateTime.Now no PC do cliente (que está em UTC-3), então o cálculo deve ser
// feito diretamente sobre o timestamp UTC sem deslocar nada extra.
function dataBrasilia(ms) {
  // Converte para "hora local" de Brasília: subtrai 3h do UTC para obter o offset correto.
  const d = new Date(ms + (-3 * 3600 * 1000));
  const ano = d.getUTCFullYear();
  const mes = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dia = String(d.getUTCDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function gerarKey(machineId, horas, agora = Date.now()) {
  if (!saltOk()) {
    throw new Error(
      `LICENSE_SALT ausente ou truncado (${salt().length} caracteres; mínimo ${SALT_MIN}). ` +
      'No .env use LICENSE_SALT="seu_salt_aqui" entre aspas — sem aspas o "#" corta o valor.'
    );
  }
  const expiraEm = agora + horas * 3600 * 1000;
  const dataExpiracao = dataBrasilia(expiraEm);
  const hash = crypto
    .createHash('sha256')
    .update(machineId + dataExpiracao + String(horas) + salt(), 'utf8')
    .digest('hex')
    .toUpperCase();
  const key = [0, 1, 2, 3, 4].map(i => hash.slice(i * 4, i * 4 + 4)).join('-');
  return { key, dataExpiracao, expiraEm };
}

// Fingerprint do SALT: 8 caracteres, enviado junto com a key no painel do dono
// para checar se o bot e o programa usam o mesmo SALT sem revelar o SALT em si.
function saltFingerprint() {
  if (!saltOk()) return null;
  return crypto.createHash('sha256').update('fp:' + salt()).digest('hex').slice(0, 8).toUpperCase();
}

module.exports = { DURACOES, nomeDuracao, saltOk, salt, SALT_MIN, validarId, gerarKey, dataBrasilia, saltFingerprint };
