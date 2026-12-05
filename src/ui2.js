// Telas das funções extras: cargo/key por produto, keys, anúncios, amostras e vídeos.
// Como em ui.js: JSON puro, sem lógica de negócio.

const { brl, cortar, corInt, precoResumo } = require('./config');
const ui = require('./ui');
const { DURACOES, nomeDuracao } = require('./keys');
const { btn, row, marca, voltar, campo, modal, embedMensagem, COR_OK, COR_ERRO, COR_AVISO, COR_INFO, COR_CINZA } = ui;

const selCanal = (id, ph) => row({ type: 8, custom_id: id, placeholder: ph, channel_types: [0, 5], min_values: 1, max_values: 1 });
const selCargo = (id, ph) => row({ type: 6, custom_id: id, placeholder: ph, min_values: 1, max_values: 1 });
const selTexto = (id, ph, options) => row({ type: 3, custom_id: id, placeholder: ph, options });

function telaSelecao({ titulo, texto, cor = COR_INFO, comps = [], voltarId, aviso = '' }) {
  return { content: aviso, embeds: [embedMensagem(titulo, texto, cor)], components: [...comps, row(voltar(voltarId))] };
}

function admConfirmar(titulo, texto, okId, cancelId, okLabel = '🗑️ Sim, excluir') {
  return { content: '', embeds: [embedMensagem(titulo, texto, COR_ERRO)], components: [row(btn(okLabel, okId, 4), btn('Cancelar', cancelId, 2))] };
}

const AUTO_MIN_PRINTS = 3; // imagens enviadas pelo cliente para a auto-verificação aprovar sozinha

const AVISO_EVERYONE = '⚠️ **@everyone** notifica todo mundo. Menções frequentes costumam fazer as pessoas **silenciarem o servidor**.';

// =====================================================================
// PRODUTO: cargo e key
// =====================================================================

function admCargoProduto(p, aviso = '') {
  return telaSelecao({
    titulo: '🏷️ Cargo da compra',
    texto: (p.cargoId ? `Quem comprar **${cortar(p.nome, 100)}** recebe o cargo <@&${p.cargoId}> quando você confirma a entrega.` : `Escolha o cargo que o comprador de **${cortar(p.nome, 100)}** recebe quando você confirma a entrega.`)
      + '\n\nO bot precisa da permissão **Gerenciar cargos** e o cargo dele precisa estar **acima** do cargo escolhido na lista de cargos do servidor.',
    comps: [selCargo(`adm:prod:cargosel:${p.id}`, 'Escolha o cargo'), ...(p.cargoId ? [row(btn('🚫 Remover cargo', `adm:prod:cargooff:${p.id}`, 4))] : [])],
    voltarId: `adm:prod:ver:${p.id}`,
    aviso,
  });
}

function admKeyProduto(p, saltOk, aviso = '') {
  const opcoes = [
    { label: 'Sem key', value: '0', description: 'Este produto não gera key', default: !p.keyHoras },
    ...DURACOES.map(d => ({ label: d.nome, value: String(d.horas), description: `Key de ${d.horas} horas`, default: p.keyHoras === d.horas })),
  ];
  return telaSelecao({
    titulo: '🔑 Key do produto',
    texto: (saltOk ? '' : '⚠️ **LICENSE_SALT** não está configurado no `.env`: sem ele o bot não consegue gerar keys.\n\n')
      + 'Se o produto gera key, a mensagem de entrega leva o botão **🔑 Enviar meu ID**. O cliente informa o ID do programa e o bot gera a key **uma vez por pedido**.\n\n'
      + (p.keyHoras ? `Duração atual: **${nomeDuracao(p.keyHoras)}**.` : 'Atualmente **sem key**.')
      + (p.planos && p.planos.length ? '\n\n📅 Este produto tem **planos**: a duração da key vem do plano que o cliente escolher, então esta opção só vale para amostras que usam este produto.' : ''),
    comps: [selTexto(`adm:prod:keysel:${p.id}`, 'Escolha a duração da key', opcoes)],
    voltarId: `adm:prod:ver:${p.id}`,
    aviso,
  });
}

// =====================================================================
// PRODUTO: planos (várias durações/preços)
// =====================================================================

