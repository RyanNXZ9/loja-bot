// Limpeza automática dos tópicos de amostra.
//
// - Pedido "aberto" (o cliente abriu o tópico e não mandou o comprovante) parado por mais de 1h:
//   o tópico é apagado, o pedido vira "fechado" e o cliente recebe 1 DM avisando que pode reabrir.
// - Pedido "enviado" (esperando você aprovar/rejeitar) nunca é fechado aqui.
// - Sobras: tópicos "amostra-..." sem pedido em andamento e parados há mais de 1h também são apagados.
//
// Roda 30 segundos depois do bot ligar e depois a cada 5 minutos. (O Discloud reinicia o bot de vez em
// quando: com a verificação só a cada 10 min contados do zero, uma reinicialização frequente
// impediria a limpeza de acontecer.)

const db = require('./db');
const loja = require('./loja');
const ui = require('./ui');
const { ownerIds } = require('./config');

const DISCORD_EPOCH = 1420070400000n;
const INATIVIDADE_MS = 60 * 60 * 1000; // 1 hora
const INTERVALO_MS = 5 * 60 * 1000;
const PRIMEIRA_MS = 30 * 1000;

let rodando = false;
let timer = null;
let avisouPermissao = false;

const tsDoSnowflake = id => Number((BigInt(id) >> 22n) + DISCORD_EPOCH);

// Momento da última mensagem do tópico (ou da criação, se estiver vazio)
function ultimaAtividade(canal) {
  const base = tsDoSnowflake(canal.id);
  return canal.lastMessageId ? Math.max(base, tsDoSnowflake(canal.lastMessageId)) : base;
}

const inativo = canal => Date.now() - ultimaAtividade(canal) > INATIVIDADE_MS;

// Se o bot não puder apagar tópicos, avisa o dono UMA vez (por execução do bot).
async function avisarPermissao(client) {
  if (avisouPermissao) return;
  avisouPermissao = true;
  const payload = {
    content: '',
    embeds: [ui.embedMensagem('⚠️ Não consegui apagar um tópico de amostra', 'O bot precisa da permissão **Gerenciar tópicos** no canal da campanha para apagar os tópicos inativos. Enquanto isso ele só **arquiva e tranca** o tópico.', ui.COR_AVISO)],
    components: [],
  };
  try {
    const cfg = db.getConfig();
    if (!cfg.canalAvisos) throw new Error('sem canal de avisos');
    const canal = await client.channels.fetch(cfg.canalAvisos);
    await canal.send(payload);
  } catch {
    await loja.tentarDM(client, ownerIds()[0], payload);
  }
}

// Apaga o tópico; se não puder, tranca e arquiva (não fica aberto para o cliente).
async function encerrarTopico(client, canal, motivo) {
  try {
    await canal.delete(motivo);
    return 'apagado';
  } catch (err) {
    console.error(`[limpeza] não consegui APAGAR o tópico ${canal.id} (${canal.name}): ${err.message}`);
    avisarPermissao(client).catch(() => {});
  }
  try {
    if (!canal.locked) await canal.setLocked(true, motivo).catch(() => {});
    if (!canal.archived) await canal.setArchived(true, motivo);
    return 'arquivado';
  } catch (err) {
    console.error(`[limpeza] não consegui nem arquivar o tópico ${canal.id}: ${err.message}`);
    return 'falhou';
  }
}

async function fecharPorInatividade(client) {
  for (const a of db.listar('amostra').filter(x => x.status === 'aberto')) {
    try {
      let canal = null;
      let sumiu = !a.threadId;
      if (a.threadId) {
        try {
          canal = await client.channels.fetch(a.threadId);
        } catch (e) {
          if (e.code === 10003 || e.status === 404) sumiu = true;
          else continue; // erro de rede/permissão: tenta de novo no próximo ciclo
        }
      }
      if (canal && !inativo(canal)) continue;

      const mudou = await db.mudarSeStatus('amostra', a.id, 'aberto', { status: 'fechado', fechadoEm: Date.now() });
      if (!mudou) continue;
      if (canal) await encerrarTopico(client, canal, 'Tópico de amostra inativo por mais de 1h');
      if (sumiu) continue; // tópico já tinha sido apagado à mão: só libera o cliente para tentar de novo

      const onde = a.canalId ? ` em <#${a.canalId}>` : '';
      await loja.tentarDM(client, a.userId, {
        content: '',
        embeds: [ui.embedMensagem('⏰ Tópico fechado por inatividade', `Seu pedido de amostra **${a.campTitulo || ''}** foi fechado porque ficou mais de **1 hora** sem resposta.\n\nSem problema: é só tocar em **🎁 Pegar amostra**${onde} para abrir um novo tópico quando quiser.`, ui.COR_AVISO)],
        components: [],
      });
      console.log(`[limpeza] pedido ${a.id} fechado por inatividade`);
    } catch (err) {
      console.error(`[limpeza] erro no pedido ${a.id}:`, err.message);
    }
  }
}

async function limparSobras(client) {
  const guild = await client.guilds.fetch(process.env.GUILD_ID);
  const { threads } = await guild.channels.fetchActiveThreads();
  for (const [, c] of threads) {
    try {
      if (!c || !c.name.startsWith('amostra-')) continue;
      const emAndamento = db.listar('amostra').some(a => a.threadId === c.id && (a.status === 'aberto' || a.status === 'enviado'));
      if (emAndamento || !inativo(c)) continue;
      const r = await encerrarTopico(client, c, 'Tópico de amostra inativo por mais de 1h');
      console.log(`[limpeza] sobra ${r}: ${c.name} (${c.id})`);
    } catch (err) {
      console.error('[limpeza] erro numa sobra:', err.message);
    }
  }
}

async function rodar(client) {
  if (rodando || !db.estaPronto()) return;
  rodando = true;
  try {
    await fecharPorInatividade(client);
    await limparSobras(client);
  } catch (err) {
    console.error('[limpeza] erro:', err.message);
  } finally {
    rodando = false;
  }
}

function iniciar(client) {
  if (timer) return;
  setTimeout(() => rodar(client), PRIMEIRA_MS);
  timer = setInterval(() => rodar(client), INTERVALO_MS);
  console.log('[limpeza] ativa: tópicos de amostra parados há mais de 1h são fechados (confere a cada 5 min).');
}

module.exports = { iniciar, rodar };
