// Todas as telas do bot, como JSON puro da API do Discord (embeds, botões, menus, formulários).
// Sem lógica de negócio aqui: só montar mensagens respeitando os limites do Discord.

const { brl, cortar, corInt, COR_NOMES, precoResumo } = require('./config');
const { semEstoque } = require('./db');

const COR_OK = 0x00c853;
const COR_ERRO = 0xe53935;
const COR_AVISO = 0xffc107;
const COR_INFO = 0x5865f2;
const COR_CINZA = 0x757575;

const TEXTO_BOTAO_PADRAO = '💳 Pagar com Pix';

// Estilos de botão: 1 azul, 2 cinza, 3 verde, 4 vermelho
const btn = (label, customId, style = 2, extra = {}) => ({
  type: 2, style, label: cortar(label, 80), custom_id: customId, ...extra,
});
const row = (...componentes) => ({ type: 1, components: componentes });

function marca(cfg) {
  const a = { name: cortar(cfg.nome || 'Loja', 256) };
  if (cfg.logo) a.icon_url = cfg.logo;
  return a;
}

function textoEstoque(p) {
  if (p.estoque === null) return '✅ Disponível';
  if (p.estoque <= 0) return '❌ Esgotado';
  if (p.estoque <= 5) return `🔥 Restam apenas ${p.estoque}`;
  return `✅ ${p.estoque} disponíveis`;
}

const corDoProduto = (p, cfg) => corInt(p.cor || cfg.cor);

// =====================================================================
// CLIENTE
// =====================================================================

function embedCard(p, cfg) {
  const esgotado = semEstoque(p);
  const e = {
    author: marca(cfg),
    title: cortar(`${esgotado ? '❌ ' : ''}${p.nome}`, 256),
    description: cortar(p.descricao, 4096),
    color: esgotado ? COR_CINZA : corDoProduto(p, cfg),
    fields: [
      p.planos && p.planos.length
        ? { name: '💰 Planos', value: cortar(p.planos.map(x => `• **${nomeDuracaoLocal(x.h)}** — ${brl(x.p)}`).join('\n'), 1024), inline: false }
        : { name: '💰 Preço', value: `**${brl(p.preco)}**`, inline: true },
      { name: '📦 Disponibilidade', value: textoEstoque(p), inline: true },
      { name: '📬 Entrega', value: 'Após a confirmação do pagamento', inline: true },
    ],
  };
  if (p.imagem) e.image = { url: p.imagem };
  if (p.miniatura) e.thumbnail = { url: p.miniatura };
  if (cfg.rodape) e.footer = { text: cortar(cfg.rodape, 2048) };
  return e;
}

// Card público do produto, com o botão de compra
function cardProduto(p, cfg) {
  const esgotado = semEstoque(p);
  const texto = p.textoBotao || cfg.textoBotao || TEXTO_BOTAO_PADRAO;
  return {
    embeds: [embedCard(p, cfg)],
    components: [
      row(btn(esgotado ? '❌ Esgotado' : texto, `cli:comprar:${p.id}`, esgotado ? 2 : 3, { disabled: esgotado })),
    ],
  };
}

function embedMensagem(titulo, texto, cor = COR_INFO) {
  return { title: cortar(titulo, 256), description: cortar(texto, 4096), color: cor };
}

const telaMensagem = (titulo, texto, cor = COR_INFO) => ({
  content: '',
  embeds: [embedMensagem(titulo, texto, cor)],
  components: [],
});

