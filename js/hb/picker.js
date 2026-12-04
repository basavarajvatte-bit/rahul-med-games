// "What to play" picker for every game — built on the Book Map; only Harrison Question Bank items are used.
import { render, esc, go } from '../app.js';
import { hdb } from './db.js';
import { bookMap, counts, selectItems, chapterOf, formatsFor } from './qbank.js';
import { prepareChapter, prepState } from './prepare.js';
import { aiKey } from '../pdf/ai.js';

const $ = (id) => document.getElementById(id);
const MIN = { medirunner: 10, shooter: 10, quizblitz: 5, drugmatch: 1, swipe: 5, fillgap: 5, boss: 10, daily: 5 };
const typeOf = (game) => game.qtype || 'mcq';
export const supported = (game) => formatsFor(typeOf(game)).length > 0;
const chName = (c) => `${c.num ? 'Ch ' + c.num + ' · ' : ''}${c.title}`;

// one preparing job at a time (keeps running while you move around the app)
const job = { key: null, abort: null, st: null, listeners: new Set() };
const emit = () => job.listeners.forEach((f) => f());
export function startPrepare(key) {
  if (job.key) return;
  job.key = key; job.abort = new AbortController(); job.st = prepState(key) || { next: 0, made: 0 };
  emit();
  prepareChapter(key, { signal: job.abort.signal, onProgress: (st) => { job.st = st; emit(); } })
    .catch(() => {}).finally(() => { job.key = null; job.abort = null; emit(); });
}
export const pausePrepare = () => job.abort?.abort();

function prepHtml(c, n) {
  const st = job.key === c.key ? job.st : prepState(c.key);
  const running = job.key === c.key;
  const pct = st?.batches ? Math.round(100 * (st.b ?? st.next) / st.batches) : 0;
  if (running) return `<div class="small">⏳ ${esc(st?.msg || 'Starting…')} · ${pct}%</div><div class="bar" style="height:8px;margin:6px 0"><i style="width:${pct}%"></i></div><button class="btn-sm" data-pause="${c.key}">⏸ Pause</button>`;
  if (st && !st.done && st.next > 0) return `<span class="small muted">${pct}% prepared</span> <button class="btn-sm go" data-prep="${c.key}">▶ Resume</button>`;
  if (!n) return `<span class="small muted">Not prepared</span> <button class="btn-sm go" data-prep="${c.key}">⚙ Prepare</button>`;
  return st?.done ? '' : `<button class="btn-sm" data-prep="${c.key}">⚙ Prepare more</button>`;
}

export async function hbPicker(game) {
  const draw = async () => {
    if (!location.hash.startsWith(`#/pick/${game.id}`)) { job.listeners.delete(draw); return; }
    const [map, cnt, books] = await Promise.all([bookMap(), counts(), hdb.all('books')]);
    const type = typeOf(game);
    if (!supported(game)) {
      render(`<h1>${game.ic} ${game.name}</h1><div class="card">🩺 Is game ke liye Harrison se sawal banane ka format abhi ban raha hai (agla update). Tab tak ye games Harrison sawalon se khelo:</div>
        <div class="list"><a href="#/pick/medirunner"><span class="ic">🏃</span><b>Medi Runner</b></a><a href="#/pick/quizblitz"><span class="ic">⚡</span><b>Quiz Blitz</b></a><a href="#/pick/drugmatch"><span class="ic">🧩</span><b>Match the Pair</b></a></div>
        <p class="small muted">Purane sample sawal chahiye to ⚙︎ Settings → "Show non-Harrison questions".</p>`);
      return;
    }
    if (!books.length) {
      render(`<h1>${game.ic} ${game.name}</h1><div class="card center"><p>📕 Chapter upload nahi hua.</p><a class="btn" href="#/hb">⬆ Upload Harrison PDF</a></div>`);
      return;
    }
    const all = await selectItems('hb:all', type);
    const parts = [...new Set(map.map((c) => c.part ?? 0))];
    render(`<h1>${game.ic} ${game.name}</h1>
      <p class="muted small">Only questions made from your Harrison book · ${all.length} ready for this game</p>
      <div class="card form"><div class="row"><input id="tq" placeholder="Topic, e.g. dengue, OP poisoning" style="flex:1"><button class="btn-sm go" id="tgo">▶</button></div>
        <div class="row" style="margin-top:8px"><input id="pa" type="number" placeholder="From page" style="flex:1"><input id="pb" type="number" placeholder="To page" style="flex:1"><button class="btn-sm go" id="pgo">▶</button></div></div>
      <div class="list">
        <a href="#/play/${game.id}/hb:all/all"><span class="ic">🎲</span><b>Mixed — all prepared chapters</b><span class="spacer"></span><span class="badge">${all.length}</span></a>
        <a href="#/play/${game.id}/hb:read/all"><span class="ic">👀</span><b>Jo maine padha</b></a>
        <a href="#/play/${game.id}/hb:weak/all"><span class="ic">❌</span><b>Meri galtiyan</b></a>
      </div>
      ${parts.map((pt) => `<h2>${pt ? 'Part ' + pt : 'My book parts'}</h2><div class="list">${map.filter((c) => (c.part ?? 0) === pt).map((c) => {
        const n = cnt.by.get(c.key)?.total || 0;
        return `<div class="card hb-chrow"><div class="row"><div style="flex:1;min-width:0"><b>${esc(chName(c))}</b><div class="small muted">${c.printedFrom ? `pp. ${c.printedFrom}–${c.printedTo}` : `PDF ${c.from}–${c.to}`} · ${n ? `<span style="color:var(--good)">${n} questions ready</span>` : 'Not prepared'}</div></div>
          ${n ? `<a class="btn-sm go" href="#/play/${game.id}/hb:ch:${encodeURIComponent(c.key)}/all">▶ Play</a>` : ''}</div><div style="margin-top:6px">${prepHtml(c, n)}</div></div>`;
      }).join('')}</div>`).join('')}
      ${aiKey.get() ? '' : '<p class="small muted">No AI key: Prepare will make simpler questions offline from the book text. Add a free key in ⚙︎ Settings for better ones.</p>'}`);
    $('tgo').onclick = () => { const v = $('tq').value.trim(); if (v) go(`#/play/${game.id}/hb:q:${encodeURIComponent(v)}/all`); };
    $('pgo').onclick = () => { const a = +$('pa').value, b = +$('pb').value || a; if (a) go(`#/play/${game.id}/hb:pg:${Math.min(a, b)}-${Math.max(a, b)}/all`); };
    document.querySelectorAll('[data-prep]').forEach((b) => b.onclick = () => startPrepare(b.dataset.prep));
    document.querySelectorAll('[data-pause]').forEach((b) => b.onclick = () => pausePrepare());
  };
  job.listeners.add(draw);
  return draw();
}

