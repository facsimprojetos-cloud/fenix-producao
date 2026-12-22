import { db } from '../app.js';
import { h, ler, data, toast } from '../util.js';

// BI Produção | Fênix — mesma organização do antigo "BI FENIX" (Apps Script):
//  Produção Externa (Aguardando retorno · Entregues/Histórico · Faltas e conferência) e Calandra.
let view = 'externa', externalTab = 'aguardando', activeProduct = 'TODOS', pendingOnly = false, lateOnly = false;
const filtros = { faccao: '', status: '', conferencia: '', cor: '', grade: '', busca: '' };
const filtrosCal = { cp: '', cc: '', cg: '', cb: '' };
let facData = [], calData = [];

const fmt = (n) => (Number(n) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const sum = (rows, k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
const ORDEM_GRADE = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'G1', 'G2', 'G3', 'ÚNICO', '2 ANOS', '4 ANOS', '6 ANOS', '8 ANOS', '10 ANOS', '12 ANOS', 'ROLO COMPLETO'];
const ordGrade = (a, b) => { const ia = ORDEM_GRADE.indexOf(a), ib = ORDEM_GRADE.indexOf(b);
  if (ia >= 0 && ib >= 0) return ia - ib; if (ia >= 0) return -1; if (ib >= 0) return 1; return String(a).localeCompare(String(b), 'pt-BR', { numeric: true }); };
const uniqueGrade = (arr) => [...new Set(arr.filter(Boolean))].sort(ordGrade);
let listaExt = [], listaCal = [];   // o que está na tela (com filtros), para exportar
const unique = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }));
const cores = { orange: '#c2410c', emerald: '#047857', amber: '#b45309', rose: '#be123c' };
const metric = (nome, valor, tom = 'orange') => `<div class="bi-card"><div class="bi-kpi-rot">${h(nome)}</div><div class="bi-kpi" style="color:${cores[tom]}">${fmt(valor)}</div></div>`;
// "Chegou" (marcado na Gestão de Facção) = não está mais na costureira: sai de Aguardando retorno e vai para Faltas e conferência.
const naCostureira = (x) => !x.entregue && !x.chegou;
const isIssue = (x) => x.chegou || x.diferencaPartes > 0 || x.pendentesConferencia > 0 || (x.entregue && x.saldo > 0);

async function lerTudo(montar) {
  const tudo = []; let i = 0;
  for (;;) { const lote = await ler(montar().range(i, i + 999)); tudo.push(...lote); if (lote.length < 1000) break; i += 1000; }
  return tudo;
}

