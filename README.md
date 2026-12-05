# Loja Bot

Bot de vendas para Discord com Pix, catálogo por botões, pedidos, planos e entrega por mensagem privada. Feito em Node.js com discord.js, com persistência em um canal do próprio Discord.

Projeto para a competição de desenvolvimento da comunidade **CodeNexus**: [discord.gg/codenexus](https://discord.gg/codenexus).

## Capturas da interface

Capturas fornecidas pelo responsável pelo projeto, com dados pessoais e operacionais ocultados. Oito imagens receberam edição com IA para anonimização e podem apresentar pequenas diferenças visuais.

![Painel principal da loja](docs/images/painel.png)

<details>
<summary>Ver aparência, produtos, entregas, amostras e relatórios</summary>

| Aparência da loja | Produto e planos |
|---|---|
| <img src="docs/images/aparencia.png" alt="Configuração de aparência" width="420"> | <img src="docs/images/produto-planos.png" alt="Planos e opções do produto" width="420"> |

| Entrega do produto | Avisos de pagamento |
|---|---|
| <img src="docs/images/entrega-produto.png" alt="Formulário de entrega com link ocultado" width="420"> | <img src="docs/images/avisos.png" alt="Configuração do canal de avisos" width="420"> |

| Anúncios programados | Relatório de vendas |
|---|---|
| <img src="docs/images/anuncios.png" alt="Anúncios programados" width="420"> | <img src="docs/images/relatorio.png" alt="Relatório com métricas ocultadas" width="320"> |

| Amostra para análise | Aprovação automática |
|---|---|
| <img src="docs/images/analise-amostra.png" alt="Pedido de análise de amostra" width="420"> | <img src="docs/images/amostra-aprovada.png" alt="Aviso de amostra aprovada" width="420"> |

### Referência de histórico individual

![Histórico individual de cliente com dados ocultados](docs/images/historico-cliente.png)

Essa tela foi fornecida como referência de outra instalação. **O histórico individual agregado por cliente não está implementado nesta cópia do código.** O canal de feedbacks descrito abaixo registra vendas confirmadas, uma mensagem por venda.

</details>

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

## Organize os três canais

Crie os canais de texto **`db-bot`**, **`aviso-bot`** e **`db-clientes`** antes de configurar a loja para manter dados, conferências e registros separados. Essa é a organização sugerida pela captura; os nomes não são fixos no código, pois o bot trabalha com IDs.

![Organização dos canais db-bot, aviso-bot e db-clientes](docs/images/canais.png)

| Canal | Função nesta versão | Onde configurar o ID |
|---|---|---|
| `db-bot` | Persistência principal: configurações, produtos, pedidos, compradores e keys em mensagens JSON. Não apague nem edite os registros manualmente. | Na variável `DB_CHANNEL_ID` do seu `.env` privado ou do ambiente da hospedagem. |
| `aviso-bot` | Recebe pedidos que o cliente marcou como pagos, com botões de conferência e entrega. | `/painel` → **Avisos** → selecione `aviso-bot`. O seletor grava o ID automaticamente. |
| `db-clientes` | Pode receber os anúncios de vendas confirmadas, com produto, valor e comprador; fica como registro organizado das vendas. Não é um segundo banco nem gera o histórico individual agregado da captura. | `/painel` → **Feedbacks** → selecione `db-clientes`. É opcional e o seletor grava o ID automaticamente. |

Mantenha os três canais privados, visíveis apenas para o bot e a equipe responsável. Em cada um, negue **Ver canal** para `@everyone` e revise permissões herdadas e exceções de outros cargos. Para o bot, permita **Ver canal**, **Enviar mensagens**, **Ler histórico de mensagens** e **Inserir links**. O canal `db-clientes` contém dados de compradores e valores: não use um canal público para esse registro.

### Como copiar os IDs

No Discord, ative **Configurações do usuário → Avançado → Modo desenvolvedor**. Clique com o botão direito no canal e escolha **Copiar ID do canal**. Para `db-bot`, cole o ID real depois de `DB_CHANNEL_ID=` somente na sua cópia privada do `.env` e reinicie o bot. Nunca preencha o `.env.example` público.

Os canais de avisos e feedbacks são escolhidos pelo painel; você não precisa colar IDs em arquivos JavaScript nem criar variáveis que o código não lê.

### Onde o código usa esses IDs

- **Banco:** [`resolverCanal()` em `src/db.js`](src/db.js#L33) lê `process.env.DB_CHANNEL_ID` e busca o canal. Sem essa variável, procura ou cria `loja-dados`; ele não escolhe `db-bot` apenas pelo nome.
- **Avisos:** [`rotaAvisos()` em `src/handlers/admin.js`](src/handlers/admin.js#L200) recebe `i.values[0]` do seletor e salva `db.salvarConfig({ canalAvisos: canalId })`. [`enviarCanalAvisos()` em `src/loja.js`](src/loja.js#L102) usa `cfg.canalAvisos` para enviar os pedidos.
- **Registro de vendas:** [`rotaFeedbacks()` em `src/handlers/admin.js`](src/handlers/admin.js#L394) salva `db.salvarConfig({ canalFeedbacks: canalId })`. [`anunciarVendaFeedback()` em `src/loja.js`](src/loja.js#L224) usa `cfg.canalFeedbacks` para publicar a venda confirmada.

As escolhas do painel ficam persistidas no canal de dados. Configure `DB_CHANNEL_ID` antes do primeiro uso; trocar esse canal depois aponta o bot para outro conjunto de registros e não migra os dados automaticamente.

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
