# 📖 Guia de uso — Loja Bot

> Visão geral e instalação estão no [README principal](../README.md). Aqui ficam os detalhes de cada função do painel.

Loja com painel por botões. O cliente **não digita nada**: toca em **Pagar com Pix**, vê produto, valor e QR Code, paga e toca em **Já paguei**.

## Comandos

| Comando | O que faz |
|---|---|
| `/painel` | Tudo da loja: produtos, pedidos, relatório, aparência, Pix, avisos, anúncios, amostras, vídeos e keys |
| `/entregar` | Lista os pedidos em aberto; escolha um e confirme |
| `/embed`, `/limpar`, `/ia` | Utilidades (mensagem embed, apagar mensagens, administrar por IA) |

Os comandos são registrados sozinhos quando o bot liga.

## Primeiro uso

Para organizar a operação, crie os canais privados `db-bot`, `aviso-bot` e `db-clientes`. Configure `DB_CHANNEL_ID` no `.env` para usar `db-bot`; escolha `aviso-bot` em **/painel → Avisos** e, se quiser o registro de cada venda confirmada, `db-clientes` em **/painel → Feedbacks**. Os IDs de avisos e feedbacks são salvos pelo seletor, sem alterar o código. Veja os [pontos exatos no código e as permissões no README](../README.md#organize-os-três-canais). Esta versão não implementa o histórico agregado individual mostrado em uma das capturas.

1. Variáveis: `DISCORD_TOKEN`, `GUILD_ID`, `OWNER_ID` (e `LICENSE_SALT` se vender com key). Veja `.env.example`.
2. `/painel` → **💳 Pix** (chave, nome, cidade, link da imagem do QR) → **🧪 Testar** e confira o recebedor no app do banco.
3. **🎨 Aparência**, **🔔 Avisos** (canal privado para pagamentos a conferir) e **🛍️ Produtos**.

O bot cria sozinho o canal privado **#loja-dados** para guardar tudo (não apague). Sobrevive a novos uploads no Discloud.

## Venda

1. Cliente toca no botão do card → recebe (só ele vê) a tela de pagamento.
2. **Já paguei** → você é avisado (canal de avisos + celular via Ntfy).
3. Você confere no banco e toca em **Confirmar e entregar** (no aviso, ou em `/entregar`).
4. Estoque baixa, venda entra no relatório e o cliente recebe a entrega por **mensagem privada**.

Se a DM do cliente estiver fechada, **link e key nunca vão para o canal público**: o painel avisa e você envia manualmente.

## Produto: entrega, cargo e key

Em **/painel → Produtos → (produto)**:
- **📦 Entrega**: link do produto e mensagem enviada ao cliente.
- **🏷️ Cargo**: cargo dado ao comprador na entrega (o cargo do bot precisa estar **acima** dele e ter a permissão *Gerenciar cargos*).
- **🔑 Key**: duração da key (1 dia, 7 dias, 1 mês, 3 meses, 6 meses, 1 ano). A entrega leva o botão **🔑 Enviar meu ID**: o cliente cola o ID que aparece dentro do programa e recebe a key, **uma por pedido**. Reenviar o mesmo ID devolve a mesma key; outro ID é recusado até você liberar em **/painel → 🔑 Keys → 🔓 Liberar novo ID**.

### 📅 Planos (várias durações e preços no mesmo produto)

Em **/painel → Produtos → (produto) → 📅 Planos**: escolha uma duração (1 dia, 7 dias, 1 mês, 3 meses, 6 meses ou 1 ano), informe o preço e pronto. Repita para cada plano. Para mudar um preço, escolha a duração de novo; para remover um plano, deixe o preço vazio.

- O card do produto passa a listar os planos. Ao tocar em comprar, o cliente **escolhe o plano**, depois a entrega (automática ou manual, se a Z-Pay estiver ligada) e paga o preço daquele plano.
- A **key sai com a duração do plano comprado** (a mesma lista de durações do gerador de keys). A opção **🔑 Key** do produto deixa de valer para os pedidos.
- Produto sem planos continua funcionando como antes (preço único).
- O pedido aparece como `Produto · 1 mês (30 dias)` nos avisos, no relatório e em **🔑 Keys**.

> ℹ️ O programa que valida a key precisa usar a mesma fórmula de `src/keys.js` (SHA256 de ID do PC + data de expiração + horas + salt) e calcular a expiração somando as horas da key, sem fixar 1 dia, senão só a key de 1 dia ativa.
> A key usa o horário de Brasília. Quem ativa tem até 48 horas depois da geração.

## Gerar key na hora (⚡)

**/painel → ⚡ Gerar key** (também em 🔑 Keys → **⚡ Gerar key agora**): escolha a duração, cole o ID do PC e a key aparece só para você. Não precisa de pedido nem de compra.

## Anúncios programados (📣)

Mensagem ou **card de produto** repostos sozinhos, com menção em **@everyone** (sem limite; o painel só avisa que pode fazer as pessoas silenciarem o servidor), em um **cargo** (mínimo 1 h) ou sem menção.
Repetição: a cada X horas (`6`), minutos (`30min`) ou horários fixos (`12:00, 20:00`). Só envia dentro da janela escolhida (padrão 9h–22h, Brasília), nunca dois anúncios colados (mín. 5 min) e apaga o anúncio anterior.

## Amostras grátis (🎁)

Campanha com etapas (inscrever, curtir, comentar...). O cliente toca em **Pegar amostra** → recebe um **tópico privado** → envia o print → toca em **Já enviei meu print**. Você recebe **Aprovar / Rejeitar (com motivo) / Pedir info**. Aprovado: recebe a entrega (mensagem, link, key, cargo; pode usar a de um produto da loja). Uma amostra por pessoa por campanha.
O bot **não analisa a imagem** (isso pesaria na RAM): quem confere o print é você.

**🤖 Auto-verificação (opcional, por campanha):** em **/painel → 🎁 Amostras → (campanha) → 🤖 Auto**. Ligada, quem enviou **3 imagens** no tópico e tocou em **Já enviei meu print** é aprovado sozinho (a entrega sai na hora e você recebe um aviso informativo). Com menos de 3 imagens, o pedido chega para você analisar como sempre, com uma nota dizendo quantas o bot viu. Só contam imagens enviadas pelo próprio cliente, e a mesma imagem repetida conta uma vez.
Para o bot enxergar os anexos, ligue a **Message Content Intent** em discord.com/developers → seu app → **Bot** → *Privileged Gateway Intents*. Sem isso, tudo cai na análise manual.

**Tópicos inativos:** tópico aberto sem print por mais de 1 hora é apagado e o cliente recebe 1 DM avisando que pode abrir outro. A conferência roda 30 s depois do bot ligar e depois a cada 5 min. Pedidos já enviados (esperando você) não são fechados. Se o bot não tiver **Gerenciar tópicos**, ele tranca e arquiva o tópico e avisa você uma vez.
Permissões no canal da campanha: *Criar tópicos privados*, *Enviar mensagens em tópicos*, *Gerenciar tópicos*.

## Vídeos (📺)

Canais do YouTube cadastrados são conferidos pelo feed público (RSS, sem chave): a cada X horas (padrão 3) ou só quando você tocar em **Verificar agora** (0 = só manual). Vídeo novo vai direto para o canal #videos ou, se você marcar "aprovar", chega para você publicar ou ignorar. Também dá para postar um link na hora ou o último vídeo de um canal.

## Observações

- **QR Code:** é a imagem do link que você configurar (fixa, sem o valor). A tela mostra o valor em destaque e o botão **Copiar código** entrega o Pix com o valor exato.
- **Imagens:** use links permanentes (imgur, imgbb, postimages); links de upload do Discord expiram.
- **Permissões úteis do bot:** Gerenciar cargos, Criar tópicos privados, Enviar mensagens em tópicos, Gerenciar tópicos, Mencionar @everyone/@here e todos os cargos.
- Pedidos não pagos somem sozinhos depois de 48 h.
- Nunca compartilhe o `.env`.
