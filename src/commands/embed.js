const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const { urlValida } = require('../config');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Envia uma mensagem embed no canal')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption(opt =>
      opt.setName('titulo').setDescription('Título da mensagem').setRequired(true).setMaxLength(256)
    )
    .addStringOption(opt =>
      opt.setName('descricao').setDescription('Texto da mensagem').setRequired(true).setMaxLength(4000)
    )
    .addStringOption(opt =>
      opt.setName('cor')
        .setDescription('Cor do embed')
        .addChoices(
          { name: '🟢 Verde', value: '00c853' },
          { name: '🔵 Azul', value: '2196f3' },
          { name: '🟡 Amarelo', value: 'ffc107' },
          { name: '🔴 Vermelho', value: 'f44336' },
          { name: '🟣 Roxo', value: '9c27b0' },
          { name: '⚫ Preto', value: '212121' }
        )
    )
    .addStringOption(opt =>
      opt.setName('imagem').setDescription('URL de uma imagem para incluir')
    )
    .addChannelOption(opt =>
      opt.setName('canal').setDescription('Canal para enviar (padrão: atual)')
    ),

  async execute(interaction) {
    const titulo = interaction.options.getString('titulo');
    const descricao = interaction.options.getString('descricao');
    const cor = interaction.options.getString('cor') || '5865f2';
    const imagem = interaction.options.getString('imagem');
    const canal = interaction.options.getChannel('canal') || interaction.channel;

    if (imagem && !urlValida(imagem)) {
      return interaction.reply({ content: '❌ A URL da imagem é inválida (precisa começar com http:// ou https://).', ephemeral: true });
    }

    const embed = new EmbedBuilder()
      .setColor(parseInt(cor, 16))
      .setTitle(titulo)
      .setDescription(descricao)
      .setTimestamp();
    if (imagem) embed.setImage(imagem);

    try {
      await canal.send({ embeds: [embed] });
      await interaction.reply({ content: `✅ Embed enviado em ${canal}!`, ephemeral: true });
    } catch {
      await interaction.reply({ content: '❌ Não consegui enviar no canal escolhido.', ephemeral: true });
    }
  },
};
