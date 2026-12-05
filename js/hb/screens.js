// Harrison Brain — Book Library screens (Phase B1).
import { render, esc, go } from '../app.js';
import { hdb } from './db.js';
import { storageInfo, askPersistent, mb, deleteBookFile } from './files.js';
import { addBooks, runner, setOffset, setPageOverride, findPage, MAX_MB } from './ingest.js';
import { readBookFile } from './files.js';
import { noteReading } from './actrun.js';
import { openPdf } from '../pdf/extract.js';
import { statusBarHtml, wireStatusToggle } from './picker.js';
import { autoprep } from './autoprep.js';
import { bankReset } from './qbank.js';
import { idb } from '../idb.js';

const $ = (id) => document.getElementById(id);
const isIpad = () => /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const fmtTime = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`; };
let unsub = null;

export async function hbScreen(sub, id, extra, ...rest) {
  if (unsub) { unsub(); unsub = null; }
  if (sub === 'book') return bookScreen(id);
  if (sub === 'map') return mappingScreen(id, +extra || 1);
  if (sub === 'page') return pageScreen(id, +extra || 1, rest.join('/'));
  return libraryScreen();
}

// ================= Library =================
async function libraryScreen(msg = '') {
  const [books, st, jobs] = await Promise.all([hdb.all('books'), storageInfo(), hdb.all('jobs')]);
  books.sort((a, b) => (a.part || 0) - (b.part || 0) || (a.chapter || 0) - (b.chapter || 0) || a.title.localeCompare(b.title));
  render(`<h1>📕 Harrison Brain</h1>
    <p class="muted">Your own book, read and organised on this device. Nothing from the book is uploaded anywhere.</p>
    ${msg}
    <div class="card"><b>💾 Storage on this device</b>
      <div class="pbar" style="margin-top:8px"><i style="width:${pct(st.used, st.quota)}%;background:${st.quota && st.used / st.quota > 0.85 ? 'var(--bad)' : 'var(--good)'}"></i></div>
      <div class="small muted">${mb(st.used)} used${st.quota ? ` of about ${mb(st.quota)}` : ''} · ${st.persisted ? '🔒 protected (won\'t be auto-deleted)' : '⚠️ not protected yet'}</div>
      ${st.persisted ? '' : '<button class="btn-sm" id="persist" style="margin-top:8px">🔒 Keep my books safe</button>'}
      ${isIpad() ? `<p class="small" style="margin-top:8px">📱 iPad: add MedQuest to the Home Screen (Share → <b>Add to Home Screen</b>) so Safari never deletes your books. Keep only a few tabs open while a book is being read.</p>` : ''}</div>
    <label class="btn" for="pdfs">➕ Add Book Part (PDF)</label>
    <input type="file" id="pdfs" accept="application/pdf,.pdf" multiple hidden>
    <p class="small muted center">You can pick several chapter or part PDFs at once · up to ${MAX_MB} MB each</p>
    <div id="job"></div>
    <p class="small muted center">Padhai poori hote hi sawal apne aap banenge — kuch dabana nahi hai.</p>
    ${books.length ? statusBarHtml() : ''}
    <h2>📚 My book parts</h2>
    ${books.length ? books.map((b) => bookCard(b, jobs.find((j) => j.id === b.id))).join('') : '<div class="card center muted">No book added yet. Tap <b>Add Book Part</b> and choose a Harrison PDF from your phone.</div>'}
    <h2>🗄 Backup</h2>
    <div class="card"><p class="small">Saves page texts, all your questions, progress and decks to a file <b>on this device</b> (personal study only; the PDFs themselves are not inside).</p>
      <div class="row wrap"><button class="btn-sm" id="backup" ${books.length ? '' : 'disabled'}>⬇ Make backup file</button>
      <label class="btn-sm" for="restore">⬆ Restore from file</label><input type="file" id="restore" accept=".json,application/json" hidden></div>
      <p id="bmsg" class="small"></p></div>`);

  wireStatusToggle();
  if ($('persist')) $('persist').onclick = async () => { await askPersistent(); libraryScreen(); };
  $('pdfs').onchange = async (e) => {
    const files = [...e.target.files]; if (!files.length) return;
    $('job').innerHTML = `<div class="card">⏳ Saving ${files.length} file${files.length > 1 ? 's' : ''} on this device…</div>`;
    const r = await addBooks(files);
    askPersistent().catch(() => {}); autoprep.kick();
    libraryScreen(r.skipped.length ? `<div class="card review no">${r.skipped.map((s) => `<div>⚠️ <b>${esc(s.name)}</b>: ${esc(s.reason)}</div>`).join('')}</div>` : '');
  };
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Tap again to delete'; return; }
    if (runner.state.bookId === b.dataset.del && runner.state.running) runner.pause();
    await hdb.deleteBook(b.dataset.del); await deleteBookFile(b.dataset.del); libraryScreen();
  });
  document.querySelectorAll('[data-resume]').forEach((b) => b.onclick = () => { runner.start(); });
  $('backup').onclick = () => makeBackup().catch((e) => { $('bmsg').textContent = '⚠️ ' + e.message; });
  $('restore').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('bmsg').textContent = '⏳ Restoring…';
    try { const n = await restoreBackup(f); libraryScreen(`<div class="card review ok">✓ Restored ${n} book part(s). Add the same PDF files again to see the original pages.</div>`); }
    catch (err) { $('bmsg').textContent = '⚠️ ' + err.message; }
  };
  const drawJob = (s) => {
    const el = $('job'); if (!el) return;
    if (!s.running && !jobs.length) { el.innerHTML = s.error ? `<div class="card review no">⚠️ Stopped while ${esc(s.error)}</div>` : ''; return; }
    const book = books.find((b) => b.id === s.bookId);
    const left = s.total && s.msPerPage ? (s.total - s.n) * s.msPerPage : 0;
    el.innerHTML = `<div class="card"><b>📖 Reading ${esc(book?.title || 'book')}</b>
      <div class="bar" style="height:12px;margin:8px 0"><i style="width:${pct(s.n, s.total)}%"></i></div>
      <div class="small">Page <b>${s.n}</b> of ${s.total || '…'}${left ? ` · about ${fmtTime(left)} left` : ''}${s.paused ? ' · <b>paused</b>' : ''}</div>
      ${s.error ? `<div class="card review no small" style="margin-top:8px">⚠️ Stopped while ${esc(s.error)}</div>` : ''}
      ${s.ocrWarn ? '<div class="small" style="color:var(--warn)">Some pages are scans; reading them needs internet once. They are marked "needs OCR".</div>' : ''}
      <div class="row" style="margin-top:8px">${s.running && !s.paused ? '<button class="btn-sm" id="pause">⏸ Pause</button>' : '<button class="btn-sm go" id="resume">▶ Resume</button>'}</div>
      ${isIpad() ? '<p class="small muted">Tip: keep this screen open and close other tabs.</p>' : ''}</div>`;
    if ($('pause')) $('pause').onclick = () => runner.pause();
    if ($('resume')) $('resume').onclick = () => runner.start();
  };
  drawJob(runner.state);
  unsub = runner.on((s) => { drawJob(s); if (!s.running && !s.paused && !s.error) setTimeout(() => location.hash.startsWith('#/hb') && !location.hash.includes('/', 4) && libraryScreen(), 300); });
  if (jobs.length && !runner.state.running && !runner.state.paused) runner.start();     // resume automatically after the app was closed
}

function bookCard(b, job) {
  const status = b.fileMissing ? '<span class="badge warn">PDF missing — add it again</span>'
    : b.status === 'ready' ? '<span class="badge" style="color:var(--good)">✓ ready</span>'
    : job ? `<span class="badge warn">${b.status === 'paused' ? 'paused' : 'reading'} · ${pct(job.next - 1, b.pages)}%</span>` : `<span class="badge">${esc(b.status)}</span>`;
  const range = b.offset !== null && b.offset !== undefined ? `p. ${1 + b.offset}–${b.pages + b.offset}` : 'printed pages not set';
  return `<div class="card"><div class="row"><span style="font-size:28px">📗</span><div style="flex:1">
      <b>${esc(b.title)}</b><div class="small muted">${b.part ? `Part ${b.part} · ` : ''}${b.chapter ? `Chapter ${b.chapter} · ` : ''}${b.pages} PDF pages · ${range}</div></div></div>
    <div class="row wrap" style="margin-top:8px">${status}
      ${b.status === 'ready' ? `<a class="btn-sm go" href="#/hb/book/${b.id}">Open</a>` : ''}
      ${job && !runner.state.running ? `<button class="btn-sm" data-resume="${b.id}">▶ Resume</button>` : ''}
      <button class="btn-sm danger" data-del="${b.id}">🗑 Delete</button></div></div>`;
}

// ================= Book detail =================
async function bookScreen(id) {
  const b = await hdb.get('books', id);
  if (!b) return go('#/hb');
  const tables = (b.captions || []).filter((c) => c.kind === 'table').length, figs = (b.captions || []).filter((c) => c.kind === 'figure').length;
  const heads = (b.headings || []).filter((h) => h.l <= 2);
  render(`<h1>📗 ${esc(b.title)}</h1>
    <div class="card form">
      <label>Title<input id="bt" value="${esc(b.title)}" maxlength="120"></label>
      <div class="row"><label style="flex:1">Part no.<input id="bp" type="number" value="${b.part ?? ''}"></label><label style="flex:1">Chapter no.<input id="bc" type="number" value="${b.chapter ?? ''}"></label></div>
      <button class="btn-sm go" id="save">💾 Save</button></div>
    <div class="card"><div class="row wrap">
      <div class="stat"><b>${b.pages}</b><span class="small">pages</span></div>
      <div class="stat"><b>${b.twoColPages || 0}</b><span class="small">2-column</span></div>
      <div class="stat"><b>${tables}/${figs}</b><span class="small">tables/figs</span></div>
      <div class="stat"><b>${b.ocrPages || 0}${b.needsOcr ? `+${b.needsOcr}?` : ''}</b><span class="small">OCR pages</span></div></div>
      ${b.needsOcr ? `<p class="small" style="color:var(--warn)">${b.needsOcr} scanned page(s) could not be read yet (OCR needs internet once).</p>` : ''}</div>
    <div class="card"><b>🔢 Page numbers</b><p class="small">${b.offset !== null && b.offset !== undefined ? `PDF page 1 = printed page <b>${1 + b.offset}</b> (${b.offsetSource === 'manual' ? 'set by you' : 'found automatically'}).` : 'Printed page numbers were not found. Please set them.'}</p>
      <a class="btn-sm go" href="#/hb/map/${b.id}">Check page mapping</a></div>
    <div class="card form"><b>🔎 Look at a page</b>
      <div class="row"><input id="pnum" type="number" placeholder="Page no." style="flex:1"><select id="pkind" style="flex:1"><option value="printed">Printed page</option><option value="pdf">PDF page</option></select></div>
      <button class="btn-sm go" id="open">Show exact text</button><p id="pmsg" class="small"></p></div>
    ${b.chapters?.length ? `<h2>Chapters</h2><div class="card small">${b.chapters.slice(0, 200).map((c) => `<div>📖 <b>${c.num}</b> ${esc(c.title)} <span class="muted">— PDF p.${c.n}</span></div>`).join('')}</div>` : ''}
    <h2>Headings found (${(b.headings || []).length})</h2>
    <div class="card small heads">${heads.slice(0, 300).map((h) => `<a href="#/hb/page/${b.id}/${h.n}" class="h${h.l}">${esc(h.t)} <span class="muted">${h.p ? 'p.' + h.p : 'pdf ' + h.n}</span></a>`).join('') || '<span class="muted">None found.</span>'}</div>
    <a class="btn ghost" href="#/hb">← Library</a>`);
  $('save').onclick = async () => {
    Object.assign(b, { title: $('bt').value.trim() || b.title, part: $('bp').value ? +$('bp').value : null, chapter: $('bc').value ? +$('bc').value : null });
    await hdb.put('books', b); $('save').textContent = '✓ Saved';
  };
  $('open').onclick = async () => {
    const num = +$('pnum').value; if (!num) return;
    const hit = $('pkind').value === 'pdf' ? { page: await hdb.page(b.id, num) } : await findPage([b], num, 'printed');
    if (!hit?.page) { $('pmsg').textContent = 'That page is not in this book part.'; return; }
    go(`#/hb/page/${b.id}/${hit.page.n}`);
  };
}

