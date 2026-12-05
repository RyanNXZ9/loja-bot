// Botões que o CLIENTE usa: comprar, copiar código, "já paguei" e cancelar.
// Nada de digitar: tudo é botão.

const db = require('../db');
const ui = require('../ui');
const loja = require('../loja');
const zpay = require('../zpay');
const { nomeDuracao } = require('../keys');
const { brl, cortar } = require('../config');

const erro = (titulo, texto) => ui.telaMensagem(titulo, texto, ui.COR_ERRO);

// ---------- Tela de escolha de modalidade ----------

function telaEscolhaModalidade(produto, cfg, plano = null) {
  const precoManual = plano ? plano.p : produto.preco;
  const precoAuto = Number((precoManual + zpay.TAXA_ENTREGA_AUTO).toFixed(2));
  const sufixo = plano ? `:${plano.h}` : '';
  return {
    content: '',
    embeds: [{
      author: { name: cfg.nome || 'Loja', ...(cfg.logo ? { icon_url: cfg.logo } : {}) },
      title: cortar(`🛒 ${produto.nome}${plano ? ` · ${nomeDuracao(plano.h)}` : ''}`, 256),
      description: 'Escolha como quer receber o produto:',
      color: 0x5865f2,
      fields: [
        {
          name: `⚡ Entrega Automática — ${brl(precoAuto)}`,
          value: `Paga no Pix via Z-Pay. A key/link chega **sozinha** assim que o pagamento for confirmado (segundos). Taxa de R$ 2,00 incluída.`,
        },
        {
          name: `🕐 Entrega Manual — ${brl(precoManual)}`,
          value: 'Paga no Pix normal. O vendedor **confere manualmente** e entrega depois (pode demorar).',
        },
      ],
    }],
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 3, label: `⚡ Automática (${brl(precoAuto)})`, custom_id: `cli:modal:auto:${produto.id}${sufixo}` },
          { type: 2, style: 2, label: `🕐 Manual (${brl(precoManual)})`, custom_id: `cli:modal:manual:${produto.id}${sufixo}` },
        ],
      },
    ],
  };
}

// ---------- Planos (produto com várias durações/preços) ----------

function telaPlanos(produto, cfg, aviso = '') {
  return {
    content: aviso,
    embeds: [{
      author: { name: cfg.nome || 'Loja', ...(cfg.logo ? { icon_url: cfg.logo } : {}) },
      title: cortar(`🛒 ${produto.nome}`, 256),
      description: 'Escolha o **plano** que você quer comprar. A key sai com a duração do plano escolhido.',
      color: 0x5865f2,
      fields: [{ name: '📅 Planos', value: cortar(produto.planos.map(x => `• **${nomeDuracao(x.h)}** — ${brl(x.p)}`).join('\n'), 1024) }],
    }],
    components: [{
      type: 1,
      components: [{
        type: 3,
        custom_id: `cli:plano:${produto.id}`,
        placeholder: 'Escolha o plano',
        options: produto.planos.map(x => ({ label: cortar(`${nomeDuracao(x.h)} — ${brl(x.p)}`, 100), value: String(x.h) })),
      }],
    }],
  };
}

// Produto com planos exige um plano válido; sem planos, vale o preço do produto.
function planoDoPedido(produto, horas) {
  if (!produto.planos.length) return { plano: null };
  const plano = produto.planos.find(x => x.h === Number(horas));
  return plano ? { plano } : { precisaEscolher: true };
}

async function escolherPlano(i, client, ref) {
  await i.deferUpdate();
  const produto = db.getProduto(ref);
  if (!produto) return i.editReply(erro('Produto indisponível', 'Este produto não está mais à venda.'));
  if (db.semEstoque(produto)) return i.editReply(erro('Esgotado', `**${produto.nome}** está esgotado no momento.`));
  const cfg = db.getConfig();
  const r = planoDoPedido(produto, i.values[0]);
  if (r.precisaEscolher) return i.editReply(produto.planos.length ? telaPlanos(produto, cfg, '⚠️ Esse plano não está mais disponível. Escolha de novo.') : erro('Plano indisponível', 'Toque no botão de compra novamente.'));
  if (!zpay.ativo()) return comprarManual(i, client, produto.id, r.plano.h);
  return i.editReply(telaEscolhaModalidade(produto, cfg, r.plano));
}

