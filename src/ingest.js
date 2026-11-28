// Read PDF / XLSX in the browser, build a page-addressed corpus, verify quotes, mask/unmask.
import * as pdfjs from './lib/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./lib/pdf.worker.min.mjs', import.meta.url).href;

export const norm = s => String(s ?? '').normalize('NFKC').replace(/[­​]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
const loose = s => norm(s).replace(/[^\p{L}\p{N}%.]+/gu, '');
const IMG_TEXT_LIMIT = 400;
export const pdfCache = new Map(); // fileId -> pdfjs document (for rendering)

export async function readFile(file, id) {
  const buf = await file.arrayBuffer();
  const name = file.name, ext = name.toLowerCase().split('.').pop();
  if (ext === 'pdf') return readPdf(buf, name, id);
  if (ext === 'xlsx' || ext === 'xlsm') return readXlsx(buf, name, id);
  if (ext === 'csv' || ext === 'txt') { const t = new TextDecoder().decode(buf); return { id, name, kind: 'text', pages: [{ n: 1, printed: '-', text: t }], cells: [] }; }
  throw new Error(`Desteklenmeyen dosya türü: ${name}`);
}

async function readPdf(buf, name, id) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
  pdfCache.set(id, doc);
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i); const tc = await pg.getTextContent();
    let text = ''; for (const it of tc.items) { text += it.str; text += it.hasEOL ? '\n' : (it.str && !it.str.endsWith(' ') ? ' ' : ''); }
    text = text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
    const m = text.match(/\b(?:Page|Sheet|Sayfa|Sh\.)\s*([ivxlc]+|\d+)\b(?![\s\S]*\b(?:Page|Sheet|Sayfa)\s*(?:[ivxlc]+|\d+)\b)/i);
    pages.push({ n: i, printed: m ? m[1] : '-', text, visual: text.replace(/\s/g, '').length < IMG_TEXT_LIMIT, scanned: text.replace(/\s/g, '').length < 40 });
  }
  return { id, name, kind: 'pdf', pages, cells: [] };
}

async function readXlsx(buf, name, id) {
  const zip = await window.JSZip.loadAsync(buf);
  const P = new DOMParser(), X = async p => { const f = zip.file(p); return f ? P.parseFromString(await f.async('string'), 'application/xml') : null; };
  const ss = await X('xl/sharedStrings.xml'); const shared = ss ? [...ss.getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const wb = await X('xl/workbook.xml'), rels = await X('xl/_rels/workbook.xml.rels');
  const relMap = {}; [...rels.getElementsByTagName('Relationship')].forEach(r => relMap[r.getAttribute('Id')] = r.getAttribute('Target'));
  const cells = [], pages = [];
  for (const sh of wb.getElementsByTagName('sheet')) {
    const sname = sh.getAttribute('name'), rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let target = relMap[rid] || ''; target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\.\//, '');
    const sx = await X(target); if (!sx) continue;
    const rows = {};
    for (const c of sx.getElementsByTagName('c')) {
      const addr = c.getAttribute('r'), t = c.getAttribute('t'); const v = c.getElementsByTagName('v')[0], f = c.getElementsByTagName('f')[0];
      let val = t === 's' ? shared[+v?.textContent] : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map(x => x.textContent).join('') : v?.textContent;
      if (val == null && !f) continue;
      const cell = { sheet: sname, addr, v: val ?? '', f: f ? '=' + f.textContent : '' }; cells.push(cell);
      const rn = addr.replace(/[A-Z]+/, ''); (rows[rn] ||= []).push(cell);
    }
    const text = Object.keys(rows).sort((a, b) => a - b).map(rn => `Row ${rn}: ` + rows[rn].map(c => `${c.addr}=${c.v === '' ? '(boş)' : c.v}${c.f ? ` [formül ${c.f}]` : ''}`).join(' ; ')).join('\n');
    pages.push({ n: pages.length + 1, sheet: sname, printed: '-', text });
  }
  return { id, name, kind: 'xlsx', pages, cells };
}

export async function renderPage(fileId, n, scale = 1.5, canvas) {
  const doc = pdfCache.get(fileId); if (!doc) return null;
  const pg = await doc.getPage(n), vp = pg.getViewport({ scale });
  const c = canvas || document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; return c;
}
export const pageJpeg = async (fileId, n) => { const c = await renderPage(fileId, n, 1.6); return c && new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); };

// corpus with document labels D1..Dn
export function corpus(files, mask) {
  return files.map((f, i) => {
    const head = `### D${i + 1} | dosya: ${f.name} | tür: ${f.kind.toUpperCase()}${f.kind === 'pdf' ? ` | ${f.pages.length} sayfa` : ''}`;
    const body = f.pages.map(p => f.kind === 'xlsx' ? `[D${i + 1} sayfa(sheet) "${p.sheet}"]\n${mask(p.text)}`
      : `[D${i + 1} PDF s.${p.n} | basılı s.${p.printed}${p.scanned ? ' | METİN YOK - TARANMIŞ/GÖRSEL SAYFA, görüntü ekte' : p.visual ? ' | az metin, sayfa görüntüsü ekte' : ''}]\n${mask(p.text) || '(metin katmanı yok)'}`).join('\n\n');
    return head + '\n' + body;
  }).join('\n\n');
}

