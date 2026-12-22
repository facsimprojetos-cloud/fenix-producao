import { db } from './app.js';
import { h, num, moeda, ler, toast } from './util.js';

// Romaneio da FÊNIX: mesmo modelo do script "ROMANEIO FENIX" (A4 retrato, uma página por variação,
// com foto do produto e quadros de costura e conferência). Não alterar layout, tamanhos nem margens.
export async function imprimirRomaneio(remessaId) {
  // Abre a janela no clique do usuário para não ser bloqueada como pop-up
  const win = window.open('', '_blank');
  if (!win) { toast('Habilite pop-ups para gerar o PDF.', 'erro'); return; }
  win.document.write('<html><body>Preparando páginas e fotos…</body></html>'); win.document.close();
  const [rem] = await ler(db.from('v_remessas').select('*').eq('id', remessaId));
  const itens = await ler(db.from('v_envios').select('*').eq('remessa_id', remessaId).order('lote').order('sublote'));
  if (!rem) { win.close(); return; }
  const ids = [...new Set(itens.map(x => x.produto_id))];
  const prods = ids.length ? await ler(db.from('produtos').select('id,nome,imagem_url').in('id', ids)) : [];
  const images = Object.fromEntries(prods.filter(p => p.imagem_url).map(p => [p.nome, p.imagem_url]));
  const result = {
    facName: rem.faccao, date: rem.data_envio, due: rem.previsao, token: rem.token || rem.numero, obs: (rem.obs || '').trim(),
    items: itens.map(e => ({ lot: e.lote, sub: e.sublote, product: e.produto, color: e.cor || '', grade: e.tamanho || '', qty: e.qtd,
      top: e.valor_cima, bottom: e.valor_baixo, unit: e.valor_unit, total: e.valor_total }))
  };
  const esc = h, ints = (n) => num(n), money = (n) => moeda(n);
  const date = d => new Date(String(d).length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('pt-BR');
  const css = `@page{size:A4 portrait;margin:0}*{box-sizing:border-box}
html,body{margin:0;padding:0;color:#14243b;font-family:Arial,sans-serif}
.page{width:210mm;height:297mm;padding:11mm 13mm 10mm;page-break-after:always;break-after:page;display:flex;flex-direction:column;overflow:hidden;background:#fff}
.page:last-child{page-break-after:auto;break-after:auto}
header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #173f78;padding-bottom:3mm}
.brand{font-size:25pt;color:#173f78;font-weight:900}
.headtext{text-align:right;font-size:10pt;line-height:1.25}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:2mm 3mm;margin:4mm 0}
.field{border:1px solid #d1dae5;border-radius:2mm;padding:2mm 3mm;min-height:12mm}
.tag{font-size:7.5pt;color:#64758a}
.value{font-size:11.5pt;line-height:1.15;font-weight:800;overflow-wrap:anywhere}
.obs{border:2px solid #173f78;border-radius:2mm;padding:1.5mm 3mm;margin:-2mm 0 2mm}
.obs .value{font-size:14pt}
.img{height:43mm;flex-shrink:0;border:1px solid #ccd6e1;display:flex;align-items:center;justify-content:center;margin:2mm 0;overflow:hidden}
.img img{width:100%;height:100%;object-fit:contain}
.qline{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3mm;margin-top:1mm}
.qline>div{background:#f0f4f9;padding:3mm;border-radius:2mm;min-height:15mm}
.qty{font-size:20pt;font-weight:900}
.qline .value{font-size:10.5pt}
.form-section{margin-top:3.5mm;break-inside:avoid;flex-shrink:0}
.form-title{background:#e9eef6;border:1px solid #aebed0;padding:1.5mm 2mm;font-size:9pt;font-weight:700}
.form-date{text-align:right;font-size:8pt;margin:1mm 0}
.form-table{width:100%;min-width:0;border-collapse:collapse;table-layout:fixed}
.form-table th,.form-table td{border:1px solid #b8c6d5;font-size:8pt;padding:1mm 2mm}
.form-table th{background:#f0f4f9;position:static;text-align:center;height:6mm}
.form-table td{height:8mm}
.foot{margin-top:auto;padding-top:4mm;display:flex;gap:10mm;flex-shrink:0}
.foot>div{flex:1;border-top:1px solid #444;text-align:center;padding-top:2mm;font-size:8.5pt}
.toolbar{padding:12px;text-align:center;background:#e9eef4}
.toolbar button{padding:10px 20px}
@media screen{body{background:#eee}.page{margin:15px auto;box-shadow:0 2px 16px #aaa}}
@media print{.toolbar{display:none}html,body{width:210mm} .page{margin:0;box-shadow:none;print-color-adjust:exact;-webkit-print-color-adjust:exact}}
`;
  const pages = result.items.map((x, i) => `<article class="page"><header><div class="brand">FENIX</div><div class="headtext"><b>ROMANEIO DE FACÇÃO</b><br>Variação ${i + 1} de ${result.items.length}</div></header><div class="meta"><div class="field"><div class="tag">Facção</div><div class="value">${esc(result.facName)}</div></div><div class="field"><div class="tag">Data do envio</div><div class="value">${date(result.date)}</div></div><div class="field"><div class="tag">Lote</div><div class="value">${esc(x.lot)}</div></div><div class="field"><div class="tag">Sublote</div><div class="value">${esc(x.sub)}</div></div><div class="field"><div class="tag">Produto</div><div class="value">${esc(x.product)}</div></div><div class="field"><div class="tag">Previsão de retorno</div><div class="value">${date(result.due)}</div></div></div>${result.obs ? `<div class="obs"><div class="tag">Observação</div><div class="value">${esc(result.obs)}</div></div>` : ''}<div class="img">${images[x.product] ? `<img src="${esc(images[x.product])}" alt="Produto">` : '<span>IMAGEM DO PRODUTO NÃO DISPONÍVEL</span>'}</div><div class="meta"><div class="field"><div class="tag">Cor</div><div class="value">${esc(x.color)}</div></div><div class="field"><div class="tag">Tamanho</div><div class="value">${esc(x.grade)}</div></div></div><div class="qline"><div><div class="tag">Quantidade enviada</div><div class="qty">${ints(x.qty)}</div></div><div><div class="tag">Valor cima / baixo</div><div class="value">${(x.top === null || x.top === undefined) ? (x.unit === undefined ? '—' : money(x.unit)) : money(x.top)} / ${(x.bottom === null || x.bottom === undefined) ? '—' : money(x.bottom)}</div></div><div><div class="tag">Valor do envio</div><div class="value">${money(x.total)}</div></div></div><section class="form-section"><div class="form-title">INFORMAÇÕES - COSTURA</div><div class="form-date">Data: ____/____/______</div><table class="form-table"><thead><tr><th style="width:25%">Quantidade</th><th>Observação</th></tr></thead><tbody><tr><td></td><td></td></tr><tr><td></td><td></td></tr></tbody></table></section><section class="form-section"><div class="form-title">CONFERÊNCIA</div><div class="form-date">Data: ____/____/______</div><table class="form-table"><thead><tr><th style="width:18%">Quantidade</th><th style="width:18%">Defeito</th><th style="width:18%">Conserto</th><th>Motivo</th></tr></thead><tbody><tr><td></td><td></td><td></td><td></td></tr><tr><td></td><td></td><td></td><td></td></tr></tbody></table></section><div class="foot"><div>Responsável pelo envio</div><div>Responsável pela facção</div></div></article>`).join('');
  win.document.open();
  win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Romaneio FENIX ${esc(result.token)}</title><style>${css}</style></head><body><div class="toolbar"><button onclick="window.print()">Imprimir / Salvar PDF A4</button></div>${pages}</body></html>`);
  win.document.close(); win.focus();
}