// Tela de pagamento: produto + QR Code + botões, tudo junto.
// O QR é uma imagem por link (qrUrl): o bot não gera imagens, então gasta pouca memória.
function telaPagamento(pedido, produto, cfg, { qrUrl, codigo }) {
  const p = produto || { nome: pedido.produto };
  const e = {
    author: marca(cfg),
    title: '💳 Pagamento via Pix',
    description: qrUrl
      ? `**${cortar(pedido.produto, 200)}**\n\nEscaneie o QR Code abaixo no app do seu banco e **confira se o valor é ${brl(pedido.valor)}**.\nSe preferir, toque em **Copiar código**: ele já vai com o valor certo.`
      : `**${cortar(pedido.produto, 200)}**\n\nToque em **Copiar código** e cole no app do seu banco (Pix Copia e Cola), ou copie o código abaixo.`,
    color: produto ? corDoProduto(produto, cfg) : COR_OK,
    fields: [
      { name: '💰 Valor', value: `**${brl(pedido.valor)}**`, inline: true },
      { name: '🧾 Pedido', value: `#${pedido.id}`, inline: true },
      {
        name: '📋 Como pagar',
        value: '1️⃣ Abra o app do seu banco\n2️⃣ Escolha **Pix** → **Ler QR Code** (ou Copia e Cola)\n3️⃣ Depois de pagar, toque em **✅ Já paguei**',
      },
    ],
    footer: { text: cortar(`Pedido #${pedido.id}${cfg.rodape ? ' • ' + cfg.rodape : ''}`, 2048) },
  };
  if (p.imagem) e.thumbnail = { url: p.imagem };
  if (qrUrl) e.image = { url: qrUrl };
  else e.fields.splice(2, 0, { name: '📋 Pix Copia e Cola', value: `\`\`\`${codigo}\`\`\`` });

  return {
    content: '',
    embeds: [e],
    components: [
      row(
        btn('✅ Já paguei', `cli:paguei:${pedido.id}`, 3),
        btn('📋 Copiar código', `cli:copiar:${pedido.id}`, 2),
        btn('Cancelar', `cli:cancelar:${pedido.id}`, 2)
      ),
    ],
  };
}

function telaAguardando(pedido, cfg) {
  return {
    content: '',
    embeds: [{
      author: marca(cfg),
      title: '⏳ Aguardando confirmação',
      description: 'Recebemos o seu aviso! Assim que o vendedor confirmar o pagamento, você será avisado por **mensagem privada** (ou aqui no servidor).',
      color: COR_AVISO,
      fields: [
        { name: '🛒 Produto', value: cortar(pedido.produto, 1024), inline: true },
        { name: '💰 Valor', value: brl(pedido.valor), inline: true },
        { name: '🧾 Pedido', value: `#${pedido.id}`, inline: true },
      ],
    }],
    components: [],
  };
}

function embedEntrega(pedido, produto, cfg) {
  const e = {
    author: marca(cfg),
    title: '✅ Pedido entregue!',
    description: cortar((produto && produto.msgEntrega) || 'Obrigado pela compra! Qualquer dúvida, é só chamar o suporte.', 4096),
    color: COR_OK,
    fields: [
      { name: '📦 Produto', value: cortar(pedido.produto, 1024), inline: true },
      { name: '💰 Valor', value: brl(pedido.valor), inline: true },
      { name: '🧾 Pedido', value: `#${pedido.id}`, inline: true },
    ],
    timestamp: new Date().toISOString(),
  };
  if (cfg.rodape) e.footer = { text: cortar(cfg.rodape, 2048) };
  return e;
}

// Tela de teste do Pix (o dono confere o recebedor no app do banco)
function telaTestePix(pix, codigo, qrUrl) {
  const e = {
    title: '🧪 Teste do Pix',
    description: `Valor de teste: **${brl(1)}**. Cole o código no app do seu banco e confira se o recebedor é **${cortar(pix.nome, 100)}** (${cortar(pix.cidade, 100)}). **Não precisa pagar.**`,
    color: COR_INFO,
    fields: [{ name: '📋 Pix Copia e Cola', value: `\`\`\`${codigo}\`\`\`` }],
  };
  if (qrUrl) {
    e.image = { url: qrUrl };
    e.fields.push({ name: 'ℹ️ Sobre a imagem', value: 'A imagem do QR Code é fixa (a do seu link): ela não leva o valor do pedido. O código acima leva.' });
  }
  return { content: '', embeds: [e], components: [] };
}

