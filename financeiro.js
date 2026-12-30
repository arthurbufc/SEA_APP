// Controle de notas fiscais e boletos a receber (somente administrador)
const hoje = () => agora().slice(0,10);
const diaBR = v => v ? v.split('-').reverse().join('/') : '';
const centavos = v => Math.round(Number(v) * 100);
const reais = c => brl(c / 100);

// Soma meses mantendo o dia; 31/01 + 1 mês vira o último dia de fevereiro
function somarMeses(data, n) {
  const [a,m,d] = data.split('-').map(Number);
  const ultimo = new Date(a, m + n, 0).getDate();
  const r = new Date(a, m - 1 + n, Math.min(d, ultimo));
  return `${r.getFullYear()}-${String(r.getMonth()+1).padStart(2,'0')}-${String(r.getDate()).padStart(2,'0')}`;
}
// Divide o total sem perder centavos: a sobra vai para as primeiras parcelas
function gerarParcelas(total, qtd, primeiro) {
  const c = centavos(total), base = Math.floor(c / qtd), sobra = c - base * qtd;
  return Array.from({ length: qtd }, (_, i) => ({ vencimento: somarMeses(primeiro, i),
    valor: (base + (i < sobra ? 1 : 0)) / 100, boleto: '', pago_em: '' }));
}
function situacao(p) {
  if (p.pago_em) return 'paga';
  if (p.vencimento < hoje()) return 'vencida';
  const limite = new Date(hoje() + 'T00:00'); limite.setDate(limite.getDate() + 7);
  return new Date(p.vencimento + 'T00:00') <= limite ? 'vence' : 'aberta';
}
const ROTULO = { paga: 'Paga', vencida: 'Vencida', vence: 'Vence em até 7 dias', aberta: 'Em aberto' };
const parcelasDe = notas => notas.flatMap(n => n.parcelas.map((p,i) => ({ n, p, i, s: situacao(p) })));
const soma = itens => itens.reduce((t,x) => t + centavos(x.p.valor), 0);

let finMes = null, finFiltro = 'todas', finBusca = '';

async function telaFinanceiro(id) {
  let notas;
  try { notas = await DB.notas(); }
  catch (e) { console.error(e); app.innerHTML = '<h1>Notas fiscais e boletos</h1><p>Não foi possível carregar. Confira a internet e se o arquivo financeiro.sql foi executado no Supabase.</p>'; return; }
  if (id === 'nova') return formNota(notas);
  if (id) return formNota(notas, notas.find(n => n.id === decodeURIComponent(id)));
  listaNotas(notas);
}

