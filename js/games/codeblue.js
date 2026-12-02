// Code Blue: emergency simulation. A countdown runs for each decision; choose the next correct step in order.
// Wrong or slow choices lower the patient's condition. The correct step is always shown so the sequence is learned.
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession } from '../scoring.js';

const WRONG_HIT = 20, LATE_HIT = 25;

export async function startCodeBlue({ subject, topic }) {
  const codes = (await getQuestions({ subject, topic, type: 'code' })).filter((c) => c.steps?.length);
  if (!codes.length) { render(`<div class="card"><b>No emergency scenarios here yet.</b><a class="btn" href="#/pick/codeblue">Choose another</a></div>`); return; }
  const best = store.get().best;
  render(`<h1>🚨 Code Blue</h1>
    <p class="muted">An emergency is happening. Each decision has a countdown — choose the next correct step. Wrong or slow choices make the patient worse.</p>
    <div class="list">${codes.map((c, i) => `<button class="item" data-i="${i}"><span class="ic">${c.emoji || '🚨'}</span>
      <span style="flex:1"><b>${esc(c.title)}</b><br><span class="muted small">${c.steps.length} decisions · ${c.seconds || 20} s each</span></span></button>`).join('')}</div>
    ${best.codeblue !== undefined ? `<p class="muted small center">Best score: ${best.codeblue}</p>` : ''}`);
  document.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => intro(codes[+b.dataset.i], codes));
}

function intro(c, codes) {
  render(`<div class="card code-alarm"><div class="row"><span style="font-size:40px">${c.emoji || '🚨'}</span><div><b>${esc(c.title)}</b>
      <div class="small">Monitor: ${esc(c.rhythm || '—')}</div></div></div>
      <p style="margin-top:10px">${esc(c.scene)}</p></div>
    <p class="muted">You have <b>${c.seconds || 20} seconds</b> for each decision.</p>
    <button class="btn" id="go">🚨 Start the code</button>`);
  document.getElementById('go').onclick = () => play(c, codes);
}