// Mensagem de entrega genérica (pedido ou amostra). Se tiver key, leva o botão para o cliente informar o ID.
function payloadEntrega(cfg, { titulo, texto, campos = [], link, comKey, refId }) {
  const e = {
    author: marca(cfg),
    title: cortar(titulo, 256),
    description: cortar(texto || 'Obrigado pela compra! Qualquer dúvida, é só chamar o suporte.', 4096),
    color: COR_OK,
    fields: [...campos],
    timestamp: new Date().toISOString(),
  };
  if (link) e.fields.push({ name: '🔗 Link do produto', value: cortar(link, 1024) });
  if (comKey) e.fields.push({ name: '🔑 Sua key', value: 'Abra o programa, copie o **ID** que aparece nele e toque no botão abaixo. A key é gerada na hora e enviada aqui.' });
  if (cfg.rodape) e.footer = { text: cortar(cfg.rodape, 2048) };
  const p = { embeds: [e] };
  if (comKey) p.components = [row(btn('🔑 Enviar meu ID', `cli:id:${refId}`, 3))];
  return p;
}

function modalIdPrograma(refId) {
  return modal('ID do programa', `cli:m:id:${refId}`, [
    campo('machineId', 'ID que aparece no programa', { obrigatorio: true, max: 40, placeholder: '16 ou 32 caracteres hexadecimais' }),
  ]);
}

function embedKey(key, nomeDur, expira, repetido, cfg) {
  return {
    content: '',
    embeds: [{
      author: marca(cfg),
      title: repetido ? '🔑 Sua key (a mesma de antes)' : '🔑 Sua key está pronta!',
      description: `\`\`\`${key}\`\`\`\nAbra o programa e cole a key para ativar. **Ative logo em seguida** (a key vale por até 48 horas para ativação).`,
      color: COR_OK,
      fields: [
        { name: '⏳ Duração da licença', value: `${nomeDur} (conta a partir da ativação)`, inline: true },
        { name: '🔒 Uso', value: 'Funciona só no PC do ID informado', inline: true },
      ],
    }],
    components: [],
  };
}

// Aviso para a equipe (canal configurado), com botões para resolver ali mesmo
function avisoEquipe(pedido) {
  return {
    embeds: [{
      title: '🔔 Pagamento para conferir',
      description: `<@${pedido.usuarioId}> avisou que pagou. Confira no app do banco antes de entregar.`,
      color: COR_AVISO,
      fields: [
        { name: '🛒 Produto', value: cortar(pedido.produto, 1024), inline: true },
        { name: '💰 Valor', value: `**${brl(pedido.valor)}**`, inline: true },
        { name: '🧾 Pedido', value: `#${pedido.id}`, inline: true },
      ],
      timestamp: new Date().toISOString(),
    }],
    components: [row(
      btn('✅ Confirmar e entregar', `avs:ok:${pedido.id}`, 3),
      btn('❌ Cancelar pedido', `avs:no:${pedido.id}`, 4)
    )],
  };
}

// =====================================================================
// PAINEL DO DONO
// =====================================================================

const voltar = (destino = 'adm:home', label = '⬅ Voltar') => btn(label, destino, 2);

function admHome(cfg, r, avisoTexto = '') {
  const linhas = [
    `${r.pixOk ? '✅' : '⚠️'} **Pix** ${r.pixOk ? 'configurado' : 'não configurado — configure em 💳 Pix'}`,
    `${r.produtos > 0 ? '✅' : '⚠️'} **Produtos** ${r.produtos > 0 ? `(${r.produtos})` : 'nenhum cadastrado'}`,
    `${r.avisosOk ? '✅' : 'ℹ️'} **Canal de avisos** ${r.avisosOk ? 'ativo' : 'não definido (opcional)'}`,
  ];
  return {
    content: avisoTexto,
    embeds: [{
      author: marca(cfg),
      title: '🛠️ Painel da loja',
      description: linhas.join('\n'),
      color: corInt(cfg.cor, COR_INFO),
      fields: [
        { name: '🧾 Pedidos', value: `${r.pendentes} em aberto${r.avisaram ? `\n🔔 ${r.avisaram} já avisaram` : ''}`, inline: true },
        { name: '💸 Hoje', value: brl(r.hoje), inline: true },
        { name: '📅 Este mês', value: brl(r.mes), inline: true },
      ],
      footer: { text: 'Tudo aqui é feito por botões — sem decorar comandos.' },
    }],
    components: [
      row(
        btn('🛍️ Produtos', 'adm:prods', 1),
        btn(`🧾 Pedidos${r.pendentes ? ` (${r.pendentes})` : ''}`, 'adm:pedidos', r.avisaram ? 3 : 1),
        btn('📈 Relatório', 'adm:rel', 2)
      ),
      row(
        btn('🎨 Aparência', 'adm:loja', 2),
        btn('💳 Pix', 'adm:pix', 2),
        btn('🔔 Avisos', 'adm:avisos', 2),
        btn('💬 Feedbacks', 'adm:feedbacks', 2)
      ),
      row(
        btn('📣 Anúncios', 'adm:anu', 2),
        btn('🎁 Amostras', 'adm:amo', 2),
        btn('📺 Vídeos', 'adm:vid', 2),
        btn('🔑 Keys', 'adm:keys', 2),
        btn('⚡ Gerar key', 'adm:keys:gerar', 3)
      ),
    ],
  };
}

