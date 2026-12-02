// Diagnose the Patient: pick history, exam and tests (each costs time and points), then diagnose and treat.
// Fewer, smarter steps = higher score. Waiting too long makes the patient worse (branching outcome).
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession } from '../scoring.js';

const START = 100, DX_PTS = 50, MISS_KEY = 8, DELAY = 15;
const CATS = [['history', '🗣 History'], ['exam', '🩺 Exam'], ['tests', '🧪 Tests']];
const stars = (score) => (score >= 150 ? 3 : score >= 110 ? 2 : score > 0 ? 1 : 0);
const starText = (n) => '⭐'.repeat(n) + '☆'.repeat(3 - n);

export async function startDiagnose({ subject, topic }) {
  const cases = (await getQuestions({ subject, topic, type: 'case' })).filter((c) => c.steps?.length && c.diagnosis && c.management);
  if (!cases.length) { render(`<div class="card"><b>No patient cases here yet.</b><a class="btn" href="#/pick/diagnose">Choose another</a></div>`); return; }
  const best = store.get().cases || {};
  render(`<h1>🩺 Diagnose the Patient</h1>
    <p class="muted">Ask, examine and test like a real doctor. Every step costs time and points — pick smart steps, then make the diagnosis and choose treatment.</p>
    <div class="list">${cases.map((c, i) => `<button class="item" data-i="${i}"><span class="ic">${c.emoji || '🧑'}</span>
      <span style="flex:1"><b>${esc(c.title)}</b><br><span class="muted small">${esc(c.who || '')}</span></span>
      <span class="small" title="best">${best[c.id] !== undefined ? starText(stars(best[c.id])) : `<span class="badge">${'●'.repeat(c.difficulty || 1)}</span>`}</span></button>`).join('')}</div>`);
  document.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => playCase(cases[+b.dataset.i], cases));
}

