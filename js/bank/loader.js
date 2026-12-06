// Question-bank loader. data/bank/index.json lists parts -> chapters -> topics; each chapter file is
// loaded on first use, parsed once (memory) and cached in IndexedDB keyed by the chapter's version,
// so the second start is instant and works in airplane mode.
import { store } from '../store.js';
import { admin, applyChanges } from '../admin/data.js';
import { formatsFor, toGame } from './adapt.js';
import { matches } from './synonyms.js';

const BASE = 'data/bank/';
const CAP = 120;                     // max questions handed to one game round
const DUE_SHARE = 0.2;               // ~20 % of a round can be due-for-revision questions

// ---------- tiny IndexedDB cache (path -> { v, data }) ----------
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    if (!('indexedDB' in self)) return reject(new Error('no idb'));
    const req = indexedDB.open('medquest-bank', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files', { keyPath: 'path' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
  });
  return dbp;
}
async function cacheGet(path) {
  try { const db = await open(); return await new Promise((res) => { const r = db.transaction('files').objectStore('files').get(path); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); }); } catch { return null; }
}
async function cachePut(path, v, data) {
  try { const db = await open(); db.transaction('files', 'readwrite').objectStore('files').put({ path, v, data }); } catch { /* cache is optional */ }
}

async function fetchJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Could not load ${path}`);
  return res.json();
}

// ---------- index ----------
let indexP = null;
export function loadIndex() {
  return indexP ||= (async () => {
    try {
      const idx = await fetchJSON(BASE + 'index.json');
      cachePut('__index__', idx.version || 0, idx);
      return normIndex(idx);
    } catch {
      const c = await cacheGet('__index__');       // offline and not cached by the service worker
      return normIndex(c?.data || { parts: [] });
    }
  })();
}
const normIndex = (i) => ({ version: i.version || 0, updated: i.updated || '', parts: i.parts || [] });

export async function planProgress() {
  try { return await fetchJSON(BASE + 'progress.json'); } catch { return { plan: [] }; }
}

// flat list of chapters with their part
export const flatChapters = (idx) => idx.parts.flatMap((p) => p.chapters.map((c) => ({ ...c, partId: p.id, partTitle: p.title })));

// ---------- chapter files ----------
const mem = new Map();
export function loadChapter(ch) {
  if (!mem.has(ch.file)) {
    mem.set(ch.file, (async () => {
      const hit = await cacheGet(ch.file);
      if (hit && hit.v === ch.v && hit.data?.items) return hit.data;
      const data = await fetchJSON(BASE + ch.file);
      cachePut(ch.file, ch.v, data);
      return data;
    })().catch((e) => { mem.delete(ch.file); throw e; }));
  }
  return mem.get(ch.file);
}

// ---------- local per-question stats, reports, session memory ----------
const STATS = 'medquest.bankstats', REPORTS = 'medquest.bankReports';
const readJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const writeJ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };
let stats = null;
const getStats = () => stats ||= readJ(STATS, {});            // id -> { s: shown, c: correct, w: wrong, l: lastSeen }
const sessionSeen = new Set();

export function recordAnswer(id, ok) {
  const st = (getStats()[id] ||= { s: 0, c: 0, w: 0, l: 0 });
  st.s++; ok ? st.c++ : st.w++; st.l = Date.now();
  sessionSeen.add(id);
  clearTimeout(recordAnswer.t); recordAnswer.t = setTimeout(() => writeJ(STATS, stats), 400);
}
export const reports = () => readJ(REPORTS, {});
export function report(id, note = '') {
  const r = reports(); r[id] = { at: new Date().toISOString(), note }; writeJ(REPORTS, r);
}
export const clearReports = () => { try { localStorage.removeItem(REPORTS); } catch { /* ignore */ } };
export const seenCount = (ids) => ids.filter((id) => getStats()[id]?.s > 0).length;

// ---------- reading ----------
function ctxOf(ch, topicId) {
  const t = ch.topics.find((x) => x.id === topicId);
  return { partTitle: ch.partTitle, chapterTitle: ch.title, topicTitle: t?.title || topicId };
}

// which chapters does a selection need?
async function chaptersFor(sel, idx) {
  const all = flatChapters(idx);
  const [, kind, ...rest] = sel.split(':'), arg = decodeURIComponent(rest.join(':'));
  if (kind === 'p') return all.filter((c) => c.partId === arg);
  if (kind === 'c') return all.filter((c) => c.id === arg);
  if (kind === 't') return all.filter((c) => c.topics.some((t) => t.id === arg));
  if (kind === 'q') { const hits = new Set(searchTopics(arg, idx).map((t) => t.id)); return all.filter((c) => c.topics.some((t) => hits.has(t.id))); }
  return all;
}

// every item of a selection (no format filter, no ordering)
export async function itemsOf(sel, { stable = false } = {}) {
  const idx = await loadIndex();
  const chs = await chaptersFor(sel, idx);
  const [, kind, ...rest] = sel.split(':'), arg = decodeURIComponent(rest.join(':'));
  const topicHits = kind === 'q' ? new Set(searchTopics(arg, idx).map((t) => t.id)) : null;
  const loaded = await Promise.all(chs.map((c) => loadChapter(c).then((d) => ({ c, d })).catch(() => null)));
  const rep = stable ? {} : reports(), onlyVer = !stable && !!store.setting('onlyVerified');
  const out = [];
  for (const l of loaded) {
    if (!l) continue;
    for (const raw of l.d.items) {
      if (kind === 't' && raw.topic !== arg) continue;
      if (topicHits && !topicHits.has(raw.topic)) continue;
      const q = applyChanges(raw);
      if (q.flagged || rep[q.id] || (onlyVer && !q.verified)) continue;       // flagged / reported questions never reach games
      out.push({ q, ctx: ctxOf(l.c, raw.topic) });
    }
  }
  return out;
}

const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// sel: bank:all | bank:p:<part> | bank:c:<chapter> | bank:t:<topic> | bank:q:<search> | bank:weak
export async function select(sel, type = 'mcq', { stable = false } = {}) {
  const fm = new Set(formatsFor(type));
  if (!fm.size) return [];
  const [, kind, ...rest] = sel.split(':');
  const weak = kind === 'weak';                                   // bank:weak  or  bank:weak:c:<chapter> (weak ones of one chapter)
  const base = weak ? (rest.length ? 'bank:' + rest.join(':') : 'bank:all') : sel;
  const every = await itemsOf(base, { stable });
  let rows = every.filter((r) => fm.has(r.q.format));
  // Medi Runner / Shooter want 3 options: top up from 4-option items (trimmed) when too few
  if (type === 'mcq3' && rows.length < 12) rows = [...rows, ...every.filter((r) => r.q.format === 'options4')];
  if (weak) {
    const srs = store.get().srs || {}, st = getStats();
    rows = rows.filter((r) => st[r.q.id]?.w > 0 || srs[r.q.id]);
  }
  if (stable) return rows.sort((a, b) => a.q.id.localeCompare(b.q.id)).map((r) => toGame(r.q, type, r.ctx));
  return rotate(rows, sel).map((r) => toGame(r.q, type, r.ctx));
}

// unseen first, then least recently seen; ~20 % due-for-revision; no repeats within a session
function rotate(rows, sel) {
  const st = getStats();
  let pool = rows.filter((r) => !sessionSeen.has(r.q.id));
  if (pool.length < Math.min(10, rows.length)) pool = rows;                 // everything seen this session: allow repeats
  const key = (r) => st[r.q.id]?.l || 0;
  const byOld = (a, b) => key(a) - key(b) || Math.random() - 0.5;
  const unseen = shuffle(pool.filter((r) => !st[r.q.id]?.s)), seen = pool.filter((r) => st[r.q.id]?.s).sort(byOld);
  const due = new Set(store.dueIds());
  const dueRows = shuffle(seen.filter((r) => due.has(r.q.id))).slice(0, Math.ceil(CAP * DUE_SHARE));
  const dueSet = new Set(dueRows.map((r) => r.q.id));
  const rest = [...unseen, ...seen.filter((r) => !dueSet.has(r.q.id))].slice(0, CAP - dueRows.length);
  if (sel.startsWith('bank:weak')) return shuffle([...dueRows, ...rest]);
  const out = rest.slice();
  for (const d of dueRows) out.splice(Math.floor(Math.random() * (out.length + 1)), 0, d);       // sprinkle due ones in
  return out;
}

// ---------- counts for pickers (from index.json only; no chapter file is loaded) ----------
export function countFor(counts = {}, type) {
  const fm = formatsFor(type);
  let n = fm.reduce((a, f) => a + (counts[f] || 0), 0);
  if (type === 'mcq3') n += counts.options4 || 0;
  return n;
}
export function sumCounts(topics) {
  const o = {};
  for (const t of topics) for (const [k, v] of Object.entries(t.counts || {})) o[k] = (o[k] || 0) + v;
  return o;
}
export const chapterCounts = (ch) => sumCounts(ch.topics);
export const partCounts = (p) => sumCounts(p.chapters.flatMap((c) => c.topics));

// topic search: title, chapter, part, plus Hinglish / abbreviation synonyms
export function searchTopics(query, idx) {
  const out = [];
  for (const p of idx.parts) for (const c of p.chapters) for (const t of c.topics) {
    if (matches(query, `${t.title} ${c.title} ${p.title} ${(t.keywords || []).join(' ')}`)) out.push({ ...t, chapterId: c.id, chapterTitle: c.title, partId: p.id, partTitle: p.title });
  }
  return out;
}

// next chapter after this one (for "chapter finished")
export function nextChapter(idx, chapterId) {
  const all = flatChapters(idx), i = all.findIndex((c) => c.id === chapterId);
  return i >= 0 ? all[i + 1] || null : null;
}

// ---------- offline: fetch every chapter file in the background ----------
export async function downloadAll(onProgress = () => {}) {
  const idx = await loadIndex(), chs = flatChapters(idx);
  let done = 0, failed = 0;
  for (const c of chs) {
    try { await loadChapter(c); } catch { failed++; }
    onProgress(++done, chs.length, failed);
    await new Promise((r) => setTimeout(r, 0));          // never block play
  }
  return { total: chs.length, failed };
}

// totals for the Settings coverage screen
export async function coverage() {
  const [idx, prog] = await Promise.all([loadIndex(), planProgress()]);
  const byTopic = new Map();
  for (const c of flatChapters(idx)) for (const t of c.topics) byTopic.set(t.id, { ...t, chapterId: c.id });
  const plan = (prog.plan || []).map((p) => {
    const t = byTopic.get(p.topic);
    const n = t ? Object.values(t.counts || {}).reduce((a, b) => a + b, 0) : 0;
    return { ...p, items: n, verified: t?.verified_count || 0 };
  });
  return { plan, updated: prog.updated || '', admin: admin.count() };
}

// ---------- cleanup of the old upload system (only when the person taps the button) ----------
export async function cleanOldBookData() {
  const done = [];
  for (const name of ['medquest-hb', 'medquest-decks']) {
    try {
      await new Promise((res) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => res(); });
      done.push(name);
    } catch { /* not present */ }
  }
  try {                                                 // the book PDFs themselves lived in the browser's private file area
    const root = await navigator.storage?.getDirectory?.();
    if (root) await root.removeEntry('hb-books', { recursive: true }).then(() => done.push('hb-books')).catch(() => {});
  } catch { /* not supported */ }
  try {
    for (const k of Object.keys(localStorage)) if (/^medquest\.(hb|tourHB)/.test(k) || k === 'medquest.hbRejects') localStorage.removeItem(k);
  } catch { /* blocked */ }
  return done;
}
