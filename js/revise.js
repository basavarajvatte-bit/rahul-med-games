// Revise queue: questions you got wrong come back on a spaced-repetition schedule.
import { render, esc } from './app.js';
import { getQuestions, shuffle } from './content.js';
import { store, levelInfo } from './store.js';
import { fx } from './fx.js';
import { rewardsHtml } from './result.js';
import { labPanelHtml } from './games/labdetective.js';

const LETTERS = 'ABCDE';

export function when(ts) {
  const ms = ts - Date.now();
  if (ms <= 0) return 'now';
  const min = Math.round(ms / 60000), h = Math.round(ms / 3600000), d = Math.round(ms / 86400000);
  return min < 60 ? `in ${min} min` : h < 24 ? `in ${h} hour${h > 1 ? 's' : ''}` : `in ${d} day${d > 1 ? 's' : ''}`;
}

export async function reviseScreen() {
  const info = store.queueInfo();
  if (!info.total) {
    render(`<h1>🔁 Revise</h1><div class="card center"><div style="font-size:44px">📭</div>
      <p><b>Your Revise list is empty.</b></p><p class="muted">Any question you get wrong in a game lands here. MedQuest then asks it again at the right time — soon at first, then after longer gaps as you remember it better.</p>
      <a class="btn" href="#/games">🎮 Play a game</a></div>`);
    return;
  }
  render(`<h1>🔁 Revise</h1>
    <div class="card"><div class="row">
      <div class="stat"><b>${info.due}</b><span class="small">due now</span></div>
      <div class="stat"><b>${info.total}</b><span class="small">in list</span></div>
      <div class="stat"><b>${info.mastered}</b><span class="small">learned well</span></div></div></div>
    ${info.due ? `<button class="btn" id="start">▶ Revise ${info.due} question${info.due > 1 ? 's' : ''}</button>`
      : `<div class="card center"><div style="font-size:40px">🎉</div><b>All caught up!</b><p class="muted">Next question comes back ${when(info.nextDue)}.</p></div>`}
    <p class="muted small">How it works: wrong answers come back after 10 minutes. Each time you get one right, the gap grows (1 day, a few days, weeks…).</p>`);
  const start = document.getElementById('start');
  if (start) start.onclick = () => session(store.dueIds());
}

async function session(ids) {
  const all = (await getQuestions({ type: 'any' })).filter((q) => q.options?.length >= 2);
  const byId = new Map(all.map((q) => [q.id, q]));
  store.dropCards(ids.filter((id) => !byId.has(id)));      // questions that no longer exist (e.g. a deleted deck)
  const list = ids.map((id) => byId.get(id)).filter(Boolean);
  if (!list.length) return reviseScreen();
  const res = { right: 0, wrong: 0, levelUp: null, badges: [] };
  let i = 0;
  show();

  function show() {
    if (i >= list.length) return done();
    const q = list[i], order = shuffle(q.options.map((_, k) => k));
    render(`<div class="hud"><b>🔁 Revise</b><span class="muted">${i + 1} / ${list.length}</span></div>
      <div class="bar"><i style="width:${(i / list.length) * 100}%"></i></div>
      <div class="muted small">${esc(q.subject)} · ${esc(q.topic)}</div>
      ${q.panel || q.ecg ? `<div class="card" id="panel">${labPanelHtml(q, false)}</div>` : ''}
      <div class="qtext">${esc(q.question)}</div>
      <div class="opts">${order.map((k, p) => `<button class="opt" data-k="${k}"><span class="k">${LETTERS[p]}</span><span>${esc(q.options[k])}</span></button>`).join('')}</div>
      <div id="after"></div>`);
    document.querySelectorAll('.opt').forEach((b) => b.onclick = () => answer(q, +b.dataset.k, b));
  }

  function answer(q, k, btn) {
    const ok = k === q.answer;
    document.querySelectorAll('.opt').forEach((b) => { b.disabled = true; if (+b.dataset.k === q.answer) b.classList.add('right'); });
    if (!ok) btn.classList.add('wrong');
    ok ? fx.right() : fx.wrong();
    const pn = document.getElementById('panel'); if (pn) pn.innerHTML = labPanelHtml(q, true);
    const r = store.reviseAnswer(q, ok);
    ok ? res.right++ : res.wrong++;
    if (r.levelUp) res.levelUp = r.levelUp;
    res.badges.push(...r.badges);
    document.getElementById('after').innerHTML = `
      <div class="card review ${ok ? 'ok' : 'no'}" style="margin-top:14px">
        <b>${ok ? '✅ Correct' : '❌ Not this time'}</b>
        <div style="margin-top:6px">${esc(q.explanation)}</div>
        <div class="ref">📖 ${esc(q.reference?.book)} — ${esc(q.reference?.chapter)}</div>
        <div class="muted small" style="margin-top:6px">⏭ Comes back ${when(r.card.due)}</div>
      </div>
      <button class="btn" id="next">${i + 1 < list.length ? 'Next →' : 'Finish'}</button>`;
    document.getElementById('next').onclick = () => { i++; show(); };
    document.getElementById('next').scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  function done() {
    const lvl = levelInfo(store.get().xp), info = store.queueInfo();
    render(`<div class="card center"><h1>🔁 Revision done</h1>
        <div class="row"><div class="stat"><b>${res.right}</b><span class="small">right</span></div>
        <div class="stat"><b>${res.wrong}</b><span class="small">to retry</span></div></div>
        ${res.wrong ? `<p class="muted">The ${res.wrong} missed question${res.wrong > 1 ? 's' : ''} will come back in about 10 minutes.</p>` : ''}
      </div>
      ${rewardsHtml({ xp: res.right * 5 + res.wrong, levelUp: res.levelUp, badges: res.badges, level: lvl })}
      ${info.due ? `<a class="btn" href="#/revise">🔁 ${info.due} more due</a>` : ''}
      <a class="btn secondary" href="#/home">🏠 Home</a>`);
    fx.end();
  }
}