async function carregar() {
  const [envios, retornos, cal] = await Promise.all([
    lerTudo(() => db.from('v_envios').select('*').order('data_envio')),
    lerTudo(() => db.from('v_retornos').select('envio_id,data_retorno,data_conferencia,ret_cima,ret_baixo,obs,pendencia').order('data_retorno')),
    lerTudo(() => db.from('v_calandra_estoque').select('*').eq('status', 'Ativo')),
  ]);
  const porEnvio = new Map();
  retornos.forEach(r => { if (!porEnvio.has(r.envio_id)) porEnvio.set(r.envio_id, []); porEnvio.get(r.envio_id).push(r); });
  // Mesmas regras do BI FENIX (Apps Script): retornado = pares completos (mín. cima/baixo), limitado ao enviado;
  // saldo = enviado − retornado; "a conferir" = retorno sem quantidade; prazo pela previsão x data de entrega.
  const dia = (v) => { if (!v) return 0; const d = new Date(String(v).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? 0 : d.getTime(); };
  const hoje0 = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); })();
  facData = envios.map(e => {
    const rs = porEnvio.get(e.id) || [];
    const temC = e.valor_cima != null, temB = e.valor_baixo != null;
    const cima = rs.reduce((t, r) => t + Math.max(0, r.ret_cima || 0), 0), baixo = rs.reduce((t, r) => t + Math.max(0, r.ret_baixo || 0), 0);
    const vistoC = temC && rs.some(r => (r.ret_cima || 0) > 0), vistoB = temB && rs.some(r => (r.ret_baixo || 0) > 0);
    const ret = vistoC && vistoB ? Math.min(cima, baixo) : vistoC ? cima : vistoB ? baixo : 0;
    const saldo = Math.max(0, e.qtd - ret);
    const semConf = rs.filter(r => !(r.ret_cima > 0) && !(r.ret_baixo > 0)).length;
    const entregue = !!e.data_retorno;
    const chegou = !entregue && !!e.chegou_em;
    const datasRet = rs.map(r => r.data_conferencia || r.data_retorno).filter(Boolean).sort().reverse();
    const dataEntrega = e.data_retorno || datasRet[0] || '';
    const prev = dia(e.previsao), ref = entregue ? dia(dataEntrega) : chegou ? dia(e.chegou_em) : hoje0;
    let situacaoPrazo = 'Sem data para apurar', dias = 0;
    if (prev && ref) { dias = Math.max(0, Math.round((ref - prev) / 86400000)); situacaoPrazo = entregue || chegou ? (dias > 0 ? 'Entregue com atraso' : 'Entregue no prazo') : (dias > 0 ? 'Atrasado' : 'No prazo'); }
    const difPartes = vistoC && vistoB ? Math.abs(cima - baixo) : 0;
    const obsConf = [];
    if (difPartes > 0) obsConf.push('Diferença de ' + difPartes + ' entre parte de cima e parte de baixo');
    if (chegou) obsConf.push('Chegou em ' + data(e.chegou_em) + ' — falta contar e lançar o retorno');
    if (semConf) obsConf.push(semConf + ' registro(s) sem quantidades conferidas');
    if (rs.some(r => r.pendencia)) obsConf.push('Há pendências de revisão no Retorno Parcial');
    return {
      id: e.id, lote: e.lote, sublote: e.sublote, produto: e.produto, cor: e.cor || '', grade: e.tamanho || '', faccao: e.faccao,
      qtd: e.qtd, retornado: Math.min(e.qtd, ret), saldo, saldoTeorico: saldo, status: chegou ? 'Chegou (a conferir)' : e.status, chegou, chegouEm: data(e.chegou_em),
      entregue, dataEntrega: data(dataEntrega), envio: data(e.data_envio), previsao: data(e.previsao),
      situacaoPrazo, diasAtraso: dias, atrasado: !entregue && !chegou && dias > 0 && !!prev,
      diferencaPartes: difPartes, retornoCima: cima, retornoBaixo: baixo,
      pendentesConferencia: semConf, parcialCount: rs.length,
      statusConferencia: chegou ? 'Chegou — a conferir' : !rs.length ? 'Sem registro de retorno' : semConf ? 'Retorno a conferir' : saldo === 0 ? 'Retorno total' : 'Retorno parcial',
      observacoesConferencia: obsConf,
      detalhesRetorno: rs.map(r => ({ data: data(r.data_retorno), cima: r.ret_cima, baixo: r.ret_baixo, conferencia: data(r.data_conferencia) || '-' })),
    };
  });
  calData = cal.map(c => ({ id: c.codigo, lote: c.lotes_origem || c.descricao || c.codigo, produto: c.produto, cor: c.cor || '', grade: c.tamanho || '', tipo: c.tipo,
    qtdTotal: c.qtd, aguardando: c.saldo, emProducao: c.em_operacao, realizado: c.realizado }));
}

const apres = () => location.hash.startsWith('#/bi-apresentacao');
let timerApres = null;

export async function render(el) {
  // Na apresentação, atualiza sozinho a cada 5 minutos (para deixar numa TV).
  clearInterval(timerApres);
  if (apres()) timerApres = setInterval(() => { if (!location.hash.startsWith('#/bi-apresentacao')) return clearInterval(timerApres); if (document.getElementById('conteudo')?.contains(el)) render(el); }, 5 * 60 * 1000);

  el.innerHTML = '<div class="carregando-tela"><div class="spinner"></div><p>Carregando dados…</p></div>';
  await carregar();
  desenhar(el);
}