// ================= Reader: exact page text (+ original page, highlight, Ask Harrison) =================
async function pageScreen(id, n, hl = '') {
  const [b, p] = await Promise.all([hdb.get('books', id), hdb.page(id, n)]);
  if (!b || !p) return go('#/hb');
  render(`<div class="row"><a class="btn-sm" href="#/hb/page/${id}/${n - 1}" ${n <= 1 ? 'style="visibility:hidden"' : ''}>◀</a>
      <div style="flex:1;text-align:center"><b>${p.printed ? `Page ${p.printed}` : `PDF page ${n}`}</b><div class="small muted">${esc(b.title)} · PDF ${n}/${b.pages} · ${p.columns === 2 ? '2 columns' : '1 column'}${p.ocr ? ' · <span style="color:var(--warn)">OCR — may have errors</span>' : ''}</div></div>
      <a class="btn-sm" href="#/hb/page/${id}/${n + 1}" ${n >= b.pages ? 'style="visibility:hidden"' : ''}>▶</a></div>
    <div class="row wrap" style="margin:8px 0"><button class="btn-sm" id="orig">📄 Original page</button><a class="btn-sm" href="#/hb/book/${id}">📗 Book</a></div>
    <div id="origBox"></div>
    <div class="card raw" id="rawText">${p.blocks.map((bl) => blockHtml(bl)).join('') || '<p class="muted">No text on this page.' + (p.needsOcr ? ' It looks scanned — OCR needs internet once.' : '') + '</p>'}</div>
    <p class="small muted">Exact text from your PDF, in reading order. Long-press or select a sentence to ask Harrison about it.</p>
    <a class="hb-fab" href="#/ask/about/${id}/${n}" title="Ask Harrison about this page">🩺<span>Ask</span></a>
    <button class="hb-askpill" id="askSel" hidden>🩺 Ask Harrison about this</button>`);
  noteReading(id, n);
  $('orig').onclick = () => showOriginal(id, n);
  if (hl === '~orig') showOriginal(id, n);
  else if (hl) highlight(hl);
  // selection → "Ask Harrison about this"
  const pill = $('askSel');
  const selText = () => { const sel = getSelection(); return sel && !sel.isCollapsed && $('rawText')?.contains(sel.anchorNode) ? sel.toString().trim() : ''; };
  const onSel = () => { if (!$('askSel')) return document.removeEventListener('selectionchange', onSel); pill.hidden = selText().length < 8; };
  document.addEventListener('selectionchange', onSel);
  pill.onclick = () => { const t = selText() || pill.dataset.t || ''; go(`#/ask/about/${id}/${n}/${encodeURIComponent(t.slice(0, 400))}`); };
  // long-press a paragraph → pick its sentence under the finger
  let timer = null;
  $('rawText').addEventListener('touchstart', (e) => {
    const el = e.target.closest('.raw-p,.raw-h,.raw-cap,td'); if (!el) return;
    timer = setTimeout(() => {
      const sentences = el.textContent.split(/(?<=[.!?])\s+/);
      const t = sentences.length === 1 ? sentences[0] : sentences.reduce((a, x) => (x.length > a.length ? x : a), '');
      document.querySelectorAll('#rawText .hl').forEach((x) => x.classList.remove('hl'));
      el.classList.add('hl'); pill.dataset.t = t.slice(0, 400); pill.hidden = false;
    }, 550);
  }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach((ev) => $('rawText').addEventListener(ev, () => clearTimeout(timer), { passive: true }));
}

function highlight(text) {
  const want = new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) || []);
  if (!want.size) return;
  let best = null, bestScore = 0;
  document.querySelectorAll('#rawText .raw-p, #rawText .raw-h, #rawText .raw-cap, #rawText td').forEach((el) => {
    const words = el.textContent.toLowerCase().match(/[a-z0-9]{3,}/g) || [];
    const sc = [...want].filter((w) => words.includes(w)).length / want.size;
    if (sc > bestScore) { bestScore = sc; best = el; }
  });
  if (best && bestScore >= 0.3) { best.classList.add('hl'); setTimeout(() => best.scrollIntoView({ block: 'center' }), 50); }
}

