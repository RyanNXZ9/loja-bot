// Polling de pagamentos Z-Pay (entrega automática).
// Roda a cada 15 segundos. Para cada pedido zpay:pendente,
// checa se foi pago e entrega automaticamente.

const db = require('./db');
const loja = require('./loja');
const zpay = require('./zpay');

const INTERVALO_MS = 15 * 1000;       // checa a cada 15s
const EXPIRA_MS    = 30 * 60 * 1000;  // desiste após 30 minutos sem pagamento

let rodando = false;
let timer = null;

async function checarPedidosZPay(client) {
  if (rodando) return;
  rodando = true;
  try {
    const pedidos = db.getPedidosAtivos().filter(p => p.zpayId && p.zpayStatus === 'zpay:pendente');

    for (const pedido of pedidos) {
      try {
        // Tempo esgotado: cancela o pedido automaticamente
        if (Date.now() - pedido.timestamp > EXPIRA_MS) {
          await db.cancelarPedido(pedido.id);
          console.log(`[zpay] pedido #${pedido.id} expirado sem pagamento, cancelado.`);
          continue;
        }

        const status = await zpay.checarPagamento(pedido.zpayId);

        if (status === 'paid') {
          console.log(`[zpay] pagamento confirmado para pedido #${pedido.id}, entregando...`);
          // Muda status para "avisou" antes de entregar (compatível com o fluxo existente)
          await db.marcarAvisou(pedido.id).catch(() => {});
          const r = await loja.entregarPedido(client, pedido.id);
          if (r.ok) {
            console.log(`[zpay] pedido #${pedido.id} entregue automaticamente. Via: ${r.via}`);
          } else {
            console.error(`[zpay] falha ao entregar pedido #${pedido.id}: ${r.erro}`);
          }
        }
        // status === 'pending' ou 'erro': não faz nada, tenta de novo no próximo ciclo
      } catch (err) {
        console.error(`[zpay] erro ao processar pedido #${pedido.id}:`, err.message);
      }

      // Pequena pausa entre pedidos para não sobrecarregar a API
      await new Promise(r => setTimeout(r, 500));
    }
  } catch (err) {
    console.error('[zpay-poller] erro geral:', err.message);
  } finally {
    rodando = false;
  }
}

function iniciar(client) {
  if (timer) return;
  timer = setInterval(() => checarPedidosZPay(client), INTERVALO_MS);
  console.log('[zpay-poller] iniciado (intervalo: 15s).');
}

function parar() {
  if (timer) { clearInterval(timer); timer = null; }
}

module.exports = { iniciar, parar };
