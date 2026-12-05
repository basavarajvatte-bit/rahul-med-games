import { store, levelInfo } from './store.js';
import { reviseScreen } from './revise.js';
import { statsScreen } from './stats.js';
import { getIndex, listDecks } from './content.js';
import { pdfScreen, reviewScreen, decksScreen } from './pdf/screens.js';
import { aiKey, aiConfig, PROVIDERS } from './pdf/ai.js';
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
import { hbScreen } from './hb/screens.js';
import { hbPicker, hbEmptyState } from './hb/picker.js';
import { autoprep } from './hb/autoprep.js';
import { askScreen, listen, speechOk } from './hb/chatui.js';
import { onlineScreen, profileScreen, challengeScreen, flush } from './online.js';

export const GAMES = [
  { id: 'quizblitz', name: 'Quiz Blitz', ic: '⚡', desc: '60-sec MCQ rush, combo bonus', ready: true, start: startQuizBlitz },
  { id: 'diagnose', name: 'Diagnose the Patient', ic: '🩺', desc: 'Solve a patient case', ready: true, qtype: 'case', start: startDiagnose },
  { id: 'drugmatch', name: 'Drug Match', ic: '💊', desc: 'Flip & match cards', ready: true, qtype: 'match', start: startDrugMatch },
  { id: 'labelit', name: 'Label It', ic: '🫀', desc: 'Tap the right part', ready: true, qtype: 'label', start: startLabelIt },
  { id: 'labdetective', name: 'Lab Detective', ic: '🧪', desc: 'Read labs, ABG, ECG', ready: true, qtype: 'lab', start: startLabDetective },
  { id: 'codeblue', name: 'Code Blue', ic: '🚨', desc: 'Emergency steps in order', ready: true, qtype: 'code', start: startCodeBlue },
  { id: 'fillgap', name: 'Fill the Gap', ic: '✏️', desc: 'One-liners & mnemonics', ready: true, qtype: 'fillgap', start: startFillGap },
  { id: 'swipe', name: 'True/False Swipe', ic: '👆', desc: 'Swipe right = true', ready: true, qtype: 'truefalse', start: startSwipe },
  { id: 'boss', name: 'Boss Battle', ic: '🐉', desc: 'Weekly subject boss', ready: true, href: '#/boss' },
  { id: 'daily', name: 'Daily Challenge', ic: '📅', desc: '10 questions a day', ready: true, href: '#/daily' },
  { id: 'medirunner', name: 'Medi Runner', ic: '🏃‍♂️', desc: '2-min race, answer to jump', ready: true, start: startMediRunner },
  { id: 'shooter', name: 'Answer Shooter', ic: '🎯', desc: 'Shoot the right answer', ready: true, start: startShooter }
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
autoprep.startAutoPrep();

async function route() {
  if (cleanup) { cleanup(); cleanup = null; }
  const parts = (location.hash.replace(/^#\/?/, '') || 'home').split('/').map(decodeURIComponent);
  const [page, ...args] = parts;
  backBtn.hidden = page === 'home';
  const tab = { home: 'home', hb: 'hb', ask: 'ask', games: 'games', pick: 'games', boss: 'games', daily: 'games', stats: 'stats', revise: 'stats', online: 'stats' }[page];
  document.querySelectorAll('#bottomnav a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  document.body.classList.toggle('playing', page === 'play');
  if (page !== 'home') { document.getElementById('tour')?.remove(); document.querySelectorAll('#bottomnav a.pulse').forEach((a) => a.classList.remove('pulse')); }
  try {
    if (page === 'games') return gamesScreen();
    if (page === 'pick') return pickScreen(...args);
    if (page === 'play') return playScreen(...args);
    if (page === 'settings') return settingsScreen();
    if (page === 'revise') return reviseScreen();
    if (page === 'stats') return statsScreen();
    if (page === 'pdf') return pdfScreen();
    if (page === 'boss') return bossScreen();
    if (page === 'admin') return adminScreen(...args);
    if (page === 'online') return args[0] === 'me' ? profileScreen() : onlineScreen();
    if (page === 'challenge') return challengeScreen(args[0]);
    if (page === 'daily') return dailyScreen();
    if (page === 'hb') return hbScreen(...args);
    if (page === 'ask') return askScreen(...args);
    if (page === 'decks') return decksScreen();
    if (page === 'review') return reviewScreen(...args);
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
    <div class="card hb-askcard">
      <div class="row"><img src="icons/harrison.svg" alt="" class="hb-av"><div style="flex:1"><b>Ask Harrison anything</b><div class="small muted">AI teacher · answers only from your book, with page numbers</div></div></div>
      <form id="homeAsk" class="hb-input" style="margin-top:10px">
        <button type="button" class="icon-btn" id="homeMic" ${speechOk() ? '' : 'hidden'}>🎙</button>
        <input id="homeQ" placeholder="e.g. Poisoning ka treatment kya hai?" autocomplete="off">
        <button class="btn-sm go">➤</button>
      </form>
    </div>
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
    <div class="card hb-prepbar" id="homePill"><div class="small" id="hpLine"></div><div class="row" style="margin-top:6px"><span class="small muted" id="hpReady" style="flex:1"></span><button class="btn-sm" id="hpToggle"></button></div></div>
    <a class="btn" href="#/play/medirunner/hb:all/all" style="font-size:20px;padding:16px">▶ Quick Play</a>
    ${last ? `<a class="btn secondary" href="#/play/${last.game}/${last.subject}/${last.topic}">↩ Continue: ${esc(last.label)}</a>` : ''}
    ${(() => { const ipad = /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1, app = matchMedia('(display-mode: standalone)').matches || navigator.standalone; return ipad && !app && !localStorage.getItem('medquest.ipadGuide') ? `<div class="card" id="ipadGuide"><b>📱 iPad: ek baar ye karo</b><p class="small">Safari 7 din tak app na khulne par website ka data (tumhari book) hata sakta hai. Bachne ke liye: Safari me neeche/upar <b>Share</b> button dabao → <b>Add to Home Screen</b> → <b>Add</b>. Phir app Home Screen wale icon se kholo.</p><button class="btn-sm" id="ipadOk">Samajh gaya ✓</button></div>` : ''; })()}
    <a class="btn secondary" href="#/games">🎮 All games</a>
    <a class="btn secondary" href="#/revise">🔁 Revise${q.due ? `<span class="chip-due">${q.due} due</span>` : q.total ? ` <span class="small muted">(${q.total} in list)</span>` : ''}</a>
    <a class="btn secondary" href="#/stats">📊 My progress & badges</a>
    <a class="btn secondary" href="#/hb">📕 Harrison Brain — my book <span class="small muted">(Read)</span></a>
    <a class="btn secondary" href="#/online">🌐 Online leaderboard & friends</a>
    <a class="btn secondary" href="#/pdf">📄 Make questions from a PDF</a>
    ${(() => { const d = (s.daily || {})[todayIST()], b = bossOfWeek(), bw = (s.bossWeeks || {})[weekKey()];
      return `<a class="card home-card" href="#/daily" style="display:block;margin-top:12px">
        <div class="row"><span style="font-size:30px">📅</span><div style="flex:1"><b>Daily Challenge</b>
          <div class="muted small">${d ? `Done today: ${d.marks} ${d.correct}/${d.total} · tap to share` : '10 questions, same for everyone today'}</div></div><span class="badge ${d ? '' : 'warn'}">${d ? '✓' : 'Play'}</span></div></a>
      <a class="card home-card" href="#/boss" style="display:block">
        <div class="row"><span style="font-size:30px">${b.emoji}</span><div style="flex:1"><b>Boss of the week</b>
          <div class="muted small">${esc(b.name)}${bw?.defeated ? ' · defeated 🏆' : ''}</div></div><span class="badge ${bw?.defeated ? '' : 'warn'}">${bw?.defeated ? '✓' : 'Fight'}</span></div></a>`; })()}
    <p class="center muted small">MedQuest · made by Dr. Rahul · questions are being doctor-verified</p>
  `);
  const pill = () => {
    const l = document.getElementById('hpLine'); if (!l) return;
    const i = autoprep.info();
    l.textContent = autoprep.line();
    document.getElementById('hpReady').textContent = `${i.ready} Harrison sawal ready`;
    const b = document.getElementById('hpToggle'); b.hidden = !i.enabled; b.textContent = i.paused ? '▶ Chalu karo' : '⏸ Roko';
  };
  pill(); cleanup = autoprep.on(pill);
  document.getElementById('hpToggle').onclick = () => { autoprep.info().paused ? autoprep.resume() : autoprep.pause(); setTimeout(pill, 50); };
  const ig = document.getElementById('ipadOk'); if (ig) ig.onclick = () => { try { localStorage.setItem('medquest.ipadGuide', '1'); } catch { /* blocked */ } document.getElementById('ipadGuide').remove(); };
  const ask = () => { const v = document.getElementById('homeQ').value.trim(); go(v ? `#/ask/q/${encodeURIComponent(v)}` : '#/ask'); };
  document.getElementById('homeAsk').onsubmit = (e) => { e.preventDefault(); ask(); };
  document.getElementById('homeMic').onclick = () => listen((t) => { document.getElementById('homeQ').value = t; }, ask);
  tour();
}

// first open after the Harrison update: a 3-step tour pointing at the Harrison tab
function tour() {
  let step = 0;
  try { if (localStorage.getItem('medquest.tourHB')) return; } catch { return; }
  const steps = [
    ['🩺 Naya! <b>Harrison</b> tab', 'Neeche beech wala bada button — yahan apni Harrison book se kuch bhi pucho. Har jawab page number ke saath.', 'ask'],
    ['📖 Pehle book daalo', '<b>Read</b> tab → <b>Add Book Part (PDF)</b>. Book aapke device me hi rehti hai.', 'hb'],
    ['🔑 Free AI key', '⚙︎ Settings → <b>Your AI API key</b>. Bina key ke bhi Harrison aapki book ki lines dikha dega.', 'ask']
  ];
  const show = () => {
    document.getElementById('tour')?.remove();
    if (step >= steps.length) { try { localStorage.setItem('medquest.tourHB', '1'); } catch { /* blocked */ } document.querySelectorAll('#bottomnav a').forEach((a) => a.classList.remove('pulse')); return; }
    const [t, d, tab] = steps[step];
    document.querySelectorAll('#bottomnav a').forEach((a) => a.classList.toggle('pulse', a.dataset.tab === tab));
    const tabEl = document.querySelector(`#bottomnav a[data-tab="${tab}"]`).getBoundingClientRect();
    const el = document.createElement('div');
    el.id = 'tour'; el.className = 'tour';
    el.innerHTML = `<b>${t}</b><p class="small">${d}</p><div class="row"><span class="small muted">${step + 1}/3</span><span class="spacer"></span><button class="btn-sm" id="tourSkip">Skip</button><button class="btn-sm go" id="tourNext">${step === 2 ? 'Done' : 'Next'}</button></div>`;
    document.body.appendChild(el);
    el.style.setProperty('--arrow', Math.max(20, Math.min(el.offsetWidth - 20, tabEl.left + tabEl.width / 2 - el.getBoundingClientRect().left)) + 'px');
    document.getElementById('tourNext').onclick = () => { step++; show(); };
    document.getElementById('tourSkip').onclick = () => { step = 99; show(); };
  };
  show();
}

function gamesScreen() {
  render(`<h1>Choose a game</h1><div class="grid">${GAMES.map((g) => g.ready
    ? `<a class="tile" href="${g.href || `#/pick/${g.id}`}"><span class="ic">${g.ic}</span><b>${g.name}</b><span class="muted small">${g.desc}</span></a>`
    : `<div class="tile locked" aria-disabled="true"><span class="ic">${g.ic}</span><b>${g.name}</b><span class="badge">Coming · Phase ${g.phase}</span></div>`
  ).join('')}</div>`);
  import('./hb/qbank.js').then(async (qb) => {                      // live "N ready" on each card
    const tiles = [...document.querySelectorAll('.tile:not(.locked)')];
    for (const t of tiles) {
      const g = GAMES.find((x) => t.getAttribute('href') === `#/pick/${x.id}`); if (!g) continue;
      const n = (await qb.selectItems('hb:all', g.qtype || 'mcq')).length;
      if (n && document.contains(t)) t.insertAdjacentHTML('beforeend', `<span class="badge">${n} ready</span>`);
    }
  }).catch(() => {});
}

async function pickScreen(gameId, subjectId) {
  const game = GAMES.find((g) => g.id === gameId && g.ready);
  if (!game) return go('#/games');
  if (!store.setting('showSample')) return hbPicker(game);
  const idx = await getIndex();
  if (!subjectId) {
    const ready = idx.subjects.filter((s) => s.topics.some((t) => hasType(t, game)));
    const soon = idx.subjects.filter((s) => !ready.includes(s));
    const decks = await listDecks(game.qtype || 'mcq');
    render(`<h1>${game.ic} ${game.name}</h1>
      ${decks.length ? `<p class="muted">Play from</p><div class="list">
        <a href="#/play/${gameId}/all/all"><span class="ic">🎲</span><b>All questions</b><span class="spacer"></span><span class="badge">built-in + decks</span></a>
        <a href="#/play/${gameId}/deck:all/all"><span class="ic">📚</span><b>My PDF decks</b><span class="spacer"></span><span class="badge">${decks.reduce((a, d) => a + d.approved, 0)} Qs</span></a>
        ${decks.map((d) => `<a href="#/play/${gameId}/deck:${d.id}/all"><span class="ic">📄</span><b>${esc(d.name)}</b><span class="spacer"></span><span class="badge">${d.approved} Qs</span></a>`).join('')}
      </div><p class="muted">Or pick a subject</p>` : `<p class="muted">Pick a subject</p>`}
      <div class="list">
        ${decks.length ? '' : `<a href="#/play/${gameId}/all/all"><span class="ic">🎲</span><b>Mixed – all subjects</b></a>`}
        ${ready.map((s) => `<a href="#/pick/${gameId}/${s.id}"><span class="ic">${s.icon}</span><b>${esc(s.name)}</b><span class="spacer"></span><span class="badge">${s.topics.filter((t) => hasType(t, game)).length} topics</span></a>`).join('')}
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
      ${subject.topics.filter((t) => hasType(t, game)).map((t) => `<a href="#/play/${gameId}/${subject.id}/${t.id}"><span class="ic">📘</span><b>${esc(t.name)}</b></a>`).join('')}
    </div>`);
}

// does this topic have questions this game can use?
const hasType = (t, game) => !t.types ? true : (game.qtype || 'mcq') === 'mcq' ? t.types.mcq > 0 : t.types[game.qtype] > 0;

async function playScreen(gameId, subjectId = 'all', topicId = 'all', extra = '') {
  const game = GAMES.find((g) => g.id === gameId && g.ready);
  if (!game) return go('#/games');
  if (subjectId.startsWith('hb:') || !store.setting('showSample')) {
    const sel = subjectId.startsWith('hb:') ? subjectId : 'hb:all';
    const empty = await hbEmptyState(game, sel);
    if (empty) return;
    const label = `${game.name} · Harrison${topicId !== 'all' ? ' – ' + topicId : ''}`;
    store.setLastGame({ game: gameId, subject: sel, topic: topicId, label });
    return game.start({ subject: sel, topic: topicId, label: (await import('./hb/picker.js')).selLabel(game, sel, topicId), extra });
  }
  const idx = await getIndex();
  const subject = idx.subjects.find((s) => s.id === subjectId);
  const topic = subject?.topics.find((t) => t.id === topicId);
  let from = subject ? subject.name : 'Mixed';
  if (subjectId === 'deck:all') from = 'My PDF decks';
  else if (subjectId.startsWith('deck:')) from = (await listDecks(game.qtype || 'mcq')).find((d) => d.id === subjectId.slice(5))?.name || 'PDF deck';
  const label = `${game.name} · ${from}${topic ? ' – ' + topic.name : ''}`;
  store.setLastGame({ game: gameId, subject: subjectId, topic: topicId, label });
  await game.start({ subject: subjectId, topic: topicId, label, extra });
}

function settingsScreen() {
  const s = store.get().settings;
  const sw = (key, label, on) => `<label class="toggle"><span>${label}</span><span class="switch"><input type="checkbox" data-k="${key}" ${on ? 'checked' : ''}><span></span></span></label>`;
  render(`<h1>Settings</h1>
    ${sw('theme', '🌙 Dark mode', s.theme === 'dark')}
    ${sw('sound', '🔊 Sound effects', s.sound)}
    ${sw('vibration', '📳 Vibration (Android)', s.vibration)}
    ${sw('autoPrep', '⚙ Sawal apne aap banao (Harrison book se)', s.autoPrep !== false)}
    ${sw('showSample', '📚 Show non-Harrison questions (sample + other PDFs)', s.showSample)}
    <p class="muted small">OFF = every game uses only questions made from your Harrison book.</p>
    <p class="muted small">Your progress is saved only on this device.</p>
    <h2>🤖 AI key (Harrison chat + PDF questions)</h2>
    <div class="card form">
      <label>AI provider<select id="aiProv"><option value="gemini">${PROVIDERS.gemini.name}</option></select></label>
      <label>Model<select id="aiModel">${PROVIDERS.gemini.models.map((m) => `<option value="${m.id}" ${m.id === aiConfig.get().model ? 'selected' : ''}>${m.label}</option>`).join('')}</select></label>
      <div id="keyState"></div>
      <label>Your AI API key<input type="password" id="aiKeyIn" placeholder="Paste your key here" autocomplete="off" spellcheck="false"></label>
      <div class="row"><button class="btn-sm go" id="aiSave">💾 Save key</button><button class="btn-sm danger" id="aiDel">🗑 Delete key</button></div>
      <p class="muted small">Your key is saved only on this device and is sent only to Google when you ask Harrison or make AI questions. Never share it with anyone.</p>
    </div>
    <h2>🛠 For doctors</h2>
    <a class="btn secondary" href="#/admin">🛠 Admin — check, edit & add questions</a>`);
  const keyState = () => { const k = aiKey.get(); document.getElementById('keyState').innerHTML = k ? `<p class="small" style="color:var(--good)">✓ Key saved on this device (ends with …${esc(k.slice(-4))})</p>` : `<p class="small muted">No key saved yet.</p>`; };
  keyState();
  document.getElementById('aiModel').onchange = (e) => aiConfig.set({ model: e.target.value });
  document.getElementById('aiSave').onclick = () => { const v = document.getElementById('aiKeyIn').value.trim(); if (!v) return; aiKey.set(v); document.getElementById('aiKeyIn').value = ''; keyState(); };
  document.getElementById('aiDel').onclick = () => { aiKey.clear(); keyState(); };
  app.querySelectorAll('input[data-k]').forEach((el) => el.onchange = () => {
    const k = el.dataset.k;
    store.setSetting(k, k === 'theme' ? (el.checked ? 'dark' : 'light') : el.checked);
    applyTheme();
    if (k === 'autoPrep') autoprep.toggleSetting(el.checked);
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
flush();   // send any scores saved while offline
