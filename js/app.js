import { store, levelInfo } from './store.js';
import { reviseScreen } from './revise.js';
import { statsScreen } from './stats.js';
import { getIndex } from './content.js';
import { startQuizBlitz } from './games/quizblitz.js';
import { startMediRunner } from './games/medirunner.js';
import { startShooter } from './games/shooter.js';

export const GAMES = [
  { id: 'quizblitz', name: 'Quiz Blitz', ic: '⚡', desc: '60-sec MCQ rush, combo bonus', ready: true, start: startQuizBlitz },
  { id: 'diagnose', name: 'Diagnose the Patient', ic: '🩺', desc: 'Solve a patient case', phase: 4 },
  { id: 'drugmatch', name: 'Drug Match', ic: '💊', desc: 'Flip & match cards', phase: 3 },
  { id: 'labelit', name: 'Label It', ic: '🫀', desc: 'Tap the right part', phase: 6 },
  { id: 'labdetective', name: 'Lab Detective', ic: '🧪', desc: 'Read labs, ABG, ECG', phase: 5 },
  { id: 'codeblue', name: 'Code Blue', ic: '🚨', desc: 'Emergency steps in order', phase: 5 },
  { id: 'fillgap', name: 'Fill the Gap', ic: '✏️', desc: 'One-liners & mnemonics', phase: 3 },
  { id: 'swipe', name: 'True/False Swipe', ic: '👆', desc: 'Swipe fast', phase: 3 },
  { id: 'boss', name: 'Boss Battle', ic: '🐉', desc: 'Weekly subject boss', phase: 6 },
  { id: 'daily', name: 'Daily Challenge', ic: '📅', desc: '10 questions a day', phase: 6 },
  { id: 'medirunner', name: 'Medi Runner', ic: '🏃‍♂️', desc: '2-min race, answer to jump', ready: true, start: startMediRunner },
  { id: 'shooter', name: 'Answer Shooter', ic: '🎯', desc: 'Shoot the right answer', ready: true, direct: true, start: startShooter }
];

const app = document.getElementById('app');
const backBtn = document.getElementById('backBtn');
backBtn.onclick = () => history.length > 1 ? history.back() : go('#/home');

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const go = (hash) => { location.hash = hash; };
export function render(html) { app.innerHTML = html; window.scrollTo(0, 0); }

let cleanup = null; // games register a stop function (timers) here
export function onLeave(fn) { cleanup = fn; }

applyTheme();
window.addEventListener('hashchange', route);
route();

