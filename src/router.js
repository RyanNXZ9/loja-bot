const cliente = require('./handlers/cliente');
const admin = require('./handlers/admin');
const amostras = require('./handlers/amostras');
const { PermissionFlagsBits } = require('discord.js');

// Encaminha botões, menus e formulários para o handler certo.
// (Os botões do /ia usam coletor próprio e são ignorados aqui.)
async function rotear(i, client) {
  const id = i.customId || '';

  // ---- Confirmação do /limpar tickets ----
  if (id.startsWith('limpar:tickets:')) {
    const acao = id.split(':')[2];
    if (!i.memberPermissions || !i.memberPermissions.has(PermissionFlagsBits.ManageMessages)) {
      return i.update({ content: '❌ Só quem tem permissão de gerenciar mensagens pode usar isso.', components: [] });
    }
    if (acao === 'cancelar') {
      return i.update({ content: '🚫 Cancelado. Nenhum canal foi apagado.', components: [] });
    }
    if (acao === 'confirmar') {
      await i.update({ content: '⏳ Apagando canais...', components: [] });
      const canais = await i.guild.channels.fetch();
      const tickets = [...canais.values()].filter(c => c && c.name && c.name.startsWith('ticket'));
      let apagados = 0;
      let erros = 0;
      for (const c of tickets) {
        try {
          await c.delete('Limpeza manual via /limpar tickets');
          apagados++;
        } catch {
          erros++;
        }
        // Pequena pausa para não bater no rate limit da API do Discord
        await new Promise(r => setTimeout(r, 800));
      }
      return i.editReply({
        content: `✅ Pronto! **${apagados}** canal(is) apagado(s).${erros > 0 ? ` ⚠️ ${erros} não puderam ser apagados (sem permissão ou já inexistentes).` : ''}`,
        components: [],
      });
    }
    return;
  }

  if (id.startsWith('cli:') || id.startsWith('comprar_')) return cliente.tratar(i, client);
  if (id.startsWith('amo:')) return amostras.tratar(i, client);
  if (id.startsWith('adm:') || id.startsWith('avs:') || id.startsWith('vid:')) return admin.tratar(i, client);
}

module.exports = { rotear };