function linhaProduto(p) {
  return `• **${cortar(p.nome, 60)}** — ${precoResumo(p)}${p.planos && p.planos.length ? ` (${p.planos.length} plano${p.planos.length > 1 ? 's' : ''})` : ''} — ${p.estoque === null ? '♾️' : p.estoque <= 0 ? '❌ esgotado' : `${p.estoque} un.`}`;
}

function admProdutos(produtos, cfg, avisoTexto = '') {
  const lista = produtos.slice(0, 25);
  const comp = [];
  if (lista.length) {
    comp.push(row({
      type: 3,
      custom_id: 'adm:prod:sel',
      placeholder: 'Escolha um produto para gerenciar',
      options: lista.map(p => ({
        label: cortar(p.nome, 100),
        value: String(p.id),
        description: cortar(`${precoResumo(p)} • ${textoEstoque(p).replace(/^[^\p{L}\d]+/u, '')}`, 100),
      })),
    }));
  }
  comp.push(row(btn('➕ Novo produto', 'adm:prod:novo', 3), voltar()));

  return {
    content: avisoTexto,
    embeds: [{
      title: '🛍️ Produtos',
      description: lista.length
        ? cortar(lista.map(linhaProduto).join('\n') + (produtos.length > 25 ? `\n\n_Mostrando 25 de ${produtos.length}._` : ''), 4096)
        : 'Nenhum produto ainda.\nToque em **➕ Novo produto** para cadastrar o primeiro.',
      color: corInt(cfg.cor, COR_INFO),
    }],
    components: comp,
  };
}

function resumoEntrega(p) {
  const l = [];
  l.push(p.cargoId ? `🏷️ Dá o cargo <@&${p.cargoId}> na entrega` : '🏷️ Sem cargo');
  if (p.planos && p.planos.length) l.push(`📅 **${p.planos.length}** plano(s): ${p.planos.map(x => `${nomeDuracaoLocal(x.h)} ${brl(x.p)}`).join(' · ')}\n🔑 A key sai com a duração do plano que o cliente escolher`);
  else l.push(p.keyHoras ? `🔑 Gera key de **${nomeDuracaoLocal(p.keyHoras)}**` : '🔑 Sem key');
  l.push(p.link ? '🔗 Link de entrega definido' : '🔗 Sem link de entrega');
  return l.join('\n');
}
const nomeDuracaoLocal = h => require('./keys').nomeDuracao(h);

function admProduto(p, cfg, avisoTexto = '') {
  const publicados = p.cards.length;
  return {
    content: avisoTexto,
    embeds: [
      { ...embedCard(p, cfg), author: { name: '👁️ Assim o cliente vê o card' } },
      {
        title: `⚙️ ${cortar(p.nome, 200)}`,
        description: publicados
          ? `📢 Publicado em **${publicados}** lugar(es) — os cards se atualizam sozinhos quando você edita ou o estoque muda.\n\n${resumoEntrega(p)}`
          : `📢 Ainda **não publicado**. Toque em **Publicar** para postar o card com o botão de compra.\n\n${resumoEntrega(p)}`,
        color: COR_INFO,
      },
    ],
    components: [
      row(
        btn('✏️ Dados', `adm:prod:edit:${p.id}`, 1),
        btn('🎨 Aparência', `adm:prod:look:${p.id}`, 1),
        btn('📦 Entrega', `adm:prod:ent:${p.id}`, 1),
        btn('📢 Publicar', `adm:prod:pub:${p.id}`, 3)
      ),
      row(
        btn('🏷️ Cargo', `adm:prod:cargo:${p.id}`, 2),
        btn('🔑 Key', `adm:prod:key:${p.id}`, 2),
        btn(`📅 Planos${p.planos && p.planos.length ? ` (${p.planos.length})` : ''}`, `adm:prod:planos:${p.id}`, p.planos && p.planos.length ? 1 : 2),
        btn('🗑️ Excluir', `adm:prod:del:${p.id}`, 4),
        voltar('adm:prods', '⬅ Produtos')
      ),
    ],
  };
}

