// Fill the Gap: one-liners and mnemonics with a missing word. Type it, or pick from 3 choices.
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession } from '../scoring.js';

const ROUND = 10, PTS = { pick: 10, type: 15 };
const LETTERS = 'ABC';

// lower-case, no accents/punctuation, Greek letters spelled out, UK/US spellings unified
export function normalize(s) {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/α/g, 'alpha').replace(/β/g, 'beta').replace(/γ/g, 'gamma')
    .replace(/ae/g, 'e').replace(/oe/g, 'e').replace(/sulph/g, 'sulf')
    .replace(/[^a-z0-9.]+/g, ' ').replace(/\s+/g, ' ').replace(/^ | $/g, '').replace(/^(the|a|an) /, '');
}
function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
// 'exact' | 'close' (small typo) | false
export function checkTyped(input, q) {
  const got = normalize(input);
  if (!got) return false;
  const wants = [q.options[q.answer], ...(q.accept || [])].map(normalize);
  if (wants.includes(got)) return 'exact';
  const allowed = (w) => (w.length >= 9 ? 2 : w.length >= 5 ? 1 : 0);
  const wrongs = q.options.filter((_, i) => i !== q.answer).map(normalize);
  if (wrongs.includes(got)) return false;
  return wants.some((w) => lev(got, w) <= allowed(w)) ? 'close' : false;
}

export async function startFillGap({ subject, topic, label }) {
  const pool = shuffle((await getQuestions({ subject, topic, type: 'fillgap' })).filter((q) => q.options?.length >= 2 && q.question.includes('_')));
  if (!pool.length) { render(`<div class="card"><b>No fill-the-gap questions here yet.</b><a class="btn" href="#/pick/fillgap">Choose another</a></div>`); return; }
  const mode = store.setting('fgMode') || 'pick';
  render(`<div class="card center"><div style="font-size:48px">✏️</div><h1>Fill the Gap</h1>
      <p class="muted">${esc(label.replace('Fill the Gap · ', ''))}</p>
      <p>Complete the line. ${Math.min(ROUND, pool.length)} questions, no timer.</p>
      <div class="seg" role="radiogroup" aria-label="Answer mode">
        <button class="${mode === 'pick' ? 'on' : ''}" data-m="pick" role="radio" aria-checked="${mode === 'pick'}">👆 Pick (+${PTS.pick})</button>
        <button class="${mode === 'type' ? 'on' : ''}" data-m="type" role="radio" aria-checked="${mode === 'type'}">⌨️ Type (+${PTS.type})</button></div>
      <p class="muted small">Typing earns more. Small spelling slips are OK.</p>
      <button class="btn" id="go">Start</button></div>`);
  document.querySelectorAll('.seg button').forEach((b) => b.onclick = () => { store.setSetting('fgMode', b.dataset.m); startFillGap({ subject, topic, label }); });
  document.getElementById('go').onclick = () => run(pool.slice(0, ROUND), mode);
}

