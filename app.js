const ETAPAS = ['Recebimento','Desmontagem/orçamento','Orçamento aprovado','Equipamento em conserto','Equipamento em teste','Pronto para retirada/entrega','Entregue','Retorno / Garantia'];
const GARANTIA_DIAS = 90;
let TODAS = [];
const dia = v => new Date(v.slice(0,10) + 'T00:00');
const fimGarantia = o => { if (!o?.data_entregue) return null; const d = dia(o.data_entregue); d.setDate(d.getDate() + GARANTIA_DIAS); return d; };
const retornos = o => TODAS.filter(r => r.os_origem_id === o.id);
// Entregue com retorno ainda aberto aparece como "Retorno / Garantia"
const status = o => etapa(o) === 6 && retornos(o).some(r => etapa(r) < 6) ? 7 : etapa(o);
const sinal = o => {
  if (!o.os_origem_id) return '';
  const fim = fimGarantia(TODAS.find(x => x.id === o.os_origem_id));
  if (!fim) return 'Retorno: OS de origem sem data de entrega';
  return dia(o.data_recebimento) <= fim ? 'Dentro da garantia (90 dias)' : 'Fora da garantia';
};
const garantia = o => {
  const fim = fimGarantia(o);
  if (!fim) return 'Garantia de 90 dias começa na entrega';
  const resta = Math.round((fim - dia(agora())) / 864e5);
  return `Garantia até ${fim.toLocaleDateString('pt-BR')} (${resta < 0 ? 'encerrada' : resta + ' dias restantes'})`;
};
const aprovado = o => o.data_orcamento_aprovado ? brl(o.valor_orcamento) : 'Ainda não aprovado';
const marca = o => sinal(o) ? `<span class="status ${sinal(o).startsWith('Dentro') ? 'dentro' : ''}">${sinal(o)}</span>` : ''
// [campo, rótulo, etapa que a data indica]
const DATAS = [
  ['data_recebimento','Recebimento',0],
  ['data_entrada_desmontagem_orcamento','Desmontagem/orçamento',1],
  ['data_orcamento_pronto','Orçamento pronto',1],
  ['data_orcamento_aprovado','Orçamento aprovado',2],
  ['data_entrada_conserto','Equipamento em conserto',3],
  ['data_conserto_pronto','Conserto pronto',3],
  ['data_entrada_teste','Equipamento em teste',4],
  ['data_pronta_retirada_entrega','Pronto para retirada/entrega',5],
  ['data_entregue','Entregue (opcional)',6]
];
// Linha do tempo: sem os marcos intermediários; a entrega só aparece quando registrada
const linhaDoTempo = o => DATAS.filter(([c]) => !['data_orcamento_pronto','data_conserto_pronto'].includes(c) && (c !== 'data_entregue' || o[c]));
// Datas preenchidas ao avançar PARA cada etapa
const AO_AVANCAR = [[],['data_entrada_desmontagem_orcamento'],['data_orcamento_pronto','data_orcamento_aprovado'],
  ['data_entrada_conserto'],['data_conserto_pronto','data_entrada_teste'],
  ['data_pronta_retirada_entrega'],['data_entregue']];

const $ = s => document.querySelector(s);
const app = $('#app');
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const etapa = o => Math.max(0, ...DATAS.filter(d => o[d[0]]).map(d => d[2]));
const agora = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset()*6e4).toISOString().slice(0,16); };
const dataBR = v => v ? new Date(v).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'}) : 'Pendente';
const brl = v => v === '' || v == null ? 'A definir' : Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const selo = o => `<span class="status ${etapa(o)===4?'teste':''}">${ETAPAS[status(o)]}</span>`;
const fotoOk = f => typeof f === 'string' && f.startsWith('data:image/');

function avisar(texto) {
  const a = $('#aviso'); a.textContent = texto; a.style.display = 'block';
  clearTimeout(avisar.t); avisar.t = setTimeout(() => a.style.display = 'none', 3500);
}
async function salvar(os) {
  try { await DB.salvar(os); return true; }
  catch { avisar('Não foi possível salvar. Confira a internet e tente de novo.'); return false; }
}

