import { db, tem } from '../app.js';
import { h, num, moeda, data, chip, modal, chamar, ler, cadastros, opcoes, toast, hojeISO, pedirTexto } from '../util.js';

// Estoque de tecidos, aviamentos e linhas.
//  • Saldo = entradas − saídas ± ajustes (movimentos cancelados não contam).
//  • Ficha de consumo por produto: quanto de cada insumo vai em 1 peça, e se sai no CORTE (tecido) ou no ENVIO (aviamento/linha).
//  • "Cor do corte": a ficha aponta um insumo e o app usa o mesmo insumo na cor da peça (ex.: tecido Alfaiataria na cor PRETO).
//  • Previsão: o que os cortes a cortar e as peças ainda não enviadas vão precisar, comparado ao saldo.
let aba = 'estoque';
let fTipo = '';
let fBusca = '';
let fProd = '';
const TIPOS = [['TECIDO', 'Tecido'], ['AVIAMENTO', 'Aviamento'], ['LINHA', 'Linha']];
const UNIDADES = ['m', 'kg', 'un', 'cone', 'rolo', 'pct', 'par', 'cm'];
const q3 = (v) => num(v, Number(v) % 1 ? (Math.abs(Number(v) * 100) % 1 ? 3 : 2) : 0);

export async function render(el) {
  const pode = tem('estoque');
  const cad = await cadastros(db);
  el.innerHTML = `
    <div class="cab"><div><h1>Estoque de insumos</h1><p>Tecidos, aviamentos e linhas: entradas, saídas, consumo por produto e previsão.</p></div>
      ${pode ? '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn" id="novo-ins">+ Novo insumo</button><button class="btn acento" id="novo-mov">+ Entrada / saída</button></div>' : ''}</div>
    <div class="abas">
      ${[['estoque', 'Estoque'], ['movs', 'Movimentações'], ['consumo', 'Consumo por produto'], ['previsao', 'Previsão de consumo']]
        .map(([k, r]) => `<button data-a="${k}" class="${aba === k ? 'ativo' : ''}">${r}</button>`).join('')}
    </div>
    <div id="alvo"><div class="vazio"><div class="spinner" style="margin:auto"></div></div></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; render(el); });
  const insumos = await ler(db.from('v_insumos').select('*').order('tipo').order('nome'));
  el.querySelector('#novo-ins')?.addEventListener('click', () => formInsumo(cad, null, () => render(el)));
  el.querySelector('#novo-mov')?.addEventListener('click', () => formMov(cad, insumos, null, () => render(el)));
  const alvo = el.querySelector('#alvo');
  if (aba === 'movs') return renderMovs(alvo, el, insumos);
  if (aba === 'consumo') return renderConsumo(alvo, el, cad, insumos);
  if (aba === 'previsao') return renderPrevisao(alvo, insumos);
  renderEstoque(alvo, el, cad, insumos, pode);
}

// ---------- ESTOQUE ----------
function renderEstoque(alvo, el, cad, insumos, pode) {
  const filtra = () => insumos.filter(i => (!fTipo || i.tipo === fTipo) && (!fBusca || i.descricao.toLowerCase().includes(fBusca.toLowerCase())));
  const ativos = insumos.filter(i => i.ativo);
  const baixos = ativos.filter(i => i.abaixo_minimo);
  const valorTot = ativos.reduce((a, i) => a + Number(i.valor_estoque || 0), 0);
  alvo.innerHTML = `
    <div class="grade g4" style="margin-bottom:12px">
      ${TIPOS.map(([k, r]) => `<div class="kpi"><div class="rot">${r}s cadastrados</div><div class="val">${num(ativos.filter(i => i.tipo === k).length)}</div></div>`).join('')}
      <div class="kpi ${baixos.length ? 'erro' : 'ok'}"><div class="rot">Abaixo do mínimo</div><div class="val">${num(baixos.length)}</div><div class="peq muted">valor em estoque ${moeda(valorTot)}</div></div>
    </div>
    <div class="filtros">
      <label class="campo">Tipo<select id="ft"><option value="">Todos</option>${TIPOS.map(([k, r]) => `<option value="${k}" ${fTipo === k ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
      <label class="campo">Buscar<input id="fb" value="${h(fBusca)}" placeholder="nome ou cor"></label>
    </div>
    <div id="tab"></div>`;
  const desenhar = () => {
    const l = filtra();
    alvo.querySelector('#tab').innerHTML = `<div class="tabela-wrap"><table><thead><tr><th>Tipo</th><th>Insumo</th><th>Cor</th><th class="n">Saldo</th><th>Un.</th><th class="n">Mínimo</th><th class="n">Custo un.</th><th class="n">Valor em estoque</th><th>Última entrada</th><th>Última saída</th><th></th></tr></thead>
      <tbody>${l.map(i => `<tr style="${i.ativo ? '' : 'opacity:.55'}"><td>${chip(i.tipo, i.tipo === 'TECIDO' ? 'info' : i.tipo === 'LINHA' ? 'acento' : '')}</td>
        <td class="forte">${h(i.nome)}${i.fornecedor ? `<div class="peq muted">${h(i.fornecedor)}</div>` : ''}</td><td>${h(i.cor || '')}</td>
        <td class="n forte" style="${i.abaixo_minimo ? 'color:var(--erro)' : ''}">${q3(i.saldo)}${i.abaixo_minimo ? '<div class="peq">abaixo do mínimo</div>' : ''}</td><td>${h(i.unidade)}</td>
        <td class="n">${Number(i.estoque_minimo) ? q3(i.estoque_minimo) : '—'}</td><td class="n">${i.custo_unit != null ? moeda(i.custo_unit) : '—'}</td><td class="n">${moeda(i.valor_estoque)}</td>
        <td>${data(i.ultima_entrada)}</td><td>${data(i.ultima_saida)}</td>
        <td><div class="acoes">${pode ? `<button class="btn peq acento" data-mov="${i.id}">Movimentar</button><button class="btn peq" data-ed="${i.id}">Editar</button>` : ''}<button class="btn peq" data-hist="${i.id}">Histórico</button></div></td></tr>`).join('')
        || '<tr><td colspan="11" class="vazio">Nenhum insumo cadastrado. Use "+ Novo insumo".</td></tr>'}</tbody></table></div>`;
    alvo.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => formInsumo(cad, insumos.find(i => String(i.id) === b.dataset.ed), () => render(el)));
    alvo.querySelectorAll('[data-mov]').forEach(b => b.onclick = () => formMov(cad, insumos, insumos.find(i => String(i.id) === b.dataset.mov), () => render(el)));
    alvo.querySelectorAll('[data-hist]').forEach(b => b.onclick = () => historico(insumos.find(i => String(i.id) === b.dataset.hist)));
  };
  alvo.querySelector('#ft').onchange = (e) => { fTipo = e.target.value; desenhar(); };
  alvo.querySelector('#fb').oninput = (e) => { fBusca = e.target.value; desenhar(); };
  desenhar();
}

export function formInsumo(cad, i, depois) {
  modal({
    titulo: i ? `Editar insumo — ${i.descricao}` : 'Novo insumo',
    corpo: `<div class="grade g2">
      <label class="campo">Tipo<select id="it">${TIPOS.map(([k, r]) => `<option value="${k}" ${i?.tipo === k ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
      <label class="campo">Nome<input id="in" value="${h(i?.nome || '')}" placeholder="Ex.: ALFAIATARIA TWO WAY, ZÍPER 15CM, FIO 500G"></label>
      <label class="campo">Cor (opcional)<select id="ic">${opcoes(cad.cores.filter(c => c.ativo || c.id === i?.cor_id), i?.cor_id, 'nome', 'id', 'Sem cor / qualquer cor')}</select></label>
      <label class="campo">Unidade<input id="iu" list="unids" value="${h(i?.unidade || '')}" placeholder="m, kg, un, cone…"><datalist id="unids">${UNIDADES.map(u => `<option value="${u}">`).join('')}</datalist></label>
      <label class="campo">Estoque mínimo (alerta)<input type="number" id="im" min="0" step="0.001" value="${i ? Number(i.estoque_minimo) : 0}"></label>
      <label class="campo">Custo por unidade (R$)<input type="number" id="iv" min="0" step="0.0001" value="${i?.custo_unit ?? ''}"></label>
      <label class="campo">Fornecedor<input id="if" value="${h(i?.fornecedor || '')}"></label>
      <label class="campo">Situação<select id="ia"><option value="1" ${!i || i.ativo ? 'selected' : ''}>Ativo</option><option value="0" ${i && !i.ativo ? 'selected' : ''}>Inativo</option></select></label>
    </div><label class="campo" style="margin-top:8px">Observação<input id="io" value="${h(i?.obs || '')}"></label>
    <p class="muted peq">Tecido de cada cor é um insumo (ex.: ALFAIATARIA na cor PRETO e na cor BRANCO). O custo é atualizado sozinho a cada entrada com valor.</p>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'pri', acao: async (m) => {
      const r = await chamar(db, 'salvar_insumo', { p_id: i?.id || null, p_tipo: m.querySelector('#it').value, p_nome: m.querySelector('#in').value,
        p_cor_id: +m.querySelector('#ic').value || null, p_unidade: m.querySelector('#iu').value, p_estoque_minimo: +m.querySelector('#im').value || 0,
        p_custo_unit: m.querySelector('#iv').value === '' ? null : +m.querySelector('#iv').value, p_fornecedor: m.querySelector('#if').value,
        p_obs: m.querySelector('#io').value, p_ativo: m.querySelector('#ia').value === '1' });
      if (!r) return false; toast('Insumo salvo.', 'ok'); depois();
    } }]
  });
}

