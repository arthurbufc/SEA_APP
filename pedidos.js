// Pedidos, orçamentos e serviços (somente administrador)
const SITUACOES = { pending: 'Pendente', awaitingApproval: 'Aguardando aprovação', sent: 'Enviado', approved: 'Aprovado',
  inProgress: 'Em andamento', awaitingPayment: 'Aguardando pagamento', completed: 'Concluído', guarantee: 'Em garantia', cancelled: 'Cancelado', rejected: 'Reprovado' };
const CORES = { pending: 'amarelo', awaitingApproval: 'amarelo', sent: 'azul', approved: 'azul', inProgress: 'azul',
  awaitingPayment: 'azul', completed: 'verde', guarantee: 'verde', cancelled: 'vermelho', rejected: 'vermelho' };
const seloPedido = p => `<span class="status cor-${CORES[p.status]}">${SITUACOES[p.status] || ''}</span>`;
const MEIOS = ['Boleto', 'Transferência bancária', 'Pix', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito', 'Cheque'];
const GRUPOS = { servico: ['servicos', 'Serviços', 'serviço'], material: ['materiais', 'Materiais', 'material'] };
const memoria = {};

// Busca em blocos: o banco devolve no máximo 1000 linhas por vez
async function ler(tabela) {
  if (memoria[tabela]) return memoria[tabela];
  const tudo = [];
  for (let i = 0; ; i += 500) {
    const bloco = ok(await sb.from(tabela).select('dados').order('id').range(i, i + 499));
    tudo.push(...bloco.map(r => r.dados));
    if (bloco.length < 500) break;
  }
  return memoria[tabela] = tudo;
}
async function gravar(tabela, ...itens) {
  ok(await sb.from(tabela).upsert(itens.map(d => ({ id: d.id, dados: d, atualizado_em: new Date().toISOString() }))));
  delete memoria[tabela];
}
async function apagar(tabela, id) { ok(await sb.from(tabela).delete().eq('id', id)); delete memoria[tabela]; }

const semAcento = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const numeroDe = p => `${p.numero}-${p.ano}`;
const novoId = () => crypto.randomUUID();
const num = v => Number(String(v).replace(',', '.')) || 0;
const totalItem = i => Math.round(num(i.preco) * (i.qtd === '' || i.qtd == null ? 1 : num(i.qtd)) * 100) / 100;
const somaItens = l => l.reduce((t, i) => t + centavos(i.total), 0);
const totalPedido = p => (somaItens(p.servicos) + somaItens(p.materiais) - centavos(p.desconto || 0)
  + centavos(p.entrega || 0) + centavos(p.outras || 0)) / 100;
const linhas = t => esc(t).replace(/\n/g, '<br>');
const voltar = (h, t = 'Voltar') => `<p><a class="btn voltar" href="${h}">‹ ${t}</a></p>`;

async function telaComercial() {
  const [, , tela, arg] = location.hash.split('/');
  const id = arg && decodeURIComponent(arg);
  if (tela === 'pedidos') return listaPedidos();
  if (tela === 'pedido') return verPedido(id);
  if (tela === 'novo') return montarPedido();
  if (tela === 'editar') return montarPedido(id);
  if (tela === 'copiar') return montarPedido(id, true);
  if (tela === 'clientes') return listaClientes();
  if (tela === 'cliente') return formCliente(id);
  if (tela === 'materiais') return listaCatalogo('material');
  if (tela === 'servicos') return listaCatalogo('servico');
  if (tela === 'material' || tela === 'servico') return formCatalogo(tela, id);
  if (tela === 'empresa') return formEmpresa();
  if (tela === 'importar') return telaImportar();
  Object.keys(memoria).forEach(k => delete memoria[k]); // ao abrir o menu, busca dados novos
  app.innerHTML = `<h1>Pedidos e orçamentos</h1>
  <div class="acoes"><a class="btn amarelo" href="#/comercial/novo">Criar novo pedido</a></div>
  <div id="reprovados"></div><div id="aprovados"></div>
  <div class="modulos">${[['pedidos', 'Pedidos', 'Orçamentos e serviços'], ['clientes', 'Clientes', 'Cadastro'],
    ['materiais', 'Materiais', 'Catálogo e estoque'], ['servicos', 'Serviços', 'Catálogo']]
    .map(([h, t, s]) => `<a class="modulo" href="#/comercial/${h}"><b>${t}</b><span>${s}</span></a>`).join('')}</div>
  <div class="acoes"><a class="btn" href="#/comercial/empresa">Dados da empresa</a><a class="btn" href="#/comercial/importar">Importar do Agenda Boa</a></div>`;
  const nao = await reprovadosPeloCliente().catch(() => []);
  if (nao.length && $('#reprovados')) $('#reprovados').innerHTML = `<h2>Reprovados pelo cliente (${nao.length})</h2><div class="lista">${nao.map(p =>
    `<a class="cartao" href="#/comercial/pedido/${encodeURIComponent(p.id)}"><b>${numeroDe(p)}</b> ${esc(p.cliente_nome)}<br><span class="reprovado">Reprovado em ${dataBR(p.reprovado_em)}</span> · <b>${brl(p.total)}</b></a>`).join('')}</div>
    <p>Saem daqui depois que você abrir o pedido.</p>`;
  const lista = await aprovadosPeloCliente().catch(() => []);
  if (lista.length && $('#aprovados')) $('#aprovados').innerHTML = `<h2>Aprovados pelo cliente (${lista.length})</h2><div class="lista">${lista.map(p =>
    `<a class="cartao" href="#/comercial/pedido/${encodeURIComponent(p.id)}"><b>${numeroDe(p)}</b> ${esc(p.cliente_nome)}<br>Aprovado em ${dataBR(p.aprovado_em)} · <b>${brl(p.total)}</b></a>`).join('')}</div>
    <p>Saem daqui quando você mudar a situação do pedido.</p>`;
}

// Reprovações que você ainda não abriu
async function reprovadosPeloCliente() {
  return ok(await sb.from('pedidos').select('dados').eq('dados->>status', 'rejected').eq('dados->>reprovado_pelo_cliente', 'true'))
    .map(r => r.dados).filter(p => !p.reprovado_visto).sort((a,b) => String(b.reprovado_em).localeCompare(String(a.reprovado_em)));
}

// Aprovados pelo cliente que você ainda não encaminhou
async function aprovadosPeloCliente() {
  return ok(await sb.from('pedidos').select('dados').eq('dados->>status', 'approved').eq('dados->>aprovado_pelo_cliente', 'true'))
    .map(r => r.dados).sort((a,b) => String(b.aprovado_em).localeCompare(String(a.aprovado_em)));
}

// Lista com busca; mostra 40 por vez para não travar o celular
function listaBusca({ titulo, topo, itens, texto, cartao, filtros }) {
  let q = '', f = '', limite = 40;
  app.innerHTML = `${voltar('#/comercial')}<h1>${titulo}</h1><div class="acoes">${topo}</div>
  <input id="q" type="search" placeholder="Buscar">
  ${filtros ? `<select id="f" aria-label="Situação"><option value="">Todas as situações (${itens.length})</option>${Object.entries(filtros)
    .map(([k, r]) => `<option value="${k}">${r} (${itens.filter(x => x.status === k).length})</option>`).join('')}</select>` : ''}
  <div class="lista" id="lista"></div><div class="acoes"><button id="mais">Ver mais</button></div>`;
  const desenhar = () => {
    const l = itens.filter(x => (!f || x.status === f) && semAcento(texto(x)).includes(semAcento(q)));
    $('#lista').innerHTML = l.slice(0, limite).map(cartao).join('') || '<p>Nada encontrado.</p>';
    $('#mais').hidden = l.length <= limite;
  };
  desenhar();
  $('#q').oninput = e => { q = e.target.value; limite = 40; desenhar(); };
  if (filtros) $('#f').onchange = e => { f = e.target.value; limite = 40; desenhar(); };
  $('#mais').onclick = () => { limite += 40; desenhar(); };
}

async function listaPedidos() {
  const itens = [...await ler('pedidos')].sort((a, b) => b.data.localeCompare(a.data) || b.numero - a.numero);
  listaBusca({ titulo: 'Pedidos', itens, filtros: SITUACOES,
    topo: '<a class="btn amarelo" href="#/comercial/novo">Criar novo pedido</a>',
    texto: p => `${numeroDe(p)} ${p.cliente_nome} ${p.referencia} ${p.equipamento}`,
    cartao: p => `<a class="cartao" href="#/comercial/pedido/${encodeURIComponent(p.id)}">
      <b>${numeroDe(p)}</b> ${seloPedido(p)}${p.aprovado_pelo_cliente && p.status === 'approved' ? ' <b class="aprovado">pelo cliente</b>' : ''}<br><b>${esc(p.cliente_nome) || 'Sem cliente'}</b><br>
      ${esc(p.referencia || p.equipamento)}<br>${diaBR(p.data)} · <b>${brl(p.total)}</b></a>` });
}

const tabelaItens = (titulo, l) => !l.length ? '' : `<h2>${titulo}</h2><table class="itens"><thead><tr><th>Descrição</th><th>Qtd.</th><th>Unitário</th><th>Preço</th></tr></thead><tbody>${l.map(i =>
  `<tr><td><b>${esc(i.descricao)}</b>${i.detalhes?.trim() ? '<br>' + linhas(i.detalhes) : ''}${i.marca ? '<br>Marca: ' + esc(i.marca) : ''}</td>
  <td>${i.qtd === '' || i.qtd == null ? '-' : String(i.qtd).replace('.', ',')} ${esc(i.unidade)}</td><td>${brl(i.preco)}</td><td>${brl(i.total)}</td></tr>`).join('')}</tbody></table>`;
const resumoValores = p => `<div class="soma">${[['Serviços', somaItens(p.servicos) / 100], ['Materiais', somaItens(p.materiais) / 100],
  ['Desconto', -p.desconto], ['Taxa de entrega', +p.entrega], ['Outras taxas', +p.outras]].filter(x => x[1])
  .map(([r, v]) => `<div><span>${r}</span><span>${brl(v)}</span></div>`).join('')}<div class="final"><span>Total</span><span>${brl(p.total)}</span></div></div>`;
const bloco = (titulo, texto) => texto?.trim() ? `<h2>${titulo}</h2><p>${linhas(texto)}</p>` : '';
const basicas = p => [['Validade do orçamento', p.validade], ['Prazo de execução', p.prazo], ['Equipamento / Serviço', p.equipamento], ['Observações', p.observacoes]]
  .filter(x => x[1]?.trim()).map(([r, v]) => `<p><b>${r}</b><br>${linhas(v)}</p>`).join('');

// Busca a versão atual de um pedido: o cliente pode ter aprovado depois que a lista foi carregada
async function atualizarPedido(id) {
  const lista = await ler('pedidos');
  const [atual] = ok(await sb.from('pedidos').select('dados').eq('id', id));
  const i = lista.findIndex(x => x.id === id);
  if (atual && i >= 0) lista[i] = atual.dados;
}

async function verPedido(id) {
  await atualizarPedido(id);
  const p = (await ler('pedidos')).find(x => x.id === id);
  if (!p) return location.hash = '#/comercial/pedidos';
  if (p.reprovado_pelo_cliente && !p.reprovado_visto) { // abrir o pedido tira o aviso de reprovação
    p.reprovado_visto = true;
    gravar('pedidos', p).catch(() => {});
  }
  const rota = encodeURIComponent(p.id);
  app.innerHTML = `${voltar('#/comercial/pedidos', 'Pedidos')}<h1>Pedido ${numeroDe(p)}</h1>
  <p>${diaBR(p.data)}<br><b>${esc(p.cliente_nome) || 'Sem cliente'}</b><br>${esc(p.referencia)}</p>
  ${p.aprovado_pelo_cliente ? `<p class="aprovado">Aprovado pelo cliente em ${dataBR(p.aprovado_em)}, no valor de ${brl(p.aprovado_total)}.${p.aprovado_total !== p.total ? ' <b>Atenção: o total mudou depois da aprovação.</b>' : ''}</p>` : ''}
  ${p.status === 'rejected' && p.reprovado_pelo_cliente ? `<p class="reprovado">Reprovado pelo cliente em ${dataBR(p.reprovado_em)}.</p>` : ''}
  <label for="st">Situação</label><select id="st" class="cor-${CORES[p.status]}">${Object.entries(SITUACOES).map(([k, r]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${r}</option>`).join('')}</select>
  <div class="acoes"><button class="primario" id="pdf">Gerar PDF</button><a class="btn" href="#/comercial/editar/${rota}">Editar</a><a class="btn" href="#/comercial/copiar/${rota}">Duplicar</a></div>
  ${basicas(p)}${tabelaItens('Serviços', p.servicos)}${tabelaItens('Materiais', p.materiais)}${resumoValores(p)}
  ${bloco('Condições de pagamento', p.condicoes)}${bloco('Meios de pagamento', p.meios.join(', '))}${bloco('Garantia', [p.garantia, p.garantia_texto].filter(Boolean).join('\n'))}
  ${bloco('Informações adicionais', p.info)}${bloco('Anotações internas', p.anotacoes)}${bloco('Relatório', p.relatorio)}
  ${p.recebimentos?.length ? `<h2>Recebimentos no Agenda Boa</h2>${p.recebimentos.map(r => `<p>${diaBR(r.data)}: ${brl(r.valor)} (${esc(r.situacao)}${r.forma ? ', ' + esc(r.forma) : ''})</p>`).join('')}` : ''}
  <div class="acoes"><button class="perigo" id="excluir">Excluir pedido</button></div>`;
  $('#st').onchange = async e => {
    e.target.className = 'cor-' + CORES[e.target.value];
    try { await gravar('pedidos', { ...p, status: e.target.value }); avisar('Situação atualizada.'); } catch { avisar('Não foi possível salvar.'); }
  };
  $('#pdf').onclick = () => gerarPDF(p).catch(() => avisar('Não foi possível gerar o PDF.'));
  $('#excluir').onclick = async () => {
    if (!confirm(`Excluir o pedido ${numeroDe(p)}?`)) return;
    try { await apagar('pedidos', p.id); await atualizarNasOS(p.id, null); location.hash = '#/comercial/pedidos'; } catch { avisar('Não foi possível excluir.'); }
  };
}

// Chamado pelo financeiro: acha o pedido pelo número escrito na nota, no formato 446-2026
async function aguardarPagamento(numero) {
  delete memoria.pedidos; // busca de novo, para não desfazer uma aprovação recém-feita
  const p = (await ler('pedidos')).find(x => numeroDe(x) === numero);
  if (!p) return `Não achei o orçamento ${numero} nos pedidos.`;
  if (!['pending', 'awaitingApproval', 'sent', 'approved', 'inProgress'].includes(p.status)) return `Pedido ${numero} continua como ${SITUACOES[p.status]}.`;
  await gravar('pedidos', { ...p, status: 'awaitingPayment' });
  return `Pedido ${numero} (${p.cliente_nome}) agora está Aguardando pagamento.`;
}

// Informações adicionais padrão dos orçamentos novos
const INFO_SEA = 'SEA SERVICOS ESPECIALIZADOS LTDA\nCNPJ: 64.734.516/0001-42\nRua Antonina do Norte, 48 – CEP 60325-610\nSão Gerardo – Fortaleza – CE\ncomercial@seaeng.com.br';
async function empresa() {
  const e = (await ler('ajustes')).find(a => a.id === 'empresa') || { id: 'empresa' };
  // Troca o texto vazio ou com o CNPJ antigo (vindo do Agenda Boa) pelos dados da SEA
  return !e.info_padrao || e.info_padrao.includes('20.895.491') ? { ...e, info_padrao: INFO_SEA } : e;
}

// Corta as sobras transparentes ou brancas em volta do traço, para a assinatura sair grande
function aparar(img) {
  const tela = document.createElement('canvas'), ctx = tela.getContext('2d', { willReadFrequently: true });
  const escala = Math.min(1, 2000 / Math.max(img.width, img.height));
  tela.width = Math.round(img.width * escala); tela.height = Math.round(img.height * escala);
  ctx.drawImage(img, 0, 0, tela.width, tela.height);
  const px = ctx.getImageData(0, 0, tela.width, tela.height).data;
  let x0 = tela.width, y0 = tela.height, x1 = -1, y1 = -1;
  for (let y = 0; y < tela.height; y++) for (let x = 0; x < tela.width; x++) {
    const i = (y * tela.width + x) * 4;
    if (px[i+3] > 40 && Math.min(px[i], px[i+1], px[i+2]) < 200) {
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) [x0, y0, x1, y1] = [0, 0, tela.width - 1, tela.height - 1];
  const w = x1 - x0 + 1, h = y1 - y0 + 1, reduz = Math.min(1, 900 / w, 400 / h);
  const saida = document.createElement('canvas');
  saida.width = Math.max(1, Math.round(w * reduz)); saida.height = Math.max(1, Math.round(h * reduz));
  saida.getContext('2d').drawImage(tela, x0, y0, w, h, 0, 0, saida.width, saida.height);
  return saida.toDataURL('image/png');
}

async function gerarPDF(p) {
  const e = { ...await empresa() };
  if (e.assinatura?.startsWith('data:image/')) { // vale também para a imagem já enviada
    const img = new Image();
    img.src = e.assinatura;
    try { await img.decode(); e.assinatura = aparar(img); } catch {}
  }
  const c = (await ler('clientes')).find(x => x.id === p.cliente_id) || { nome: p.cliente_nome, telefones: [] };
  const endereco = [[c.rua, c.numero].filter(Boolean).join(', '), c.complemento, [c.bairro, c.cidade].filter(Boolean).join(', '), c.cep && 'CEP ' + c.cep];
  const lista = l => l.filter(Boolean).map(esc).join('<br>');
  // A tabela repete um espaço no alto e no pé de cada página, já que a folha é impressa sem margem
  $('#impressao').innerHTML = `<table class="folha"><thead><tr><td></td></tr></thead><tbody><tr><td>
  <div class="topo"><img src="logo.png" alt=""><div><h3>${esc(e.nome)}</h3>${lista([e.razao, e.cnpj && 'CNPJ: ' + e.cnpj, ...(e.endereco || '').split('\n')])}</div>
    <div>${diaBR(p.data)}<br>${lista([e.email, e.telefones, e.instagram])}</div></div>
  <div class="faixa"><b>Orçamento ${numeroDe(p)}</b><br>${esc(p.referencia)}</div>
  <p><b>Cliente: ${esc(c.nome)}</b><br>${lista([c.razao, c.doc && (c.tipo === 'pf' ? 'CPF: ' : 'CNPJ: ') + c.doc, ...endereco, (c.telefones || []).join(' · '), c.email])}</p>
  ${basicas(p) ? '<h2>Informações básicas</h2>' + basicas(p) : ''}
  ${tabelaItens('Serviços', p.servicos)}${tabelaItens('Materiais', p.materiais)}${resumoValores(p)}
  ${bloco('Condições de pagamento', p.condicoes)}${bloco('Meios de pagamento', p.meios.join(', '))}
  ${p.meios.some(m => m === 'Pix' || m === 'Transferência bancária') ? bloco('Dados para pagamento', [e.pix && 'PIX: ' + e.pix, e.banco].filter(Boolean).join('\n')) : ''}
  ${bloco('Garantia', [p.garantia, p.garantia_texto].filter(Boolean).join('\n'))}${bloco('Informações adicionais', p.info)}
  <div class="assinaturas"><p>Fortaleza, ${diaBR(p.data)}</p><div><div>${e.assinatura?.startsWith('data:image/') ? `<img class="assinatura" src="${esc(e.assinatura)}" alt="Assinatura">` : ''}${lista([e.nome, e.responsavel, e.registro])}</div><div>${lista([c.nome, c.doc])}</div></div></div>
  </td></tr></tbody><tfoot><tr><td></td></tr></tfoot></table>`;
  const titulo = document.title;
  document.title = `Orçamento n. ${numeroDe(p)} (${(c.nome || '').trim()})`; // vira o nome do arquivo
  await Promise.all([...$('#impressao').querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  window.print();
  document.title = titulo;
}

async function montarPedido(id, copia) {
  const [pedidos, clientes, catalogo, e, ordens] = await Promise.all([ler('pedidos'), ler('clientes'), ler('catalogo'), empresa(), DB.listar()]);
  const usuarios = (await DB.usuarios()).filter(u => u.papel === 'cliente');
  if (id) await atualizarPedido(id);
  const antigo = id && pedidos.find(x => x.id === id);
  const hojeISO = hoje(), ano = +hojeISO.slice(0, 4);
  const proximo = Math.max(0, ...pedidos.filter(x => x.ano === ano).map(x => x.numero)) + 1;
  const p = structuredClone(antigo || { numero: proximo, ano, data: hojeISO, cliente_id: '', cliente_nome: '', referencia: '', status: 'awaitingApproval',
    validade: '10 dias', prazo: '', equipamento: '', observacoes: '', servicos: [], materiais: [], desconto: '', entrega: '', outras: '',
    condicoes: '', meios: ['Boleto', 'Transferência bancária', 'Pix'], garantia: '90 dias', garantia_texto: e.garantia_padrao || '', info: e.info_padrao || '', anotacoes: '' });
  if (!antigo) p.id = novoId();
  if (copia) Object.assign(p, { aprovado_pelo_cliente: false, reprovado_pelo_cliente: false, reprovado_em: '', aprovado_em: '', aprovado_total: null, id: novoId(), numero: proximo, ano, data: hojeISO, status: 'awaitingApproval', recebimentos: [], relatorio: '', info: e.info_padrao });

  // OS ligadas a este orçamento; só são gravadas ao salvar o pedido
  const antes = antigo && !copia ? ordens.filter(o => o.orcamento_cliente?.pedido_id === p.id).map(o => o.id) : [];
  const ligadas = new Set(antes);
  const campo = (k, r, tipo = 'text') => `<label for="p-${k}">${r}</label><input id="p-${k}" data-p="${k}" type="${tipo}" value="${esc(p[k])}">`;
  const area = (k, r, n = 3) => `<label for="p-${k}">${r}</label><textarea id="p-${k}" data-p="${k}" rows="${n}">${esc(p[k])}</textarea>`;
  const secao = (t, corpo) => `<details class="secao" open><summary>${t}</summary>${corpo}</details>`;
  app.innerHTML = `${voltar(antigo ? '#/comercial/pedido/' + encodeURIComponent(id) : '#/comercial', 'Cancelar')}
  <h1>Pedido n. <span id="titulo">${numeroDe(p)}</span></h1>
  <form id="fp">${campo('data', 'Data', 'date')}
  <label for="cli">Cliente</label><input id="cli" list="lc" placeholder="Selecione ou digite um novo cliente" value="${esc(p.cliente_nome)}" autocomplete="off">
  <datalist id="lc">${clientes.map(c => `<option value="${esc(c.nome)}">`).join('')}</datalist>
  <div id="acesso"></div>
  ${campo('referencia', 'Referência')}
  <label>Ordem de serviço</label><div id="os-ligadas"></div>
  <div class="acoes"><button type="button" id="add-os">+ Vincular a uma OS</button></div>
  ${secao('Informações básicas', campo('validade', 'Validade do orçamento') + campo('prazo', 'Prazo de execução') + area('equipamento', 'Equipamento / Serviço', 2) + area('observacoes', 'Observações', 2))}
  ${secao('Pedido', `${Object.entries(GRUPOS).map(([tipo, [k, t, um]]) => `<h2>${t}</h2><div id="${k}"></div>
    <datalist id="cat-${tipo}">${catalogo.filter(c => c.tipo === tipo).map(c => `<option value="${esc(c.descricao)}">${brl(c.preco)} ${esc((c.detalhes || '').slice(0, 60))}</option>`).join('')}</datalist>
    <div class="acoes"><button type="button" data-add="${tipo}">+ Adicionar ${um}</button></div>`).join('')}
    ${campo('desconto', 'Desconto (R$)', 'number')}${campo('entrega', 'Taxa de entrega (R$)', 'number')}${campo('outras', 'Outras taxas (R$)', 'number')}
    <div class="soma"><div class="final"><span>Total</span><span id="total"></span></div></div>`)}
  ${secao('Detalhes', `${area('condicoes', 'Condições de pagamento', 2)}<label>Meios de pagamento</label><div class="marcas">${MEIOS.map(m =>
    `<label><input type="checkbox" value="${m}" ${p.meios.includes(m) ? 'checked' : ''}> ${m}</label>`).join('')}</div>
    ${campo('garantia', 'Prazo de garantia')}${area('garantia_texto', 'Condições da garantia', 5)}${area('info', 'Informações adicionais')}${area('anotacoes', 'Anotações internas (não saem no PDF)', 2)}`)}
  <div class="fixo"><button class="primario">Salvar pedido</button></div></form>`;
  app.querySelectorAll('input[type=number]').forEach(i => { i.step = '0.01'; i.min = '0'; });

  const somar = () => { $('#total').textContent = brl(totalPedido(p)); };
  const desenhar = tipo => {
    const [k] = GRUPOS[tipo], alvo = $('#' + k);
    alvo.innerHTML = p[k].map((i, n) => `<div class="item" data-n="${n}">
      <input data-i="descricao" list="cat-${tipo}" placeholder="Descrição" value="${esc(i.descricao)}" aria-label="Descrição" required>
      <textarea data-i="detalhes" rows="2" placeholder="Detalhes" aria-label="Detalhes">${esc(i.detalhes)}</textarea>
      <div class="trio"><label>Qtd.<input data-i="qtd" type="number" step="any" min="0" value="${esc(i.qtd)}"></label>
      <label>Unidade<input data-i="unidade" value="${esc(i.unidade)}"></label>
      <label>Unitário<input data-i="preco" type="number" step="0.01" min="0" value="${esc(i.preco)}"></label></div>
      <div class="rodape"><b>${brl(i.total)}</b><button type="button" class="perigo">Remover</button></div></div>`).join('');
    alvo.querySelectorAll('.item').forEach(div => {
      const i = p[k][div.dataset.n];
      div.oninput = ev => {
        const c = ev.target.dataset.i;
        i[c] = ev.target.value;
        if (c === 'descricao') { // escolheu um item do catálogo: preenche os demais campos
          const achado = catalogo.find(x => x.tipo === tipo && x.descricao === i.descricao);
          if (achado) {
            Object.assign(i, { detalhes: achado.detalhes, unidade: achado.unidade, preco: achado.preco, marca: achado.marca, custo: achado.custo, qtd: i.qtd || 1 });
            i.total = totalItem(i); somar(); return desenhar(tipo);
          }
        }
        if (c === 'qtd' || c === 'preco') { i.total = totalItem(i); div.querySelector('.rodape b').textContent = brl(i.total); somar(); }
      };
      div.querySelector('.perigo').onclick = () => { p[k].splice(div.dataset.n, 1); desenhar(tipo); somar(); };
    });
  };
  Object.keys(GRUPOS).forEach(desenhar);
  somar();
  // Acesso do cliente escolhido: ele vê e aprova os orçamentos ligados ao cadastro dele
  const cadastro = () => clientes.find(x => semAcento(x.nome) === semAcento($('#cli').value.trim()));
  let mostrado;
  const desenharAcesso = () => {
    const nome = $('#cli').value.trim(), atual = usuarios.find(u => u.id === cadastro()?.usuario_id);
    const chave = nome ? atual?.id || 'sem' : '';
    if (chave === mostrado) return; // não apaga o que já foi digitado
    mostrado = chave;
    $('#acesso').innerHTML = !nome ? '' : atual ? `<p><b>Acesso do cliente:</b> usuário ${esc(paraLogin(atual.email))}. Ele verá este orçamento quando você salvar.</p>`
      : `<label for="acesso-u">Acesso do cliente ao aplicativo</label><select id="acesso-u"><option value="">Sem acesso</option><option value="novo">Criar login para este cliente</option>${usuarios.map(u => `<option value="${esc(u.id)}">Usar o login ${esc(paraLogin(u.email))} (${esc(u.nome)})</option>`).join('')}</select>
      <div id="novo-login" hidden><label for="acesso-nome">Nome de usuário</label><input id="acesso-nome" autocapitalize="none" spellcheck="false" autocomplete="off" placeholder="ex.: condominio.solar">
      <label for="acesso-senha">Senha inicial (mínimo 8 caracteres)</label><input id="acesso-senha" autocomplete="off"></div>`;
    const escolha = $('#acesso-u');
    if (escolha) escolha.onchange = () => { $('#novo-login').hidden = escolha.value !== 'novo'; };
  };
  desenharAcesso();
  $('#cli').addEventListener('input', desenharAcesso);
  const desenharOS = () => {
    $('#os-ligadas').innerHTML = ordens.filter(o => ligadas.has(o.id)).map(o => `<div class="rodape"><span><b>${esc(o.codigo)}</b> ${esc(o.cliente)}<br>${esc(o.tipo)} ${esc(o.modelo)}</span>
      <button type="button" class="perigo" data-tirar="${esc(o.id)}">Desvincular</button></div>`).join('') || '<p>Nenhuma OS vinculada.</p>';
    $('#os-ligadas').querySelectorAll('[data-tirar]').forEach(b => b.onclick = () => { ligadas.delete(b.dataset.tirar); desenharOS(); });
  };
  desenharOS();
  $('#add-os').onclick = () => escolherOS(ordens.filter(o => !ligadas.has(o.id)), $('#cli').value.trim(), o => { ligadas.add(o.id); desenharOS(); });
  app.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
    const tipo = b.dataset.add;
    escolherItem(tipo, catalogo, x => {
      const i = { descricao: x.descricao, detalhes: x.detalhes || '', unidade: x.unidade, qtd: 1, preco: x.preco, marca: x.marca, custo: x.custo };
      i.total = totalItem(i);
      p[GRUPOS[tipo][0]].push(i);
      desenhar(tipo); somar();
      $('#' + GRUPOS[tipo][0]).lastElementChild.scrollIntoView({ block: 'center' });
    });
  });
  app.querySelectorAll('[data-p]').forEach(el => el.addEventListener('input', () => { p[el.dataset.p] = el.value; somar(); }));
  $('#fp').onsubmit = async ev => {
    ev.preventDefault();
    const nome = $('#cli').value.trim();
    if (!nome) return avisar('Informe o cliente.');
    let acesso = $('#acesso-u')?.value || '';
    const usuario = acesso === 'novo' ? $('#acesso-nome').value.trim().toLowerCase() : '';
    const senha = acesso === 'novo' ? $('#acesso-senha').value : '';
    if (acesso === 'novo') {
      if (!/^[a-z0-9](?:[a-z0-9_-]|\.(?=[a-z0-9_-])){2,29}$/.test(usuario)) return avisar('No nome de usuário, use de 3 a 30 letras sem acento, números, ponto, hífen ou _. Sem espaços.');
      if (senha.length < 8) return avisar('A senha precisa de pelo menos 8 caracteres.');
    }
    const botao = $('.fixo button'); botao.disabled = true;
    try {
      if (acesso === 'novo') {
        try {
          await DB.gerirUsuario({ acao: 'criar', nome, email: paraEmail(usuario), senha });
          const criado = (await DB.usuarios()).find(u => u.email.toLowerCase() === paraEmail(usuario));
          if (!criado) throw new Error('login não encontrado');
          usuarios.push(criado); acesso = criado.id;
        } catch (err) { botao.disabled = false; return avisar('Não foi possível criar o login: ' + err.message); }
      }
      let c = cadastro();
      if (!c) await gravar('clientes', c = { id: novoId(), nome, tipo: 'pj', telefones: [], usuario_id: acesso });
      else if (acesso) await gravar('clientes', Object.assign(c, { usuario_id: acesso }));
      if (!clientes.includes(c)) clientes.push(c);
      if (acesso && $('#acesso-u')) $('#acesso-u').add(new Option(c.nome, acesso, true, true)); // se o pedido falhar, não recria o login
      p.cliente_id = c.id; p.cliente_nome = c.nome; p.ano = +p.data.slice(0, 4) || ano;
      p.meios = [...app.querySelectorAll('.marcas input:checked')].map(x => x.value);
      p.total = totalPedido(p);
      await gravar('pedidos', p);
      const ok = await gravarNasOS(p, ligadas, antes.filter(x => !ligadas.has(x)), c.usuario_id);
      avisar(ok ? 'Pedido salvo.' : 'Pedido salvo, mas a ordem de serviço não foi atualizada. Abra o pedido e salve de novo.');
      location.hash = '#/comercial/pedido/' + encodeURIComponent(p.id);
    } catch { botao.disabled = false; avisar('Não foi possível salvar. Confira a internet.'); }
  };
}

// Janela para escolher a ordem de serviço, com busca pelo nome do cliente
function escolherOS(ordens, cliente, usar) {
  const lista = [...ordens].sort((a, b) => String(b.data_recebimento).localeCompare(String(a.data_recebimento)));
  const texto = o => semAcento(`${o.cliente} ${o.local || ''} ${o.codigo} ${o.tipo} ${o.modelo}`);
  const d = document.createElement('dialog');
  d.className = 'escolha';
  d.innerHTML = `<div class="rodape"><h2>Vincular a uma OS</h2><button type="button" data-fechar>Fechar</button></div>
  <input type="search" placeholder="Nome do cliente" aria-label="Buscar OS pelo nome do cliente"><div class="opcoes"></div>`;
  app.append(d);
  d.onclose = () => d.remove();
  d.querySelector('[data-fechar]').onclick = () => d.close();
  const busca = d.querySelector('input'), opcoes = d.querySelector('.opcoes');
  // Já começa filtrando pelo cliente do pedido, se ele tiver alguma OS
  if (cliente && lista.some(o => texto(o).includes(semAcento(cliente)))) busca.value = cliente;
  const desenhar = () => {
    const achados = lista.filter(o => texto(o).includes(semAcento(busca.value.trim())));
    opcoes.innerHTML = achados.slice(0, 30).map((o, n) => `<button type="button" class="opcao" data-n="${n}"><b>${esc(o.codigo)} ${esc(o.cliente)}</b>
      <span>${esc(o.tipo)} ${esc(o.modelo)}${o.local ? ' · ' + esc(o.local) : ''}</span>${o.orcamento_cliente ? `<span>Já tem o orçamento ${numeroDe(o.orcamento_cliente)}</span>` : ''}</button>`).join('')
      || '<p>Nenhuma OS encontrada. Apague a busca para ver todas.</p>';
    opcoes.querySelectorAll('.opcao').forEach(b => b.onclick = () => {
      const o = achados[b.dataset.n];
      if (o.orcamento_cliente && !confirm(`Esta OS já tem o orçamento ${numeroDe(o.orcamento_cliente)}. Trocar por este?`)) return;
      d.close(); usar(o);
    });
  };
  busca.oninput = desenhar;
  desenhar();
  d.showModal();
}

// Janela para escolher um item do catálogo ou cadastrar um novo sem sair do pedido
function escolherItem(tipo, catalogo, usar) {
  const [, titulo, um] = GRUPOS[tipo], material = tipo === 'material';
  const itens = catalogo.filter(c => c.tipo === tipo).sort((a, b) => a.descricao.localeCompare(b.descricao, 'pt-BR'));
  const d = document.createElement('dialog');
  d.className = 'escolha';
  app.append(d); // some junto com a tela se o usuário sair dela
  d.onclose = () => d.remove();
  const topo = t => `<div class="rodape"><h2>${t}</h2><button type="button" data-fechar>Fechar</button></div>`;
  const ligarFechar = () => d.querySelector('[data-fechar]').onclick = () => d.close();
  const escolher = x => { d.close(); usar(x); };

  const lista = () => {
    d.innerHTML = `${topo(titulo)}<button type="button" class="amarelo" data-novo>+ Criar novo ${um}</button>
    <input type="search" placeholder="Buscar no catálogo" aria-label="Buscar no catálogo"><div class="opcoes"></div>`;
    const busca = d.querySelector('input'), opcoes = d.querySelector('.opcoes');
    const desenhar = () => {
      const q = semAcento(busca.value);
      const achados = itens.filter(x => semAcento(`${x.descricao} ${x.detalhes} ${x.marca || ''}`).includes(q));
      opcoes.innerHTML = achados.slice(0, 40).map((x, n) => `<button type="button" class="opcao" data-n="${n}"><b>${esc(x.descricao)}</b>
        <span>${esc((x.detalhes || '').slice(0, 80))}</span><strong>${brl(x.preco)}</strong></button>`).join('')
        + (achados.length > 40 ? `<p>Mostrando 40 de ${achados.length}. Digite para filtrar.</p>` : achados.length ? '' : '<p>Nada encontrado.</p>');
      opcoes.querySelectorAll('.opcao').forEach(b => b.onclick = () => escolher(achados[b.dataset.n]));
    };
    busca.oninput = desenhar;
    d.querySelector('[data-novo]').onclick = () => novo(busca.value.trim());
    ligarFechar(); desenhar();
  };

  const novo = nome => {
    const campo = (k, r, extra = '') => `<label for="n-${k}">${r}</label><input id="n-${k}" name="${k}" ${extra}>`;
    const dinheiro = 'type="number" step="0.01" min="0"';
    d.innerHTML = `${topo('Novo ' + um)}<form>${campo('descricao', 'Descrição', `required value="${esc(nome)}"`)}
    <label for="n-detalhes">Detalhes</label><textarea id="n-detalhes" name="detalhes" rows="3"></textarea>
    ${campo('unidade', 'Unidade', 'value="un."')}${material ? campo('marca', 'Marca') + campo('custo', 'Custo (R$)', dinheiro) : ''}
    ${campo('preco', 'Preço unitário (R$)', dinheiro + ' required')}${material ? campo('estoque', 'Quantidade em estoque', 'type="number" step="any" min="0"') : ''}
    <div class="acoes"><button class="primario">Salvar e adicionar</button><button type="button" data-voltar>Voltar à lista</button></div></form>`;
    ligarFechar();
    d.querySelector('[data-voltar]').onclick = lista;
    d.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const x = { id: novoId(), tipo, ...Object.fromEntries(new FormData(e.target)) };
      x.descricao = x.descricao.trim();
      if (!x.descricao) return avisar('Informe a descrição.');
      const botao = d.querySelector('.primario'); botao.disabled = true;
      try { await gravar('catalogo', x); } catch { botao.disabled = false; return avisar('Não foi possível salvar. Confira a internet.'); }
      catalogo.push(x);
      escolher(x);
      avisar('Salvo no catálogo.');
    };
  };

  lista();
  d.showModal();
}

// Formulário simples usado por clientes, catálogo e dados da empresa
function formSimples({ titulo, retorno, campos, dados, salvar, excluir, extra = '' }) {
  app.innerHTML = `${voltar(retorno)}<h1>${titulo}</h1><form>${campos.map(([k, r, t, opcoes]) => `<label for="c-${k}">${r}</label>${t === 'select'
    ? `<select id="c-${k}" name="${k}">${opcoes.map(([v, n]) => `<option value="${esc(v)}" ${v === (dados[k] || '') ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`
    : t === 'area'
    ? `<textarea id="c-${k}" name="${k}" rows="4">${esc(dados[k])}</textarea>`
    : `<input id="c-${k}" name="${k}" value="${esc(dados[k])}" ${t === 'num' ? 'type="number" step="0.01" min="0"' : ''}>`}`).join('')}
  <div class="acoes"><button class="primario">Salvar</button>${excluir ? '<button type="button" class="perigo">Excluir</button>' : ''}</div></form>${extra}`;
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    try { await salvar({ ...dados, ...Object.fromEntries(new FormData(e.target)) }); avisar('Salvo.'); location.hash = retorno; }
    catch { avisar('Não foi possível salvar. Confira a internet.'); }
  };
  if (excluir) app.querySelector('form .perigo').onclick = async () => {
    if (!confirm('Excluir este cadastro?')) return;
    try { await excluir(); location.hash = retorno; } catch { avisar('Não foi possível excluir.'); }
  };
}

async function listaClientes() {
  const itens = [...await ler('clientes')].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  listaBusca({ titulo: 'Clientes', itens, topo: '<a class="btn amarelo" href="#/comercial/cliente/novo">+ Novo cliente</a>',
    texto: c => `${c.nome} ${c.razao} ${c.doc} ${c.bairro}`,
    cartao: c => `<a class="cartao" href="#/comercial/cliente/${encodeURIComponent(c.id)}"><b>${esc(c.nome)}</b>${c.telefones?.[0] ? '<br>' + esc(c.telefones[0]) : ''}</a>` });
}

async function formCliente(id) {
  const existe = (await ler('clientes')).find(x => x.id === id);
  const c = existe || { id: novoId(), tipo: 'pj', telefones: [] };
  const usuarios = (await DB.usuarios().catch(() => [])).filter(u => u.papel === 'cliente');
  const historico = existe ? (await ler('pedidos')).filter(p => p.cliente_id === id).sort((a, b) => b.data.localeCompare(a.data)) : [];
  formSimples({ titulo: 'Cliente', retorno: '#/comercial/clientes',
    campos: [['usuario_id', 'Usuário do aplicativo (vê e aprova os orçamentos)', 'select', [['', 'Sem acesso'], ...usuarios.map(u => [u.id, `${u.nome} - ${paraLogin(u.email)}`])]], ['nome', 'Nome do cliente'], ['razao', 'Razão social'], ['doc', 'CNPJ ou CPF'], ['fone1', 'Telefone com DDD'], ['fone2', 'Outro telefone'], ['email', 'E-mail'],
      ['cep', 'CEP'], ['rua', 'Logradouro'], ['numero', 'Número'], ['complemento', 'Complemento'], ['bairro', 'Bairro'], ['cidade', 'Cidade'], ['estado', 'Estado'], ['origem', 'Como conseguiu o cliente']],
    dados: { ...c, fone1: c.telefones?.[0] || '', fone2: c.telefones?.[1] || '' },
    salvar: ({ fone1, fone2, ...d }) => {
      if (!d.nome?.trim()) throw new Error('sem nome');
      const digitos = String(d.doc || '').replace(/\D/g, '');
      return gravar('clientes', { ...d, nome: d.nome.trim(), tipo: digitos.length === 11 ? 'pf' : 'pj', telefones: [fone1, fone2].filter(Boolean) });
    },
    excluir: existe && (() => apagar('clientes', id)),
    extra: historico.length ? `<h2>Pedidos deste cliente (${historico.length})</h2><div class="lista">${historico.map(p =>
      `<a class="cartao" href="#/comercial/pedido/${encodeURIComponent(p.id)}"><b>${numeroDe(p)}</b> ${seloPedido(p)}<br>${diaBR(p.data)}<br>${esc(p.referencia)}<br><b>${brl(p.total)}</b></a>`).join('')}</div>` : '' });
}

async function listaCatalogo(tipo) {
  const itens = (await ler('catalogo')).filter(x => x.tipo === tipo).sort((a, b) => a.descricao.localeCompare(b.descricao, 'pt-BR'));
  const [, titulo, um] = GRUPOS[tipo];
  listaBusca({ titulo: 'Catálogo de ' + titulo.toLowerCase(), itens, topo: `<a class="btn amarelo" href="#/comercial/${tipo}/novo">+ Cadastrar ${um}</a>`,
    texto: i => `${i.descricao} ${i.detalhes} ${i.marca || ''}`,
    cartao: i => `<a class="cartao" href="#/comercial/${tipo}/${encodeURIComponent(i.id)}"><b>${esc(i.descricao)}</b><br>${esc((i.detalhes || '').slice(0, 90))}
      ${i.estoque !== '' && i.estoque != null ? '<br>Em estoque: ' + esc(i.estoque) : ''}<br><b>${brl(i.preco)}</b></a>` });
}

async function formCatalogo(tipo, id) {
  const existe = (await ler('catalogo')).find(x => x.id === id);
  const retorno = '#/comercial/' + GRUPOS[tipo][0];
  const material = tipo === 'material';
  formSimples({ titulo: material ? 'Material' : 'Serviço', retorno,
    campos: [['descricao', 'Descrição'], ['detalhes', 'Detalhes', 'area'], ['unidade', 'Unidade'],
      ...(material ? [['marca', 'Marca'], ['custo', 'Custo (R$)', 'num']] : []), ['preco', 'Preço unitário (R$)', 'num'],
      ...(material ? [['estoque', 'Quantidade em estoque', 'num']] : [])],
    dados: existe || { id: novoId(), tipo, unidade: 'un.' },
    salvar: d => { if (!d.descricao?.trim()) throw new Error('sem descrição'); return gravar('catalogo', d); },
    excluir: existe && (() => apagar('catalogo', id)) });
}

async function formEmpresa() {
  formSimples({ titulo: 'Dados da empresa (saem no PDF)', retorno: '#/comercial',
    campos: [['nome', 'Nome'], ['razao', 'Razão social'], ['cnpj', 'CNPJ'], ['endereco', 'Endereço', 'area'], ['email', 'E-mail'], ['telefones', 'Telefones'], ['instagram', 'Instagram'],
      ['responsavel', 'Responsável'], ['registro', 'Registro profissional'], ['pix', 'Chave PIX'], ['banco', 'Dados bancários', 'area'],
      ['garantia_padrao', 'Condições de garantia padrão', 'area'], ['info_padrao', 'Informações adicionais padrão', 'area']],
    dados: await empresa(), salvar: d => gravar('ajustes', d) });
  await campoAssinatura();
}

// A assinatura fica no banco (só o administrador lê), nunca nos arquivos do site
async function campoAssinatura() {
  const e = await empresa();
  const area = document.createElement('section');
  area.innerHTML = `<h2>Assinatura no orçamento</h2>
  ${e.assinatura ? `<img class="previa" src="${esc(e.assinatura)}" alt="Assinatura atual">` : '<p>Nenhuma assinatura adicionada.</p>'}
  <label for="ass">Escolher imagem PNG</label><input id="ass" type="file" accept="image/png">
  ${e.assinatura ? '<div class="acoes"><button type="button" class="perigo">Remover assinatura</button></div>' : ''}`;
  app.append(area);
  const guardar = async (assinatura, texto) => {
    try { await gravar('ajustes', { ...await empresa(), assinatura }); avisar(texto); formEmpresa(); }
    catch { avisar('Não foi possível salvar. Confira a internet.'); }
  };
  area.querySelector('#ass').onchange = async ev => {
    try {
      const img = await createImageBitmap(ev.target.files[0]);
      await guardar(aparar(img), 'Assinatura salva.');
    } catch { avisar('Não foi possível ler essa imagem.'); }
  };
  const remover = area.querySelector('.perigo');
  if (remover) remover.onclick = () => confirm('Remover a assinatura?') && guardar('', 'Assinatura removida.');
}

function telaImportar() {
  app.innerHTML = `${voltar('#/comercial')}<h1>Importar do Agenda Boa</h1>
  <p>Escolha o arquivo <b>agenda-boa.json</b>. Pode importar de novo sem duplicar, mas o que você alterou aqui nesses mesmos cadastros volta ao original.</p>
  <label for="arq">Arquivo</label><input id="arq" type="file" accept=".json,application/json"><p id="andamento" role="status"></p>`;
  $('#arq').onchange = async e => {
    const aviso = $('#andamento');
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!d.pedidos || !d.clientes || !d.catalogo) throw new Error('Este não é o arquivo agenda-boa.json.');
      if (!confirm(`Importar ${d.clientes.length} clientes, ${d.pedidos.length} pedidos e ${d.catalogo.length} itens de catálogo?`)) return;
      for (const t of ['clientes', 'catalogo', 'pedidos', 'ajustes']) {
        const l = d[t] || [];
        for (let i = 0; i < l.length; i += 100) {
          aviso.textContent = `Importando ${t}: ${Math.min(i + 100, l.length)} de ${l.length}...`;
          await gravar(t, ...l.slice(i, i + 100));
        }
      }
      aviso.textContent = 'Importação concluída.';
    } catch (err) { aviso.textContent = 'Falhou: ' + err.message; }
  };
}

