import { db, tem, ctx } from '../app.js';
import { h, num, moeda, data, chip, modal, chamar, ler, cadastros, opcoes, toast, token, hojeISO, confirmar, pedirTexto } from '../util.js';

// Regras da FÊNIX:
//  • Paga-se (retornadas − defeito) × preço da parte. O conserto já está nas peças que voltaram.
//  • O preço vem do cadastro do Produto na hora de pagar.
//  • Pode voltar mais do que foi enviado: aparece em aberto com aviso e o financeiro confirma.
//  • Variação já paga (outro retorno do mesmo envio pago): aparece com aviso e pode ser ignorada.
//  • Retorno sem valor (tudo defeito, vazio): não é pago; pode ser ignorado.
let aba = 'abertos';
let fFac = '';
const marcados = new Set();

const qtdParte = (r, p) => (r['valor_' + p] == null ? null : r['ret_' + p]);
const valorParte = (r, p) => r['valor_' + p] == null ? null : Math.max(0, r['ret_' + p] - r['def_' + p]) * Number(r['valor_' + p]);
const podeIgnorar = (r) => Number(r.valor_a_pagar) <= 0 || !!r.variacao_paga;
function alertas(r) {
  const a = [];
  if (r.faltam_no_envio < 0) a.push(`Voltou ${-r.faltam_no_envio} a mais que o enviado (${num(r.qtd_envio)})`);
  if (r.retornos_no_envio > 1) a.push(`${r.retornos_no_envio} retornos lançados para este envio`);
  if (r.motivo) a.push(r.motivo);
  return a;
}