function admPublicar(p, avisoTexto = '') {
  return {
    content: avisoTexto,
    embeds: [embedMensagem('📢 Publicar produto', `Escolha o canal onde o card de **${cortar(p.nome, 200)}** será postado.\nO bot precisa de permissão para **ver o canal, enviar mensagens e inserir links**.`)],
    components: [
      row({
        type: 8,
        custom_id: `adm:prod:pubsel:${p.id}`,
        placeholder: 'Escolha o canal',
        channel_types: [0, 5],
        min_values: 1,
        max_values: 1,
      }),
      row(voltar(`adm:prod:ver:${p.id}`)),
    ],
  };
}

function admConfirmarExcluir(p) {
  return {
    content: '',
    embeds: [embedMensagem('🗑️ Excluir produto?', `**${cortar(p.nome, 200)}** será apagado e os cards publicados serão removidos dos canais.\nPedidos já feitos continuam registrados.`, COR_ERRO)],
    components: [row(btn('🗑️ Sim, excluir', `adm:prod:delok:${p.id}`, 4), btn('Cancelar', `adm:prod:ver:${p.id}`, 2))],
  };
}

const PRESETS_COR = [
  ['🟢 Verde', 'verde'], ['🔵 Azul', 'azul'], ['🟣 Roxo', 'roxo'], ['🔴 Vermelho', 'vermelho'],
  ['🟡 Dourado', 'dourado'], ['🟠 Laranja', 'laranja'], ['🌸 Rosa', 'rosa'], ['🔷 Ciano', 'ciano'], ['⚫ Preto', 'preto'],
];

function admAparencia(cfg, avisoTexto = '') {
  const sim = v => (v ? '✅ definido' : '— não definido');
  return {
    content: avisoTexto,
    embeds: [{
      ...{ author: marca(cfg) },
      title: '🎨 Aparência da loja',
      description: 'É o que o cliente vê no topo dos cards e da tela de pagamento. Cada produto ainda pode ter cor e imagem próprias.',
      color: corInt(cfg.cor, COR_INFO),
      fields: [
        { name: 'Nome', value: cortar(cfg.nome, 1024), inline: true },
        { name: 'Cor padrão', value: `\`${cfg.cor}\``, inline: true },
        { name: 'Logo', value: sim(cfg.logo), inline: true },
        { name: 'Rodapé', value: cfg.rodape ? cortar(cfg.rodape, 1024) : '— não definido', inline: true },
        { name: 'Texto do botão', value: cortar(cfg.textoBotao || TEXTO_BOTAO_PADRAO, 1024), inline: true },
      ],
    }],
    components: [
      row({
        type: 3,
        custom_id: 'adm:loja:cor',
        placeholder: 'Escolher uma cor padrão rápida',
        options: PRESETS_COR.map(([label, value]) => ({ label, value, description: COR_NOMES[value] })),
      }),
      row(btn('✏️ Nome, cor, logo e rodapé', 'adm:loja:edit', 1), voltar()),
    ],
  };
}

