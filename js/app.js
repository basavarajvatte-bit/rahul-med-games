import { store, levelInfo } from './store.js';
import { reviseScreen } from './revise.js';
import { statsScreen } from './stats.js';
import { getIndex } from './content.js';
import { startQuizBlitz } from './games/quizblitz.js';
import { startMediRunner } from './games/medirunner.js';
import { startShooter } from './games/shooter.js';
import { startDrugMatch } from './games/drugmatch.js';
import { startSwipe } from './games/swipe.js';
import { startFillGap } from './games/fillgap.js';
import { startDiagnose } from './games/diagnose.js';
import { startLabDetective } from './games/labdetective.js';
import { startCodeBlue } from './games/codeblue.js';
import { startLabelIt } from './games/labelit.js';
import { bossScreen, bossOfWeek, weekKey } from './games/boss.js';
import { dailyScreen, todayIST } from './games/daily.js';
import { adminScreen } from './admin/screens.js';
import { askScreen } from './ask.js';
import { bankPicker, bankEmptyState, chapterFinished, selLabel, coverageScreen } from './bank/ui.js';
import { loadIndex, countFor, partCounts, report, downloadAll, cleanOldBookData, clearReports, reports } from './bank/loader.js';
import { bankAdminScreen } from './admin/bank.js';
import { onlineScreen, profileScreen, challengeScreen, flush } from './online.js';