let filtro = -1, busca = '';
async function painel() {
  const lista = (await DB.listar()).sort((a,b) => b.data_recebimento.localeCompare(a.data_recebimento));
  TODAS = lista;
  const emGarantia = o => sinal(o).startsWith('Dentro');
  // Orçamento pronto, esperando a resposta do cliente (filtro 9)
  const aguardando = o => etapa(o) === 1 && !!o.data_orcamento_pronto;
  const noFiltro = (o, i) => i < 0 || (i === 8 ? emGarantia(o) : i === 9 ? aguardando(o) : i === 6 ? etapa(o) === 6 : status(o) === i);
  app.innerHTML = `<input id="busca" type="search" placeholder="Buscar cliente, OS, equipamento, condomínio ou NF" value="${esc(busca)}">
  <div class="contadores">${[-1,0,1,9,2,3,4,5,6,8].map(i => `<button data-f="${i}" class="${i===4?'teste':''}" aria-pressed="${i===filtro}">${i<0?'Todas':i===8?'Retornos em garantia':i===9?'Aguardando aprovação':ETAPAS[i]}<b>${lista.filter(o => noFiltro(o, i)).length}</b></button>`).join('')}</div>
  <div class="lista" id="lista"></div>
  <h2>Backup</h2><div class="acoes"><button id="json">Exportar JSON</button><button id="csv">Exportar CSV</button><label class="btn" style="margin:0">Importar JSON<input id="imp" type="file" accept=".json,application/json" hidden></label></div>`;
  const desenhar = () => {
    const q = busca.toLowerCase();
    const vistas = lista.filter(o => noFiltro(o, filtro) && `${o.codigo} ${o.cliente} ${o.tipo} ${o.modelo} ${o.serie} ${o.local || ''} ${o.numero_nota_fiscal}`.toLowerCase().includes(q));
    $('#lista').innerHTML = vistas.map(o => `<a class="os ${etapa(o)===4?'teste':''}" href="#/os/${encodeURIComponent(o.id)}">
      ${fotoOk(o.fotos[0]) ? `<img src="${esc(o.fotos[0])}" alt="">` : '<span class="sem"></span>'}
      <div><b>${esc(o.codigo)}</b> ${selo(o)}<br><b>${esc(o.cliente)}</b><br>${esc(o.tipo)} ${esc(o.modelo)}${o.local ? '<br>Condomínio: ' + esc(o.local) : ''}<br>${brl(o.valor_orcamento)} ${marca(o)}</div></a>`).join('')
      || `<p>${lista.length ? 'Nenhuma OS com esse filtro.' : 'Nenhuma OS ainda. Toque em "+ Nova OS" para registrar o primeiro equipamento.'}</p>`;
  };
  desenhar();
  $('#busca').oninput = e => { busca = e.target.value; desenhar(); };
  app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filtro = +b.dataset.f; painel(); });
  $('#json').onclick = () => baixar('os-bombas.json', JSON.stringify(lista), 'application/json');
  $('#csv').onclick = () => {
    const campos = ['codigo','cliente','telefone','tipo','modelo','serie','local','observacoes','valor_orcamento','numero_nota_fiscal','os_origem_id', ...DATAS.map(d=>d[0])];
    const cel = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g,'""')}"`; };
    const linhas = [[...campos,'data_fim_garantia','retorno','status'].join(';'), ...lista.map(o => [...campos.map(c => cel(c==='valor_orcamento' ? String(o[c]).replace('.',',') : o[c])), cel(fimGarantia(o)?.toLocaleDateString('pt-BR')), cel(sinal(o)), cel(ETAPAS[status(o)])].join(';'))];
    baixar('os-bombas.csv', '\ufeff' + linhas.join('\r\n'), 'text/csv');
  };
  $('#imp').onchange = async e => {
    try {
      const dados = JSON.parse(await e.target.files[0].text());
      if (!Array.isArray(dados) || !dados.every(o => o.id && o.codigo && o.data_recebimento && Array.isArray(o.fotos))) throw 0;
      await DB.importar(dados); avisar(`${dados.length} OS importadas.`); painel();
    } catch { avisar('Importação falhou. Use um JSON exportado por este app e confira a internet.'); }
  };
}
function baixar(nome, texto, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], {type: tipo}));
  a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// Reduz a foto antes de salvar, pois o LocalStorage é pequeno (~5 MB)
async function comprimir(arquivo) {
  const img = new Image(); img.src = URL.createObjectURL(arquivo); await img.decode();
  const k = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = img.width*k; c.height = img.height*k;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  return c.toDataURL('image/jpeg', .65);
}

