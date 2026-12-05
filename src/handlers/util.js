// Pequenas ajudas compartilhadas pelos handlers
const { urlValida } = require('../config');

const campo = (i, id) => String(i.fields.getTextInputValue(id) || '').trim();

// Confirma a interação para poder trabalhar com calma (a API só dá 3 segundos).
async function ack(i) {
  if (i.isModalSubmit() && !i.isFromMessage()) await i.deferReply({ ephemeral: true });
  else await i.deferUpdate();
}

// Lê um campo de link: vazio = null; inválido = adiciona erro
function lerUrl(i, id, nome, erros) {
  const v = campo(i, id);
  if (!v) return null;
  if (!urlValida(v)) { erros.push(`• ${nome}: o link precisa começar com http:// ou https://`); return null; }
  return v;
}

module.exports = { campo, ack, lerUrl };