// verify a source {doc:'D2', pdf_page, cell, quote}; returns {status, page, printed, note}
export function verifySource(files, s) {
  const di = parseInt(String(s.doc || '').replace(/\D/g, ''), 10) - 1, f = files[di];
  if (!f) return { status: 'belge yok', note: 'Belge etiketi bulunamadı' };
  const q = String(s.quote || '').trim();
  if (f.kind === 'xlsx') {
    const addr = String(s.cell || s.clause || '').replace(/^.*!/, '').replace(/\$/g, '').toUpperCase();
    const c = f.cells.find(c => c.addr === addr && (!s.sheet || c.sheet === s.sheet)) || f.cells.find(c => c.addr === addr);
    if (c && q && norm(String(c.v)).includes(norm(q))) return { status: 'doğrulandı', page: c.sheet, printed: '-', cell: c.addr };
    const hit = q && f.cells.find(c => norm(String(c.v)).includes(norm(q)));
    if (hit) return { status: 'konum düzeltildi', page: hit.sheet, printed: '-', cell: hit.addr, note: `Alıntı ${hit.sheet}!${hit.addr} hücresinde (model ${addr || '?'} dedi)` };
    return { status: q ? 'bulunamadı' : 'alıntı yok', note: 'Hücre/alıntı eşleşmedi' };
  }
  if (!q) { const pg = f.pages[(s.pdf_page || 1) - 1]; return (s.visual || pg?.visual) ? { status: 'görsel', page: s.pdf_page, printed: pg?.printed, note: 'Sayfa görüntüsünden okundu; elle teyit edin' } : { status: 'alıntı yok', page: s.pdf_page, printed: pg?.printed }; }
  const nq = norm(q), lq = loose(q);
  const want = +s.pdf_page; const order = f.pages.slice().sort((a, b) => (a.n === want ? -1 : b.n === want ? 1 : 0));
  for (const p of order) {
    if (norm(p.text).includes(nq) || (lq.length > 12 && loose(p.text).includes(lq)))
      return p.n === want ? { status: 'doğrulandı', page: p.n, printed: p.printed } : { status: 'konum düzeltildi', page: p.n, printed: p.printed, note: `Alıntı PDF s.${p.n}'de (model s.${want || '?'} dedi)` };
  }
  const pg = f.pages[want - 1];
  if (pg?.visual) return { status: 'görsel', page: want, printed: pg.printed, note: 'Sayfa görüntü olarak okundu; metin içinde doğrulanamaz - elle teyit edin' };
  return { status: 'bulunamadı', page: want || '?', printed: pg?.printed ?? '?', note: 'Alıntı belge metninde yok' };
}

// masking: project codes / user terms and prices. Map kept only in memory/local browser.
export function makeMasker(cfg, files) {
  const map = new Map(), rev = new Map(); let k = 0;
  const tok = (val, kind) => { if (!map.has(val)) { const t = `[${kind}-${++k}]`; map.set(val, t); rev.set(t, val); } return map.get(val); };
  if (!cfg?.enabled) return { mask: s => s, unmask: x => x, count: () => 0, entries: () => [] };
  const terms = (cfg.terms || []).map(t => t.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  const priceCols = new Set();
  for (const f of files) for (const c of f.cells) if (/price|fiyat|total|tutar|amount|cost|bedel/i.test(String(c.v))) priceCols.add(f.id + '|' + c.sheet + '|' + c.addr.replace(/\d+/, ''));
  const priceVals = new Set();
  for (const f of files) for (const c of f.cells) if (priceCols.has(f.id + '|' + c.sheet + '|' + c.addr.replace(/\d+/, '')) && /^-?\d[\d.,]*$/.test(String(c.v).trim())) priceVals.add(String(c.v).trim());
  const cur = /(?:€|\$|£|₺)\s?\d[\d.,]*|\d[\d.,]*\s?(?:EUR|USD|TRY|TL|GBP|€|₺)\b/g;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mask = s => {
    let out = String(s ?? '');
    for (const t of terms) out = out.replace(new RegExp(esc(t), 'gi'), m => tok(m, 'PRJ'));
    out = out.replace(cur, m => tok(m, 'FİYAT'));
    for (const v of priceVals) out = out.replace(new RegExp(`(=)${esc(v)}(?=\\s|;|$)`, 'g'), (m, eq) => eq + tok(v, 'FİYAT'));
    return out;
  };
  const unmaskStr = s => String(s).replace(/\[(?:PRJ|FİYAT)-\d+\]/g, t => rev.get(t) ?? t);
  const unmask = x => typeof x === 'string' ? unmaskStr(x) : Array.isArray(x) ? x.map(unmask) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([a, b]) => [a, unmask(b)])) : x;
  return { mask, unmask, count: () => map.size, entries: () => [...map.entries()] };
}
