// Utilidades compartilhadas
export const h = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const num = (n, d = 0) => (Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const moeda = (n) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function data(d) {
  if (!d) return '';
  const s = String(d);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const dt = new Date(s);
  return isNaN(dt) ? s : dt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}
export function dataHora(d) {
  if (!d) return '';
  const dt = new Date(d);
  return isNaN(dt) ? String(d) : dt.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
}
export function hojeISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
}
export function token() {
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

export function toast(msg, tipo = '') {
  const raiz = document.getElementById('toast-raiz');
  const t = document.createElement('div');
  t.className = 'toast ' + tipo; t.textContent = msg;
  raiz.appendChild(t);
  setTimeout(() => t.remove(), tipo === 'erro' ? 7000 : 3500);
}

export function chip(texto, tipo = '') { return `<span class="chip ${tipo}">${h(texto)}</span>`; }

// Traduz mensagens do Postgres/PostgREST para o usuário
export function msgErro(e) {
  const m = (e && (e.message || e.details || e.hint)) || String(e);
  if (/JWT expired/i.test(m)) return 'Sua sessão expirou. Recarregue a página e entre novamente.';
  if (/permission denied/i.test(m)) return 'Você não tem permissão para esta ação.';
  if (/duplicate key/i.test(m)) return 'Já existe um registro com esse valor.';
  return m;
}

// Chama uma função do banco; mostra erro e devolve null em caso de falha
export async function chamar(db, fn, params, { silencioso = false } = {}) {
  const { data, error } = await db.rpc(fn, params);
  if (error) { if (!silencioso) toast(msgErro(error), 'erro'); return null; }
  return data ?? true;
}

export async function ler(consulta) {
  const { data, error } = await consulta;
  if (error) { toast(msgErro(error), 'erro'); throw error; }
  return data || [];
}

// ---------- Modal ----------
export function modal({ titulo, corpo, botoes = [], largo = false, aoAbrir }) {
  const raiz = document.getElementById('modal-raiz');
  const fundo = document.createElement('div');
  fundo.className = 'modal-fundo';
  fundo.innerHTML = `<div class="modal ${largo ? 'largo' : ''}" role="dialog" aria-modal="true">
    <div class="modal-cab"><h2>${h(titulo)}</h2><button type="button" data-fechar aria-label="Fechar">×</button></div>
    <div class="modal-corpo">${corpo}</div>
    <div class="modal-rod"></div></div>`;
  const fechar = () => fundo.remove();
  fundo.querySelector('[data-fechar]').onclick = fechar;
  fundo.addEventListener('mousedown', (e) => { if (e.target === fundo) fechar(); });
  const rod = fundo.querySelector('.modal-rod');
  botoes.forEach(b => {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'btn ' + (b.classe || ''); el.textContent = b.texto;
    el.onclick = async () => {
      if (!b.acao) return fechar();
      el.disabled = true;
      try { const r = await b.acao(fundo, fechar); if (r !== false && b.fecha !== false) fechar(); }
      finally { el.disabled = false; }
    };
    rod.appendChild(el);
  });
  if (!botoes.length) rod.remove();
  raiz.appendChild(fundo);
  aoAbrir && aoAbrir(fundo, fechar);
  fundo.querySelector('input,select,textarea')?.focus();
  return { el: fundo, fechar };
}

export function confirmar(titulo, texto, textoBotao = 'Confirmar', classe = 'pri') {
  return new Promise(res => {
    let ok = false;
    const m = modal({ titulo, corpo: `<p>${texto}</p>`, botoes: [
      { texto: 'Cancelar' },
      { texto: textoBotao, classe, acao: () => { ok = true; } }
    ]});
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); res(ok); } });
    obs.observe(document.getElementById('modal-raiz'), { childList: true });
  });
}

// Pede um texto (ex.: motivo de exclusão). Devolve o texto ou null se cancelar.
export function pedirTexto(titulo, texto, { rotulo = 'Motivo', minimo = 3, botao = 'Confirmar', classe = 'perigo', valor = '' } = {}) {
  return new Promise(res => {
    let resultado = null;
    const m = modal({ titulo, corpo: `<p>${texto}</p><label class="campo">${h(rotulo)}<input id="pt-txt" value="${h(valor)}"></label>`, botoes: [
      { texto: 'Cancelar' },
      { texto: botao, classe, acao: (el) => {
        const v = el.querySelector('#pt-txt').value.trim();
        if (v.length < minimo) { toast(`${rotulo}: mínimo de ${minimo} caracteres.`, 'erro'); return false; }
        resultado = v;
      } }
    ]});
    const obs = new MutationObserver(() => { if (!document.body.contains(m.el)) { obs.disconnect(); res(resultado); } });
    obs.observe(document.getElementById('modal-raiz'), { childList: true });
  });
}

export function formDados(form) {
  const o = {};
  new FormData(form).forEach((v, k) => { o[k] = typeof v === 'string' ? v.trim() : v; });
  return o;
}