async function formulario(id, origemId) {
  const lista = TODAS = await DB.listar();
  const clientes = (await DB.usuarios()).filter(u => u.papel === 'cliente');
  const n = Math.max(0, ...lista.map(o => +String(o.codigo).replace(/\D/g,'') || 0)) + 1;
  const os = id ? await DB.obter(id) : { id: Date.now().toString(36) + Math.random().toString(36).slice(2,7),
    codigo: 'OS-' + String(n).padStart(4,'0'), data_recebimento: agora(), valor_orcamento: '', fotos: [], os_origem_id: '' };
  const origem = !id && lista.find(o => o.id === origemId);
  if (origem) for (const c of ['cliente','cliente_id','telefone','tipo','modelo','serie','local']) os[c] = origem[c];
  if (origem) os.os_origem_id = origem.id;
  if (!os) return location.hash = '#/equipamentos';
  let fotos = [...os.fotos];
  const cadastros = await ler('clientes').catch(() => []);
  const campo = (c, r, extra='') => `<label for="${c}">${r}</label><input id="${c}" name="${c}" value="${esc(os[c])}" ${extra}>`;
  app.innerHTML = `<h1>${id?'Editar':'Nova'} OS</h1><form>
  ${campo('codigo','Código da OS','required')}${campo('cliente','Nome do cliente','required')}
  ${campo('telefone','Telefone com DDD','type="tel" required')}${campo('tipo','Tipo de equipamento','required')}
  ${campo('modelo','Marca/modelo','required')}${campo('serie','Número de série')}${campo('local','Condomínio')}
  <label for="cliente_id">Acesso do cliente</label><select id="cliente_id" name="cliente_id"><option value="">Sem acesso</option>${clientes.map(u => `<option value="${esc(u.id)}" ${u.id===os.cliente_id?'selected':''}>${esc(u.nome)} - ${esc(paraLogin(u.email))}</option>`).join('')}</select>
  <label for="os_origem_id">Retorno da OS anterior</label><select id="os_origem_id" name="os_origem_id"><option value="">Não é retorno</option>${lista.filter(o => o.id !== os.id && o.data_entregue).map(o => `<option value="${esc(o.id)}" ${o.id===os.os_origem_id?'selected':''}>${esc(o.codigo)} - ${esc(o.cliente)} - ${esc(o.modelo)}</option>`).join('')}</select><p id="aviso-garantia" role="status"></p>
  <label for="observacoes">Observações</label><textarea id="observacoes" name="observacoes" rows="3">${esc(os.observacoes)}</textarea>
  ${campo('valor_orcamento','Valor do orçamento (R$)','type="number" min="0" step="0.01" inputmode="decimal"')}
  ${campo('numero_nota_fiscal','Número da nota fiscal')}
  <h2>Fotos (a primeira é a de chegada)</h2>
  <div class="acoes"><label class="btn primario">Tirar foto<input class="foto" type="file" accept="image/*" capture="environment" hidden></label>
  <label class="btn">Escolher da galeria<input class="foto" type="file" accept="image/*" multiple hidden></label></div>
  <div class="galeria" id="previas"></div>
  <h2>Datas</h2>${DATAS.map(([c,r],i) => `<label for="${c}">${r}</label><div class="data"><input id="${c}" name="${c}" type="datetime-local" value="${esc(os[c])}" ${i?'':'required'}><button type="button" data-agora="${c}">Marcar agora</button></div>`).join('')}
  <div class="acoes"><button class="primario">Salvar OS</button><a class="btn" href="${id?'#/os/'+encodeURIComponent(id):'#/equipamentos'}">Cancelar</a></div></form>`;
  const previas = () => {
    $('#previas').innerHTML = fotos.map((f,i) => `<figure><img src="${fotoOk(f)?esc(f):''}" alt="Foto ${i+1}"><button type="button" class="perigo" data-x="${i}">Remover</button></figure>`).join('');
    app.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { fotos.splice(+b.dataset.x,1); previas(); });
  };
  previas();
  app.querySelectorAll('.foto').forEach(el => el.onchange = async () => {
    for (const a of el.files) try { fotos.push(await comprimir(a)); } catch { avisar('Não consegui abrir essa imagem.'); }
    el.value = ''; previas();
  });
  const liberar = () => {
    $('#valor_orcamento').disabled = !$('#data_entrada_desmontagem_orcamento').value && !$('#valor_orcamento').value;
    const nf = $('#numero_nota_fiscal');
    nf.disabled = !$('#data_orcamento_aprovado').value;
    nf.classList.toggle('destaque', !nf.disabled);
    nf.placeholder = nf.disabled ? 'Liberado após aprovação do orçamento' : 'Informe a NF';
    const texto = sinal({ os_origem_id: $('#os_origem_id').value, data_recebimento: $('#data_recebimento').value || agora() });
    $('#aviso-garantia').innerHTML = texto ? `<b>${texto}</b>` : '';
  };
  liberar();
  app.querySelector('form').oninput = liberar;
  // Sugestões: clientes cadastrados e nomes já usados em outras OS. Ao escolher, completa telefone e acesso
  const nomes = new Set(cadastros.map(c => semAcento(c.nome)));
  const sugestoes = [...cadastros];
  for (const o of lista) if (o.cliente && !nomes.has(semAcento(o.cliente))) { nomes.add(semAcento(o.cliente)); sugestoes.push({ nome: o.cliente }); }
  let posto = {}; // o que foi preenchido sozinho pode ser trocado ao escolher outro cliente
  sugerirClientes($('#cliente'), sugestoes, c => {
    const anterior = [...lista].reverse().find(o => semAcento(o.cliente) === semAcento(c.nome));
    for (const [id, valor] of [['telefone', c.telefones?.[0] || anterior?.telefone || ''], ['cliente_id', c.usuario_id || anterior?.cliente_id || '']]) {
      const el = $('#' + id);
      if (el.value && el.value !== posto[id]) continue;
      el.value = valor; posto[id] = el.value;
    }
  });
  app.querySelectorAll('[data-agora]').forEach(b => b.onclick = () => { $('#'+b.dataset.agora).value = agora(); liberar(); });
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const novo = { ...os, ...Object.fromEntries(new FormData(e.target)), fotos };
    novo.codigo = novo.codigo.trim();
    if (lista.some(o => o.id !== novo.id && o.codigo.toLowerCase() === novo.codigo.toLowerCase())) return avisar('Já existe uma OS com esse código.');
    const ant = lista.find(o => o.id === novo.os_origem_id);
    if (ant && novo.data_recebimento < ant.data_entregue) return avisar('O retorno não pode ser anterior à entrega da OS de origem.');
    if (await salvar(novo)) { avisar('OS salva.'); location.hash = '#/os/' + encodeURIComponent(novo.id); }
  };
}