function admPlanosProduto(p, saltOk, aviso = '') {
  const atual = new Map((p.planos || []).map(x => [x.h, x.p]));
  const linhas = (p.planos || []).map(x => `• **${nomeDuracao(x.h)}** — ${brl(x.p)}`);
  return telaSelecao({
    titulo: `📅 Planos de ${cortar(p.nome, 150)}`,
    texto: (saltOk ? '' : '⚠️ **LICENSE_SALT** não está configurado no `.env`: sem ele o bot não consegue gerar as keys dos planos.\n\n')
      + (linhas.length
        ? `O cliente escolhe um destes planos ao comprar, e a key sai com a duração escolhida:\n${linhas.join('\n')}`
        : 'Nenhum plano ainda: o produto é vendido por um preço só.\nEscolha abaixo uma duração para criar o primeiro plano.')
      + '\n\nPara **mudar o preço** de um plano, escolha a duração de novo. Para **remover** um plano, deixe o preço vazio.'
      + '\nCom planos, o preço do produto (✏️ Dados) não é usado na compra.',
    comps: [
      selTexto(`adm:prod:planosel:${p.id}`, 'Escolha a duração do plano', DURACOES.map(d => ({
        label: d.nome,
        value: String(d.horas),
        description: atual.has(d.horas) ? `Plano ativo: ${brl(atual.get(d.horas))} — toque para alterar` : 'Ainda não oferecido',
      }))),
      ...((p.planos || []).length ? [row(btn('🗑️ Remover todos os planos', `adm:prod:planosoff:${p.id}`, 4))] : []),
    ],
    voltarId: `adm:prod:ver:${p.id}`,
    aviso,
  });
}

function modalPlano(p, horas) {
  const atual = (p.planos || []).find(x => x.h === horas);
  return modal(`Plano: ${nomeDuracao(horas)}`, `adm:m:prod:plano:${p.id}:${horas}`, [
    campo('preco', 'Preço (R$) — vazio remove o plano', { max: 12, valor: atual ? String(atual.p).replace('.', ',') : '', placeholder: 'Ex: 29,90' }),
  ]);
}

// =====================================================================
// KEYS
// =====================================================================

function admKeys(itens, aviso = '') {
  const lista = itens.slice(0, 25);
  const comps = [];
  if (lista.length) {
    comps.push(row({
      type: 3, custom_id: 'adm:keys:sel', placeholder: 'Escolha um pedido para ver a key',
      options: lista.map(i => ({
        label: cortar(`#${i.id} · ${i.titulo}`, 100),
        value: i.id,
        description: cortar(`${i.gerada ? '✅ Key gerada' : '⏳ Aguardando o ID'} • ${i.usuario}`, 100),
      })),
    }));
  }
  comps.push(row(btn('⚡ Gerar key agora', 'adm:keys:gerar', 3), voltar()));
  return {
    content: aviso,
    embeds: [{
      title: '🔑 Keys',
      description: lista.length ? cortar(lista.map(i => `${i.gerada ? '✅' : '⏳'} **#${i.id}** · ${cortar(i.titulo, 50)} · ${cortar(i.usuario, 30)}`).join('\n'), 4096)
        : 'Nenhum pedido com key ainda.\n\nPrecisa de uma key sem pedido? Toque em **⚡ Gerar key agora**.',
      color: COR_INFO,
    }],
    components: comps,
  };
}

function admKeyDetalhe(reg, titulo, aviso = '') {
  const gerada = Boolean(reg.key);
  return {
    content: aviso,
    embeds: [{
      title: `🔑 #${reg.id}`,
      description: `**${cortar(titulo, 200)}** — <@${reg.usuarioId || reg.userId}>`,
      color: gerada ? COR_OK : COR_AVISO,
      fields: [
        { name: '⏳ Duração', value: nomeDuracao(reg.keyHoras), inline: true },
        { name: '📌 Situação', value: gerada ? '✅ Key gerada' : '⏳ O cliente ainda não informou o ID', inline: true },
        ...(gerada ? [
          { name: '💻 ID do PC', value: `\`${cortar(reg.machineId, 60)}\`` },
          { name: '🔑 Key', value: `\`${reg.key}\`` },
          { name: '🕒 Gerada', value: `<t:${Math.floor(reg.keyEm / 1000)}:R>`, inline: true },
        ] : []),
        ...(reg.keysLiberadas ? [{ name: '🔓 Liberações', value: String(reg.keysLiberadas), inline: true }] : []),
      ],
    }],
    components: [row(btn('🔓 Liberar novo ID', `adm:keys:lib:${reg.id}`, 4, { disabled: !gerada }), voltar('adm:keys', '⬅ Keys'))],
  };
}

