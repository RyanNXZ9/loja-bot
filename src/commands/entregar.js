const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { isOwner } = require('../config');
const db = require('../db');
const ui = require('../ui');
const loja = require('../loja');

// Sem digitar nada: abre a lista de pedidos em aberto, você escolhe e confirma por botão.
module.exports = {
  data: new SlashCommandBuilder()
    .setName('entregar')
    .setDescription('Escolha um pedido pago para confirmar e entregar')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, client) {
    if (!isOwner(interaction.user)) {
      return interaction.reply({ content: '❌ Só o dono da loja pode usar isso.', ephemeral: true });
    }
    if (await loja.bloquearSeNaoPronto(interaction, client)) return;
    return interaction.reply({ ...ui.admPedidos(db.getPedidosAtivos(), db.getConfig()), ephemeral: true });
  },
};