async function detalhe(id) {
  TODAS = await DB.listar();
  const os = TODAS.find(o => o.id === id);
  if (!os) return location.hash = '#/equipamentos';
  const e = etapa(os);
  let fone = String(os.telefone).replace(/\D/g,'');
  if (fone.length <= 11) fone = '55' + fone;
  const msg = `Olá, ${os.cliente}!\nOS ${os.codigo} - ${os.tipo} ${os.modelo}${os.local ? '\nCondomínio: ' + os.local : ''}\nSituação: ${ETAPAS[status(os)]}\n${os.data_orcamento_aprovado ? 'Valor aprovado' : 'Orçamento'}: ${brl(os.valor_orcamento)}\nRecebido em: ${dataBR(os.data_recebimento)}${os.numero_nota_fiscal ? '\nNF: ' + os.numero_nota_fiscal : ''}${os.data_entregue ? '\n' + garantia(os) : ''}`;
  const pai = TODAS.find(o => o.id === os.os_origem_id);
  app.innerHTML = `<h1>${esc(os.codigo)}</h1>${selo(os)}
  <p><b>${esc(os.cliente)}</b><br><a href="tel:${esc(os.telefone)}">${esc(os.telefone)}</a><br>${esc(os.tipo)} ${esc(os.modelo)}<br>Série: ${esc(os.serie) || 'não informada'}<br>Condomínio: ${esc(os.local) || 'não informado'}</p>
  <p>Orçamento: <b>${brl(os.valor_orcamento)}</b><br>Valor aprovado: <b>${aprovado(os)}</b><br>Nota fiscal: <b>${esc(os.numero_nota_fiscal) || 'não informada'}</b></p>
  ${os.aprovado_pelo_cliente ? `<p class="aprovado">Orçamento aprovado pelo cliente em ${dataBR(os.aprovado_pelo_cliente)}.</p>` : ''}
  ${os.reprovado_pelo_cliente && !os.data_orcamento_aprovado ? `<p class="reprovado">Orçamento reprovado pelo cliente em ${dataBR(os.reprovado_pelo_cliente)}.</p>` : ''}
  <h2>Orçamento na tela do cliente</h2>${os.orcamento_cliente ? `${orcamentoCliente(os.orcamento_cliente)}
  <div class="acoes"><a class="btn" href="#/comercial/pedido/${encodeURIComponent(os.orcamento_cliente.pedido_id)}">Abrir pedido</a><button class="perigo" id="desvincular">Tirar da tela do cliente</button></div>`
  : '<p>Nenhum orçamento vinculado.</p><div class="acoes"><button id="vincular">Vincular orçamento</button></div>'}
  ${os.cliente_id ? '' : '<p>Esta OS está sem "Acesso do cliente". Toque em Editar para escolher quem pode vê-la.</p>'}
  <p><b>${garantia(os)}</b></p>${marca(os)}${pai ? `<p>OS de origem: <a href="#/os/${encodeURIComponent(pai.id)}">${esc(pai.codigo)}</a></p>` : ''}
  <p style="white-space:pre-wrap">${esc(os.observacoes)}</p>
  <div class="acoes">${e===1 && !os.data_orcamento_pronto ? '<button class="primario" id="pronto">Marcar orçamento pronto</button>' : ''}${e<6 ? `<button class="amarelo" id="avancar">Avançar para: ${ETAPAS[e+1]}</button>` : ''}
  <a class="btn zap" target="_blank" rel="noopener" href="https://wa.me/${fone}?text=${encodeURIComponent(msg)}">Enviar no WhatsApp</a>
  <a class="btn" href="#/editar/${encodeURIComponent(id)}">Editar</a>${os.data_entregue ? `<a class="btn primario" href="#/retorno/${encodeURIComponent(id)}">Registrar retorno em garantia</a>` : ''}</div>
  <h2>Histórico de retornos</h2>${retornos(os).map(r => `<p><a href="#/os/${encodeURIComponent(r.id)}">${esc(r.codigo)}</a>, ${dataBR(r.data_recebimento)}, ${ETAPAS[etapa(r)]} ${marca(r)}</p>`).join('') || '<p>Nenhum retorno.</p>'}
  <h2>Fotos</h2><div class="galeria">${os.fotos.filter(fotoOk).map((f,i) => `<figure><img src="${esc(f)}" alt="Foto ${i+1}"><figcaption>${i?'Foto '+(i+1):'Chegada'}</figcaption></figure>`).join('') || '<p>Sem foto. Toque em Editar para adicionar.</p>'}</div>
  <h2>Linha do tempo</h2><ol class="cano">${linhaDoTempo(os).map(([c,r]) => `<li class="${os[c]?'ok':''}"><b>${r}</b><br>${dataBR(os[c])}</li>`).join('')}</ol>
  <button class="perigo" id="excluir">Excluir OS</button><dialog><img alt="Foto ampliada"></dialog>`;
  const d = app.querySelector('dialog');
  app.querySelectorAll('.galeria img').forEach(i => i.onclick = () => { d.firstChild.src = i.src; d.showModal(); });
  d.onclick = () => d.close();
  if ($('#pronto')) $('#pronto').onclick = async () => {
    if (os.valor_orcamento === '') { avisar('Informe o valor do orçamento antes.'); location.hash = '#/editar/' + encodeURIComponent(id); return; }
    os.data_orcamento_pronto = agora();
    if (await salvar(os)) detalhe(id);
  };
  if (e<6) $('#avancar').onclick = async () => {
    if (e === 1 && os.valor_orcamento === '') { avisar('Informe o valor do orçamento antes de avançar.'); location.hash = '#/editar/' + encodeURIComponent(id); return; }
    if (!await perguntar(`Mover para "${ETAPAS[e+1]}"?`)) return;
    AO_AVANCAR[e+1].forEach(c => os[c] ||= agora());
    if (await salvar(os)) detalhe(id);
  };
  if ($('#vincular')) $('#vincular').onclick = () => escolherOrcamento(os).catch(() => avisar('Não foi possível abrir os orçamentos.'));
  if ($('#desvincular')) $('#desvincular').onclick = async () => {
    if (!await perguntar('Tirar este orçamento da tela do cliente?')) return;
    os.orcamento_cliente = null;
    if (await salvar(os)) detalhe(id);
  };
  $('#excluir').onclick = async () => {
    if (retornos(os).length) return avisar('Esta OS tem retornos vinculados. Exclua ou desvincule os retornos antes.');
    if (!await perguntar(`Excluir ${os.codigo} definitivamente?`)) return;
    try { await DB.excluir(id); location.hash = '#/equipamentos'; } catch { avisar('Não foi possível excluir. Confira a internet.'); }
  };
}

