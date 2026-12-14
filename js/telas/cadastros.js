import { db, tem } from '../app.js';
import { h, num, moeda, chip, modal, ler, toast, msgErro, limparCache, formDados, confirmar, cadastros } from '../util.js';
import { formInsumo } from './estoque.js';

const TABELAS = {
  produtos: { nome: 'Produtos', ordem: 'nome', campos: [
    { k: 'nome', r: 'Produto', req: true },
    { k: 'classificacao', r: 'Classificação', tipo: 'select', opcoes: ['Unitário', 'Conjunto'] },
    { k: 'categoria', r: 'Categoria' },
    { k: 'valor_cima', r: 'Valor parte de cima (R$)', tipo: 'number' },
    { k: 'valor_baixo', r: 'Valor parte de baixo (R$)', tipo: 'number' },
    { k: 'imagem_url', r: 'Link da imagem' },
  ], colunas: (x) => [h(x.nome), h(x.classificacao), h(x.categoria || ''), x.valor_cima != null ? moeda(x.valor_cima) : '—', x.valor_baixo != null ? moeda(x.valor_baixo) : '—', moeda(x.valor_faccao),
      x._custo?.tecido ? `${h(x._custo.tecido)}<div class="peq muted">${num(x._custo.tecido_consumo, 3)} ${h(x._custo.tecido_unidade || '')}/peça${x._custo.custo_tecido != null ? ' · ' + moeda(x._custo.custo_tecido) : ' · sem preço'}</div>` : '<span class="muted">—</span>',
      x._custo ? `<b>${moeda(x._custo.custo_total)}</b>${x._custo.tecido_sem_preco ? '<div class="peq" style="color:var(--erro)">tecido sem preço</div>' : !x._custo.tecido ? '<div class="peq muted">só costureira</div>' : ''}` : '—'],
    cab: ['Produto', 'Classif.', 'Categoria', 'Cima', 'Baixo', 'Valor facção', 'Tecido', 'Custo total'] },
  faccoes: { nome: 'Facções', ordem: 'nome', campos: [
    { k: 'nome', r: 'Nome', req: true }, { k: 'codigo', r: 'Código' }, { k: 'modelos', r: 'Modelos que faz' },
    { k: 'interna', r: 'Produção interna?', tipo: 'bool' },
  ], colunas: (x) => [h(x.nome), h(x.codigo || ''), h(x.modelos || ''), x.interna ? chip('Interna', 'info') : ''], cab: ['Nome', 'Código', 'Modelos', ''] },
  cores: { nome: 'Cores', ordem: 'nome', campos: [{ k: 'nome', r: 'Cor', req: true }], colunas: (x) => [h(x.nome)], cab: ['Cor'] },
  tamanhos: { nome: 'Tamanhos', ordem: 'ordem', campos: [{ k: 'nome', r: 'Tamanho', req: true }, { k: 'ordem', r: 'Ordem de exibição', tipo: 'number' }],
    colunas: (x) => [h(x.nome), x.ordem], cab: ['Tamanho', 'Ordem'] },
  insumos: { nome: 'Insumos (tecido, aviamento, linha)', especial: true },
  operadores: { nome: 'Operadores', ordem: 'nome', campos: [{ k: 'nome', r: 'Nome', req: true }, { k: 'setor', r: 'Setor' }],
    colunas: (x) => [h(x.nome), h(x.setor || '')], cab: ['Nome', 'Setor'] },
};
let aba = 'produtos';
let mostrarInativos = false;