function formMov(cad, insumos, ins, depois) {
  const ativos = insumos.filter(i => i.ativo || i.id === ins?.id);
  modal({
    titulo: ins ? `Movimentar — ${ins.descricao}` : 'Entrada / saída de insumo',
    corpo: `<div class="grade g2">
      <label class="campo">Insumo<select id="mi"><option value="">Selecione…</option>${ativos.map(i => `<option value="${i.id}" ${ins?.id === i.id ? 'selected' : ''}>${h(i.descricao)} (${h(i.tipo.toLowerCase())}) — saldo ${q3(i.saldo)} ${h(i.unidade)}</option>`).join('')}</select></label>
      <label class="campo">Movimento<select id="mt"><option value="ENTRADA">Entrada (compra / recebimento)</option><option value="SAIDA">Saída (uso / envio)</option><option value="AJUSTE">Ajuste de inventário (+ ou −)</option></select></label>
      <label class="campo">Data<input type="date" id="md" value="${hojeISO()}"></label>
      <label class="campo">Quantidade <span id="mun" class="muted"></span><input type="number" id="mq" step="0.001"></label>
      <label class="campo" data-so="ENTRADA">Valor por unidade (R$)<input type="number" id="mv" min="0" step="0.0001"></label>
      <label class="campo" data-so="ENTRADA">Fornecedor<input id="mf"></label>
      <label class="campo" data-so="ENTRADA">Nota / documento<input id="mdoc"></label>
      <label class="campo" data-so="SAIDA">Para qual facção (opcional)<select id="mfac">${opcoes(cad.faccoes, null, 'nome', 'id', '—')}</select></label>
      <label class="campo" data-so="SAIDA">Destino / referência (opcional)<input id="mdest" placeholder="Ex.: corte 12-12 2026, romaneio 150"></label>
    </div>
    <label class="campo" style="margin-top:8px"><span id="mobs-rot">Observação</span><input id="mo"></label>
    <div class="ok-box" id="mres" style="margin-top:8px"></div>`,
    aoAbrir: (m) => {
      const at = () => {
        const t = m.querySelector('#mt').value, i = insumos.find(x => String(x.id) === m.querySelector('#mi').value);
        m.querySelectorAll('[data-so]').forEach(e => e.style.display = e.dataset.so === t ? '' : 'none');
        m.querySelector('#mobs-rot').textContent = t === 'AJUSTE' ? 'Motivo do ajuste (obrigatório)' : 'Observação';
        m.querySelector('#mun').textContent = i ? `(${i.unidade})${t === 'AJUSTE' ? ' — use negativo para baixar' : ''}` : '';
        const q = +m.querySelector('#mq').value || 0;
        m.querySelector('#mres').innerHTML = i ? `Saldo atual: <b>${q3(i.saldo)} ${h(i.unidade)}</b> → depois: <b>${q3(Number(i.saldo) + (t === 'SAIDA' ? -q : q))} ${h(i.unidade)}</b>` : 'Escolha o insumo.';
      };
      m.addEventListener('input', at); m.addEventListener('change', at); at();
    },
    botoes: [{ texto: 'Cancelar' }, { texto: 'Lançar', classe: 'pri', acao: async (m) => {
      const t = m.querySelector('#mt').value, ent = t === 'ENTRADA', sai = t === 'SAIDA';
      if (!m.querySelector('#mi').value) { toast('Escolha o insumo.', 'erro'); return false; }
      const r = await chamar(db, 'lancar_mov_insumo', { p_insumo_id: +m.querySelector('#mi').value, p_tipo: t, p_data: m.querySelector('#md').value, p_qtd: +m.querySelector('#mq').value,
        p_valor_unit: ent && m.querySelector('#mv').value !== '' ? +m.querySelector('#mv').value : null,
        p_fornecedor: ent ? m.querySelector('#mf').value : null, p_documento: ent ? m.querySelector('#mdoc').value : null,
        p_destino: sai ? m.querySelector('#mdest').value : null, p_faccao_id: sai ? (+m.querySelector('#mfac').value || null) : null, p_corte_id: null,
        p_obs: m.querySelector('#mo').value });
      if (!r) return false; toast('Movimento lançado.', 'ok'); depois();
    } }]
  });
}

