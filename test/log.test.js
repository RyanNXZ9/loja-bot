const test = require('node:test');
const assert = require('node:assert/strict');
const { erroSeguro } = require('../src/log');

test('erros HTTP não incluem credenciais, requisição ou dados da resposta', () => {
  const privado = 'conteudo-privado-ficticio';
  const erro = Object.assign(new Error(privado), {
    code: 'ERR_BAD_REQUEST',
    config: { headers: { Authorization: privado }, url: privado, data: privado },
    response: { status: 401, data: { secret: privado, comprador: privado } },
  });
  const texto = erroSeguro(erro);
  assert.equal(texto, 'HTTP 401; ERR_BAD_REQUEST');
  assert.equal(texto.includes(privado), false);
});

test('campos arbitrários e códigos fora do limite não entram no diagnóstico', () => {
  const privado = 'conteudo-privado-ficticio';
  for (const erro of [
    null, undefined, privado, new Error(privado),
    { code: privado, status: privado, name: privado },
    { code: 1000000, response: { status: 999, data: privado } },
    { code: -1, response: { status: '401' } },
  ]) assert.equal(erroSeguro(erro), 'Falha sem detalhes sensíveis.');
});

test('códigos operacionais reconhecidos continuam disponíveis', () => {
  assert.equal(erroSeguro({ code: 'ETIMEDOUT' }), 'ETIMEDOUT');
  assert.equal(erroSeguro({ code: 50013, status: 403 }), 'HTTP 403; código 50013');
});
