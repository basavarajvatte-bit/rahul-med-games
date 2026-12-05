// Auto-prepare manager: after a PDF is read, questions for EVERY chapter are made by themselves, one chapter after another.
// No buttons per chapter. One global Pause/Resume + a Settings toggle. Works only while the app is open (a web app cannot run closed).
import { hdb } from './db.js';
import { bookMap, bankAll, bankReset, chapterOf, retireOffline } from './qbank.js';
import { prepareChapter, prepState, saveState, restoreStates } from './prepare.js';
import { aiCooling, aiCoolingUntil } from './actrun.js';
import { aiKey } from '../pdf/ai.js';
import { runner } from './ingest.js';
import { askPersistent } from './files.js';
import { store } from '../store.js';

const PAUSE = 'medquest.hbPaused', PRIO = 'medquest.hbPrio', MIG = 'medquest.mig.printed1';
const S = { running: false, key: null, title: '', st: null, abort: null, err: null, wait: null, fails: {}, skip: new Set(), ready: 0, listeners: new Set(), started: false };
const lget = (k, d) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') ?? d; } catch { return d; } };
const lset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
const emit = () => S.listeners.forEach((f) => { try { f(); } catch { /* ui gone */ } });
const isPaused = () => !!lget(PAUSE, false);
const enabled = () => store.setting('autoPrep') !== false && !isPaused();
const playing = () => location.hash.startsWith('#/play');
const nap = (ms, signal) => new Promise((res) => { const t = setTimeout(res, ms); signal?.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true }); });

export const autoprep = {
  on(fn) { S.listeners.add(fn); return () => S.listeners.delete(fn); },
  info() {
    const st = S.st, pct = st?.batches ? Math.round(100 * (st.next ?? 0) / st.batches) : 0;
    return { running: S.running, key: S.key, title: S.title, pct, made: st?.made || 0, ready: S.ready, paused: isPaused(), enabled: store.setting('autoPrep') !== false, wait: S.wait, err: S.err, cooling: aiCoolingUntil(), hasKey: !!aiKey.get() };
  },
  line() {
    const i = autoprep.info();
    if (!i.enabled) return '⏸ Sawal apne aap banana band hai (Settings me ON karo)';
    if (i.paused) return '⏸ Roka hua hai';
    if (i.cooling && aiKey.get()) return `🕒 AI ki free limit khatam — ${new Date(i.cooling).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} ke baad apne aap chalega`;
    if (i.running && i.wait === 'game') return '⏸ Game chal raha hai — baad me chalega';
    if (i.running && i.key) return `⚙ Sawal ban rahe hain — ${i.title} · ${i.pct}%`;
    if (i.err) return `⚠ ${i.err} — thodi der me phir koshish hogi`;
    return '✅ Sawal tayyar hain — naye chapter me apne aap banenge';
  },
  kick() { if (!S.running && enabled()) loop(); },
  pause() { lset(PAUSE, true); S.abort?.abort(); emit(); },
  resume() { lset(PAUSE, false); S.fails = {}; S.skip.clear(); S.err = null; emit(); autoprep.kick(); },
  toggleSetting(on) { if (!on) S.abort?.abort(); else autoprep.kick(); emit(); },
  prioritize(key) {
    const p = lget(PRIO, []).filter((k) => k !== key); p.unshift(key); lset(PRIO, p.slice(0, 5));
    S.skip.delete(key); S.fails[key] = 0;
    if (S.key && S.key !== key) S.abort?.abort();        // progress is saved per batch, so switching loses nothing
    autoprep.kick();
  },
  startAutoPrep
};

async function refreshReady() { try { S.ready = (await bankAll()).filter((q) => q.status === 'accepted' || q.status === 'approved').length; } catch { /* none */ } }

async function needsWork(ch) {
  if (S.skip.has(ch.key)) return false;
  const st = prepState(ch.key);
  if (!st || !st.done) return true;
  if (st.by === 'offline' && aiKey.get() && !st.upgradeTried) {            // a key was added later → upgrade offline-only chapters with AI
    saveState(ch.key, { ...st, next: 0, done: false, upgrade: true, upgradeTried: true, by: 'ai' });
    return true;
  }
  return false;
}

