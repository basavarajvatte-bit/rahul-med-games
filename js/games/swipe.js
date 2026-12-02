// True/False Swipe: swipe right = TRUE, left = FALSE. 60-second fast-fire round with a combo multiplier.
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession, streakMult } from '../scoring.js';

const ROUND_MS = 60_000, BASE = { 1: 10, 2: 15, 3: 20 }, THRESH = 90;

export async function startSwipe({ subject, topic, label }) {
  const pool = shuffle((await getQuestions({ subject, topic, type: 'truefalse' })).filter((q) => q.options?.length === 2));
  if (!pool.length) { render(`<div class="card"><b>No true/false questions here yet.</b><a class="btn" href="#/pick/swipe">Choose another</a></div>`); return; }
  render(`<div class="card center"><div style="font-size:48px">👆</div><h1>True/False Swipe</h1>
      <p class="muted">${esc(label.replace('True/False Swipe · ', ''))}</p>
      <p>Swipe <b>right ➜ TRUE</b>, swipe <b>left ⬅ FALSE</b>.<br>Or tap the buttons. <b>60 seconds</b> — go fast!<br>3 right in a row = x2 points.</p>
      <button class="btn" id="go">Start</button></div>`);
  document.getElementById('go').onclick = () => run(pool);
}

function run(pool) {
  const s = { i: 0, score: 0, streak: 0, bestStreak: 0, log: [], busy: false, ended: false };
  const endAt = Date.now() + ROUND_MS;
  render(`<div class="hud"><div class="timer" id="t">60</div><div class="combo" id="c">x1</div><div class="score" id="sc">0</div></div>
    <div class="bar"><i id="b" style="width:100%"></i></div>
    <div class="swipe-area" id="area"></div>
    <div id="fb" class="swipe-fb" aria-live="polite"></div>
    <div class="row" style="margin-top:12px"><button class="btn swipe-no" id="no">✗ False</button><button class="btn swipe-yes" id="yes">✓ True</button></div>
    <button class="btn ghost" id="quit" style="margin-top:10px">End round</button>`);
  const $ = (id) => document.getElementById(id), area = $('area');
  const timer = setInterval(() => {
    const left = Math.max(0, endAt - Date.now()), sec = Math.ceil(left / 1000);
    $('t').textContent = sec; $('t').classList.toggle('low', sec <= 10); $('b').style.width = (left / ROUND_MS) * 100 + '%';
    if (left <= 0) finish('time');
  }, 200);
  const key = (e) => { if (e.key === 'ArrowRight') decide(0); if (e.key === 'ArrowLeft') decide(1); };
  document.addEventListener('keydown', key);
  onLeave(() => { clearInterval(timer); document.removeEventListener('keydown', key); s.ended = true; });
  $('yes').onclick = () => decide(0);
  $('no').onclick = () => decide(1);
  $('quit').onclick = () => finish('quit');
  show();

  function show() {
    if (s.i >= pool.length) return finish('done');
    const q = pool[s.i], next = pool[s.i + 1];
    area.innerHTML = `${next ? `<div class="scard under"><div class="stext">${esc(next.question)}</div></div>` : ''}
      <div class="scard top" id="card"><span class="stamp yes">TRUE</span><span class="stamp no">FALSE</span>
        <div class="muted small">${esc(q.topic)}</div><div class="stext">${esc(q.question)}</div></div>`;
    drag($('card'));
    s.busy = false;
  }

  function drag(card) {
    let x0 = 0, dx = 0, t0 = 0, active = false;
    card.addEventListener('pointerdown', (e) => { if (s.busy) return; active = true; x0 = e.clientX; t0 = performance.now(); card.setPointerCapture(e.pointerId); card.style.transition = 'none'; });
    card.addEventListener('pointermove', (e) => {
      if (!active) return; dx = e.clientX - x0;
      card.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`;
      card.querySelector('.stamp.yes').style.opacity = Math.max(0, dx / THRESH);
      card.querySelector('.stamp.no').style.opacity = Math.max(0, -dx / THRESH);
    });
    const up = () => {
      if (!active) return; active = false;
      const fast = Math.abs(dx) / Math.max(1, performance.now() - t0) > 0.6 && Math.abs(dx) > 30;
      if (Math.abs(dx) > THRESH || fast) decide(dx > 0 ? 0 : 1);
      else { card.style.transition = 'transform .2s'; card.style.transform = ''; card.querySelectorAll('.stamp').forEach((x) => x.style.opacity = 0); }
      dx = 0;
    };
    card.addEventListener('pointerup', up); card.addEventListener('pointercancel', up);
  }

  function decide(pick) {           // 0 = True, 1 = False
    if (s.busy || s.ended) return;
    s.busy = true;
    const q = pool[s.i], ok = pick === q.answer, card = $('card');
    s.log.push({ q, picked: pick, ok });
    if (ok) {
      s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak);
      const pts = (BASE[q.difficulty] || 10) * streakMult(s.streak);
      s.score += pts; fx.right();
      $('fb').innerHTML = `<span class="good">✓ +${pts}</span>`;
    } else {
      s.streak = 0; fx.wrong();
      $('fb').innerHTML = `<span class="bad">✗ Last card was ${q.answer === 0 ? 'TRUE' : 'FALSE'}:</span> <span class="small">“${esc(q.question)}” — ${esc(q.explanation)}</span>`;
    }
    $('sc').textContent = s.score; $('c').textContent = 'x' + streakMult(s.streak);
    card.style.transition = 'transform .25s ease-in, opacity .25s';
    card.style.transform = `translateX(${pick === 0 ? 120 : -120}vw) rotate(${pick === 0 ? 25 : -25}deg)`;
    card.style.opacity = '0';
    card.classList.add(ok ? 'was-ok' : 'was-no');
    s.i++;
    setTimeout(() => { if (!s.ended) show(); }, ok ? 260 : 650);
  }

  function finish(reason) {
    if (s.ended) return;
    s.ended = true; clearInterval(timer); document.removeEventListener('keydown', key);
    const r = saveSession({ game: 'swipe', score: s.score, log: s.log, board: reason !== 'quit', bestStreak: s.bestStreak });
    fx.end();
    showResult({
      title: reason === 'time' ? "⏰ Time's up!" : reason === 'done' ? '🏁 All cards done!' : 'Round ended',
      score: s.score, isBest: r.isBest, best: r.prevBest ?? 0, rewards: r.rewards,
      stats: [[`${r.correct}/${r.total}`, 'correct'], [`${r.acc}%`, 'accuracy'], [s.bestStreak, 'best streak']],
      log: s.log, pickHash: '#/pick/swipe'
    });
  }
}