let perfil = null;
const icone = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const ICONES = {
  notas: 'M6 2h12v20l-3-2-3 2-3-2-3 2V2zM9 7h6M9 11h6M9 15h4',
  equipamentos: 'M14.7 6.3a4 4 0 0 0 5 5L11 20a2.8 2.8 0 0 1-4-4l8.7-8.7M14.7 6.3a4 4 0 0 1 5-3l-2.5 2.5 1 2.5 2.5 1 2.5-2.5',
  pedidos: 'M9 4H5v18h14V4h-4M9 2h6v4H9zM8 12h8M8 16h8'
};
function telaInicio() {
  app.innerHTML = `<h1>Início</h1><div class="modulos inicio">
  <a class="modulo" href="#/financeiro">${icone(ICONES.notas)}<b>Controle de notas fiscais e boletos</b><span id="resumo-fin">A receber</span></a>
  <a class="modulo" href="#/equipamentos">${icone(ICONES.equipamentos)}<b>Controle de equipamentos</b><span>Ordens de serviço</span></a>
  <a class="modulo" href="#/comercial">${icone(ICONES.pedidos)}<b>Pedidos e orçamentos</b><span>Serviços, materiais e clientes</span></a></div>`;
  blocoBackup();
  avisoAprovados();
  // Aviso de vencimentos no cartão do financeiro
  DB.notas().then(notas => {
    const s = parcelasDe(notas), v = s.filter(x => x.s === 'vencida').length, p = s.filter(x => x.s === 'vence').length;
    const alvo = $('#resumo-fin');
    if (alvo && (v || p)) alvo.innerHTML = `<b class="alerta">${v} vencida(s), ${p} a vencer em 7 dias</b>`;
  }).catch(() => {});
}
// Botão de retorno das telas fora de Pedidos (essas já têm o próprio)
const retorno = document.createElement('div');
retorno.id = 'retorno';
app.before(retorno);
function botaoVoltar(pagina, id) {
  const admin = perfil.papel === 'admin';
  const destino = !admin ? null
    : ['equipamentos', 'comercial'].includes(pagina) && !(pagina === 'comercial' && id) ? '#/'
    : pagina === 'financeiro' ? (id ? '#/financeiro' : '#/')
    : ['usuarios', 'nova', 'os'].includes(pagina) ? '#/equipamentos'
    : ['editar', 'retorno'].includes(pagina) ? '#/os/' + id
    : null;
  retorno.innerHTML = destino ? `<a class="btn voltar" href="${esc(destino)}">‹ Voltar</a>` : '';
}
async function rota() {
  if (!perfil) return;
  const [, pagina, id] = location.hash.split('/');
  // Para o administrador, a barra de botões só aparece na área de equipamentos (clientes mantêm o Sair)
  $('nav').hidden = perfil.papel === 'admin' && !['equipamentos','os','nova','editar','retorno','usuarios'].includes(pagina);
  // Círculo de carregamento até a tela ficar pronta
  botaoVoltar(pagina, id);
  app.innerHTML = '<div class="carregando" role="status"><i></i>Carregando...</div>';
  try {
    if (perfil.papel !== 'admin') await telaCliente();
    else if (pagina === 'usuarios') await telaUsuarios();
    else if (pagina === 'nova') await formulario();
    else if (pagina === 'retorno') await formulario(undefined, decodeURIComponent(id));
    else if (pagina === 'editar') await formulario(decodeURIComponent(id));
    else if (pagina === 'os') await detalhe(decodeURIComponent(id));
    else if (pagina === 'equipamentos') await painel();
    else if (pagina === 'financeiro') await telaFinanceiro(id);
    else if (pagina === 'comercial') await telaComercial();
    else telaInicio();
  } catch (err) { console.error(err); app.textContent = 'Não foi possível carregar os dados. Confira a internet e a configuração.'; }
  scrollTo(0,0);
}
addEventListener('hashchange', rota);
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Backup completo (só o administrador chega à tela inicial). Senhas e logins não entram.
const TABELAS = ['ordens', 'notas', 'clientes', 'catalogo', 'pedidos', 'ajustes'];
async function lerTabela(tabela) {
  const tudo = [];
  for (let i = 0; ; i += 500) { // o banco devolve no máximo 1000 linhas por vez
    const bloco = ok(await sb.from(tabela).select('*').order('id').range(i, i + 499));
    tudo.push(...bloco);
    if (bloco.length < 500) return tudo;
  }
}
function blocoBackup() {
  let ultimo = '';
  try { ultimo = localStorage.getItem('sea-backup') || ''; } catch {}
  app.insertAdjacentHTML('beforeend', `<section class="backup"><h2>Backup</h2>
  <p id="bk-info" role="status">${ultimo ? 'Último backup neste aparelho: ' + diaBR(ultimo) : 'Nenhum backup feito neste aparelho.'}</p>
  <div class="acoes"><button class="primario" id="bk-baixar">Fazer backup completo</button>
  <label class="btn" style="margin:0">Restaurar backup<input id="bk-arq" type="file" accept=".json,application/json" hidden></label></div></section>`);
  const info = $('#bk-info'), botao = $('#bk-baixar');
  botao.onclick = async () => {
    botao.disabled = true;
    try {
      const copia = { tipo: 'backup-sea', data: new Date().toISOString() };
      for (const t of [...TABELAS, 'perfis']) { info.textContent = `Copiando ${t}...`; copia[t] = await lerTabela(t); }
      baixar(`backup-sea-${hoje()}.json`, JSON.stringify(copia), 'application/json');
      try { localStorage.setItem('sea-backup', hoje()); } catch {}
      info.textContent = `Backup gerado: ${copia.pedidos.length} pedidos, ${copia.clientes.length} clientes, ${copia.catalogo.length} itens de catálogo, ${copia.notas.length} notas e ${copia.ordens.length} ordens de serviço. Guarde o arquivo em lugar seguro.`;
    } catch { info.textContent = 'Não foi possível fazer o backup. Confira a internet e tente de novo.'; }
    botao.disabled = false;
  };
  $('#bk-arq').onchange = async e => {
    const arquivo = e.target.files[0];
    e.target.value = '';
    try {
      const copia = JSON.parse(await arquivo.text());
      if (copia.tipo !== 'backup-sea' || !TABELAS.every(t => Array.isArray(copia[t]))) return info.textContent = 'Este arquivo não é um backup completo do app.';
      if (!await perguntar(`Restaurar o backup de ${diaBR(copia.data.slice(0, 10))}? O que foi alterado depois dele volta a ficar como estava. O que foi criado depois não é apagado.`)) return;
      for (const t of TABELAS) for (let i = 0; i < copia[t].length; i += 100) {
        info.textContent = `Restaurando ${t}: ${Math.min(i + 100, copia[t].length)} de ${copia[t].length}...`;
        ok(await sb.from(t).upsert(copia[t].slice(i, i + 100)));
      }
      Object.keys(memoria).forEach(k => delete memoria[k]);
      info.textContent = 'Backup restaurado.';
    } catch (err) { info.textContent = 'A restauração falhou: ' + (err.message || 'arquivo inválido'); }
  };
}