async function pickNext() {
  const map = await bookMap(), todo = [];
  for (const c of map) if (await needsWork(c)) todo.push(c);
  if (!todo.length) return null;
  const prio = lget(PRIO, []);
  for (const k of prio) { const c = todo.find((x) => x.key === k); if (c) return c; }
  const read = lget('medquest.hbRead', [])[0];
  if (read) { const c = await chapterOf(read.bookId, read.n, map); const t = c && todo.find((x) => x.key === c.key); if (t) return t; }
  return todo[0];
}

// awaited before every batch → 'ai' | 'offline' | 'stop'
async function gate() {
  for (;;) {
    if (S.abort.signal.aborted || !enabled()) return 'stop';
    if (playing()) { S.wait = 'game'; emit(); await nap(1500, S.abort.signal); continue; }
    S.wait = null;
    if (!aiKey.get()) return 'offline';
    const zero = !(await bankAll()).some((q) => q.chKey === S.key && q.status === 'accepted');
    if (!navigator.onLine || aiCooling()) {
      if (zero) return 'offline';                                         // instant starter pack so games are playable
      S.wait = 'ai'; emit(); await nap(5000, S.abort.signal); continue;
    }
    return 'ai';
  }
}

let lastEmit = 0;
async function loop() {
  if (S.running) return;
  S.running = true; S.err = null; emit();
  try {
    for (;;) {
      if (!enabled()) break;
      const ch = await pickNext();
      if (!ch) break;
      S.key = ch.key; S.title = `${ch.num ? 'Ch ' + ch.num : ch.title}`; S.abort = new AbortController(); S.st = prepState(ch.key) || { next: 0, batches: 0, made: 0 };
      emit();
      try {
        const st = await prepareChapter(ch.key, { signal: S.abort.signal, gate, quick: true, onProgress: (x) => { S.st = x; refreshReady(); if (Date.now() - lastEmit > 800) { lastEmit = Date.now(); emit(); } } });
        if (st.done) { S.fails[ch.key] = 0; if (st.upgrade) await retireOffline(ch.key); }
      } catch (e) {
        if (S.abort.signal.aborted) continue;
        if (e.retry && e.status === 429) { S.err = null; continue; }      // cool-down is now set; the gate waits, then the SAME batch is retried
        S.fails[ch.key] = (S.fails[ch.key] || 0) + 1; S.err = String(e.message || e).slice(0, 80);
        if (S.fails[ch.key] >= 3) S.skip.add(ch.key);
        emit(); await nap(Math.min(60000, 5000 * 2 ** S.fails[ch.key]), S.abort.signal);
      }
    }
  } finally { S.running = false; S.key = null; S.abort = null; await refreshReady(); emit(); }
}

// one-time cleanup: printed page numbers < 1 (front matter) → none; chapters that were marked "progress" with 0 questions start again
async function migrate() {
  if (lget(MIG, false)) return;
  try {
    for (const b of await hdb.all('books')) await hdb.eachPage(b.id, async (p) => { if (p.printed != null && p.printed < 1) { p.printed = null; await hdb.put('pages', p); } });
    const rows = (await bankAll()).filter((q) => (q.printed_pages || []).some((x) => x < 1));
    for (const q of rows) q.printed_pages = q.printed_pages.filter((x) => x >= 1);
    if (rows.length) await hdb.put('qbank', rows);
    for (const k of Object.keys(localStorage)) if (k.startsWith('medquest.hbPrep.')) { const st = lget(k, null); if (st && !st.made) { localStorage.removeItem(k); hdb.del('meta', k).catch(() => {}); } }
    lset(MIG, true);
  } catch { /* try again next start */ }
}

export function startAutoPrep() {
  if (S.started) return; S.started = true;
  setTimeout(async () => {
    await restoreStates(); await migrate(); await refreshReady();
    askPersistent().catch(() => {});
    runner.on((s) => { if (!s.running) autoprep.kick(); });
    window.addEventListener('online', () => autoprep.kick());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoprep.kick(); });
    window.addEventListener('hashchange', () => { if (S.running) emit(); });
    setInterval(() => autoprep.kick(), 45000);
    autoprep.kick();
  }, 2000);
}
export { bankReset };