// O cliente não tem acesso aos pedidos: ele vê uma cópia guardada na OS, sem custos nem anotações internas
function copiaParaCliente(p) {
  const itens = l => l.map(({ descricao, detalhes, unidade, qtd, preco, total, marca }) => ({ descricao, detalhes, unidade, qtd, preco, total, marca }));
  const { numero, ano, data, referencia, total, desconto, entrega, outras, validade, prazo, equipamento, observacoes, condicoes, meios, garantia, garantia_texto, info } = p;
  return { pedido_id: p.id, numero, ano, data, referencia, total, desconto, entrega, outras, validade, prazo, equipamento, observacoes,
    condicoes, meios, garantia, garantia_texto, info, servicos: itens(p.servicos), materiais: itens(p.materiais) };
}
async function atualizarNasOS(id, p) {
  try {
    for (const os of (await DB.listar()).filter(o => o.orcamento_cliente?.pedido_id === id))
      await DB.salvar({ ...os, orcamento_cliente: p && copiaParaCliente(p) });
    return true;
  } catch { return false; }
}

// Coloca o orçamento na OS; se o cliente já tinha aprovado, a OS avança
function ligarNaOS(os, p) {
  os.orcamento_cliente = copiaParaCliente(p);
  if (os.valor_orcamento === '') os.valor_orcamento = p.total;
  os.reprovado_pelo_cliente = p.status === 'rejected' && p.reprovado_pelo_cliente ? p.reprovado_em : '';
  if (p.aprovado_pelo_cliente && !os.data_orcamento_aprovado) {
    AO_AVANCAR[1].concat(AO_AVANCAR[2]).forEach(c => os[c] ||= p.aprovado_em);
    os.aprovado_pelo_cliente = p.aprovado_em;
  }
}
// Grava os vínculos escolhidos na tela do pedido
async function gravarNasOS(p, ligadas, desligadas, usuario) {
  try {
    for (const os of await DB.listar()) {
      if (ligadas.has(os.id)) { ligarNaOS(os, p); os.cliente_id ||= usuario || ''; } // o cliente também passa a ver a OS
      else if (desligadas.includes(os.id) && os.orcamento_cliente?.pedido_id === p.id) os.orcamento_cliente = null;
      else continue;
      await DB.salvar(os);
    }
    return true;
  } catch { return false; }
}

