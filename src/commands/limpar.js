const { SlashCommandBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('limpar')
    .setDescription('Apaga mensagens do canal ou todos os canais ticket-*')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand(sub =>
      sub
        .setName('mensagens')
        .setDescription('Apaga mensagens do canal atual (1-100)')
        .addIntegerOption(opt =>
          opt.setName('quantidade')
            .setDescription('Quantas mensagens apagar (1-100)')
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(100)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName('tickets')
        .setDescription('Apaga TODOS os canais cujo nome começa com "ticket" — pede confirmação')
    ),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();

    // ---- /limpar mensagens ----
    if (sub === 'mensagens') {
      const qtd = interaction.options.getInteger('quantidade');
      await interaction.deferReply({ ephemeral: true });
      try {
        const deleted = await interaction.channel.bulkDelete(qtd, true);
        await interaction.editReply({ content: `✅ ${deleted.size} mensagem(ns) apagada(s).` });
      } catch {
        await interaction.editReply({ content: '❌ Erro ao apagar. Mensagens com +14 dias não podem ser apagadas em lote.' });
      }
      return;
    }

    // ---- /limpar tickets ----
    if (sub === 'tickets') {
      await interaction.deferReply({ ephemeral: true });

      const guild = interaction.guild;
      const canais = await guild.channels.fetch();
      const tickets = [...canais.values()].filter(c => c && c.name && c.name.startsWith('ticket'));

      if (tickets.length === 0) {
        await interaction.editReply({ content: '✅ Nenhum canal começando com "ticket" encontrado.' });
        return;
      }

      // Pede confirmação antes de apagar
      const botao = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('limpar:tickets:confirmar')
          .setLabel(`Apagar ${tickets.length} canal(is) agora`)
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId('limpar:tickets:cancelar')
          .setLabel('Cancelar')
          .setStyle(ButtonStyle.Secondary),
      );

      await interaction.editReply({
        content: `⚠️ Encontrei **${tickets.length}** canal(is) começando com "ticket":\n${tickets.slice(0, 15).map(c => `• <#${c.id}> (**${c.name}**)`).join('\n')}${tickets.length > 15 ? `\n... e mais ${tickets.length - 15}` : ''}\n\nTem certeza que quer apagar **todos**?`,
        components: [botao],
      });
    }
  },
};
