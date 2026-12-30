// Nome de usuário vira um endereço interno, que o cliente nunca vê
const DOMINIO = '@usuarios.sea.invalid';
const paraEmail = v => { v = v.trim().toLowerCase(); return v.includes('@') ? v : v + DOMINIO; };
const paraLogin = e => String(e).replace(DOMINIO, '');

function telaLogin() {
  $('nav').hidden = true;
  $('#sair').hidden = true;
  $('#retorno')?.replaceChildren();
  app.innerHTML = `<h1>Entrar</h1><form><label for="email">Usuário ou e-mail</label><input id="email" autocomplete="username" autocapitalize="none" spellcheck="false" required>
  <label for="senha">Senha</label><input id="senha" type="password" autocomplete="current-password" required>
  <div class="acoes"><button class="primario">Entrar</button></div></form><div class="acoes"><a class="btn" id="esqueci" target="_blank" rel="noopener">Esqueci minha senha</a></div>`;
  // Abre o WhatsApp da SEA já com o usuário digitado
  const pedirSenha = () => $('#esqueci').href = `https://wa.me/${WHATSAPP_SEA}?text=${encodeURIComponent('Olá! Esqueci a senha do aplicativo da SEA.' + ($('#email').value.trim() ? ' Meu usuário é: ' + $('#email').value.trim() : ''))}`;
  pedirSenha();
  $('#email').oninput = pedirSenha;
  app.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.auth.signInWithPassword({ email: paraEmail($('#email').value), password: $('#senha').value });
    if (error) return avisar('Não foi possível entrar. Confira usuário, senha e conexão.');
    entrar();
  };
}
async function entrar() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return telaLogin();
  const { data } = await sb.from('perfis').select('*').eq('id', session.user.id).single();
  if (!data) return telaLogin();
  perfil = data;
  $('nav').hidden = false;
  $('#sair').hidden = false;
  document.querySelectorAll('.so-admin').forEach(el => el.hidden = perfil.papel !== 'admin');
  rota();
}
$('#sair').onclick = async () => { await sb.auth.signOut(); perfil = null; location.hash = '#/'; telaLogin(); };

// Botão para o cliente falar com a SEA pelo WhatsApp
const WHATSAPP_SEA = '5585996018195';
function botaoFalar() {
  const texto = `Olá! Sou ${perfil.nome} e gostaria de falar sobre meus equipamentos.`;
  app.insertAdjacentHTML('beforeend', `<a class="btn zap falar" target="_blank" rel="noopener" href="https://wa.me/${WHATSAPP_SEA}?text=${encodeURIComponent(texto)}">Falar conosco no WhatsApp</a>`);
}

// Aba aberta na página do cliente: equipamentos ou orçamentos
let abaCliente = 'eq';
function abas(orcamentos) {
  const n = orcamentos.filter(q => q.pode_aprovar).length;
  app.insertAdjacentHTML('afterbegin', `<div class="abas"><button data-aba="eq" aria-pressed="${abaCliente==='eq'}">Equipamentos</button>
  <button data-aba="orc" aria-pressed="${abaCliente==='orc'}">Orçamentos${n ? ` <b>${n} para aprovar</b>` : ''}</button></div>`);
  app.querySelectorAll('[data-aba]').forEach(b => b.onclick = () => { abaCliente = b.dataset.aba; telaCliente(); });
}
const SITUACAO_CLIENTE = q => q.status === 'awaitingApproval' || q.status === 'sent' ? 'Aguardando sua aprovação' : SITUACOES[q.status] || '';
const botaoAprovar = q => q.pode_aprovar ? `<div class="acoes"><button class="primario" data-aprovar="${esc(q.id)}">Aprovar orçamento de ${brl(q.total)}</button><button class="perigo" data-reprovar="${esc(q.id)}">Reprovar orçamento</button></div>`
  : q.status === 'awaitingApproval' || q.status === 'sent' ? '<p>Orçamento antigo: fale conosco para atualizar os valores.</p>'
  : q.status === 'rejected' ? `<p><b>Reprovado${q.reprovado_em ? ' em ' + dataBR(q.reprovado_em) : ''}</b></p>`
  : q.aprovado_em ? `<p><b>Aprovado em ${dataBR(q.aprovado_em)}</b></p>` : '';