function sel(id, rotulo, valores, atual, vazio) {
  const lista = /grade/i.test(rotulo) ? uniqueGrade(valores) : unique(valores);
  return `<label class="campo">${rotulo}<select id="${id}"><option value="">${vazio}</option>${lista.map(v => `<option ${v === atual ? 'selected' : ''}>${h(v)}</option>`).join('')}</select></label>`;
}

function desenhar(el) {
  el.innerHTML = `
    <div class="bi-topo"><div><h1>BI Produção | Fênix</h1><p>Facções, retornos parciais e Calandra</p></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">${apres()
        ? '<button class="btn peq" id="bi-cheia">⛶ Tela cheia</button><button class="btn peq" id="bi-sair">✕ Sair da apresentação</button>'
        : '<button class="btn peq" id="bi-apres">🖥 Modo apresentação</button>'}<button class="btn peq" id="bi-excel">⬇ Excel</button><button class="btn peq" id="bi-reload">↻ Atualizar</button></div></div>
    <div class="abas"><button data-v="externa" class="${view === 'externa' ? 'ativo' : ''}">Produção Externa</button><button data-v="calandra" class="${view === 'calandra' ? 'ativo' : ''}">Calandra</button></div>
    <div id="bi-corpo"></div>`;
  el.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { view = b.dataset.v; desenhar(el); });
  el.querySelector('#bi-reload').onclick = () => render(el);
  // Modo apresentação: abre o BI numa aba própria, sem o menu lateral, ocupando a tela toda.
  const bAp = el.querySelector('#bi-apres');
  if (bAp) bAp.onclick = () => window.open(location.pathname + '#/bi-apresentacao', '_blank');
  const bCh = el.querySelector('#bi-cheia');
  if (bCh) bCh.onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
  const bSa = el.querySelector('#bi-sair');
  if (bSa) bSa.onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); location.hash = '#/bi'; };
  el.querySelector('#bi-excel').onclick = (ev) => exportarExcel(ev.currentTarget);
  const corpo = el.querySelector('#bi-corpo');
  if (view === 'calandra') return desenharCalandra(corpo);
  desenharExterna(corpo);
}

