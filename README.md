# Loja Bot

Bot de vendas para Discord com Pix, catálogo por botões, pedidos, planos e entrega por mensagem privada. Feito em Node.js com discord.js, com persistência em um canal do próprio Discord.

Projeto para a competição de desenvolvimento da comunidade **CodeNexus**: [discord.gg/codenexus](https://discord.gg/codenexus).

## Recursos

| Recurso | Comportamento |
|---|---|
| Catálogo | Produtos, preços, estoque e planos configurados pelo `/painel` |
| Pix manual | Copia e Cola com valor do pedido; confirmação pelo vendedor |
| Z-Pay opcional | Criação de cobrança e consulta periódica para entrega automática |
| Entrega | Mensagem, link, cargo e key de licença, conforme o produto |
| Keys | Durações de 1 dia a 1 ano, vinculadas ao ID informado pelo comprador |
| Amostras | Campanhas com tópicos privados e revisão de imagens |
| Divulgação | Anúncios programados e vídeos do YouTube via RSS |
| Administração | `/painel`, `/entregar`, `/embed`, `/limpar` e `/ia` opcional via Groq |
| Persistência | Registros JSON em mensagens do canal `loja-dados`, sem banco externo |
| Notificações | Canal de avisos e ntfy opcional |

O botão **Já paguei** é uma solicitação de conferência: no fluxo manual, confirme o crédito no banco antes de entregar. A integração automática depende da resposta do gateway.

## Instalação

O `package.json` declara Node.js `>=18`. Use uma versão LTS com suporte vigente e npm. As dependências diretas estão fixadas no `package.json`; esta distribuição ainda não possui `package-lock.json`, então as dependências transitivas podem variar.

1. Crie uma aplicação no [Discord Developer Portal](https://discord.com/developers/applications), adicione o bot e obtenha o token.
2. Convide o bot com os escopos `bot` e `applications.commands`.
3. Copie o modelo e preencha a sua cópia local.

```powershell
Copy-Item .env.example .env
npm install
npm start
```

Em Linux/macOS, use `cp .env.example .env`. Nunca preencha o arquivo público `.env.example` com dados reais.

Os comandos são registrados automaticamente no servidor definido por `GUILD_ID` quando o bot conecta. Para registrar manualmente:

```sh
npm run deploy
```

### Variáveis

| Variável | Uso |
|---|---|
| `DISCORD_TOKEN` | Obrigatória: token do bot |
| `GUILD_ID` | Obrigatória: ID do servidor |
| `OWNER_ID` | Obrigatória: IDs da equipe autorizada, separados por vírgula |
| `CLIENT_ID` | Opcional: Application ID para `npm run deploy`; sem ele, o script deriva o ID do token |
| `LICENSE_SALT` | Segredo compartilhado com o programa validador, necessário para gerar keys |
| `ZPAY_CLIENT_ID`, `ZPAY_CLIENT_SECRET` | Credenciais opcionais do gateway; vazias mantêm o fluxo manual |
| `NTFY_TOPIC` | Tópico opcional que recebe notificações de pedidos |
| `GROQ_API_KEY` | Credencial opcional do comando `/ia` |
| `DB_CHANNEL_ID` | Canal de persistência existente; se vazio, o bot procura ou cria `loja-dados` |
| `PIX_KEY`, `PIX_NOME`, `PIX_CIDADE`, `PIX_QR_URL` | Configuração de reserva para Pix; o valor salvo no painel tem prioridade |

Mantenha `LICENSE_SALT` entre aspas no `.env`, especialmente se contiver `#`. O código exige pelo menos 16 caracteres; use um segredo longo e aleatório. A compatibilidade das keys exige a mesma fórmula e o mesmo salt no programa que valida a licença. Esse programa não está incluído neste repositório.

### Permissões do Discord

O bot precisa visualizar os canais usados, enviar mensagens, incorporar links e ler o histórico do canal de dados. Habilite as permissões das funções que utilizar:

- Gerenciar canais, para criar o canal de persistência e para ações administrativas.
- Gerenciar cargos, com o cargo do bot acima dos cargos entregues.
- Criar tópicos privados, enviar mensagens em tópicos e gerenciar tópicos, para amostras.
- Gerenciar mensagens, para o comando de limpeza.
- Expulsar/banir membros e outras permissões administrativas somente se essas ações do `/ia` forem utilizadas.
- Mencionar `@everyone`, `@here` e cargos somente se configurar anúncios com essas menções.

O código inicia o cliente com a intent `Guilds`. A leitura de anexos de terceiros na auto-verificação de amostras depende do acesso ao conteúdo concedido pelo Discord; confira a **Message Content Intent** no Developer Portal. A aprovação automática apenas conta imagens: não verifica se as etapas da campanha foram cumpridas.

## Primeiro uso

1. Abra `/painel` com uma conta listada em `OWNER_ID`.
2. Configure Pix, nome e cidade do recebedor; teste e confira os dados no aplicativo bancário.
3. Configure aparência e um canal privado para avisos.
4. Cadastre um produto, preço, estoque e forma de entrega; publique o card.
5. Faça um pedido de teste e confira a DM, o cargo, a key e o registro da venda, conforme as opções escolhidas.

No fluxo manual: o cliente abre o pagamento, toca em **Já paguei**, a equipe confere o crédito e usa **Confirmar e entregar** ou `/entregar`. Se a DM estiver fechada, acompanhe o retorno da entrega e trate o envio manualmente.

O [guia de uso](docs/GUIA-DE-USO.md) detalha produtos, planos, keys, amostras, anúncios e vídeos.

## Dados e integrações

O canal de persistência contém dados da operação: configurações Pix, compradores, pedidos, IDs de máquina, keys e links de entrega. O bot cria o canal com restrição para `@everyone`, mas reutiliza um canal existente pelo nome ou por `DB_CHANNEL_ID`. **Confira as permissões efetivas de canais existentes, cargos e equipe antes de iniciar.** Não publique exportações desse canal nem prints do painel contendo dados reais.

As integrações externas recebem dados quando habilitadas:

- **Discord:** configurações, registros, anexos e mensagens de entrega.
- **Z-Pay:** dados da cobrança e nome do pagador usado pelo bot.
- **Groq:** tarefa do administrador e contexto com nome do servidor, canais e cargos.
- **ntfy:** identificador do pedido, nome de conta do comprador, produto e valor. A implementação usa um tópico sem autenticação; conhecer o nome de um tópico público permite acompanhá-lo.
- **QR Server:** no fluxo Z-Pay, a URL de imagem inclui o payload Pix para gerar o QR Code.
- **YouTube:** consultas de canais e feeds públicos.

Não use credenciais reais em issues, exemplos, screenshots ou relatórios. Os erros gerais de interação, deploy e chamadas Z-Pay/Groq registram códigos limitados, sem serializar requisições ou corpos de resposta. Outros registros operacionais ainda podem conter nomes e IDs: mantenha os logs privados.

Se uma credencial já apareceu em commit, conversa, arquivo público ou log compartilhado, revogue ou rotacione no serviço de origem. Apagar o arquivo ou acrescentá-lo ao `.gitignore` não invalida a credencial nem elimina cópias anteriores. Para `LICENSE_SALT`, coordene a troca com o programa validador e avalie as licenças já emitidas.

## Estrutura

```text
src/
  index.js          Inicialização, comandos e eventos
  router.js         Roteamento de interações
  db.js             Persistência e registros
  loja.js           Pedidos, entrega e notificações
  keys.js           Geração de keys e durações
  pix.js            Payload Pix e CRC16
  zpay*.js          Gateway e consulta de pagamentos
  anuncios.js       Divulgação programada
  videos.js         Feeds do YouTube
  limpeza.js        Tópicos inativos
  log.js            Diagnóstico sem corpos ou credenciais
  ui.js / ui2.js    Telas do painel
  commands/         Slash commands
  handlers/         Regras das interações
docs/
  GUIA-DE-USO.md    Manual detalhado
  THIRD-PARTY.md   Dependências e licenças
```

## Hospedagem

O `discloud.config` aponta para `src/index.js` e solicita 100 MB de RAM. Isso é uma configuração, não uma medição de consumo nem garantia de capacidade. Teste a carga real da sua loja. O bot também pode rodar em uma hospedagem com Node.js.

Crie o pacote de implantação separadamente do pacote público. Configure os segredos no ambiente privado da hospedagem. Não envie `.env`, logs ou dados operacionais para o GitHub. Preserve o canal de dados entre reinícios.

## Contribuições e verificação

Mantenha CommonJS, os textos em português e as credenciais em variáveis de ambiente. Descreva como reproduzir o problema e envie exemplos fictícios. Antes de publicar alterações, revise os arquivos selecionados pelo Git e execute uma varredura de segredos, inclusive no histórico.

Execute `npm test` para verificar que os diagnósticos de erro não incluem conteúdo privado. O projeto não contém uma suíte de integração. Uma verificação de sintaxe não comprova login no Discord, cobrança ou entrega; valide esses fluxos em um servidor de teste antes de operar a loja. As APIs, taxas e limites dos provedores precisam ser conferidos na documentação vigente de cada serviço.

## Licença

Código disponibilizado sob a [licença MIT](LICENSE), com atribuição a RyanNXZ9. As dependências mantêm suas próprias licenças, descritas em [docs/THIRD-PARTY.md](docs/THIRD-PARTY.md).

A referência à [CodeNexus](https://discord.gg/codenexus) identifica a competição e a comunidade; não declara endosso oficial.