// Orçamento mostrado ao cliente dentro da ordem de serviço
function orcamentoCliente(q) {
  const tabela = (titulo, l) => !l.length ? '' : `<h3>${titulo}</h3><table class="itens"><thead><tr><th>Descrição</th><th>Qtd.</th><th>Preço</th></tr></thead><tbody>${l.map(i =>
    `<tr><td><b>${esc(i.descricao)}</b>${i.detalhes?.trim() ? '<br>' + esc(i.detalhes).replace(/\n/g, '<br>') : ''}${i.marca ? '<br>Marca: ' + esc(i.marca) : ''}</td>
    <td>${i.qtd === '' || i.qtd == null ? '-' : esc(String(i.qtd).replace('.', ','))} ${esc(i.unidade)}</td><td>${brl(i.total)}</td></tr>`).join('')}</tbody></table>`;
  const texto = (titulo, v) => v?.trim() ? `<p><b>${titulo}</b><br>${esc(v).replace(/\n/g, '<br>')}</p>` : '';
  const taxas = [['Desconto', -q.desconto], ['Taxa de entrega', +q.entrega], ['Outras taxas', +q.outras]].filter(x => x[1]);
  return `<details class="orcamento"><summary>Ver orçamento ${esc(q.numero)}-${esc(q.ano)} (${brl(q.total)})</summary>
  <p>${diaBR(q.data)}${q.referencia ? '<br>' + esc(q.referencia) : ''}</p>
  ${texto('Validade', q.validade)}${texto('Prazo de execução', q.prazo)}${texto('Equipamento / Serviço', q.equipamento)}${texto('Observações', q.observacoes)}
  ${tabela('Serviços', q.servicos)}${tabela('Materiais', q.materiais)}
  <div class="soma">${taxas.map(([r,v]) => `<div><span>${r}</span><span>${brl(v)}</span></div>`).join('')}<div class="final"><span>Total</span><span>${brl(q.total)}</span></div></div>
  ${texto('Condições de pagamento', q.condicoes)}${texto('Meios de pagamento', q.meios.join(', '))}${texto('Garantia', [q.garantia, q.garantia_texto].filter(Boolean).join('\n'))}${texto('Informações adicionais', q.info)}</details>`;
}

