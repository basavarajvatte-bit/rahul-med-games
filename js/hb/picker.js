// "What to play" picker for every game — built on the Book Map. Questions come from the Harrison Question Bank
// (sample questions top up only when the bank is still too small, so a game ALWAYS starts at once).
import { render, esc, go } from '../app.js';
import { hdb } from './db.js';
import { bookMap, counts, selectItems, chapterOf, formatsFor } from './qbank.js';
import { prepState } from './prepare.js';
import { autoprep } from './autoprep.js';
import { aiKey } from '../pdf/ai.js';

const $ = (id) => document.getElementById(id);
const MIN = { medirunner: 10, shooter: 10, quizblitz: 5, drugmatch: 1, swipe: 5, fillgap: 5, boss: 10, daily: 5 };
const typeOf = (game) => game.qtype || 'mcq';
export const supported = (game) => formatsFor(typeOf(game)).length > 0;
const chName = (c) => `${c.num ? 'Ch ' + c.num + ' · ' : ''}${c.title}`;
const throttle = (fn, ms) => { let t = 0, w = null; return () => { const d = Date.now() - t; if (d >= ms) { t = Date.now(); fn(); } else if (!w) w = setTimeout(() => { w = null; t = Date.now(); fn(); }, ms - d); }; };

// status text for one chapter — never a button; the auto-prepare manager does the work by itself
function chStatus(c, n) {
  const st = prepState(c.key), i = autoprep.info(), live = i.running && i.key === c.key;
  const pct = st?.batches ? Math.round(100 * (st.next || 0) / st.batches) : 0;
  if (st?.done && !n) return '<span class="small" style="color:var(--bad)">⚠ Is chapter se sawal ban nahi paaye</span>';
  if (st?.done || (n && !st)) return `<span class="small" style="color:var(--good)">✅ ${n} sawal ready</span>`;
  if (st && st.next > 0) return `<span class="small">${live ? '⏳' : '🕒'} ${pct}% ho gaya · ${n} sawal ab tak</span>${live ? `<div class="bar" style="height:6px;margin:4px 0"><i style="width:${pct}%"></i></div>` : ''}`;
  return live ? '<span class="small">⏳ shuru ho raha hai…</span>' : '<span class="small muted">🕒 line me hai — apne aap banega</span>';
}
export const statusBarHtml = () => {
  const i = autoprep.info();
  return `<div class="card hb-prepbar"><div class="small" id="apLine">${esc(autoprep.line())}</div>
    <div class="row" style="margin-top:6px"><span class="small muted" style="flex:1" id="apReady">${i.ready} Harrison sawal ready</span>${i.enabled ? `<button class="btn-sm" id="apToggle">${i.paused ? '▶ Chalu karo' : '⏸ Roko'}</button>` : ''}</div>
    <div class="small muted" style="margin-top:4px">Sawal banana tabhi chalta hai jab app khuli ho. Band karoge to ruk jaata hai, phir wahin se chalega.</div></div>`;
};
export const wireStatusToggle = () => { const b = $('apToggle'); if (b) b.onclick = () => { autoprep.info().paused ? autoprep.resume() : autoprep.pause(); setTimeout(() => { const l = $('apLine'); if (l) { l.textContent = autoprep.line(); b.textContent = autoprep.info().paused ? '▶ Chalu karo' : '⏸ Roko'; } }, 50); }; };

export async function hbPicker(game) {
  if (!supported(game)) return go(`#/play/${game.id}/hb:all/all`);       // these games play from the built-in questions until Harrison formats exist
  let off = null;
  const [map, cnt, books] = await Promise.all([bookMap(), counts(), hdb.all('books')]);
  const type = typeOf(game);
  if (!books.length) {
    render(`<h1>${game.ic} ${game.name}</h1><div class="card center"><p>📕 Abhi Harrison PDF upload nahi hua.</p><a class="btn" href="#/play/${game.id}/hb:all/all">▶ Abhi built-in sawalon se khelo</a><a class="btn ghost" href="#/hb">⬆ Upload Harrison PDF</a></div>`);
    return;
  }
  const all = await selectItems('hb:all', type);
  const parts = [...new Set(map.map((c) => c.part ?? 0))];
  render(`<h1>${game.ic} ${game.name}</h1>
    ${statusBarHtml()}
    <div class="card form"><div class="row"><input id="tq" placeholder="Topic, e.g. dengue, OP poisoning" style="flex:1"><button class="btn-sm go" id="tgo">▶</button></div>
      <div class="row" style="margin-top:8px"><input id="pa" type="number" placeholder="From page" style="flex:1"><input id="pb" type="number" placeholder="To page" style="flex:1"><button class="btn-sm go" id="pgo">▶</button></div></div>
    <div class="list">
      <a href="#/play/${game.id}/hb:all/all"><span class="ic">🎲</span><b>Mixed — all chapters</b><span class="spacer"></span><span class="badge" id="mixN">${all.length}</span></a>
      <a href="#/play/${game.id}/hb:read/all"><span class="ic">👀</span><b>Jo maine padha</b></a>
      <a href="#/play/${game.id}/hb:weak/all"><span class="ic">❌</span><b>Meri galtiyan</b></a>
    </div>
    ${parts.map((pt) => `<h2>${pt ? 'Part ' + pt : 'My book parts'}</h2><div class="list">${map.filter((c) => (c.part ?? 0) === pt).map((c) => {
      const n = cnt.by.get(c.key)?.total || 0;
      return `<div class="card hb-chrow" data-ch="${esc(c.key)}"><div class="row"><div style="flex:1;min-width:0"><b>${esc(chName(c))}</b><div class="small muted">${c.printedFrom ? `pp. ${c.printedFrom}–${c.printedTo}` : `PDF pages ${c.from}–${c.to}`}</div><div class="st">${chStatus(c, n)}</div></div>
        <a class="btn-sm go" data-play style="${n ? '' : 'display:none'}" href="#/play/${game.id}/hb:ch:${encodeURIComponent(c.key)}/all">▶ Play</a></div></div>`;
    }).join('')}</div>`).join('')}
    ${aiKey.get() ? '' : '<p class="small muted">AI key nahi hai: sawal book ke text se offline bante hain. ⚙︎ Settings me free key daalo to behtar sawal banenge.</p>'}`);
  $('tgo').onclick = () => { const v = $('tq').value.trim(); if (v) go(`#/play/${game.id}/hb:q:${encodeURIComponent(v)}/all`); };
  $('pgo').onclick = () => { const a = +$('pa').value, b = +$('pb').value || a; if (a) go(`#/play/${game.id}/hb:pg:${Math.min(a, b)}-${Math.max(a, b)}/all`); };
  wireStatusToggle();
  // live update IN PLACE (the topic box keeps what you typed), at most once every 2.5 s
  const upd = throttle(async () => {
    if (!location.hash.startsWith(`#/pick/${game.id}`)) { off?.(); return; }
    const c2 = await counts();
    $('apLine') && ($('apLine').textContent = autoprep.line());
    $('apReady') && ($('apReady').textContent = `${autoprep.info().ready} Harrison sawal ready`);
    document.querySelectorAll('.hb-chrow').forEach((el) => {
      const ch = map.find((x) => x.key === el.dataset.ch), n = c2.by.get(el.dataset.ch)?.total || 0;
      el.querySelector('.st').innerHTML = chStatus(ch, n);
      const p = el.querySelector('[data-play]'); if (p) p.style.display = n ? '' : 'none';
    });
  }, 2500);
  off = autoprep.on(upd);
}

