import { db, tem } from './app.js';
import { h, num, data, modal, chamar, ler, toast, hojeISO } from './util.js';

// Retirar insumos do estoque pelo consumo cadastrado no produto.
//  • Corte: o que a ficha diz que "sai no corte" (tecido), pelas peças cortadas de cada cor.
//  • Romaneio: o que "sai no envio" (aviamentos e linhas), pelas peças enviadas.
// As quantidades vêm calculadas e podem ser alteradas; dá para incluir outro insumo (ex.: linhas a mais).
const q3 = (v) => num(v, Number(v) % 1 ? (Math.abs(Number(v) * 100) % 1 ? 3 : 2) : 0);
const arred = (v) => Math.round(Number(v) * 1000) / 1000;

export function podeBaixar(tipo) {
  return tem('estoque') || (tipo === 'corte' ? tem('corte') : tem('faccao'));
}

export async function retirarDoEstoque({ corteId = null, remessaId = null, titulo, depois }) {
  const momento = corteId ? 'CORTE' : 'ENVIO';
  const pecas = corteId
    ? (await ler(db.from('sublotes').select('produto_id,cor_id,qtd_cortada').eq('corte_id', corteId))).map(s => ({ ...s, qtd: s.qtd_cortada }))
    : await ler(db.from('envios').select('produto_id,cor_id,qtd').eq('remessa_id', remessaId));
  const prodIds = [...new Set(pecas.map(p => p.produto_id))];
  const [fichas, insumos, anteriores] = await Promise.all([
    prodIds.length ? ler(db.from('produto_consumo').select('*').in('produto_id', prodIds).eq('momento', momento)) : [],
    ler(db.from('v_insumos').select('*').eq('ativo', true).order('tipo').order('nome')),
    ler(db.from('v_insumo_movimentos').select('*').eq(corteId ? 'corte_id' : 'remessa_id', corteId || remessaId).eq('situacao', 'OK')),
  ]);
  const porId = new Map(insumos.map(i => [i.id, i]));
  const nec = new Map(); const semCor = new Map();
  pecas.forEach(p => fichas.filter(f => f.produto_id === p.produto_id).forEach(f => {
    const base = porId.get(f.insumo_id); if (!base) return;
    let ins = base;
    if (f.cor_do_corte) {
      ins = insumos.find(i => i.tipo === base.tipo && i.nome === base.nome && i.cor_id === p.cor_id);
      if (!ins) { semCor.set(base.nome, (semCor.get(base.nome) || 0) + p.qtd * Number(f.qtd_por_peca)); return; }
    }
    nec.set(ins.id, (nec.get(ins.id) || 0) + p.qtd * Number(f.qtd_por_peca));
  }));
  const totalPecas = pecas.reduce((a, p) => a + (p.qtd || 0), 0);
  const linha = (insId, calc) => {
    const i = porId.get(insId);
    return `<tr data-ins="${insId}"><td><input type="checkbox" data-ok checked style="width:auto"></td><td class="forte">${h(i.descricao)}<div class="peq muted">${h(i.tipo.toLowerCase())}</div></td>
      <td class="n">${calc != null ? q3(calc) : '—'}</td>
      <td><input type="number" data-q min="0" step="0.001" value="${calc != null ? arred(calc) : ''}" style="width:110px"> ${h(i.unidade)}</td>
      <td class="n" data-saldo="${i.saldo}">${q3(i.saldo)}</td><td data-aviso class="peq"></td></tr>`;
  };
  const opcoesExtra = insumos.map(i => `<option value="${i.id}">${h(i.descricao)} (${h(i.tipo.toLowerCase())}) — saldo ${q3(i.saldo)} ${h(i.unidade)}</option>`).join('');
  modal({
    titulo: titulo || 'Retirar do estoque', largo: true,
    corpo: `<p>${num(totalPecas)} peça(s). Pela ficha de consumo, ${corteId ? 'o tecido que sai no corte' : 'os aviamentos e linhas que vão com o envio'}. Confira e ajuste as quantidades antes de retirar.</p>
      ${anteriores.length ? `<div class="aviso-box">Já foi retirado do estoque para ${corteId ? 'este corte' : 'este romaneio'}: ${anteriores.map(m => `${h(m.insumo)} ${q3(m.qtd)} ${h(m.unidade)} (${data(m.data)})`).join(' · ')}</div>` : ''}
      ${semCor.size ? `<div class="aviso-box" style="margin-top:6px">Tecido não cadastrado na cor da peça: ${[...semCor.entries()].map(([k, v]) => `${h(k)} (${q3(v)})`).join(' · ')}. Cadastre no Estoque de insumos ou inclua abaixo.</div>` : ''}
      ${!nec.size ? `<p class="muted">Nenhum insumo calculado: ${fichas.length ? 'confira as cores cadastradas.' : `o produto não tem ficha de consumo para "${corteId ? 'sai no corte' : 'sai no envio'}".`} Você pode incluir os insumos à mão.</p>` : ''}
      <div class="tabela-wrap"><table><thead><tr><th></th><th>Insumo</th><th class="n">Calculado</th><th>Retirar</th><th class="n">Saldo</th><th></th></tr></thead>
        <tbody id="bx">${[...nec.entries()].map(([id, v]) => linha(id, v)).join('')}</tbody></table></div>
      <div style="display:flex;gap:6px;align-items:end;margin-top:8px;flex-wrap:wrap">
        <label class="campo" style="flex:1;min-width:260px">Incluir outro insumo<select id="extra"><option value="">Selecione…</option>${opcoesExtra}</select></label>
        <button type="button" class="btn peq" id="add-extra">+ Incluir</button></div>
      <div class="grade g2" style="margin-top:8px">
        <label class="campo">Data<input type="date" id="bd" value="${hojeISO()}"></label>
        <label class="campo">Observação (opcional)<input id="bo"></label></div>`,
    aoAbrir: (m) => {
      const at = () => m.querySelectorAll('#bx tr').forEach(tr => {
        const q = +tr.querySelector('[data-q]').value || 0, s = +tr.querySelector('[data-saldo]').dataset.saldo, ok = tr.querySelector('[data-ok]').checked;
        tr.querySelector('[data-aviso]').innerHTML = ok && q > s ? '<span style="color:var(--erro);font-weight:700">saldo insuficiente</span>' : '';
        tr.style.opacity = ok ? '' : '.5';
      });
      m.addEventListener('input', at); m.addEventListener('change', at); at();
      m.querySelector('#add-extra').onclick = () => {
        const v = m.querySelector('#extra').value; if (!v) return;
        if (m.querySelector(`#bx tr[data-ins="${v}"]`)) return toast('Este insumo já está na lista.', 'erro');
        m.querySelector('#bx').insertAdjacentHTML('beforeend', linha(+v, null)); m.querySelector('#extra').value = ''; at();
      };
    },
    botoes: [{ texto: 'Agora não' }, { texto: 'Retirar do estoque', classe: 'pri', acao: async (m) => {
      const itens = [...m.querySelectorAll('#bx tr')].filter(tr => tr.querySelector('[data-ok]').checked)
        .map(tr => ({ insumo_id: +tr.dataset.ins, qtd: +tr.querySelector('[data-q]').value || 0 })).filter(x => x.qtd > 0);
      if (!itens.length) { toast('Nenhuma quantidade para retirar.', 'erro'); return false; }
      const r = await chamar(db, 'baixar_insumos', { p_itens: itens, p_corte_id: corteId, p_remessa_id: remessaId, p_data: m.querySelector('#bd').value, p_obs: m.querySelector('#bo').value || null });
      if (!r) return false;
      toast(`${r} insumo(s) retirado(s) do estoque.`, 'ok'); depois && depois();
    } }]
  });
}