// ---------- Compra manual (fluxo original) ----------

async function comprarManual(i, client, ref, horas) {
  const produto = db.getProduto(ref);
  if (!produto) return i.editReply(erro('Produto indisponível', 'Este produto não está mais à venda.'));
  if (db.semEstoque(produto)) return i.editReply(erro('Esgotado', `**${produto.nome}** está esgotado no momento.`));

  const pix = loja.getPix();
  if (!pix) return i.editReply(erro('Pagamento indisponível', 'A loja ainda não configurou o Pix. Avise o vendedor.'));

  const cfg = db.getConfig();
  const r = planoDoPedido(produto, horas);
  if (r.precisaEscolher) return i.editReply(telaPlanos(produto, cfg));

  const { pedido } = await db.criarPedido(
    r.plano ? { ...produto, preco: r.plano.p } : produto,
    i.user, i.channelId, { planoH: r.plano ? r.plano.h : 0 }
  );

  if (pedido.status === 'avisou') return i.editReply(ui.telaAguardando(pedido, cfg));
  return i.editReply(ui.telaPagamento(pedido, produto, cfg, { qrUrl: pix.qr || null, codigo: loja.codigoPix(pedido) }));
}

// ---------- Compra automática Z-Pay ----------

async function comprarAuto(i, client, ref, horas) {
  const produto = db.getProduto(ref);
  if (!produto) return i.editReply(erro('Produto indisponível', 'Este produto não está mais à venda.'));
  if (db.semEstoque(produto)) return i.editReply(erro('Esgotado', `**${produto.nome}** está esgotado no momento.`));

  if (!zpay.ativo()) {
    return i.editReply(erro('Pagamento automático indisponível', 'A entrega automática não está configurada. Escolha **Entrega Manual**.'));
  }

  const rp = planoDoPedido(produto, horas);
  if (rp.precisaEscolher) return i.editReply(telaPlanos(produto, db.getConfig()));
  const planoH = rp.plano ? rp.plano.h : 0;
  const valorBase = rp.plano ? rp.plano.p : produto.preco;
  const valorComTaxa = Number((valorBase + zpay.TAXA_ENTREGA_AUTO).toFixed(2));
  const tituloProduto = planoH ? `${produto.nome} · ${nomeDuracao(planoH)}` : produto.nome;

  // Verifica se já tem pedido zpay pendente para este produto (e plano) deste usuário
  const existente = db.getPedidosAtivos().find(
    p => p.usuarioId === i.user.id && p.produtoId === produto.id && (p.planoH || 0) === planoH && p.zpayStatus === 'zpay:pendente'
  );

  let pedido;
  if (existente) {
    pedido = existente;
  } else {
    // Cria cobrança na Z-Pay
    const r = await zpay.criarCobranca({
      valor: valorComTaxa,
      payerName: i.user.username || 'Cliente',
      descricao: `${tituloProduto} - Pedido bot Discord`,
    });

    if (!r.ok) return i.editReply(erro('Falha no pagamento', r.erro));

    // Cria pedido com valor + taxa e dados do zpay
    // NOTA: qrCodeBase64 NÃO é salvo no banco (string enorme, estoura o limite de 2000 chars)
    // copyPaste é pequeno e fica salvo para o botão "Copiar código"
    const { pedido: novoPedido } = await db.criarPedido(
      { ...produto, preco: valorComTaxa },
      i.user,
      i.channelId,
      { planoH }
    );
    await db.atualizar('pedido', novoPedido.id, {
      zpayId: r.paymentId,
      zpayStatus: 'zpay:pendente',
      zpayCopyPaste: r.copyPaste || null,
    });
    // guarda o QR só na memória desta requisição para mostrar ao cliente agora
    pedido = { ...db.getPedido(novoPedido.id), _qrBase64: r.qrCodeBase64 || null };
  }

  const qrParaMostrar = pedido.zpayCopyPaste ? zpay.qrUrl(pedido.zpayCopyPaste) : null;

  const cfg = db.getConfig();

  // Monta tela de pagamento Z-Pay (QR base64 + copia e cola da Z-Pay)
  return i.editReply({
    content: '',
    embeds: [{
      author: { name: cfg.nome || 'Loja', ...(cfg.logo ? { icon_url: cfg.logo } : {}) },
      title: '⚡ Pagamento via Pix (Automático)',
      description: `**${cortar(tituloProduto, 200)}**\n\nEscaneie o QR Code ou use o **Pix Copia e Cola** abaixo.\nAssim que o pagamento for confirmado, o produto é entregue **automaticamente**.`,
      color: 0x00c853,
      fields: [
        { name: '💰 Valor total', value: `**${brl(valorComTaxa)}** (inclui R$ 2,00 de taxa)`, inline: true },
        { name: '🧾 Pedido', value: `#${pedido.id}`, inline: true },
        { name: '📋 Pix Copia e Cola', value: `\`\`\`${pedido.zpayCopyPaste || 'Gerando...'}\`\`\`` },
        { name: 'ℹ️ Entrega automática', value: 'Você **não precisa tocar em nenhum botão** após pagar. A entrega acontece sozinha em até 30 segundos.' },
      ],
      ...(qrParaMostrar ? { image: { url: qrParaMostrar } } : {}),
      footer: { text: `Pedido #${pedido.id}${cfg.rodape ? ' • ' + cfg.rodape : ''}` },
    }],
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 2, label: '📋 Copiar código Pix', custom_id: `cli:copiar-zpay:${pedido.id}` },
          { type: 2, style: 4, label: 'Cancelar', custom_id: `cli:cancelar:${pedido.id}` },
        ],
      },
    ],
  });
}