export const GAMES = [
  { id: 'quizblitz', name: 'Quiz Blitz', ic: '⚡', desc: '60-sec MCQ rush, combo bonus', ready: true, ptype: 'mcq4', start: startQuizBlitz },
  { id: 'diagnose', name: 'Diagnose the Patient', ic: '🩺', desc: 'Solve a patient case', ready: true, qtype: 'case', start: startDiagnose },
  { id: 'drugmatch', name: 'Drug Match', ic: '💊', desc: 'Flip & match cards', ready: true, qtype: 'match', start: startDrugMatch },
  { id: 'labelit', name: 'Label It', ic: '🫀', desc: 'Tap the right part', ready: true, qtype: 'label', start: startLabelIt },
  { id: 'labdetective', name: 'Lab Detective', ic: '🧪', desc: 'Read labs, ABG, ECG', ready: true, qtype: 'lab', start: startLabDetective },
  { id: 'codeblue', name: 'Code Blue', ic: '🚨', desc: 'Emergency steps in order', ready: true, qtype: 'code', start: startCodeBlue },
  { id: 'fillgap', name: 'Fill the Gap', ic: '✏️', desc: 'One-liners & mnemonics', ready: true, qtype: 'fillgap', start: startFillGap },
  { id: 'swipe', name: 'True/False Swipe', ic: '👆', desc: 'Swipe right = true', ready: true, qtype: 'truefalse', start: startSwipe },
  { id: 'boss', name: 'Boss Battle', ic: '🐉', desc: 'Weekly subject boss', ready: true, href: '#/boss' },
  { id: 'daily', name: 'Daily Challenge', ic: '📅', desc: '10 questions a day', ready: true, href: '#/daily' },
  { id: 'medirunner', name: 'Medi Runner', ic: '🏃‍♂️', desc: '2-min race, answer to jump', ready: true, ptype: 'mcq3', start: startMediRunner },
  { id: 'shooter', name: 'Answer Shooter', ic: '🎯', desc: 'Shoot the right answer', ready: true, ptype: 'mcq3', start: startShooter }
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
  const tab = { home: 'home', ask: 'ask', games: 'games', pick: 'games', boss: 'games', daily: 'games', stats: 'stats', revise: 'stats', online: 'stats' }[page];
  document.querySelectorAll('#bottomnav a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  document.body.classList.toggle('playing', page === 'play');
  try {
    if (page === 'games') return gamesScreen();
    if (page === 'pick') return pickScreen(...args);
    if (page === 'play') return playScreen(...args);
    if (page === 'settings') return settingsScreen();
    if (page === 'revise') return reviseScreen();
    if (page === 'stats') return statsScreen();
    if (page === 'boss') return bossScreen();
    if (page === 'admin') return args[0] === 'bank' ? bankAdminScreen(...args.slice(1)) : adminScreen(...args);
    if (page === 'online') return args[0] === 'me' ? profileScreen() : onlineScreen();
    if (page === 'challenge') return challengeScreen(args[0]);
    if (page === 'daily') return dailyScreen();
    if (page === 'ask') return askScreen(...args);
    if (page === 'bank') return coverageScreen();
    return homeScreen();
  } catch (e) {
    console.error(e);
    render(`<div class="card"><b>Something went wrong.</b><p class="muted">${esc(e.message)}</p><a class="btn" href="#/home">Go Home</a></div>`);
  }
}

async function homeScreen() {
  const s = store.get(), streak = store.streak(), t = store.totals(), lv = levelInfo(s.xp), q = store.queueInfo();
  const acc = t.total ? Math.round((t.correct / t.total) * 100) : 0;
  const last = s.lastGame && !/^(hb:|deck:)/.test(s.lastGame.subject) ? s.lastGame : null;
  render(`
    <a class="card hb-askcard" href="#/ask" style="display:block">
      <div class="row"><img src="icons/harrison.svg" alt="" class="hb-av"><div style="flex:1"><b>Ask Harrison</b><div class="small muted">AI teacher · ab naye sawal-bank se judega — jaldi</div></div></div>
    </a>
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
    <a class="btn" href="#/play/medirunner/bank:all/all" style="font-size:20px;padding:16px">▶ Quick Play</a>
    <div class="small muted center" id="bankLine" style="margin:-4px 0 8px"></div>
    ${last ? `<a class="btn secondary" href="#/play/${last.game}/${last.subject}/${last.topic}">↩ Continue: ${esc(last.label)}</a>` : ''}
    ${(() => { const ipad = /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1, app = matchMedia('(display-mode: standalone)').matches || navigator.standalone; return ipad && !app && !localStorage.getItem('medquest.ipadGuide') ? `<div class="card" id="ipadGuide"><b>📱 iPad: ek baar ye karo</b><p class="small">Safari 7 din tak app na khulne par website ka data (progress, score) hata sakta hai. Bachne ke liye: Safari me neeche/upar <b>Share</b> button dabao → <b>Add to Home Screen</b> → <b>Add</b>. Phir app Home Screen wale icon se kholo.</p><button class="btn-sm" id="ipadOk">Samajh gaya ✓</button></div>` : ''; })()}
    <a class="btn secondary" href="#/games">🎮 All games</a>
    <a class="btn secondary" href="#/revise">🔁 Revise${q.due ? `<span class="chip-due">${q.due} due</span>` : q.total ? ` <span class="small muted">(${q.total} in list)</span>` : ''}</a>
    <a class="btn secondary" href="#/stats">📊 My progress & badges</a>
    <a class="btn secondary" href="#/online">🌐 Online leaderboard & friends</a>
    ${(() => { const d = (s.daily || {})[todayIST()], b = bossOfWeek(), bw = (s.bossWeeks || {})[weekKey()];
      return `<a class="card home-card" href="#/daily" style="display:block;margin-top:12px">
        <div class="row"><span style="font-size:30px">📅</span><div style="flex:1"><b>Daily Challenge</b>
          <div class="muted small">${d ? `Done today: ${d.marks} ${d.correct}/${d.total} · tap to share` : '10 questions, same for everyone today'}</div></div><span class="badge ${d ? '' : 'warn'}">${d ? '✓' : 'Play'}</span></div></a>
      <a class="card home-card" href="#/boss" style="display:block">
        <div class="row"><span style="font-size:30px">${b.emoji}</span><div style="flex:1"><b>Boss of the week</b>
          <div class="muted small">${esc(b.name)}${bw?.defeated ? ' · defeated 🏆' : ''}</div></div><span class="badge ${bw?.defeated ? '' : 'warn'}">${bw?.defeated ? '✓' : 'Fight'}</span></div></a>`; })()}
    <p class="center muted small">MedQuest · made by Dr. Rahul · questions are being doctor-verified</p>
  `);
  const ig = document.getElementById('ipadOk'); if (ig) ig.onclick = () => { try { localStorage.setItem('medquest.ipadGuide', '1'); } catch { /* blocked */ } document.getElementById('ipadGuide').remove(); };
  loadIndex().then((idx) => {                                       // "N sawal ready" under Quick Play
    const el = document.getElementById('bankLine'); if (!el) return;
    const n = idx.parts.reduce((a, p) => a + countFor(partCounts(p), 'mcq'), 0);
    el.textContent = n ? `${n} sawal ready · internet ke bina bhi chalega` : 'Sawal-bank abhi khaali hai — pilot topics aa rahe hain';
  }).catch(() => {});
}

function gamesScreen() {
  render(`<h1>Choose a game</h1><div class="grid">${GAMES.map((g) => g.ready
    ? `<a class="tile" href="${g.href || `#/pick/${g.id}`}"><span class="ic">${g.ic}</span><b>${g.name}</b><span class="muted small">${g.desc}</span></a>`
    : `<div class="tile locked" aria-disabled="true"><span class="ic">${g.ic}</span><b>${g.name}</b><span class="badge">Coming · Phase ${g.phase}</span></div>`
  ).join('')}</div>`);
  loadIndex().then((idx) => {                                      // live "N ready" on each card
    for (const t of document.querySelectorAll('.tile:not(.locked)')) {
      const g = GAMES.find((x) => t.getAttribute('href') === `#/pick/${x.id}`); if (!g || g.qtype === 'label') continue;
      const n = idx.parts.reduce((a, p) => a + countFor(partCounts(p), g.ptype || g.qtype || 'mcq'), 0);
      if (n && document.contains(t)) t.insertAdjacentHTML('beforeend', `<span class="badge">${n} ready</span>`);
    }
  }).catch(() => {});
}

async function pickScreen(gameId, subjectId) {
  const game = GAMES.find((g) => g.id === gameId && g.ready);
  if (!game) return go('#/games');
  if (game.qtype === 'label') return go(`#/play/${game.id}/all/all`);          // Label It uses our own drawn diagrams
  const sampleOn = !!store.setting('showSample');
  if (subjectId && sampleOn) {                                                 // old sample subject -> its topics
    const idx = await getIndex();
    const subject = idx.subjects.find((s) => s.id === subjectId);
    if (!subject) return go(`#/pick/${gameId}`);
    return render(`<h1>${subject.icon} ${esc(subject.name)} <span class="badge warn">old samples</span></h1><p class="muted">Pick a topic</p>
      <div class="list">
        <a href="#/play/${gameId}/${subject.id}/all"><span class="ic">🎲</span><b>All ${esc(subject.name)} topics</b></a>
        ${subject.topics.filter((t) => hasType(t, game)).map((t) => `<a href="#/play/${gameId}/${subject.id}/${t.id}"><span class="ic">📘</span><b>${esc(t.name)}</b></a>`).join('')}
      </div>`);
  }
  let samplesHtml = '';
  if (sampleOn) {
    const idx = await getIndex(), ready = idx.subjects.filter((s) => s.topics.some((t) => hasType(t, game)));
    samplesHtml = `<h2>Old sample questions</h2><div class="list">${ready.map((s) => `<a href="#/pick/${gameId}/${s.id}"><span class="ic">${s.icon}</span><b>${esc(s.name)}</b><span class="spacer"></span><span class="badge warn">sample</span></a>`).join('')}</div>`;
  }
  return bankPicker(game, { samplesHtml });
}

// does this old-sample topic have questions this game can use?
const hasType = (t, game) => !t.types ? true : (game.qtype || 'mcq') === 'mcq' ? t.types.mcq > 0 : t.types[game.qtype] > 0;

async function playScreen(gameId, subjectId = 'all', topicId = 'all', extra = '') {
  const game = GAMES.find((g) => g.id === gameId && g.ready);
  if (!game) return go('#/games');
  if (/^(hb:|deck:)/.test(subjectId)) subjectId = 'bank:all';                   // old saved links from the upload system
  if (subjectId.startsWith('bank:')) {
    if (extra !== 'again' && game.id !== 'boss' && await chapterFinished(game, subjectId, topicId)) return;
    if (await bankEmptyState(game, subjectId)) return;
  }
  const label = selLabel(game, subjectId.startsWith('bank:') ? subjectId : 'bank:all');
  store.setLastGame({ game: gameId, subject: subjectId, topic: topicId, label });
  return game.start({ subject: subjectId, topic: topicId, label, extra });
}

function settingsScreen() {
  const s = store.get().settings;
  const sw = (key, label, on) => `<label class="toggle"><span>${label}</span><span class="switch"><input type="checkbox" data-k="${key}" ${on ? 'checked' : ''}><span></span></span></label>`;
  render(`<h1>Settings</h1>
    ${sw('theme', '🌙 Dark mode', s.theme === 'dark')}
    ${sw('sound', '🔊 Sound effects', s.sound)}
    ${sw('vibration', '📳 Vibration (Android)', s.vibration)}
    ${sw('onlyVerified', '✔ Only doctor-verified questions', s.onlyVerified)}
    <p class="muted small">OFF = verified + source-checked dono khelte hain. ON = sirf wo jo aapne Admin me approve kiye.</p>
    ${sw('showSample', '📚 Show old sample questions', s.showSample)}
    <p class="muted small">OFF = games sirf Internal Medicine sawal-bank se chalte hain.</p>
    <p class="muted small">Your progress is saved only on this device.</p>
    <h2>📚 Question bank</h2>
    <a class="btn secondary" href="#/bank">📊 Coverage — kitne topic ho gaye, kitne sawal</a>
    <button class="btn secondary" id="dlAll">⬇ Offline ke liye sab download karo</button>
    <p class="small muted" id="dlMsg"></p>
    <div class="small muted" id="repMsg"></div>
    <h2>🛠 For doctors</h2>
    <a class="btn secondary" href="#/admin/bank">✅ Admin — bank ke sawal verify karo</a>
    <a class="btn secondary" href="#/admin">🛠 Admin — old sample questions</a>
    <h2>🧹 Storage</h2>
    <div class="card"><p class="small">Purane PDF/book system ka data (medquest-hb aur PDF decks) phone me jagah gher sakta hai. Ye button usse hata deta hai. Apne aap kuch delete nahi hota.</p>
      <button class="btn danger" id="clean">🧹 Purana book data hatao</button><p class="small" id="cleanMsg"></p></div>`);
  app.querySelectorAll('input[data-k]').forEach((el) => el.onchange = () => {
    const k = el.dataset.k;
    store.setSetting(k, k === 'theme' ? (el.checked ? 'dark' : 'light') : el.checked);
    applyTheme();
  });
  const rc = Object.keys(reports()).length;
  document.getElementById('repMsg').innerHTML = rc ? `🚩 ${rc} sawal aapne "wrong" report kiye (is device par chhupe hain). <a href="#/admin/bank">Admin me dekho</a>` : '';
  document.getElementById('dlAll').onclick = async (e) => {
    e.target.disabled = true;
    const m = document.getElementById('dlMsg');
    const r = await downloadAll((d, t, f) => { m.textContent = `⏳ ${d}/${t} chapter file download…${f ? ` (${f} fail)` : ''}`; });
    m.textContent = r.total ? (r.failed ? `⚠ ${r.total - r.failed}/${r.total} ho gaye, ${r.failed} fail — internet check karke phir dabao.` : `✅ Saare ${r.total} chapter files phone me save. Ab airplane mode me bhi chalega.`) : 'Abhi bank me koi chapter nahi hai.';
    e.target.disabled = false;
  };
  const cl = document.getElementById('clean');
  cl.onclick = async () => {
    if (!cl.dataset.sure) { cl.dataset.sure = '1'; cl.textContent = 'Pakka? Dobara dabao — purana book data hat jayega'; return; }
    cl.disabled = true;
    const done = await cleanOldBookData();
    document.getElementById('cleanMsg').textContent = done.length ? `✅ Hata diya: ${done.join(', ')}` : 'Kuch purana mila hi nahi — sab saaf hai.';
    cl.textContent = '🧹 Purana book data hatao'; delete cl.dataset.sure; cl.disabled = false;
  };
}

// "Report wrong" on any question card: hides the question on this device at once and keeps it for the Admin export
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-report]'); if (!b) return;
  report(b.dataset.report);
  b.disabled = true; b.textContent = '✓ Reported — ab ye sawal nahi aayega';
});

function applyTheme() {
  const dark = store.setting('theme') !== 'light';
  document.documentElement.classList.toggle('light', !dark);
  document.querySelector('meta[name=theme-color]').content = dark ? '#0f172a' : '#f1f5f9';
}

// Offline support: register the service worker (silently skip where not allowed).
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
flush();   // send any scores saved while offline