export function opcoes(lista, valor, rotulo = 'nome', id = 'id', vazio = 'Selecione…') {
  return (vazio !== null ? `<option value="">${h(vazio)}</option>` : '') +
    lista.map(x => `<option value="${h(x[id])}" ${String(x[id]) === String(valor ?? '') ? 'selected' : ''}>${h(x[rotulo])}</option>`).join('');
}

// ---------- Cadastros em cache ----------
const cache = {};
export async function cadastros(db, forcar = false) {
  if (!forcar && cache.v && Date.now() - cache.t < 60000) return cache.v;
  const [produtos, cores, tamanhos, faccoes, operadores] = await Promise.all([
    ler(db.from('produtos').select('*').order('nome')),
    ler(db.from('cores').select('*').order('nome')),
    ler(db.from('tamanhos').select('*').order('ordem').order('nome')),
    ler(db.from('faccoes').select('*').order('nome')),
    ler(db.from('operadores').select('*').order('nome')),
  ]);
  cache.v = { produtos, cores, tamanhos, faccoes, operadores }; cache.t = Date.now();
  return cache.v;
}
export function limparCache() { cache.v = null; }

// ---------- Impressão ----------
function qrSvg(texto) {
  if (!window.qrcode) return '';
  const q = window.qrcode(0, 'M'); q.addData(String(texto)); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

// Etiquetas da FÊNIX: mesmo modelo do script "CORTE FENIX" (A4 retrato, uma etiqueta por página),
// já configurado para as impressoras da cliente. Não alterar layout, tamanhos de fonte nem margens.
export function imprimirEtiquetas(etiquetas, empresa, idCorte = '') {
  const escapeHtml = h;
  const labels = etiquetas.map(e => ({
    lot: e.lote, product: e.produto, color: e.cor, size: e.tamanho, quantity: e.quantidade,
    package: e.pacote, totalPackages: e.total_pacotes, date: e.data || '', cutId: e.id_corte || idCorte || ''
  }));
  const win = window.open('', '_blank');
  if (!win) { toast('Permita pop-ups para imprimir etiquetas.', 'erro'); return; }
  const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>FENIX - Etiquetas A4</title><style>@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:Arial,sans-serif;color:#000}.label{width:210mm;height:297mm;page-break-after:always;break-after:page;padding:18mm 20mm;display:flex;flex-direction:column;overflow:hidden}.brand{text-align:center;font-size:36pt;font-weight:900}.subtitle{text-align:center;font-size:17pt;border-bottom:2px solid #000;padding:2mm}.section{padding:9mm 0;border-bottom:1px solid #000}.tag{font-size:14pt;text-transform:uppercase}.lot{font-size:35pt;font-weight:900;overflow-wrap:anywhere}.product{font-size:29pt;font-weight:800;overflow-wrap:anywhere}.pair{display:flex;gap:4mm}.pair>div{flex:1}.value{font-weight:800;font-size:27pt;overflow-wrap:anywhere}.qty{font-size:42pt;font-weight:900}.footer{margin-top:auto;text-align:center;border-top:2px solid #000;padding-top:8mm;font-size:16pt;overflow-wrap:anywhere}.page-controls{display:none}@media screen{body{background:#eee}.label{background:#fff;margin:14px auto;box-shadow:0 3px 18px #aaa}.page-controls{display:block;text-align:center;padding:12px}.page-controls button{padding:12px 20px;background:#123c74;color:#fff;border:0;border-radius:8px;cursor:pointer}}@media print{.label:last-of-type{page-break-after:auto;break-after:auto}}</style></head><body><div class="page-controls"><button onclick="window.print()">Imprimir etiquetas em A4</button></div>${labels.map(l => `<article class="label"><div class="brand">FENIX</div><div class="subtitle">CONTROLE DE CORTE</div><div class="section"><div class="tag">Lote</div><div class="lot">${escapeHtml(l.lot)}</div></div><div class="section"><div class="tag">Produto</div><div class="product">${escapeHtml(l.product)}</div></div><div class="section pair"><div><div class="tag">Cor</div><div class="value">${escapeHtml(l.color)}</div></div><div><div class="tag">Tamanho</div><div class="value">${escapeHtml(l.size)}</div></div></div><div class="section pair"><div><div class="tag">Quantidade</div><div class="qty">${escapeHtml(l.quantity)} <span style="font-size:12pt">peças</span></div></div><div><div class="tag">Pacote / risco</div><div class="value">${escapeHtml(l.package)} de ${escapeHtml(l.totalPackages)}</div></div></div><div class="footer"><div>Data: ${escapeHtml(l.date)}</div><div>ID CORTE: ${escapeHtml(l.cutId)}</div></div></article>`).join('')}</body></html>`;
  win.document.open(); win.document.write(page); win.document.close(); win.focus();
}

export function imprimirHtml(html) {
  const area = document.getElementById('impressao');
  area.className = '';
  area.innerHTML = html;
  setTimeout(() => window.print(), 300);
}