// ---------- Fluxo de entrada: escolha de modalidade ----------

async function comprar(i, client, ref) {
  await i.deferReply({ ephemeral: true });

  const produto = db.getProduto(ref);
  if (!produto) return i.editReply(erro('Produto indisponível', 'Este produto não está mais à venda.'));
  if (db.semEstoque(produto)) return i.editReply(erro('Esgotado', `**${produto.nome}** está esgotado.`));

  const cfg = db.getConfig();

  // Produto com planos: o cliente escolhe primeiro a duração (e o preço)
  if (produto.planos.length) return i.editReply(telaPlanos(produto, cfg));

  // Se Z-Pay não está configurada, pula a tela de escolha e vai direto para manual
  if (!zpay.ativo()) return comprarManual(i, client, ref);

  return i.editReply(telaEscolhaModalidade(produto, cfg));
}

// ---------- Copiar código Z-Pay ----------

async function copiarZpay(i, ref) {
  const p = db.getPedido(ref);
  if (!p || p.usuarioId !== i.user.id) {
    return i.reply({ content: '❌ Esse pedido expirou. Toque no botão de compra novamente.', ephemeral: true });
  }
  if (!p.zpayCopyPaste) return i.reply({ content: '❌ Código não disponível.', ephemeral: true });
  return i.reply({ content: p.zpayCopyPaste, ephemeral: true });
}

// ---------- Funções originais ----------

async function copiar(i, ref) {
  const p = db.getPedido(ref);
  if (!p || p.usuarioId !== i.user.id || (p.status !== 'pendente' && p.status !== 'avisou')) {
    return i.reply({ content: '❌ Esse pedido expirou. Toque no botão de compra novamente.', ephemeral: true });
  }
  const codigo = loja.codigoPix(p);
  if (!codigo) return i.reply({ content: '❌ A loja ainda não configurou o Pix.', ephemeral: true });
  return i.reply({ content: codigo, ephemeral: true });
}