function admPix(cfg, pixAtual, avisoTexto = '') {
  const ok = Boolean(pixAtual);
  return {
    content: avisoTexto,
    embeds: [{
      title: '💳 Configuração do Pix',
      description: ok
        ? 'O **Copia e Cola** é gerado na hora, com o **valor exato** e o número do pedido.\nUse **🧪 Testar** e confira no app do seu banco se o recebedor é você (não pague, é só para conferir).'
        : '⚠️ O Pix ainda não está configurado. Sem isso, os clientes não conseguem pagar.',
      color: ok ? COR_OK : COR_AVISO,
      fields: ok ? [
        { name: 'Chave', value: `\`${cortar(pixAtual.chave, 100)}\``, inline: false },
        { name: 'Recebedor', value: cortar(pixAtual.nome, 100), inline: true },
        { name: 'Cidade', value: cortar(pixAtual.cidade, 100), inline: true },
        { name: 'Imagem do QR Code', value: pixAtual.qr ? '✅ definida (link)' : '— não definida (só Copia e Cola)', inline: false },
      ] : [],
    }],
    components: [row(
      btn('✏️ Editar Pix', 'adm:pix:edit', 1),
      btn('🧪 Testar', 'adm:pix:teste', 3, { disabled: !ok }),
      voltar()
    )],
  };
}

function admAvisos(cfg, avisoTexto = '') {
  return {
    content: avisoTexto,
    embeds: [embedMensagem(
      '🔔 Canal de avisos',
      (cfg.canalAvisos
        ? `Avisos de pagamento vão para <#${cfg.canalAvisos}>, com botões para **confirmar e entregar** direto de lá.`
        : 'Nenhum canal definido. Escolha um canal **privado** (só para você/equipe): quando um cliente tocar em **Já paguei**, o aviso chega lá com botões para entregar.')
      + '\n\nPara receber também no celular, defina `NTFY_TOPIC` nas variáveis do Discloud.'
    )],
    components: [
      row({
        type: 8,
        custom_id: 'adm:avisos:sel',
        placeholder: 'Escolha o canal de avisos',
        channel_types: [0, 5],
        min_values: 1,
        max_values: 1,
      }),
      row(btn('🚫 Desativar', 'adm:avisos:off', 4, { disabled: !cfg.canalAvisos }), voltar()),
    ],
  };
}

function admFeedbacks(cfg, avisoTexto = '') {
  return {
    content: avisoTexto,
    embeds: [embedMensagem(
      '💬 Canal de feedbacks',
      (cfg.canalFeedbacks
        ? `Ao confirmar uma entrega, o bot posta um anúncio automático em <#${cfg.canalFeedbacks}>.`
        : 'Nenhum canal definido. Escolha um canal **público** (ex.: #feedbacks ou #vendas): cada venda confirmada gera um anúncio automático lá.')
    )],
    components: [
      row({
        type: 8,
        custom_id: 'adm:feedbacks:sel',
        placeholder: 'Escolha o canal de feedbacks',
        channel_types: [0, 5],
        min_values: 1,
        max_values: 1,
      }),
      row(btn('🚫 Desativar', 'adm:feedbacks:off', 4, { disabled: !cfg.canalFeedbacks }), voltar()),
    ],
  };
}

function admPedidos(pedidos, cfg, avisoTexto = '') {
  const lista = pedidos.slice(0, 25);
  const comp = [];
  if (lista.length) {
    comp.push(row({
      type: 3,
      custom_id: 'adm:ped:sel',
      placeholder: 'Escolha o pedido para entregar',
      options: lista.map(p => ({
        label: cortar(`#${p.id} · ${p.produto}`, 100),
        value: p.id,
        description: cortar(`${p.status === 'avisou' ? '🔔 Avisou que pagou' : '⏳ Ainda não avisou'} • ${p.usuarioTag} • ${brl(p.valor)}`, 100),
      })),
    }));
  }
  comp.push(row(btn('🔄 Atualizar', 'adm:pedidos', 2), voltar()));

  const linhas = lista.slice(0, 15).map(
    p => `${p.status === 'avisou' ? '🔔' : '⏳'} **#${p.id}** · ${cortar(p.produto, 50)} · ${brl(p.valor)} · <@${p.usuarioId}> · <t:${Math.floor(p.timestamp / 1000)}:R>`
  );
  return {
    content: avisoTexto,
    embeds: [{
      title: `🧾 Pedidos em aberto (${pedidos.length})`,
      description: lista.length
        ? cortar(linhas.join('\n') + '\n\n🔔 = cliente avisou que pagou • ⏳ = ainda não avisou\nConfira o valor no app do banco antes de entregar.', 4096)
        : 'Nenhum pedido em aberto 🎉',
      color: pedidos.some(p => p.status === 'avisou') ? COR_AVISO : corInt(cfg.cor, COR_INFO),
    }],
    components: comp,
  };
}

