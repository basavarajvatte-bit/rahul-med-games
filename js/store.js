// Small wrapper around localStorage. All progress stays on this device.
import { review, Grade, isMastered } from './srs.js';

const KEY = 'medquest.v1';
const DEFAULTS = {
  settings: { theme: 'dark', sound: true, vibration: true, showSample: false, onlyVerified: false },
  lastGame: null,          // { game, subject, topic, label }
  history: [],             // last 50 rounds: { game, date, score, correct, total }
  life: null,              // lifetime totals { rounds, correct, total }
  playDays: [],            // 'YYYY-MM-DD' strings, for streak
  best: {},                // game -> best score
  boards: {},              // game -> top 10 local high scores
  xp: 0,
  srs: {},                 // questionId -> spaced-repetition card (Revise queue)
  qstats: {},              // questionId -> { r, w } right / wrong counts
  topics: {},              // 'Subject|Topic' -> { r, w }
  games: {},               // game -> rounds played
  revised: 0,              // revision cards answered
  badges: {}               // badgeId -> date earned
};

// ---- levels ----
export const TITLES = [[20, 'Professor', '🎓'], [10, 'Consultant', '🩺'], [5, 'Resident', '🥼'], [1, 'Intern', '📋']];
export function levelInfo(xp) {
  const level = Math.floor(Math.sqrt(xp / 50)) + 1;
  const from = 50 * (level - 1) ** 2, to = 50 * level ** 2;
  const [, title, icon] = TITLES.find(([min]) => level >= min);
  return { level, title, icon, xp, from, to, pct: Math.round(((xp - from) / (to - from)) * 100) };
}

// ---- badges ----
export const BADGES = [
  { id: 'first', ic: '👣', name: 'First Steps', desc: 'Finish your first round', test: (s) => s.life.rounds >= 1 },
  { id: 'streak3', ic: '🔥', name: 'On a Roll', desc: '3-day streak', test: (s, x) => x.streak >= 3 },
  { id: 'streak7', ic: '📆', name: 'Week Warrior', desc: '7-day streak', test: (s, x) => x.streak >= 7 },
  { id: 'streak30', ic: '🏆', name: 'Iron Will', desc: '30-day streak', test: (s, x) => x.streak >= 30 },
  { id: 'c100', ic: '💯', name: 'Century', desc: '100 correct answers', test: (s) => s.life.correct >= 100 },
  { id: 'c500', ic: '🧠', name: 'Big Brain', desc: '500 correct answers', test: (s) => s.life.correct >= 500 },
  { id: 'combo10', ic: '⚡', name: 'Unstoppable', desc: '10 right in a row', test: (s, x) => x.bestStreak >= 10 },
  { id: 'revise10', ic: '🔁', name: 'Reviser', desc: 'Answer 10 revision cards', test: (s) => s.revised >= 10 },
  { id: 'revise100', ic: '📚', name: 'Memory Master', desc: 'Answer 100 revision cards', test: (s) => s.revised >= 100 },
  { id: 'daily7', ic: '📅', name: 'Daily Habit', desc: 'Finish 7 Daily Challenges', test: (s) => Object.keys(s.daily || {}).length >= 7 },
  { id: 'boss', ic: '🐉', name: 'Boss Slayer', desc: 'Defeat a weekly boss', test: (s) => (s.bossWins || 0) >= 1 },
  { id: 'explorer', ic: '🧭', name: 'Explorer', desc: 'Play 3 different games', test: (s) => Object.keys(s.games).length >= 3 },
  { id: 'resident', ic: '🥼', name: 'Resident', desc: 'Reach level 5', test: (s) => levelInfo(s.xp).level >= 5 },
  { id: 'consultant', ic: '🩺', name: 'Consultant', desc: 'Reach level 10', test: (s) => levelInfo(s.xp).level >= 10 },
  { id: 'professor', ic: '🎓', name: 'Professor', desc: 'Reach level 20', test: (s) => levelInfo(s.xp).level >= 20 }
];

let state = load();

function load() {
  let s;
  try {
    const raw = localStorage.getItem(KEY);
    const saved = raw ? JSON.parse(raw) : {};
    s = { ...structuredClone(DEFAULTS), ...saved, settings: { ...DEFAULTS.settings, ...(saved.settings || {}) } };
  } catch { s = structuredClone(DEFAULTS); }
  // migrate Phase 1 data
  if (!s.life) s.life = { rounds: s.history.length, correct: s.history.reduce((a, h) => a + h.correct, 0), total: s.history.reduce((a, h) => a + h.total, 0) };
  if (s.wrong) { for (const id of Object.keys(s.wrong)) if (!s.srs[id]) s.srs[id] = { ...review(null, Grade.Again), due: Date.now() }; delete s.wrong; }
  return s;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ } }

