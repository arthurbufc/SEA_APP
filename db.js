const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
// Converte backups de versões anteriores
const normalizar = ({ valor, ...o }) => ({ tipo: 'Bomba', serie: '', numero_nota_fiscal: '', os_origem_id: '', cliente_id: '', ...o,
  valor_orcamento: o.valor_orcamento ?? valor ?? '' });
const ok = ({ data, error }) => { if (error) throw error; return data; };
const linha = o => ({ id: o.id, cliente_id: o.cliente_id || null, dados: o, atualizado_em: new Date().toISOString() });

// As permissões (quem vê e altera o quê) são aplicadas no banco, em supabase/schema.sql
const DB = {
  async listar() {
    return ok(await sb.from('ordens').select('dados,cliente_id')).map(r => normalizar({ ...r.dados, cliente_id: r.cliente_id || '' }));
  },
  async obter(id) { return (await this.listar()).find(o => o.id === id); },
  async salvar(os) { ok(await sb.from('ordens').upsert(linha(os))); },
  async excluir(id) { ok(await sb.from('ordens').delete().eq('id', id)); },
  async importar(novas) { ok(await sb.from('ordens').upsert(novas.map(o => linha(normalizar(o))))); },
  async notas() { return ok(await sb.from('notas').select('dados')).map(r => r.dados); },
  async salvarNota(n) { ok(await sb.from('notas').upsert({ id: n.id, dados: n, atualizado_em: new Date().toISOString() })); },
  async excluirNota(id) { ok(await sb.from('notas').delete().eq('id', id)); },
  async usuarios() { return ok(await sb.from('perfis').select('*').order('nome')); },
  async gerirUsuario(corpo) {
    const { error } = await sb.functions.invoke('usuarios', { body: corpo });
    if (error) throw new Error((await error.context?.json?.().catch(() => null))?.erro || error.message);
  }
};