// Gerador rápido: o dono escolhe a duração, informa o ID do PC e recebe a key na hora (sem pedido)
function admGerarKey(saltOk, aviso = '') {
  return telaSelecao({
    titulo: '⚡ Gerar key agora',
    texto: (saltOk ? '' : '⚠️ **LICENSE_SALT** não está configurado no `.env`: sem ele o bot não consegue gerar keys.\n\n')
      + 'Escolha a **duração** e depois informe o **ID do PC** que aparece no programa. A key é gerada na hora, só para você ver, sem precisar de pedido nem de compra.',
    comps: [selTexto('adm:keys:gdur', 'Escolha a duração da key', DURACOES.map(d => ({ label: d.nome, value: String(d.horas), description: `Key de ${d.horas} horas` })))],
    voltarId: 'adm:keys',
    aviso,
  });
}

function modalGerarKey(horas) {
  return modal(`Gerar key: ${nomeDuracao(horas)}`, `adm:m:keys:gen:${horas}`, [
    campo('machineId', 'ID do PC (aparece no programa)', { obrigatorio: true, max: 40, placeholder: '16 ou 32 caracteres hexadecimais' }),
  ]);
}

function admKeyGerada(key, machineId, horas, expiraEm) {
  return {
    content: '',
    embeds: [{
      title: '🔑 Key gerada',
      description: `\`\`\`${key}\`\`\`\nPasse ao cliente e peça para **ativar logo em seguida** (a key vale por até 48 horas para ativação).`,
      color: COR_OK,
      fields: [
        { name: '⏳ Duração', value: nomeDuracao(horas), inline: true },
        { name: '💻 ID do PC', value: `\`${cortar(machineId, 60)}\``, inline: false },
      ],
    }],
    components: [row(btn('⚡ Gerar outra', 'adm:keys:gerar', 3), voltar('adm:keys', '⬅ Keys'))],
  };
}

// =====================================================================
// ANÚNCIOS PROGRAMADOS
// =====================================================================

function textoRepeticao(a) {
  if (a.horarios && a.horarios.length) return `todo dia às ${a.horarios.join(', ')}`;
  const m = a.intervaloMin;
  return m % 60 === 0 ? `a cada ${m / 60} h` : `a cada ${m} min`;
}
const textoJanela = a => (a.horarios && a.horarios.length ? '—' : a.janelaIni === a.janelaFim ? 'o dia todo' : `${a.janelaIni}h às ${a.janelaFim}h`);
const textoMencao = a => (a.mencao === 'everyone' ? '@everyone ⚠️' : a.mencao === 'cargo' && a.cargoId ? `<@&${a.cargoId}>` : 'sem menção');