function admPedido(p, avisoTexto = '') {
  return {
    content: avisoTexto,
    embeds: [{
      title: `🧾 Pedido #${p.id}`,
      description: 'Confira no app do banco se entrou **exatamente este valor** (o identificador do pedido aparece no comprovante) antes de entregar.',
      color: p.status === 'avisou' ? COR_AVISO : COR_INFO,
      fields: [
        { name: '🛒 Produto', value: cortar(p.produto, 1024), inline: true },
        { name: '💰 Valor', value: `**${brl(p.valor)}**`, inline: true },
        { name: '👤 Cliente', value: `<@${p.usuarioId}>\n${cortar(p.usuarioTag, 100)}`, inline: true },
        { name: '📌 Situação', value: p.status === 'avisou' ? '🔔 O cliente avisou que pagou' : '⏳ O cliente ainda não avisou', inline: true },
        { name: '🕒 Aberto', value: `<t:${Math.floor(p.timestamp / 1000)}:R>`, inline: true },
      ],
    }],
    components: [
      row(
        btn('✅ Confirmar pagamento e entregar', `adm:ped:ok:${p.id}`, 3),
        btn('❌ Cancelar pedido', `adm:ped:no:${p.id}`, 4)
      ),
      row(voltar('adm:pedidos', '⬅ Pedidos')),
    ],
  };
}

function admResultado(texto, destino = 'adm:pedidos', label = '⬅ Pedidos') {
  return { content: '', embeds: [embedMensagem('Resultado', texto, COR_OK)], components: [row(voltar(destino, label))] };
}

function admRelatorio(r, cfg) {
  return {
    content: '',
    embeds: [{
      title: '📈 Relatório de vendas',
      color: corInt(cfg.cor, COR_INFO),
      fields: [
        { name: '💸 Hoje', value: `${brl(r.hoje.total)}\n${r.hoje.n} venda(s)`, inline: true },
        { name: '📅 Este mês', value: `${brl(r.mes.total)}\n${r.mes.n} venda(s)`, inline: true },
        { name: '💰 Total', value: `${brl(r.geral.total)}\n${r.geral.n} venda(s)`, inline: true },
        { name: '🧾 A confirmar', value: `${r.pendentes.n} pedido(s) • ${brl(r.pendentes.total)}`, inline: false },
        { name: '🎁 Amostras entregues', value: String(r.amostras || 0), inline: true },
        { name: '🏆 Mais vendidos', value: cortar(r.top || 'Nenhuma venda ainda.', 1024), inline: false },
      ],
      footer: { text: 'Horário de Brasília' },
    }],
    components: [row(voltar())],
  };
}

// =====================================================================
// FORMULÁRIOS (modais)
// =====================================================================

const cortaDuro = (v, n) => String(v ?? '').slice(0, n);

function campo(id, label, { estilo = 1, obrigatorio = false, max = 100, valor, placeholder } = {}) {
  const c = { type: 4, custom_id: id, label: cortar(label, 45), style: estilo, required: obrigatorio, max_length: max };
  if (valor !== undefined && valor !== null && valor !== '') c.value = cortaDuro(valor, max);
  if (placeholder) c.placeholder = cortar(placeholder, 100);
  return c;
}

const modal = (titulo, customId, campos) => ({
  title: cortar(titulo, 45),
  custom_id: customId,
  components: campos.map(c => ({ type: 1, components: [c] })),
});

const precoTexto = n => (n === undefined || n === null ? '' : String(n).replace('.', ','));

