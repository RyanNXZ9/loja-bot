// Integração com a Z-Pay (zpaysolution.com)
// Usa: POST /payments para criar cobrança, polling de /payments/{id} para confirmar.
// O fluxo de key e salt NÃO é alterado por este módulo.

const axios = require('axios');
const { erroSeguro } = require('./log');

const BASE = 'https://zpaysolution.com/api/v1';
const TAXA_ENTREGA_AUTO = 2.00; // R$ 2,00 de taxa de saque Z-Pay (entrega automática)

function headers() {
  return {
    'client-id': process.env.ZPAY_CLIENT_ID || '',
    'client-secret': process.env.ZPAY_CLIENT_SECRET || '',
    'Content-Type': 'application/json',
  };
}

function ativo() {
  return Boolean(process.env.ZPAY_CLIENT_ID && process.env.ZPAY_CLIENT_SECRET);
}

// Cria uma cobrança Pix na Z-Pay.
// Retorna { ok, paymentId, copyPaste, qrCodeBase64 } ou { ok: false, erro }.
async function criarCobranca({ valor, payerName, descricao }) {
  if (!ativo()) return { ok: false, erro: 'Z-Pay não configurada no .env.' };
  try {
    const { data } = await axios.post(
      `${BASE}/payments`,
      { amount: Number(valor.toFixed(2)), payerName: String(payerName || 'Cliente'), description: String(descricao) },
      { headers: headers(), timeout: 10000 }
    );
    return {
      ok: true,
      paymentId: data.paymentId,
      copyPaste: data.copyPaste,
      qrCodeBase64: data.qrCodeBase64 || null,
    };
  } catch (err) {
    console.error('[zpay] erro ao criar cobrança:', erroSeguro(err));
    return { ok: false, erro: 'Falha ao gerar cobrança Z-Pay. Tente de novo.' };
  }
}

// Checa se um pagamento foi pago E confirma ele na Z-Pay.
// Retorna 'paid' | 'pending' | 'erro'
//
// Lógica real do endpoint /approve:
//   200           = pago, confirmado agora
//   409 + "ainda não confirmado" = NÃO pago ainda (pendente)
//   409 + outro motivo = já foi confirmado antes (considerar pago)
async function checarPagamento(paymentId) {
  if (!ativo()) return 'erro';
  try {
    await axios.post(
      `${BASE}/payments/${paymentId}/approve`,
      {},
      { headers: headers(), timeout: 8000 }
    );
    return 'paid'; // 200: pago e confirmado agora
  } catch (err) {
    if (err.response && err.response.status === 409) {
      const body = err.response.data || {};
      const msg = String(body.error || body.message || '').toLowerCase();
      // "ainda não confirmado" = realmente pendente
      if (msg.includes('ainda') || msg.includes('n') || body.status === 'pending') return 'pending';
      // 409 com outro motivo = provavelmente já foi aprovado antes
      return 'paid';
    }
    console.error('[zpay] erro ao checar pagamento:', erroSeguro(err));
    return 'erro';
  }
}

// Gera URL pública de QR Code a partir do copia-e-cola.
// Usa api.qrserver.com (grátis, sem auth). Zero RAM: só monta a URL, o Discord baixa a imagem.
function qrUrl(copyPaste) {
  if (!copyPaste) return null;
  return `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(copyPaste)}`;
}

module.exports = { ativo, TAXA_ENTREGA_AUTO, criarCobranca, checarPagamento, qrUrl };
