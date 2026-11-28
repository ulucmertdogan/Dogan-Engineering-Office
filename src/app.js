import * as O from './office.js';
import { readFile, corpus, verifySource, makeMasker, pageJpeg, renderPage, pdfCache, norm } from './ingest.js';
import { runCalc } from './calc.js';
import { ROLES, MODEL_CHOICES, DEFAULT_MODELS, salesPrompt, qualityPrompt, gmPrompt, gamePrompt, gameChangePrompt, parseJSON } from './agents.js';
import { excelReport, wordReport } from './export.js';

{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowStr = () => new Date().toLocaleString('tr-TR');
const uidGen = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const toast = (m, ms = 3500) => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.h); toast.h = setTimeout(() => t.style.display = 'none', ms); };
const STL = { idle: 'Boşta', reading: 'Belge inceleniyor', checking: 'Teknik kontrolde', waiting: 'Karar bekliyor', done: 'Tamamlandı', working: 'Çalışıyor', error: 'Hata' };

// ---------- settings (this browser only) ----------
const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const settings = Object.assign({ models: { ...DEFAULT_MODELS }, lang: 'tr', mask: { enabled: false, terms: [] }, keepPdf: true }, LS.get('dmo.settings', {}));
settings.models = { ...DEFAULT_MODELS, ...settings.models };
const saveSettings = () => LS.set('dmo.settings', settings);

// ---------- capabilities ----------
const cap = { sample: null, db: null, user: null, downloads: null, assets: null, uid: null, limits: null };
const capReady = (async () => {
  if (!window.claude?.use) return;
  const [s, d, u, dl, a] = await Promise.all(['sample', 'db', 'user', 'downloads', 'assets'].map(n => window.claude.use(n).catch(() => null)));
  Object.assign(cap, { sample: s, db: d, user: u, downloads: dl, assets: a });
  if (u) cap.uid = await u.id().catch(() => null);
  if (s) cap.limits = await s.limits().catch(() => null);
})();

// ---------- state ----------
let P = null;              // current project
let projects = [];         // index [{id,name,updatedAt,stage}]
let sel = null;            // selected staff key
let tab = 'card';
let pendingFiles = [];     // File objects in upload dialog
let staged = null;         // {files, masker, prompt preview}
const progress = {};       // role -> {chars, note}
let ctl = null;            // AbortController for running call
let game = { ideas: [], tasks: [], plan: '', proposals: [], busy: false };
const gcode = { state: 'idle', text: '', meta: null };
let nights = [];
let gDraft = ''; // survives side-panel re-renders // Pumpz source copy published with this page

// ---------- persistence ----------
const base = () => `data/users/${cap.uid}`;
const CH = 180000;
const chunks = s => { const a = []; for (let i = 0; i < s.length; i += CH) a.push(s.slice(i, i + CH)); return a.length ? a : ['']; };
let saveTimer = null, saving = Promise.resolve();
function save() { if (!P) return; P.updatedAt = Date.now(); clearTimeout(saveTimer); saveTimer = setTimeout(() => { saving = saving.then(doSave).catch(e => console.warn(e)); }, 700); }
const slim = p => ({ ...p, files: p.files.map(({ pages, cells, blob, ...f }) => f) });
async function doSave() {
  const p = P; if (!p) return;
  const idx = projects.find(x => x.id === p.id); if (idx) Object.assign(idx, { name: p.name, updatedAt: p.updatedAt, stage: p.stage }); else projects.unshift({ id: p.id, name: p.name, updatedAt: p.updatedAt, stage: p.stage });
  if (!cap.db || !cap.uid) { renderProjSel(); return; }
  const parts = chunks(JSON.stringify(slim(p)));
  for (let i = 0; i < parts.length; i++) await cap.db.doc(`${base()}/${p.id}/parts/c${i}`).set({ s: parts[i] });
  await cap.db.collection(base()).doc(p.id).set({ name: p.name, updatedAt: p.updatedAt, stage: p.stage, parts: parts.length, kind: 'project' });
  renderProjSel();
}
async function saveFiles(p) {
  if (!cap.db || !cap.uid) return;
  for (const f of p.files) {
    const parts = chunks(JSON.stringify({ pages: f.pages, cells: f.cells })); f.parts = parts.length;
    for (let i = 0; i < parts.length; i++) await cap.db.doc(`${base()}/${p.id}/files/${f.id}_${i}`).set({ s: parts[i] });
  }
}
async function loadIndex() {
  if (!cap.db || !cap.uid) return;
  try { const snap = await cap.db.collection(base()).orderBy('updatedAt', 'desc').limit(60).get(); projects = snap.docs.filter(d => d.data().kind === 'project').map(d => ({ id: d.id, ...d.data() })); }
  catch (e) { console.warn(e); }
  try { const g = await cap.db.doc(`${base()}/game`).get(); if (g.exists) game = { ...game, ...JSON.parse(g.data().s || '{}'), busy: false }; game.proposals ||= []; } catch {}
  try { const n = await cap.db.collection('nights').orderBy('date', 'desc').limit(14).get(); nights = n.docs.map(d => ({ id: d.id, ...d.data() })); } catch (e) { console.warn('nights', e); }
  renderProjSel();
}
async function loadProject(id) {
  const meta = projects.find(p => p.id === id); if (!meta || !cap.db) return;
  toast('Proje yükleniyor...');
  let s = ''; for (let i = 0; i < (meta.parts || 1); i++) { const d = await cap.db.doc(`${base()}/${id}/parts/c${i}`).get(); s += d.exists ? d.data().s : ''; }
  const p = JSON.parse(s);
  for (const f of p.files) { let t = ''; for (let i = 0; i < (f.parts || 1); i++) { const d = await cap.db.doc(`${base()}/${id}/files/${f.id}_${i}`).get(); t += d.exists ? d.data().s : ''; } try { Object.assign(f, JSON.parse(t)); } catch { f.pages = []; f.cells = []; } }
  P = p; sel = null; renderAll(); toast('Proje yüklendi');
}
async function saveGame() { if (!cap.db || !cap.uid) return; const { busy, ...g } = game; while (JSON.stringify(g).length > 170000 && (g.proposals.length > 1 || g.ideas.length > 1)) { if (g.ideas.length > 1) g.ideas = g.ideas.slice(1); else g.proposals = g.proposals.slice(1); } game.ideas = g.ideas; game.proposals = g.proposals; await cap.db.doc(`${base()}/game`).set({ s: JSON.stringify(g) }).catch(() => {});
  const notes = { open_tasks: g.tasks.filter(t => !t.done).map(t => t.text).slice(0, 40), recent_ideas: g.ideas.slice(-5).map(i => i.task), updatedAt: Date.now() }; if (JSON.stringify(notes) !== saveGame.last) { saveGame.last = JSON.stringify(notes); await cap.db.doc('nightctx/pumpz').set(notes).catch(e => console.warn('nightctx', e)); } }

// ---------- staff status from real task state ----------
const AFTER = { sales: ['quality', 'gm', 'decision', 'done'], quality: ['gm', 'decision', 'done'] };
function status() {
  const s = { gm: 'idle', sales: 'idle', quality: 'idle', finance: 'idle', game: game.busy ? 'working' : nights[0] && nights[0].id !== game.seenNight ? 'done' : 'idle' };
  if (!P) return s;
  const st = P.stage, err = P.error?.role;
  if (st === 'sales') s.sales = 'reading'; else if (AFTER.sales.includes(st)) s.sales = 'done';
  if (st === 'quality') s.quality = 'checking'; else if (AFTER.quality.includes(st)) s.quality = 'done';
  if (st === 'gm') s.gm = 'working'; else if (st === 'decision') s.gm = 'waiting'; else if (st === 'done') s.gm = 'done';
  if (P.finance) s.finance = P.finance.status;
  if (err) s[err] = 'error';
  return s;
}
function officeState() {
  const f = P?.findings || [];
  const open = f.filter(x => (x.user?.status || 'Açık') === 'Açık').length, fix = f.filter(x => x.user?.status === 'Düzeltme gerekli').length, ok = f.filter(x => x.user?.status === 'Teyit edildi').length;
  return { status: status(), docs: P?.files?.length || 0, board: { todo: Math.ceil(open / 3), doing: fix, done: Math.ceil(ok / 3) }, cards: P?.card ? 2 : 1 };
}

// ---------- office ----------
const canvas = $('#office'); O.attach(canvas);
const room = $('#room');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
function drawOffice() { O.render(officeState(), reduce ? 0 : performance.now()); }
setInterval(() => { if (!document.hidden && !reduce) drawOffice(); }, 120);
function placeTags() {
  room.querySelectorAll('.tag').forEach(t => t.remove());
  const st = status();
  for (const [k, v] of Object.entries(O.STAFF)) {
    const [x, y] = O.P(...v.feet); const t = document.createElement('div'); t.className = 'tag';
    t.style.left = (x / O.W * 100) + '%'; t.style.top = ((y + 3) / O.H * 100) + '%';
    t.innerHTML = `${esc(v.role.replace(' Mühendisi', ''))}${st[k] !== 'idle' ? ` · <b>${esc(STL[st[k]])}</b>` : ''}`; room.appendChild(t);
  }
  const [px, py] = O.PURCHASING_SPOT(); const t = document.createElement('div'); t.className = 'tag'; t.style.left = (px / O.W * 100) + '%'; t.style.top = ((py + 18) / O.H * 100) + '%'; t.textContent = 'Satın Alma · yakında'; room.appendChild(t);
}
canvas.addEventListener('click', e => {
  const r = canvas.getBoundingClientRect(); const k = O.hitTest((e.clientX - r.left) / r.width * O.W, (e.clientY - r.top) / r.height * O.H);
  if (k) select(k);
});
function select(k) { sel = k; renderSide(); renderChips(); if (innerWidth < 980) $('#side').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); }