async function historico(i) {
  const movs = await ler(db.from('v_insumo_movimentos').select('*').eq('insumo_id', i.id).order('data', { ascending: false }).order('criado_em', { ascending: false }).limit(300));
  modal({
    titulo: `Histórico — ${i.descricao}`, largo: true,
    corpo: `<p>Saldo: <b>${q3(i.saldo)} ${h(i.unidade)}</b> · entradas ${q3(i.entradas)} · saídas ${q3(i.saidas)}</p>${tabelaMovs(movs, false)}`,
    botoes: [{ texto: 'Fechar' }]
  });
}

function tabelaMovs(movs, comInsumo, pode) {
  const sinal = (m) => m.tipo === 'SAIDA' ? -m.qtd : m.qtd;
  return `<div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Movimento</th>${comInsumo ? '<th>Insumo</th>' : ''}<th class="n">Qtd.</th><th>Detalhe</th><th>Lançado por</th>${pode ? '<th></th>' : ''}</tr></thead>
    <tbody>${movs.map(m => `<tr style="${m.situacao === 'CANCELADO' ? 'opacity:.5;text-decoration:line-through' : ''}"><td>${data(m.data)}</td>
      <td>${chip(m.tipo === 'ENTRADA' ? 'Entrada' : m.tipo === 'SAIDA' ? 'Saída' : 'Ajuste', m.tipo === 'ENTRADA' ? 'ok' : m.tipo === 'SAIDA' ? 'alerta' : 'info')}</td>
      ${comInsumo ? `<td class="forte">${h(m.insumo)}</td>` : ''}
      <td class="n forte" style="color:${sinal(m) < 0 ? 'var(--erro)' : 'var(--ok)'}">${sinal(m) > 0 ? '+' : ''}${q3(sinal(m))} ${h(m.unidade)}</td>
      <td class="peq">${[m.fornecedor && `Fornecedor: ${h(m.fornecedor)}`, m.documento && `Doc.: ${h(m.documento)}`, m.valor_unit != null && `${moeda(m.valor_unit)}/${h(m.unidade)}`,
        m.faccao && `Facção: ${h(m.faccao)}`, m.destino && h(m.destino), m.obs && h(m.obs), m.situacao === 'CANCELADO' && `<span style="text-decoration:none">Cancelado: ${h(m.cancelado_motivo || '')}</span>`].filter(Boolean).join(' · ')}</td>
      <td class="peq">${h(m.criado_por_nome || '')}</td>
      ${pode ? `<td>${m.situacao !== 'CANCELADO' ? `<button class="btn peq perigo" data-cm="${m.id}">Cancelar</button>` : ''}</td>` : ''}</tr>`).join('')
      || `<tr><td colspan="7" class="vazio">Nenhuma movimentação.</td></tr>`}</tbody></table></div>`;
}

