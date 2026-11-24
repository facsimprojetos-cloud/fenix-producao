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
    </div>
    <div class="filtros"><label class="campo">Facção<select id="ff">${opcoes(cad.faccoes, fFac, 'nome', 'id', aba === 'abertos' ? 'Todas as facções' : 'Todas')}</select></label></div>
    <div id="alvo"></div>`;
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; marcados.clear(); render(el); });
  el.querySelector('#ff').onchange = (e) => { fFac = e.target.value; marcados.clear(); render(el); };
  const alvo = el.querySelector('#alvo');
  if (aba === 'pagos') return renderPagos(alvo, el);
  if (aba === 'ignorados') return renderIgnorados(alvo, el);

  // ---------- EM ABERTO ----------
  const todos = await ler(db.from('v_retornos').select('*').in('situacao', ['ABERTO', 'SEM VALOR', 'REVISAR']).order('data_retorno'));
  const porFac = new Map();
  todos.forEach(r => {
    if (!porFac.has(r.faccao_id)) porFac.set(r.faccao_id, { nome: r.faccao, n: 0, v: 0 });
    const x = porFac.get(r.faccao_id); x.n++; if (r.situacao === 'ABERTO') x.v += Number(r.valor_a_pagar);
  });
  const cards = `<div class="lista-cards">${[...porFac.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome, 'pt-BR')).map(([id, x]) =>
    `<div class="item ${String(id) === fFac ? 'sel' : ''}" data-fac="${id}" style="cursor:pointer;${String(id) === fFac ? 'border:2px solid var(--acento)' : ''}">
      <div class="tit">${h(x.nome)}</div><div style="font-size:1.3rem;font-weight:900;margin:4px 0">${moeda(x.v)}</div>
      <div class="det">${x.n} retorno(s) em aberto</div></div>`).join('') || '<div class="vazio">Nada em aberto.</div>'}</div>`;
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
      <button class="btn acento" id="pagar" ${marcados.size ? '' : 'disabled'}>Registrar pagamento</button></div>` : ''}`;

  alvo.querySelectorAll('[data-fac]').forEach(b => b.onclick = () => { fFac = b.dataset.fac === fFac ? '' : b.dataset.fac; marcados.clear(); render(el); });
  const atualizar = () => {
    if (!alvo.querySelector('#qs')) return;
    alvo.querySelector('#qs').textContent = marcados.size; alvo.querySelector('#ts').textContent = moeda(total());
    alvo.querySelector('#pagar').disabled = !marcados.size;
  };
  alvo.querySelectorAll('[data-m]').forEach(cb => cb.onchange = () => { cb.checked ? marcados.add(cb.dataset.m) : marcados.delete(cb.dataset.m); atualizar(); });
  alvo.querySelector('[data-todos]')?.addEventListener('change', (t) => {
    alvo.querySelectorAll('[data-m]:not(:disabled)').forEach(cb => { cb.checked = t.target.checked; cb.checked ? marcados.add(cb.dataset.m) : marcados.delete(cb.dataset.m); });
    atualizar();
  });
  alvo.querySelectorAll('[data-ign]').forEach(b => b.onclick = () => ignorar(rets.find(r => r.id === b.dataset.ign), () => render(el)));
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

function pagar(rets, faccaoId, faccao, depois) {
  const bruto = rets.reduce((a, r) => a + Number(r.valor_a_pagar), 0);
  const comAviso = rets.filter(r => alertas(r).length || r.variacao_paga);
  const tk = token();
  modal({
    titulo: `Pagamento — ${faccao}`,
    corpo: `<p>${rets.length} retorno(s) · valor bruto <b>${moeda(bruto)}</b></p>
      ${comAviso.length ? `<div class="aviso-box"><b>${comAviso.length} lote(s) com aviso:</b><br>${comAviso.map(r => `${h(r.lote)} ${h(r.cor || '')}/${h(r.tamanho || '')}: ${h([r.variacao_paga ? 'variação já paga' : '', ...alertas(r)].filter(Boolean).join(' · '))}`).join('<br>')}
        <label style="display:flex;gap:8px;align-items:center;margin-top:8px;color:inherit"><input type="checkbox" id="ack" style="width:auto"> Conferi as diferenças e os avisos dos lotes selecionados e confirmo o pagamento.</label></div>` : ''}
      <div class="grade g2">
        <label class="campo">Data do pagamento<input type="date" id="dp" value="${hojeISO()}"></label>
        <label class="campo">Desconto (R$)<input type="number" id="ds" min="0" step="0.01" value="0"></label>
        <label class="campo">Responsável<input id="rs" value="${h(ctx.nome)}"></label>
        <label class="campo">Link do comprovante (opcional)<input id="cp" placeholder="https://…"></label>
      </div>
      <label class="campo" style="margin-top:8px">Observação / motivo do desconto<input id="ob"></label>
      <div class="ok-box" id="liq" style="margin-top:10px"></div>`,
    aoAbrir: (m) => { const at = () => { m.querySelector('#liq').innerHTML = `Valor a pagar: <b>${moeda(bruto - (+m.querySelector('#ds').value || 0))}</b>`; }; m.addEventListener('input', at); at(); },
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Confirmar pagamento', classe: 'pri', acao: async (m) => {
        const ds = +m.querySelector('#ds').value || 0, liq = Math.round((bruto - ds) * 100) / 100;
        if (ds < 0 || ds > bruto) { toast('Desconto inválido.', 'erro'); return false; }
        if (comAviso.length && !m.querySelector('#ack').checked) { toast('Marque a confirmação das diferenças e avisos.', 'erro'); return false; }
        if (!m.querySelector('#rs').value.trim()) { toast('Informe o responsável.', 'erro'); return false; }
        if (!await confirmar('Confirmar pagamento', `Registrar pagamento de <b>${moeda(liq)}</b> para <b>${h(faccao)}</b>? O pagamento será registrado uma única vez.`)) return false;
        const r = await chamar(db, 'registrar_fechamento', {
          p_faccao_id: faccaoId, p_retorno_ids: rets.map(x => x.id), p_conserto_ids: [],
          p_data_pagamento: m.querySelector('#dp').value, p_desconto: ds, p_responsavel: m.querySelector('#rs').value,
          p_token: tk, p_valor_pago_esperado: liq, p_obs: m.querySelector('#ob').value || null, p_comprovante_url: m.querySelector('#cp').value || null });
        if (!r) return false;
        toast(`Pagamento ${r.codigo} registrado: ${moeda(r.valor_pago)}.`, 'ok'); depois();
      }
    }]
  });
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
    const motivo = await pedirTexto(`Estornar pagamento ${p.codigo}`, `Estornar o pagamento de <b>${moeda(p.valor_pago)}</b> para <b>${h(p.faccao)}</b>? Os retornos voltam para "Em aberto".`, { botao: 'Estornar', minimo: 5 });
    if (motivo && await chamar(db, 'estornar_fechamento', { p_fechamento_id: p.id, p_motivo: motivo })) { toast('Pagamento estornado.', 'ok'); render(el); }
  });
}

async function detalhes(p) {
  const rets = await ler(db.from('v_retornos').select('*').eq('fechamento_id', p.id));
  modal({
    titulo: `${p.codigo} — ${p.faccao}`, largo: true,
    corpo: `<p>Pago em ${data(p.data_pagamento)} por ${h(p.responsavel)} · bruto ${moeda(p.valor_bruto)} · desconto ${moeda(p.desconto)} · <b>pago ${moeda(p.valor_pago)}</b></p>
      ${p.obs ? `<p>Obs.: ${h(p.obs)}</p>` : ''}
      <div class="tabela-wrap"><table><thead><tr><th>Lote</th><th>Produto</th><th>Cor/Grade</th><th class="n">Retornadas</th><th class="n">Defeito</th><th class="n">Conserto</th><th class="n">Bruto</th><th class="n">Pago</th></tr></thead>
      <tbody>${rets.map(r => `<tr><td>${h(r.lote)}</td><td>${h(r.produto)}</td><td>${h(r.cor || '')} / ${h(r.tamanho || '')}</td><td class="n">${r.ret_cima + r.ret_baixo}</td>
        <td class="n">${r.def_cima + r.def_baixo}</td><td class="n">${r.cons_cima + r.cons_baixo}</td><td class="n">${moeda(r.valor_a_pagar)}</td><td class="n">${moeda(r.valor_pago)}</td></tr>`).join('')}</tbody></table></div>`,
    botoes: [{ texto: 'Fechar' }]
  });
}