// Quantidade e valor das notas pelo mês de emissão, inclusive meses sem nota
function graficoEmissao(notas) {
  const meses = {};
  notas.filter(n => n.emissao).forEach(n => {
    const m = meses[n.emissao.slice(0,7)] ||= { qtd: 0, total: 0 };
    m.qtd++; m.total += centavos(n.valor);
  });
  const chaves = Object.keys(meses).sort();
  if (!chaves.length) return '';
  for (let d = chaves[0] + '-01'; d.slice(0,7) < chaves.at(-1); d = somarMeses(d, 1))
    meses[d.slice(0,7)] ||= { qtd: 0, total: 0 };
  const ordem = Object.keys(meses).sort();
  const nome = k => { const s = new Date(k + '-01T00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); return s[0].toUpperCase() + s.slice(1); };
  const curto = k => new Date(k + '-01T00:00').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '') + '/' + k.slice(2,4);
  const compacto = c => new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(c / 100);
  const colunas = (titulo, valor, rotulo) => {
    const maior = Math.max(...ordem.map(k => valor(meses[k]))) || 1;
    return `<h2>${titulo}</h2><div class="colunas">${ordem.map(k => {
      const detalhe = `${nome(k)}: ${meses[k].qtd} ${meses[k].qtd === 1 ? 'nota' : 'notas'}, ${reais(meses[k].total)}`;
      return `<button type="button" class="coluna" data-detalhe="${detalhe}" aria-label="${detalhe}">
        <span class="haste"><b>${rotulo(meses[k])}</b><i style="height:${valor(meses[k]) / maior * 130}px"></i></span><small>${curto(k)}</small></button>`;
    }).join('')}</div>`;
  };
  const ultimo = ordem.at(-1);
  return `<details class="grafico"><summary>Gráficos por mês</summary>
    ${colunas('Valor emitido (R$)', m => m.total, m => compacto(m.total))}
    ${colunas('Quantidade de notas', m => m.qtd, m => m.qtd)}
    <p id="detalhe" aria-live="polite">${nome(ultimo)}: ${meses[ultimo].qtd} ${meses[ultimo].qtd === 1 ? 'nota' : 'notas'}, ${reais(meses[ultimo].total)}</p></details>`;
}

// Abre nos meses mais recentes e mostra o valor exato da coluna tocada
function ligarGrafico() {
  const g = app.querySelector('.grafico');
  if (!g) return;
  g.ontoggle = () => g.querySelectorAll('.colunas').forEach(c => c.scrollLeft = c.scrollWidth);
  g.querySelectorAll('.coluna').forEach(c => c.onclick = () => $('#detalhe').textContent = c.dataset.detalhe);
}

function listaNotas(notas) {
  if (finMes === null) finMes = ''; // abre mostrando todos os meses
  const todas = parcelasDe(notas).sort((a,b) => a.p.vencimento.localeCompare(b.p.vencimento));
  const filtros = { todas: 'Todas', vencida: 'Vencidas', vence: 'Vencem em 7 dias', aberto: 'Em aberto', paga: 'Pagas' };
  // Vencidas e "vencem em 7 dias" são avisos: mostram todos os meses
  const geral = () => finFiltro === 'vencida' || finFiltro === 'vence';
  // Em aberto primeiro (vencimento mais antigo no topo); depois as pagas, das mais recentes às mais antigas
  todas.sort((a,b) => !!a.p.pago_em - !!b.p.pago_em || (a.p.pago_em ? -1 : 1) * a.p.vencimento.localeCompare(b.p.vencimento));
  let visiveis = [];
  app.innerHTML = `<h1>Notas fiscais e boletos</h1>
  <div class="acoes"><a class="btn amarelo" href="#/financeiro/nova">+ Nova nota</a><button id="exportar">Exportar CSV</button></div>
  ${graficoEmissao(notas)}
  <label for="mes">Mês de vencimento</label><div class="data"><input id="mes" type="month" value="${finMes}"><button id="todosmeses">Todos os meses</button></div>
  <div class="totais" id="totais"></div>
  <input id="busca" type="search" placeholder="Buscar cliente, NF, orçamento, boleto ou OS" value="${esc(finBusca)}">
  <div class="contadores">${Object.entries(filtros).map(([k,r]) => `<button data-f="${k}">${r}<b></b></button>`).join('')}</div>
  <div class="lista" id="lista"></div>`;
  const passa = (x, f) => f === 'todas' || (f === 'aberto' ? x.s !== 'paga' : x.s === f);
  const desenhar = () => {
    // Ao buscar (um cliente, uma NF), o filtro de mês é ignorado; os totais passam a ser da busca
    const sem = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f,.\-]/g,'').replace(/\s+/g,' ').toLowerCase();
    const q = sem(finBusca).trim();
    const achadas = todas.filter(x => sem(`${x.n.cliente} ${x.n.numero} ${x.n.contrato ? 'contrato de manutenção' : x.n.orcamento || ''} ${x.p.boleto} ${x.n.os_codigo}`).includes(q));
    const doMes = achadas.filter(x => q || !finMes || x.p.vencimento.startsWith(finMes));
    $('#totais').innerHTML = [['Total do período', soma(doMes)], ['Recebido', soma(doMes.filter(x => x.s === 'paga'))],
      ['Em aberto', soma(doMes.filter(x => x.s !== 'paga'))], ['Vencido (todos os meses)', soma(achadas.filter(x => x.s === 'vencida'))]]
      .map(([r,v]) => `<div>${r}<b>${reais(v)}</b></div>`).join('')
      + (p => `<div class="semana">A receber em 7 dias<b>${reais(soma(p))}</b>${p.length} ${p.length === 1 ? 'parcela' : 'parcelas'}</div>`)(achadas.filter(x => x.s === 'vence'));
    app.querySelectorAll('[data-f]').forEach(b => {
      const f = b.dataset.f, base = f === 'vencida' || f === 'vence' ? achadas : doMes;
      b.querySelector('b').textContent = base.filter(x => passa(x, f)).length;
      b.setAttribute('aria-pressed', f === finFiltro);
    });
    visiveis = (geral() ? achadas : doMes).filter(x => passa(x, finFiltro));
    $('#lista').innerHTML = visiveis.map((x,k) => `<section class="parcela ${x.s}">
      <b>${esc(x.n.cliente)}</b> <span class="status">${ROTULO[x.s]}</span>
      <p>${x.n.antiga ? 'Numeração antiga' : x.n.contrato ? 'Contrato de manutenção' : 'Orçamento: ' + (esc(x.n.orcamento) || 'não informado')}<br>NF ${esc(x.n.numero)}, parcela ${x.i+1} de ${x.n.parcelas.length}${x.n.os_codigo ? ', ' + esc(x.n.os_codigo) : ''}${x.p.boleto ? '<br>Boleto: ' + esc(x.p.boleto) : ''}<br>
      Vencimento: ${diaBR(x.p.vencimento)}${x.p.pago_em ? '<br>Pago em: ' + diaBR(x.p.pago_em) : ''}<br><b>${brl(x.p.valor)}</b></p>
      <div class="acoes"><button data-pagar="${k}" class="${x.p.pago_em ? '' : 'primario'}">${x.p.pago_em ? 'Desfazer pagamento' : 'Marcar como paga'}</button>
      <a class="btn" href="#/financeiro/${encodeURIComponent(x.n.id)}">Abrir nota</a>
      ${x.s === 'vencida' ? `<button class="zap" data-cobrar="${k}">Cobrar pelo WhatsApp</button>` : ''}</div>${x.p.cobrada_em ? `<p>Última cobrança: ${diaBR(x.p.cobrada_em)}</p>` : ''}</section>`).join('')
      || '<p>Nenhuma parcela para mostrar.</p>';
    app.querySelectorAll('[data-cobrar]').forEach(b => b.onclick = () =>
      cobrar(visiveis[+b.dataset.cobrar].n.cliente, notas, desenhar).catch(() => avisar('Não foi possível abrir a cobrança.')));
    app.querySelectorAll('[data-pagar]').forEach(b => b.onclick = async () => {
      const { n, p } = visiveis[+b.dataset.pagar];
      if (p.pago_em && !await perguntar('Desfazer o pagamento desta parcela?')) return;
      const antes = p.pago_em;
      p.pago_em = antes ? '' : hoje();
      try { await DB.salvarNota(n); listaNotas(notas); }
      catch { p.pago_em = antes; avisar('Não foi possível salvar. Confira a internet.'); }
    });
  };
  desenhar();
  ligarGrafico();
  $('#mes').onchange = e => { finMes = e.target.value; desenhar(); };
  $('#todosmeses').onclick = () => { finMes = ''; $('#mes').value = ''; desenhar(); };
  $('#busca').oninput = e => { finBusca = e.target.value; desenhar(); };
  app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { finFiltro = b.dataset.f; desenhar(); });
  $('#exportar').onclick = () => {
    const cel = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g,'""')}"`; };
    const linhas = [['cliente','nota_fiscal','orcamento','emissao','os','parcela','vencimento','valor','boleto','pago_em','situacao'].join(';'),
      ...visiveis.map(x => [x.n.cliente, x.n.numero, x.n.contrato ? 'Contrato de manutenção' : x.n.orcamento, diaBR(x.n.emissao), x.n.os_codigo, `${x.i+1} de ${x.n.parcelas.length}`,
        diaBR(x.p.vencimento), Number(x.p.valor).toFixed(2).replace('.',','), x.p.boleto, diaBR(x.p.pago_em), ROTULO[x.s]].map(cel).join(';'))];
    baixar('notas-boletos.csv', '\ufeff' + linhas.join('\r\n'), 'text/csv');
  };
}

