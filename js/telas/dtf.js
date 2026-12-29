import { db, tem } from '../app.js';
import { h, num, moeda, data, dataHora, hojeISO, chip, modal, chamar, toast, pedirTexto } from '../util.js';

// Vendas de DTF (planilha "VENDAS DE DTF ANUAL"):
//  • Valor = metragem × preço do metro + outros serviços. Custo = metragem × custo do metro. Lucro = valor − custo.
//  • O preço sai da tabela pela metragem; preço diferente é "especial" e o banco grava quem alterou e quando.
//  • Custo e lucro só vêm do banco para financeiro/admin.
const PAGAMENTOS = ['PIX', 'LINK DE CARTÃO', 'CARTÃO'];
const ANDAMENTOS = ['EM ANDAMENTO', 'AGUARDANDO RETIRADA', 'ENTREGUE'];
const COR_AND = { 'EM ANDAMENTO': 'info', 'AGUARDANDO RETIRADA': 'alerta', ENTREGUE: 'ok' };
let mes = '', busca = '', fPag = '', fAnd = '', verCancelados = false;

const cent = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const metros = (v) => `${num(v, 2)} m`;
const especial = (p) => Number(p.preco_m) !== Number(p.preco_tabela);
const precoTabela = (t, m) => Number(m >= Number(t.limite_m) ? t.preco_maior : t.preco_menor);
const lista = (itens, valor, vazio) => (vazio != null ? `<option value="">${h(vazio)}</option>` : '') + itens.map(x => `<option ${x === valor ? 'selected' : ''}>${h(x)}</option>`).join('');
const soma = (l, k) => l.reduce((a, p) => a + Number(p[k] || 0), 0);

