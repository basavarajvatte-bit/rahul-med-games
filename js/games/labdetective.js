// Lab Detective: read lab values / ABG / ECG description and pick the interpretation.
// Normal ranges and high/low flags are shown only after answering.
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession, streakMult } from '../scoring.js';

const ROUND = 8, BASE = { 1: 10, 2: 15, 3: 20 }, LETTERS = 'ABCD';

// Shared with the Revise screen
export function labPanelHtml(q, reveal = false) {
  const rows = q.panel || [];
  return `${q.context ? `<div class="lab-ctx">🧑 ${esc(q.context)}</div>` : ''}
    ${rows.length ? `<table class="lab"><thead><tr><th>Test</th><th>Result</th>${reveal ? '<th>Normal</th>' : ''}</tr></thead><tbody>
      ${rows.map(([name, val, unit, range, flag]) => `<tr class="${reveal && flag ? (flag === 'H' ? 'hi' : 'lo') : ''}">
        <td>${esc(name)}</td><td class="num"><b>${esc(val)}</b> <span class="unit">${esc(unit)}</span>${reveal && flag ? ` <span class="flag">${flag === 'H' ? '▲ high' : '▼ low'}</span>` : ''}</td>
        ${reveal ? `<td class="rng">${esc(range)}</td>` : ''}</tr>`).join('')}</tbody></table>` : ''}
    ${q.ecg ? `<div class="ecg"><div class="ecg-line" aria-hidden="true"></div><b>ECG:</b> ${esc(q.ecg)}</div>` : ''}`;
}

export async function startLabDetective({ subject, topic, label }) {
  const pool = shuffle((await getQuestions({ subject, topic, type: 'lab' })).filter((q) => q.options?.length >= 2));
  if (!pool.length) { render(`<div class="card"><b>No lab questions here yet.</b><a class="btn" href="#/pick/labdetective">Choose another</a></div>`); return; }
  render(`<div class="card center"><div style="font-size:48px">🧪</div><h1>Lab Detective</h1>
      <p class="muted">${esc(label.replace('Lab Detective · ', ''))}</p>
      <p>Read the reports like a detective: ABGs, electrolytes, liver and thyroid tests, and ECG descriptions.<br>
      ${Math.min(ROUND, pool.length)} reports. No timer. <b>Normal ranges appear after you answer.</b></p>
      <button class="btn" id="go">Start</button></div>`);
  document.getElementById('go').onclick = () => run(pool.slice(0, ROUND));
}

function run(list) {
  const s = { i: 0, score: 0, streak: 0, bestStreak: 0, log: [] };
  let ended = false;
  onLeave(() => { ended = true; });
  show();

  function show() {
    if (ended) return;
    if (s.i >= list.length) return finish(false);
    const q = list[s.i], order = shuffle(q.options.map((_, k) => k));
    render(`<div class="hud"><b>🧪 Report ${s.i + 1} / ${list.length}</b><span class="combo">x${streakMult(s.streak)}</span><span class="score">${s.score}</span></div>
      <div class="bar"><i style="width:${(s.i / list.length) * 100}%"></i></div>
      <div class="card" id="panel">${labPanelHtml(q, false)}</div>
      <div class="qtext">${esc(q.question)}</div>
      <div class="opts">${order.map((k, p) => `<button class="opt" data-k="${k}"><span class="k">${LETTERS[p]}</span><span>${esc(q.options[k])}</span></button>`).join('')}</div>
      <div id="after"></div>
      <button class="btn ghost" id="quit" style="margin-top:14px">End round</button>`);
    document.getElementById('quit').onclick = () => finish(true);
    document.querySelectorAll('.opt').forEach((b) => b.onclick = () => answer(q, +b.dataset.k, b));
  }

  function answer(q, k, btn) {
    const ok = k === q.answer;
    document.querySelectorAll('.opt').forEach((b) => { b.disabled = true; if (+b.dataset.k === q.answer) b.classList.add('right'); });
    if (!ok) btn.classList.add('wrong');
    document.getElementById('panel').innerHTML = labPanelHtml(q, true);   // now show ranges + flags
    let pts = 0;
    if (ok) { s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak); pts = (BASE[q.difficulty] || 10) * streakMult(s.streak); s.score += pts; fx.right(); }
    else { s.streak = 0; fx.wrong(); }
    s.log.push({ q, picked: k, ok });
    document.getElementById('after').innerHTML = `
      <div class="card review ${ok ? 'ok' : 'no'}" style="margin-top:14px"><b>${ok ? `✅ Correct! +${pts}` : '❌ Not quite'}</b>
        <div style="margin-top:6px">${esc(q.explanation)}</div>
        <div class="ref">📖 ${esc(q.reference?.book)} — ${esc(q.reference?.chapter)} ${q.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div></div>
      <button class="btn" id="next">${s.i + 1 < list.length ? 'Next report →' : 'Finish'}</button>`;
    document.getElementById('next').onclick = () => { s.i++; show(); };
    document.getElementById('panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function finish(quit) {
    if (ended) return;
    ended = true;
    const r = saveSession({ game: 'labdetective', score: s.score, log: s.log, board: !quit, bestStreak: s.bestStreak });
    fx.end();
    showResult({
      title: quit ? 'Round ended' : '🔎 Case files closed!', score: s.score, isBest: r.isBest, best: r.prevBest ?? 0, rewards: r.rewards,
      stats: [[`${r.correct}/${r.total}`, 'correct'], [`${r.acc}%`, 'accuracy'], [s.bestStreak, 'best streak']],
      log: s.log, pickHash: '#/pick/labdetective'
    });
  }
}