// ---------- MOVIMENTAÇÕES ----------
async function renderMovs(alvo, el, insumos) {
  const pode = tem('estoque');
  let q = db.from('v_insumo_movimentos').select('*').order('data', { ascending: false }).order('criado_em', { ascending: false }).limit(500);
  if (fTipo) q = q.eq('insumo_tipo', fTipo);
  const movs = await ler(q);
  alvo.innerHTML = `<div class="filtros"><label class="campo">Tipo<select id="ft"><option value="">Todos</option>${TIPOS.map(([k, r]) => `<option value="${k}" ${fTipo === k ? 'selected' : ''}>${r}</option>`).join('')}</select></label></div>
    ${tabelaMovs(movs, true, pode)}`;
  alvo.querySelector('#ft').onchange = (e) => { fTipo = e.target.value; render(el); };
  alvo.querySelectorAll('[data-cm]').forEach(b => b.onclick = async () => {
    const m = movs.find(x => x.id === b.dataset.cm);
    const motivo = await pedirTexto('Cancelar movimento', `Cancelar ${m.tipo.toLowerCase()} de <b>${q3(m.qtd)} ${h(m.unidade)}</b> de <b>${h(m.insumo)}</b>? O saldo é recalculado.`, { botao: 'Cancelar movimento', minimo: 3 });
    if (motivo && await chamar(db, 'cancelar_mov_insumo', { p_id: m.id, p_motivo: motivo })) { toast('Movimento cancelado.', 'ok'); render(el); }
  });
}

