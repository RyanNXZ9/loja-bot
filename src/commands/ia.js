const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType,
  ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');
const axios = require('axios');
const { isOwner } = require('../config');
const { erroSeguro } = require('../log');

// Ferramentas que a IA pode usar no servidor
const tools = [
  {
    type: 'function',
    function: {
      name: 'criar_canal',
      description: 'Cria um canal de texto ou voz no servidor',
      parameters: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'Nome do canal (sem espaços, use hífen)' },
          tipo: { type: 'string', enum: ['texto', 'voz'], description: 'Tipo do canal' },
          categoria: { type: 'string', description: 'Nome da categoria (opcional)' },
        },
        required: ['nome', 'tipo'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'deletar_canal',
      description: 'Deleta um canal do servidor pelo nome',
      parameters: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'Nome exato do canal' },
        },
        required: ['nome'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'criar_cargo',
      description: 'Cria um cargo no servidor',
      parameters: {
        type: 'object',
        properties: {
          nome: { type: 'string', description: 'Nome do cargo' },
          cor: { type: 'string', description: 'Cor em hex (ex: #ff0000), opcional' },
        },
        required: ['nome'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'mandar_mensagem',
      description: 'Manda uma mensagem em um canal do servidor',
      parameters: {
        type: 'object',
        properties: {
          canal: { type: 'string', description: 'Nome do canal' },
          mensagem: { type: 'string', description: 'Texto da mensagem' },
        },
        required: ['canal', 'mensagem'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'kickar_membro',
      description: 'Kica (expulsa) um membro do servidor',
      parameters: {
        type: 'object',
        properties: {
          usuario_id: { type: 'string', description: 'ID do usuário' },
          motivo: { type: 'string', description: 'Motivo do kick' },
        },
        required: ['usuario_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'banir_membro',
      description: 'Bane um membro do servidor',
      parameters: {
        type: 'object',
        properties: {
          usuario_id: { type: 'string', description: 'ID do usuário' },
          motivo: { type: 'string', description: 'Motivo do ban' },
        },
        required: ['usuario_id'],
      },
    },
  },
];

// Ações que não têm volta: exigem confirmação por botão antes de rodar.
const DESTRUTIVAS = new Set(['deletar_canal', 'kickar_membro', 'banir_membro']);
const MAX_ACOES = 5;

function descrever(nome, args) {
  switch (nome) {
    case 'criar_canal': return `Criar canal **${args.nome}** (${args.tipo})`;
    case 'deletar_canal': return `🗑️ Deletar canal **#${args.nome}**`;
    case 'criar_cargo': return `Criar cargo **${args.nome}**`;
    case 'mandar_mensagem': return `Enviar mensagem em **#${args.canal}**`;
    case 'kickar_membro': return `👢 Expulsar o usuário \`${args.usuario_id}\``;
    case 'banir_membro': return `🔨 Banir o usuário \`${args.usuario_id}\``;
    default: return `Ação desconhecida: ${nome}`;
  }
}

// Executa a ação escolhida pela IA
async function executarFerramenta(nome, args, guild) {
  switch (nome) {
    case 'criar_canal': {
      const tipo = args.tipo === 'voz' ? ChannelType.GuildVoice : ChannelType.GuildText;
      let parent;
      if (args.categoria) {
        parent = guild.channels.cache.find(
          c => c.type === ChannelType.GuildCategory &&
               c.name.toLowerCase() === args.categoria.toLowerCase()
        );
      }
      const canal = await guild.channels.create({ name: args.nome, type: tipo, parent: parent?.id });
      return `✅ Canal ${canal} criado com sucesso!`;
    }
    case 'deletar_canal': {
      const canal = guild.channels.cache.find(c => c.name.toLowerCase() === args.nome.toLowerCase());
      if (!canal) return `❌ Canal "${args.nome}" não encontrado.`;
      await canal.delete();
      return `✅ Canal **#${args.nome}** deletado.`;
    }
    case 'criar_cargo': {
      const cor = /^#?[0-9a-f]{6}$/i.test(args.cor || '') ? args.cor : null;
      const cargo = await guild.roles.create({ name: args.nome, color: cor });
      return `✅ Cargo **${cargo.name}** criado!`;
    }
    case 'mandar_mensagem': {
      const canal = guild.channels.cache.find(c => c.name.toLowerCase() === args.canal.toLowerCase());
      if (!canal || !canal.isTextBased()) return `❌ Canal "${args.canal}" não encontrado.`;
      // allowedMentions vazio: a IA não consegue dar @everyone nem marcar ninguém
      await canal.send({ content: args.mensagem, allowedMentions: { parse: [] } });
      return `✅ Mensagem enviada em ${canal}.`;
    }
    case 'kickar_membro': {
      const membro = await guild.members.fetch(args.usuario_id).catch(() => null);
      if (!membro) return `❌ Membro não encontrado.`;
      if (!membro.kickable) return `❌ Não tenho permissão para expulsar **${membro.user.tag}** (cargo acima do meu?).`;
      await membro.kick(args.motivo || 'Kick via IA');
      return `✅ **${membro.user.tag}** foi expulso.`;
    }
    case 'banir_membro': {
      const membro = await guild.members.fetch(args.usuario_id).catch(() => null);
      if (!membro) return `❌ Membro não encontrado.`;
      if (!membro.bannable) return `❌ Não tenho permissão para banir **${membro.user.tag}** (cargo acima do meu?).`;
      await membro.ban({ reason: args.motivo || 'Ban via IA' });
      return `✅ **${membro.user.tag}** foi banido.`;
    }
    default:
      return '❌ Ação desconhecida.';
  }
}

async function executarTodas(acoes, guild) {
  const resultados = [];
  for (const a of acoes) {
    try {
      resultados.push(await executarFerramenta(a.nome, a.args, guild));
    } catch (err) {
      console.error(`Erro na ação ${a.nome}:`, err.message);
      resultados.push(`❌ Falhou: ${descrever(a.nome, a.args)} (${err.message})`);
    }
  }
  return resultados.join('\n');
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ia')
    .setDescription('Peça à IA para fazer algo no servidor')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(opt =>
      opt.setName('tarefa')
        .setDescription('O que você quer fazer? Ex: "crie um canal chamado suporte"')
        .setRequired(true)
        .setMaxLength(500)
    ),

  async execute(interaction) {
    if (!isOwner(interaction.user)) {
      return interaction.reply({ content: '❌ Você não tem permissão para usar este comando.', ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: true });

    const tarefa = interaction.options.getString('tarefa');
    const guild = interaction.guild;

    const canais = guild.channels.cache
      .filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildVoice)
      .map(c => `#${c.name}`)
      .slice(0, 30)
      .join(', ');

    const cargos = guild.roles.cache
      .map(r => r.name)
      .filter(n => n !== '@everyone')
      .slice(0, 20)
      .join(', ');

    try {
      const response = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          model: 'openai/gpt-oss-20b',
          messages: [
            {
              role: 'system',
              content: `Você é um assistente de administração do servidor Discord "${guild.name}".
Canais existentes: ${canais}
Cargos existentes: ${cargos}
Execute a tarefa do admin usando as ferramentas disponíveis. Responda sempre em português.`,
            },
            { role: 'user', content: tarefa },
          ],
          tools,
          tool_choice: 'auto',
          max_tokens: 500,
        },
        {
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
          timeout: 15000,
        }
      );

      const msg = response.data.choices[0].message;

      if (!msg.tool_calls || msg.tool_calls.length === 0) {
        return interaction.editReply(msg.content || '❓ Não entendi o que fazer.');
      }

      // Interpreta as ações pedidas pela IA (ignora JSON quebrado)
      const acoes = [];
      for (const tc of msg.tool_calls.slice(0, MAX_ACOES)) {
        try {
          acoes.push({ nome: tc.function.name, args: JSON.parse(tc.function.arguments || '{}') });
        } catch {
          console.error('Argumentos inválidos vindos da IA; conteúdo omitido.');
        }
      }
      if (acoes.length === 0) return interaction.editReply('❓ A IA devolveu uma ação inválida. Tente reescrever o pedido.');

      // Ações destrutivas pedem confirmação
      if (acoes.some(a => DESTRUTIVAS.has(a.nome))) {
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId('ia_confirmar').setLabel('Confirmar').setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId('ia_cancelar').setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
        );

        const aviso = await interaction.editReply({
          content: `⚠️ A IA quer executar:\n${acoes.map(a => `• ${descrever(a.nome, a.args)}`).join('\n')}\n\nConfirmar? (30s)`,
          components: [row],
        });

        const clique = await aviso
          .awaitMessageComponent({ filter: i => i.user.id === interaction.user.id, time: 30_000 })
          .catch(() => null);

        if (!clique || clique.customId !== 'ia_confirmar') {
          if (clique) await clique.update({ content: '🚫 Cancelado.', components: [] });
          else await interaction.editReply({ content: '⌛ Tempo esgotado, nada foi feito.', components: [] });
          return;
        }

        await clique.update({ content: '⏳ Executando...', components: [] });
        return interaction.editReply(await executarTodas(acoes, guild));
      }

      await interaction.editReply(await executarTodas(acoes, guild));
    } catch (err) {
      console.error('Erro /ia:', erroSeguro(err));
      await interaction.editReply('❌ Erro ao conectar com a IA. Tente novamente.');
    }
  },
};
