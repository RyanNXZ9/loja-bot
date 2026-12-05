require('dotenv').config();
const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');
const { erroSeguro } = require('./src/log');

const commands = [];
const commandsPath = path.join(__dirname, 'src', 'commands');
for (const file of fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))) {
  const command = require(path.join(commandsPath, file));
  if (command.data) commands.push(command.data.toJSON());
}

// CLIENT_ID é opcional: se não existir, usa a parte do token antes do primeiro ponto.
const clientId =
  process.env.CLIENT_ID ||
  Buffer.from(process.env.DISCORD_TOKEN.split('.')[0], 'base64').toString();

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

(async () => {
  try {
    console.log(`Registrando ${commands.length} comandos...`);
    await rest.put(Routes.applicationGuildCommands(clientId, process.env.GUILD_ID), { body: commands });
    console.log('✅ Comandos registrados com sucesso!');
  } catch (err) {
    console.error('Erro ao registrar comandos:', erroSeguro(err));
    process.exitCode = 1;
  }
})();