async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const parts = (location.hash.replace(/^#\/?/, '') || 'home').split('/').map(decodeURIComponent);
  const [page, ...args] = parts;
  backBtn.hidden = page === 'home';
  try {
    if (page === 'games') return gamesScreen();
    if (page === 'pick') return pickScreen(...args);
    if (page === 'play') return playScreen(...args);
    if (page === 'settings') return settingsScreen();
    if (page === 'revise') return reviseScreen();
    if (page === 'stats') return statsScreen();
    return homeScreen();
  } catch (e) {
    console.error(e);
    render(`<div class="card"><b>Something went wrong.</b><p class="muted">${esc(e.message)}</p><a class="btn" href="#/home">Go Home</a></div>`);
  }
}

function homeScreen() {
  const s = store.get(), streak = store.streak(), t = store.totals(), lv = levelInfo(s.xp), q = store.queueInfo();
  const acc = t.total ? Math.round((t.correct / t.total) * 100) : 0;
  const last = s.lastGame;
  render(`
    <div class="card hero">
      <h1>Namaste, Doctor 👋</h1>
      <a href="#/stats" style="display:block;margin:4px 0 12px">
        <div class="row"><b>${lv.icon} Level ${lv.level} · ${lv.title}</b><span class="spacer"></span><span class="small">${s.xp} XP</span></div>
        <div class="bar" style="margin:6px 0 0;background:rgba(255,255,255,.3)"><i style="width:${lv.pct}%;background:#fff"></i></div>
      </a>
      <div class="row">
        <div class="stat"><b>🔥 ${streak}</b><span class="small">day streak</span></div>
        <div class="stat"><b>${t.rounds}</b><span class="small">rounds</span></div>
        <div class="stat"><b>${acc}%</b><span class="small">accuracy</span></div>
      </div>
    </div>
    ${last ? `<a class="btn" href="#/play/${last.game}/${last.subject}/${last.topic}">▶ Continue: ${esc(last.label)}</a>` : `<a class="btn" href="#/pick/quizblitz">▶ Start Quiz Blitz</a>`}
    <a class="btn secondary" href="#/games">🎮 All games</a>
    <a class="btn secondary" href="#/revise">🔁 Revise${q.due ? `<span class="chip-due">${q.due} due</span>` : q.total ? ` <span class="small muted">(${q.total} in list)</span>` : ''}</a>
    <a class="btn secondary" href="#/stats">📊 My progress & badges</a>
    <div class="card" style="margin-top:12px">
      <div class="row"><span style="font-size:28px">📅</span><div><b>Daily Challenge</b><div class="muted small">10 mixed questions every day — coming in Phase 6</div></div></div>
    </div>
    <p class="center muted small">MedQuest · made by Dr. Rahul · questions are being doctor-verified</p>
  `);
}

function gamesScreen() {
  render(`<h1>Choose a game</h1><div class="grid">${GAMES.map((g) => g.ready
    ? `<a class="tile" href="${g.direct ? `#/play/${g.id}/all/all` : `#/pick/${g.id}`}"><span class="ic">${g.ic}</span><b>${g.name}</b><span class="muted small">${g.desc}</span></a>`
    : `<div class="tile locked" aria-disabled="true"><span class="ic">${g.ic}</span><b>${g.name}</b><span class="badge">Coming · Phase ${g.phase}</span></div>`
  ).join('')}</div>`);
}

async function pickScreen(gameId, subjectId) {
  const game = GAMES.find((g) => g.id === gameId && g.ready);
  if (!game) return go('#/games');
  const idx = await getIndex();
  if (!subjectId) {
    const ready = idx.subjects.filter((s) => s.topics.length);
    const soon = idx.subjects.filter((s) => !s.topics.length);
    render(`<h1>${game.ic} ${game.name}</h1><p class="muted">Pick a subject</p>
      <div class="list">
        <a href="#/play/${gameId}/all/all"><span class="ic">🎲</span><b>Mixed – all subjects</b></a>
        ${ready.map((s) => `<a href="#/pick/${gameId}/${s.id}"><span class="ic">${s.icon}</span><b>${esc(s.name)}</b><span class="spacer"></span><span class="badge">${s.topics.length} topics</span></a>`).join('')}
      </div>
      <h2>Coming soon</h2>
      <div class="row wrap">${soon.map((s) => `<span class="badge">${s.icon} ${esc(s.name)}</span>`).join('')}</div>`);
    return;
  }
  const subject = idx.subjects.find((s) => s.id === subjectId);
  if (!subject) return go(`#/pick/${gameId}`);
  render(`<h1>${subject.icon} ${esc(subject.name)}</h1><p class="muted">Pick a topic</p>
    <div class="list">
      <a href="#/play/${gameId}/${subject.id}/all"><span class="ic">🎲</span><b>All ${esc(subject.name)} topics</b></a>
      ${subject.topics.map((t) => `<a href="#/play/${gameId}/${subject.id}/${t.id}"><span class="ic">📘</span><b>${esc(t.name)}</b></a>`).join('')}
    </div>`);
}

async function playScreen(gameId, subjectId = 'all', topicId = 'all') {
  const game = GAMES.find((g) => g.id === gameId && g.ready);
  if (!game) return go('#/games');
  const idx = await getIndex();
  const subject = idx.subjects.find((s) => s.id === subjectId);
  const topic = subject?.topics.find((t) => t.id === topicId);
  const label = `${game.name} · ${subject ? subject.name : 'Mixed'}${topic ? ' – ' + topic.name : ''}`;
  store.setLastGame({ game: gameId, subject: subjectId, topic: topicId, label });
  await game.start({ subject: subjectId, topic: topicId, label });
}

function settingsScreen() {
  const s = store.get().settings;
  const sw = (key, label, on) => `<label class="toggle"><span>${label}</span><span class="switch"><input type="checkbox" data-k="${key}" ${on ? 'checked' : ''}><span></span></span></label>`;
  render(`<h1>Settings</h1>
    ${sw('theme', '🌙 Dark mode', s.theme === 'dark')}
    ${sw('sound', '🔊 Sound effects', s.sound)}
    ${sw('vibration', '📳 Vibration (Android)', s.vibration)}
    <p class="muted small">Your progress is saved only on this device.</p>`);
  app.querySelectorAll('input[data-k]').forEach((el) => el.onchange = () => {
    const k = el.dataset.k;
    store.setSetting(k, k === 'theme' ? (el.checked ? 'dark' : 'light') : el.checked);
    applyTheme();
  });
}

function applyTheme() {
  const dark = store.setting('theme') !== 'light';
  document.documentElement.classList.toggle('light', !dark);
  document.querySelector('meta[name=theme-color]').content = dark ? '#0f172a' : '#f1f5f9';
}

// Offline support: register the service worker (silently skip where not allowed).
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
