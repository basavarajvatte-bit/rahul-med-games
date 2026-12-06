// Daily Challenge: the same 10 mixed questions for everyone on a given day (India date), once per day,
// with a text score card to share on WhatsApp.
import { render, esc, onLeave } from '../app.js';
import { refHtml } from '../bank/ref.js';
import { getQuestions } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { rewardsHtml } from '../result.js';
import { saveSession } from '../scoring.js';
import { labPanelHtml } from './labdetective.js';
export { rng };

const N = 10, PTS = { 1: 10, 2: 15, 3: 20 }, PLAYABLE = new Set(['mcq', 'truefalse', 'fillgap', 'lab']);

export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

// small seeded random generator so every phone gets the same order for the same date
function rng(seedText) {
  let h = 1779033703 ^ seedText.length;
  for (let i = 0; i < seedText.length; i++) { h = Math.imul(h ^ seedText.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const seededShuffle = (arr, r) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export async function dailySet(date = todayIST()) {
  // shipped bank questions only, ignoring this phone's local filters, so every phone gets the same 10 on a given date
  const all = (await getQuestions({ subject: 'bank:all', topic: 'all', type: 'any', stable: true }))
    .filter((q) => PLAYABLE.has(q.type) && q.options?.length >= 2).sort((a, b) => a.id.localeCompare(b.id));
  const r = rng('medquest-daily-' + date);
  return seededShuffle(all, r).slice(0, N).map((q) => ({ q, order: seededShuffle(q.options.map((_, k) => k), r) }));
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const prettyDate = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const appLink = () => location.origin + location.pathname;

export function shareText(date, rec) {
  return `🩺 MedQuest Daily Challenge — ${prettyDate(date)}\n${rec.marks}  ${rec.correct}/${rec.total}\n⭐ ${rec.score} pts · ⏱ ${fmt(rec.secs)} · 🔥 ${store.streak()}-day streak\nCan you beat me? ${appLink()}`;
}

export async function dailyScreen() {
  const date = todayIST(), rec = (store.get().daily || {})[date];
  if (rec) return doneView(date, rec);
  const set = await dailySet(date);
  if (set.length < 5) {
    render(`<div class="card center"><div style="font-size:48px">📅</div><h1>Daily Challenge</h1>
      <p>Daily Challenge sawal-bank se banta hai. Abhi bank me kam se kam 5 sawal chahiye — pilot topics aa rahe hain.</p>
      <a class="btn" href="#/games">🎮 All games</a></div>`);
    return;
  }
  render(`<div class="card center"><div style="font-size:48px">📅</div><h1>Daily Challenge</h1>
      <p class="muted">${prettyDate(date)}</p>
      <p><b>${set.length} mixed Internal Medicine questions</b>.<br>One try per day. Share your score on WhatsApp!</p>
      <button class="btn" id="go">▶ Start today's challenge</button></div>
    ${recentHtml()}`);
  document.getElementById('go').onclick = () => run(date, set);
}

function recentHtml() {
  const d = store.get().daily || {}, days = Object.keys(d).sort().reverse().slice(0, 7);
  if (!days.length) return '';
  return `<h2>Recent days</h2><div class="card">${days.map((k) => `<div class="row small" style="padding:4px 0"><span>${prettyDate(k)}</span><span class="spacer"></span><span>${d[k].marks}</span><b style="margin-left:8px">${d[k].correct}/${d[k].total}</b></div>`).join('')}</div>`;
}

function run(date, set) {
  const s = { i: 0, score: 0, log: [], streak: 0, bestStreak: 0, start: Date.now() };
  let ended = false;
  onLeave(() => { ended = true; });
  show();

  function show() {
    if (ended) return;
    if (s.i >= set.length) return finish();
    const { q, order } = set[s.i];
    render(`<div class="hud"><b>📅 ${s.i + 1} / ${set.length}</b><span class="muted small">${esc(q.subject)}</span><span class="score">${s.score}</span></div>
      <div class="bar"><i style="width:${(s.i / set.length) * 100}%"></i></div>
      ${q.panel || q.ecg ? `<div class="card" id="panel">${labPanelHtml(q, false)}</div>` : ''}
      <div class="qtext">${esc(q.question)}</div>
      <div class="opts">${order.map((k) => `<button class="opt" data-k="${k}"><span>${esc(q.options[k])}</span></button>`).join('')}</div>
      <div id="after"></div>`);
    document.querySelectorAll('.opt').forEach((b) => b.onclick = () => answer(q, +b.dataset.k, b));
  }

  function answer(q, k, btn) {
    const ok = k === q.answer;
    document.querySelectorAll('.opt').forEach((b) => { b.disabled = true; if (+b.dataset.k === q.answer) b.classList.add('right'); });
    if (!ok) btn.classList.add('wrong');
    const pn = document.getElementById('panel'); if (pn) pn.innerHTML = labPanelHtml(q, true);
    if (ok) { s.score += PTS[q.difficulty] || 10; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak); fx.right(); } else { s.streak = 0; fx.wrong(); }
    s.log.push({ q, picked: k, ok });
    document.getElementById('after').innerHTML = `<div class="card review ${ok ? 'ok' : 'no'}" style="margin-top:12px"><b>${ok ? '✅ Correct' : '❌ Wrong'}</b>
        <div class="small" style="margin-top:4px">${esc(q.explanation || '')}</div>${refHtml(q)}</div>
      <button class="btn" id="next">${s.i + 1 < set.length ? 'Next →' : 'See my score'}</button>`;
    document.getElementById('next').onclick = () => { s.i++; show(); };
    document.getElementById('next').scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  function finish() {
    if (ended) return;
    ended = true;
    const secs = Math.round((Date.now() - s.start) / 1000);
    const correct = s.log.filter((l) => l.ok).length;
    const rec = { score: s.score, correct, total: s.log.length, secs, marks: s.log.map((l) => (l.ok ? '✅' : '❌')).join('') };
    const st = store.get(); (st.daily ||= {})[date] = rec;          // saved before rewards so the Daily badge can count it
    const r = saveSession({ game: 'daily', score: s.score, log: s.log, bestStreak: s.bestStreak });
    fx.end();
    doneView(date, rec, r.rewards, s.log);
  }
}

function doneView(date, rec, rewards, log = []) {
  const text = shareText(date, rec);
  const now = Date.now() + 5.5 * 3600e3, msLeft = 864e5 - (now % 864e5);
  render(`<div class="card center"><h1>📅 Today's result</h1><p class="muted">${prettyDate(date)}</p>
      <div class="marks">${rec.marks}</div>
      <div style="font-size:40px;font-weight:800">${rec.correct}/${rec.total}</div>
      <div class="muted">${rec.score} points · ⏱ ${fmt(rec.secs)}</div></div>
    ${rewards ? rewardsHtml(rewards) : ''}
    <div class="card"><b>📤 Share your score</b><pre class="share" id="sharetxt">${esc(text)}</pre>
      <a class="btn wa" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">🟢 Share on WhatsApp</a>
      <button class="btn secondary" id="copy">📋 Copy text</button></div>
    <p class="center muted">Next challenge in ${Math.floor(msLeft / 3600e3)} h ${Math.floor((msLeft % 3600e3) / 60000)} min</p>
    ${log.filter((l) => !l.ok).map((l) => `<div class="card review no"><div style="font-weight:600">${esc(l.q.question)}</div>
      <div class="ans">✔ <b>${esc(l.q.options[l.q.answer])}</b></div><div class="small">${esc(l.q.explanation || '')}</div>${refHtml(l.q)}</div>`).join('')}
    ${recentHtml()}
    <a class="btn ghost" href="#/home">🏠 Home</a>`);
  document.getElementById('copy').onclick = async () => {
    const b = document.getElementById('copy');
    try { await navigator.clipboard.writeText(text); b.textContent = '✓ Copied'; }
    catch { const r = document.createRange(); r.selectNodeContents(document.getElementById('sharetxt')); getSelection().removeAllRanges(); getSelection().addRange(r); b.textContent = 'Text selected — copy it'; }
  };
}