// ---------- chips & steps ----------
function renderChips() {
  const st = status();
  $('#chips').innerHTML = `<button class="chip" data-k="" aria-pressed="${!sel}">Proje özeti</button>` + Object.entries(O.STAFF).map(([k, v]) => `<button class="chip" data-k="${k}" aria-pressed="${sel === k}"><span class="dot ${st[k]}"></span>${esc(v.role)}</button>`).join('');
}
$('#chips').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) select(b.dataset.k || null); });
function renderSteps() {
  const st = P?.stage || 'none', f = P?.findings || [];
  const conf = f.filter(x => x.user?.status && x.user.status !== 'Açık').length;
  const order = ['new', 'sales', 'quality', 'gm', 'decision', 'done'];
  const at = order.indexOf(st);
  const S = [
    ['Yükle', P ? `${P.files.length} belge` : 'Belge bekleniyor', at >= 1 ? 'ok' : st === 'new' ? 'wait' : ''],
    ['İç Satış', st === 'sales' ? 'Analiz ediyor' : at > 1 ? `${f.filter(x => x.origin !== 'TK').length} bulgu` : '-', st === 'sales' ? 'run' : at > 1 ? 'ok' : ''],
    ['Teknik Kalite', st === 'quality' ? 'Kontrol ediyor' : at > 2 ? `${f.filter(x => x.review).length} kontrol` : '-', st === 'quality' ? 'run' : at > 2 ? 'ok' : ''],
    ['Karar kartı', st === 'gm' ? 'Hazırlanıyor' : st === 'decision' ? 'Kararınız bekleniyor' : st === 'done' ? 'Onaylandı' : '-', st === 'gm' ? 'run' : st === 'decision' ? 'wait' : st === 'done' ? 'ok' : ''],
    ['Kaynak teyidi', f.length ? `${conf}/${f.length} satır` : '-', f.length && conf === f.length ? 'ok' : f.length ? 'wait' : ''],
    ['Çıktılar', P?.exported ? 'İndirildi' : '-', P?.exported ? 'ok' : ''],
  ];
  if (P?.error) S[order.indexOf(P.error.stage) >= 1 ? order.indexOf(P.error.stage) : 1][2] = 'err';
  $('#steps').innerHTML = S.map(([a, b, c]) => `<div class="step ${c}"><b>${a}</b>${esc(b)}</div>`).join('');
}
function renderProjSel() {
  $('#projSel').innerHTML = (projects.length ? '' : '<option value="">Proje yok</option>') + projects.map(p => `<option value="${esc(p.id)}" ${P?.id === p.id ? 'selected' : ''}>${esc(p.name)} · ${esc(stageName(p.stage))}</option>`).join('');
}
const stageName = s => ({ new: 'yüklendi', sales: 'analizde', quality: 'kontrolde', gm: 'karar kartı', decision: 'karar bekliyor', done: 'tamamlandı' }[s] || s || '');
$('#projSel').addEventListener('change', e => { if (e.target.value && e.target.value !== P?.id) loadProject(e.target.value); });

