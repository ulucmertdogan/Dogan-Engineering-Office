// Excel (.xlsx, written directly with JSZip) and Word (.docx via docx library) outputs.
const T = {
  tr: { req: 'Gereksinim ve teyit', dev: 'Teknik sapmalar', con: 'Çelişkiler', q: 'Açık sorular', calc: 'Hesaplar', dec: 'Kararlar ve geçmiş', data: 'Veri akışı',
    H: ['ID', 'Önem', 'Kategori', 'Kalem', 'Belge gereksinimi', 'Mühendislik yorumu', 'Varsayım', 'Doğrulanmış hesap', 'İç Satış durumu', 'Teknik Kalite', 'Belge', 'Rev', 'PDF s.', 'Basılı s.', 'Madde / hücre', 'Kaynak alıntı', 'Kaynak kontrolü', 'Kullanıcı teyidi', 'Kullanıcı notu', 'Öneri'],
    title: 'Şartname Değerlendirme Raporu', exec: 'Yönetici özeti', decide: 'Karar gereken konular', tech: 'Teknik değerlendirme', strat: 'Teklif stratejisi', risks: 'Açık riskler', qs: 'Teklif öncesi sorular', annex: 'Ek: Kaynak doğrulama ve veri akışı', rec: 'Öneri', why: 'Gerekçeler', alt: 'Alternatifler' },
  en: { req: 'Requirements & confirmation', dev: 'Technical deviations', con: 'Conflicts', q: 'Open questions', calc: 'Calculations', dec: 'Decisions & history', data: 'Data flow',
    H: ['ID', 'Severity', 'Category', 'Item', 'Document requirement', 'Engineering interpretation', 'Assumption', 'Verified calculation', 'Inside Sales status', 'Technical Quality', 'Document', 'Rev', 'PDF p.', 'Printed p.', 'Clause / cell', 'Source quote', 'Source check', 'User confirmation', 'User note', 'Recommendation'],
    title: 'Specification Review Report', exec: 'Executive summary', decide: 'Decisions required', tech: 'Technical evaluation', strat: 'Bid strategy', risks: 'Open risks', qs: 'Questions before bid', annex: 'Annex: Source verification and data flow', rec: 'Recommendation', why: 'Rationale', alt: 'Alternatives' },
};
const xe = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const colL = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; };
const sevStyle = v => ({ Kritik: 3, Critical: 3, Önemli: 4, Major: 4, Bilgi: 5, Info: 5 }[v] || 2);

function sheetXml(rows, widths) {
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const body = rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => {
    const ref = colL(ci) + (ri + 1), st = ri === 0 ? 1 : (ci === 1 ? sevStyle(v) : 2);
    return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}" s="${st}"><v>${v}</v></c>` : `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
  }).join('') + '</row>').join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${body}</sheetData>${rows.length > 1 ? `<autoFilter ref="A1:${colL(rows[0].length - 1)}${rows.length}"/>` : ''}</worksheet>`;
}
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font></fonts><fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDFE6EE"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF8D7DA"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF3CD"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFD1E7DD"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFB0B7C3"/></left><right style="thin"><color rgb="FFB0B7C3"/></right><top style="thin"><color rgb="FFB0B7C3"/></top><bottom style="thin"><color rgb="FFB0B7C3"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export async function buildXlsx(sheets) {
  const z = new window.JSZip();
  z.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  z.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  z.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xe(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${sheets.map((s, i) => s.rows.length > 1 ? `` : '').join('')}</workbook>`);
  z.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  z.file('xl/styles.xml', STYLES);
  sheets.forEach((s, i) => z.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows, s.widths || s.rows[0].map(() => 18))));
  return z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

const srcLine = (s, files) => { const f = files[parseInt(String(s.doc).replace(/\D/g, ''), 10) - 1]; return [f?.name || s.doc, f?.rev || '', s.v?.page ?? s.pdf_page ?? '', s.v?.printed ?? s.printed_page ?? '', [s.clause, s.cell && `${s.sheet ? s.sheet + '!' : ''}${s.cell}`].filter(Boolean).join(' / '), s.quote || '', s.v ? s.v.status + (s.v.note ? ' - ' + s.v.note : '') : '']; };
const calcText = f => f.calcResult ? (f.calcResult.error ? f.calcResult.error : `${f.calc?.label ? f.calc.label + ': ' : ''}${f.calcResult.value} ${f.calcResult.unit} | ${f.calcResult.formula}${f.calcResult.pass == null ? '' : f.calcResult.pass ? ' → UYGUN' : ' → UYGUN DEĞİL'}`) : '';