function desenharExterna(corpo) {
  const prods = unique(facData.map(x => x.produto));
  if (activeProduct !== 'TODOS' && !prods.includes(activeProduct)) activeProduct = 'TODOS';
  corpo.innerHTML = `
    <div class="bi-pills">
      <button class="bi-pill ${externalTab === 'aguardando' ? 'ativo' : ''}" data-ext="aguardando">Aguardando retorno (${fmt(facData.filter(naCostureira).length)})</button>
      <button class="bi-pill ${externalTab === 'entregues' ? 'ativo' : ''}" data-ext="entregues">Entregues / Histórico (${fmt(facData.filter(x => x.entregue).length)})</button>
      <button class="bi-pill ${externalTab === 'faltas' ? 'ativo' : ''}" data-ext="faltas">Faltas e conferência (${fmt(facData.filter(isIssue).length)})</button>
    </div>
    <div class="bi-kpis" id="bi-kpis"></div>
    <div class="bi-card">
      <h3 style="margin:0 0 8px">Produtos</h3>
      <div class="bi-pills">${['TODOS', ...prods].map(p => `<button class="bi-pill ${activeProduct === p ? 'ativo' : ''}" data-prod="${h(p)}">${p === 'TODOS' ? 'Todos os produtos' : h(p)}</button>`).join('')}</div>
      <div class="grade g3" style="margin-top:10px">
        ${sel('faccao', 'Facção', facData.map(x => x.faccao), filtros.faccao, 'Todas')}
        ${sel('status', 'Status da Facção', facData.map(x => x.status), filtros.status, 'Todos')}
        ${sel('conferencia', 'Conferência de Retorno', ['Sem registro de retorno', 'Chegou — a conferir', 'Retorno a conferir', 'Retorno parcial', 'Retorno total'], filtros.conferencia, 'Todos')}
        ${sel('cor', 'Cor', facData.map(x => x.cor), filtros.cor, 'Todas')}
        ${sel('grade', 'Grade', facData.map(x => x.grade), filtros.grade, 'Todas')}
        <label class="campo">Busca<input id="busca" placeholder="Lote, sublote..." value="${h(filtros.busca)}"></label>
      </div>
      <div class="bi-pills" style="margin-top:10px"><button class="bi-pill ${pendingOnly ? 'ativo' : ''}" id="onlyPending">Somente pendentes</button>
        <button class="bi-pill ${lateOnly ? 'ativo' : ''}" id="onlyLate">Somente atrasados</button><button class="btn peq" id="limpar">Limpar filtros</button></div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px"><h2 style="margin:0">Sublotes / Retornos / Conferência</h2><span class="muted peq" id="rowsCount"></span></div>
    <div id="bi-cards"></div>`;
  corpo.querySelectorAll('[data-ext]').forEach(b => b.onclick = () => { externalTab = b.dataset.ext; pendingOnly = false; lateOnly = false; desenharExterna(corpo); });
  corpo.querySelectorAll('[data-prod]').forEach(b => b.onclick = () => { activeProduct = b.dataset.prod; desenharExterna(corpo); });
  Object.keys(filtros).forEach(k => corpo.querySelector('#' + k).addEventListener(k === 'busca' ? 'input' : 'change', (e) => { filtros[k] = e.target.value; filtrar(corpo); }));
  corpo.querySelector('#onlyPending').onclick = () => { pendingOnly = !pendingOnly; desenharExterna(corpo); };
  corpo.querySelector('#onlyLate').onclick = () => { lateOnly = !lateOnly; desenharExterna(corpo); };
  corpo.querySelector('#limpar').onclick = () => { activeProduct = 'TODOS'; Object.keys(filtros).forEach(k => filtros[k] = ''); pendingOnly = false; lateOnly = false; desenharExterna(corpo); };
  filtrar(corpo);
}