export function selLabel(game, sel) {
  const [, kind, ...rest] = sel.split(':'), arg = decodeURIComponent(rest.join(':'));
  const what = { all: 'Harrison mixed', read: 'What I read', weak: 'My mistakes', q: arg, pg: `pages ${arg}`, ids: 'Harrison', ch: 'Harrison chapter' }[kind] || 'Harrison';
  return `${game.name} · ${what}`;
}

// Always lets a game start when it can: Harrison questions first, built-in samples top up (see content.js).
// Only when even that is not enough: show live progress, prioritise the chapter and START THE GAME AUTOMATICALLY when ready.
export async function hbEmptyState(game, sel) {
  if (!supported(game)) return false;
  const need = MIN[game.id] || 3;
  const items = await selectItems(sel, typeOf(game));
  if (items.length >= need) return false;
  const [, kind, ...rest] = sel.split(':'), arg = decodeURIComponent(rest.join(':'));
  // find the chapter to prioritise
  let target = null;
  if (kind === 'ch') target = (await bookMap()).find((c) => c.key === arg);
  else if (kind === 'q') { const { search } = await import('./search.js'); const hit = (await search(arg, { k: 3 }))[0]?.chunk; if (hit) target = await chapterOf(hit.bookId, hit.n); }
  else if (kind === 'pg') { const map = await bookMap(), [a] = arg.split('-').map(Number); target = map.find((x) => x.printedFrom != null && x.printedFrom <= a && a <= x.printedTo) || null; }
  if (target) autoprep.prioritize(target.key);
  // samples can cover the gap → play now
  const { sampleCount } = await import('../content.js');
  if (items.length + await sampleCount(typeOf(game)) >= need) return false;
  const books = await hdb.all('books');
  const done = target && prepState(target.key)?.done;
  let msg = !books.length ? 'Abhi koi sawal nahi hain. Pehle Harrison PDF upload karo.'
    : kind === 'weak' ? 'Abhi koi galti record nahi hui — pehle koi game khelo. 🙂'
    : kind === 'read' ? 'Abhi kuch padha hua nahi mila — Read tab me pages padho.'
    : done ? `Is chapter se is game ke sirf ${items.length} sawal ban paaye. Doosra chapter ya "Mixed" try karo.`
    : target ? 'Is chapter ke sawal ban rahe hain. Sawal tayyar hote hi game apne aap shuru ho jayega.' : 'Sawal ban rahe hain. Tayyar hote hi game apne aap shuru ho jayega.';
  render(`<h1>${game.ic} ${game.name}</h1><div class="card center"><p>${esc(msg)}</p>
    ${books.length && !done ? `<div id="apBox">${statusBarHtml()}</div>` : ''}
    ${!books.length ? '<a class="btn" href="#/hb">⬆ Upload</a>' : ''}
    <a class="btn ghost" href="#/pick/${game.id}">← Kuch aur chuno</a></div>`);
  wireStatusToggle();
  if (books.length && !done) {
    let off = null;
    const check = throttle(async () => {
      if (!$('apBox')) { off?.(); return; }
      $('apLine') && ($('apLine').textContent = autoprep.line());
      if ((await selectItems(sel, typeOf(game))).length >= need) { off?.(); window.dispatchEvent(new HashChangeEvent('hashchange')); }
    }, 2500);
    off = autoprep.on(check);
  }
  return true;
}