export async function render(el) {
  const fin = tem('financeiro');
  if (!mes) mes = hojeISO().slice(0, 7);
  const [ano, m] = mes.split('-').map(Number);
  const fim = `${mes}-${String(new Date(ano, m, 0).getDate()).padStart(2, '0')}`;
  const [pedidos, tabela] = await Promise.all([chamar(db, 'dtf_listar', { p_de: `${mes}-01`, p_ate: fim }), chamar(db, 'dtf_tabela', {})]);
  if (!Array.isArray(pedidos) || !tabela) { el.innerHTML = '<div class="card erro-box">Não foi possível abrir as vendas de DTF.</div>'; return; }
  el.innerHTML = `
    <div class="cab"><div><h1>Vendas de DTF</h1>
      <p>Tabela: abaixo de ${num(tabela.limite_m, tabela.limite_m % 1 ? 2 : 0)} m <b>${moeda(tabela.preco_menor)}</b> · a partir de ${num(tabela.limite_m, tabela.limite_m % 1 ? 2 : 0)} m <b>${moeda(tabela.preco_maior)}</b> por metro${fin ? ` · custo ${moeda(tabela.custo_m)} por metro` : ''}</p></div>
      <div class="acoes">${fin ? '<button class="btn" id="d-tab">Alterar tabela</button>' : ''}<button class="btn" id="d-xls">⬇ Excel</button><button class="btn pri" id="d-novo">+ Novo pedido</button></div></div>
    <div class="filtros">
      <label class="campo">Mês<input type="month" id="d-mes" value="${mes}"></label>
      <label class="campo">Buscar<input id="d-busca" value="${h(busca)}" placeholder="Cliente, telefone, descrição…"></label>
      <label class="campo">Pagamento<select id="d-pag">${lista([...PAGAMENTOS, 'NÃO INFORMADO'], fPag, 'Todos')}</select></label>
      <label class="campo">Andamento<select id="d-and">${lista(ANDAMENTOS, fAnd, 'Todos')}</select></label>
    </div>
    <div id="d-corpo"></div>`;
  const corpo = el.querySelector('#d-corpo');
  let visiveis = [];
  const desenhar = () => {
    const b = busca.toLowerCase();
    const filtrados = pedidos.filter(p => (!b || [p.cliente, p.telefone, p.descricao].join(' ').toLowerCase().includes(b))
      && (!fPag || (fPag === 'NÃO INFORMADO' ? !p.pagamento : p.pagamento === fPag)) && (!fAnd || p.andamento === fAnd));
    const ok = filtrados.filter(p => !p.cancelado_em), canc = filtrados.filter(p => p.cancelado_em);
    visiveis = verCancelados ? filtrados : ok;
    const kpi = (r, v, c = '') => `<div class="kpi ${c}"><div class="rot">${r}</div><div class="val">${v}</div></div>`;
    corpo.innerHTML = `
      <div class="grade g4" style="margin-bottom:12px">${kpi('Vendas', moeda(soma(ok, 'valor')))}
        ${fin ? kpi('Custo', moeda(soma(ok, 'custo'))) + kpi('Lucro', moeda(soma(ok, 'lucro')), 'ok') : ''}
        ${kpi('Metragem', metros(soma(ok, 'metragem')))}${fin ? '' : kpi('Pedidos', num(ok.length))}</div>
      <p class="muted peq">${num(ok.length)} pedido(s)${canc.length ? ` · <label><input type="checkbox" id="d-canc" ${verCancelados ? 'checked' : ''} style="width:auto"> mostrar ${num(canc.length)} cancelado(s), que não entram nos totais</label>` : ''}</p>
      <div class="tabela-wrap"><table><thead><tr><th>Data</th><th>Cliente</th><th>Descrição</th><th class="n">Metragem</th><th class="n">Preço do metro</th><th class="n">Outros serviços</th><th class="n">Valor</th>${fin ? '<th class="n">Custo</th><th class="n">Lucro</th>' : ''}<th>Pagamento</th><th>Andamento</th><th></th></tr></thead>
        <tbody>${visiveis.map(p => `<tr ${p.cancelado_em ? 'style="opacity:.55"' : ''}><td>${data(p.data)}</td><td class="forte">${h(p.cliente)}<div class="peq muted" style="white-space:nowrap">${h(p.telefone || '')}</div></td><td>${h(p.descricao || '')}</td>
          <td class="n">${metros(p.metragem)}</td><td class="n">${moeda(p.preco_m)}${especial(p) ? `<div>${chip('Especial', 'alerta')}</div><div class="peq muted">${p.precos?.length ? `${h(p.precos[0].por || '')} · ${dataHora(p.precos[0].em)}` : ''}</div>` : ''}</td>
          <td class="n">${Number(p.outros) ? moeda(p.outros) : '—'}</td><td class="n forte">${moeda(p.valor)}</td>${fin ? `<td class="n">${moeda(p.custo)}</td><td class="n">${moeda(p.lucro)}</td>` : ''}
          <td>${h(p.pagamento || '') || '<span class="muted">Não informado</span>'}</td>
          <td>${p.cancelado_em ? `${chip('CANCELADO', 'erro')}<div class="peq muted">${h(p.cancelado_por || '')}: ${h(p.cancelado_motivo || '')}</div>` : chip(p.andamento, COR_AND[p.andamento])}</td>
          <td>${p.cancelado_em ? '' : `<div class="acoes"><button class="btn peq" data-ed="${p.id}">Editar</button><button class="btn peq perigo" data-ca="${p.id}">Cancelar</button></div>`}</td></tr>`).join('')
          || `<tr><td colspan="${fin ? 12 : 10}" class="vazio">Nenhum pedido neste mês.</td></tr>`}</tbody></table></div>`;
    const cc = corpo.querySelector('#d-canc'); if (cc) cc.onchange = () => { verCancelados = cc.checked; desenhar(); };
    corpo.querySelectorAll('[data-ed]').forEach(b2 => b2.onclick = () => formPedido(pedidos.find(p => p.id === b2.dataset.ed), tabela, fin, el));
    corpo.querySelectorAll('[data-ca]').forEach(b2 => b2.onclick = async () => {
      const p = pedidos.find(x => x.id === b2.dataset.ca);
      const motivo = await pedirTexto('Cancelar pedido', `Cancelar o pedido de <b>${h(p.cliente)}</b> de <b>${moeda(p.valor)}</b>? Ele sai dos totais, mas continua no histórico.`, { botao: 'Cancelar pedido' });
      if (motivo && await chamar(db, 'dtf_cancelar', { p_id: p.id, p_motivo: motivo })) { toast('Pedido cancelado.', 'ok'); render(el); }
    });
  };
  desenhar();
  el.querySelector('#d-mes').onchange = (e) => { if (/^20\d\d-\d\d$/.test(e.target.value)) { mes = e.target.value; render(el); } };
  el.querySelector('#d-busca').oninput = (e) => { busca = e.target.value; desenhar(); };
  el.querySelector('#d-pag').onchange = (e) => { fPag = e.target.value; desenhar(); };
  el.querySelector('#d-and').onchange = (e) => { fAnd = e.target.value; desenhar(); };
  el.querySelector('#d-novo').onclick = () => formPedido(null, tabela, fin, el);
  el.querySelector('#d-xls').onclick = (e) => excel(e.currentTarget, visiveis, fin);
  if (fin) el.querySelector('#d-tab').onclick = () => formTabela(tabela, el);
}