function filtrar(corpo) {
  const f = filtros, q = f.busca.toLocaleLowerCase('pt-BR').trim();
  const rows = facData.filter(x => (externalTab === 'aguardando' ? naCostureira(x) : externalTab === 'entregues' ? x.entregue : isIssue(x))
    && (activeProduct === 'TODOS' || x.produto === activeProduct) && (!f.faccao || x.faccao === f.faccao) && (!f.status || x.status === f.status)
    && (!f.cor || x.cor === f.cor) && (!f.grade || x.grade === f.grade) && (!f.conferencia || x.statusConferencia === f.conferencia)
    && (!pendingOnly || (naCostureira(x) && x.saldo > 0)) && (!lateOnly || (x.entregue || x.chegou ? x.situacaoPrazo === 'Entregue com atraso' : x.atrasado))
    && (!q || [x.lote, x.sublote, x.faccao, x.produto].join(' ').toLocaleLowerCase('pt-BR').includes(q)));
  listaExt = rows;
  const k = corpo.querySelector('#bi-kpis');
  if (externalTab === 'entregues') k.innerHTML = metric('Registros entregues', rows.length, 'emerald') + metric('Peças enviadas', sum(rows, 'qtd')) + metric('Entregues com atraso', rows.filter(x => x.situacaoPrazo === 'Entregue com atraso').length, 'rose') + metric('Com diferenças para conferir', rows.filter(isIssue).length, 'amber');
  else if (externalTab === 'faltas') k.innerHTML = metric('Registros para conferir', rows.length, 'amber') + metric('Chegou (a contar)', rows.filter(x => x.chegou).length, 'amber') + metric('Diferença entre partes', sum(rows, 'diferencaPartes'), 'rose') + metric('Registros sem conferência', sum(rows, 'pendentesConferencia'), 'amber') + metric('Entregues com saldo teórico', rows.filter(x => x.entregue && x.saldoTeorico > 0).length);
  else k.innerHTML = metric('Quantidade enviada', sum(rows, 'qtd')) + metric('Peças retornadas', sum(rows, 'retornado'), 'emerald') + metric('Saldo ainda não retornado', sum(rows, 'saldo'), 'amber') + metric('Pendências atrasadas', sum(rows.filter(x => x.atrasado), 'saldo'), 'rose');
  corpo.querySelector('#rowsCount').textContent = `${fmt(rows.length)} registros · ${fmt(unique(rows.map(x => x.sublote)).length)} sublotes distintos`;
  const root = corpo.querySelector('#bi-cards');
  if (!rows.length) { root.innerHTML = '<div class="bi-card vazio">Nenhum registro para os filtros selecionados.</div>'; return; }
  const byGrade = new Map(); rows.forEach(r => { const g = r.grade || 'ÚNICO'; if (!byGrade.has(g)) byGrade.set(g, []); byGrade.get(g).push(r); });
  const sizes = ['PP', 'P', 'M', 'G', 'GG', 'XG', 'G1', 'G2', 'G3', 'ÚNICO'];
  const ord = (a, b) => { const ia = sizes.indexOf(a), ib = sizes.indexOf(b); if (ia >= 0 && ib >= 0) return ia - ib; if (ia >= 0) return -1; if (ib >= 0) return 1; return a.localeCompare(b, 'pt-BR', { numeric: true }); };
  const badge = (s) => { const t = String(s || '').toLowerCase(); const c = t.includes('atras') ? 'erro' : t.includes('prazo') && t.includes('entregue') ? 'ok' : t.includes('no prazo') ? 'info' : 'alerta'; return `<span class="chip ${c}">${h(s)}</span>`; };
  root.innerHTML = [...byGrade.keys()].sort(ord).map(g => { const grupo = byGrade.get(g); return `<section style="margin-top:14px">
    <div class="bi-grade-cab"><div><span class="bi-grade">${h(g)}</span>${fmt(grupo.length)} registros</div><span>${fmt(sum(grupo, 'saldo'))} pendentes</span></div>
    <div class="bi-grid">${grupo.map(x => `<article class="bi-card">
      <div style="display:flex;justify-content:space-between;gap:6px;align-items:flex-start"><span style="font-weight:800;color:#c2410c;font-size:.85rem">${h(x.sublote)}</span>${badge(x.situacaoPrazo)}</div>
      <div><h3 style="margin:4px 0;display:flex;gap:6px;flex-wrap:wrap;align-items:center">${h(x.produto)} <span class="bi-tam">${h(x.grade || 'ÚNICO')}</span></h3>
        <div class="muted peq">${h(x.cor)} · ${h(x.faccao)} · Lote ${h(x.lote)}</div></div>
      <div class="bi-nums"><div><small>Enviado</small><b>${fmt(x.qtd)}</b></div><div><small>Retornado</small><b style="color:#047857">${fmt(x.retornado)}</b></div><div><small>Pendente</small><b style="color:#c2410c">${fmt(x.saldo)}</b></div></div>
      <div class="peq"><div><b>Status Facção:</b> ${h(x.status)} · <b>Prazo:</b> ${h(x.situacaoPrazo)}${x.entregue && x.dataEntrega ? ' (' + h(x.dataEntrega) + ')' : x.chegou ? ' (chegou ' + h(x.chegouEm) + ')' : ''}</div>
        <div><b>Enviado:</b> ${h(x.envio || '-')} · <b>Previsão:</b> ${h(x.previsao || '-')}</div>
        ${x.observacoesConferencia.length ? `<div class="aviso-box"><b>Observações de conferência:</b> ${x.observacoesConferencia.map(h).join('; ')}</div>` : ''}
        ${x.pendentesConferencia ? `<div style="color:#b45309;font-weight:700">${fmt(x.pendentesConferencia)} retorno(s) sem conferência</div>` : ''}</div>
      <details class="peq" style="border-top:1px solid var(--linha);padding-top:6px"><summary style="font-weight:700;color:#c2410c;cursor:pointer">Retornos parciais (${fmt(x.parcialCount)})</summary>
        ${x.detalhesRetorno.length ? `<table style="width:100%;margin-top:6px"><thead><tr><th>Data</th><th class="n">Cima</th><th class="n">Baixo</th><th>Conferência</th></tr></thead><tbody>${x.detalhesRetorno.map(r => `<tr><td>${h(r.data || '-')}</td><td class="n">${fmt(r.cima)}</td><td class="n">${fmt(r.baixo)}</td><td>${h(r.conferencia)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nenhum retorno registrado.</p>'}</details>
    </article>`).join('')}</div></section>`; }).join('');
}

function desenharCalandra(corpo) {
  corpo.innerHTML = `<div class="bi-kpis" id="kcal"></div>
    <div class="bi-card"><h2 style="margin:0 0 4px">Estoque e operações da Calandra</h2>
      <p class="muted peq">Saldos do estoque da Calandra (itens ativos).</p>
      <div class="grade g4">
        ${sel('cp', 'Produto', calData.map(x => x.produto), filtrosCal.cp, 'Todos')}
        ${sel('cc', 'Cor', calData.map(x => x.cor), filtrosCal.cc, 'Todas')}
        ${sel('cg', 'Grade', calData.map(x => x.grade), filtrosCal.cg, 'Todas')}
        <label class="campo">Lote / estoque<input id="cb" placeholder="Buscar" value="${h(filtrosCal.cb)}"></label></div></div>
    <div class="tabela-wrap" style="margin-top:12px"><table><thead><tr><th>Lote / Estoque</th><th>Produto</th><th>Cor</th><th>Grade</th><th>Tipo</th><th class="n">Qtd.</th><th class="n">Disponível</th><th class="n">Em operação</th><th class="n">Realizado</th></tr></thead><tbody id="tcal"></tbody></table></div>`;
  Object.keys(filtrosCal).forEach(k => corpo.querySelector('#' + k).addEventListener(k === 'cb' ? 'input' : 'change', (e) => { filtrosCal[k] = e.target.value; filtrarCal(corpo); }));
  filtrarCal(corpo);
}

function filtrarCal(corpo) {
  const { cp, cc, cg } = filtrosCal, q = filtrosCal.cb.toLowerCase().trim();
  const rows = calData.filter(x => (!cp || x.produto === cp) && (!cc || x.cor === cc) && (!cg || x.grade === cg) && (!q || [x.lote, x.id, x.produto].join(' ').toLowerCase().includes(q)));
  listaCal = rows;
  corpo.querySelector('#kcal').innerHTML = metric('Disponível', sum(rows, 'aguardando'), 'amber') + metric('Em operação', sum(rows, 'emProducao')) + metric('Realizado (dos itens ativos)', sum(rows, 'realizado'), 'emerald') + metric('Estoques ativos', rows.length);
  corpo.querySelector('#tcal').innerHTML = rows.map(x => `<tr><td class="forte">${h(x.lote)}<div class="muted" style="font-size:10px">${h(x.id)}</div></td><td>${h(x.produto)}</td><td>${h(x.cor)}</td><td>${h(x.grade)}</td><td>${h(x.tipo)}</td>
    <td class="n">${fmt(x.qtdTotal)}</td><td class="n forte" style="color:#b45309">${fmt(x.aguardando)}</td><td class="n forte" style="color:#c2410c">${fmt(x.emProducao)}</td><td class="n">${fmt(x.realizado)}</td></tr>`).join('')
    || '<tr><td colspan="9" class="vazio">Nenhum estoque ativo encontrado.</td></tr>';
}

// ---------- Exportar para Excel (a lista que está na tela, com os filtros aplicados) ----------
const NOME_ABA = { aguardando: 'Aguardando retorno', entregues: 'Entregues', faltas: 'Faltas e conferência' };
async function exportarExcel(botao) {
  const txt = botao.textContent; botao.disabled = true; botao.textContent = 'Gerando…';
  try {
    const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
    const wb = XLSX.utils.book_new();
    const hoje = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');
    let arquivo;
    if (view === 'calandra') {
      const linhas = listaCal.map(x => ({ 'Lote / Estoque': x.lote, 'Código': x.id, 'Produto': x.produto, 'Cor': x.cor, 'Grade': x.grade, 'Tipo': x.tipo,
        'Qtd.': x.qtdTotal, 'Disponível': x.aguardando, 'Em operação': x.emProducao, 'Realizado': x.realizado }));
      XLSX.utils.book_append_sheet(wb, folha(XLSX, linhas), 'Calandra');
      arquivo = `BI Fenix - Calandra - ${hoje}.xlsx`;
    } else {
      const ordenada = [...listaExt].sort((a, b) => ordGrade(a.grade || 'ÚNICO', b.grade || 'ÚNICO') || String(a.sublote).localeCompare(String(b.sublote), 'pt-BR', { numeric: true }));
      const linhas = ordenada.map(x => ({ 'Sublote': x.sublote, 'Lote': x.lote, 'Produto': x.produto, 'Cor': x.cor, 'Grade': x.grade || 'ÚNICO', 'Facção': x.faccao,
        'Status Facção': x.status, 'Enviado': x.qtd, 'Retornado': x.retornado, 'Pendente': x.saldo, 'Data de envio': x.envio, 'Previsão': x.previsao,
        'Prazo': x.situacaoPrazo, 'Entregue em': x.dataEntrega || '', 'Conferência': x.statusConferencia, 'Retornos sem conferência': x.pendentesConferencia,
        'Diferença entre partes': x.diferencaPartes, 'Nº de retornos': x.parcialCount, 'Observações de conferência': x.observacoesConferencia.join('; ') }));
      XLSX.utils.book_append_sheet(wb, folha(XLSX, linhas), NOME_ABA[externalTab].slice(0, 31));
      const det = [];
      ordenada.forEach(x => x.detalhesRetorno.forEach(r => det.push({ 'Sublote': x.sublote, 'Produto': x.produto, 'Cor': x.cor, 'Grade': x.grade || 'ÚNICO', 'Facção': x.faccao,
        'Data do retorno': r.data, 'Parte de cima': r.cima, 'Parte de baixo': r.baixo, 'Conferência': r.conferencia })));
      if (det.length) XLSX.utils.book_append_sheet(wb, folha(XLSX, det), 'Retornos parciais');
      arquivo = `BI Fenix - ${NOME_ABA[externalTab]} - ${hoje}.xlsx`;
    }
    XLSX.writeFile(wb, arquivo);
  } catch (e) {
    console.error(e); toast('Não foi possível gerar o Excel: ' + (e.message || e), 'erro');
  } finally { botao.disabled = false; botao.textContent = txt; }
}
function folha(XLSX, linhas) {
  const ws = XLSX.utils.json_to_sheet(linhas.length ? linhas : [{ 'Sem registros': 'Nenhum registro para os filtros selecionados' }]);
  const cab = Object.keys(linhas[0] || { x: 1 });
  ws['!cols'] = cab.map(k => ({ wch: Math.min(45, Math.max(k.length, ...linhas.map(l => String(l[k] ?? '').length)) + 2) }));
  ws['!autofilter'] = { ref: ws['!ref'] };
  return ws;
}
