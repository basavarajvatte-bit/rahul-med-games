// Quiz Blitz: 60-second round of MCQs. Streaks raise a combo multiplier (x1 → x4).
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';

const ROUND_MS = 60_000;
const BASE = { 1: 10, 2: 15, 3: 20 };
const LETTERS = 'ABCDE';

export async function startQuizBlitz({ subject, topic, label }) {
  const pool = shuffle(await getQuestions({ subject, topic, type: 'mcq' }));
  if (!pool.length) {
    render(`<div class="card"><b>No questions here yet.</b><p class="muted">Try another topic.</p><a class="btn" href="#/pick/quizblitz">Choose topic</a></div>`);
    return;
  }

  render(`<div class="card center">
      <div style="font-size:48px">⚡</div><h1>Quiz Blitz</h1>
      <p class="muted">${esc(label.replace('Quiz Blitz · ', ''))}</p>
      <p>Answer as many as you can in <b>60 seconds</b>.<br>3 right in a row = <b>x2</b>, 6 = <b>x3</b>, 9 = <b>x4</b> points.<br>A wrong answer resets the combo.</p>
      <button class="btn" id="go">Start</button>
    </div>`);
  document.getElementById('go').onclick = () => run(pool, { subject, topic, label });
}

function run(pool, meta) {
  const s = { i: 0, score: 0, streak: 0, bestStreak: 0, log: [], locked: false, ended: false };
  const endAt = Date.now() + ROUND_MS;
  let lastSec = 60;

  render(`
    <div class="hud">
      <div class="timer" id="t">60</div>
      <div class="combo" id="c">x1</div>
      <div class="score" id="s">0</div>
    </div>
    <div class="bar"><i id="b" style="width:100%"></i></div>
    <div id="q"></div>
    <button class="btn ghost" id="quit" style="margin-top:18px">End round</button>`);
  const $ = (id) => document.getElementById(id);
  $('quit').onclick = () => finish('quit');

  const timer = setInterval(() => {
    const left = Math.max(0, endAt - Date.now());
    const sec = Math.ceil(left / 1000);
    if (sec !== lastSec) {
      lastSec = sec;
      $('t').textContent = sec;
      $('t').classList.toggle('low', sec <= 10);
      $('b').style.width = (left / ROUND_MS) * 100 + '%';
      if (sec <= 5 && sec > 0) fx.tick();
    }
    if (left <= 0) finish('time');
  }, 200);
  onLeave(() => { clearInterval(timer); s.ended = true; });

  show();

  function show() {
    if (s.i >= pool.length) return finish('done');
    const q = pool[s.i];
    const order = shuffle(q.options.map((_, k) => k)); // shuffle options, keep original index
    $('q').innerHTML = `
      <div class="muted small">Q${s.i + 1} · ${esc(q.topic)} ${'★'.repeat(q.difficulty || 1)}</div>
      <div class="qtext">${esc(q.question)}</div>
      <div class="opts">${order.map((k, pos) => `<button class="opt" data-k="${k}"><span class="k">${LETTERS[pos]}</span><span>${esc(q.options[k])}</span></button>`).join('')}</div>`;
    s.locked = false;
    $('q').querySelectorAll('.opt').forEach((b) => b.onclick = () => answer(q, +b.dataset.k, b));
  }

  function answer(q, k, btn) {
    if (s.locked || s.ended) return;
    s.locked = true;
    const ok = k === q.answer;
    const buttons = [...$('q').querySelectorAll('.opt')];
    buttons.forEach((b) => { b.disabled = true; if (+b.dataset.k === q.answer) b.classList.add('right'); });
    if (ok) {
      s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak);
      const mult = multiplier(s.streak);
      s.score += (BASE[q.difficulty] || 10) * mult;
      fx.right();
      $('s').textContent = s.score; $('s').classList.remove('flash'); void $('s').offsetWidth; $('s').classList.add('flash');
    } else {
      s.streak = 0; btn.classList.add('wrong', 'shake'); fx.wrong();
    }
    $('c').textContent = 'x' + multiplier(s.streak);
    s.log.push({ q, picked: k, ok });
    s.i++;
    setTimeout(() => { if (!s.ended) show(); }, ok ? 550 : 1300);
  }

  function finish(reason) {
    if (s.ended) return;
    s.ended = true;
    clearInterval(timer);
    let bonus = 0;
    if (reason === 'done') bonus = Math.floor(Math.max(0, endAt - Date.now()) / 1000) * 2;
    s.score += bonus;
    const correct = s.log.filter((l) => l.ok).length;
    store.recordRound({
      game: 'quizblitz', score: s.score, correct, total: s.log.length,
      wrongIds: s.log.filter((l) => !l.ok).map((l) => l.q.id),
      rightIds: s.log.filter((l) => l.ok).map((l) => l.q.id)
    });
    fx.end();
    showResult(s, correct, bonus, reason, meta);
  }
}

const multiplier = (streak) => Math.min(4, 1 + Math.floor(streak / 3));

function showResult(s, correct, bonus, reason, meta) {
  const total = s.log.length;
  const acc = total ? Math.round((correct / total) * 100) : 0;
  const best = store.get().best.quizblitz || 0;
  const title = reason === 'time' ? "⏰ Time's up!" : reason === 'done' ? '🏁 All questions done!' : 'Round ended';
  render(`
    <div class="card center">
      <h1>${title}</h1>
      <div style="font-size:44px;font-weight:800">${s.score}</div>
      <div class="muted">points ${s.score >= best && s.score > 0 ? '· 🏆 New best!' : `· best ${best}`}</div>
      ${bonus ? `<div class="badge warn" style="margin-top:6px">+${bonus} time bonus</div>` : ''}
      <div class="row" style="margin-top:14px">
        <div class="stat"><b>${correct}/${total}</b><span class="small">correct</span></div>
        <div class="stat"><b>${acc}%</b><span class="small">accuracy</span></div>
        <div class="stat"><b>${s.bestStreak}</b><span class="small">best streak</span></div>
      </div>
    </div>
    <button class="btn" id="again">🔁 Play again</button>
    <a class="btn secondary" href="#/pick/quizblitz">📚 Change topic</a>
    <a class="btn ghost" href="#/home">🏠 Home</a>
    ${total ? `<h2>Answers & explanations</h2>` : ''}
    ${s.log.map(({ q, picked, ok }, n) => `
      <div class="card review ${ok ? 'ok' : 'no'}">
        <div class="muted small">Q${n + 1} · ${ok ? '✅ Correct' : '❌ Wrong'} ${q.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div>
        <div style="font-weight:600;margin-top:4px">${esc(q.question)}</div>
        ${ok ? '' : `<div class="ans">Your answer: <s>${esc(q.options[picked])}</s></div>`}
        <div class="ans">✔ <b>${esc(q.options[q.answer])}</b></div>
        <div>${esc(q.explanation)}</div>
        <div class="ref">📖 ${esc(q.reference?.book)} — ${esc(q.reference?.chapter)}</div>
      </div>`).join('')}
  `);
  document.getElementById('again').onclick = () => {
    window.dispatchEvent(new HashChangeEvent('hashchange')); // re-run the same route
  };
}
