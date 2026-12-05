const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { isOwner } = require('../config');
const loja = require('../loja');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('painel')
    .setDescription('Abre o painel da loja: produtos, pedidos, aparência e Pix')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction, client) {
    if (!isOwner(interaction.user)) {
      return interaction.reply({ content: '❌ Só o dono da loja pode usar o painel.', ephemeral: true });
    }
    if (await loja.bloquearSeNaoPronto(interaction, client)) return;
    return interaction.reply({ ...loja.telaHome(), ephemeral: true });
  },
};
