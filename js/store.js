// Small wrapper around localStorage. All progress stays on this device.
const KEY = 'medquest.v1';
const DEFAULTS = {
  settings: { theme: 'dark', sound: true, vibration: true },
  lastGame: null,          // { game, subject, topic, label }
  history: [],             // last 50 rounds: { game, date, score, correct, total }
  wrong: {},               // questionId -> { count, last } (Revise queue uses this in Phase 2)
  playDays: [],            // 'YYYY-MM-DD' strings, for streak
  best: {},                // game -> best score
  boards: {}               // game -> top 10 local high scores
};

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    const saved = raw ? JSON.parse(raw) : {};
    return { ...structuredClone(DEFAULTS), ...saved, settings: { ...DEFAULTS.settings, ...(saved.settings || {}) } };
  } catch { return structuredClone(DEFAULTS); }
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage full or blocked */ } }

export const store = {
  get: () => state,
  setting: (k) => state.settings[k],
  setSetting(k, v) { state.settings[k] = v; save(); },
  setLastGame(g) { state.lastGame = g; save(); },
  recordRound({ game, score, correct, total, wrongIds, rightIds }) {
    const today = localDate();
    state.history.unshift({ game, date: new Date().toISOString(), score, correct, total });
    state.history = state.history.slice(0, 50);
    if (!state.playDays.includes(today)) state.playDays.push(today);
    state.playDays = state.playDays.slice(-400);
    state.best[game] = Math.max(state.best[game] || 0, score);
    for (const id of wrongIds) state.wrong[id] = { count: (state.wrong[id]?.count || 0) + 1, last: today };
    for (const id of rightIds) if (state.wrong[id]) state.wrong[id].lastRight = today;
    save();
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
  totals() {
    const c = state.history.reduce((a, h) => a + h.correct, 0);
    const t = state.history.reduce((a, h) => a + h.total, 0);
    return { rounds: state.history.length, correct: c, total: t };
  }
};

export function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