export async function excelReport(p, lang = 'tr') {
  const L = T[lang], files = p.files;
  const rows = [L.H];
  for (const f of p.findings) {
    const srcs = f.sources?.length ? f.sources : [{}];
    srcs.forEach((s, k) => rows.push([k ? '' : f.id, k ? '' : f.severity, k ? '' : f.category, k ? '' : f.item, k ? '' : f.requirement, k ? '' : f.interpretation, k ? '' : f.assumption || '', k ? '' : calcText(f), k ? '' : f.status_claim || '', k ? '' : (f.review ? `${f.review.verdict}: ${f.review.tk_reading}` : f.origin === 'TK' ? 'Teknik Kalite bulgusu' : ''), ...srcLine(s, files), k ? '' : (f.user?.status || 'Açık'), k ? '' : (f.user?.note || ''), k ? '' : f.recommendation || '']));
  }
  const sub = cats => [L.H.slice(0, 8).concat([L.H[19], L.H[17]]), ...p.findings.filter(f => cats.includes(f.category)).map(f => [f.id, f.severity, f.category, f.item, f.requirement, f.interpretation, f.assumption || '', calcText(f), f.recommendation || '', f.user?.status || 'Açık'])];
  const qs = [['#', lang === 'en' ? 'To' : 'Kime', lang === 'en' ? 'Question' : 'Soru', lang === 'en' ? 'Before bid' : 'Teklif öncesi', lang === 'en' ? 'Findings' : 'Bulgular']];
  let qi = 0; for (const f of p.findings) for (const q of f.questions || []) qs.push([++qi, q.to, q.text, q.before_bid ? '✓' : '', f.id]);
  for (const q of p.card?.questions_before_bid || []) qs.push([++qi, q.to, q.text, '✓', (q.finding_ids || []).join(', ')]);
  const calcs = [['ID', lang === 'en' ? 'Calculation' : 'Hesap', lang === 'en' ? 'Inputs' : 'Girdiler', lang === 'en' ? 'Result' : 'Sonuç', lang === 'en' ? 'Unit' : 'Birim', lang === 'en' ? 'Formula' : 'Formül', lang === 'en' ? 'Verdict' : 'Sonuç durumu']];
  for (const f of p.findings) if (f.calc) calcs.push([f.id, f.calc.label || f.calc.type, JSON.stringify(f.calc.inputs), f.calcResult?.value ?? '', f.calcResult?.unit ?? '', f.calcResult?.formula || f.calcResult?.error || '', f.calcResult?.pass == null ? '-' : f.calcResult.pass ? 'UYGUN' : 'UYGUN DEĞİL']);
  const dec = [[lang === 'en' ? 'Time' : 'Zaman', lang === 'en' ? 'Event' : 'Olay', lang === 'en' ? 'Detail' : 'Detay']];
  for (const d of p.card?.decisions || []) dec.push(['', `${d.id}: ${d.question}`, `${lang === 'en' ? 'Options' : 'Seçenekler'}: ${(d.options || []).join(' / ')} | ${lang === 'en' ? 'Recommended' : 'Önerilen'}: ${d.recommended || ''} | ${lang === 'en' ? 'User answer' : 'Kullanıcı yanıtı'}: ${p.answers?.[d.id] || '-'}`]);
  for (const h of p.history || []) dec.push([h.at, h.type, h.text]);
  const data = [[lang === 'en' ? 'Time' : 'Zaman', lang === 'en' ? 'Role' : 'Rol', lang === 'en' ? 'Model requested' : 'İstenen model', lang === 'en' ? 'Model applied' : 'Uygulanan model', lang === 'en' ? 'Documents' : 'Belgeler', lang === 'en' ? 'Characters' : 'Karakter', lang === 'en' ? 'Page images' : 'Sayfa görüntüsü', lang === 'en' ? 'Masked items' : 'Maskelenen']];
  for (const d of p.dataLog || []) data.push([d.at, d.role, d.model, d.applied || '', d.docs, d.chars, d.images, d.masked]);
  return buildXlsx([
    { name: L.req, rows, widths: [8, 9, 13, 18, 40, 45, 25, 34, 12, 40, 30, 7, 7, 8, 14, 45, 26, 13, 20, 40] },
    { name: L.dev, rows: sub(['Sapma', 'Uygunsuzluk', 'Onay-Sertifika']), widths: [8, 9, 13, 18, 40, 45, 25, 34, 40, 13] },
    { name: L.con, rows: sub(['Çelişki']), widths: [8, 9, 13, 18, 40, 45, 25, 34, 40, 13] },
    { name: L.q, rows: qs, widths: [5, 12, 80, 12, 14] },
    { name: L.calc, rows: calcs, widths: [8, 30, 50, 10, 8, 60, 14] },
    { name: L.dec, rows: dec, widths: [20, 50, 90] },
    { name: L.data, rows: data, widths: [20, 22, 18, 22, 50, 10, 12, 10] },
  ]);
}

