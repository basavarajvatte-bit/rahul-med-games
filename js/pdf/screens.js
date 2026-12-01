// Screens for "PDF → Game Questions": upload flow, Review, My PDF decks.
import { render, esc, go, onLeave } from '../app.js';
import { getIndex } from '../content.js';
import { idb, uid } from '../idb.js';
import { openPdf, pageLines, ocrPage, stopOcr } from './extract.js';
import { cleanPages, chunkBlocks } from './clean.js';
import { runJob, pendingJobs } from './jobs.js';
import { aiKey, aiConfig } from './ai.js';

const MAX_MB = 50;
const COPYRIGHT = 'Only share decks made from your own notes or free material. Questions made from copyrighted books are for your own private study.';
const $ = (id) => document.getElementById(id);
const TYPE_LABEL = { mcq: 'MCQ', fillgap: 'Fill the gap', truefalse: 'True / False', match: 'Match', lab: 'Lab', case: 'Case' };

// ================= Upload flow =================
export async function pdfScreen() {
  const jobs = await pendingJobs();
  render(`<h1>📄 PDF → Questions</h1>
    <p class="muted">Turn your notes or a book chapter into game questions. The PDF stays on this device.</p>
    ${jobs.map((j) => `<div class="card"><b>⏸ Unfinished: ${esc(j.deck.name)}</b>
      <div class="muted small">Section ${j.next} of ${j.chunks.length} done · ${j.mode === 'ai' ? 'AI' : 'Offline'} mode</div>
      <button class="btn" data-resume="${j.id}" style="margin-top:10px">▶ Resume</button></div>`).join('')}
    <label class="btn" for="pdfIn" style="margin-top:6px">📄 Upload PDF</label>
    <input type="file" id="pdfIn" accept="application/pdf,.pdf" hidden>
    <p class="muted small center">Max ${MAX_MB} MB · works best with typed notes (scanned pages need internet once for the reader)</p>
    <a class="btn secondary" href="#/decks">📚 My PDF decks</a>
    <p class="muted small">${COPYRIGHT}</p>`);
  document.querySelectorAll('[data-resume]').forEach((b) => b.onclick = () => generate(b.dataset.resume));
  $('pdfIn').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_MB * 1024 * 1024) return alertCard(`This PDF is ${(file.size / 1048576).toFixed(0)} MB. Please use a file under ${MAX_MB} MB, or split it.`);
    render(`<div class="card center pad">⏳ Opening <b>${esc(file.name)}</b>…</div>`);
    try { optionsStep(file, await openPdf(file)); }
    catch (err) { alertCard(`Could not open this PDF. ${esc(err.message || '')}`); }
  };
}

function alertCard(msg) {
  render(`<div class="card"><b>⚠️ ${msg}</b></div><button class="btn" id="again">Try again</button>`);
  $('again').onclick = pdfScreen;
}