function playCase(c, cases) {
  const g = { done: [], min: 0, spent: 0, tab: 'history', eventShown: false, phase: 'workup' };
  let alive = true;
  onLeave(() => { alive = false; });
  workup();

  function workup() {
    const picked = new Set(g.done.map((d) => d.id));
    render(`
      <div class="card case-head"><div class="row"><span style="font-size:40px">${c.emoji || '🧑'}</span>
        <div><b>${esc(c.title)}</b><div class="muted small">${esc(c.who || '')}</div></div></div>
        <p style="margin:10px 0 6px">${esc(c.presenting)}</p><div class="vitals">${esc(c.vitals)}</div>
        ${c.critical?.minutes <= 45 ? '<div class="small" style="color:var(--warn);margin-top:8px">⏳ Unstable patient — every minute counts.</div>' : ''}</div>
      <div class="case-meter"><span>⏱ <b>${g.min}</b> min</span><span>➖ <b>${g.spent}</b> pts used</span><span>Score now <b>${START - g.spent}</b></span></div>
      ${g.done.length ? `<div class="latest">${noteHtml(g.done[g.done.length - 1])}</div>` : ''}
      <div class="seg wide" role="tablist">${CATS.map(([k, l]) => `<button role="tab" class="${g.tab === k ? 'on' : ''}" data-tab="${k}" aria-selected="${g.tab === k}">${l}</button>`).join('')}</div>
      <div class="steps">${c.steps.filter((s) => s.cat === g.tab).map((s) => `
        <button class="step ${picked.has(s.id) ? 'used' : ''}" data-s="${s.id}" ${picked.has(s.id) ? 'disabled' : ''}>
          <span>${picked.has(s.id) ? '✓ ' : ''}${esc(s.label)}</span><span class="cost">${s.min} min · −${s.pts}</span></button>`).join('')}</div>
      <h2>📝 Case notes</h2>
      <div id="notes">${g.done.length ? '' : '<p class="muted small">Pick a question, examination or test above. Results appear here.</p>'}
        ${[...g.done].reverse().map(noteHtml).join('')}</div>
      <div class="sticky-cta"><button class="btn" id="dx">🩺 I'm ready to diagnose</button></div>`);
    document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { g.tab = b.dataset.tab; workup(); });
    document.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => takeStep(c.steps.find((s) => s.id === b.dataset.s)));
    document.getElementById('dx').onclick = diagnosis;
  }

  function noteHtml(d) {
    if (d.event) return `<div class="note event">⚠️ <b>${d.min} min:</b> ${esc(d.text)}</div>`;
    const s = c.steps.find((x) => x.id === d.id);
    const icon = { history: '🗣', exam: '🩺', tests: '🧪' }[s.cat];
    return `<div class="note"><div class="small muted">${icon} ${esc(s.label)} · at ${d.min} min</div><div>${esc(s.result)}</div></div>`;
  }

  function takeStep(s) {
    if (!alive || g.done.some((d) => d.id === s.id)) return;
    g.min += s.min; g.spent += s.pts;
    g.done.push({ id: s.id, min: g.min });
    fx.tick();
    if (!g.eventShown && c.critical && g.min > c.critical.minutes) {
      g.eventShown = true; g.done.push({ event: true, min: g.min, text: c.critical.event });
      fx.wrong();
    }
    workup();
    const n = document.querySelector('.latest .note'); if (n) n.classList.add('flash');
  }

  function diagnosis() {
    const d = c.diagnosis, order = shuffle(d.options.map((_, i) => i));
    render(`<div class="card case-head"><b>${esc(c.title)}</b><div class="vitals">${esc(c.vitals)}</div>
        <div class="muted small" style="margin-top:6px">${g.done.filter((x) => !x.event).length} steps · ${g.min} min</div></div>
      <details class="card"><summary><b>📝 Your case notes</b></summary>${g.done.map(noteHtml).join('') || '<p class="muted">No steps taken.</p>'}</details>
      <h2>1️⃣ ${esc(d.question)}</h2>
      <div class="opts">${order.map((i) => `<button class="opt" data-k="${i}"><span>${esc(d.options[i])}</span></button>`).join('')}</div>`);
    document.querySelectorAll('.opt').forEach((b) => b.onclick = () => { g.dx = +b.dataset.k; g.dx === d.answer ? fx.right() : fx.wrong(); management(); });
  }

  function management() {
    const m = c.management, order = shuffle(m.options.map((_, i) => i));
    render(`<div class="card case-head"><b>${esc(c.title)}</b>
        <div class="small" style="margin-top:6px">Your diagnosis: <b>${esc(c.diagnosis.options[g.dx])}</b></div></div>
      <h2>2️⃣ ${esc(m.question)}</h2>
      <div class="opts">${order.map((i) => `<button class="opt" data-k="${i}"><span>${esc(m.options[i].text)}</span></button>`).join('')}</div>`);
    document.querySelectorAll('.opt').forEach((b) => b.onclick = () => { g.mx = +b.dataset.k; outcome(); });
  }

  function outcome() {
    const d = c.diagnosis, m = c.management, chosen = m.options[g.mx];
    const dxOk = g.dx === d.answer, mxOk = g.mx === m.best;
    const taken = new Set(g.done.map((x) => x.id));
    const missed = c.steps.filter((s) => s.key && !taken.has(s.id));
    const extra = c.steps.filter((s) => !s.key && taken.has(s.id));
    const parts = [
      ['Start', START], ['Steps taken (time & cost)', -g.spent],
      ['Diagnosis', dxOk ? DX_PTS : 0], ['Management', chosen.pts],
      ...(missed.length ? [[`Missed key steps (${missed.length})`, -MISS_KEY * missed.length]] : []),
      ...(g.eventShown ? [['Delay — patient got worse', -DELAY]] : [])
    ];
    const score = Math.max(0, parts.reduce((a, [, v]) => a + v, 0));
    const st = stars(score);
    const all = store.get(); all.cases ||= {};
    const prev = all.cases[c.id];
    if (prev === undefined || score > prev) store.setCaseBest(c.id, score);
    const log = [
      { q: { id: `${c.id}#dx`, subject: c.subject, topic: c.topic, revisable: false }, ok: dxOk },
      { q: { id: `${c.id}#mx`, subject: c.subject, topic: c.topic, revisable: false }, ok: mxOk }
    ];
    const r = saveSession({ game: 'diagnose', score, log, bestStreak: dxOk && mxOk ? 2 : dxOk || mxOk ? 1 : 0 });
    mxOk && dxOk ? fx.end() : fx.wrong();
    const story = (!dxOk ? `<p>You treated this as <b>${esc(d.options[g.dx])}</b>, but it was <b>${esc(d.options[d.answer])}</b>.</p>` : '')
      + `<p>${esc(chosen.outcome)}</p>` + (g.eventShown && !mxOk ? '<p>The delay in starting the right treatment made things worse.</p>' : '');
    showResult({
      title: `${c.emoji || '🧑'} ${dxOk && mxOk ? 'Patient saved!' : dxOk || mxOk ? 'Partly right' : 'Things went wrong'}`,
      score, isBest: prev === undefined || score > prev, best: prev ?? 0, rewards: r.rewards,
      stats: [[starText(st), 'rating'], [g.done.filter((x) => !x.event).length, 'steps'], [`${g.min} min`, 'time']],
      topHtml: `<div class="card review ${dxOk && mxOk ? 'ok' : 'no'}"><b>🏥 What happened</b>${story}</div>`,
      extraHtml: `
        <div class="card"><b>🧮 Score</b>${parts.map(([l, v]) => `<div class="row small" style="padding:3px 0"><span>${esc(l)}</span><span class="spacer"></span><b style="color:${v < 0 ? 'var(--bad)' : 'inherit'}">${v > 0 && l !== 'Start' ? '+' : ''}${v}</b></div>`).join('')}
          <div class="row" style="border-top:1px solid var(--card2);margin-top:6px;padding-top:6px"><b>Total</b><span class="spacer"></span><b>${score}</b></div></div>
        <div class="card"><b>✔ Diagnosis: ${esc(d.options[d.answer])}</b><p class="small">${esc(d.explanation)}</p>
          <b>✔ Best management:</b><p class="small">${esc(m.options[m.best].text)}</p></div>
        <div class="card"><b>🔑 Key steps</b>${c.steps.filter((s) => s.key).map((s) => `<div class="note ${taken.has(s.id) ? '' : 'missed'}">
            <div class="small">${taken.has(s.id) ? '✅' : '❌ missed:'} <b>${esc(s.label)}</b> — ${esc(s.result)}</div>${taken.has(s.id) ? '' : `<div class="small muted">${esc(s.miss)}</div>`}</div>`).join('')}
          ${extra.length ? `<p class="small muted" style="margin-top:8px">Steps that didn't change the decision: ${extra.map((s) => esc(s.label)).join(', ')}.</p>` : ''}</div>
        <div class="card"><b>📌 Teaching point</b><p>${esc(c.teaching)}</p>
          <div class="ref">📖 ${esc(c.reference?.book)} — ${esc(c.reference?.chapter)} ${c.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div></div>
        ${cases.length > 1 ? `<button class="btn" id="nextCase">➡ Next patient</button>` : ''}`,
      log: [], pickHash: '#/pick/diagnose', pickLabel: '📋 Choose a case'
    });
    const again = document.getElementById('again'); if (again) again.textContent = '🔁 Try this case again';
    if (again) again.onclick = () => playCase(c, cases);
    const nx = document.getElementById('nextCase');
    if (nx) nx.onclick = () => playCase(cases[(cases.indexOf(c) + 1) % cases.length], cases);
  }
}