async function formPedido(p, tabela, fin, el) {
  const clientes = await chamar(db, 'dtf_clientes', {}); if (!Array.isArray(clientes)) return;
  modal({
    titulo: p ? `Editar pedido — ${p.cliente}` : 'Novo pedido de DTF', largo: true,
    corpo: `<form id="df"><div class="grade g2">
        <label class="campo">Cliente<input name="cliente" list="d-cli" required value="${h(p?.cliente || '')}" autocomplete="off"><datalist id="d-cli">${clientes.map(c => `<option value="${h(c.nome)}">`).join('')}</datalist></label>
        <label class="campo">Telefone<input name="telefone" value="${h(p?.telefone || '')}" autocomplete="off"></label>
        <label class="campo">Data do pedido<input type="date" name="data" required value="${p?.data || hojeISO()}"></label>
        <label class="campo">Descrição (opcional)<input name="descricao" value="${h(p?.descricao || '')}"></label>
        <label class="campo">Metragem<input type="number" name="metragem" min="0.01" step="0.01" required value="${p ? Number(p.metragem) : ''}"></label>
        <label class="campo">Outros serviços (prensagem etc.) R$<input type="number" name="outros" min="0" step="0.01" value="${p && Number(p.outros) ? Number(p.outros) : ''}"></label>
        <div><label class="campo">Preço do metro R$<input type="number" name="preco" min="0" step="0.01" required></label>
          <label class="peq"><input type="checkbox" name="esp" style="width:auto" ${p && especial(p) ? 'checked' : ''}> Usar preço especial</label></div>
        <div></div>
        <label class="campo">Pagamento<select name="pagamento">${lista(PAGAMENTOS, p?.pagamento, 'Não informado')}</select></label>
        <label class="campo">Andamento<select name="andamento">${lista(ANDAMENTOS, p?.andamento || ANDAMENTOS[0])}</select></label></div></form>
      <p id="d-conta" class="forte" style="margin-top:12px"></p>
      ${p?.precos?.length ? `<h2>Alterações de preço</h2><div class="tabela-wrap"><table><thead><tr><th>Quando</th><th>Quem</th><th class="n">De</th><th class="n">Para</th><th class="n">Tabela</th></tr></thead>
        <tbody>${p.precos.map(x => `<tr><td>${dataHora(x.em)}</td><td>${h(x.por || '')}</td><td class="n">${moeda(x.de)}</td><td class="n">${moeda(x.para)}</td><td class="n">${moeda(x.tabela)}</td></tr>`).join('')}</tbody></table></div>` : ''}`,
    aoAbrir: (m) => {
      const f = m.querySelector('#df');
      const tab = () => { const v = +f.metragem.value || 0; return p && v === Number(p.metragem) ? Number(p.preco_tabela) : precoTabela(tabela, v); };
      const conta = () => {
        f.preco.readOnly = !f.esp.checked;
        if (!f.esp.checked) f.preco.value = tab().toFixed(2);
        const v = +f.metragem.value || 0, pr = +f.preco.value || 0, valor = cent(v * pr + (+f.outros.value || 0));
        const custo = fin ? cent(v * (p && Number(p.metragem) ? Number(p.custo) / Number(p.metragem) : Number(tabela.custo_m))) : 0;
        m.querySelector('#d-conta').innerHTML = v ? `Valor do pedido: ${moeda(valor)}${fin ? ` <span class="muted">· custo ${moeda(custo)} · lucro ${moeda(valor - custo)}</span>` : ''}${f.esp.checked ? '<div class="peq muted">Preço especial: fica registrado quem alterou e quando.</div>' : ''}` : '';
      };
      if (p) f.preco.value = Number(p.preco_m).toFixed(2);
      f.addEventListener('submit', (e) => e.preventDefault());
      f.metragem.oninput = f.outros.oninput = f.preco.oninput = conta;
      f.esp.onchange = () => { conta(); if (f.esp.checked) { f.preco.focus(); f.preco.select(); } };
      f.cliente.onchange = () => { const c = clientes.find(x => x.nome.toUpperCase() === f.cliente.value.trim().toUpperCase()); if (c?.telefone && !f.telefone.value) f.telefone.value = c.telefone; };
      conta();
    },
    botoes: [{ texto: 'Fechar' }, {
      texto: 'Salvar', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#df'); if (!f.reportValidity()) return false;
        const r = await chamar(db, 'dtf_salvar', { p_id: p?.id || null, p_cliente: f.cliente.value, p_telefone: f.telefone.value, p_data: f.data.value, p_descricao: f.descricao.value,
          p_metragem: +f.metragem.value, p_preco: f.esp.checked ? +f.preco.value : null, p_outros: +f.outros.value || 0, p_pagamento: f.pagamento.value, p_andamento: f.andamento.value });
        if (!r) return false;
        mes = f.data.value.slice(0, 7); toast('Pedido salvo.', 'ok'); render(el);
      }
    }]
  });
}