export async function wordReport(p, lang = 'tr') {
  const D = window.docx, L = T[lang], c = p.card || {};
  const H = (t, l = D.HeadingLevel.HEADING_1) => new D.Paragraph({ text: t, heading: l, spacing: { before: 240, after: 120 } });
  const Pp = (t, o = {}) => new D.Paragraph({ children: [new D.TextRun({ text: String(t ?? ''), ...o })], spacing: { after: 100 } });
  const B = t => new D.Paragraph({ text: String(t ?? ''), bullet: { level: 0 } });
  const cell = (t, bold, fill) => new D.TableCell({ margins: { top: 40, bottom: 40, left: 60, right: 60 }, children: [new D.Paragraph({ children: [new D.TextRun({ text: String(t ?? ''), bold, size: 18 })] })], shading: fill ? { fill, type: D.ShadingType.CLEAR, color: 'auto' } : undefined });
  const table = (head, rows, cw) => new D.Table({ width: { size: 100, type: D.WidthType.PERCENTAGE }, ...(cw ? { columnWidths: cw, layout: D.TableLayoutType.FIXED } : {}), rows: [new D.TableRow({ tableHeader: true, children: head.map(h => cell(h, true, 'DFE6EE')) }), ...rows.map(r => new D.TableRow({ children: r.map((v, i) => cell(v, false, i === 1 ? ({ Kritik: 'F8D7DA', Önemli: 'FFF3CD', Bilgi: 'D1E7DD' }[v]) : undefined)) }))] });
  const kids = [
    new D.Paragraph({ text: L.title, heading: D.HeadingLevel.TITLE }),
    Pp(`${p.name} | ${new Date().toLocaleString(lang === 'en' ? 'en-GB' : 'tr-TR')}`, { color: '555555' }),
    Pp((lang === 'en' ? 'Documents: ' : 'Belgeler: ') + p.files.map((f, i) => `D${i + 1} ${f.name}${f.rev ? ' Rev.' + f.rev : ''}`).join('; '), { size: 18 }),
    H(L.exec), Pp(c.headline, { bold: true }), Pp(`${L.rec}: ${c.recommendation || ''}`), H(L.why, D.HeadingLevel.HEADING_2), ...(c.rationale || []).map(B),
    H(L.decide), ...(c.decisions || []).flatMap(d => [Pp(`${d.id}. ${d.question}`, { bold: true }), Pp(`${lang === 'en' ? 'Options' : 'Seçenekler'}: ${(d.options || []).join(' / ')}  |  ${lang === 'en' ? 'Recommended' : 'Önerilen'}: ${d.recommended || '-'}  |  ${lang === 'en' ? 'Your answer' : 'Yanıtınız'}: ${p.answers?.[d.id] || (lang === 'en' ? 'pending' : 'bekliyor')}`)]),
    H(L.tech),
    table(['ID', lang === 'en' ? 'Severity' : 'Önem', lang === 'en' ? 'Item' : 'Kalem', lang === 'en' ? 'Finding and evaluation' : 'Bulgu ve değerlendirme', lang === 'en' ? 'Source' : 'Kaynak', lang === 'en' ? 'Status' : 'Durum'],
      p.findings.map(f => [f.id, f.severity, f.item, [f.requirement, f.interpretation, f.assumption && ((lang === 'en' ? 'Assumption: ' : 'Varsayım: ') + f.assumption), calcText(f), f.review && `TK: ${f.review.verdict} - ${f.review.tk_reading}`].filter(Boolean).join('\n'), (f.sources || []).map(s => { const l = srcLine(s, p.files); return `${l[0]} s.${l[2]} (${l[3]}) ${l[4]}`; }).join('\n'), f.user?.status || 'Açık']), [650, 800, 1400, 4150, 2200, 700]),
    H(L.strat), ...(p.sales?.offer_options || []).flatMap(o => [Pp(`${o.name} (${o.compliance})`, { bold: true }), Pp(o.description), Pp((lang === 'en' ? 'Conditions: ' : 'Koşullar: ') + (o.conditions || ''))]),
    H(L.alt, D.HeadingLevel.HEADING_2), ...(c.alternatives || []).map(a => B(`${a.name}: ${a.when} | + ${a.pros} | − ${a.cons} | ${a.impact}`)),
    H(L.risks), ...(c.open_risks || []).map(r => B(`[${r.severity}] ${r.risk} (${(r.finding_ids || []).join(', ')})`)),
    ...(c.disagreements?.length ? [H(lang === 'en' ? 'Diverging views' : 'Farklı görüşler', D.HeadingLevel.HEADING_2), ...c.disagreements.map(d => B(`${d.finding_id}: İS: ${d.sales_view} | TK: ${d.quality_view} | ${lang === 'en' ? 'To close' : 'Kapanış'}: ${d.needed_to_close}`))] : []),
    H(L.qs), ...(c.questions_before_bid || []).map(q => B(`${q.to}: ${q.text}`)),
    H(L.annex), Pp(lang === 'en' ? 'Each quote was searched in the original document text by software. "Visual" sources were read from page images and need manual confirmation.' : 'Her alıntı yazılım tarafından orijinal belge metninde arandı. "Görsel" kaynaklar sayfa görüntüsünden okundu; elle teyit gerekir.', { size: 18 }),
    ...(p.dataLog || []).map(d => B(`${d.at} | ${d.role} | ${d.applied || d.model} | ${d.docs} | ${d.chars} ${lang === 'en' ? 'chars' : 'karakter'}, ${d.images} ${lang === 'en' ? 'images' : 'görüntü'}, ${d.masked} ${lang === 'en' ? 'masked' : 'maskeli'}`)),
  ];
  const doc = new D.Document({ styles: { default: { document: { run: { font: 'Calibri', size: 21 } } } }, sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } }, children: kids }] });
  return D.Packer.toBlob(doc);
}