// Escolhe qual pedido aparece na tela do cliente desta OS
async function escolherOrcamento(os) {
  const pedidos = [...await ler('pedidos')].sort((a,b) => b.data.localeCompare(a.data) || b.numero - a.numero);
  const d = document.createElement('dialog');
  d.className = 'escolha';
  d.innerHTML = `<div class="rodape"><h2>Vincular orçamento</h2><button type="button" data-fechar>Fechar</button></div>
  <input type="search" placeholder="Número, cliente ou equipamento" aria-label="Buscar orçamento" value="${esc(os.local || os.cliente)}"><div class="opcoes"></div>`;
  app.append(d);
  d.onclose = () => d.remove();
  d.querySelector('[data-fechar]').onclick = () => d.close();
  const busca = d.querySelector('input'), opcoes = d.querySelector('.opcoes');
  const desenhar = () => {
    const q = semAcento(busca.value);
    const achados = pedidos.filter(p => semAcento(`${numeroDe(p)} ${p.cliente_nome} ${p.referencia} ${p.equipamento}`).includes(q));
    opcoes.innerHTML = achados.slice(0, 30).map((p,n) => `<button type="button" class="opcao" data-n="${n}"><b>${numeroDe(p)} ${esc(p.cliente_nome)}</b>
      <span>${esc(p.referencia || p.equipamento)}</span><strong>${brl(p.total)}</strong></button>`).join('') || '<p>Nada encontrado. Apague a busca para ver todos.</p>';
    opcoes.querySelectorAll('.opcao').forEach(b => b.onclick = async () => {
      const p = achados[b.dataset.n];
      d.close();
      ligarNaOS(os, p);
      if (await salvar(os)) detalhe(os.id);
    });
  };
  busca.oninput = desenhar;
  desenhar();
  d.showModal();
}