function admAnuncios(lista, aviso = '') {
  const itens = lista.slice(0, 25);
  const comps = [];
  if (itens.length) {
    comps.push(row({
      type: 3, custom_id: 'adm:anu:sel', placeholder: 'Escolha um anúncio',
      options: itens.map(a => ({
        label: cortar(`${a.ativo ? '▶️' : '⏸️'} ${a.nome}`, 100),
        value: a.id,
        description: cortar(`${textoRepeticao(a)} • ${a.mencao === 'everyone' ? '@everyone' : a.mencao === 'cargo' ? 'cargo' : 'sem menção'}`, 100),
      })),
    }));
  }
  comps.push(row(btn('➕ Novo anúncio', 'adm:anu:novo', 3), voltar()));
  return {
    content: aviso,
    embeds: [{
      title: '📣 Anúncios programados',
      description: itens.length
        ? cortar(itens.map(a => `${a.ativo ? '▶️' : '⏸️'} **${cortar(a.nome, 50)}** · ${textoRepeticao(a)} · ${textoMencao(a)}${a.canalId ? ` · <#${a.canalId}>` : ' · sem canal'}`).join('\n'), 4096)
        : 'Nenhum anúncio ainda.\nCrie um para o bot postar mensagens sozinho, em horários espaçados.',
      color: COR_INFO,
    }],
    components: comps,
  };
}

function admAnuncio(a, nomeProduto, aviso = '') {
  const pronto = a.canalId && (a.texto || a.produtoId);
  const avisos = [];
  if (a.mencao === 'everyone') avisos.push(AVISO_EVERYONE + (a.horarios || a.intervaloMin < 1440 ? '\nEste anúncio se repete mais de 1 vez por dia.' : ''));
  if (!a.canalId) avisos.push('📍 Falta escolher o **canal**.');
  if (a.ultimoErro) avisos.push(`❌ Último erro: ${cortar(a.ultimoErro, 300)}`);
  return {
    content: aviso,
    embeds: [{
      title: `📣 ${cortar(a.nome, 200)}`,
      description: cortar((a.produtoId ? `🛍️ Reposta o card do produto **${cortar(nomeProduto || '?', 100)}**` : `> ${cortar(a.texto || '(sem texto)', 600).replace(/\n/g, '\n> ')}`) + (avisos.length ? '\n\n' + avisos.join('\n') : ''), 4096),
      color: a.mencao === 'everyone' ? COR_AVISO : COR_INFO,
      fields: [
        { name: 'Situação', value: a.ativo ? '▶️ Ativo' : '⏸️ Pausado', inline: true },
        { name: 'Canal', value: a.canalId ? `<#${a.canalId}>` : '— não definido', inline: true },
        { name: 'Menção', value: textoMencao(a), inline: true },
        { name: 'Repetição', value: textoRepeticao(a), inline: true },
        { name: 'Horário permitido', value: textoJanela(a), inline: true },
        { name: 'Próximo envio', value: a.ativo && a.proxEnvio ? `<t:${Math.floor(a.proxEnvio / 1000)}:R>` : '—', inline: true },
      ],
      footer: { text: 'Horário de Brasília • o anúncio anterior é apagado ao postar o novo' },
    }],
    components: [
      row(
        btn('✏️ Texto e horários', `adm:anu:edit:${a.id}`, 1),
        btn('📍 Canal', `adm:anu:canal:${a.id}`, 1),
        btn('🔔 Menção', `adm:anu:mencao:${a.id}`, 1),
        btn('🛍️ Card', `adm:anu:prod:${a.id}`, 1)
      ),
      row(
        btn(a.ativo ? '⏸️ Pausar' : '▶️ Ativar', `adm:anu:toggle:${a.id}`, a.ativo ? 2 : 3, { disabled: !a.ativo && !pronto }),
        btn('📨 Enviar agora', `adm:anu:agora:${a.id}`, 2, { disabled: !pronto }),
        btn('🗑️ Excluir', `adm:anu:del:${a.id}`, 4),
        voltar('adm:anu', '⬅ Anúncios')
      ),
    ],
  };
}

function modalAnuncio(a) {
  const rep = a ? (a.horarios && a.horarios.length ? a.horarios.join(', ') : a.intervaloMin % 60 === 0 ? String(a.intervaloMin / 60) : `${a.intervaloMin}min`) : '';
  const jan = a && a.janelaIni !== undefined ? (a.janelaIni === a.janelaFim ? '0-0' : `${a.janelaIni}-${a.janelaFim}`) : '';
  return modal(a ? 'Editar anúncio' : 'Novo anúncio', a ? `adm:m:anu:edit:${a.id}` : 'adm:m:anu:novo', [
    campo('nome', 'Nome (só você vê)', { obrigatorio: true, max: 40, valor: a && a.nome }),
    campo('texto', 'Texto do anúncio', { estilo: 2, max: 350, valor: a && a.texto, placeholder: 'Vazio se for repostar o card de um produto' }),
    campo('repeticao', 'Repetição', { obrigatorio: true, max: 40, valor: rep, placeholder: 'Horas (6), minutos (30min) ou horários (12:00, 20:00)' }),
    campo('janela', 'Só enviar entre (horas)', { max: 12, valor: jan, placeholder: 'Ex: 9-22 (vazio = 9-22; 0-0 = o dia todo)' }),
    campo('imagem', 'Imagem (link, opcional)', { max: 250, valor: a && a.imagem, placeholder: 'https://…' }),
  ]);
}

function admAnuncioCanal(a) {
  return telaSelecao({
    titulo: '📍 Canal do anúncio', texto: `Em qual canal o anúncio **${cortar(a.nome, 100)}** será postado?`,
    comps: [selCanal(`adm:anu:canalsel:${a.id}`, 'Escolha o canal')], voltarId: `adm:anu:ver:${a.id}`,
  });
}

function admAnuncioMencao(a, aviso = '') {
  return telaSelecao({
    titulo: '🔔 Menção', cor: a.mencao === 'everyone' ? COR_AVISO : COR_INFO,
    texto: `Quem será notificado por **${cortar(a.nome, 100)}**? Atual: ${textoMencao(a)}.\n\n${AVISO_EVERYONE}\n\nCargos (como **@Clientes**) são a melhor opção: cada pessoa escolhe se quer ser avisada. Para cargos, o intervalo mínimo é de 1 hora.\nO bot precisa da permissão **Mencionar @everyone, @here e todos os cargos** para a menção notificar.`,
    comps: [
      selTexto(`adm:anu:mencaosel:${a.id}`, 'Sem menção ou @everyone', [
        { label: 'Sem menção', value: 'none', default: !a.mencao || a.mencao === 'none' },
        { label: '@everyone', value: 'everyone', description: 'Notifica todo mundo (cuidado com a frequência)', default: a.mencao === 'everyone' },
      ]),
      selCargo(`adm:anu:cargosel:${a.id}`, 'Ou escolha um cargo para mencionar'),
    ],
    voltarId: `adm:anu:ver:${a.id}`, aviso,
  });
}

function admAnuncioProduto(a, produtos) {
  const opcoes = [{ label: 'Usar o texto do anúncio', value: 'none', default: !a.produtoId }, ...produtos.slice(0, 24).map(p => ({
    label: cortar(p.nome, 100), value: String(p.id), description: cortar(precoResumo(p), 100), default: a.produtoId === p.id,
  }))];
  return telaSelecao({
    titulo: '🛍️ Card de produto',
    texto: 'Em vez de texto, o anúncio pode repostar o **card de um produto** (com o botão de compra) no fim do canal, para ele não ficar enterrado.',
    comps: [selTexto(`adm:anu:prodsel:${a.id}`, 'Escolha o produto', opcoes)], voltarId: `adm:anu:ver:${a.id}`,
  });
}

function embedAnuncio(a, cfg) {
  const e = { author: marca(cfg), description: cortar(a.texto || '', 4096), color: corInt(cfg.cor) };
  if (a.imagem) e.image = { url: a.imagem };
  if (cfg.rodape) e.footer = { text: cortar(cfg.rodape, 2048) };
  return e;
}

// =====================================================================
// AMOSTRAS (verificação)
// =====================================================================

function admAmostras(lista, aviso = '') {
  const itens = lista.slice(0, 25);
  const comps = [];
  if (itens.length) {
    comps.push(row({
      type: 3, custom_id: 'adm:amo:sel', placeholder: 'Escolha uma campanha',
      options: itens.map(c => ({ label: cortar(`${c.ativo ? '▶️' : '⏸️'} ${c.titulo}`, 100), value: c.id, description: cortar(`${c.aprovados || 0} amostra(s) entregue(s)`, 100) })),
    }));
  }
  comps.push(row(btn('➕ Nova campanha', 'adm:amo:novo', 3), voltar()));
  return {
    content: aviso,
    embeds: [{
      title: '🎁 Amostras grátis',
      description: itens.length ? cortar(itens.map(c => `${c.ativo ? '▶️' : '⏸️'} **${cortar(c.titulo, 60)}** · ${c.aprovados || 0} entregue(s)${c.card ? ` · <#${c.card.c}>` : ' · não publicada'}`).join('\n'), 4096)
        : 'Nenhuma campanha ainda.\nCrie uma: o cliente cumpre as etapas, envia o print e você aprova ou rejeita.',
      color: COR_INFO,
    }],
    components: comps,
  };
}

function admCampanha(c, nomeProduto, nomeCargoOk, aviso = '') {
  const entrega = c.produtoId
    ? `🛍️ Usa a entrega do produto **${cortar(nomeProduto || '?', 100)}** (mensagem, link, key e cargo dele)`
    : [
      `💬 ${c.mensagem ? 'Mensagem própria definida' : 'Mensagem padrão'}`,
      c.link ? '🔗 Link definido' : '🔗 Sem link',
      c.cargoId ? `🏷️ Cargo <@&${c.cargoId}>` : '🏷️ Sem cargo',
      c.keyHoras ? `🔑 Key de **${nomeDuracao(c.keyHoras)}**` : '🔑 Sem key',
    ].join('\n');
  return {
    content: aviso,
    embeds: [
      { ...embedEtapasBase(c), author: { name: '👁️ Assim o cliente vê as etapas' } },
      {
        title: `⚙️ ${cortar(c.titulo, 200)}`,
        description: `${c.ativo ? '▶️ Ativa' : '⏸️ Pausada'} · ${c.aprovados || 0} amostra(s) entregue(s) · ${c.card ? `card em <#${c.card.c}>` : 'ainda **não publicada**'}\n\n**Entrega**\n${entrega}\n\n**Verificação**\n${c.autoAprovar ? `🤖 **Automática**: aprova sozinha quando o cliente enviou **${AUTO_MIN_PRINTS} imagens** no tópico (inscrição, curtida e comentário). Com menos imagens, o pedido chega para você analisar.\n⚠️ Precisa da **Message Content Intent** ligada no Developer Portal.` : '👤 **Manual**: você aprova ou rejeita cada comprovante.'}`,
        color: COR_INFO,
      },
    ],
    components: [
      row(
        btn('✏️ Textos', `adm:amo:edit:${c.id}`, 1),
        btn('📦 Entrega', `adm:amo:ent:${c.id}`, 1),
        btn('📢 Publicar', `adm:amo:pub:${c.id}`, 3),
        btn(c.ativo ? '⏸️ Pausar' : '▶️ Ativar', `adm:amo:toggle:${c.id}`, 2)
      ),
      row(
        btn('🛍️ Produto', `adm:amo:prod:${c.id}`, 2),
        btn('🏷️ Cargo', `adm:amo:cargo:${c.id}`, 2),
        btn('🔑 Key', `adm:amo:key:${c.id}`, 2),
        btn(c.autoAprovar ? '🤖 Auto: ligada' : '🤖 Auto: desligada', `adm:amo:auto:${c.id}`, c.autoAprovar ? 3 : 2)
      ),
      row(btn('🗑️ Excluir', `adm:amo:del:${c.id}`, 4), voltar('adm:amo', '⬅ Amostras')),
    ],
  };
}

function modalCampanha(c) {
  return modal(c ? 'Editar campanha' : 'Nova campanha', c ? `adm:m:amo:edit:${c.id}` : 'adm:m:amo:novo', [
    campo('titulo', 'Título da campanha', { obrigatorio: true, max: 60, valor: c && c.titulo, placeholder: 'Ex: Amostra grátis' }),
    campo('etapas', 'Etapas (uma por linha)', { estilo: 2, obrigatorio: true, max: 400, valor: c && c.etapas, placeholder: 'Inscrever-se no canal\nDeixar like no vídeo\nComentar no vídeo' }),
  ]);
}

function modalCampanhaEntrega(c) {
  return modal('Entrega da amostra', `adm:m:amo:ent:${c.id}`, [
    campo('mensagem', 'Mensagem de entrega', { estilo: 2, max: 300, valor: c.mensagem, placeholder: 'Vazio = "Amostra liberada! Aproveite."' }),
    campo('link', 'Link da amostra (opcional)', { max: 250, valor: c.link, placeholder: 'https://…' }),
  ]);
}

function embedEtapasBase(c) {
  const linhas = String(c.etapas || '').split('\n').map(l => l.trim()).filter(Boolean);
  return {
    title: `🎁 ${cortar(c.titulo, 200)}`,
    description: cortar(
      'Siga as etapas abaixo e envie o print comprovando:\n\n' + linhas.map((l, n) => `> **${n + 1}.** ${l}`).join('\n')
      + '\n\n> O print deve mostrar **todas** as etapas concluídas.\n> Prints incompletos ou inválidos serão **rejeitados**.', 4096),
    color: COR_INFO,
  };
}

// Dentro do tópico privado
function embedEtapas(c, cfg) {
  const e = embedEtapasBase(c);
  e.author = marca(cfg);
  e.footer = { text: 'Envie o print aqui no tópico e depois toque em "Já enviei meu print".' };
  return e;
}

const botaoEnviei = reqId => row(btn('📤 Já enviei meu print', `amo:enviei:${reqId}`, 3));

function cardCampanha(c, cfg) {
  const e = embedEtapasBase(c);
  e.author = marca(cfg);
  e.color = corInt(cfg.cor);
  if (cfg.rodape) e.footer = { text: cortar(cfg.rodape, 2048) };
  return { embeds: [e], components: [row(btn(c.ativo ? '🎁 Pegar amostra' : 'Campanha encerrada', `amo:pegar:${c.id}`, c.ativo ? 3 : 2, { disabled: !c.ativo }))] };
}

function avisoAmostra(req, c, nota = '') {
  return {
    embeds: [{
      title: '📬 Comprovante para analisar',
      description: `<@${req.userId}> enviou o print da campanha **${cortar(c.titulo, 100)}**.\nConfira no tópico <#${req.threadId}> e decida.${nota ? `\n\n${nota}` : ''}`,
      color: COR_AVISO,
      fields: [{ name: '🧾 Pedido', value: `#${req.id}`, inline: true }, { name: '👤 Usuário', value: cortar(req.tag, 100), inline: true }],
      timestamp: new Date().toISOString(),
    }],
    components: [row(btn('✅ Aprovar', `amo:ok:${req.id}`, 3), btn('❌ Rejeitar', `amo:no:${req.id}`, 4), btn('ℹ️ Pedir info', `amo:info:${req.id}`, 2))],
  };
}

// Aviso (sem botões) quando a auto-verificação já aprovou e entregou
function avisoAmostraAuto(req, c, prints, resumo) {
  return {
    embeds: [{
      title: '🤖 Amostra aprovada automaticamente',
      description: `<@${req.userId}> enviou **${prints} imagens** na campanha **${cortar(c.titulo, 100)}** e foi aprovado pela auto-verificação.\nTópico: <#${req.threadId}>\n${resumo}`,
      color: COR_OK,
      fields: [{ name: '🧾 Pedido', value: `#${req.id}`, inline: true }, { name: '👤 Usuário', value: cortar(req.tag, 100), inline: true }],
      timestamp: new Date().toISOString(),
    }],
    components: [],
  };
}

const modalMotivo = reqId => modal('Motivo da rejeição', `amo:m:no:${reqId}`, [
  campo('motivo', 'Motivo', { estilo: 2, obrigatorio: true, max: 300, placeholder: 'Ex: o print não mostra o comentário' }),
]);

// =====================================================================
// VÍDEOS
// =====================================================================

function admVideos(cfg, fontes, aviso = '') {
  const itens = fontes.slice(0, 25);
  const comps = [];
  if (itens.length) {
    comps.push(row({
      type: 3, custom_id: 'adm:vid:sel', placeholder: 'Escolha um canal cadastrado',
      options: itens.map(f => ({ label: cortar(f.nome, 100), value: f.id, description: cortar(`${f.intervaloH > 0 ? `confere a cada ${f.intervaloH} h` : 'só manual'} • ${f.aprovar ? 'com aprovação' : 'publica direto'}`, 100) })),
    }));
  }
  comps.push(row(
    btn('➕ Canal do YouTube', 'adm:vid:novo', 3),
    btn('📍 Canal #videos', 'adm:vid:canal', 1),
    btn('🔗 Postar link', 'adm:vid:link', 1),
    btn('⏱️ Verificar agora', 'adm:vid:check', 2)
  ));
  comps.push(row(voltar()));
  return {
    content: aviso,
    embeds: [{
      title: '📺 Vídeos',
      description: `Canal de vídeos: ${cfg.canalVideos ? `<#${cfg.canalVideos}>` : '⚠️ **não definido** (toque em 📍 Canal #videos)'}\n\n`
        + (itens.length ? itens.map(f => `• **${cortar(f.nome, 60)}** · ${f.intervaloH > 0 ? `a cada ${f.intervaloH} h` : 'só manual'} · ${f.aprovar ? 'com aprovação' : 'direto'}`).join('\n') : 'Nenhum canal do YouTube cadastrado.'),
      color: COR_INFO,
    }],
    components: comps,
  };
}

function admFonte(f, aviso = '') {
  return {
    content: aviso,
    embeds: [{
      title: `📺 ${cortar(f.nome, 200)}`,
      color: COR_INFO,
      fields: [
        { name: 'Conferir', value: f.intervaloH > 0 ? `a cada ${f.intervaloH} h` : 'só quando você mandar', inline: true },
        { name: 'Vídeos novos', value: f.aprovar ? 'precisam da sua aprovação' : 'são publicados direto', inline: true },
        { name: 'Última conferência', value: f.ultimaCheck ? `<t:${Math.floor(f.ultimaCheck / 1000)}:R>` : '—', inline: true },
      ],
      description: f.ultimoErro ? `❌ Último erro: ${cortar(f.ultimoErro, 300)}` : undefined,
    }].map(e => { if (!e.description) delete e.description; return e; }),
    components: [
      row(btn('📤 Postar o último vídeo', `adm:vid:ultimo:${f.id}`, 3), btn('⏱️ Verificar', `adm:vid:chk:${f.id}`, 2)),
      row(btn('✏️ Editar', `adm:vid:edit:${f.id}`, 1), btn('🗑️ Remover', `adm:vid:del:${f.id}`, 4), voltar('adm:vid', '⬅ Vídeos')),
    ],
  };
}

function modalFonte(f) {
  return modal(f ? 'Editar canal do YouTube' : 'Canal do YouTube', f ? `adm:m:vid:edit:${f.id}` : 'adm:m:vid:novo', [
    ...(f ? [] : [campo('canal', 'Link, @nome ou ID do canal', { obrigatorio: true, max: 120, placeholder: 'https://youtube.com/@canal  ou  UCxxxxxxxxxxxxxxxxxxxxxx' })]),
    campo('intervalo', 'Conferir a cada quantas horas?', { obrigatorio: true, max: 4, valor: f ? String(f.intervaloH) : '3', placeholder: '3  (0 = só quando eu mandar)' }),
    campo('aprovar', 'Aprovar antes de postar? (sim/não)', { obrigatorio: true, max: 3, valor: f ? (f.aprovar ? 'sim' : 'não') : 'não', placeholder: 'sim = chega para você aprovar' }),
  ]);
}

const modalLinkVideo = () => modal('Postar link no #videos', 'adm:m:vid:link', [
  campo('url', 'Link do vídeo', { obrigatorio: true, max: 250, placeholder: 'https://youtube.com/watch?v=…' }),
]);

function avisoVideo(pend) {
  return {
    embeds: [{
      title: '🎬 Vídeo novo para aprovar',
      description: `**${cortar(pend.titulo, 200)}**\nCanal: ${cortar(pend.canalNome, 100)}\nhttps://www.youtube.com/watch?v=${pend.videoId}`,
      color: COR_AVISO,
    }],
    components: [row(btn('✅ Publicar no #videos', `vid:ok:${pend.id}`, 3), btn('Ignorar', `vid:no:${pend.id}`, 2))],
  };
}

module.exports = {
  AVISO_EVERYONE,
  admConfirmar, telaSelecao, selCanal, selCargo, selTexto,
  admCargoProduto, admKeyProduto, admPlanosProduto, modalPlano, admKeys, admKeyDetalhe, admGerarKey, modalGerarKey, admKeyGerada,
  admAnuncios, admAnuncio, modalAnuncio, admAnuncioCanal, admAnuncioMencao, admAnuncioProduto, embedAnuncio, textoMencao,
  AUTO_MIN_PRINTS, admAmostras, admCampanha, modalCampanha, modalCampanhaEntrega, embedEtapas, botaoEnviei, cardCampanha, avisoAmostra, avisoAmostraAuto, modalMotivo,
  admVideos, admFonte, modalFonte, modalLinkVideo, avisoVideo,
};