function modalProduto(p) {
  return modal(p ? 'Editar produto' : 'Novo produto', p ? `adm:m:prod:edit:${p.id}` : 'adm:m:prod:novo', [
    campo('nome', 'Nome do produto', { obrigatorio: true, max: 80, valor: p && p.nome }),
    campo('preco', 'Preço (R$)', { obrigatorio: true, max: 12, valor: p && precoTexto(p.preco), placeholder: 'Ex: 29,90' }),
    campo('descricao', 'Descrição', { estilo: 2, obrigatorio: true, max: 350, valor: p && p.descricao, placeholder: 'O que o cliente recebe, prazo, observações…' }),
    campo('estoque', 'Estoque (vazio = ilimitado)', { max: 6, valor: p && p.estoque !== null ? p.estoque : '', placeholder: 'Ex: 10   (0 = esgotado)' }),
  ]);
}

function modalAparenciaProduto(p) {
  return modal('Aparência do produto', `adm:m:prod:look:${p.id}`, [
    campo('cor', 'Cor (ex: azul ou #2196f3)', { max: 20, valor: p.cor, placeholder: 'Vazio = cor padrão da loja' }),
    campo('imagem', 'Imagem grande (link)', { max: 250, valor: p.imagem, placeholder: 'https://… (vazio = sem imagem)' }),
    campo('miniatura', 'Miniatura (link)', { max: 250, valor: p.miniatura, placeholder: 'https://… (vazio = sem miniatura)' }),
    campo('textoBotao', 'Texto do botão de compra', { max: 30, valor: p.textoBotao, placeholder: 'Vazio = padrão da loja' }),
  ]);
}

function modalEntrega(p) {
  return modal('Entrega do produto', `adm:m:prod:ent:${p.id}`, [
    campo('link', 'Link do produto (opcional)', { max: 250, valor: p.link, placeholder: 'https://… enviado ao cliente na entrega' }),
    campo('msgEntrega', 'Mensagem enviada na entrega', { estilo: 2, max: 300, valor: p.msgEntrega, placeholder: 'Vazio = "Obrigado pela compra!"' }),
  ]);
}

function modalLoja(cfg) {
  return modal('Aparência da loja', 'adm:m:loja', [
    campo('nome', 'Nome da loja', { obrigatorio: true, max: 60, valor: cfg.nome }),
    campo('cor', 'Cor padrão (ex: azul ou #2196f3)', { obrigatorio: true, max: 20, valor: cfg.cor }),
    campo('logo', 'Logo (link da imagem)', { max: 250, valor: cfg.logo, placeholder: 'https://… (vazio = sem logo)' }),
    campo('rodape', 'Rodapé dos cards', { max: 100, valor: cfg.rodape, placeholder: 'Ex: Atendimento 9h–18h' }),
    campo('textoBotao', 'Texto padrão do botão de compra', { max: 30, valor: cfg.textoBotao, placeholder: TEXTO_BOTAO_PADRAO }),
  ]);
}

function modalPix(pixAtual) {
  return modal('Configurar Pix', 'adm:m:pix', [
    campo('chave', 'Chave Pix', { obrigatorio: true, max: 77, valor: pixAtual && pixAtual.chave, placeholder: 'CPF, e-mail, telefone ou chave aleatória' }),
    campo('nome', 'Nome do recebedor', { obrigatorio: true, max: 25, valor: pixAtual && pixAtual.nome, placeholder: 'Como aparece no banco' }),
    campo('cidade', 'Cidade do recebedor', { obrigatorio: true, max: 15, valor: pixAtual && pixAtual.cidade, placeholder: 'Sua cidade' }),
    campo('qr', 'Imagem do QR Code (link, opcional)', { max: 250, valor: pixAtual && pixAtual.qr, placeholder: 'https://… (vazio = só Copia e Cola)' }),
  ]);
}

module.exports = {
  COR_OK, COR_ERRO, COR_AVISO, COR_INFO, COR_CINZA, TEXTO_BOTAO_PADRAO,
  btn, row, marca, voltar, campo, modal, textoEstoque, payloadEntrega, modalIdPrograma, embedKey, modalEntrega,
  embedCard, cardProduto, embedMensagem, telaMensagem, telaPagamento, telaAguardando, telaTestePix, embedEntrega, avisoEquipe,
  admHome, admProdutos, admProduto, admPublicar, admConfirmarExcluir, admAparencia, admPix, admAvisos, admFeedbacks,
  admPedidos, admPedido, admResultado, admRelatorio,
  modalProduto, modalAparenciaProduto, modalLoja, modalPix,
};