export async function render(el) {
  if (aba === 'insumos') return renderInsumos(el);
  const t = TABELAS[aba], admin = tem('cadastros');
  let q = db.from(aba).select('*').order(t.ordem);
  if (!mostrarInativos) q = q.eq('ativo', true);
  const lista = await ler(q);
  if (aba === 'produtos') {
    const custos = await ler(db.from('v_produtos_custo').select('*'));
    const m = new Map(custos.map(c => [c.produto_id, c]));
    lista.forEach(x => { x._custo = m.get(x.id); });
  }
  el.innerHTML = `
    <div class="cab"><div><h1>Cadastros</h1><p>${admin ? 'Você pode incluir e alterar cadastros.' : 'Consulta (sem permissão de edição).'}</p></div>
      ${admin ? `<button class="btn acento" id="novo">+ Novo</button>` : ''}</div>
    <div class="abas">${Object.entries(TABELAS).map(([k, v]) => `<button data-a="${k}" class="${aba === k ? 'ativo' : ''}">${v.nome}</button>`).join('')}</div>
    <label class="peq"><input type="checkbox" id="inat" ${mostrarInativos ? 'checked' : ''}> mostrar inativos</label>
    <div class="tabela-wrap" style="margin-top:8px"><table><thead><tr>${t.cab.map(c => `<th>${c}</th>`).join('')}<th>Status</th>${admin ? '<th></th>' : ''}</tr></thead>
      <tbody>${lista.map(x => `<tr>${t.colunas(x).map(c => `<td>${c}</td>`).join('')}<td>${x.ativo ? chip('Ativo', 'ok') : chip('Inativo', 'erro')}</td>
        ${admin ? `<td><div class="acoes"><button class="btn peq" data-ed="${x.id}">Editar</button><button class="btn peq perigo" data-del="${x.id}">🗑</button></div></td>` : ''}</tr>`).join('') || '<tr><td colspan="9" class="vazio">Nenhum registro.</td></tr>'}</tbody></table></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; render(el); });
  el.querySelector('#inat').onchange = (e) => { mostrarInativos = e.target.checked; render(el); };
  el.querySelector('#novo')?.addEventListener('click', () => form(null, () => render(el)));
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => form(lista.find(x => String(x.id) === b.dataset.ed), () => render(el)));
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    const x = lista.find(r => String(r.id) === b.dataset.del);
    if (!await confirmar('Excluir cadastro', `Excluir <b>${h(x.nome)}</b> de ${t.nome}?`, 'Excluir', 'perigo')) return;
    const { error } = await db.from(aba).delete().eq('id', x.id);
    if (error) {
      if (/foreign key|violates/i.test(error.message)) toast(`"${x.nome}" já foi usado em lançamentos e não pode ser excluído. Edite e desmarque "Ativo" para escondê-lo.`, 'erro');
      else toast(msgErro(error), 'erro');
      return;
    }
    limparCache(); toast('Excluído.', 'ok'); render(el);
  });
}

function campo(c, v) {
  const val = v?.[c.k];
  if (c.tipo === 'select') return `<label class="campo">${c.r}<select name="${c.k}">${c.opcoes.map(o => `<option ${val === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>`;
  if (c.tipo === 'bool') return `<label class="campo"><input type="checkbox" name="${c.k}" ${val ? 'checked' : ''} style="width:auto;min-height:0"> ${c.r}</label>`;
  return `<label class="campo">${c.r}<input name="${c.k}" ${c.tipo === 'number' ? 'type="number" step="0.01" min="0"' : ''} value="${h(val ?? '')}" ${c.req ? 'required' : ''}></label>`;
}

async function form(reg, depois) {
  const t = TABELAS[aba];
  const ehProd = aba === 'produtos';
  let tecidos = [], atual = null;
  if (ehProd) {
    const ins = await ler(db.from('v_insumos').select('id,nome,cor,custo_unit,unidade,ativo').eq('tipo', 'TECIDO').order('nome'));
    // um tecido por nome (cada cor é um insumo); preço = média do custo das cores com custo
    const porNome = new Map();
    ins.filter(i => i.ativo).forEach(i => {
      const x = porNome.get(i.nome) || { id: i.id, nome: i.nome, unidade: i.unidade, precos: [] };
      if (i.custo_unit != null) x.precos.push(Number(i.custo_unit));
      porNome.set(i.nome, x);
    });
    tecidos = [...porNome.values()].map(x => ({ ...x, preco: x.precos.length ? x.precos.reduce((a, b) => a + b, 0) / x.precos.length : null }));
    if (reg) atual = reg._custo || (await ler(db.from('v_produtos_custo').select('*').eq('produto_id', reg.id)))[0];
    if (atual?.tecido_insumo_id) {
      const nomeAtual = ins.find(i => i.id === atual.tecido_insumo_id)?.nome;
      const tt = tecidos.find(x => x.nome === nomeAtual); if (tt) atual._sel = tt.id;
    }
  }
  const secaoCusto = !ehProd ? '' : `
    <div style="grid-column:1/-1;border-top:1px solid var(--linha,#ddd);padding-top:10px;margin-top:4px"><b>Custo do produto</b>
      <p class="muted peq" style="margin:2px 0 8px">Tecido: escolha o tecido cadastrado em Insumos; o preço vem do estoque (média das cores). Costureira: valor de cima + valor de baixo.</p></div>
    <label class="campo">Tecido<select id="ptec"><option value="">Sem tecido</option>${tecidos.map(x => `<option value="${x.id}" data-preco="${x.preco ?? ''}" data-un="${h(x.unidade)}" ${atual?._sel === x.id ? 'selected' : ''}>${h(x.nome)}${x.preco != null ? ' — ' + moeda(x.preco) + '/' + h(x.unidade) : ' — sem preço'}</option>`).join('')}</select></label>
    <label class="campo">Quantidade de tecido por peça <span id="pun" class="muted"></span><input type="number" id="pcons" min="0" step="0.001" value="${atual?.tecido_consumo ?? ''}"></label>
    <div style="grid-column:1/-1" class="ok-box" id="pcusto"></div>`;
  modal({
    titulo: `${reg ? 'Editar' : 'Novo'} — ${t.nome}`, largo: ehProd,
    corpo: `<form id="fcad" class="grade ${ehProd ? 'g2' : ''}">${t.campos.map(c => campo(c, reg)).join('')}
      ${reg ? `<label class="campo"><input type="checkbox" name="ativo" ${reg.ativo ? 'checked' : ''} style="width:auto;min-height:0"> Ativo</label>` : ''}${secaoCusto}</form>
      ${ehProd && !tecidos.length ? '<p class="muted peq">Nenhum tecido cadastrado ainda. Cadastre em Cadastros → Insumos (tipo Tecido) para calcular o custo do tecido.</p>' : ''}`,
    aoAbrir: !ehProd ? undefined : (m) => {
      const at = () => {
        const o = m.querySelector('#ptec').selectedOptions[0], preco = o?.dataset.preco === '' || !o?.value ? null : +o.dataset.preco;
        const cons = +m.querySelector('#pcons').value || 0;
        const cima = +m.querySelector('[name=valor_cima]').value || 0, baixo = +m.querySelector('[name=valor_baixo]').value || 0;
        m.querySelector('#pun').textContent = o?.value ? `(${o.dataset.un})` : '';
        const tec = o?.value && preco != null ? Math.round(cons * preco * 100) / 100 : 0;
        m.querySelector('#pcusto').innerHTML = `Tecido: <b>${o?.value ? (preco != null ? `${num(cons, 3)} × ${moeda(preco)} = ${moeda(tec)}` : 'tecido sem preço no estoque') : '—'}</b> · Costureira: <b>${moeda(cima + baixo)}</b><br>
          Custo total: <b style="font-size:1.15rem">${moeda(tec + cima + baixo)}</b>`;
      };
      m.addEventListener('input', at); m.addEventListener('change', at); at();
    },
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Salvar', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fcad'); if (!f.reportValidity()) return false;
        const d = formDados(f), dados = {};
        t.campos.forEach(c => {
          if (c.tipo === 'bool') dados[c.k] = f[c.k].checked;
          else if (c.tipo === 'number') dados[c.k] = d[c.k] === '' ? null : Number(d[c.k]);
          else dados[c.k] = d[c.k] === '' ? null : d[c.k];
        });
        if (reg) dados.ativo = f.ativo.checked;
        const tecId = ehProd ? (+m.querySelector('#ptec').value || null) : null, cons = ehProd ? +m.querySelector('#pcons').value : null;
        if (ehProd && tecId && !(cons > 0)) { toast('Informe a quantidade de tecido por peça.', 'erro'); return false; }
        const { data: salvo, error } = reg ? await db.from(aba).update(dados).eq('id', reg.id).select('id').single() : await db.from(aba).insert(dados).select('id').single();
        if (error) { toast(msgErro(error), 'erro'); return false; }
        if (ehProd && (tecId || atual?.tecido_insumo_id)) {
          const { error: e2 } = await db.rpc('salvar_tecido_produto', { p_produto_id: salvo.id, p_insumo_id: tecId, p_consumo: tecId ? cons : null });
          if (e2) { toast('Produto salvo, mas o tecido não: ' + msgErro(e2), 'erro'); limparCache(); depois(); return; }
        }
        limparCache(); toast('Salvo.', 'ok'); depois();
      }
    }]
  });
}