async function showOriginal(id, n) {
  const box = $('origBox'); if (!box) return;
  box.innerHTML = '<div class="card small">⏳ Drawing the original page…</div>';
  try {
    const file = await readBookFile(id);
    if (!file) throw new Error('missing');
    const doc = await openPdf(file);
    const page = await doc.getPage(n);
    const w = Math.min(box.clientWidth || 360, 900), vp1 = page.getViewport({ scale: 1 }), scale = (w / vp1.width) * Math.min(2, devicePixelRatio || 1);
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.className = 'orig-page';
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    box.innerHTML = ''; box.appendChild(c);
    try { await (doc.loadingTask?.destroy ? doc.loadingTask.destroy() : doc.destroy?.()); } catch { /* closed */ }
  } catch { box.innerHTML = '<div class="card small">The PDF file is not on this device any more. Add it again in the Book Library to see the original page.</div>'; }
}

export function blockHtml(bl) {
  if (bl.type === 'header' || bl.type === 'footer') return `<div class="raw-edge">${esc(bl.lines.join(' '))}</div>`;
  if (bl.type === 'heading') return `<div class="raw-h h${bl.level || 2}">${esc(bl.lines.join(' '))}</div>`;
  if (bl.type === 'caption') return `<div class="raw-cap">${bl.kind === 'table' ? '📋' : '🖼'} ${esc(bl.lines.join(' '))}</div>`;
  if (bl.type === 'table') return `<div class="scroll"><table class="raw-table">${bl.rows.map((r, i) => `<tr>${r.map((c) => i === 0 ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  return `<p class="raw-p">${esc(bl.lines.join(' '))}</p>`;   // stored raw_text keeps the exact line breaks
}

// ================= Page mapping =================
async function mappingScreen(id, from) {
  const b = await hdb.get('books', id);
  if (!b) return go('#/hb');
  const rows = [];
  for (let n = from; n <= Math.min(b.pages, from + 39); n++) rows.push(await hdb.page(id, n));
  render(`<h1>🔢 Page mapping</h1><p class="muted small">${esc(b.title)}</p>
    <div class="card form"><p class="small">Printed page = PDF page + <b>offset</b>. Example: if PDF page 1 shows the printed number 3401, the offset is 3400.</p>
      <div class="row"><label style="flex:1">Offset<input id="off" type="number" value="${b.offset ?? ''}" placeholder="e.g. 3400"></label>
      <button class="btn-sm go" id="saveOff" style="align-self:flex-end">💾 Save</button></div>
      <p class="small muted">${b.offsetSource === 'auto' ? 'Found automatically from the page headers.' : b.offsetSource === 'manual' ? 'Set by you.' : 'Not found automatically.'}</p></div>
    <table class="lb"><thead><tr><th>PDF</th><th>Printed</th><th>On page</th><th>Fix</th></tr></thead><tbody>
      ${rows.filter(Boolean).map((p) => `<tr><td>${p.n}</td><td><b>${p.printed ?? '—'}</b></td>
        <td>${p.printedSeen ? '✅' : (p.numbers || []).length ? `<span class="small muted">${(p.numbers || []).slice(0, 3).join(', ')}</span>` : '<span class="muted">—</span>'}</td>
        <td><input class="fix" data-n="${p.n}" type="number" value="${p.printedOverride ?? ''}" placeholder="—" style="width:80px"></td></tr>`).join('')}
    </tbody></table>
    <div class="row" style="margin-top:10px">${from > 1 ? `<a class="btn-sm" href="#/hb/map/${id}/${Math.max(1, from - 40)}">◀ Earlier</a>` : ''}<span class="spacer"></span>${from + 40 <= b.pages ? `<a class="btn-sm" href="#/hb/map/${id}/${from + 40}">Later ▶</a>` : ''}</div>
    <p class="small muted">✅ = the number was seen printed on that page. Use "Fix" only for single odd pages.</p>
    <a class="btn ghost" href="#/hb/book/${id}">← Book</a>`);
  $('saveOff').onclick = async () => { $('saveOff').textContent = '⏳'; await setOffset(id, $('off').value === '' ? null : +$('off').value); mappingScreen(id, from); };
  document.querySelectorAll('.fix').forEach((inp) => inp.onchange = async () => { await setPageOverride(id, +inp.dataset.n, inp.value); inp.style.borderColor = 'var(--good)'; });
}

// ================= Backup / restore (to a file on this device) =================
async function makeBackup() {
  const books = await hdb.all('books');
  const ls = {}; for (const k of Object.keys(localStorage)) if (k.startsWith('medquest.hbPrep.') || k === 'medquest.v1' || k === 'medquest.hbRead' || k === 'medquest.hbRejects' || k.startsWith('medquest.hbSet.')) ls[k] = localStorage.getItem(k);
  let decks = [], dq = []; try { decks = await idb.all('decks'); dq = await idb.all('questions'); } catch { /* none */ }
  const parts = [`{"format":"hb-backup","version":2,"note":"Personal study only - do not share","made":"${new Date().toISOString()}","books":${JSON.stringify(books)},"qbank":${JSON.stringify(await hdb.all('qbank'))},"local":${JSON.stringify(ls)},"decks":${JSON.stringify(decks)},"deckQuestions":${JSON.stringify(dq)},"pages":[`];
  let first = true;
  for (const b of books) await hdb.eachPage(b.id, (p) => { parts.push((first ? '' : ',') + JSON.stringify(p)); first = false; });
  parts.push(']}');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(parts, { type: 'application/json' }));
  a.download = `hb-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function restoreBackup(file) {
  const data = JSON.parse(await file.text());
  if (data?.format !== 'hb-backup') throw new Error('This is not a Harrison Brain backup file.');
  for (const b of data.books || []) {
    const have = await hdb.get('books', b.id);
    await hdb.put('books', { ...b, fileMissing: !have || have.fileMissing !== false ? true : false });
  }
  for (let i = 0; i < (data.pages || []).length; i += 200) await hdb.put('pages', data.pages.slice(i, i + 200));
  for (let i = 0; i < (data.qbank || []).length; i += 200) await hdb.put('qbank', data.qbank.slice(i, i + 200));
  for (const [k, v] of Object.entries(data.local || {})) { try { localStorage.setItem(k, v); } catch { /* full */ } }
  try { for (const d of data.decks || []) await idb.put('decks', d); for (const q of data.deckQuestions || []) await idb.put('questions', q); } catch { /* none */ }
  bankReset(); autoprep.kick();
  return (data.books || []).length;
}