function formTabela(t, el) {
  modal({
    titulo: 'Tabela de preço do DTF',
    corpo: `<form id="dt" class="grade g2">
        <label class="campo">Metragem que muda o preço (m)<input type="number" name="limite" min="0.01" step="0.01" required value="${Number(t.limite_m)}"></label>
        <label class="campo">Custo por metro R$<input type="number" name="custo" min="0" step="0.01" required value="${Number(t.custo_m).toFixed(2)}"></label>
        <label class="campo">Preço abaixo dessa metragem R$<input type="number" name="menor" min="0" step="0.01" required value="${Number(t.preco_menor).toFixed(2)}"></label>
        <label class="campo">Preço a partir dessa metragem R$<input type="number" name="maior" min="0" step="0.01" required value="${Number(t.preco_maior).toFixed(2)}"></label></form>
      <p class="muted peq">Vale só para pedidos novos. Os já lançados não mudam.${t.alterado_por ? ` Última alteração: ${h(t.alterado_por)}, ${dataHora(t.alterado_em)}.` : ''}</p>`,
    botoes: [{ texto: 'Fechar' }, {
      texto: 'Salvar', classe: 'pri', acao: async (m) => {
        const f = m.querySelector('#dt'); if (!f.reportValidity()) return false;
        if (!await chamar(db, 'dtf_salvar_tabela', { p_limite: +f.limite.value, p_menor: +f.menor.value, p_maior: +f.maior.value, p_custo: +f.custo.value })) return false;
        toast('Tabela salva.', 'ok'); render(el);
      }
    }]
  });
}

async function excel(botao, pedidos, fin) {
  const txt = botao.textContent; botao.disabled = true; botao.textContent = 'Gerando…';
  try {
    const XLSX = await import('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm');
    const linhas = pedidos.map(p => ({ Cliente: p.cliente, Telefone: p.telefone || '', 'Data do pedido': data(p.data), 'Descrição': p.descricao || '', 'Valor da metragem': Number(p.preco_m), 'Preço especial': especial(p) ? 'SIM' : '',
      Metragem: Number(p.metragem), 'Outros serviços': Number(p.outros), 'Valor do pedido': Number(p.valor), ...(fin ? { Custo: Number(p.custo), Lucro: Number(p.lucro) } : {}), Pagamento: p.pagamento || '', Andamento: p.cancelado_em ? 'CANCELADO' : p.andamento }));
    const wb = XLSX.utils.book_new(), ws = XLSX.utils.json_to_sheet(linhas.length ? linhas : [{ 'Sem registros': 'Nenhum pedido' }]);
    ws['!cols'] = Object.keys(linhas[0] || { x: 1 }).map(k => ({ wch: Math.min(40, Math.max(k.length, ...linhas.map(l => String(l[k] ?? '').length)) + 2) }));
    XLSX.utils.book_append_sheet(wb, ws, 'DTF'); XLSX.writeFile(wb, `Vendas DTF - ${mes}.xlsx`);
  } catch (e) { console.error(e); toast('Não foi possível gerar o Excel: ' + (e.message || e), 'erro'); } finally { botao.disabled = false; botao.textContent = txt; }
}