export async function render(el) {
  const pode = tem('financeiro');
  const cad = await cadastros(db);
  el.innerHTML = `
    <div class="cab"><div><h1>Fechamento de Facção</h1>
      <p>Paga-se (retornadas − defeito) × preço da parte. O conserto já está nas peças que voltaram.</p></div></div>
    <div class="abas">
      <button data-a="abertos" class="${aba === 'abertos' ? 'ativo' : ''}">Em aberto</button>
      <button data-a="pagos" class="${aba === 'pagos' ? 'ativo' : ''}">Pagamentos realizados</button>
      <button data-a="ignorados" class="${aba === 'ignorados' ? 'ativo' : ''}">Linhas ignoradas</button>
      <button data-a="vales" class="${aba === 'vales' ? 'ativo' : ''}">Vale de costureiros</button>
      <button data-a="linhas" class="${aba === 'linhas' ? 'ativo' : ''}">Linhas</button>
    </div>
    <div class="filtros"><label class="campo">Facção<select id="ff">${opcoes(cad.faccoes, fFac, 'nome', 'id', aba === 'abertos' ? 'Todas as facções' : 'Todas')}</select></label></div>
    <div id="alvo"></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; marcados.clear(); render(el); });
  el.querySelector('#ff').onchange = (e) => { fFac = e.target.value; marcados.clear(); render(el); };
  const alvo = el.querySelector('#alvo');
  if (aba === 'pagos') return renderPagos(alvo, el);
  if (aba === 'ignorados') return renderIgnorados(alvo, el);
  if (aba === 'vales') return renderVales(alvo, el, cad);
  if (aba === 'linhas') return renderLinhas(alvo, el, cad);

  // ---------- EM ABERTO ----------
  const [todos, descAbertos] = await Promise.all([
    ler(db.from('v_retornos').select('*').in('situacao', ['ABERTO', 'SEM VALOR', 'REVISAR']).order('data_retorno')),
    ler(db.from('v_descontos').select('faccao_id,tipo,valor').eq('situacao', 'ABERTO')),
  ]);
  const descPorFac = new Map();
  descAbertos.forEach(d => descPorFac.set(d.faccao_id, (descPorFac.get(d.faccao_id) || 0) + Number(d.valor)));
  const porFac = new Map();
  todos.forEach(r => {
    if (!porFac.has(r.faccao_id)) porFac.set(r.faccao_id, { nome: r.faccao, n: 0, v: 0 });
    const x = porFac.get(r.faccao_id); x.n++; if (r.situacao === 'ABERTO') x.v += Number(r.valor_a_pagar);
  });
  const cards = `<div class="lista-cards">${[...porFac.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome, 'pt-BR')).map(([id, x]) =>
    `<div class="item ${String(id) === fFac ? 'sel' : ''}" data-fac="${id}" style="cursor:pointer;${String(id) === fFac ? 'border:2px solid var(--acento)' : ''}">
      <div class="tit">${h(x.nome)}</div><div style="font-size:1.3rem;font-weight:900;margin:4px 0">${moeda(x.v)}</div>
      <div class="det">${x.n} retorno(s) em aberto</div>
      ${descPorFac.get(id) ? `<div class="det" style="color:var(--erro);font-weight:700">− ${moeda(descPorFac.get(id))} em vales/linhas</div>` : ''}</div>`).join('') || '<div class="vazio">Nada em aberto.</div>'}</div>`;
  const rets = todos.filter(r => !fFac || String(r.faccao_id) === fFac);
  const total = () => rets.filter(r => marcados.has(r.id)).reduce((a, r) => a + Number(r.valor_a_pagar), 0);
  const ck = (r) => pode ? `<td><input type="checkbox" data-m="${r.id}" ${marcados.has(r.id) ? 'checked' : ''} ${r.situacao === 'ABERTO' && fFac ? '' : 'disabled'}></td>` : '';
  const R = (v) => v == null ? '—' : num(v);
  const M = (v) => v == null ? '—' : moeda(v);

  alvo.innerHTML = `${cards}
    <h2 style="margin-top:12px">Lotes em aberto — ${rets.length} registro(s)</h2>
    ${pode && !fFac ? '<p class="muted peq">Escolha uma facção (no filtro ou no cartão) para selecionar os lotes do pagamento.</p>' : ''}
    <div class="tabela-wrap"><table style="min-width:2100px"><thead><tr>${pode ? '<th><input type="checkbox" data-todos></th>' : ''}
      <th>Lote</th><th>Facção</th><th>Produto</th><th>Cor / Grade</th><th>Retorno</th><th class="n">Qtd. enviada</th><th class="n">Valor enviado</th>
      <th class="n ret ret-ini">Qtd. cima</th><th class="n ret">Def. cima</th><th class="n ret">Cons. cima</th><th class="n ret">R$/cima</th><th class="n ret">Valor cima</th>
      <th class="n ret">Qtd. baixo</th><th class="n ret">Def. baixo</th><th class="n ret">Cons. baixo</th><th class="n ret">R$/baixo</th><th class="n ret ret-fim">Valor baixo</th>
      <th class="n">Valor a pagar</th><th class="n">Diferença</th><th>Conferência do financeiro</th></tr></thead>
      <tbody>${rets.map(r => {
        const al = alertas(r);
        return `<tr>${ck(r)}<td class="forte">${h(r.lote)}</td><td>${h(r.faccao)}</td><td>${h(r.produto)}</td><td>${h(r.cor || '')} / ${h(r.tamanho || '')}</td><td>${data(r.data_retorno)}</td>
        <td class="n">${num(r.qtd_envio)}</td><td class="n forte">${moeda(r.valor_enviado)}</td>
        <td class="n ret ret-ini">${R(qtdParte(r, 'cima'))}</td><td class="n ret">${r.valor_cima == null ? '—' : num(r.def_cima)}</td><td class="n ret">${r.valor_cima == null ? '—' : num(r.cons_cima)}</td><td class="n ret">${M(r.valor_cima)}</td><td class="n ret forte">${M(valorParte(r, 'cima'))}</td>
        <td class="n ret">${R(qtdParte(r, 'baixo'))}</td><td class="n ret">${r.valor_baixo == null ? '—' : num(r.def_baixo)}</td><td class="n ret">${r.valor_baixo == null ? '—' : num(r.cons_baixo)}</td><td class="n ret">${M(r.valor_baixo)}</td><td class="n ret ret-fim forte">${M(valorParte(r, 'baixo'))}</td>
        <td class="n forte">${moeda(r.valor_a_pagar)}</td>
        <td class="n forte"><span style="${Number(r.diferenca_envio) < 0 ? 'color:var(--erro)' : ''}">${moeda(r.diferenca_envio)}</span>${r.retornos_no_envio > 1 ? `<div class="muted peq">considera ${r.retornos_no_envio} retornos</div>` : ''}</td>
        <td>${r.variacao_paga ? `<div style="color:var(--ok)"><b>Variação já paga</b><br><span class="peq">${h(r.variacao_paga)}</span></div>` : ''}
          ${al.length ? al.map(x => chip(x, 'alerta')).join('<br>') : (r.variacao_paga ? '' : chip('Confere', 'ok'))}
          ${pode && podeIgnorar(r) ? `<div style="margin-top:6px"><button class="btn peq" data-ign="${r.id}">Ignorar esta linha</button></div>` : ''}</td></tr>`;
      }).join('') || `<tr><td colspan="21" class="vazio">Nenhum retorno em aberto.</td></tr>`}</tbody></table></div>

    ${pode && fFac ? `<div class="card" style="margin-top:12px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
      <div>Selecionados: <b id="qs">${marcados.size}</b> · Total bruto: <b id="ts">${moeda(total())}</b></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn" id="voltar" ${marcados.size ? '' : 'disabled'} title="Tira o retorno do financeiro e o lote volta a ficar pendente na Gestão de Facção">↩ Voltar para Gestão de Facção</button>
        <button class="btn acento" id="pagar" ${marcados.size ? '' : 'disabled'}>Registrar pagamento</button></div></div>` : ''}`;

  alvo.querySelectorAll('[data-fac]').forEach(b => b.onclick = () => { fFac = b.dataset.fac === fFac ? '' : b.dataset.fac; marcados.clear(); render(el); });
  const atualizar = () => {
    if (!alvo.querySelector('#qs')) return;
    alvo.querySelector('#qs').textContent = marcados.size; alvo.querySelector('#ts').textContent = moeda(total());
    alvo.querySelector('#pagar').disabled = !marcados.size;
    alvo.querySelector('#voltar').disabled = !marcados.size;
  };
  alvo.querySelectorAll('[data-m]').forEach(cb => cb.onchange = () => { cb.checked ? marcados.add(cb.dataset.m) : marcados.delete(cb.dataset.m); atualizar(); });
  alvo.querySelector('[data-todos]')?.addEventListener('change', (t) => {
    alvo.querySelectorAll('[data-m]:not(:disabled)').forEach(cb => { cb.checked = t.target.checked; cb.checked ? marcados.add(cb.dataset.m) : marcados.delete(cb.dataset.m); });
    atualizar();
  });
  alvo.querySelectorAll('[data-ign]').forEach(b => b.onclick = () => ignorar(rets.find(r => r.id === b.dataset.ign), () => render(el)));
  alvo.querySelector('#voltar')?.addEventListener('click', async () => {
    const sel = rets.filter(x => marcados.has(x.id));
    const motivo = await pedirTexto('Voltar para Gestão de Facção',
      `Voltar <b>${sel.length}</b> lote(s) de <b>${h(sel[0].faccao)}</b> para a Gestão de Facção?<br><span class="peq">${sel.map(r => `${h(r.lote)} ${h(r.cor || '')}/${h(r.tamanho || '')}`).join(' · ')}</span><br><br>O retorno sai do financeiro e o lote volta a ficar pendente para ser conferido de novo. Se tinha conserto ligado, ele também é apagado.`,
      { botao: 'Voltar para Gestão de Facção', minimo: 3 });
    if (!motivo) return;
    const n = await chamar(db, 'voltar_para_faccao', { p_retorno_ids: sel.map(r => r.id), p_motivo: motivo });
    if (n) { toast(`${n} lote(s) voltaram para a Gestão de Facção.`, 'ok'); marcados.clear(); render(el); }
  });
  alvo.querySelector('#pagar')?.addEventListener('click', () => {
    const sel = rets.filter(x => marcados.has(x.id));
    pagar(sel, +fFac, sel[0].faccao, () => { marcados.clear(); render(el); });
  });
}

async function ignorar(r, depois) {
  const aviso = r.variacao_paga ? `Variação já paga: ${r.variacao_paga}.` : 'Este retorno não tem valor a pagar.';
  const motivo = await pedirTexto('Ignorar esta linha',
    `${h(aviso)}<br><br>Lote <b>${h(r.lote)}</b> — ${h(r.produto)} ${h(r.cor || '')} / ${h(r.tamanho || '')}<br>Deseja ignorar esta linha? Ela sai do fechamento e não será paga.`,
    { rotulo: 'Motivo', minimo: 0, botao: 'Ignorar linha', valor: r.variacao_paga ? 'Variação já paga' : 'Retorno sem valor' });
  if (motivo === null || motivo === undefined || motivo === false) return;
  if (await chamar(db, 'ignorar_retorno', { p_retorno_id: r.id, p_motivo: motivo || aviso })) { toast('Linha ignorada.', 'ok'); depois(); }
}

async function pagar(rets, faccaoId, faccao, depois) {
  const bruto = rets.reduce((a, r) => a + Number(r.valor_a_pagar), 0);
  const comAviso = rets.filter(r => alertas(r).length || r.variacao_paga);
  const descs = await ler(db.from('v_descontos').select('*').eq('faccao_id', faccaoId).eq('situacao', 'ABERTO').order('data'));
  const tk = token();
  const descTexto = (d) => d.tipo === 'VALE' ? `Vale · ${h(d.motivo || '')}` : `Linha · ${h(d.linha)} ${h(d.cor || '')} · ${num(d.qtd, d.qtd % 1 ? 2 : 0)} × ${moeda(d.preco_unit)}`;
  modal({
    titulo: `Pagamento — ${faccao}`,
    corpo: `<p>${rets.length} retorno(s) · valor bruto <b>${moeda(bruto)}</b></p>
      ${comAviso.length ? `<div class="aviso-box"><b>${comAviso.length} lote(s) com aviso:</b><br>${comAviso.map(r => `${h(r.lote)} ${h(r.cor || '')}/${h(r.tamanho || '')}: ${h([r.variacao_paga ? 'variação já paga' : '', ...alertas(r)].filter(Boolean).join(' · '))}`).join('<br>')}
        <label style="display:flex;gap:8px;align-items:center;margin-top:8px;color:inherit"><input type="checkbox" id="ack" style="width:auto"> Conferi as diferenças e os avisos dos lotes selecionados e confirmo o pagamento.</label></div>` : ''}
      ${descs.length ? `<div class="card" style="margin:8px 0;padding:10px"><b>Vales e linhas de ${h(faccao)} para descontar</b>
        <table style="margin-top:6px"><tbody>${descs.map(d => `<tr><td style="width:24px"><input type="checkbox" data-d="${d.id}" checked style="width:auto"></td>
          <td>${data(d.data)}</td><td>${descTexto(d)}</td><td class="n forte" style="color:var(--erro)">− ${moeda(d.valor)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted peq">Nenhum vale ou linha em aberto para esta facção.</p>'}
      <div class="grade g2">
        <label class="campo">Data do pagamento<input type="date" id="dp" value="${hojeISO()}"></label>
        <label class="campo">Outro desconto (R$)<input type="number" id="ds" min="0" step="0.01" value="0"></label>
        <label class="campo">Responsável<input id="rs" value="${h(ctx.nome)}"></label>
        <label class="campo">Link do comprovante (opcional)<input id="cp" placeholder="https://…"></label>
      </div>
      <label class="campo" style="margin-top:8px">Observação / motivo do outro desconto<input id="ob"></label>
      <div class="ok-box" id="liq" style="margin-top:10px"></div>`,
    aoAbrir: (m) => {
      const at = () => {
        const sel = descs.filter(d => m.querySelector(`[data-d="${d.id}"]`)?.checked);
        const vales = sel.filter(d => d.tipo === 'VALE').reduce((a, d) => a + Number(d.valor), 0);
        const linhas = sel.filter(d => d.tipo === 'LINHA').reduce((a, d) => a + Number(d.valor), 0);
        const outro = +m.querySelector('#ds').value || 0;
        m.querySelector('#liq').innerHTML = `Bruto ${moeda(bruto)}${vales ? ` − vales ${moeda(vales)}` : ''}${linhas ? ` − linhas ${moeda(linhas)}` : ''}${outro ? ` − outro ${moeda(outro)}` : ''}<br>Valor a pagar: <b>${moeda(bruto - vales - linhas - outro)}</b>`;
      };
      m.addEventListener('input', at); m.addEventListener('change', at); at();
    },
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Confirmar pagamento', classe: 'pri', acao: async (m) => {
        const sel = descs.filter(d => m.querySelector(`[data-d="${d.id}"]`)?.checked);
        const totDesc = sel.reduce((a, d) => a + Number(d.valor), 0);
        const ds = +m.querySelector('#ds').value || 0, liq = Math.round((bruto - ds - totDesc) * 100) / 100;
        if (ds < 0) { toast('Desconto inválido.', 'erro'); return false; }
        if (liq < 0) { toast('Os descontos passam do valor bruto. Desmarque algum vale/linha ou selecione mais lotes.', 'erro'); return false; }
        if (comAviso.length && !m.querySelector('#ack').checked) { toast('Marque a confirmação das diferenças e avisos.', 'erro'); return false; }
        if (!m.querySelector('#rs').value.trim()) { toast('Informe o responsável.', 'erro'); return false; }
        if (!await confirmar('Confirmar pagamento', `Registrar pagamento de <b>${moeda(liq)}</b> para <b>${h(faccao)}</b>?${sel.length ? ` Serão descontados ${sel.length} vale(s)/linha(s) (${moeda(totDesc)}).` : ''} O pagamento será registrado uma única vez.`)) return false;
        const r = await chamar(db, 'registrar_fechamento', {
          p_faccao_id: faccaoId, p_retorno_ids: rets.map(x => x.id), p_conserto_ids: [], p_desconto_ids: sel.map(d => d.id),
          p_data_pagamento: m.querySelector('#dp').value, p_desconto: ds, p_responsavel: m.querySelector('#rs').value,
          p_token: tk, p_valor_pago_esperado: liq, p_obs: m.querySelector('#ob').value || null, p_comprovante_url: m.querySelector('#cp').value || null });
        if (!r) return false;
        toast(`Pagamento ${r.codigo} registrado: ${moeda(r.valor_pago)}.`, 'ok'); depois();
      }
    }]
  });
}

// ---------- VALE DE COSTUREIROS ----------
function situacaoDesc(d) {
  if (d.situacao === 'CANCELADO') return chip('Cancelado', 'erro') + (d.cancelado_motivo ? `<div class="peq muted">${h(d.cancelado_motivo)}</div>` : '');
  if (d.situacao === 'DESCONTADO') return chip('Descontado', 'ok') + `<div class="peq muted">${h(d.fechamento_codigo || '')} · ${data(d.data_pagamento)}</div>`;
  return chip('Em aberto', 'alerta') + '<div class="peq muted">entra no próximo pagamento</div>';
}
function ligarCancelar(alvo, lista, el) {
  alvo.querySelectorAll('[data-cd]').forEach(b => b.onclick = async () => {
    const d = lista.find(x => x.id === b.dataset.cd);
    const motivo = await pedirTexto('Cancelar lançamento', `Cancelar ${d.tipo === 'VALE' ? 'o vale' : 'a linha'} de <b>${moeda(d.valor)}</b> de <b>${h(d.faccao)}</b>? Ele não será mais descontado.`, { botao: 'Cancelar lançamento', minimo: 3 });
    if (motivo && await chamar(db, 'cancelar_desconto', { p_id: d.id, p_motivo: motivo })) { toast('Lançamento cancelado.', 'ok'); render(el); }
  });
}
async function renderVales(alvo, el, cad) {
  const pode = tem('financeiro');
  let q = db.from('v_descontos').select('*').eq('tipo', 'VALE').order('data', { ascending: false }).order('criado_em', { ascending: false }).limit(500);
  if (fFac) q = q.eq('faccao_id', +fFac);
  const lista = await ler(q);
  const aberto = lista.filter(d => d.situacao === 'ABERTO').reduce((a, d) => a + Number(d.valor), 0);
  alvo.innerHTML = `
    ${pode ? `<div class="card" style="margin-bottom:12px"><h2 style="margin-top:0">Novo vale</h2>
      <div class="grade g4">
        <label class="campo">Costureiro (facção)<select id="vf">${opcoes(cad.faccoes, fFac, 'nome', 'id', 'Selecione…')}</select></label>
        <label class="campo">Data<input type="date" id="vd" value="${hojeISO()}"></label>
        <label class="campo">Valor (R$)<input type="number" id="vv" min="0.01" step="0.01"></label>
        <label class="campo">Motivo<input id="vm" placeholder="Ex.: adiantamento"></label>
      </div>
      <div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="muted peq">O vale entra como desconto no próximo pagamento deste costureiro.</span>
        <button class="btn acento" id="vsalvar">Lançar vale</button></div></div>` : ''}
    <p>Em aberto${fFac ? '' : ' (todas as facções)'}: <b style="color:var(--erro)">${moeda(aberto)}</b></p>
    <div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Costureiro</th><th class="n">Valor</th><th>Motivo</th><th>Situação</th><th>Lançado por</th><th></th></tr></thead>
      <tbody>${lista.map(d => `<tr><td>${data(d.data)}</td><td class="forte">${h(d.faccao)}</td><td class="n forte">${moeda(d.valor)}</td><td>${h(d.motivo || '')}</td>
        <td>${situacaoDesc(d)}</td><td class="peq">${h(d.criado_por_nome || '')}</td>
        <td>${pode && d.situacao === 'ABERTO' ? `<button class="btn peq perigo" data-cd="${d.id}">Cancelar</button>` : ''}</td></tr>`).join('')
        || '<tr><td colspan="7" class="vazio">Nenhum vale lançado.</td></tr>'}</tbody></table></div>`;
  alvo.querySelector('#vsalvar')?.addEventListener('click', async () => {
    const f = +alvo.querySelector('#vf').value, v = +alvo.querySelector('#vv').value, mt = alvo.querySelector('#vm').value.trim();
    if (!f) return toast('Escolha o costureiro.', 'erro');
    if (!(v > 0)) return toast('Informe o valor.', 'erro');
    if (!mt) return toast('Informe o motivo.', 'erro');
    if (await chamar(db, 'lancar_vale', { p_faccao_id: f, p_data: alvo.querySelector('#vd').value, p_valor: v, p_motivo: mt })) { toast('Vale lançado.', 'ok'); render(el); }
  });
  ligarCancelar(alvo, lista, el);
}

// ---------- LINHAS ----------
async function renderLinhas(alvo, el, cad) {
  const pode = tem('financeiro');
  let q = db.from('v_descontos').select('*').eq('tipo', 'LINHA').order('data', { ascending: false }).order('criado_em', { ascending: false }).limit(500);
  if (fFac) q = q.eq('faccao_id', +fFac);
  const [lista, tabela, estLinhas] = await Promise.all([ler(q), ler(db.from('linhas_tabela').select('*').order('tipo').order('cor')),
    pode ? ler(db.from('v_insumos').select('id,nome,cor,descricao,saldo,unidade').eq('tipo', 'LINHA').eq('ativo', true).order('nome').order('cor')) : []]);
  const ativas = tabela.filter(t => t.ativo);
  // Sugere a linha do estoque pela linha da tabela + cor (RETA → RETA; FIO … → FIO DE OVERLOQUE). Tolera BRANCO/BRANCA, acentos e letras repetidas.
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.)\1+/g, '$1').replace(/[AO]$/, '');
  const sugerir = (t, cor) => {
    if (!t) return null;
    const ehFio = /^FIO/i.test(t.tipo);
    const c = norm(t.cor === 'TODOS' ? cor : t.cor);
    const ok = estLinhas.filter(i => (ehFio ? /FIO|OVERLOQUE/i.test(i.nome) : norm(i.nome) === norm(t.tipo)) && c && norm(i.cor) === c);
    return ok.length === 1 ? ok[0] : null;
  };
  const fmtSaldo = (i) => `${num(i.saldo, i.saldo % 1 ? 2 : 0)} ${i.unidade || ''}`.trim();
  const nomeLinha = (t) => `${t.tipo} — ${t.cor === 'TODOS' ? 'todas as cores' : t.cor} — ${moeda(t.preco)}`;
  const aberto = lista.filter(d => d.situacao === 'ABERTO').reduce((a, d) => a + Number(d.valor), 0);
  alvo.innerHTML = `
    ${pode ? `<div class="card" style="margin-bottom:12px"><h2 style="margin-top:0">Lançar linha</h2>
      <div class="grade g4">
        <label class="campo">Costureiro (facção)<select id="lf">${opcoes(cad.faccoes, fFac, 'nome', 'id', 'Selecione…')}</select></label>
        <label class="campo">Data<input type="date" id="ld" value="${hojeISO()}"></label>
        <label class="campo">Linha<select id="ll"><option value="">Selecione…</option>${ativas.map(t => `<option value="${t.id}">${h(nomeLinha(t))}</option>`).join('')}</select></label>
        <label class="campo">Quantidade<input type="number" id="lq" min="1" step="1" value="1"></label>
        <label class="campo" id="lcor-box" style="display:none">Cor<input id="lc" placeholder="Ex.: AZUL"></label>
        <label class="campo">Observação (opcional)<input id="lo"></label>
        <label class="campo">Baixar do estoque<select id="li"><option value="">Não baixar do estoque</option>${estLinhas.map(i => `<option value="${i.id}">${h(i.descricao)} — saldo ${h(fmtSaldo(i))}</option>`).join('')}</select></label>
      </div>
      <p class="peq" id="li-aviso" style="margin:6px 0 0"></p>
      <div style="margin-top:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span id="ltot" class="forte"></span><button class="btn acento" id="lsalvar">Lançar linha</button></div>
      <p class="muted peq" style="margin:6px 0 0">O valor vem da tabela de preços e entra como desconto, discriminado, no próximo pagamento do costureiro. Se escolher a linha do estoque, a quantidade sai do Estoque de insumos; cancelar o lançamento devolve ao estoque.</p></div>` : ''}
    <p>Em aberto${fFac ? '' : ' (todas as facções)'}: <b style="color:var(--erro)">${moeda(aberto)}</b></p>
    <div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Costureiro</th><th>Linha</th><th>Cor</th><th class="n">Qtd.</th><th class="n">Preço</th><th class="n">Valor</th><th>Estoque</th><th>Situação</th><th>Lançado por</th><th></th></tr></thead>
      <tbody>${lista.map(d => `<tr><td>${data(d.data)}</td><td class="forte">${h(d.faccao)}</td><td>${h(d.linha)}${d.motivo ? `<div class="peq muted">${h(d.motivo)}</div>` : ''}</td><td>${h(d.cor || '')}</td>
        <td class="n">${num(d.qtd, d.qtd % 1 ? 2 : 0)}</td><td class="n">${moeda(d.preco_unit)}</td><td class="n forte">${moeda(d.valor)}</td>
        <td class="peq">${d.estoque_insumo ? `Baixado: ${h(d.estoque_insumo)}` : '<span class="muted">—</span>'}</td>
        <td>${situacaoDesc(d)}</td><td class="peq">${h(d.criado_por_nome || '')}</td>
        <td>${pode && d.situacao === 'ABERTO' ? `<button class="btn peq perigo" data-cd="${d.id}">Cancelar</button>` : ''}</td></tr>`).join('')
        || '<tr><td colspan="11" class="vazio">Nenhuma linha lançada.</td></tr>'}</tbody></table></div>

    <h2 style="margin-top:18px">Tabela de preço — linhas</h2>
    <div class="tabela-wrap"><table style="max-width:640px"><thead><tr><th>Linha</th><th>Cor</th><th class="n">Preço</th><th>Situação</th>${pode ? '<th></th>' : ''}</tr></thead>
      <tbody>${tabela.map(t => `<tr><td class="forte">${h(t.tipo)}</td><td>${h(t.cor)}</td><td class="n">${moeda(t.preco)}</td><td>${t.ativo ? chip('Ativa', 'ok') : chip('Inativa')}</td>
        ${pode ? `<td><button class="btn peq" data-tp="${t.id}">Editar</button></td>` : ''}</tr>`).join('')}</tbody></table></div>
    ${pode ? '<button class="btn peq" id="tnova" style="margin-top:8px">+ Nova linha na tabela</button>' : ''}`;

  const atTot = () => {
    const t = ativas.find(x => String(x.id) === alvo.querySelector('#ll')?.value);
    const box = alvo.querySelector('#lcor-box'); if (box) box.style.display = t && t.cor === 'TODOS' ? '' : 'none';
    const qv = +alvo.querySelector('#lq')?.value || 0;
    if (alvo.querySelector('#ltot')) alvo.querySelector('#ltot').textContent = t ? `Valor: ${moeda(Math.round(qv * t.preco * 100) / 100)}` : '';
  };
  const avisoEst = () => {
    const av = alvo.querySelector('#li-aviso'); if (!av) return;
    const t = ativas.find(x => String(x.id) === alvo.querySelector('#ll').value);
    const i = estLinhas.find(x => String(x.id) === alvo.querySelector('#li').value);
    const qv = +alvo.querySelector('#lq').value || 0;
    if (i) { av.style.color = qv > Number(i.saldo) ? 'var(--erro)' : ''; av.innerHTML = qv > Number(i.saldo) ? `⚠️ Saldo de <b>${h(i.descricao)}</b> é ${h(fmtSaldo(i))}: lance a entrada no Estoque ou escolha "Não baixar do estoque".` : `Sai do estoque: <b>${num(qv)} × ${h(i.descricao)}</b> (saldo ${h(fmtSaldo(i))}).`; }
    else { av.style.color = ''; av.innerHTML = t ? '<span class="muted">Não vai baixar do estoque.</span>' : ''; }
  };
  const sugerirEst = () => {
    const sel = alvo.querySelector('#li'); if (!sel) return;
    const t = ativas.find(x => String(x.id) === alvo.querySelector('#ll').value);
    const s = sugerir(t, alvo.querySelector('#lc')?.value);
    sel.value = s ? String(s.id) : ''; avisoEst();
  };
  alvo.querySelector('#ll')?.addEventListener('change', () => { atTot(); sugerirEst(); });
  alvo.querySelector('#lc')?.addEventListener('input', sugerirEst);
  alvo.querySelector('#li')?.addEventListener('change', avisoEst);
  alvo.querySelector('#lq')?.addEventListener('input', () => { atTot(); avisoEst(); }); atTot();
  alvo.querySelector('#lsalvar')?.addEventListener('click', async () => {
    const f = +alvo.querySelector('#lf').value, l = +alvo.querySelector('#ll').value, qv = +alvo.querySelector('#lq').value;
    if (!f) return toast('Escolha o costureiro.', 'erro');
    if (!l) return toast('Escolha a linha.', 'erro');
    if (!(qv > 0)) return toast('Informe a quantidade.', 'erro');
    if (await chamar(db, 'lancar_linha', { p_faccao_id: f, p_data: alvo.querySelector('#ld').value, p_linha_id: l, p_qtd: qv,
      p_cor: alvo.querySelector('#lc').value || null, p_obs: alvo.querySelector('#lo').value || null,
      p_insumo_id: +alvo.querySelector('#li').value || null })) { toast(alvo.querySelector('#li').value ? 'Linha lançada e baixada do estoque.' : 'Linha lançada.', 'ok'); render(el); }
  });
  ligarCancelar(alvo, lista, el);
  const editar = (t) => modal({
    titulo: t ? 'Editar linha da tabela' : 'Nova linha na tabela',
    corpo: `<div class="grade g2">
      <label class="campo">Linha<input id="tt" value="${h(t?.tipo || '')}" placeholder="Ex.: FIO 500G"></label>
      <label class="campo">Cor (TODOS = qualquer cor)<input id="tc" value="${h(t?.cor || 'TODOS')}"></label>
      <label class="campo">Preço (R$)<input type="number" id="tpz" min="0" step="0.01" value="${t ? t.preco : ''}"></label>
      <label class="campo">Situação<select id="ta"><option value="1" ${!t || t.ativo ? 'selected' : ''}>Ativa</option><option value="0" ${t && !t.ativo ? 'selected' : ''}>Inativa</option></select></label></div>
      <p class="muted peq">Mudar o preço vale para os próximos lançamentos; os já lançados ficam com o preço da época.</p>`,
    botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'pri', acao: async (m) => {
      const r = await chamar(db, 'salvar_linha_preco', { p_id: t?.id || null, p_tipo: m.querySelector('#tt').value, p_cor: m.querySelector('#tc').value,
        p_preco: +m.querySelector('#tpz').value, p_ativo: m.querySelector('#ta').value === '1' });
      if (!r) return false; toast('Tabela atualizada.', 'ok'); render(el);
    } }]
  });
  alvo.querySelectorAll('[data-tp]').forEach(b => b.onclick = () => editar(tabela.find(t => String(t.id) === b.dataset.tp)));
  alvo.querySelector('#tnova')?.addEventListener('click', () => editar(null));
}

async function renderIgnorados(alvo, el) {
  let q = db.from('v_retornos').select('*').eq('situacao', 'IGNORADO').order('ignorado_em', { ascending: false }).limit(500);
  if (fFac) q = q.eq('faccao_id', +fFac);
  const rets = await ler(q);
  const pode = tem('financeiro');
  alvo.innerHTML = `<div class="tabela-wrap"><table><thead><tr><th>Ignorada em</th><th>Por</th><th>Facção</th><th>Lote</th><th>Produto</th><th>Cor/Grade</th><th class="n">Retornadas</th><th class="n">Valor</th><th>Motivo</th><th></th></tr></thead>
    <tbody>${rets.map(r => `<tr><td>${data(r.ignorado_em)}</td><td>${h(r.ignorado_por || '')}</td><td>${h(r.faccao)}</td><td>${h(r.lote)}</td><td>${h(r.produto)}</td>
      <td>${h(r.cor || '')} / ${h(r.tamanho || '')}</td><td class="n">${r.ret_cima + r.ret_baixo}</td><td class="n">${moeda(r.valor_a_pagar)}</td><td>${h(r.ignorado_motivo || '')}</td>
      <td>${pode ? `<button class="btn peq" data-des="${r.id}">Desfazer</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="10" class="vazio">Nenhuma linha ignorada.</td></tr>'}</tbody></table></div>`;
  alvo.querySelectorAll('[data-des]').forEach(b => b.onclick = async () => {
    if (await confirmar('Desfazer', 'A linha volta para o fechamento em aberto. Confirma?') && await chamar(db, 'desfazer_ignorar_retorno', { p_retorno_id: b.dataset.des })) { toast('Linha voltou para em aberto.', 'ok'); render(el); }
  });
}

async function renderPagos(alvo, el) {
  let q = db.from('v_fechamentos').select('*').order('criado_em', { ascending: false }).limit(300);
  if (fFac) q = q.eq('faccao_id', +fFac);
  const pg = await ler(q);
  alvo.innerHTML = `<div class="tabela-wrap"><table><thead><tr><th>Código</th><th>Pagamento</th><th>Facção</th><th class="n">Itens</th><th class="n">Bruto</th><th class="n">Desconto</th><th class="n">Pago</th><th>Responsável</th><th>Comprovante</th><th></th></tr></thead>
    <tbody>${pg.map(p => `<tr><td class="forte">${h(p.codigo)}</td><td>${data(p.data_pagamento)}</td><td>${h(p.faccao)}</td><td class="n">${p.itens}</td>
      <td class="n">${moeda(p.valor_bruto)}</td><td class="n">${moeda(p.desconto)}</td><td class="n forte">${moeda(p.valor_pago)}</td><td>${h(p.responsavel)}</td>
      <td>${p.comprovante_url ? `<a href="${h(p.comprovante_url)}" target="_blank" rel="noopener">abrir</a>` : ''}</td>
      <td><div class="acoes"><button class="btn peq" data-det="${p.id}">Detalhes</button>${tem('financeiro') ? `<button class="btn peq perigo" data-est="${p.id}">↩ Estornar</button>` : ''}</div></td></tr>`).join('') || '<tr><td colspan="10" class="vazio">Nenhum pagamento.</td></tr>'}</tbody></table></div>`;
  alvo.querySelectorAll('[data-det]').forEach(b => b.onclick = () => detalhes(pg.find(p => p.id === b.dataset.det)));
  alvo.querySelectorAll('[data-est]').forEach(b => b.onclick = async () => {
    const p = pg.find(x => x.id === b.dataset.est);
    const motivo = await pedirTexto(`Estornar pagamento ${p.codigo}`, `Estornar o pagamento de <b>${moeda(p.valor_pago)}</b> para <b>${h(p.faccao)}</b>? Os retornos voltam para "Em aberto" e os vales/linhas descontados voltam a ficar em aberto.`, { botao: 'Estornar', minimo: 5 });
    if (motivo && await chamar(db, 'estornar_fechamento', { p_fechamento_id: p.id, p_motivo: motivo })) { toast('Pagamento estornado.', 'ok'); render(el); }
  });
}

async function detalhes(p) {
  const [rets, descs] = await Promise.all([
    ler(db.from('v_retornos').select('*').eq('fechamento_id', p.id)),
    ler(db.from('v_descontos').select('*').eq('fechamento_id', p.id).order('tipo').order('data')),
  ]);
  const vales = descs.filter(d => d.tipo === 'VALE'), linhas = descs.filter(d => d.tipo === 'LINHA');
  modal({
    titulo: `${p.codigo} — ${p.faccao}`, largo: true,
    corpo: `<p>Pago em ${data(p.data_pagamento)} por ${h(p.responsavel)} · bruto ${moeda(p.valor_bruto)}${Number(p.desconto_vales) ? ` · vales ${moeda(p.desconto_vales)}` : ''}${Number(p.desconto_linhas) ? ` · linhas ${moeda(p.desconto_linhas)}` : ''}${Number(p.desconto_manual) ? ` · outro desconto ${moeda(p.desconto_manual)}` : ''} · <b>pago ${moeda(p.valor_pago)}</b></p>
      ${p.obs ? `<p>Obs.: ${h(p.obs)}</p>` : ''}
      <div class="tabela-wrap"><table><thead><tr><th>Lote</th><th>Produto</th><th>Cor/Grade</th><th class="n">Retornadas</th><th class="n">Defeito</th><th class="n">Conserto</th><th class="n">Bruto</th><th class="n">Pago</th></tr></thead>
      <tbody>${rets.map(r => `<tr><td>${h(r.lote)}</td><td>${h(r.produto)}</td><td>${h(r.cor || '')} / ${h(r.tamanho || '')}</td><td class="n">${r.ret_cima + r.ret_baixo}</td>
        <td class="n">${r.def_cima + r.def_baixo}</td><td class="n">${r.cons_cima + r.cons_baixo}</td><td class="n">${moeda(r.valor_a_pagar)}</td><td class="n">${moeda(r.valor_pago)}</td></tr>`).join('')}</tbody></table></div>
      ${vales.length ? `<h3 style="margin:14px 0 6px">Vales descontados — ${moeda(p.desconto_vales)}</h3>
        <div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Costureiro</th><th>Motivo</th><th class="n">Valor</th></tr></thead>
        <tbody>${vales.map(d => `<tr><td>${data(d.data)}</td><td>${h(d.faccao)}</td><td>${h(d.motivo || '')}</td><td class="n">${moeda(d.valor)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${linhas.length ? `<h3 style="margin:14px 0 6px">Linhas descontadas — ${moeda(p.desconto_linhas)}</h3>
        <div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Costureiro</th><th>Linha</th><th>Cor</th><th class="n">Qtd.</th><th class="n">Preço</th><th class="n">Valor</th></tr></thead>
        <tbody>${linhas.map(d => `<tr><td>${data(d.data)}</td><td>${h(d.faccao)}</td><td>${h(d.linha)}</td><td>${h(d.cor || '')}</td><td class="n">${num(d.qtd, d.qtd % 1 ? 2 : 0)}</td><td class="n">${moeda(d.preco_unit)}</td><td class="n">${moeda(d.valor)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${Number(p.desconto_manual) ? `<p style="margin-top:10px">Outro desconto: <b>${moeda(p.desconto_manual)}</b>${p.obs ? ` — ${h(p.obs)}` : ''}</p>` : ''}`,
    botoes: [{ texto: 'Fechar' }]
  });
}
