// Gerador de "Pix Copia e Cola" (BR Code) com valor e identificador do pedido.

function tlv(id, valor) {
  return id + String(valor.length).padStart(2, '0') + valor;
}

// CRC16-CCITT (poly 0x1021, init 0xFFFF), exigido pelo Banco Central
function crc16(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function limpar(texto, max) {
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .toUpperCase()
    .trim()
    .slice(0, max);
}

// Ajeita formatos comuns digitados pelo dono (CPF/CNPJ com pontos, telefone com parênteses)
function normalizarChave(txt) {
  const s = String(txt ?? '').trim();
  if (s.includes('@')) return s;
  if (/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(s) || /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(s)) return s.replace(/\D/g, '');
  if (/^\+?[\d\s()-]+$/.test(s) && (s.includes('(') || s.startsWith('+'))) {
    const d = s.replace(/\D/g, '');
    return '+' + (d.startsWith('55') && d.length >= 12 ? d : '55' + d);
  }
  return s;
}

function gerarPayload({ chave, nome, cidade, valor, txid }) {
  const conta = tlv('00', 'br.gov.bcb.pix') + tlv('01', String(chave).trim());
  const id = String(txid || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';

  const corpo =
    tlv('00', '01') +
    tlv('26', conta) +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('54', Number(valor).toFixed(2)) +
    tlv('58', 'BR') +
    tlv('59', limpar(nome, 25) || 'LOJA') +
    tlv('60', limpar(cidade, 15) || 'BRASIL') +
    tlv('62', tlv('05', id)) +
    '6304';

  return corpo + crc16(corpo);
}

module.exports = { gerarPayload, crc16, normalizarChave };