// ---------- side panel ----------
function list(items, f, empty = 'Yok') { return items?.length ? `<ul class="clean">${items.map(f).join('')}</ul>` : `<p class="mute small">${empty}</p>`; }
function fileNames() { return P?.files?.map((f, i) => `D${i + 1} · ${f.name}${f.rev ? ' (Rev. ' + f.rev + ')' : ''}`) || []; }
function findingLi(f) { return `<li><span class="badge ${esc(f.severity)}">${esc(f.severity)}</span> <b>${esc(f.id)}</b> ${esc(f.item)}<div class="small mute">${esc(f.requirement)}</div></li>`; }
function renderSide() {
  const el = $('#side'), st = status();
  if (!sel) { el.innerHTML = overviewHtml(); bindSide(); return; }
  const v = O.STAFF[sel], s = st[sel];
  let h = `<div class="who"><div><h2>${esc(v.name)}</h2><div class="small mute">${esc(v.role)}</div></div><span class="badge st-${s}" style="margin-left:auto">${esc(STL[s])}</span></div>`;
  if (sel === 'game') { el.innerHTML = h + gameHtml(); bindSide(); return; }
  if (!P) { el.innerHTML = h + `<p class="mute">Henüz proje yok. <button class="pri" data-act="new">Belge yükle</button></p>`; bindSide(); return; }
  const f = P.findings || [], pr = progress[sel];
  const prog = pr && ['reading', 'checking', 'working'].includes(s) ? `<div class="prog">Model yanıt yazıyor: ${pr.chars.toLocaleString('tr-TR')} karakter alındı${pr.note ? '\n' + esc(pr.note) : ''}</div><button data-act="stop">Durdur</button>` : '';
  if (sel === 'sales') {
    h += `<h3>Yürüttüğü görev</h3><p>Şartname, BOQ, datasheet ve ek belgeleri birlikte inceliyor; gereksinim, çelişki, eksik bilgi ve teklif seçeneklerini çıkarıyor.</p>${prog}
      <h3>İncelediği belgeler</h3>${list(fileNames(), n => `<li>${esc(n)}</li>`)}
      <h3>Bulgular</h3>${list(f.filter(x => x.origin !== 'TK' && x.severity !== 'Bilgi'), findingLi, 'Analiz bekleniyor')}
      <h3>Teklif seçenekleri</h3>${list(P.sales?.offer_options, o => `<li><b>${esc(o.name)}</b> <span class="badge">${esc(o.compliance)}</span><div class="small">${esc(o.description)}</div><div class="small mute">${esc(o.conditions)}</div></li>`, '-')}
      <h3>Tamamlanamayan kontroller</h3>${list(P.sales?.incomplete_checks, c => `<li>${esc(c.check)}<div class="small mute">${esc(c.reason)} → ${esc(c.needed)}</div></li>`, '-')}
      <div class="row" style="margin-top:10px"><button data-act="rerun-sales" ${busy() ? 'disabled' : ''}>Yeniden analiz et</button><button data-act="work" data-tab="findings">Bulgu tablosu</button></div>`;
  } else if (sel === 'quality') {
    const rv = f.filter(x => x.review), dis = f.filter(x => x.disputed), miss = f.filter(x => x.origin === 'TK');
    const src = f.flatMap(x => x.sources || []); const cnt = k => src.filter(s => s.v?.status === k).length;
    h += `<h3>Yürüttüğü görev</h3><p>Kritik ve önemli bulguları İç Satış'ın yorumunu görmeden orijinal belgelerden bağımsız okuyor; kaçırılan maddeleri arıyor.</p>${prog}
      <h3>Kaynak kontrolü (yazılım)</h3><p class="small"><span class="v-ok">${cnt('doğrulandı')} doğrulandı</span> · <span class="v-fix">${cnt('konum düzeltildi')} konum düzeltildi</span> · <span class="v-vis">${cnt('görsel')} görsel</span> · <span class="v-bad">${cnt('bulunamadı')} bulunamadı</span></p>
      <h3>Görüş ayrılıkları</h3>${list(dis, x => `<li><b>${esc(x.id)}</b> ${esc(x.item)} <span class="badge">${esc(x.review.verdict)}</span><div class="small">${esc(x.review.tk_reading)}</div><div class="small mute">Kapanış: ${esc(x.review.closure)}</div></li>`, rv.length ? 'Ayrılık yok' : 'Kontrol bekleniyor')}
      <h3>Kaçırılan maddeler</h3>${list(miss, findingLi, rv.length ? 'Yok' : '-')}
      <h3>Okunamayanlar</h3>${list(P.unreadable, u => `<li>${esc(u.doc)} s.${esc(u.pdf_page)}: ${esc(u.what)}</li>`, '-')}
      <div class="row" style="margin-top:10px"><button data-act="rerun-quality" ${busy() || !f.length ? 'disabled' : ''}>Yeniden kontrol et</button><button data-act="work" data-tab="findings">Satır teyitleri</button></div>`;
  } else if (sel === 'gm') {
    h += `<h3>Yürüttüğü görev</h3><p>İki mühendisin bulgularını birleştirir, karar kartını hazırlar, kararınızı bekler ve kaydeder.</p>${prog}` + cardHtml(true);
  } else if (sel === 'finance') {
    const fi = P.finance || {};
    h += `<h3>Yürüttüğü görev</h3><p>Fiyat verisi varsa tedarikçi fiyatlarını, dövizi, iskontoyu, nakliye, test ve yedek parça maliyetlerini karşılaştırır.</p>
      <div class="note ${fi.rows?.length ? 'ok' : ''}">${esc(fi.note || 'Proje yüklenince fiyat verisi aranır.')}</div>
      ${fi.rows?.length ? `<table><thead><tr><th>Belge</th><th>Hücre</th><th>Kalem</th><th>Değer</th></tr></thead><tbody>${fi.rows.map(r => `<tr><td>${esc(r.doc)}</td><td>${esc(r.cell)}</td><td>${esc(r.item)}</td><td>${esc(r.v)}</td></tr>`).join('')}</tbody></table>` : ''}
      <p class="small mute">Finans hesapları ilk sürümde yalnız belgedeki fiyat hücrelerini listeler; karşılaştırma tablosu fiyatlı tekliflerle devreye girer.</p>`;
  }
  el.innerHTML = h; bindSide();
}
function overviewHtml() {
  if (!P) return `<h2>Hoş geldiniz</h2><p>Bu ofis, yüklediğiniz şartname paketini iki mühendise inceletir, Genel Müdür'ün karar kartıyla size sunar.</p>
    <ol class="small"><li>Belge yükle → gönderim önizlemesini onayla</li><li>İç Satış analiz eder</li><li>Teknik Kalite bağımsız kontrol eder</li><li>Genel Müdür karar kartını sunar</li><li>Kaynakları satır satır teyit edersiniz</li><li>Excel ve Word çıktılarını indirirsiniz</li></ol>
    <button class="pri" data-act="new">Belge yükle</button>${capNote()}`;
  const f = P.findings || [], c = k => f.filter(x => x.severity === k).length;
  return `<h2>${esc(P.name)}</h2><p class="small mute">${esc(stageName(P.stage))} · ${P.files.length} belge · son güncelleme ${esc(new Date(P.updatedAt || Date.now()).toLocaleString('tr-TR'))}</p>
    ${P.error ? `<div class="note red">${esc(P.error.message)} <button data-act="retry">Tekrar dene</button></div>` : ''}
    ${P.stage === 'new' ? `<div class="note">Belgeler okundu. Gönderim önizlemesini onaylayınca analiz başlar.</div><button class="pri" data-act="preflight">Önizlemeyi aç</button>` : ''}
    ${f.length ? `<p><span class="badge Kritik">${c('Kritik')} kritik</span> <span class="badge Önemli">${c('Önemli')} önemli</span> <span class="badge Bilgi">${c('Bilgi')} bilgi</span></p>` : ''}
    ${P.card ? cardHtml(false) : ''}
    <div class="row" style="margin-top:10px">${f.length ? '<button class="pri" data-act="work" data-tab="card">Çalışma görünümü</button>' : ''}<button data-act="new">Yeni proje</button></div>${capNote()}`;
}
function capNote() {
  const miss = [!cap.sample && 'yapay zekâ çağrısı', !cap.db && 'kalıcı kayıt', !cap.downloads && 'dosya indirme'].filter(Boolean);
  return miss.length ? `<p class="small mute" style="margin-top:12px">Bu görünümde kullanılamıyor: ${miss.join(', ')}. Sayfayı claude.ai içinde açın.</p>` : '';
}
function cardHtml(full) {
  const c = P?.card; if (!c) return `<p class="mute">Karar kartı henüz hazır değil.</p>`;
  const dec = (c.decisions || []).map(d => `<div class="card dec"><b>${esc(d.id)}. ${esc(d.question)}</b><div class="small mute">Önerilen: ${esc(d.recommended || '-')} · İlgili: ${esc((d.finding_ids || []).join(', '))}</div>
     <div class="row" role="radiogroup" aria-label="${esc(d.question)}" style="margin-top:6px">${(d.options || []).map(o => `<button data-act="answer" data-d="${esc(d.id)}" data-o="${esc(o)}" aria-pressed="${P.answers?.[d.id] === o}">${esc(o)}</button>`).join('')}</div>
     ${P.answers?.[d.id] ? `<div class="small v-ok">Yanıtınız kaydedildi: ${esc(P.answers[d.id])}</div>` : ''}</div>`).join('');
  return `<div class="card"><div class="small mute">Genel Müdür karar kartı</div><h3 style="margin-top:4px">${esc(c.headline)}</h3><p><b>Öneri:</b> ${esc(c.recommendation)}</p>
    ${full ? `<b>Gerekçeler</b><ul>${(c.rationale || []).map(r => `<li>${esc(r)}</li>`).join('')}</ul>
    <b>Alternatifler</b><ul>${(c.alternatives || []).map(a => `<li><b>${esc(a.name)}</b>: ${esc(a.when)}<div class="small">+ ${esc(a.pros)} · − ${esc(a.cons)}</div><div class="small mute">${esc(a.impact)}</div></li>`).join('')}</ul>
    <b>Açık riskler</b><ul>${(c.open_risks || []).map(r => `<li><span class="badge ${esc(r.severity)}">${esc(r.severity)}</span> ${esc(r.risk)} <span class="small mute">${esc((r.finding_ids || []).join(', '))}</span></li>`).join('')}</ul>
    ${c.disagreements?.length ? `<b>Görüş ayrılıkları</b><ul>${c.disagreements.map(d => `<li><b>${esc(d.finding_id)}</b> İç Satış: ${esc(d.sales_view)}<br>Teknik Kalite: ${esc(d.quality_view)}<div class="small mute">Kapanış için: ${esc(d.needed_to_close)}</div></li>`).join('')}</ul>` : ''}` : ''}
    </div><b>Benden beklenen kararlar</b>${dec || '<p class="mute small">Yok</p>'}
    ${P.stage === 'decision' || P.stage === 'done' ? `<label for="revNote" class="small"><b>Revizyon notu</b></label><textarea id="revNote" rows="2" placeholder="ör. Long-coupled baz kalsın, close-coupled fiyat farkı eklensin"></textarea>
    <div class="row" style="margin-top:8px"><button class="pri" data-act="approve" ${P.stage === 'done' ? 'disabled' : ''}>Onayla</button><button data-act="revise">Revizyon iste</button><button data-act="regm" ${busy() ? 'disabled' : ''}>Genel Müdür kartı güncellesin</button></div>` : ''}`;
}
function nightHtml() {
  const nt = nights[0];
  const h = `<h3>Gece mesaisi</h3>${nt ? `<div class="card"><div class="small mute">${esc(nt.date)} gecesi${nt.model ? ' · ' + esc(nt.model) : ''}</div><b>${esc(nt.title || 'Gece notu')}</b>
     ${list(nt.ideas, x => `<li><b>${esc(x.title)}</b><div class="small">${esc(x.why)}</div>${x.how ? `<div class="small mute">${esc(x.how)}</div>` : ''}<button class="small" data-act="g-take" data-t="${esc(x.title)}">Görevlere ekle</button> <button class="small" data-act="g-use" data-t="${esc(x.title + ': ' + (x.how || x.why || ''))}">İstek kutusuna al</button></li>`, '-')}
     ${nt.prototype ? `<details><summary>Prototip / kod notu</summary><div class="doctext">${esc(nt.prototype)}</div></details>` : ''}
     ${nt.questions?.length ? `<div class="small"><b>Sana sorular:</b> ${esc(nt.questions.join(' · '))}</div>` : ''}</div>
     ${nights.length > 1 ? `<details><summary class="small">Önceki geceler (${nights.length - 1})</summary>${nights.slice(1).map(n => `<div class="small"><b>${esc(n.date)}</b> ${esc(n.title || '')}: ${esc((n.ideas || []).map(i => i.title).join(' · '))}</div>`).join('')}</details>` : ''}`
     : '<p class="small mute">Gece mesaisi her gece 01:41\'de (İstanbul) çalışır; fikirler sabah burada olur. Yalnız öneri üretir, oyun koduna dokunmaz.</p>'}`;
  if (nt && game.seenNight !== nt.id) { game.seenNight = nt.id; saveGame(); }
  return h;
}
function gcodeLine() {
  if (gcode.state === 'ok') { const m = gcode.meta || {}; return `<p class="small">Bağlı oyun kodu: <b>Pompa-Oyun / ${esc(m.file || 'index.html')}</b> · commit <span class="mono">${esc(String(m.commit || '?').slice(0, 7))}</span> · ${esc(m.date ? new Date(m.date).toLocaleDateString('tr-TR') : '?')} · ${Math.round(gcode.text.length / 1024)} KB</p>`; }
  if (gcode.state === 'err') return `<div class="note red">Oyun kodunun kopyası açılamadı. Öneriler koda bakmadan üretilir; değişiklik önerisi kapalı.</div>`;
  return `<p class="small mute">Oyun kodu yükleniyor...</p>`;
}
const CH_ST = { ok: ['v-ok', 'uygulanabilir'], none: ['v-bad', 'kodda bulunamadı'], many: ['v-bad', 'birden çok yerde geçiyor'], empty: ['v-bad', 'boş "bul" metni'] };
function proposalHtml(x) {
  const okN = x.changes.filter(c => c.st === 'ok').length, all = x.changes.length, ready = all > 0 && okN === all, stale = gcode.meta?.commit && x.base && x.base !== gcode.meta.commit;
  return `<li><details ${x === game.proposals[game.proposals.length - 1] ? 'open' : ''}><summary><b>${esc(x.title || 'Öneri')}</b> <span class="small mute">${esc(x.at)}</span> · <span class="${ready ? 'v-ok' : 'v-bad'}">${all ? `${okN}/${all} değişiklik uygulanabilir` : 'değişiklik yok'}</span>${x.sent ? ' · <span class="small mute">kopyalandı</span>' : ''}</summary>
   <p>${esc(x.summary)}</p>
   ${stale ? `<div class="note">Bu öneri eski bir kod kopyasına (commit ${esc(x.base.slice(0, 7))}) göre yazıldı. Uygulanabilirlik güncel kopyaya göre yeniden kontrol edildi.</div>` : ''}
   ${x.needs_context ? `<div class="note">Ek bağlam istendi: ${esc(x.needs_context)}</div>` : ''}
   ${x.changes.map((c, i) => `<div class="card"><div class="row"><b>${i + 1}.</b> <span class="${CH_ST[c.st]?.[0] || ''}">${CH_ST[c.st]?.[1] || ''}</span> <span class="small mute">${c.line ? `satır ~${c.line}` : ''}</span></div><p class="small" style="margin:4px 0">${esc(c.why)}</p>
     <details><summary class="small">Kodu göster</summary><p class="small mute" style="margin:6px 0 2px">Bul:</p><div class="doctext">${esc(c.find)}</div><p class="small mute" style="margin:6px 0 2px">Yerine:</p><div class="doctext">${esc(c.replace) || '<i>(sil)</i>'}</div></details></div>`).join('')}
   ${x.test_steps?.length ? `<b>Test adımları</b><ol class="small">${x.test_steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
   ${x.risks?.length ? `<b>Riskler</b><ul class="small">${x.risks.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
   ${x.follow_ups?.length ? `<b>Sonraki adımlar</b><ul class="small">${x.follow_ups.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
   <div class="row"><button class="pri" data-act="g-send" data-id="${esc(x.id)}" ${ready ? '' : 'disabled'}>Claude Code için kopyala</button><button data-act="g-dl" data-id="${esc(x.id)}" ${ready ? '' : 'disabled'}>Dosya olarak indir</button><button data-act="g-del" data-id="${esc(x.id)}">Sil</button></div>
   ${ready ? '' : '<p class="small mute">Eşleşmeyen değişiklik varken aktarım kapalı. İsteği daraltıp yeniden deneyin.</p>'}</details></li>`;
}
function gameHtml() {
  return `<h3>Pumpz A.Ş. çalışma alanı</h3><p class="small mute">Bu oda proje belgelerinden ayrıdır; dosyalar ve görevler yalnız burada tutulur.</p>
   ${nightHtml()}
   ${gcodeLine()}
   <label for="gTask"><b>İstek</b></label><textarea id="gTask" rows="2" placeholder="ör. Montaj hattına yeni bir yükseltme ekle">${esc(gDraft)}</textarea>
   <div class="row" style="margin-top:8px"><button class="pri" data-act="g-change" ${game.busy || !cap.sample || gcode.state !== 'ok' ? 'disabled' : ''}>Değişiklik önerisi hazırla</button><button data-act="g-run" ${game.busy || !cap.sample ? 'disabled' : ''}>Serbest fikir</button><button data-act="g-plan">Mobil Safari test planı</button></div>
   <p class="small mute">Değişiklik önerisi, oyunun koduna birebir uygulanabilen "bul / değiştir" adımlarıdır. Hepsi kodda tam bir kez eşleşirse "Claude Code için kopyala" açılır; metni Claude Code oturumuna yapıştırınca repoya uygulanır.</p>
   ${game.busy ? `<div class="prog">Yanıt yazılıyor: ${(progress.game?.chars || 0).toLocaleString('tr-TR')} karakter</div>` : ''}
   <h3>Görevler</h3><div class="row"><input id="gNew" type="text" placeholder="Yeni görev"><button data-act="g-add">Ekle</button></div>
   ${list(game.tasks, (t, i) => `<li><label><input type="checkbox" data-act="g-tog" data-i="${i}" ${t.done ? 'checked' : ''}> ${esc(t.text)}</label></li>`, 'Görev yok')}
   ${game.plan ? `<h3>Mobil Safari test planı</h3><div class="doctext">${esc(game.plan)}</div>` : ''}
   <h3>Değişiklik önerileri</h3>${list(game.proposals.slice().reverse(), proposalHtml, 'Henüz yok')}
   <h3>Fikirler ve prototipler</h3>${list(game.ideas.slice().reverse(), x => `<li><details><summary>${esc(x.at)} · ${esc(x.task.slice(0, 60))}</summary><div class="doctext">${esc(x.text)}</div><button data-act="g-copy" data-id="${esc(x.id)}">Kopyala</button></details></li>`, 'Henüz yok')}`;
}
function bindSide() { /* delegated below */ }
$('#side').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) handleAct(b); });
async function handleAct(b) {
  const a = b.dataset.act;
  if (a === 'new') openUpload();
  else if (a === 'work') openWork(b.dataset.tab);
  else if (a === 'stop') ctl?.abort();
  else if (a === 'retry') runFrom(P.error?.stage || 'sales');
  else if (a === 'preflight') { staged = { files: P.files }; openUpload(true); }
  else if (a === 'rerun-sales') runFrom('sales');
  else if (a === 'rerun-quality') runFrom('quality');
  else if (a === 'regm') runFrom('gm');
  else if (a === 'answer') { (P.answers ||= {})[b.dataset.d] = b.dataset.o; hist('Karar', `${b.dataset.d}: ${b.dataset.o}`); save(); renderAll(); }
  else if (a === 'approve') { P.stage = 'done'; hist('Onay', 'Karar kartı onaylandı' + (P.answers ? ' · yanıtlar: ' + Object.entries(P.answers).map(([k, v]) => `${k}=${v}`).join(', ') : '')); save(); renderAll(); toast('Onay kaydedildi'); }
  else if (a === 'revise') { const n = b.closest('.side,#wkBody')?.querySelector('#revNote')?.value.trim(); if (!n) return toast('Revizyon notu yazın'); (P.revisions ||= []).push({ at: nowStr(), note: n }); P.stage = 'decision'; hist('Revizyon talebi', n); save(); renderAll(); toast('Revizyon talebi kaydedildi. "Genel Müdür kartı güncellesin" ile kartı yenileyebilirsiniz.', 5000); }
  else if (a.startsWith('g-')) gameAct(a, b);
}
$('#side').addEventListener('input', e => { if (e.target.id === 'gTask') gDraft = e.target.value; });
$('#side').addEventListener('change', e => { const b = e.target.closest('[data-act="g-tog"]'); if (b) { game.tasks[+b.dataset.i].done = b.checked; saveGame(); } });
function hist(type, text) { (P.history ||= []).push({ at: nowStr(), type, text }); }

// ---------- upload & preflight ----------
function openUpload(preflightOnly) {
  show('#ovUp');
  if (!preflightOnly) { pendingFiles = []; staged = null; $('#fileIn').value = ''; $('#fileList').innerHTML = ''; $('#preflight').innerHTML = ''; $('#btnStart').disabled = true; $('#btnStart').textContent = 'Belgeleri oku ve gönderim önizlemesini göster'; loadSamples(); }
  else showPreflight();
}
async function loadSamples() {
  const box = $('#sampleBox');
  try {
    const r = await fetch('samples/index.json'); if (!r.ok) throw 0; const idx = await r.json();
    box.innerHTML = `<p style="margin-top:0"><b>Örnek paketler</b> <span class="small mute">(kurgusal, kontrol anahtarı analize verilmez)</span></p><div class="row" style="margin-bottom:12px">${idx.map((c, i) => `<button data-s="${i}">${esc(c.label)}</button>`).join('')}</div>`;
    box.onclick = async e => { const b = e.target.closest('[data-s]'); if (!b) return; const c = idx[+b.dataset.s]; b.disabled = true;
      try { pendingFiles = await Promise.all(c.files.map(async n => { const x = n.endsWith('.xlsx'); const rr = await fetch(`samples/${c.dir}/${encodeURIComponent(n)}${x ? '.json' : ''}`); if (!rr.ok) throw new Error(n);
        if (!x) return new File([await rr.blob()], n); const bin = atob((await rr.json()).b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new File([u], n); })); $('#pName').value = c.label; showFileList(); }
      catch (err) { toast('Örnek dosya yüklenemedi: ' + err.message); } b.disabled = false; };
  } catch { box.innerHTML = `<p class="small mute" style="margin-top:0">Örnek paketleri sohbette paylaşılan zip dosyalarından açıp buraya seçebilirsiniz.</p>`; }
}
$('#fileIn').addEventListener('change', e => { pendingFiles = [...e.target.files]; showFileList(); });
function showFileList() {
  $('#fileList').innerHTML = pendingFiles.map(f => `<li><span>${esc(f.name)}</span><span class="mute small">${(f.size / 1024).toFixed(0)} KB</span></li>`).join('');
  $('#btnStart').disabled = !pendingFiles.length; $('#btnStart').textContent = 'Belgeleri oku ve gönderim önizlemesini göster'; $('#preflight').innerHTML = ''; staged = null;
}
$('#btnStart').addEventListener('click', async () => {
  const btn = $('#btnStart');
  if (!staged) {
    btn.disabled = true; btn.textContent = 'Belgeler okunuyor...';
    const files = [];
    for (const f of pendingFiles) { try { const id = uidGen(); const r = await readFile(f, id); r.size = f.size; r.blob = f; files.push(r); } catch (e) { toast(`${f.name}: ${e.message}`, 6000); } }
    if (!files.length) { btn.disabled = false; btn.textContent = 'Tekrar dene'; return; }
    staged = { files }; showPreflight(); return;
  }
  // confirmed: create project and run
  btn.disabled = true;
  const name = $('#pName').value.trim() || staged.files[0].name.replace(/\.[^.]+$/, '');
  const p = { id: P?.stage === 'new' && staged.files === P.files ? P.id : uidGen(), name, createdAt: Date.now(), stage: 'new', files: staged.files, findings: [], history: [], dataLog: [], ctx: $('#ctxNote').value.trim(), lang: settings.lang };
  P = p; hist('Proje', `${p.files.length} belge yüklendi: ${p.files.map(f => f.name).join(', ')}`);
  hide('#ovUp'); renderAll();
  await keepOriginals(p); await saveFiles(p).catch(e => toast('Belge metni kaydedilemedi: ' + (e.code || e.message)));
  await doSave().catch(() => {});
  runFrom('sales');
});
function masker(files) { return makeMasker(settings.mask, files); }
function showPreflight() {
  const files = staged.files, m = masker(files), text = corpus(files, m.mask);
  const vis = files.flatMap((f, i) => f.kind === 'pdf' ? f.pages.filter(p => p.visual).map(p => `D${i + 1} s.${p.n}${p.scanned ? ' (taranmış)' : ''}`) : []);
  const maxImg = cap.limits?.images?.maxCount ?? 0;
  const mdl = r => (MODEL_CHOICES.find(x => x[0] === settings.models[r]) || [0, settings.models[r]])[1];
  $('#preflight').innerHTML = `<h3>Gönderim önizlemesi</h3>
   <table><thead><tr><th>Belge</th><th>Tür</th><th>Sayfa</th><th>Karakter</th></tr></thead><tbody>${files.map((f, i) => `<tr><td>D${i + 1} ${esc(f.name)}</td><td>${f.kind.toUpperCase()}</td><td>${f.pages.length}</td><td>${f.pages.reduce((a, p) => a + p.text.length, 0).toLocaleString('tr-TR')}</td></tr>`).join('')}</tbody></table>
   <dl class="kv" style="margin-top:10px"><dt>Sağlayıcı</dt><dd>Anthropic (Claude), sizin Claude hesabınız üzerinden</dd>
   <dt>İç Satış</dt><dd>${esc(mdl('sales'))} - tüm belge metni${vis.length ? ' + sayfa görüntüleri' : ''}</dd>
   <dt>Teknik Kalite</dt><dd>${esc(mdl('quality'))} - tüm belge metni + İç Satış iddiaları (yorumsuz)</dd>
   <dt>Genel Müdür</dt><dd>${esc(mdl('gm'))} - yalnız bulgu özeti</dd>
   <dt>Görüntü gönderilecek sayfalar</dt><dd>${vis.length ? esc(vis.join(', ')) + (maxImg ? (vis.length > maxImg ? ` (ilk ${maxImg} sayfa)` : '') : ' - bu görünümde görüntü gönderilemiyor, bu sayfalar "okunamadı" sayılır') : 'Yok'}</dd>
   <dt>Maskeleme</dt><dd>${settings.mask.enabled ? `${m.count()} değer maskelendi${m.count() ? ': ' + esc(m.entries().slice(0, 12).map(([v, t]) => `${t} ← ${v}`).join(' · ')) : ''}. Taranmış sayfa görüntüleri maskelenemez.` : 'Kapalı (Ayarlar\'dan açılabilir)'}</dd>
   <dt>Toplam istem</dt><dd>${(text.length / 1000).toFixed(0)} bin karakter</dd>
   <dt>Saklama</dt><dd>Belge metni ve sonuçlar bu sayfanın özel veritabanında size özel tutulur.${settings.keepPdf ? ' Orijinal PDF\'ler sayfa görüntüsü için artifact deposunda saklanır.' : ''}</dd></dl>
   <p class="small mute">Gönderimi onaylayınca model çağrıları Claude kullanım hakkınızdan düşer.</p>`;
  const b = $('#btnStart'); b.disabled = !cap.sample; b.textContent = cap.sample ? 'Onaylıyorum, gönder ve analizi başlat' : 'Yapay zekâ çağrısı bu görünümde kullanılamıyor';
}
async function keepOriginals(p) {
  if (!settings.keepPdf || !cap.assets) return;
  for (const f of p.files) if (f.kind === 'pdf' && f.blob) { try { const r = await cap.assets.upload(f.blob, { type: 'application/pdf' }); f.assetId = r.id; } catch (e) { console.warn('asset', e); } }
}

// ---------- model calls ----------
const busy = () => ['sales', 'quality', 'gm'].includes(P?.stage) && !!ctl;
async function ask(role, prompt, { images = [], docs = '', masked = 0 } = {}) {
  const selm = settings.models[role] || 'tier:default';
  const opts = { cache: false, signal: ctl.signal };
  if (selm.startsWith('tier:')) opts.modelTier = selm.slice(5); else { opts.model = selm; opts.modelTier = 'complex'; }
  const maxImg = cap.limits?.images?.maxCount ?? 0;
  const imgs = maxImg ? images.slice(0, maxImg) : [];
  if (imgs.length) opts.images = imgs;
  progress[role] = { chars: 0 };
  let last = 0;
  opts.onText = ({ text }) => { progress[role].chars = text.length; if (Date.now() - last > 700) { last = Date.now(); if (sel === role || !sel) renderSide(); } };
  if (new TextEncoder().encode(prompt).length > (cap.limits?.maxPromptBytes || 262144) - 2000) throw Object.assign(new Error('Belgeler tek çağrı için çok büyük. Dosya sayısını azaltın veya ilgili bölümleri yükleyin.'), { code: 'too_big' });
  const res = await cap.sample(prompt, opts);
  P.dataLog.push({ at: nowStr(), role: ROLES[role], model: selm, applied: res.modelApplied || ('tier:' + res.modelTierApplied), docs, chars: prompt.length, images: imgs.length, masked, truncated: res.truncated });
  let out;
  try { out = parseJSON(res.text); }
  catch {
    progress[role].note = 'JSON onarılıyor...'; renderSide();
    out = await cap.sample.json(`Aşağıdaki yanıt geçerli JSON değil veya yarım kalmış. İçeriği değiştirmeden, yalnız geçerli JSON olarak yeniden yaz. Yarım kalan son öğeyi çıkar.\n\n${res.text.slice(0, 200000)}`, { modelTier: 'default', cache: false, signal: ctl.signal });
    P.dataLog.push({ at: nowStr(), role: ROLES[role] + ' (JSON onarımı)', model: 'tier:default', applied: 'tier:default', docs: 'önceki yanıt', chars: res.text.length, images: 0, masked: 0 });
  }
  if (res.truncated) hist('Uyarı', `${ROLES[role]} yanıtı uzunluk sınırında kesildi; bazı bulgular eksik olabilir.`);
  return out;
}
async function images(files) {
  const out = [];
  for (const [i, f] of files.entries()) if (f.kind === 'pdf') for (const p of f.pages.filter(p => p.visual)) {
    if (!pdfCache.has(f.id)) await ensurePdf(f);
    const b = pdfCache.has(f.id) ? await pageJpeg(f.id, p.n).catch(() => null) : null; if (b) out.push({ b, label: `D${i + 1} PDF s.${p.n}`, scanned: p.scanned });
  }
  return out.sort((a, b) => b.scanned - a.scanned);
}
async function ensurePdf(f) {
  if (pdfCache.has(f.id)) return true;
  try { const buf = f.blob ? await f.blob.arrayBuffer() : f.assetId ? await (await fetch('/_blob/' + f.assetId)).arrayBuffer() : null; if (!buf) return false;
    const pdfjs = await import('./lib/pdf.min.mjs'); pdfCache.set(f.id, await pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise); return true; } catch { return false; }
}
const verifyAll = (srcs, files) => (srcs || []).map(s => ({ ...s, v: verifySource(files, s) }));
const claimOf = f => ({ id: f.id, severity: f.severity, category: f.category, item: f.item, requirement: f.requirement, status_claim: f.status_claim, sources: (f.sources || []).map(({ v, ...s }) => s) });

async function runFrom(stage) {
  if (!cap.sample) return toast('Yapay zekâ çağrısı bu görünümde kullanılamıyor.');
  if (ctl) return toast('Bir görev zaten çalışıyor.');
  ctl = new AbortController(); P.error = null;
  const files = P.files, m = masker(files), text = corpus(files, m.mask), docs = files.map((f, i) => `D${i + 1}`).join(', ');
  const imgCache = { list: null };
  const getImgs = async () => imgCache.list ||= await images(files);
  try {
    if (stage === 'sales') {
      P.stage = 'sales'; renderAll(); sel = sel || null;
      const imgs = await getImgs();
      const prompt = salesPrompt(text + (imgs.length ? `\n\nEKTEKİ GÖRÜNTÜLER (sırasıyla): ${imgs.slice(0, cap.limits?.images?.maxCount ?? 0).map(x => x.label).join(', ') || 'gönderilemedi'}` : ''), m.mask(P.ctx || ''), P.lang || settings.lang);
      const raw = await ask('sales', prompt, { images: imgs.map(x => x.b), docs, masked: m.count() });
      const s = m.unmask(raw);
      P.sales = { project: s.project, offer_options: s.offer_options || [], incomplete_checks: s.incomplete_checks || [] };
      P.unreadable = s.project?.unreadable || [];
      (s.project?.documents || []).forEach(d => { const f = files[parseInt(String(d.doc).replace(/\D/g, ''), 10) - 1]; if (f) Object.assign(f, { rev: d.revision || f.rev, title: d.title, docNo: d.doc_no, role: d.role }); });
      const seen = new Set();
      P.findings = (s.findings || []).map((f, i) => { let id = f.id || `IS-${String(i + 1).padStart(2, '0')}`; if (seen.has(id)) id += '-' + i; seen.add(id); return { ...f, id, origin: 'İS', sources: verifyAll(f.sources, files), calcResult: runCalc(f.calc), user: { status: 'Açık', note: '' } }; });
      financeScan();
      hist('İç Satış', `${P.findings.length} bulgu üretildi`); save(); stage = 'quality';
    }
    if (stage === 'quality') {
      P.stage = 'quality'; renderAll();
      P.findings = P.findings.filter(f => f.origin !== 'TK'); P.findings.forEach(f => { delete f.review; delete f.disputed; });
      const claims = P.findings.filter(f => f.severity === 'Kritik' || f.severity === 'Önemli').map(claimOf);
      const imgs = await getImgs();
      const raw = await ask('quality', qualityPrompt(text, JSON.parse(m.mask(JSON.stringify(claims))), P.lang || settings.lang), { images: imgs.map(x => x.b), docs, masked: m.count() });
      const q = m.unmask(raw);
      for (const r of q.reviews || []) { const f = P.findings.find(x => x.id === r.finding_id); if (!f) continue; f.review = { ...r, tk_sources: verifyAll(r.tk_sources, files), calcResult: runCalc(r.calc) }; f.disputed = /itiraz|kısmen|doğrulanamadı/i.test(r.verdict || ''); }
      (q.missed || []).forEach((f, i) => P.findings.push({ ...f, id: `TK-${String(i + 1).padStart(2, '0')}`, origin: 'TK', sources: verifyAll(f.sources, files), calcResult: runCalc(f.calc), user: { status: 'Açık', note: '' } }));
      P.unreadable = [...(P.unreadable || []), ...(q.unreadable || [])];
      hist('Teknik Kalite', `${(q.reviews || []).length} bulgu kontrol edildi, ${(q.missed || []).length} ek bulgu, ${P.findings.filter(f => f.disputed).length} görüş ayrılığı`); save(); stage = 'gm';
    }
    if (stage === 'gm') {
      P.stage = 'gm'; renderAll();
      const summary = { project: P.sales?.project, findings: P.findings.map(f => ({ id: f.id, origin: f.origin, severity: f.severity, category: f.category, item: f.item, requirement: f.requirement, interpretation: f.interpretation, assumption: f.assumption, recommendation: f.recommendation, verified_calc: f.calcResult && !f.calcResult.error ? `${f.calcResult.value} ${f.calcResult.unit} (${f.calcResult.formula}) ${f.calcResult.pass == null ? '' : f.calcResult.pass ? 'UYGUN' : 'UYGUN DEĞİL'}` : '', source_check: (f.sources || []).map(s => s.v?.status).join(', '), quality: f.review ? { verdict: f.review.verdict, reading: f.review.tk_reading, closure: f.review.closure } : null, user_status: f.user?.status, user_note: f.user?.note, questions: f.questions })), offer_options: P.sales?.offer_options, incomplete_checks: P.sales?.incomplete_checks, unreadable: P.unreadable, user_answers: P.answers || {}, user_revision_requests: P.revisions || [] };
      const raw = await ask('gm', gmPrompt(JSON.parse(m.mask(JSON.stringify(summary))), P.lang || settings.lang), { docs: 'bulgu özeti', masked: m.count() });
      P.card = m.unmask(raw); P.stage = 'decision';
      hist('Genel Müdür', 'Karar kartı hazırlandı' + (P.revisions?.length ? ` (revizyon ${P.revisions.length})` : '')); save();
      if (!sel) sel = 'gm';
      toast('Karar kartı hazır - kararınız bekleniyor', 5000);
    }
  } catch (e) {
    const msg = e?.code === 'cancelled' ? 'Görev durduruldu.' : e?.code === 'not_granted' ? 'Claude kullanımına izin verilmedi.' : e?.code === 'rate_limited' ? 'Kullanım sınırına ulaşıldı; biraz sonra tekrar deneyin.' : e?.code === 'invalid_json' ? 'Model geçerli JSON üretemedi; tekrar deneyin.' : (e?.message || String(e));
    P.error = { stage: P.stage, role: { sales: 'sales', quality: 'quality', gm: 'gm' }[P.stage], message: msg }; hist('Hata', msg); save();
    toast(msg, 6000);
  } finally { ctl = null; renderAll(); }
}
function financeScan() {
  const rows = [];
  P.files.forEach((f, i) => { const hdr = f.cells.filter(c => /price|fiyat|total|tutar|cost|bedel/i.test(String(c.v))).map(c => ({ col: c.addr.replace(/\d+/, ''), row: +c.addr.replace(/\D+/, ''), sheet: c.sheet }));
    for (const h of hdr) for (const c of f.cells) if (c.sheet === h.sheet && c.addr.replace(/\d+/, '') === h.col && +c.addr.replace(/\D+/, '') > h.row && /^-?\d[\d.,]*$/.test(String(c.v).trim()) && !c.f) rows.push({ doc: `D${i + 1}`, cell: `${c.sheet}!${c.addr}`, item: f.cells.find(x => x.sheet === c.sheet && x.addr === 'C' + c.addr.replace(/\D+/, ''))?.v || '', v: c.v }); });
  P.finance = rows.length ? { status: 'done', rows, note: `${rows.length} fiyat hücresi bulundu. Varsayımlar ve kur girdileri Excel çıktısında görünür tutulur.` } : { status: 'idle', rows: [], note: 'Belgelerde doldurulmuş fiyat hücresi yok (BOQ fiyat sütunları boş). Finans bu projede beklemede.' };
}

// ---------- workspace ----------
const TABS = [['card', 'Karar kartı'], ['findings', 'Bulgular ve teyit'], ['docs', 'Belgeler'], ['offer', 'Teklif seçenekleri'], ['history', 'Revizyon geçmişi']];
function openWork(t) { if (!P) return toast('Önce belge yükleyin'); tab = t || tab; $('#outLang').value = P.lang || settings.lang; show('#ovWork'); renderWork(); }
const filt = { sev: '', st: '', q: '', dis: false };
function renderWork() {
  if (!P) return;
  $('#wkTitle').textContent = P.name;
  $('#wkTabs').innerHTML = TABS.map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-t="${k}">${l}</button>`).join('');
  const b = $('#wkBody'), f = P.findings || [];
  if (tab === 'card') b.innerHTML = cardHtml(true) + (P.sales?.project?.precedence ? `<div class="card"><b>Doküman önceliği</b><p>${esc(P.sales.project.precedence.written ? 'Yazılı: ' : 'Yazılı değil. ')}${esc(P.sales.project.precedence.text)}</p>${srcBtns([P.sales.project.precedence.source].filter(s => s?.doc).map(s => ({ ...s, v: verifySource(P.files, s) })))}</div>` : '') + `<div class="card"><b>Teklif öncesi sorular</b>${list(P.card?.questions_before_bid, q => `<li><b>${esc(q.to)}:</b> ${esc(q.text)} <span class="small mute">${esc((q.finding_ids || []).join(', '))}</span></li>`, '-')}<b>Sonraki adımlar</b>${list(P.card?.next_actions, x => `<li>${esc(x)}</li>`, '-')}</div><p class="small mute">Dış e-posta veya teklif gönderimi bu uygulamadan yapılmaz; yalnız taslak hazırlanır ve sizin onayınızla siz gönderirsiniz.</p>`;
  else if (tab === 'findings') {
    const rows = f.filter(x => (!filt.sev || x.severity === filt.sev) && (!filt.st || (x.user?.status || 'Açık') === filt.st) && (!filt.dis || x.disputed) && (!filt.q || norm(JSON.stringify([x.id, x.item, x.requirement, x.interpretation])).includes(norm(filt.q))));
    const done = f.filter(x => x.user?.status && x.user.status !== 'Açık').length;
    b.innerHTML = `<div class="filters"><select id="fSev" aria-label="Önem"><option value="">Tüm önem</option>${['Kritik', 'Önemli', 'Bilgi'].map(s => `<option ${filt.sev === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select id="fSt" aria-label="Durum"><option value="">Tüm durumlar</option>${['Açık', 'Teyit edildi', 'Düzeltme gerekli'].map(s => `<option ${filt.st === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <label class="row small"><input type="checkbox" id="fDis" ${filt.dis ? 'checked' : ''}> Yalnız görüş ayrılıkları</label><input id="fQ" type="text" placeholder="Ara" value="${esc(filt.q)}" style="max-width:220px"><span class="small mute" style="align-self:center">${done}/${f.length} satır işaretlendi</span></div>
      ${rows.length ? `<div class="scroll"><table class="stack"><thead><tr><th>Bulgu</th><th>Belge gereksinimi</th><th>Mühendislik yorumu / varsayım</th><th>Doğrulanmış hesap</th><th>Teknik Kalite</th><th>Kaynaklar</th><th>Teyidiniz</th></tr></thead><tbody>${rows.map(rowHtml).join('')}</tbody></table></div>` : '<p class="empty">Gösterilecek satır yok.</p>'}`;
  }
  else if (tab === 'docs') b.innerHTML = P.files.map((fl, i) => `<div class="card"><b>D${i + 1} · ${esc(fl.name)}</b> <span class="small mute">${esc([fl.docNo, fl.rev && 'Rev. ' + fl.rev, fl.role].filter(Boolean).join(' · '))}</span>
      <div class="row small" style="margin-top:6px">${fl.pages.map(p => `<button class="small" data-open="${i}" data-page="${p.n}" title="${p.scanned ? 'Taranmış' : ''}">${fl.kind === 'xlsx' ? esc(p.sheet) : 'S.' + p.n + (p.printed !== '-' ? ' (' + esc(p.printed) + ')' : '')}${p.scanned ? ' ⚠' : ''}</button>`).join('')}</div></div>`).join('') + `<h3>Okunamayan / tamamlanamayan</h3>${list([...(P.unreadable || []).map(u => `${u.doc} s.${u.pdf_page}: ${u.what}`), ...(P.sales?.incomplete_checks || []).map(c => `${c.check} - ${c.reason} → ${c.needed}`)], x => `<li>${esc(x)}</li>`, 'Yok')}`;
  else if (tab === 'offer') b.innerHTML = `<h3>Teklif seçenekleri (İç Satış)</h3>${list(P.sales?.offer_options, o => `<li><b>${esc(o.name)}</b> <span class="badge">${esc(o.compliance)}</span><p>${esc(o.description)}</p><p class="small"><b>Koşullar:</b> ${esc(o.conditions)}</p><dl class="kv small">${Object.entries(o.impact || {}).filter(([, v]) => v).map(([k, v]) => `<dt>${esc({ performance: 'Performans', cost: 'Maliyet', lead_time: 'Termin', test: 'Test', installation: 'Montaj', maintenance: 'Bakım', scope: 'Kapsam' }[k] || k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></li>`, '-')}<h3>Alternatifler (Genel Müdür)</h3>${list(P.card?.alternatives, a => `<li><b>${esc(a.name)}</b>: ${esc(a.when)}<div class="small">+ ${esc(a.pros)} · − ${esc(a.cons)}</div><div class="small mute">${esc(a.impact)}</div></li>`, '-')}`;
  else if (tab === 'history') b.innerHTML = list((P.history || []).slice().reverse(), h => `<li><span class="small mute">${esc(h.at)}</span> <b>${esc(h.type)}</b><div>${esc(h.text)}</div></li>`, 'Kayıt yok');
}
function vClass(s) { return { 'doğrulandı': 'v-ok', 'konum düzeltildi': 'v-fix', 'görsel': 'v-vis' }[s] || 'v-bad'; }
function srcBtns(srcs) {
  return (srcs || []).map(s => { const fi = parseInt(String(s.doc).replace(/\D/g, ''), 10) - 1, fl = P.files[fi]; const loc = fl?.kind === 'xlsx' ? `${s.v?.page || s.sheet || ''}!${s.v?.cell || s.cell || ''}` : `PDF s.${s.v?.page ?? s.pdf_page ?? '?'} / basılı ${s.v?.printed ?? s.printed_page ?? '?'}`;
    return `<button class="srcbtn" data-open="${fi}" data-page="${esc(s.v?.page ?? s.pdf_page ?? 1)}" data-cell="${esc(s.v?.cell || s.cell || '')}" data-q="${esc(s.quote || '')}"><b>D${fi + 1}</b> ${esc(loc)} ${s.clause ? '· ' + esc(s.clause) : ''}<br><span class="${vClass(s.v?.status)}">${esc(s.v?.status || '?')}</span>${s.quote ? ` · <i>"${esc(s.quote.slice(0, 90))}"</i>` : ''}${s.v?.note ? `<br><span class="small mute">${esc(s.v.note)}</span>` : ''}</button>`; }).join('');
}
function rowHtml(f) {
  const st = f.user?.status || 'Açık', c = f.calcResult;
  return `<tr id="r-${esc(f.id)}"><td><b>${esc(f.id)}</b> <span class="badge ${esc(f.severity)}">${esc(f.severity)}</span><div class="small mute">${esc(f.category)}${f.origin === 'TK' ? ' · TK bulgusu' : ''}</div><div>${esc(f.item)}</div></td>
   <td class="req">${esc(f.requirement)}</td>
   <td class="int">${esc(f.interpretation)}${f.assumption ? `<div class="small"><b>Varsayım:</b> ${esc(f.assumption)}</div>` : ''}<div class="small"><b>Öneri:</b> ${esc(f.recommendation)}</div></td>
   <td>${c ? c.error ? `<span class="v-bad small">${esc(c.error)}</span>` : `<b>${esc(c.value)} ${esc(c.unit)}</b>${c.pass == null ? '' : c.pass ? ' <span class="v-ok">uygun</span>' : ' <span class="v-bad">uygun değil</span>'}<div class="small mono">${esc(c.formula)}</div><div class="small mute">${esc(f.calc?.label || '')}</div>` : '<span class="mute small">-</span>'}</td>
   <td>${f.review ? `<span class="badge">${esc(f.review.verdict)}</span><div class="small">${esc(f.review.tk_reading)}</div>${f.review.closure ? `<div class="small mute">Kapanış: ${esc(f.review.closure)}</div>` : ''}${f.review.source_issue ? `<div class="small v-fix">${esc(f.review.source_issue)}</div>` : ''}${srcBtns(f.review.tk_sources)}` : '<span class="small mute">' + (f.severity === 'Bilgi' ? 'Kontrol kapsamı dışı' : '-') + '</span>'}</td>
   <td>${srcBtns(f.sources)}</td>
   <td><div class="seg" role="group" aria-label="Teyit"><button class="t" data-st="Teyit edildi" data-id="${esc(f.id)}" aria-pressed="${st === 'Teyit edildi'}">Teyit</button><button class="d" data-st="Düzeltme gerekli" data-id="${esc(f.id)}" aria-pressed="${st === 'Düzeltme gerekli'}">Düzeltme</button><button class="a" data-st="Açık" data-id="${esc(f.id)}" aria-pressed="${st === 'Açık'}">Açık</button></div>
   <input type="text" class="small" data-note="${esc(f.id)}" placeholder="Not" value="${esc(f.user?.note || '')}" style="margin-top:6px"></td></tr>`;
}
$('#wkTabs').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; renderWork(); } });
$('#wkBody').addEventListener('click', e => {
  const s = e.target.closest('[data-st]'); if (s) { const f = P.findings.find(x => x.id === s.dataset.id); const old = f.user?.status || 'Açık'; f.user = { ...(f.user || {}), status: s.dataset.st }; if (old !== s.dataset.st) hist('Satır teyidi', `${f.id}: ${old} → ${s.dataset.st}`); save(); renderWork(); renderSteps(); return; }
  const o = e.target.closest('[data-open]'); if (o) { openSource(+o.dataset.open, +o.dataset.page || 1, o.dataset.q, o.dataset.cell); return; }
  const a = e.target.closest('[data-act]'); if (a) { if (a.dataset.act === 'work') { tab = a.dataset.tab; renderWork(); } else handleAct(a); }
});
$('#wkBody').addEventListener('change', e => {
  if (e.target.id === 'fSev') filt.sev = e.target.value; else if (e.target.id === 'fSt') filt.st = e.target.value; else if (e.target.id === 'fDis') filt.dis = e.target.checked;
  else if (e.target.dataset.note) { const f = P.findings.find(x => x.id === e.target.dataset.note); const n = e.target.value.trim(); if ((f.user?.note || '') !== n) { f.user = { ...(f.user || { status: 'Açık' }), note: n }; hist('Not', `${f.id}: ${n}`); save(); } return; }
  else return; renderWork();
});
$('#wkBody').addEventListener('input', e => { if (e.target.id === 'fQ') { filt.q = e.target.value; clearTimeout(filt.h); filt.h = setTimeout(() => { renderWork(); const q = $('#fQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 350); } });
$('#outLang').addEventListener('change', e => { P.lang = e.target.value; save(); toast(P.lang === 'en' ? 'Outputs and future analyses in English. Re-run to translate existing findings.' : 'Çıktılar Türkçe. Mevcut bulguları çevirmek için yeniden analiz edin.', 5000); });

// ---------- source viewer ----------
async function openSource(fi, page, q, cell) {
  const f = P.files[fi]; if (!f) return; show('#ovSrc');
  $('#srcTitle').textContent = `D${fi + 1} · ${f.name}`;
  const body = $('#srcBody');
  if (f.kind === 'xlsx') {
    const c0 = f.cells.find(c => c.addr === String(cell || '').toUpperCase()); const sheet = c0?.sheet || f.pages[0]?.sheet; const rn = c0 ? +c0.addr.replace(/\D+/, '') : 1;
    const rows = {}; f.cells.filter(c => c.sheet === sheet).forEach(c => (rows[+c.addr.replace(/\D+/, '')] ||= []).push(c));
    const cols = [...new Set(f.cells.filter(c => c.sheet === sheet).map(c => c.addr.replace(/\d+/, '')))].sort((a, b) => a.length - b.length || a.localeCompare(b));
    body.innerHTML = `<p class="small mute">Sayfa: ${esc(sheet)} · hücre ${esc(cell || '-')}</p><div class="scroll"><table><thead><tr><th>#</th>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${Object.keys(rows).sort((a, b) => a - b).map(r => `<tr><td class="mute">${r}</td>${cols.map(cn => { const c = rows[r].find(x => x.addr.replace(/\d+/, '') === cn); const hit = c && c.addr === c0?.addr; return `<td ${hit ? 'style="outline:3px solid #ffd35c"' : ''}>${hit ? `<mark>${esc(c?.v)}</mark>` : esc(c?.v ?? '')}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
    return;
  }
  const p = f.pages[page - 1] || f.pages[0];
  const nav = `<div class="row" style="margin-bottom:8px"><button data-nav="${p.n - 1}" ${p.n <= 1 ? 'disabled' : ''}>Önceki</button><span>PDF sayfa ${p.n}/${f.pages.length} · basılı sayfa ${esc(p.printed)}${p.scanned ? ' · <b class="v-bad">taranmış, metin yok</b>' : p.visual ? ' · görsel ağırlıklı' : ''}</span><button data-nav="${p.n + 1}" ${p.n >= f.pages.length ? 'disabled' : ''}>Sonraki</button></div>`;
  let txt = esc(p.text || '(metin katmanı yok)');
  if (q) { const words = q.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')); try { const re = new RegExp(words.map(esc).join('\\s+'), 'i'); txt = txt.replace(re, m => `<mark id="hit">${m}</mark>`); } catch {} }
  body.innerHTML = nav + `${q ? `<p class="small">Aranan alıntı: <i>"${esc(q)}"</i>${txt.includes('id="hit"') ? ' <span class="v-ok">metinde bulundu (sarı)</span>' : ' <span class="v-bad">metinde birebir bulunamadı</span>'}</p>` : ''}<div class="docview"><div id="pgWrap"><p class="mute small">Sayfa görüntüsü hazırlanıyor...</p></div><div class="doctext">${txt}</div></div>`;
  body.querySelector('#hit')?.scrollIntoView({ block: 'center' });
  body.onclick = e => { const n = e.target.closest('[data-nav]'); if (n) openSource(fi, +n.dataset.nav, q, cell); };
  const okPdf = await ensurePdf(f);
  const wrap = $('#pgWrap'); if (!wrap) return;
  if (okPdf) { const c = await renderPage(f.id, p.n, 1.4).catch(() => null); wrap.innerHTML = ''; if (c) wrap.appendChild(c); else wrap.innerHTML = '<p class="mute small">Sayfa çizilemedi.</p>'; }
  else wrap.innerHTML = '<p class="mute small">Orijinal PDF bu oturumda yok (saklama kapalı). Metin sağda; sayfa görüntüsü için belgeyi yeniden yükleyin.</p>';
}

// ---------- exports ----------
async function download(kind) {
  if (!P?.findings?.length) return toast('Önce analiz tamamlanmalı');
  if (!cap.downloads) return toast('Dosya indirme bu görünümde kullanılamıyor');
  const lang = P.lang || settings.lang; const base = (P.name || 'proje').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60);
  try {
    const blob = kind === 'x' ? await excelReport(P, lang) : await wordReport(P, lang);
    await cap.downloads.save({ filename: `${base}_${kind === 'x' ? (lang === 'en' ? 'Requirements' : 'Gereksinim_Teyit') + '.xlsx' : (lang === 'en' ? 'Report' : 'Rapor') + '.docx'}`, data: blob });
    P.exported = true; hist('Çıktı', kind === 'x' ? 'Excel indirildi' : 'Word indirildi'); save(); renderSteps();
  } catch (e) { if (e?.code !== 'declined') toast('İndirme yapılamadı: ' + (e?.code || e?.message || e)); }
}
$('#dlX').addEventListener('click', () => download('x')); $('#dlW').addEventListener('click', () => download('w'));

// ---------- settings & data flow ----------
function renderSettings() {
  $('#setBody').innerHTML = `<h3 style="margin-top:0">Rol bazında model</h3><p class="small mute">"Otomatik" seçenekler Claude'un güncel modeline kendiliğinden geçer. Belirli model adı, hesabınızda yoksa otomatik kademeye düşer; hangi modelin yanıt verdiği Veri akışı'nda görünür.</p>
   ${Object.entries(ROLES).map(([k, l]) => `<label class="small" for="m-${k}"><b>${l}</b></label><select id="m-${k}" data-m="${k}" style="margin-bottom:8px">${MODEL_CHOICES.map(([v, t]) => `<option value="${v}" ${settings.models[k] === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`).join('')}
   <h3>Çıktı dili (varsayılan)</h3><select id="sLang"><option value="tr" ${settings.lang === 'tr' ? 'selected' : ''}>Türkçe</option><option value="en" ${settings.lang === 'en' ? 'selected' : ''}>English</option></select>
   <h3>Maskeleme</h3><label class="row"><input type="checkbox" id="sMask" ${settings.mask.enabled ? 'checked' : ''}> Gönderimden önce proje kodlarını ve fiyatları maskele</label>
   <label for="sTerms" class="small">Maskelenecek proje kodları / terimler (satır başına bir tane)</label><textarea id="sTerms" rows="3">${esc(settings.mask.terms.join('\n'))}</textarea>
   <p class="small mute">Fiyatlar (para birimli tutarlar ve fiyat sütunlarındaki sayılar) otomatik maskelenir. Eşleşme tablosu yalnız bu tarayıcıda tutulur; çıktılar gerçek değerlerle gelir. Müşteri adı maskelenmez.</p>
   <h3>Saklama</h3><label class="row"><input type="checkbox" id="sKeep" ${settings.keepPdf ? 'checked' : ''}> Orijinal PDF'leri sayfa görüntüsü için sakla</label>
   <h3>Diğer sağlayıcılar (API anahtarı)</h3><div class="note">Bu sayfa güvenlik politikası gereği yalnız Claude'a bağlanabilir; OpenAI veya Gemini'ye doğrudan istek gönderemez. Bu yüzden API anahtarı alanı şimdilik kapalı. Başka sağlayıcı gerekirse, anahtarı güvenle tutan küçük bir sunucu katmanıyla eklenebilir.</div>
   <input type="password" disabled placeholder="API anahtarı (yakında)" aria-label="API anahtarı (kapalı)">
   <h3>Bağlantı durumu</h3><p class="small">Claude: ${cap.sample ? 'bağlı' : 'yok'} · Kayıt: ${cap.db && cap.uid ? 'açık (size özel)' : 'kapalı'} · İndirme: ${cap.downloads ? 'açık' : 'kapalı'} · Görüntü gönderme: ${cap.limits?.images ? `açık (çağrı başına ${cap.limits.images.maxCount})` : 'kapalı'}</p>`;
}
$('#setBody').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.m) settings.models[t.dataset.m] = t.value; else if (t.id === 'sLang') settings.lang = t.value; else if (t.id === 'sMask') settings.mask.enabled = t.checked;
  else if (t.id === 'sTerms') settings.mask.terms = t.value.split('\n').map(s => s.trim()).filter(Boolean); else if (t.id === 'sKeep') settings.keepPdf = t.checked;
  saveSettings(); toast('Ayar kaydedildi');
});
function renderData() {
  const L = P?.dataLog || [];
  $('#dataBody').innerHTML = `<p class="small">Bu projede yapay zekâya giden her çağrı aşağıdadır. Sağlayıcı: Anthropic (Claude), sizin hesabınız. Dış e-posta veya teklif gönderimi yapılmaz.</p>
   ${L.length ? `<table class="stack"><thead><tr><th>Zaman</th><th>Rol</th><th>Model</th><th>Giden veri</th></tr></thead><tbody>${L.slice().reverse().map(d => `<tr><td>${esc(d.at)}</td><td>${esc(d.role)}</td><td>${esc(d.applied || d.model)}<div class="small mute">istenen: ${esc(d.model)}</div></td><td>${esc(d.docs)} · ${Number(d.chars).toLocaleString('tr-TR')} karakter · ${d.images} görüntü · ${d.masked} maskeli${d.truncated ? ' · <b>kesildi</b>' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">Henüz çağrı yok.</p>'}`;
}

// ---------- game room ----------
async function gameAct(a, b) {
  if (a === 'g-add') { const v = $('#gNew').value.trim(); if (!v) return; game.tasks.push({ text: v, done: false }); saveGame(); renderSide(); }
  else if (a === 'g-plan') { game.plan = SAFARI_PLAN; saveGame(); renderSide(); }
  else if (a === 'g-copy') { const x = game.ideas.find(i => i.id === b.dataset.id); try { await navigator.clipboard.writeText(x.text); toast('Kopyalandı'); } catch { toast('Kopyalanamadı; metni seçip kopyalayın'); } }
  else if (a === 'g-take') { if (!game.tasks.some(t => t.text === b.dataset.t)) game.tasks.push({ text: b.dataset.t, done: false }); saveGame(); toast('Görevlere eklendi'); renderSide(); }
  else if (a === 'g-use') { gDraft = b.dataset.t; renderSide(); document.getElementById('gTask')?.focus(); }
  else if (a === 'g-del') { game.proposals = game.proposals.filter(x => x.id !== b.dataset.id); saveGame(); renderSide(); }
  else if (a === 'g-send' || a === 'g-dl') {
    const x = game.proposals.find(i => i.id === b.dataset.id); if (!x) return; const txt = handoffText(x);
    if (a === 'g-send') { try { await navigator.clipboard.writeText(txt); x.sent = true; saveGame(); renderSide(); toast('Kopyalandı. Claude Code oturumuna yapıştırın.', 5000); } catch { toast('Kopyalanamadı; "Dosya olarak indir"i kullanın'); } }
    else { if (!cap.downloads) return toast('Dosya indirme bu görünümde kullanılamıyor'); try { await cap.downloads.save({ filename: `pumpz-oneri-${x.id}.md`, data: new Blob([txt], { type: 'text/markdown' }) }); x.sent = true; saveGame(); renderSide(); } catch (e) { if (e?.code !== 'declined') toast('İndirme yapılamadı: ' + (e?.code || e?.message || e)); } }
  }
  else if (a === 'g-run' || a === 'g-change') {
    const task = ($('#gTask')?.value ?? gDraft).trim(); if (!task) { $('#gTask')?.focus(); return toast('Önce "İstek" kutusuna oyunda ne istediğinizi yazın'); }
    if (a === 'g-change' && gcode.state !== 'ok') return toast('Oyun kodu yüklenemedi');
    game.busy = true; progress.game = { chars: 0 }; renderSide();
    const c = new AbortController();
    try {
      const sm = settings.models.game; const o = { cache: false, signal: c.signal, onText: ({ text }) => { progress.game.chars = text.length; } };
      if (sm.startsWith('tier:')) o.modelTier = sm.slice(5); else { o.model = sm; o.modelTier = 'default'; }
      const notes = game.tasks.filter(t => !t.done).map(t => t.text).join('; ');
      const limit = (cap.limits?.maxPromptBytes || 262144) - 6000;
      const ctx = gameContext(task, a === 'g-change' ? limit - 5000 : Math.min(limit - 3000, 60000));
      const prompt = a === 'g-change' ? gameChangePrompt(task, notes, ctx.text) : gamePrompt(task, notes, ctx.text);
      if (a === 'g-run') {
        const r = await cap.sample(prompt, o);
        game.ideas.push({ id: uidGen(), at: nowStr(), task, text: r.text, ctx: ctx.mode }); saveGame();
      } else {
        const r = await cap.sample(prompt, o); let out;
        try { out = parseJSON(r.text); } catch { out = await cap.sample.json(`Aşağıdaki yanıt geçerli JSON değil. İçeriği DEĞİŞTİRMEDEN, özellikle "find" ve "replace" metinlerine dokunmadan yalnız geçerli JSON olarak yeniden yaz.\n\n${r.text.slice(0, 200000)}`, { modelTier: 'default', cache: false, signal: c.signal }); }
        const x = { id: uidGen(), at: nowStr(), task, base: gcode.meta?.commit || '', ctx: ctx.mode, title: String(out.title || ''), summary: String(out.summary || ''), needs_context: String(out.needs_context || ''),
          test_steps: (out.test_steps || []).map(String), risks: (out.risks || []).map(String), follow_ups: (out.follow_ups || []).map(String),
          changes: (out.changes || []).map(c => ({ why: String(c.why || ''), find: String(c.find ?? ''), replace: String(c.replace ?? '') })), truncated: !!r.truncated };
        checkChanges(x); game.proposals.push(x); saveGame();
        const okN = x.changes.filter(c => c.st === 'ok').length;
        toast(x.changes.length ? `Öneri hazır: ${okN}/${x.changes.length} değişiklik uygulanabilir` : 'Öneri değişiklik içermiyor' + (x.needs_context ? ' (ek bağlam istendi)' : ''), 5000);
      }
    } catch (e) { toast('Oyun isteği tamamlanamadı: ' + (e.code || e.message)); }
    game.busy = false; renderAll();
  }
}
// ---------- Pumpz code link ----------
async function loadGameCode() {
  gcode.state = 'loading';
  try {
    const [m, t] = await Promise.all([fetch('game/version.json').then(r => r.ok ? r.json() : Promise.reject(r.status)), fetch('game/pumpz.html.txt').then(r => r.ok ? r.text() : Promise.reject(r.status))]);
    Object.assign(gcode, { state: 'ok', text: t, meta: m });
    for (const x of game.proposals || []) checkChanges(x);
  } catch (e) { console.warn('pumpz', e); gcode.state = 'err'; }
  if (sel === 'game') renderSide();
}
const countIn = (s, f) => { let n = 0, i = -1; while ((i = s.indexOf(f, i + 1)) >= 0) if (++n > 1) break; return n; };
function checkChanges(x) { // applies changes in order on a copy of the current game code
  let cur = gcode.text;
  for (const c of x.changes) {
    if (!c.find) { c.st = 'empty'; continue; }
    if (gcode.state !== 'ok') { c.st = c.st || ''; continue; }
    const n = countIn(cur, c.find); c.st = n === 1 ? 'ok' : n === 0 ? 'none' : 'many';
    if (n === 1) { const at = cur.indexOf(c.find); c.line = cur.slice(0, at).split('\n').length; cur = cur.slice(0, at) + c.replace + cur.slice(at + c.find.length); } else c.line = 0;
  }
}
// what the model sees: whole file if it fits, otherwise a map plus the code around matching words
function gameContext(task, budget) {
  const code = gcode.text, m = gcode.meta || {};
  if (gcode.state !== 'ok') return { mode: 'yok', text: 'OYUN KODU: (bu oturumda açılamadı)' };
  const head = `OYUN KODU - Pompa-Oyun/${m.file || 'index.html'} · commit ${m.commit || '?'} · ${m.date || ''}`;
  if (new TextEncoder().encode(code).length + 1000 < budget) return { mode: 'tüm kod', text: `${head} (TAMAMI)\n<<<KOD\n${code}\nKOD>>>` };
  const lines = code.split('\n');
  const map = lines.map((l, i) => /^\s*(?:const|let|var|function|class|async function)\s+[\w$]+|<(?:section|div|nav|header|main|footer)[^>]*\bid=/.test(l) ? `${i + 1}: ${l.trim().slice(0, 140)}` : null).filter(Boolean).join('\n');
  const words = [...new Set((task.toLowerCase().match(/[\p{L}\p{N}_]{4,}/gu) || []))];
  const hits = new Set(); lines.forEach((l, i) => { const ll = l.toLowerCase(); if (words.some(w => ll.includes(w))) hits.add(i); });
  for (const k of ['const fresh', 'let S=', "store.get('pompaFab')"]) { const i = lines.findIndex(l => l.includes(k)); if (i >= 0) hits.add(i); }
  const keep = new Set(); [...hits].forEach(i => { for (let j = Math.max(0, i - 12); j <= Math.min(lines.length - 1, i + 12); j++) keep.add(j); });
  let snip = '', used = map.length + head.length + 400, prev = -2;
  for (const j of [...keep].sort((a, b) => a - b)) { const add = (j !== prev + 1 ? `\n--- satır ${j + 1} ---\n` : '') + lines[j] + '\n'; if (used + add.length > budget) break; snip += add; used += add.length; prev = j; }
  return { mode: 'özet + ilgili parçalar', text: `${head} (dosya tek istekte gönderilemeyecek kadar büyük; aşağıda üst düzey tanım haritası ve isteğe göre seçilmiş parçalar var. "find" metinlerini yalnız PARÇALAR bölümünden kopyala.)\nHARİTA (satır: tanım):\n${map}\n\nPARÇALAR:\n${snip}` };
}
function handoffText(x) {
  const m = gcode.meta || {};
  const payload = { repo: 'Pompa-Oyun', file: m.file || 'index.html', base_commit: x.base, title: x.title, summary: x.summary, changes: x.changes.map(({ why, find, replace }) => ({ why, find, replace })), test_steps: x.test_steps, risks: x.risks };
  return `# Pumpz değişiklik önerisi: ${x.title}\n\nKaynak: Doğan Mühendislik Ofisi, Oyun Geliştiricisi (${x.at}). İstek: ${x.task}\n\nClaude Code için: Pompa-Oyun reposunda ${payload.file} dosyasına aşağıdaki "changes" listesini SIRAYLA uygula. Her "find" metni dosyada tam bir kez geçmeli; geçmiyorsa durup bildir. Temel commit: ${x.base || '?'}. Uyguladıktan sonra test adımlarını kontrol et, sonra commit at.\n\n${x.summary}\n\n~~~json\n${JSON.stringify(payload, null, 1)}\n~~~\n`;
}
const SAFARI_PLAN = `Pumpz A.Ş. - iPhone Safari test planı
1. Açılış: GitHub Pages adresini Safari'de aç; ilk yükleme < 3 sn, konsol hatası yok (Mac Safari > Geliştir > iPhone).
2. Ana ekrana ekle: Paylaş > Ana Ekrana Ekle; ikon, ad ve tam ekran (apple-mobile-web-app-capable) doğru.
3. Dokunma: tüm düğmeler ≥ 44 px; çift dokunma yakınlaştırması kapalı (touch-action: manipulation).
4. Ses: ilk dokunuştan önce ses çalmıyor; sessiz anahtarı açıkken davranış.
5. Kayıt: localStorage ile ilerleme kaydı; uygulamayı kapat-aç, 7 gün sonra Safari temizleme riskine karşı dışa aktarma.
6. Arka plan: uygulama arka plana alınıp dönünce idle kazanç doğru hesaplanıyor (Date.now farkı).
7. Performans: 60 sn oynanışta kare hızı ve pil ısınması; requestAnimationFrame görünmezken duruyor.
8. Yönlendirme: dikey/yatay değişim, çentik (safe-area-inset) kenar boşlukları.
9. Ağ: uçak modunda açılış (önbellek varsa) ve hata mesajı.
10. Sürüm: önbellek kırıcı (?v=) ile yeni sürüm görünüyor.`;

// ---------- overlays ----------
function show(id) { $(id).classList.add('on'); if (id === '#ovSet') renderSettings(); if (id === '#ovData') renderData(); $(id).querySelector('button')?.focus(); }
function hide(id) { $(id).classList.remove('on'); }
document.querySelectorAll('.ov').forEach(o => { o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-close]')) hide('#' + o.id); }); });
addEventListener('keydown', e => { if (e.key === 'Escape') { const on = [...document.querySelectorAll('.ov.on')].pop(); if (on) hide('#' + on.id); } });
$('#btnNew').addEventListener('click', () => openUpload());
$('#btnWork').addEventListener('click', () => openWork());
$('#btnSettings').addEventListener('click', () => show('#ovSet'));
$('#btnData').addEventListener('click', () => show('#ovData'));

function renderAll() { drawOffice(); placeTags(); renderChips(); renderSteps(); renderSide(); renderProjSel(); if ($('#ovWork').classList.contains('on')) renderWork(); }
renderAll();
// centre the office on narrow screens
requestAnimationFrame(() => { const s = $('#scroller'); s.scrollLeft = (s.scrollWidth - s.clientWidth) / 2; });
loadGameCode();
capReady.then(async () => { await loadIndex(); for (const x of game.proposals || []) checkChanges(x); renderAll(); if (projects[0] && !P) loadProject(projects[0].id); });
window.__dmo = { get P() { return P; }, set P(v) { P = v; }, renderAll, runFrom, cap, openWork, select };
}