// ---------- CONSUMO POR PRODUTO ----------
async function renderConsumo(alvo, el, cad, insumos) {
  const pode = tem('estoque');
  const fichas = await ler(db.from('v_produto_consumo').select('*').order('produto'));
  const porProd = new Map();
  fichas.forEach(f => { if (!porProd.has(f.produto_id)) porProd.set(f.produto_id, []); porProd.get(f.produto_id).push(f); });
  const prods = cad.produtos.filter(p => p.ativo || porProd.has(p.id)).filter(p => !fProd || String(p.id) === fProd);
  const nomeIns = (f) => `${f.insumo_nome}${f.cor_do_corte ? ' (cor da peça)' : f.insumo_cor ? ' ' + f.insumo_cor : ''}`;
  alvo.innerHTML = `
    <p class="muted">Quanto de cada insumo vai em <b>1 peça</b>. "Sai no corte" = tecido gasto ao cortar; "sai no envio" = aviamentos e linhas que vão para a facção junto com as peças.</p>
    <div class="filtros"><label class="campo">Produto<select id="fp">${opcoes(cad.produtos, fProd, 'nome', 'id', 'Todos os produtos')}</select></label></div>
    <div class="lista-cards">${prods.map(p => {
      const it = porProd.get(p.id) || [];
      return `<div class="item"><div class="tit">${h(p.nome)}</div>
        ${it.length ? `<table style="margin-top:6px"><tbody>${it.map(f => `<tr><td>${chip(f.insumo_tipo.toLowerCase())}</td><td>${h(nomeIns(f))}</td>
          <td class="n forte">${q3(f.qtd_por_peca)} ${h(f.unidade)}/peça</td><td class="peq muted">sai no ${f.momento === 'CORTE' ? 'corte' : 'envio'}</td></tr>`).join('')}</tbody></table>`
          : '<div class="det muted">Sem ficha de consumo.</div>'}
        ${pode ? `<div style="margin-top:8px"><button class="btn peq" data-fc="${p.id}">${it.length ? 'Editar ficha' : 'Cadastrar ficha'}</button></div>` : ''}</div>`;
    }).join('') || '<div class="vazio">Nenhum produto.</div>'}</div>`;
  alvo.querySelector('#fp').onchange = (e) => { fProd = e.target.value; render(el); };
  alvo.querySelectorAll('[data-fc]').forEach(b => b.onclick = () => formFicha(cad.produtos.find(p => String(p.id) === b.dataset.fc), porProd.get(+b.dataset.fc) || [], insumos, () => render(el)));
}

