require('dotenv').config();
const keys = require('./keys');
const { Client, GatewayIntentBits, Collection, Events, Options } = require('discord.js');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const loja = require('./loja');
const ui = require('./ui');
const zpayPoller = require('./zpay-poller');
const limpeza = require('./limpeza');
const { rotear } = require('./router');
const { erroSeguro } = require('./log');

// Diagnóstico do SALT: fica claro no log quando o valor do .env veio truncado.
if (keys.saltOk()) {
  console.log('[keys] LICENSE_SALT configurado.');
} else {
  console.warn(`[keys] LICENSE_SALT ausente ou truncado (${keys.salt().length} caracteres; mínimo ${keys.SALT_MIN}).`);
  console.warn('[keys] No .env use LICENSE_SALT="seu_salt_aqui" entre aspas: sem aspas o "#" corta o valor.');
}

// Pouca memória (planos de 100 MB): só a intent "Guilds" e cache de mensagens desligado.
const client = new Client({
  intents: [GatewayIntentBits.Guilds],
  makeCache: Options.cacheWithLimits({
    ...(Options.DefaultMakeCacheSettings || {}),
    MessageManager: 0,
    ReactionManager: 0,
    PresenceManager: 0,
    ThreadManager: 0,
  }),
});

client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))) {
  const command = require(path.join(commandsPath, file));
  if (command.data && command.execute) client.commands.set(command.data.name, command);
}

// Registra os comandos sozinho ao ligar (troca a lista antiga pela atual, só neste servidor)
async function registrarComandos() {
  try {
    const lista = [...client.commands.values()].map(c => c.data.toJSON());
    await client.application.commands.set(lista, process.env.GUILD_ID);
    console.log(`Comandos registrados: ${[...client.commands.keys()].map(n => '/' + n).join(', ')}`);
  } catch (err) {
    console.error('Falha ao registrar comandos:', err.message);
  }
}

client.once(Events.ClientReady, async () => {
  console.log(`Bot online: ${client.user.tag}`);
  await registrarComandos();
  await db.iniciar(client);
  loja.iniciarRelogio(client); // anúncios programados e vídeos (confere a cada minuto, custo mínimo)
  limpeza.iniciar(client); // fecha tópicos de amostra inativos (1ª checagem em 30s, depois a cada 5 min)
  zpayPoller.iniciar(client); // entrega automática Z-Pay (checa a cada 15s)
});

async function avisarErro(interaction, err) {
  const texto = err instanceof db.ErroLoja ? `❌ ${err.message}` : '❌ Algo deu errado. Tente de novo; se repetir, avise o suporte.';
  try {
    if (interaction.deferred || interaction.replied) await interaction.followUp({ content: texto, ephemeral: true });
    else await interaction.reply({ content: texto, ephemeral: true });
  } catch (e) {
    console.error('Não consegui avisar o erro ao usuário:', e.message);
  }
}

client.on(Events.InteractionCreate, async interaction => {
  try {
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (command) await command.execute(interaction, client);
      return;
    }
    if (interaction.isButton() || interaction.isStringSelectMenu() || interaction.isChannelSelectMenu() || interaction.isRoleSelectMenu() || interaction.isModalSubmit()) {
      await rotear(interaction, client);
    }
  } catch (err) {
    console.error('Erro na interação:', erroSeguro(err));
    await avisarErro(interaction, err);
  }
});

process.on('unhandledRejection', err => console.error('Promise rejeitada sem tratamento:', erroSeguro(err)));

client.login(process.env.DISCORD_TOKEN);