async function formNota(notas, existente) {
  if (location.hash !== '#/financeiro/nova' && !existente) return location.hash = '#/financeiro';
  const ordens = await DB.listar();
  const n = existente || { id: 'nf' + Date.now().toString(36) + Math.random().toString(36).slice(2,7),
    cliente: '', numero: '', orcamento: '', emissao: hoje(), valor: '', os_id: '', os_codigo: '', observacoes: '', parcelas: [] };
  let parcelas = n.parcelas.map(p => ({ ...p }));
  const campo = (c, r, extra='') => `<label for="${c}">${r}</label><input id="${c}" name="${c}" value="${esc(n[c])}" ${extra}>`;
  app.innerHTML = `<h1>${existente ? 'Editar' : 'Nova'} nota</h1><form>
  <label for="os_id">OS do equipamento (opcional)</label><select id="os_id" name="os_id"><option value="">Sem vínculo</option>${ordens.map(o => `<option value="${esc(o.id)}" ${o.id===n.os_id?'selected':''}>${esc(o.codigo)} - ${esc(o.cliente)} - ${esc(o.modelo)}</option>`).join('')}</select>
  ${campo('cliente','Cliente','required')}${campo('numero','Número da nota fiscal','required')}<label class="marcar"><input type="checkbox" id="contrato" ${n.contrato?'checked':''}> Contrato de manutenção mensal (sem orçamento)</label>
  ${campo('orcamento','Número do orçamento (ex.: 446-2026)','required placeholder="446-2026" autocomplete="off"')}
  ${campo('emissao','Data de emissão','type="date" required')}
  ${campo('valor','Valor total (R$)','type="number" min="0.01" step="0.01" inputmode="decimal" required')}
  <label for="observacoes">Observações</label><textarea id="observacoes" name="observacoes" rows="2">${esc(n.observacoes)}</textarea>
  <h2>Parcelas</h2>
  <label for="qtd">Quantidade de parcelas</label><input id="qtd" type="number" min="1" max="60" value="${parcelas.length || 1}">
  <label for="primeiro">Primeiro vencimento</label><input id="primeiro" type="date" value="${esc(parcelas[0]?.vencimento || '')}">
  <div class="acoes"><button type="button" id="gerar">Gerar parcelas</button></div>
  <div id="parcelas"></div>
  <div class="acoes"><button class="primario">Salvar nota</button><a class="btn" href="#/financeiro">Cancelar</a>${existente ? '<button type="button" class="perigo" id="apagar">Excluir nota</button>' : ''}</div></form>`;
  const desenhar = () => {
    $('#parcelas').innerHTML = parcelas.map((p,i) => `<fieldset data-i="${i}"><legend>Parcela ${i+1} de ${parcelas.length}</legend>
      <label>Vencimento<input type="date" data-c="vencimento" value="${esc(p.vencimento)}" required></label>
      <label>Valor (R$)<input type="number" min="0.01" step="0.01" data-c="valor" value="${esc(p.valor)}" required></label>
      <label>Número do boleto<input data-c="boleto" value="${esc(p.boleto)}"></label>
      <label>Pago em<input type="date" data-c="pago_em" value="${esc(p.pago_em)}"></label></fieldset>`).join('');
    app.querySelectorAll('[data-c]').forEach(el => el.oninput = () => {
      parcelas[+el.closest('fieldset').dataset.i][el.dataset.c] = el.value;
    });
  };
  desenhar();
  const ajustarContrato = () => {
    const c = $('#contrato').checked, campoOrc = $('#orcamento');
    campoOrc.disabled = c; campoOrc.required = !c && !n.antiga;
    if (c) campoOrc.value = '';
  };
  ajustarContrato();
  $('#contrato').onchange = ajustarContrato;
  $('#os_id').onchange = e => {
    const o = ordens.find(x => x.id === e.target.value);
    if (!o) return;
    $('#cliente').value = o.cliente;
    if (o.numero_nota_fiscal) $('#numero').value = o.numero_nota_fiscal;
    if (o.valor_orcamento !== '') $('#valor').value = o.valor_orcamento;
  };
  $('#gerar').onclick = async () => {
    const total = $('#valor').value, qtd = Number($('#qtd').value), primeiro = $('#primeiro').value;
    if (!(centavos(total) > 0) || !Number.isInteger(qtd) || qtd < 1 || qtd > 60 || !primeiro || centavos(total) < qtd)
      return avisar('Informe o valor total, de 1 a 60 parcelas e o primeiro vencimento.');
    if (parcelas.some(p => p.pago_em || p.boleto) && !await perguntar('Gerar de novo apaga pagamentos e números de boleto. Continuar?')) return;
    parcelas = gerarParcelas(total, qtd, primeiro); desenhar();
  };
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const nova = { ...n, ...Object.fromEntries(new FormData(e.target)), parcelas };
    nova.cliente = nova.cliente.trim(); nova.numero = nova.numero.trim(); nova.contrato = $('#contrato').checked;
    nova.orcamento = nova.contrato ? '' : nova.orcamento.trim();
    if (!nova.contrato && !nova.antiga && !nova.orcamento) return avisar('Informe o número do orçamento.');
    // Só o formato 446-2026; notas já gravadas de outro jeito continuam podendo ser editadas
    if (nova.orcamento && nova.orcamento !== n.orcamento && !/^\d+-20\d{2}$/.test(nova.orcamento))
      return avisar('Escreva o número do orçamento com o ano, assim: 446-2026.');
    nova.os_codigo = ordens.find(o => o.id === nova.os_id)?.codigo || '';
    if (!parcelas.length) return avisar('Toque em "Gerar parcelas" antes de salvar.');
    if (parcelas.reduce((t,p) => t + centavos(p.valor), 0) !== centavos(nova.valor))
      return avisar('A soma das parcelas é diferente do valor total. Ajuste ou gere de novo.');
    if (notas.some(x => x.id !== nova.id && x.numero.toLowerCase() === nova.numero.toLowerCase()))
      return avisar('Já existe uma nota com esse número.');
    try { await DB.salvarNota(nova); } catch { return avisar('Não foi possível salvar. Confira a internet.'); }
    // Nota nova (ou orçamento trocado) com valor em aberto: o pedido passa para "Aguardando pagamento"
    let recado = '';
    if (!nova.antiga && nova.orcamento && nova.orcamento !== n.orcamento && parcelas.some(p => !p.pago_em)) {
      try { recado = await aguardarPagamento(nova.orcamento); }
      catch { recado = 'Não consegui atualizar a situação do pedido.'; }
    }
    avisar(`Nota salva. ${recado}`.trim());
    // Preenche a NF na OS vinculada, se ela ainda não tiver
    const os = ordens.find(o => o.id === nova.os_id);
    if (os && !os.numero_nota_fiscal) {
      try { await DB.salvar({ ...os, numero_nota_fiscal: nova.numero }); }
      catch { avisar('Nota salva, mas não consegui preencher a NF na OS.'); }
    }
    location.hash = '#/financeiro';
  };
  if (existente) $('#apagar').onclick = async () => {
    if (!await perguntar(`Excluir a nota ${n.numero} e todas as parcelas?`)) return;
    try { await DB.excluirNota(n.id); location.hash = '#/financeiro'; } catch { avisar('Não foi possível excluir.'); }
  };
}