function formFicha(p, itens, insumos, depois) {
  const ativos = insumos.filter(i => i.ativo);
  const linha = (f = {}) => `<div class="grade" style="grid-template-columns:2fr 1fr 1fr 1fr auto;gap:6px;align-items:end;margin-bottom:6px">
    <label class="campo">Insumo<select name="ins"><option value="">Selecione…</option>${ativos.map(i => `<option value="${i.id}" data-un="${h(i.unidade)}" data-tipo="${i.tipo}" ${f.insumo_id === i.id ? 'selected' : ''}>${h(i.descricao)} (${h(i.unidade)})</option>`).join('')}</select></label>
    <label class="campo">Qtd. por peça<input type="number" name="qtd" min="0" step="0.0001" value="${f.qtd_por_peca ?? ''}"></label>
    <label class="campo">Sai no<select name="mom"><option value="CORTE" ${f.momento !== 'ENVIO' ? 'selected' : ''}>Corte</option><option value="ENVIO" ${f.momento === 'ENVIO' ? 'selected' : ''}>Envio</option></select></label>
    <label class="campo" title="Usa o mesmo insumo na cor da peça cortada">Cor da peça<select name="cor"><option value="0">Não</option><option value="1" ${f.cor_do_corte ? 'selected' : ''}>Sim</option></select></label>
    <button type="button" class="btn peq perigo" data-rm>✕</button></div>`;
  modal({
    titulo: `Ficha de consumo — ${p.nome}`, largo: true,
    corpo: `<p class="muted peq">Ex.: tecido 1,2 m por peça, sai no corte, "cor da peça" = Sim (usa o tecido na cor de cada mesa). Zíper 1 un por peça, sai no envio. Linha RETA 0,05 cone por peça (1 cone a cada 20).</p>
      <div id="itens">${(itens.length ? itens : [{}]).map(linha).join('')}</div>
      <button type="button" class="btn peq" id="add">+ Insumo</button>`,
    aoAbrir: (m) => {
      m.querySelector('#add').onclick = () => m.querySelector('#itens').insertAdjacentHTML('beforeend', linha());
      m.addEventListener('click', (e) => { if (e.target.matches('[data-rm]')) e.target.parentElement.remove(); });
      m.addEventListener('change', (e) => {
        if (e.target.name !== 'ins') return;
        const o = e.target.selectedOptions[0], row = e.target.closest('.grade');
        if (o?.dataset.tipo) row.querySelector('[name=mom]').value = o.dataset.tipo === 'TECIDO' ? 'CORTE' : 'ENVIO';
        if (o?.dataset.tipo === 'TECIDO') row.querySelector('[name=cor]').value = '1';
      });
    },
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar ficha', classe: 'pri', acao: async (m) => {
      const rows = [...m.querySelectorAll('#itens > .grade')].map(r => ({ insumo_id: +r.querySelector('[name=ins]').value, qtd_por_peca: +r.querySelector('[name=qtd]').value,
        momento: r.querySelector('[name=mom]').value, cor_do_corte: r.querySelector('[name=cor]').value === '1' })).filter(x => x.insumo_id || x.qtd_por_peca);
      if (rows.some(x => !x.insumo_id || !(x.qtd_por_peca > 0))) { toast('Preencha insumo e quantidade em todas as linhas.', 'erro'); return false; }
      if (new Set(rows.map(x => x.insumo_id)).size !== rows.length) { toast('Insumo repetido na ficha.', 'erro'); return false; }
      if (await chamar(db, 'salvar_consumo', { p_produto_id: p.id, p_itens: rows }) === null) return false;
      toast('Ficha salva.', 'ok'); depois();
    } }]
  });
}