async function paguei(i, client, ref) {
  await i.deferUpdate();
  const cfg = db.getConfig();
  const p = db.getPedido(ref);

  if (!p || p.usuarioId !== i.user.id) {
    return i.editReply(erro('Pedido não encontrado', 'Esse pedido expirou. Toque no botão de compra novamente.'));
  }
  if (p.status === 'entregue') return i.editReply(ui.telaMensagem('Pedido já entregue', 'Esse pedido já foi confirmado e entregue. 🎉', ui.COR_OK));
  if (p.status === 'cancelado') return i.editReply(erro('Pedido cancelado', 'Esse pedido foi cancelado. Toque no botão de compra para fazer um novo.'));

  const r = await db.marcarAvisou(ref);
  if (r.mudou) await loja.notificarEquipe(client, r.pedido);
  return i.editReply(ui.telaAguardando(r.pedido, cfg));
}

async function cancelar(i, ref) {
  await i.deferUpdate();
  const p = db.getPedido(ref);

  if (!p || p.usuarioId !== i.user.id) return i.editReply(erro('Pedido não encontrado', 'Esse pedido já expirou.'));
  if (p.status === 'avisou') {
    return i.editReply(erro('Pagamento já avisado', 'Você já avisou o pagamento deste pedido. Fale com o vendedor se precisar cancelar.'));
  }
  if (p.status === 'entregue') return i.editReply(ui.telaMensagem('Pedido já entregue', 'Esse pedido já foi entregue.', ui.COR_OK));

  await db.cancelarPedido(ref);
  return i.editReply(ui.telaMensagem('Pedido cancelado', 'Tudo bem! Quando quiser, é só tocar no botão de compra de novo.', ui.COR_AVISO));
}

async function abrirFormularioId(i, refId) {
  const reg = db.acharRegistroKey(refId);
  if (!reg || (reg.usuarioId || reg.userId) !== i.user.id) {
    return i.reply({ content: '❌ Este pedido não é seu ou não existe mais.', ephemeral: true });
  }
  if (!reg.keyHoras) return i.reply({ content: '❌ Este pedido não gera key.', ephemeral: true });
  return i.showModal(ui.modalIdPrograma(reg.id));
}

async function enviarId(i, client, refId) {
  await i.deferReply({ ephemeral: true });
  const r = await loja.gerarKeyCliente(client, refId, i.user, i.fields.getTextInputValue('machineId'));
  if (!r.ok) return i.editReply(erro('Não foi possível gerar a key', r.erro));
  return i.editReply(r.payload);
}

async function tratar(i, client) {
  if (!db.estaPronto()) {
    db.tentarNovamente(client);
    return i.reply({ content: '⏳ A loja está iniciando. Tente de novo em alguns segundos.', ephemeral: true });
  }

  // Cards antigos usavam "comprar_<id ou nome>"
  if (i.customId.startsWith('comprar_')) return comprar(i, client, i.customId.slice('comprar_'.length));

  const partes = i.customId.split(':');
  const [, acao, ref, ref2, ref3] = partes;

  switch (acao) {
    case 'id': return abrirFormularioId(i, ref);
    case 'm': return ref === 'id' ? enviarId(i, client, ref2) : i.reply({ content: '❌ Formulário desatualizado.', ephemeral: true });
    case 'comprar': return comprar(i, client, ref);
    case 'plano': return escolherPlano(i, client, ref);
    case 'modal':
      // ref = 'auto' ou 'manual', ref2 = produtoId, ref3 = horas do plano (só em produto com planos)
      if (ref === 'auto') {
        await i.deferUpdate();
        return comprarAuto(i, client, ref2, ref3);
      }
      if (ref === 'manual') {
        await i.deferUpdate();
        return comprarManual(i, client, ref2, ref3);
      }
      return i.reply({ content: '❌ Botão desatualizado.', ephemeral: true });
    case 'copiar': return copiar(i, ref);
    case 'copiar-zpay': return copiarZpay(i, ref);
    case 'paguei': return paguei(i, client, ref);
    case 'cancelar': return cancelar(i, ref);
    default:
      return i.reply({ content: '❌ Botão desatualizado.', ephemeral: true });
  }
}

module.exports = { tratar };