function checkBadges(extra = {}) {
  const x = { streak: store.streak(), bestStreak: 0, ...extra }, got = [];
  for (const b of BADGES) if (!state.badges[b.id] && b.test(state, x)) { state.badges[b.id] = localDate(); got.push(b); }
  return got;
}
function addXp(n) {
  const before = levelInfo(state.xp).level;
  state.xp += n;
  const after = levelInfo(state.xp);
  return after.level > before ? after : null;
}

export const store = {
  get: () => state,
  setting: (k) => state.settings[k],
  setSetting(k, v) { state.settings[k] = v; save(); },
  setLastGame(g) { state.lastGame = g; save(); },
  // XP from Harrison chat (asking +2, quiz/challenge +10); max 150 chat XP per day so it can't be farmed
  bonusXp(n) {
    const today = localDate();
    if (state.chatXp?.day !== today) state.chatXp = { day: today, xp: 0 };
    const give = Math.max(0, Math.min(n, 150 - state.chatXp.xp));
    state.chatXp.xp += give;
    if (!state.playDays.includes(today)) state.playDays.push(today);
    const up = give ? addXp(give) : null;
    save();
    return up;
  },

  // items: [{ q, ok }] — every answer in the round. Returns rewards for the result screen.
  recordRound({ game, score, items, bestStreak = 0 }) {
    const today = localDate(), now = Date.now();
    const correct = items.filter((i) => i.ok).length, total = items.length;
    state.history.unshift({ game, date: new Date().toISOString(), score, correct, total });
    state.history = state.history.slice(0, 50);
    state.life.rounds++; state.life.correct += correct; state.life.total += total;
    if (!state.playDays.includes(today)) state.playDays.push(today);
    state.playDays = state.playDays.slice(-400);
    state.best[game] = Math.max(state.best[game] ?? score, score);
    state.games[game] = (state.games[game] || 0) + 1;
    for (const { q, ok } of items) {
      const st = (state.qstats[q.id] ||= { r: 0, w: 0 }); ok ? st.r++ : st.w++;
      const tk = `${q.subject}|${q.topic}`, tp = (state.topics[tk] ||= { r: 0, w: 0 }); ok ? tp.r++ : tp.w++;
      // wrong answers join the Revise queue; right answers to queued questions count as a review
      if (q.revisable === false) continue;                       // e.g. single Drug Match pairs
      if (!ok) state.srs[q.id] = review(state.srs[q.id], Grade.Again, now);
      else if (state.srs[q.id] && state.srs[q.id].due <= now) state.srs[q.id] = review(state.srs[q.id], Grade.Good, now);
    }
    const xp = total ? correct * 10 + (total - correct) * 2 + 20 : 0;
    const levelUp = addXp(xp);
    const badges = checkBadges({ bestStreak });
    save();
    return { xp, levelUp, badges, level: levelInfo(state.xp) };
  },

  // ---- Revise queue ----
  dueIds(now = Date.now()) {
    return Object.entries(state.srs).filter(([, c]) => c.due <= now).sort((a, b) => a[1].due - b[1].due).map(([id]) => id);
  },
  queueInfo(now = Date.now()) {
    const cards = Object.values(state.srs);
    const future = cards.filter((c) => c.due > now).map((c) => c.due);
    return { total: cards.length, due: cards.filter((c) => c.due <= now).length,
      mastered: cards.filter(isMastered).length, nextDue: future.length ? Math.min(...future) : null };
  },
  setCaseBest(id, score) { (state.cases ||= {})[id] = score; save(); },
  dropCards(ids) { if (!ids.length) return; for (const id of ids) delete state.srs[id]; save(); },
  reviseAnswer(q, ok) {
    state.srs[q.id] = review(state.srs[q.id], ok ? Grade.Good : Grade.Again);
    const st = (state.qstats[q.id] ||= { r: 0, w: 0 }); ok ? st.r++ : st.w++;
    state.revised++;
    const levelUp = addXp(ok ? 5 : 1);
    const today = localDate();
    if (!state.playDays.includes(today)) state.playDays.push(today);   // revising keeps the streak alive
    const badges = checkBadges();
    save();
    return { levelUp, badges, card: state.srs[q.id] };
  },

  streak() {
    const days = new Set(state.playDays);
    let d = new Date(), n = 0;
    if (!days.has(localDate(d))) d.setDate(d.getDate() - 1); // streak still alive if played yesterday
    while (days.has(localDate(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  },
  addScore(game, entry) {
    const b = (state.boards[game] ||= []);
    b.push(entry); b.sort((a, c) => c.score - a.score);
    state.boards[game] = b.slice(0, 10); save();
    return state.boards[game].indexOf(entry) + 1; // 0 = not in top 10
  },
  board: (game) => state.boards[game] || [],
  totals: () => state.life
};

export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