export function selLabel(game, sel) {
  const [, kind, ...rest] = sel.split(':'), arg = decodeURIComponent(rest.join(':'));
  const what = { all: 'Harrison mixed', read: 'What I read', weak: 'My mistakes', q: arg, pg: `pages ${arg}`, ids: 'Harrison', ch: 'Harrison chapter' }[kind] || 'Harrison';
  return `${game.name} · ${what}`;
}

// returns true (and shows a screen) when there are not enough Harrison questions to start
export async function hbEmptyState(game, sel) {
  if (!supported(game)) { await hbPicker(game); return true; }
  const items = await selectItems(sel, typeOf(game));
  const need = MIN[game.id] || 3;
  if (items.length >= need) return false;
  const books = await hdb.all('books');
  const [, kind, ...rest] = sel.split(':'), arg = decodeURIComponent(rest.join(':'));
  let target = null, msg = '';
  if (!books.length) msg = 'Chapter upload nahi hua.';
  else if (kind === 'ch') { target = (await bookMap()).find((c) => c.key === arg); msg = items.length ? `Is chapter me abhi sirf ${items.length} sawal hain (game ke liye ${need} chahiye).` : 'Is chapter ke sawal abhi bane nahi.'; }
  else if (kind === 'q' || kind === 'pg') {
    const { search } = await import('./search.js');
    let hit = null;
    if (kind === 'q') hit = (await search(arg, { k: 3 }))[0]?.chunk;
    else { const map = await bookMap(); const [a] = arg.split('-').map(Number); const c = map.find((x) => x.printedFrom != null && x.printedFrom <= a && a <= x.printedTo); if (c) target = c; }
    if (hit) target = await chapterOf(hit.bookId, hit.n);
    msg = target ? `"${kind === 'q' ? arg : 'pages ' + arg}" ke sawal abhi bane nahi.` : 'Ye topic/pages tumhare upload kiye chapters me nahi mile.';
  } else if (kind === 'weak') msg = 'Abhi koi galti record nahi hui — pehle koi game khelo. 🙂';
  else if (kind === 'read') msg = 'Abhi kuch padha hua nahi mila — Read tab me pages padho.';
  else msg = 'Abhi koi Harrison sawal tayyar nahi hai.';
  const fullyDone = target && prepState(target.key)?.done;
  if (fullyDone) msg = `Is chapter se is game ke sirf ${items.length} sawal ban paaye (kam se kam ${need} chahiye). Doosra chapter ya "Mixed" try karo.`;
  const hideUpload = !!fullyDone;
  if (fullyDone) target = null;
  render(`<h1>${game.ic} ${game.name}</h1><div class="card center"><p>${esc(msg)}</p>
    ${!books.length || (!target && !hideUpload && (kind === 'q' || kind === 'pg')) ? '<a class="btn" href="#/hb">⬆ Upload</a>' : ''}
    ${target ? `<p class="small muted">${esc(chName(target))}</p><button class="btn" id="prepNow">⚙ Prepare now</button><div id="prepBox"></div>` : ''}
    <a class="btn ghost" href="#/pick/${game.id}">← Choose something else</a></div>`);
  if (target) {
    const box = () => $('prepBox');
    const upd = () => { if (!box()) { job.listeners.delete(upd); return; } box().innerHTML = prepHtml(target, 0).replace(/<button[^>]*data-prep[^>]*>.*?<\/button>/, '') + (job.key === null && prepState(target.key)?.made ? `<a class="btn go" style="margin-top:8px" href="#/home" id="playNow">▶ Play now</a>` : ''); const p = $('playNow'); if (p) p.onclick = (e) => { e.preventDefault(); location.hash = '#/home'; setTimeout(() => { location.hash = `#/play/${game.id}/${sel}/all`; }, 30); }; document.querySelectorAll('[data-pause]').forEach((b) => b.onclick = pausePrepare); };
    job.listeners.add(upd);
    $('prepNow').onclick = () => { $('prepNow').hidden = true; startPrepare(target.key); };
    upd();
  }
  return true;
}