// Aviso na tela inicial quando um cliente aprova ou reprova um orçamento
async function avisoAprovados() {
  const [sim, nao] = await Promise.all([aprovadosPeloCliente(), reprovadosPeloCliente()]).catch(() => [[], []]);
  const cartao = app.querySelector('a.modulo[href="#/comercial"]');
  if (!cartao) return;
  if (sim.length) cartao.insertAdjacentHTML('beforeend', `<span class="aprovado">${sim.length} aprovado(s) pelo cliente</span>`);
  if (nao.length) cartao.insertAdjacentHTML('beforeend', `<span class="reprovado">${nao.length} reprovado(s) pelo cliente</span>`);
}

// Lista de clientes logo abaixo do campo, enquanto digita (a sugestão nativa fica escondida no teclado do celular)
function sugerirClientes(campo, clientes, escolher) {
  const caixa = document.createElement('div');
  caixa.className = 'sugestoes';
  campo.after(caixa);
  campo.autocomplete = 'off';
  const nomes = [...clientes].filter(c => c.nome).sort((a,b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const fechar = () => caixa.innerHTML = '';
  let escolhendo = false;
  const mostrar = () => {
    if (escolhendo) return;
    const q = semAcento(campo.value);
    // Quem começa com o texto digitado aparece primeiro
    const achados = q ? nomes.filter(c => semAcento(c.nome).includes(q) && semAcento(c.nome) !== q)
      .sort((a,b) => semAcento(b.nome).startsWith(q) - semAcento(a.nome).startsWith(q)).slice(0, 8) : [];
    caixa.innerHTML = achados.map((c,i) => `<button type="button" data-i="${i}">${esc(c.nome)}</button>`).join('');
    caixa.querySelectorAll('button').forEach(b => {
      b.onmousedown = e => e.preventDefault(); // mantém o campo ativo até o toque terminar
      b.onclick = () => {
        const c = achados[b.dataset.i];
        campo.value = c.nome;
        escolhendo = true; campo.dispatchEvent(new Event('input', { bubbles: true })); escolhendo = false;
        fechar(); campo.blur();
        escolher?.(c);
      };
    });
  };
  campo.addEventListener('input', mostrar);
  // Sobe o campo para a lista caber acima do teclado
  campo.addEventListener('focus', () => { campo.scrollIntoView({ block: 'start' }); mostrar(); });
  campo.addEventListener('blur', () => setTimeout(fechar, 200));
}

// Pergunta de confirmação sem o título com o endereço do site, que o confirm() do navegador mostra
function perguntar(texto) {
  return new Promise(responder => {
    const d = document.createElement('dialog');
    d.className = 'pergunta';
    d.innerHTML = `<p>${esc(texto)}</p><div><button type="button" value="nao">Cancelar</button><button type="button" class="primario" value="sim">OK</button></div>`;
    document.body.append(d);
    const sair = () => d.close();
    addEventListener('hashchange', sair);
    d.querySelectorAll('button').forEach(b => b.onclick = () => d.close(b.value));
    d.onclose = () => { removeEventListener('hashchange', sair); d.remove(); responder(d.returnValue === 'sim'); };
    d.showModal();
  });
}
