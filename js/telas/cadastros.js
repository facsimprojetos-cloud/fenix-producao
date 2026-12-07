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
  ], colunas: (x) => [h(x.nome), h(x.classificacao), h(x.categoria || ''), x.valor_cima != null ? moeda(x.valor_cima) : '—', x.valor_baixo != null ? moeda(x.valor_baixo) : '—', moeda(x.valor_faccao)],
    cab: ['Produto', 'Classif.', 'Categoria', 'Cima', 'Baixo', 'Valor facção'] },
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

function form(reg, depois) {
  const t = TABELAS[aba];
  modal({
    titulo: `${reg ? 'Editar' : 'Novo'} — ${t.nome}`,
    corpo: `<form id="fcad" class="grade">${t.campos.map(c => campo(c, reg)).join('')}
      ${reg ? `<label class="campo"><input type="checkbox" name="ativo" ${reg.ativo ? 'checked' : ''} style="width:auto;min-height:0"> Ativo</label>` : ''}</form>`,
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
        const { error } = reg ? await db.from(aba).update(dados).eq('id', reg.id) : await db.from(aba).insert(dados);
        if (error) { toast(msgErro(error), 'erro'); return false; }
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