function play(c, codes) {
  const T = (c.seconds || 20) * 1000;
  const g = { i: 0, status: 100, score: 0, log: [], streak: 0, bestStreak: 0, timer: null, ended: false, situation: c.scene };
  onLeave(() => { clearInterval(g.timer); g.ended = true; });
  step();

  function step() {
    if (g.ended) return;
    if (g.i >= c.steps.length) return finish();
    const st = c.steps[g.i], order = shuffle(st.options.map((_, k) => k));
    const endAt = Date.now() + T;
    render(`<div class="code-top"><span class="code-blink">● CODE</span><b>Step ${g.i + 1}/${c.steps.length}</b>
        <span>❤️ <b id="stat">${g.status}%</b></span></div>
      <div class="bar status"><i style="width:${g.status}%;background:${statusColor(g.status)}"></i></div>
      <div class="card code-alarm"><div class="small">Monitor: ${esc(c.rhythm || '—')}</div><div>${esc(g.situation)}</div></div>
      <div class="row" style="align-items:center"><div class="qtext" style="flex:1;margin:0">${esc(st.prompt)}</div><div class="timer" id="t">${Math.ceil(T / 1000)}</div></div>
      <div class="bar" style="margin-top:8px"><i id="tb" style="width:100%;transition:none;background:var(--warn)"></i></div>
      <div class="opts">${order.map((k) => `<button class="opt" data-k="${k}"><span>${esc(st.options[k])}</span></button>`).join('')}</div>
      <div id="after"></div>`);
    let lastSec = -1;
    g.timer = setInterval(() => {
      const left = Math.max(0, endAt - Date.now()), sec = Math.ceil(left / 1000);
      const tb = document.getElementById('tb'); if (tb) tb.style.width = (left / T) * 100 + '%';
      if (sec !== lastSec) { lastSec = sec; const t = document.getElementById('t'); if (t) { t.textContent = sec; t.classList.toggle('low', sec <= 5); } if (sec <= 5 && sec > 0) fx.tick(); }
      if (left <= 0) choose(st, null, null, 0);
    }, 100);
    document.querySelectorAll('.opt').forEach((b) => b.onclick = () => choose(st, +b.dataset.k, b, Math.max(0, endAt - Date.now())));
  }

  function choose(st, k, btn, leftMs) {
    if (document.querySelector('.opt[disabled]')) return;
    clearInterval(g.timer);
    const ok = k === st.answer, late = k === null;
    document.querySelectorAll('.opt').forEach((b) => { b.disabled = true; if (+b.dataset.k === st.answer) b.classList.add('right'); });
    if (btn && !ok) btn.classList.add('wrong');
    let pts = 0;
    if (ok) { pts = 20 + Math.round(leftMs / 1000); g.score += pts; g.streak++; g.bestStreak = Math.max(g.bestStreak, g.streak); fx.right(); }
    else { g.status = Math.max(0, g.status - (late ? LATE_HIT : WRONG_HIT)); g.streak = 0; fx.wrong(); }
    g.log.push({ ok, late, step: st,
      q: { id: `${c.id}#${g.i}`, subject: c.subject, topic: c.topic, revisable: false } });
    document.getElementById('stat').textContent = g.status + '%';
    document.querySelector('.bar.status i').style.width = g.status + '%';
    document.querySelector('.bar.status i').style.background = statusColor(g.status);
    document.getElementById('after').innerHTML = `
      <div class="card review ${ok ? 'ok' : 'no'}" style="margin-top:12px"><b>${ok ? `✅ Right! +${pts}` : late ? '⏰ Too slow! The patient got worse.' : '❌ Wrong step — the patient got worse.'}</b>
        ${ok ? '' : `<div class="small" style="margin-top:4px">Correct step: <b>${esc(st.options[st.answer])}</b></div>`}
        <div class="small" style="margin-top:6px">${esc(st.why)}</div></div>
      <button class="btn" id="next">${g.i + 1 < c.steps.length ? 'Next →' : 'See the outcome'}</button>`;
    document.getElementById('next').onclick = () => { if (st.after) g.situation = st.after; g.i++; step(); };
    document.getElementById('next').scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  function finish() {
    g.ended = true;
    const good = g.status >= 60;
    const score = g.score + (good ? g.status : 0);
    const r = saveSession({ game: 'codeblue', score, log: g.log, bestStreak: g.bestStreak });
    good ? fx.end() : fx.wrong();
    showResult({
      title: `${c.emoji || '🚨'} ${good ? 'Patient stabilised!' : g.status >= 30 ? 'Survived, with complications' : 'Poor outcome'}`,
      score, isBest: r.isBest, best: r.prevBest ?? 0, rewards: r.rewards,
      stats: [[`${r.correct}/${r.total}`, 'right steps'], [`${g.status}%`, 'patient status'], [g.log.filter((l) => l.late).length, 'too slow']],
      topHtml: `<div class="card review ${good ? 'ok' : 'no'}"><b>🏥 Outcome</b><p>${esc(good ? c.good : c.bad)}</p>
        ${good ? `<div class="small muted">Bonus for patient status: +${g.status}</div>` : ''}</div>`,
      extraHtml: `<h2>📋 The correct sequence</h2><div class="card">${c.steps.map((st, n) => `
          <div class="note ${g.log[n]?.ok ? '' : 'missed'}"><div class="small muted">Step ${n + 1} · ${g.log[n]?.ok ? '✅ you got it' : g.log[n]?.late ? '⏰ too slow' : '❌ missed'}</div>
          <b>${esc(st.options[st.answer])}</b><div class="small">${esc(st.why)}</div></div>`).join('')}
          <div class="ref">📖 ${esc(c.reference?.book)} — ${esc(c.reference?.chapter)} ${c.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div></div>
        ${codes.length > 1 ? `<button class="btn" id="nextCode">➡ Next emergency</button>` : ''}`,
      log: [], pickHash: '#/pick/codeblue', pickLabel: '📋 Choose an emergency'
    });
    const again = document.getElementById('again'); if (again) { again.textContent = '🔁 Run this code again'; again.onclick = () => intro(c, codes); }
    const nx = document.getElementById('nextCode'); if (nx) nx.onclick = () => intro(codes[(codes.indexOf(c) + 1) % codes.length], codes);
  }
}

const statusColor = (v) => (v >= 60 ? 'var(--good)' : v >= 30 ? 'var(--warn)' : 'var(--bad)');