async function optionsStep(file, doc) {
  const idx = await getIndex();
  const pages = doc.numPages, hasKey = !!aiKey.get();
  const name = file.name.replace(/\.pdf$/i, '');
  render(`<h1>📄 ${esc(file.name)}</h1>
    <div class="card"><b>${pages} page${pages > 1 ? 's' : ''}</b></div>
    <div class="card form">
      <label>Pages to use<div class="row"><input type="number" id="pFrom" min="1" max="${pages}" value="1"><span>to</span>
        <input type="number" id="pTo" min="1" max="${pages}" value="${Math.min(pages, 30)}"></div></label>
      <label>Deck name<input id="dName" value="${esc(name)}" maxlength="60"></label>
      <label>Subject<select id="dSub">${idx.subjects.map((s) => `<option ${s.name === 'Medicine' ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      <label>Questions per section<input type="number" id="dN" min="1" max="10" value="5"></label>
      <div><b>How to make questions</b>
        <label class="radio"><input type="radio" name="mode" value="offline" checked> <span><b>Offline</b> (free, no internet) — simple fill-the-gap, true/false and MCQs</span></label>
        <label class="radio ${hasKey ? '' : 'off'}"><input type="radio" name="mode" value="ai" ${hasKey ? '' : 'disabled'}> <span><b>AI</b> (better questions) — ${hasKey ? 'uses your Gemini key' : 'add your free key in <a href="#/settings"><u>Settings</u></a> first'}</span></label>
      </div>
    </div>
    <p class="muted small">${COPYRIGHT}</p>
    <div id="privacy"></div>
    <button class="btn" id="make">✨ Make questions</button>
    <button class="btn ghost" id="cancelOpts">Cancel</button>`);
  $('cancelOpts').onclick = () => { closeDoc(doc); pdfScreen(); };
  onLeave(() => closeDoc(doc));
  $('make').onclick = () => {
    const from = clamp(+$('pFrom').value, 1, pages), to = clamp(+$('pTo').value, from, pages);
    const opts = { from, to, name: $('dName').value.trim() || name, subject: $('dSub').value, n: clamp(+$('dN').value || 5, 1, 10),
      mode: document.querySelector('input[name=mode]:checked').value, file: file.name };
    if (opts.mode === 'ai' && !aiConfig.get().privacyOk) {
      $('privacy').innerHTML = `<div class="card" style="border:2px solid var(--warn)"><b>🔒 Before the first AI run</b>
        <p>In AI mode, the <b>text</b> of the pages you chose is sent, one section at a time, to Google Gemini using <b>your</b> key. The PDF file itself never leaves this device. Don't use AI mode for private patient data.</p>
        <button class="btn" id="okPriv">I understand — continue</button></div>`;
      $('okPriv').onclick = () => { aiConfig.set({ privacyOk: true }); $('privacy').innerHTML = ''; $('make').click(); };
      $('privacy').scrollIntoView({ behavior: 'smooth' });
      return;
    }
    extract(doc, opts);
  };
}
const closeDoc = (doc) => { try { (doc.loadingTask || doc).destroy?.(); } catch { /* already closed */ } };
const clamp = (v, a, b) => Math.min(b, Math.max(a, isNaN(v) ? a : v));

async function extract(doc, opts) {
  const ctl = new AbortController();
  onLeave(() => { ctl.abort(); closeDoc(doc); stopOcr(); });
  progressView('Reading pages…', () => ctl.abort());
  const pages = [];
  let ocrFail = 0, ocrUsed = 0;
  try {
    for (let n = opts.from; n <= opts.to; n++) {
      if (ctl.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      setProgress((n - opts.from) / (opts.to - opts.from + 1), `Reading page ${n - opts.from + 1} of ${opts.to - opts.from + 1}…`);
      let { lines, scanned } = await pageLines(doc, n);
      if (scanned) {
        setProgress((n - opts.from) / (opts.to - opts.from + 1), `Page ${n - opts.from + 1} of ${opts.to - opts.from + 1}: scanned page, reading the image (slow)…`);
        try { lines = await ocrPage(doc, n); ocrUsed++; } catch { ocrFail++; lines = []; }
      }
      pages.push({ page: n, lines });
    }
  } catch (e) {
    if (e.name === 'AbortError') return pdfScreen();
    return alertCard(`Reading failed: ${esc(e.message)}`);
  } finally { stopOcr(); }
  const chunks = chunkBlocks(cleanPages(pages), opts.name);
  closeDoc(doc);                                              // the PDF is not kept
  if (!chunks.length) return alertCard(ocrFail ? 'These pages look scanned and the scan reader could not load (it needs internet the first time). Connect to the internet and try again.' : 'No readable text found on these pages.');
  const deck = { id: uid('deck-'), name: opts.name, subject: opts.subject, file: opts.file, pages: [opts.from, opts.to],
    created: new Date().toISOString(), status: 'making', ocrUsed };
  await idb.put('decks', deck);
  await idb.put('jobs', { id: deck.id, mode: opts.mode, n: opts.n, chunks, next: 0, made: 0, log: [] });
  generate(deck.id);
}

async function generate(deckId) {
  const ctl = new AbortController();
  onLeave(() => ctl.abort());
  progressView('Making questions…', () => ctl.abort());
  try {
    const r = await runJob(deckId, { signal: ctl.signal, onProgress: ({ i, total, chunk, made, wait, error }) => {
      setProgress(i / total, wait ? `⏳ ${esc(error)} Waiting ${Math.round(wait / 1000)} s, then trying again…`
        : `Section ${i + 1} of ${total} · page ${chunk.page} · “${esc(chunk.heading)}” · ${made} questions so far`);
    } });
    go(`#/review/${deckId}`);
    void r;
  } catch (e) {
    if (e.name === 'AbortError') {
      render(`<div class="card"><b>⏸ Paused.</b><p class="muted">Questions made so far are saved. You can resume any time from <b>PDF → Questions</b> or <b>My PDF decks</b>.</p></div>
        <a class="btn" href="#/review/${deckId}">Review what's made so far</a><button class="btn secondary" id="back2">Back</button>`);
      $('back2').onclick = pdfScreen;
    } else {
      render(`<div class="card"><b>⚠️ Stopped: ${esc(e.message)}</b><p class="muted">Your progress is saved. Fix the problem (for example the key in Settings, or wait for the free limit to reset) and tap Resume.</p></div>
        <button class="btn" id="res">▶ Resume</button><a class="btn secondary" href="#/review/${deckId}">Review what's made so far</a>`);
      $('res').onclick = () => generate(deckId);
    }
  }
}

function progressView(title, onCancel) {
  render(`<div class="card"><h1>${title}</h1><div class="bar" style="height:14px"><i id="pbar" style="width:0%"></i></div>
    <p id="ptext" class="muted">Starting…</p></div><button class="btn ghost" id="pcancel">✖ Cancel</button>`);
  $('pcancel').onclick = onCancel;
}
function setProgress(f, text) {
  const b = $('pbar'), t = $('ptext');
  if (b) b.style.width = Math.round(f * 100) + '%';
  if (t) t.innerHTML = text;
}

// ================= Review =================
const reviewState = { filters: {}, limit: 40 };

export async function reviewScreen(deckId) {
  const deck = await idb.get('decks', deckId);
  if (!deck) return go('#/decks');
  let qs = (await idb.byDeck(deckId)).sort((a, b) => a.page - b.page);
  const job = await idb.get('jobs', deckId);
  const f = reviewState.filters[deckId] ||= { topic: '', type: '', method: '', status: qs.some((q) => q.status === 'pending') ? 'pending' : '' };
  const topics = [...new Set(qs.map((q) => q.topic))];
  const shown = qs.filter((q) => (!f.topic || q.topic === f.topic) && (!f.type || q.type === f.type) && (!f.method || q.method === f.method) && (!f.status || q.status === f.status));
  const approved = qs.filter((q) => q.status === 'approved').length;
  const sel = (id, label, opts, val) => `<label class="flt">${label}<select id="${id}"><option value="">All</option>${opts.map(([v, t]) => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const byPage = new Map();
  for (const q of shown.slice(0, reviewState.limit)) { if (!byPage.has(q.page)) byPage.set(q.page, []); byPage.get(q.page).push(q); }

  render(`<h1>✅ Review questions</h1>
    <div class="card">
      <div class="row"><input id="dname" value="${esc(deck.name)}" maxlength="60" aria-label="Deck name"><button class="icon-btn" id="saveName" aria-label="Save name">💾</button></div>
      <div class="muted small" style="margin-top:6px">${esc(deck.subject)} · from ${esc(deck.file)} (pages ${deck.pages[0]}–${deck.pages[1]})</div>
      <div class="row" style="margin-top:10px"><div class="stat"><b>${approved}</b><span class="small">approved</span></div>
        <div class="stat"><b>${qs.length - approved}</b><span class="small">waiting</span></div><div class="stat"><b>${qs.length}</b><span class="small">total</span></div></div>
      ${job ? `<p class="small" style="color:var(--warn)">⏸ Not finished (section ${job.next} of ${job.chunks.length}). <a href="#/pdf"><u>Resume</u></a></p>` : ''}
      ${deck.log?.length ? `<details class="small muted"><summary>${deck.log.length} items were skipped by the quality checks</summary>${deck.log.slice(0, 50).map((l) => `<div>p.${l.page}: ${esc(l.reason)}</div>`).join('')}</details>` : ''}
      <p class="small muted">Only <b>approved</b> questions appear in games. Please check every fact before approving.</p>
      ${approved ? `<a class="btn" href="#/pick/quizblitz">▶ Play (choose this deck under “Play from”)</a>` : ''}
    </div>
    <div class="filters">
      ${sel('fStatus', 'Status', [['pending', 'Waiting'], ['approved', 'Approved']], f.status)}
      ${sel('fType', 'Type', Object.entries(TYPE_LABEL).filter(([k]) => qs.some((q) => q.type === k)), f.type)}
      ${sel('fMethod', 'Made by', [['offline', 'Auto-simple'], ['ai', 'AI']].filter(([k]) => qs.some((q) => q.method === k)), f.method)}
      ${sel('fTopic', 'Topic', topics.map((t) => [t, t]), f.topic)}
    </div>
    ${shown.some((q) => q.status !== 'approved') ? `<button class="btn secondary" id="apprAll">✔ Approve all ${shown.filter((q) => q.status !== 'approved').length} shown</button>` : ''}
    ${!shown.length ? `<div class="card center muted">No questions match these filters.</div>` : ''}
    ${[...byPage].map(([page, list]) => `
      <div class="row" style="margin:18px 0 8px"><b>Page ${page}</b><span class="spacer"></span>
        ${list.some((q) => q.status !== 'approved') ? `<button class="btn-sm" data-page="${page}">✔ Approve all on this page</button>` : ''}</div>
      ${list.map(cardHtml).join('')}`).join('')}
    ${shown.length > reviewState.limit ? `<button class="btn secondary" id="more">Show more (${shown.length - reviewState.limit} left)</button>` : ''}`);

  const refresh = () => reviewScreen(deckId);
  $('saveName').onclick = async () => { deck.name = $('dname').value.trim() || deck.name; await idb.put('decks', deck); $('saveName').textContent = '✓'; };
  [['fStatus', 'status'], ['fType', 'type'], ['fMethod', 'method'], ['fTopic', 'topic']].forEach(([id, k]) => $(id).onchange = (e) => { f[k] = e.target.value; reviewState.limit = 40; refresh(); });
  if ($('more')) $('more').onclick = () => { reviewState.limit += 40; refresh(); };
  if ($('apprAll')) $('apprAll').onclick = async () => { await setStatus(shown, 'approved'); refresh(); };
  document.querySelectorAll('[data-page]').forEach((b) => b.onclick = async () => {
    await setStatus(qs.filter((q) => q.page === +b.dataset.page && shown.includes(q)), 'approved'); refresh();
  });
  document.querySelectorAll('[data-act]').forEach((b) => b.onclick = async () => {
    const q = qs.find((x) => x.id === b.dataset.id);
    if (b.dataset.act === 'approve') { await setStatus([q], q.status === 'approved' ? 'pending' : 'approved'); refresh(); }
    if (b.dataset.act === 'delete') {
      if (b.dataset.sure) { await idb.del('questions', q.id); refresh(); }
      else { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; }
    }
    if (b.dataset.act === 'edit') editCard(q, refresh);
  });
}

async function setStatus(list, status) {
  await idb.put('questions', list.map((q) => ({ ...q, status })));
}

function cardHtml(q) {
  const body = q.type === 'match'
    ? `<div class="pairs">${q.pairs.map(([a, b]) => `<div>${esc(a)} ↔ ${esc(b)}</div>`).join('')}</div>`
    : `<div class="ropts">${q.options.map((o, i) => `<div class="${i === q.answer ? 'ok' : ''}">${i === q.answer ? '✔' : '•'} ${esc(o)}</div>`).join('')}</div>
       ${q.options4 ? `<div class="muted small">4-option set: ${q.options4.map((o, i) => i === q.answer4 ? `<b>${esc(o)}</b>` : esc(o)).join(' · ')}</div>` : ''}`;
  return `<div class="card review ${q.status === 'approved' ? 'ok' : ''}" id="c-${q.id}">
    <div class="row wrap small"><span class="badge">${TYPE_LABEL[q.type] || q.type}</span>
      <span class="badge ${q.method === 'offline' ? 'warn' : ''}">${q.method === 'offline' ? 'auto-simple' : 'AI'}</span>
      <span class="badge">${esc(q.topic)}</span>${q.status === 'approved' ? '<span class="badge" style="color:var(--good)">approved</span>' : ''}</div>
    <div style="font-weight:600;margin:8px 0">${esc(q.question)}</div>
    ${body}
    <div class="small" style="margin-top:6px">${esc(q.explanation)}</div>
    <div class="ref">“${esc(q.source_quote)}” — p.${q.page}</div>
    <div class="row" style="margin-top:10px">
      <button class="btn-sm ${q.status === 'approved' ? '' : 'go'}" data-act="approve" data-id="${q.id}">${q.status === 'approved' ? '↩ Un-approve' : '✔ Approve'}</button>
      <button class="btn-sm" data-act="edit" data-id="${q.id}">✏ Edit</button>
      <button class="btn-sm danger" data-act="delete" data-id="${q.id}">🗑 Delete</button></div>
  </div>`;
}

function editCard(q, refresh) {
  const el = $(`c-${q.id}`);
  const isMatch = q.type === 'match';
  el.innerHTML = `<div class="form">
    <label>Question<textarea id="eQ" rows="3">${esc(q.question)}</textarea></label>
    ${isMatch ? `<label>Pairs (one per line: left = right)<textarea id="eP" rows="4">${esc(q.pairs.map((p) => p.join(' = ')).join('\n'))}</textarea></label>`
      : q.options.map((o, i) => `<label class="radio"><input type="radio" name="eA" value="${i}" ${i === q.answer ? 'checked' : ''}> <input id="eO${i}" value="${esc(o)}" ${q.type === 'truefalse' ? 'readonly' : ''}></label>`).join('')}
    <label>Topic<input id="eT" value="${esc(q.topic)}"></label>
    <label>Explanation<textarea id="eE" rows="3">${esc(q.explanation)}</textarea></label>
    <div class="row"><button class="btn-sm go" id="eSave">💾 Save</button><button class="btn-sm" id="eCancel">Cancel</button></div>
    <p id="eErr" class="small" style="color:var(--bad)"></p></div>`;
  $('eCancel').onclick = refresh;
  $('eSave').onclick = async () => {
    const upd = { ...q, question: $('eQ').value.trim(), topic: $('eT').value.trim() || q.topic, explanation: $('eE').value.trim(), edited: true };
    if (isMatch) upd.pairs = $('eP').value.split('\n').map((l) => l.split('=').map((s) => s.trim())).filter((p) => p.length === 2 && p[0] && p[1]);
    else {
      upd.options = q.options.map((_, i) => $(`eO${i}`).value.trim());
      upd.answer = +document.querySelector('input[name=eA]:checked').value;
      if (upd.options.some((o) => !o) || new Set(upd.options.map((o) => o.toLowerCase())).size !== upd.options.length) { $('eErr').textContent = 'Options must be filled and different.'; return; }
      delete upd.options4; delete upd.answer4;
    }
    if (!upd.question) { $('eErr').textContent = 'Question cannot be empty.'; return; }
    await idb.put('questions', upd); refresh();
  };
}

// ================= Decks =================
export async function decksScreen() {
  const decks = (await idb.all('decks')).sort((a, b) => b.created.localeCompare(a.created));
  const counts = new Map();
  for (const d of decks) { const qs = await idb.byDeck(d.id); counts.set(d.id, { all: qs.length, ok: qs.filter((q) => q.status === 'approved').length }); }
  const jobs = new Set((await pendingJobs()).map((j) => j.id));
  render(`<h1>📚 My PDF decks</h1>
    <a class="btn" href="#/pdf">📄 New deck from a PDF</a>
    <label class="btn secondary" for="impIn">⬆ Import a deck (.json)</label><input type="file" id="impIn" accept=".json,application/json" hidden>
    <p id="impMsg" class="small"></p>
    ${decks.length ? decks.map((d) => { const c = counts.get(d.id); return `<div class="card">
      <b>${esc(d.name)}</b><div class="muted small">${esc(d.subject)} · ${esc(d.file)} · ${new Date(d.created).toLocaleDateString('en-IN')}</div>
      <div class="small" style="margin:6px 0">${c.ok} approved · ${c.all - c.ok} waiting ${jobs.has(d.id) ? '· <span style="color:var(--warn)">⏸ unfinished</span>' : ''}</div>
      <div class="row wrap"><a class="btn-sm go" href="#/review/${d.id}">✅ Review</a>
        ${c.ok ? `<a class="btn-sm" href="#/play/quizblitz/deck:${d.id}/all">▶ Play</a>` : ''}
        ${jobs.has(d.id) ? `<a class="btn-sm" href="#/pdf">⏯ Resume</a>` : ''}
        <button class="btn-sm" data-exp="${d.id}">⬇ Export</button>
        <button class="btn-sm danger" data-del="${d.id}">🗑 Delete</button></div></div>`; }).join('')
      : `<div class="card center muted">No decks yet. Upload a PDF to make one.</div>`}
    <p class="muted small">${COPYRIGHT}</p>`);

  document.querySelectorAll('[data-exp]').forEach((b) => b.onclick = () => exportDeck(b.dataset.exp));
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again to delete deck'; return; }
    await idb.deleteDeck(b.dataset.del); decksScreen();
  });
  $('impIn').onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try { const n = await importDeck(JSON.parse(await file.text())); $('impMsg').textContent = `✓ Imported ${n} questions.`; setTimeout(decksScreen, 900); }
    catch (err) { $('impMsg').textContent = `⚠️ ${err.message}`; }
  };
}

async function exportDeck(id) {
  const d = await idb.get('decks', id), qs = await idb.byDeck(id);
  const data = { format: 'medquest-deck', version: 1, exported: new Date().toISOString(), note: COPYRIGHT,
    deck: { name: d.name, subject: d.subject, file: d.file, pages: d.pages, created: d.created },
    questions: qs.map(({ id: _i, deckId: _d, ...q }) => q) };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `${d.name.replace(/[^\w\- ]+/g, '').trim() || 'deck'}.medquest.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function importDeck(data) {
  if (data?.format !== 'medquest-deck' || !Array.isArray(data.questions)) throw new Error('This is not a MedQuest deck file.');
  const deck = { id: uid('deck-'), name: String(data.deck?.name || 'Imported deck').slice(0, 60), subject: String(data.deck?.subject || 'Medicine'),
    file: String(data.deck?.file || 'imported'), pages: data.deck?.pages || [1, 1], created: new Date().toISOString(), status: 'ready', imported: true };
  const qs = data.questions.filter((q) => q && typeof q.question === 'string' && (Array.isArray(q.options) && q.options.length >= 2 || Array.isArray(q.pairs)))
    .map((q) => ({ ...q, id: uid('pq-'), deckId: deck.id, subject: deck.subject, status: q.status === 'approved' ? 'approved' : 'pending', verified: false }));
  if (!qs.length) throw new Error('No questions found in this file.');
  await idb.put('decks', deck); await idb.put('questions', qs);
  return qs.length;
}
