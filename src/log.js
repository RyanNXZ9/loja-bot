// Erros HTTP podem incluir headers, corpo, URL e dados pessoais do pedido.
// O diagnóstico recebe somente códigos limitados, sem serializar a requisição.
const CODIGOS_REDE = new Set([
  'ECONNABORTED', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND',
  'ETIMEDOUT', 'EAI_AGAIN', 'ERR_NETWORK', 'ERR_CANCELED',
  'ERR_BAD_REQUEST', 'ERR_BAD_RESPONSE', 'ERR_INVALID_TOKEN',
]);

function erroSeguro(err) {
  const detalhes = [];
  const status = err?.response?.status ?? err?.status;
  if (Number.isInteger(status) && status >= 100 && status <= 599) detalhes.push(`HTTP ${status}`);
  const code = err?.code;
  if (Number.isInteger(code) && code >= 0 && code <= 999999) detalhes.push(`código ${code}`);
  else if (CODIGOS_REDE.has(code)) detalhes.push(code);
  return detalhes.length ? detalhes.join('; ') : 'Falha sem detalhes sensíveis.';
}

module.exports = { erroSeguro };