// Cobrança pelo WhatsApp: uma mensagem com todas as parcelas vencidas do cliente
const chaveNome = v => semAcento(v).replace(/[^a-z0-9]/g, '');
async function cobrar(cliente, notas, atualizar) {
  const chave = chaveNome(cliente);
  const doCliente = notas.filter(n => chaveNome(n.cliente) === chave);
  const vencidas = parcelasDe(doCliente).filter(x => x.s === 'vencida').sort((a,b) => a.p.vencimento.localeCompare(b.p.vencimento));
  // Telefone: o usado na última cobrança; senão, o do cadastro com o mesmo nome ou razão social
  const cadastro = (await ler('clientes').catch(() => [])).find(c => [c.nome, c.razao].some(v => v && chaveNome(v) === chave));
  const fone = doCliente.find(n => n.telefone)?.telefone || cadastro?.telefones?.[0] || '';
  const total = vencidas.reduce((t,x) => t + centavos(x.p.valor), 0);
  const texto = `Olá! Aqui é da SEA Soluções em Engenharia.\n\nIdentificamos em nosso controle ${vencidas.length === 1 ? 'a parcela vencida' : 'as parcelas vencidas'} em nome de ${cliente}:\n\n`
    + vencidas.map(x => `• NF ${x.n.numero}, parcela ${x.i+1} de ${x.n.parcelas.length}, vencimento ${diaBR(x.p.vencimento)}: ${brl(x.p.valor)}`).join('\n')
    + `${vencidas.length > 1 ? `\n\nTotal: ${reais(total)}` : ''}\n\nPode verificar, por favor? Se precisar da segunda via do boleto, é só pedir. Caso o pagamento já tenha sido feito, desconsidere esta mensagem e, se possível, nos envie o comprovante. Obrigada!`;
  const d = document.createElement('dialog');
  d.className = 'escolha';
  d.innerHTML = `<div class="rodape"><h2>Cobrança</h2><button type="button" data-fechar>Fechar</button></div>
  <p><b>${esc(cliente)}</b></p>
  <label for="z-fone">WhatsApp com DDD</label><input id="z-fone" type="tel" value="${esc(fone)}">
  <p>${fone ? 'Confira se o número é o do contato certo antes de enviar.' : 'Sem telefone cadastrado. Digite o número, ou deixe em branco para escolher o contato no WhatsApp.'}</p>
  <label for="z-texto">Mensagem</label><textarea id="z-texto" rows="12">${esc(texto)}</textarea>
  <div class="acoes"><a class="btn zap" target="_blank" rel="noopener">Abrir WhatsApp</a></div>`;
  app.append(d);
  d.onclose = () => d.remove();
  d.querySelector('[data-fechar]').onclick = () => d.close();
  const link = d.querySelector('a');
  const montar = () => {
    let n = d.querySelector('#z-fone').value.replace(/\D/g, '').replace(/^0+/, '');
    if (n.length === 10 || n.length === 11) n = '55' + n;
    link.href = `https://wa.me/${n}?text=${encodeURIComponent(d.querySelector('#z-texto').value)}`;
  };
  d.oninput = montar;
  montar();
  link.onclick = async () => {
    const numero = d.querySelector('#z-fone').value.trim();
    d.close();
    vencidas.forEach(x => x.p.cobrada_em = hoje());
    doCliente.forEach(n => { if (numero) n.telefone = numero; });
    try {
      for (const n of new Set(vencidas.map(x => x.n))) await DB.salvarNota(n);
      atualizar();
    } catch { avisar('A mensagem abriu, mas a data da cobrança não foi salva.'); }
  };
  d.showModal();
}