// Insumos: mesmo cadastro da tela Estoque de insumos (perfil cadastros ou estoque)
async function renderInsumos(el) {
  const pode = tem('cadastros') || tem('estoque');
  let q = db.from('v_insumos').select('*').order('tipo').order('nome');
  if (!mostrarInativos) q = q.eq('ativo', true);
  const [lista, cad] = await Promise.all([ler(q), cadastros(db)]);
  const q3 = (v) => num(v, Number(v) % 1 ? 3 : 0);
  el.innerHTML = `
    <div class="cab"><div><h1>Cadastros</h1><p>${pode ? 'Você pode incluir e alterar cadastros.' : 'Consulta (sem permissão de edição).'}</p></div>
      ${pode ? `<button class="btn acento" id="novo">+ Novo insumo</button>` : ''}</div>
    <div class="abas">${Object.entries(TABELAS).map(([k, v]) => `<button data-a="${k}" class="${aba === k ? 'ativo' : ''}">${v.nome}</button>`).join('')}</div>
    <label class="peq"><input type="checkbox" id="inat" ${mostrarInativos ? 'checked' : ''}> mostrar inativos</label>
    <p class="muted peq" style="margin:6px 0 0">Entradas, saídas, ficha de consumo e previsão ficam em <a href="#/estoque">Estoque de insumos</a>.</p>
    <div class="tabela-wrap" style="margin-top:8px"><table><thead><tr><th>Tipo</th><th>Insumo</th><th>Cor</th><th>Unidade</th><th class="n">Estoque mínimo</th><th class="n">Custo un.</th><th>Fornecedor</th><th class="n">Saldo</th><th>Status</th>${pode ? '<th></th>' : ''}</tr></thead>
      <tbody>${lista.map(x => `<tr><td>${chip(x.tipo.toLowerCase(), x.tipo === 'TECIDO' ? 'info' : x.tipo === 'LINHA' ? 'acento' : '')}</td><td class="forte">${h(x.nome)}</td><td>${h(x.cor || '')}</td><td>${h(x.unidade)}</td>
        <td class="n">${Number(x.estoque_minimo) ? q3(x.estoque_minimo) : '—'}</td><td class="n">${x.custo_unit != null ? moeda(x.custo_unit) : '—'}</td><td>${h(x.fornecedor || '')}</td>
        <td class="n" style="${x.abaixo_minimo ? 'color:var(--erro);font-weight:700' : ''}">${q3(x.saldo)}</td><td>${x.ativo ? chip('Ativo', 'ok') : chip('Inativo', 'erro')}</td>
        ${pode ? `<td><button class="btn peq" data-ed="${x.id}">Editar</button></td>` : ''}</tr>`).join('') || '<tr><td colspan="10" class="vazio">Nenhum insumo cadastrado.</td></tr>'}</tbody></table></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; render(el); });
  el.querySelector('#inat').onchange = (e) => { mostrarInativos = e.target.checked; render(el); };
  el.querySelector('#novo')?.addEventListener('click', () => formInsumo(cad, null, () => render(el)));
  el.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => formInsumo(cad, lista.find(x => String(x.id) === b.dataset.ed), () => render(el)));
}