// ---------- PREVISÃO ----------
async function renderPrevisao(alvo, insumos) {
  const [fichas, cortes, sublotes] = await Promise.all([
    ler(db.from('produto_consumo').select('*')),
    ler(db.from('v_cortes').select('id,lote,produto_id,produto,status,cores,tamanhos').in('status', ['Liberado para Corte', 'Em Espera na Calandra', 'Em Calandra'])),
    ler(db.from('v_sublotes').select('produto_id,cor_id,qtd_saldo').gt('qtd_saldo', 0)),
  ]);
  const porId = new Map(insumos.map(i => [i.id, i]));
  // insumo na cor da peça: mesmo tipo e nome, na cor informada
  const naCor = (base, corId) => insumos.find(i => i.tipo === base.tipo && i.nome === base.nome && i.cor_id === corId);
  const nec = new Map(); const faltaCad = new Map();
  const somar = (f, corId, corNome, pecas, origem) => {
    const base = porId.get(f.insumo_id); if (!base || !pecas) return;
    let ins = base;
    if (f.cor_do_corte) { ins = naCor(base, corId); if (!ins) { const k = `${base.nome} na cor ${corNome || '?'}`; faltaCad.set(k, (faltaCad.get(k) || 0) + pecas * f.qtd_por_peca); return; } }
    const x = nec.get(ins.id) || { ins, corte: 0, envio: 0, lotes: new Set() };
    x[origem] += pecas * Number(f.qtd_por_peca); nec.set(ins.id, x);
    return x;
  };
  const fichasDe = (pid, mom) => fichas.filter(f => f.produto_id === pid && f.momento === mom);
  let semFicha = new Set();
  cortes.forEach(c => {
    const riscos = (c.tamanhos || []).reduce((a, t) => a + (t.riscos || 0), 0);
    const fc = fichasDe(c.produto_id, 'CORTE'), fe = fichasDe(c.produto_id, 'ENVIO');
    if (!fc.length && !fe.length) semFicha.add(c.produto);
    (c.cores || []).forEach(cc => {
      const pecas = (cc.folhas || 0) * riscos;
      fc.forEach(f => somar(f, cc.cor_id, cc.cor, pecas, 'corte')?.lotes.add(c.lote));
      fe.forEach(f => somar(f, cc.cor_id, cc.cor, pecas, 'envio')?.lotes.add(c.lote));
    });
  });
  // peças já cortadas e ainda não enviadas: só o que sai no envio
  sublotes.forEach(s => fichasDe(s.produto_id, 'ENVIO').forEach(f => somar(f, s.cor_id, '', s.qtd_saldo, 'envio')));
  const linhas = [...nec.values()].map(x => ({ ...x, total: x.corte + x.envio, falta: Math.max(0, x.corte + x.envio - Number(x.ins.saldo)) }))
    .sort((a, b) => b.falta - a.falta || a.ins.descricao.localeCompare(b.ins.descricao, 'pt-BR'));
  alvo.innerHTML = `
    <p class="muted">Necessidade dos <b>${num(cortes.length)} pedido(s) de corte ainda não cortados</b> (tecido e o que sai no envio) e das <b>peças já cortadas que ainda não foram para a facção</b> (só o que sai no envio), pela ficha de consumo de cada produto.</p>
    ${semFicha.size ? `<div class="aviso-box">Produtos sem ficha de consumo (não entram na conta): ${h([...semFicha].join(', '))}</div>` : ''}
    ${faltaCad.size ? `<div class="aviso-box" style="margin-top:6px">Insumo não cadastrado na cor da peça: ${[...faltaCad.entries()].map(([k, v]) => `${h(k)} (${q3(v)})`).join(' · ')}</div>` : ''}
    <div class="tabela-wrap" style="margin-top:10px"><table><thead><tr><th>Insumo</th><th>Tipo</th><th class="n">Para cortar</th><th class="n">Para enviar</th><th class="n">Necessário</th><th class="n">Saldo</th><th class="n">Falta comprar</th><th>Pedidos</th></tr></thead>
      <tbody>${linhas.map(x => `<tr><td class="forte">${h(x.ins.descricao)}</td><td>${h(x.ins.tipo.toLowerCase())}</td>
        <td class="n">${x.corte ? q3(x.corte) : '—'}</td><td class="n">${x.envio ? q3(x.envio) : '—'}</td><td class="n forte">${q3(x.total)} ${h(x.ins.unidade)}</td>
        <td class="n">${q3(x.ins.saldo)}</td><td class="n forte" style="color:${x.falta ? 'var(--erro)' : 'var(--ok)'}">${x.falta ? q3(x.falta) + ' ' + h(x.ins.unidade) : 'ok'}</td>
        <td class="peq muted">${h([...x.lotes].slice(0, 6).join(', '))}${x.lotes.size > 6 ? '…' : ''}</td></tr>`).join('')
        || '<tr><td colspan="8" class="vazio">Sem necessidade calculada. Cadastre os insumos e a ficha de consumo dos produtos.</td></tr>'}</tbody></table></div>`;
}
