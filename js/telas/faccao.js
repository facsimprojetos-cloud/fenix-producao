import { db, tem } from '../app.js';
import { h, num, moeda, data, chip, modal, chamar, ler, cadastros, opcoes, toast, hojeISO, confirmar, pedirTexto } from '../util.js';

let aba = 'aberto';
let fFac = '', fAtraso = '', busca = '', fProd = '', fCor = '', fTam = '';

// Lista de valores distintos (ordenados) para os filtros
const distintos = (lista, k) => [...new Set(lista.map(x => x[k]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { numeric: true }));
const sel = (id, rotulo, valores, atual) => `<label class="campo">${rotulo}<select id="${id}"><option value="">Todos</option>
  ${valores.map(v => `<option ${v === atual ? 'selected' : ''}>${h(v)}</option>`).join('')}</select></label>`;

export async function render(el) {
  const pode = tem('faccao');
  const sup = tem('supervisor');
  const cad = await cadastros(db);
  let lista, chegados = [];
  if (aba === 'conferir') {
    [lista, chegados] = await Promise.all([
      ler(db.from('v_retornos').select('*').is('data_conferencia', null).not('situacao', 'in', '(PAGO,IGNORADO)').order('data_retorno')),
      // envios marcados como "Chegou" que ainda não tiveram o retorno lançado
      ler(db.from('v_envios').select('*').not('chegou_em', 'is', null).is('data_retorno', null).order('chegou_em'))]);
  } else {
    let q = db.from('v_envios').select('*').order('previsao').limit(500);
    q = aba === 'aberto' ? q.is('data_retorno', null) : q.not('data_retorno', 'is', null).order('data_retorno', { ascending: false });
    lista = await ler(q);
  }
  // consertos por envio
  const consertos = new Map();
  if (aba !== 'conferir') (await ler(db.from('v_envios_consertos').select('*'))).forEach(c => consertos.set(c.envio_id, c));
  lista.forEach(x => { const c = consertos.get(x.id); x.em_conserto = c?.em_conserto || 0; x.conserto_recebido = c?.conserto_recebido || 0; });
  const filtro = (x) => (!fFac || String(x.faccao_id) === fFac) && (!fAtraso || x.atraso === fAtraso)
    && (!fProd || x.produto === fProd) && (!fCor || x.cor === fCor) && (!fTam || x.tamanho === fTam)
    && (!busca || [x.lote, x.sublote, x.produto, x.cor, x.faccao, x.obs_remessa].join(' ').toLowerCase().includes(busca.toLowerCase()));
  const filtrada = lista.filter(filtro);
  const chegadosF = chegados.filter(filtro);
  // opções de cor/tamanho seguem o produto escolhido
  const baseOpcoes = [...lista, ...chegados].filter(x => !fProd || x.produto === fProd);

  el.innerHTML = `
    <div class="cab"><div><h1>Gestão de Facção</h1><p>Acompanhe o que está nas facções, registre retornos e confira.</p></div></div>
    <div class="abas">
      <button data-a="aberto" class="${aba === 'aberto' ? 'ativo' : ''}">Em aberto</button>
      <button data-a="conferir" class="${aba === 'conferir' ? 'ativo' : ''}">Retornos a conferir${aba === 'conferir' && chegados.length + lista.length ? ` (${chegados.length + lista.length})` : ''}</button>
      <button data-a="retornados" class="${aba === 'retornados' ? 'ativo' : ''}">Retornados</button>
    </div>
    <div class="filtros">
      <label class="campo">Facção<select id="ff">${opcoes(cad.faccoes, fFac, 'nome', 'id', 'Todas')}</select></label>
      ${aba !== 'conferir' ? `<label class="campo">Prazo<select id="fa"><option value="">Todos</option>
        ${(aba === 'aberto' ? ['Atrasado', 'No Prazo'] : ['Entregue no prazo', 'Entregue com atraso']).map(s => `<option ${fAtraso === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>` : ''}
      ${sel('fp', 'Produto', distintos([...lista, ...chegados], 'produto'), fProd)}
      ${sel('fc', 'Cor', distintos(baseOpcoes, 'cor'), fCor)}
      ${sel('ft', 'Tamanho', distintos(baseOpcoes, 'tamanho'), fTam)}
      <label class="campo">Lote / sublote<input id="fb" value="${h(busca)}" placeholder="Buscar lote…"></label>
      ${fFac || fAtraso || fProd || fCor || fTam || busca ? '<button class="btn peq" id="limpar">Limpar filtros</button>' : ''}
    </div>
    ${aba !== 'conferir' ? `<p class="muted peq" style="margin-top:-4px">${num(filtrada.length)} envio(s) · ${num(filtrada.reduce((a, e) => a + (e.saldo || 0), 0))} peças pendentes · ${num(filtrada.reduce((a, e) => a + e.qtd, 0))} enviadas</p>` : ''}
    <div id="lista"></div>`;
  el.querySelector('#fp').onchange = (e) => { fProd = e.target.value; fCor = ''; fTam = ''; render(el); };
  el.querySelector('#fc').onchange = (e) => { fCor = e.target.value; render(el); };
  el.querySelector('#ft').onchange = (e) => { fTam = e.target.value; render(el); };
  el.querySelector('#limpar')?.addEventListener('click', () => { fFac = fAtraso = busca = fProd = fCor = fTam = ''; render(el); });
  el.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { aba = b.dataset.a; fAtraso = ''; render(el); });
  el.querySelector('#ff').onchange = (e) => { fFac = e.target.value; render(el); };
  el.querySelector('#fa')?.addEventListener('change', (e) => { fAtraso = e.target.value; render(el); });
  el.querySelector('#fb').onchange = (e) => { busca = e.target.value; render(el); };
  const alvo = el.querySelector('#lista');

  if (aba === 'conferir') {
    const cardChegou = (e) => `<div class="item">
      <div class="linha1"><div><div class="tit">${h(e.faccao)}</div><div class="det">${h(e.produto)} · ${h(e.cor || '')} · ${h(e.tamanho || '')}</div>
        <div class="det">Lote ${h(e.lote)} · Sublote ${h(e.sublote)} · Romaneio nº ${h(e.remessa_numero)}</div></div>${chip('Chegou', 'info')}</div>
      ${obsBox(e.obs_remessa)}
      <div class="det" style="margin-top:8px">Enviado <b>${num(e.qtd)}</b> · pendente <b>${num(e.saldo)}</b> · chegou ${data(e.chegou_em)}${e.chegou_por ? ` (${h(e.chegou_por)})` : ''}</div>
      <div class="det">Falta contar e lançar as quantidades.</div>
      <div class="acoes" style="margin-top:10px">${pode ? `<button class="btn pri peq" data-confch="${e.id}">Conferir</button><button class="btn peq" data-desch="${e.id}">Desfazer chegada</button>` : ''}</div>
    </div>`;
    alvo.innerHTML = `<div class="lista-cards">${chegadosF.map(cardChegou).join('')}${filtrada.map(r => `<div class="item">
      <div class="linha1"><div><div class="tit">${h(r.faccao)}</div><div class="det">${h(r.produto)} · ${h(r.cor || '')} · ${h(r.tamanho || '')}</div><div class="det">Lote ${h(r.lote)} · retorno ${data(r.data_retorno)}</div></div>${chip('A conferir', 'alerta')}</div>
      ${obsBox(r.obs_remessa)}
      <div class="det" style="margin-top:8px">Cima: <b>${r.ret_cima}</b> (def. ${r.def_cima}, cons. ${r.cons_cima}) · Baixo: <b>${r.ret_baixo}</b> (def. ${r.def_baixo}, cons. ${r.cons_baixo})</div>
      <div class="det">Valor calculado: <b>${moeda(r.valor_a_pagar)}</b></div>
      ${r.conserto_qtd ? `<div class="det">Conserto: ${chip(`${r.conserto_qtd} ${r.conserto_status === 'Em conserto' ? 'em conserto' : 'recebido(s)'}`, r.conserto_status === 'Em conserto' ? 'alerta' : 'ok')}</div>` : ''}
      <div class="acoes" style="margin-top:10px">${pode ? `<button class="btn pri peq" data-conf="${r.id}">Conferir</button>` : ''}
        ${sup ? `<button class="btn peq perigo" data-exret="${r.id}">🗑 Excluir</button>` : ''}</div>
    </div>`).join('')}${chegadosF.length + filtrada.length ? '' : '<div class="vazio">Nenhum retorno aguardando conferência.</div>'}</div>`;
    alvo.querySelectorAll('[data-confch]').forEach(b => b.onclick = () => formRetorno(chegadosF.find(e => e.id === b.dataset.confch), null, () => render(el)));
    alvo.querySelectorAll('[data-desch]').forEach(b => b.onclick = () => desfazerChegada(chegadosF.find(e => e.id === b.dataset.desch), () => render(el)));
    alvo.querySelectorAll('[data-conf]').forEach(b => b.onclick = () => formRetorno(null, filtrada.find(r => r.id === b.dataset.conf), () => render(el)));
    alvo.querySelectorAll('[data-exret]').forEach(b => b.onclick = () => excluirRetorno(filtrada.find(r => r.id === b.dataset.exret), () => render(el)));
    return;
  }

  const grupos = new Map();
  filtrada.forEach(e => { if (!grupos.has(e.faccao)) grupos.set(e.faccao, []); grupos.get(e.faccao).push(e); });
  alvo.innerHTML = [...grupos.entries()].map(([fac, itens]) => `
    <h2 style="margin-top:14px">${h(fac)} <span class="muted peq">${num(itens.reduce((a, e) => a + e.saldo, 0))} peças pendentes · ${itens.length} envio(s)</span></h2>
    <div class="lista-cards">${itens.map(e => cartao(e, pode, sup)).join('')}</div>`).join('') || '<div class="vazio">Nenhum envio.</div>';

  alvo.querySelectorAll('[data-acao]').forEach(b => b.onclick = async () => {
    const e = filtrada.find(x => x.id === b.dataset.id);
    if (b.dataset.acao === 'retorno') formRetorno(e, null, () => render(el));
    if (b.dataset.acao === 'chegou') {
      if (await confirmar('Chegou', `Marcar que chegou o <b>${h(e.produto)}</b> ${h(e.cor || '')} / ${h(e.tamanho || '')} (lote ${h(e.lote)}) de <b>${h(e.faccao)}</b>?${e.obs_remessa ? `<br>Observação: <b>${h(e.obs_remessa)}</b>` : ''}<br><br>Ele vai para <b>Retornos a conferir</b>, onde você lança as quantidades depois de contar.`, 'Chegou'))
        if (await chamar(db, 'marcar_chegada', { p_envio_id: e.id, p_data: null })) { toast('Marcado como chegou. Está em Retornos a conferir.', 'ok'); render(el); }
    }
    if (b.dataset.acao === 'deschegou') desfazerChegada(e, () => render(el));
    if (b.dataset.acao === 'finalizar') finalizar(e, () => render(el));
    if (b.dataset.acao === 'ocorrencia') {
      const t = prompt('Ocorrência:', e.ocorrencia || ''); if (t === null) return;
      if (await chamar(db, 'registrar_ocorrencia', { p_envio_id: e.id, p_texto: t || null })) { toast('Ocorrência registrada.', 'ok'); render(el); }
    }
    if (b.dataset.acao === 'historico') historico(e, () => render(el));
    if (b.dataset.acao === 'editar') editarEnvio(e, () => render(el));
    if (b.dataset.acao === 'excluir') {
      const motivo = await pedirTexto('Excluir envio', `Excluir o envio de <b>${num(e.qtd)}</b> peças de <b>${h(e.produto)}</b> para <b>${h(e.faccao)}</b>? As peças voltam para o saldo do sublote ${h(e.sublote)}.`, { botao: 'Excluir envio' });
      if (motivo && await chamar(db, 'excluir_envio', { p_envio_id: e.id, p_motivo: motivo })) { toast('Envio excluído.', 'ok'); render(el); }
    }
    if (b.dataset.acao === 'reabrir') {
      if (await confirmar('Reabrir envio', `Reabrir o envio de <b>${h(e.produto)}</b> (${h(e.faccao)})? Ele volta para "Em aberto".`, 'Reabrir'))
        if (await chamar(db, 'reabrir_envio', { p_envio_id: e.id })) { toast('Envio reaberto.', 'ok'); render(el); }
    }
  });
}

const obsBox = (t) => t ? `<div class="det" style="margin-top:6px;padding:4px 8px;border:2px solid var(--pri, #173f78);border-radius:6px;font-weight:800">📝 ${h(t)}</div>` : '';

async function desfazerChegada(e, depois) {
  if (!e) return;
  if (await confirmar('Desfazer chegada', `Tirar a marca de "chegou" do <b>${h(e.produto)}</b> (lote ${h(e.lote)}, ${h(e.faccao)})? Ele sai de Retornos a conferir e volta a aguardar.`, 'Desfazer'))
    if (await chamar(db, 'desfazer_chegada', { p_envio_id: e.id })) { toast('Chegada desfeita.', 'ok'); depois(); }
}

function cartao(e, pode, sup) {
  const corAtraso = { 'Atrasado': 'erro', 'No Prazo': 'ok', 'Entregue no prazo': 'ok', 'Entregue com atraso': 'alerta' }[e.atraso];
  return `<div class="item">
    <div class="linha1"><div><div class="tit">${h(e.produto)}</div><div class="det">${h(e.cor || '')} · ${h(e.tamanho || '')} · Lote ${h(e.lote)}</div>
      <div class="det">Sublote ${h(e.sublote)} · Romaneio nº ${h(e.remessa_numero)}</div></div>
      <div style="text-align:right">${chip(e.atraso, corAtraso)}<div class="det">${chip(e.status, e.status === 'Retorno Parcial' ? 'alerta' : e.status === 'Retornou' ? 'ok' : 'info')}</div>
        ${e.chegou_em && !e.data_retorno ? `<div class="det">${chip(`Chegou ${data(e.chegou_em)}`, 'info')}</div>` : ''}</div></div>
    ${obsBox(e.obs_remessa)}
    <div class="nums"><div><b>${num(e.qtd)}</b><span>Enviado</span></div><div><b style="color:var(--ok)">${num(e.retornado)}</b><span>Retornado</span></div><div><b style="color:var(--alerta)">${num(e.saldo)}</b><span>Pendente</span></div></div>
    <div class="det">Envio ${data(e.data_envio)} · Previsão <b>${data(e.previsao)}</b>${e.dias_atraso > 0 ? ` · <span style="color:var(--erro)">${e.dias_atraso} dia(s) de atraso</span>` : ''}</div>
    ${e.classificacao === 'Conjunto' ? `<div class="det">Retorno cima/baixo: ${e.ret_cima} / ${e.ret_baixo}</div>` : ''}
    ${e.def_cima + e.def_baixo ? `<div class="det">Defeito: <b>${e.def_cima + e.def_baixo}</b> peça(s)</div>` : ''}
    ${e.em_conserto || e.conserto_recebido ? `<div class="det">Conserto: ${e.em_conserto ? chip(`${e.em_conserto} em conserto`, 'alerta') : ''} ${e.conserto_recebido ? chip(`${e.conserto_recebido} recebido(s)`, 'ok') : ''}</div>` : ''}
    <div class="det">Valor: ${moeda(e.valor_total)}</div>
    ${e.ocorrencia ? `<div class="aviso-box">Ocorrência: ${h(e.ocorrencia)}</div>` : ''}
    <div class="acoes" style="margin-top:10px">
      ${pode && !e.data_retorno ? `${e.chegou_em ? `<button class="btn peq" data-acao="deschegou" data-id="${e.id}">Desfazer chegada</button>` : `<button class="btn acento peq" data-acao="chegou" data-id="${e.id}">Chegou</button>`}
        <button class="btn pri peq" data-acao="retorno" data-id="${e.id}">Registrar retorno</button>
        <button class="btn peq" data-acao="ocorrencia" data-id="${e.id}">Ocorrência</button>
        ${e.qtd_retornos > 0 ? `<button class="btn peq" data-acao="finalizar" data-id="${e.id}">Finalizar</button>` : ''}` : ''}
      ${e.qtd_retornos > 0 ? `<button class="btn peq" data-acao="historico" data-id="${e.id}">Retornos (${e.qtd_retornos})</button>` : ''}
      ${sup ? `<button class="btn peq" data-acao="editar" data-id="${e.id}">Editar envio</button>` : ''}
      ${sup && e.data_retorno ? `<button class="btn peq" data-acao="reabrir" data-id="${e.id}">Reabrir</button>` : ''}
      ${sup && !e.qtd_retornos ? `<button class="btn peq perigo" data-acao="excluir" data-id="${e.id}">🗑 Excluir</button>` : ''}
    </div></div>`;
}

// envio (novo retorno) OU retorno existente (conferência/edição)
async function formRetorno(envio, ret, depois) {
  let e = envio;
  if (!e) [e] = await ler(db.from('v_envios').select('*').eq('id', ret.envio_id));
  const temC = e.valor_cima != null, temB = e.valor_baixo != null;
  const restC = Math.max(0, e.qtd - e.ret_cima + (ret ? ret.ret_cima : 0)), restB = Math.max(0, e.qtd - e.ret_baixo + (ret ? ret.ret_baixo : 0));
  const v = ret || { ret_cima: temC ? restC : 0, ret_baixo: temB ? restB : 0, def_cima: 0, def_baixo: 0, cons_cima: 0, cons_baixo: 0, data_retorno: e.chegou_em || hojeISO(), data_conferencia: hojeISO(), obs: '' };
  const parte = (rot, k, tem, max) => tem ? `<div class="card" style="margin:0"><h3>${rot}</h3>
      <label class="campo">Retornadas (faltam ${max})<input type="number" min="0" name="ret_${k}" value="${v['ret_' + k]}"></label>
      <label class="campo">Com defeito<input type="number" min="0" name="def_${k}" value="${v['def_' + k]}"></label>
      <label class="campo">Para conserto<input type="number" min="0" name="cons_${k}" value="${v['cons_' + k]}"></label></div>` : '';
  modal({
    titulo: ret ? 'Conferir retorno' : 'Registrar retorno', largo: true,
    corpo: `<p><b>${h(e.faccao)}</b> — ${h(e.produto)} · ${h(e.cor || '')} · ${h(e.tamanho || '')} · Lote ${h(e.lote)}<br>
        Enviado <b>${num(e.qtd)}</b> · já retornado ${temC && temB ? `cima ${e.ret_cima} / baixo ${e.ret_baixo}` : num(e.retornado)}${e.chegou_em ? ` · chegou ${data(e.chegou_em)}` : ''}</p>
      ${obsBox(e.obs_remessa || ret?.obs_remessa)}
      <form id="fr" class="grade">
        <div class="grade ${temC && temB ? 'g2' : ''}">${parte('Parte de cima', 'cima', temC, restC)}${parte('Parte de baixo', 'baixo', temB, restB)}</div>
        <div class="grade g2">
          <label class="campo">Data do retorno<input type="date" name="data_retorno" value="${v.data_retorno || ''}" required></label>
          <label class="campo">Data da conferência<input type="date" name="data_conferencia" value="${v.data_conferencia || ''}"></label>
        </div>
        <p class="muted peq">Paga-se (retornadas − defeito). O conserto já está nas peças que voltaram e é pago junto; ele só fica registrado em Consertos para controlar quando volta. Pode voltar mais do que foi enviado: o financeiro confere no fechamento.</p>
        ${ret ? '' : `<label class="campo" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="ultimo" style="width:auto"> <b>Este é o último retorno deste lote?</b> <span class="muted peq">(marque se a facção não vai devolver mais nada; pode deixar as quantidades em 0 só para encerrar)</span></label>`}
        <label class="campo">Observações / consertos<input name="obs" value="${h(v.obs || '')}"></label>
      </form>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: ret ? 'Salvar conferência' : 'Registrar', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#fr'); if (!f.reportValidity()) return false;
        const g = (n) => f[n] ? (+f[n].value || 0) : 0;
        const p = { p_data_retorno: f.data_retorno.value, p_data_conferencia: f.data_conferencia.value || null,
          p_ret_cima: g('ret_cima'), p_ret_baixo: g('ret_baixo'), p_def_cima: g('def_cima'), p_def_baixo: g('def_baixo'),
          p_cons_cima: g('cons_cima'), p_cons_baixo: g('cons_baixo'), p_obs: f.obs.value || null };
        const ultimo = !ret && f.ultimo && f.ultimo.checked;
        if (!ret && !ultimo && p.p_ret_cima + p.p_ret_baixo === 0) { toast('Informe a quantidade retornada ou marque o último retorno.', 'erro'); return false; }
        const acimaC = temC && p.p_ret_cima > restC, acimaB = temB && p.p_ret_baixo > restB;
        if ((acimaC || acimaB) && !await confirmar('Voltou mais do que o enviado', `Enviado <b>${num(e.qtd)}</b>. ${acimaC ? `Cima: ${p.p_ret_cima} (faltavam ${restC}). ` : ''}${acimaB ? `Baixo: ${p.p_ret_baixo} (faltavam ${restB}). ` : ''}Confirma o lançamento? O financeiro vai ver o aviso no fechamento.`)) return false;
        if (ultimo) p.p_ultimo = true;
        if (p.p_def_cima > p.p_ret_cima || p.p_def_baixo > p.p_ret_baixo || p.p_cons_cima > p.p_ret_cima || p.p_cons_baixo > p.p_ret_baixo) {
          toast('Defeito/conserto não pode ser maior que o retornado.', 'erro'); return false; }
        const r = ret ? await chamar(db, 'atualizar_retorno', { p_retorno_id: ret.id, ...p })
                      : await chamar(db, 'registrar_retorno', { p_envio_id: e.id, ...p });
        if (!r && !(p.p_ultimo && p.p_ret_cima + p.p_ret_baixo === 0)) return false;
        toast(p.p_ultimo && p.p_ret_cima + p.p_ret_baixo === 0 ? 'Lote encerrado.' : 'Retorno salvo.', 'ok'); depois();
      }
    }]
  });
}