function run(list, mode) {
  const s = { i: 0, score: 0, streak: 0, bestStreak: 0, log: [], hint: 0 };
  let ended = false;
  onLeave(() => { ended = true; });
  show();

  function show() {
    if (ended) return;
    if (s.i >= list.length) return finish(false);
    const q = list[s.i]; s.hint = 0;
    const [before, after] = splitGap(q.question);
    render(`<div class="hud"><b>✏️ Fill the Gap</b><span class="muted">${s.i + 1} / ${list.length}</span><span class="score">${s.score}</span></div>
      <div class="bar"><i style="width:${(s.i / list.length) * 100}%"></i></div>
      <div class="muted small">${esc(q.subject)} · ${esc(q.topic)}</div>
      <div class="qtext fg-line">${esc(before)}<span class="gap" id="gap">_____</span>${esc(after)}</div>
      ${mode === 'type'
        ? `<form id="tf" class="fg-type" autocomplete="off"><input id="ans" type="text" inputmode="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Type the missing word" aria-label="Missing word">
            <div class="row"><button type="button" class="btn secondary" id="hint" style="flex:1">💡 Hint</button><button class="btn" style="flex:2">Check</button></div></form>`
        : `<div class="opts">${shuffle(q.options.map((_, k) => k)).map((k, p) => `<button class="opt" data-k="${k}"><span class="k">${LETTERS[p]}</span><span>${esc(q.options[k])}</span></button>`).join('')}</div>`}
      <div id="after"></div>
      <button class="btn ghost" id="quit" style="margin-top:14px">End round</button>`);
    document.getElementById('quit').onclick = () => finish(true);
    if (mode === 'type') {
      const inp = document.getElementById('ans'); inp.focus();
      document.getElementById('tf').onsubmit = (e) => { e.preventDefault(); if (inp.value.trim()) answer(q, inp.value); };
      document.getElementById('hint').onclick = () => {
        const full = q.options[q.answer]; s.hint = Math.min(full.length - 1, s.hint + 1);
        document.getElementById('gap').textContent = full.slice(0, s.hint) + '…';
      };
    } else document.querySelectorAll('.opt').forEach((b) => b.onclick = () => answer(q, +b.dataset.k, b));
  }

  function answer(q, val, btn) {
    let ok, picked, close = false;
    if (mode === 'type') {
      const r = checkTyped(val, q); ok = !!r; close = r === 'close';
      picked = ok ? q.answer : -1;
      document.getElementById('ans').disabled = true;
      document.querySelectorAll('#tf button').forEach((b) => b.disabled = true);
    } else {
      picked = val; ok = val === q.answer;
      document.querySelectorAll('.opt').forEach((b) => { b.disabled = true; if (+b.dataset.k === q.answer) b.classList.add('right'); });
      if (!ok) btn.classList.add('wrong');
    }
    const gap = document.getElementById('gap');
    gap.textContent = q.options[q.answer]; gap.classList.add(ok ? 'ok' : 'no');
    let pts = 0;
    if (ok) {
      s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak);
      pts = Math.round(PTS[mode] / (s.hint ? 2 : 1)); s.score += pts; fx.right();
    } else { s.streak = 0; fx.wrong(); }
    s.log.push({ q, picked: picked >= 0 ? picked : null, ok, typed: mode === 'type' ? val : undefined });
    document.getElementById('after').innerHTML = `
      <div class="card review ${ok ? 'ok' : 'no'}" style="margin-top:14px">
        <b>${ok ? `✅ Correct! +${pts}` : '❌ Not quite'}</b>${close ? ` <span class="small muted">(spelling: ${esc(q.options[q.answer])})</span>` : ''}
        ${!ok && mode === 'type' ? `<div class="small">You typed: <s>${esc(val)}</s></div>` : ''}
        <div style="margin-top:6px">${esc(q.explanation)}</div>
        <div class="ref">📖 ${esc(q.reference?.book)} — ${esc(q.reference?.chapter)}</div></div>
      <button class="btn" id="next">${s.i + 1 < list.length ? 'Next →' : 'Finish'}</button>`;
    document.getElementById('next').onclick = () => { s.i++; show(); };
    document.getElementById('next').focus({ preventScroll: true });
    document.getElementById('next').scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  function finish(quit) {
    if (ended) return;
    ended = true;
    const r = saveSession({ game: 'fillgap', score: s.score, log: s.log, board: !quit, bestStreak: s.bestStreak });
    fx.end();
    showResult({
      title: quit ? 'Round ended' : '🏁 Round complete!', score: s.score, isBest: r.isBest, best: r.prevBest ?? 0, rewards: r.rewards,
      stats: [[`${r.correct}/${r.total}`, 'correct'], [`${r.acc}%`, 'accuracy'], [mode === 'type' ? '⌨️ Type' : '👆 Pick', 'mode']],
      log: s.log, pickHash: '#/pick/fillgap'
    });
  }
}

function splitGap(text) {
  const m = text.match(/_{3,}/);
  return m ? [text.slice(0, m.index), text.slice(m.index + m[0].length)] : [text + ' ', ''];
}