const paraMostrar = q => ({ servicos: [], materiais: [], meios: [], ...q });
function ligarAprovar(orcamentos) {
  ligarReprovar(orcamentos);
  app.querySelectorAll('[data-aprovar]').forEach(b => b.onclick = async () => {
    const q = orcamentos.find(x => x.id === b.dataset.aprovar);
    if (!await perguntar(`Aprovar o orçamento ${q.numero}-${q.ano}, no valor de ${brl(q.total)}?`)) return;
    b.disabled = true;
    const { error } = await sb.rpc('aprovar_orcamento', { p_id: q.id, p_total: q.total });
    if (error) { b.disabled = false; return avisar(error.code === 'P0001' ? error.message : 'Não foi possível aprovar. Confira a internet e tente de novo.'); }
    avisar('Orçamento aprovado. Obrigado!');
    telaCliente();
  });
}
function ligarReprovar(orcamentos) {
  app.querySelectorAll('[data-reprovar]').forEach(b => b.onclick = async () => {
    const q = orcamentos.find(x => x.id === b.dataset.reprovar);
    if (!await perguntar(`Reprovar o orçamento ${q.numero}-${q.ano}, no valor de ${brl(q.total)}?`)) return;
    b.disabled = true;
    const { error } = await sb.rpc('reprovar_orcamento', { p_id: q.id });
    if (error) { b.disabled = false; return avisar(error.code === 'P0001' ? error.message : 'Não foi possível reprovar. Confira a internet e tente de novo.'); }
    avisar('Orçamento reprovado. Se quiser ajustar algo, fale conosco.');
    telaCliente();
  });
}
function telaOrcamentos(orcamentos) {
  app.innerHTML = `<h1>Meus orçamentos</h1><input id="busca" type="search" placeholder="Buscar por número ou equipamento"><div id="lista" class="lista"></div>`;
  abas(orcamentos);
  botaoFalar();
  const lista = [...orcamentos].sort((a,b) => !!b.pode_aprovar - !!a.pode_aprovar || String(b.data).localeCompare(String(a.data)) || b.numero - a.numero);
  const desenhar = () => {
    const q = semAcento($('#busca').value);
    $('#lista').innerHTML = lista.filter(o => semAcento(`${o.numero}-${o.ano} ${o.referencia} ${o.equipamento}`).includes(q)).map(o => `<section class="cartao">
      <b>${esc(o.numero)}-${esc(o.ano)}</b> <span class="status cor-${CORES[o.status]}">${SITUACAO_CLIENTE(o)}</span><br>${esc(o.referencia || o.equipamento)}<br>${diaBR(o.data)} · <b>${brl(o.total)}</b>
      ${orcamentoCliente(paraMostrar(o))}${botaoAprovar(o)}</section>`).join('') || '<p>Nenhum orçamento encontrado.</p>';
    ligarAprovar(orcamentos);
  };
  desenhar();
  $('#busca').oninput = desenhar;
}