function finalizar(e, depois) {
  modal({
    titulo: 'Finalizar envio',
    corpo: `<p>Encerrar o envio de <b>${h(e.produto)}</b> para <b>${h(e.faccao)}</b> com <b>${num(e.saldo)}</b> peça(s) pendente(s)? Use quando a facção não vai devolver o restante.</p>
      <label class="campo">Data<input type="date" id="dt" value="${hojeISO()}"></label>
      <label class="campo" style="margin-top:8px">Ocorrência (obrigatória)<input id="oc" value="${h(e.ocorrencia || '')}"></label>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Finalizar', classe: 'pri', acao: async (m) => {
        const oc = m.querySelector('#oc').value.trim();
        if (oc.length < 3) { toast('Descreva a ocorrência.', 'erro'); return false; }
        const r = await chamar(db, 'finalizar_envio', { p_envio_id: e.id, p_data: m.querySelector('#dt').value, p_ocorrencia: oc });
        if (!r) return false; toast('Envio finalizado.', 'ok'); depois();
      }
    }]
  });
}

async function historico(e, depois) {
  const sup = tem('supervisor'), pode = tem('faccao');
  const rets = await ler(db.from('v_retornos').select('*').eq('envio_id', e.id).order('data_retorno'));
  modal({
    titulo: `Retornos — ${e.produto} (${e.faccao})`, largo: true,
    corpo: `<div class="tabela-wrap"><table><thead><tr><th>Retorno</th><th>Conferência</th><th class="n">Cima</th><th class="n">Baixo</th><th class="n">Defeito</th><th class="n">Conserto</th><th class="n">Valor</th><th>Situação</th><th></th></tr></thead>
      <tbody>${rets.map(r => `<tr><td>${data(r.data_retorno)}</td><td>${data(r.data_conferencia) || '—'}</td><td class="n">${r.ret_cima}</td><td class="n">${r.ret_baixo}</td>
        <td class="n">${r.def_cima + r.def_baixo}</td><td class="n">${r.conserto_qtd ? chip(`${r.conserto_qtd} ${r.conserto_status === 'Em conserto' ? 'em conserto' : 'recebido'}`, r.conserto_status === 'Em conserto' ? 'alerta' : 'ok') : '—'}</td><td class="n">${moeda(r.valor_a_pagar)}</td>
        <td>${chip(r.situacao, r.situacao === 'PAGO' ? 'ok' : r.situacao === 'ABERTO' ? 'info' : 'alerta')}</td>
        <td>${r.situacao !== 'PAGO' ? `<div class="acoes">${pode ? `<button class="btn peq" data-edr="${r.id}">Editar</button>` : ''}${sup ? `<button class="btn peq perigo" data-exr="${r.id}">🗑</button>` : ''}</div>` : ''}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted peq">Retorno pago só pode ser alterado depois de estornar o pagamento em Fechamento.</p>`,
    botoes: [{ texto: 'Fechar' }],
    aoAbrir: (m, fechar) => {
      m.querySelectorAll('[data-edr]').forEach(b => b.onclick = () => { fechar(); formRetorno(null, rets.find(r => r.id === b.dataset.edr), depois); });
      m.querySelectorAll('[data-exr]').forEach(b => b.onclick = () => { fechar(); excluirRetorno(rets.find(r => r.id === b.dataset.exr), depois); });
    }
  });
}

async function excluirRetorno(r, depois) {
  const motivo = await pedirTexto('Excluir retorno', `Excluir o retorno de ${data(r.data_retorno)} (cima ${r.ret_cima} / baixo ${r.ret_baixo}) de <b>${h(r.produto)}</b>? O conserto ligado a ele também será apagado e o envio volta a ficar pendente.`, { botao: 'Excluir retorno' });
  if (motivo && await chamar(db, 'excluir_retorno', { p_retorno_id: r.id, p_motivo: motivo })) { toast('Retorno excluído.', 'ok'); depois(); }
}

function editarEnvio(e, depois) {
  const conj = e.classificacao === 'Conjunto';
  const temC = conj || e.valor_cima != null, temB = conj || e.valor_baixo != null;
  modal({
    titulo: `Editar envio — ${e.produto}`,
    corpo: `<p>${h(e.faccao)} · ${h(e.cor || '')} · ${h(e.tamanho || '')} · sublote ${h(e.sublote)}<br>Já retornado: cima ${e.ret_cima} / baixo ${e.ret_baixo}</p>
      <div class="grade g2">
        <label class="campo">Quantidade enviada<input type="number" id="q" min="1" value="${e.qtd}"></label>
        <label class="campo">Previsão de retorno<input type="date" id="pv" value="${e.previsao}"></label>
        ${temC || !temB ? `<label class="campo">Valor parte de cima (R$)<input type="number" id="vc" min="0" step="0.01" value="${e.valor_cima ?? ''}"></label>` : ''}
        ${temB ? `<label class="campo">Valor parte de baixo (R$)<input type="number" id="vb" min="0" step="0.01" value="${e.valor_baixo ?? ''}"></label>` : ''}
      </div>
      <p class="muted peq">Mudar a quantidade ajusta o saldo do sublote. Mudar o valor atualiza também os retornos ainda não pagos.</p>`,
    botoes: [{ texto: 'Cancelar' }, {
      texto: 'Salvar', classe: 'pri', acao: async (m) => {
        const vc = m.querySelector('#vc'), vb = m.querySelector('#vb');
        const r = await chamar(db, 'editar_envio', { p_envio_id: e.id, p_qtd: +m.querySelector('#q').value,
          p_valor_cima: vc && vc.value !== '' ? +vc.value : null, p_valor_baixo: vb && vb.value !== '' ? +vb.value : null,
          p_previsao: m.querySelector('#pv').value || null });
        if (!r) return false;
        toast('Envio atualizado.', 'ok'); depois();
      }
    }]
  });
}