async function telaCliente() {
  // Sem os orçamentos (banco ainda não preparado), a tela de equipamentos continua funcionando
  const orcamentos = (await sb.rpc('meus_orcamentos').then(r => r.data, () => null)) || [];
  if (abaCliente === 'orc') return telaOrcamentos(orcamentos);
  // Em andamento primeiro, depois as entregues; as mais recentes no topo
  const lista = (await DB.listar()).sort((a,b) => !!a.data_entregue - !!b.data_entregue
    || String(b.data_recebimento).localeCompare(String(a.data_recebimento)));
  if (!lista.length) { app.innerHTML = '<h1>Meus equipamentos</h1><p>Você ainda não tem equipamentos cadastrados.</p>'; abas(orcamentos); botaoFalar(); return; }
  let busca = '', filtro = -1;
  const etapas = [...new Set(lista.map(etapa))].sort();
  app.innerHTML = `<h1>Meus equipamentos</h1>
  <input id="busca" type="search" placeholder="Buscar por OS, modelo, condomínio ou NF">
  <div class="contadores">${[-1, ...etapas].map(i => `<button data-f="${i}" aria-pressed="${i===-1}">${i<0?'Todos':ETAPAS[i]}<b>${i<0?lista.length:lista.filter(o=>etapa(o)===i).length}</b></button>`).join('')}</div>
  <div id="lista"></div>`;
  abas(orcamentos);
  botaoFalar();
  const desenhar = () => {
    const q = busca.toLowerCase();
    $('#lista').innerHTML = lista.filter(o => (filtro<0 || etapa(o)===filtro) && `${o.codigo} ${o.tipo} ${o.modelo} ${o.serie} ${o.local || ''} ${o.numero_nota_fiscal || ''}`.toLowerCase().includes(q))
      .map(o => `<details class="resumo ${etapa(o)===4?'teste':''}"><summary>
      <b>${esc(o.codigo)}</b> <span class="status ${etapa(o)===4?'teste':''}">${ETAPAS[etapa(o)]}</span><br>
      ${esc(o.tipo)} ${esc(o.modelo)}${o.local ? '<br>Condomínio: ' + esc(o.local) : ''}<br><b>${brl(o.valor_orcamento)}</b>${o.numero_nota_fiscal ? '<br>NF: ' + esc(o.numero_nota_fiscal) : ''}</summary>
      <p>${o.data_entregue ? '<b>' + garantia(o) + '</b><br>' : ''}Valor aprovado: ${aprovado(o)}<br>Nota fiscal: ${esc(o.numero_nota_fiscal) || 'ainda não emitida'}</p>
      ${o.orcamento_cliente ? orcamentoNaOS(o.orcamento_cliente, orcamentos) : ''}
      <div class="galeria">${o.fotos.filter(fotoOk).map(f => `<img src="${esc(f)}" alt="Foto do equipamento" loading="lazy">`).join('')}</div>
      <ol class="cano">${linhaDoTempo(o).map(([c,r]) => `<li class="${o[c]?'ok':''}"><b>${r}</b><br>${dataBR(o[c])}</li>`).join('')}</ol></details>`).join('')
      || '<p>Nenhum equipamento encontrado.</p>';
    ligarAprovar(orcamentos);
  };
  desenhar();
  $('#busca').oninput = e => { busca = e.target.value; desenhar(); };
  app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    filtro = +b.dataset.f;
    app.querySelectorAll('[data-f]').forEach(x => x.setAttribute('aria-pressed', x === b));
    desenhar();
  });
}

// Dentro da OS: usa a versão atual do orçamento, com o botão de aprovar
function orcamentoNaOS(copia, orcamentos) {
  const q = orcamentos.find(x => x.id === copia.pedido_id);
  return q ? orcamentoCliente(paraMostrar(q)) + botaoAprovar(q) : orcamentoCliente(copia);
}

async function telaUsuarios() {
  const lista = await DB.usuarios();
  app.innerHTML = `<h1>Usuários</h1><form id="novo"><label for="nome">Nome do cliente</label><input id="nome" required>
  <label for="email">Nome de usuário</label><input id="email" autocapitalize="none" spellcheck="false" placeholder="ex.: condominio.solar" required>
  <label for="senha">Senha inicial (mínimo 8 caracteres)</label><input id="senha" minlength="8" required autocomplete="off">
  <div class="acoes"><button class="primario">Criar usuário cliente</button></div></form>
  <p>Para o cliente ver os orçamentos dele, escolha o usuário em <a href="#/comercial/clientes">Pedidos e orçamentos, Clientes</a>, no campo "Usuário do aplicativo".</p>
  ${lista.filter(u => u.papel === 'cliente').map(u => `<section><h2>${esc(u.nome)}</h2>Usuário: ${esc(paraLogin(u.email))}
  <form data-id="${esc(u.id)}"><div class="acoes"><input minlength="8" placeholder="Nova senha" required><button>Trocar senha</button><button type="button" class="perigo">Excluir acesso</button></div></form></section>`).join('')}`;
  const agir = async (corpo, texto) => {
    try { await DB.gerirUsuario(corpo); avisar(texto); telaUsuarios(); }
    catch (err) { avisar('Falhou: ' + err.message); }
  };
  $('#novo').onsubmit = e => {
    e.preventDefault();
    const usuario = $('#email').value.trim().toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9_-]|\.(?=[a-z0-9_-])){2,29}$/.test(usuario))
      return avisar('Use de 3 a 30 letras sem acento, números, ponto, hífen ou _. Sem espaços.');
    agir({ acao: 'criar', nome: $('#nome').value, email: paraEmail(usuario), senha: $('#senha').value }, 'Usuário criado.');
  };
  app.querySelectorAll('[data-id]').forEach(f => {
    f.onsubmit = e => { e.preventDefault(); agir({ acao: 'senha', id: f.dataset.id, senha: f.querySelector('input').value }, 'Senha alterada.'); };
    f.querySelector('.perigo').onclick = async () => await perguntar('Excluir este acesso? As OS continuam salvas.') && agir({ acao: 'excluir', id: f.dataset.id }, 'Acesso excluído.');
  });
}
entrar();
