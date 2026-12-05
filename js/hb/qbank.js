// Harrison Question Bank — every playable question comes from the uploaded Harrison pages.
// Chapter, heading path and printed page are attached here by CODE from the page metadata, never by the AI.
import { hdb, hash } from './db.js';
import { store } from '../store.js';

// ---------- in-memory copy of the bank (loaded once, updated in place) ----------
let cache = null;
export async function bankAll() { return (cache ||= await hdb.all('qbank')); }
export const bankReset = () => { cache = null; };

// ---------- Book Map: chapters of the uploaded book parts ----------
export async function bookMap() {
  const books = (await hdb.all('books')).filter((b) => b.status === 'ready');
  const out = [];
  for (const b of books.sort((x, y) => (x.part || 0) - (y.part || 0) || (x.offset ?? 0) - (y.offset ?? 0))) {
    const chs = (b.chapters || []).slice().sort((x, y) => x.n - y.n);
    if (!chs.length) chs.push({ num: b.chapter || null, title: b.title, n: 1 });
    chs.forEach((c, k) => {
      const from = k === 0 ? Math.min(c.n, 1) || 1 : c.n, to = (chs[k + 1]?.n || b.pages + 1) - 1;
      const pr = (n) => (b.offset != null && n + b.offset >= 1 ? n + b.offset : null);
      out.push({ key: `${b.id}:${c.num ?? 'x' + k}`, bookId: b.id, part: b.part || null, num: c.num, title: cleanTitle(c.title, c.num), from, to, printedFrom: pr(from) != null && pr(to) != null ? pr(from) : null, printedTo: pr(from) != null && pr(to) != null ? pr(to) : null, bookTitle: b.title });
    });
  }
  return out;
}
const cleanTitle = (t, num) => String(t || '').replace(new RegExp(`^(chapter\\s+)?${num}\\s*[:.\\-–]?\\s*`, 'i'), '').trim() || `Chapter ${num}`;

export async function chapterOf(bookId, n, map) {
  map ||= await bookMap();
  return map.filter((c) => c.bookId === bookId && c.from <= n && n <= c.to).pop() || map.find((c) => c.bookId === bookId) || null;
}

// ---------- quality filter (Part 5/7, code part) ----------
const BANNED = /\b(according to (the|this) (text|passage|book|chapter)|this chapter|the author|in this (text|passage|section)|which page|what does the (text|author)|figure \d|fig\. ?\d|references?)\b/i;
const NEGATIVE = /\b(except|not true|incorrect|false statement|least likely)\b/i;
const NOTA = /\b(all|none) of the above\b/i;
export function qualityProblems(item) {
  const txt = [item.question, item.statement, ...(item.options3 || []), ...(item.options4 || [])].filter(Boolean).join(' ');
  const p = [];
  if (BANNED.test(txt) || (item.format !== 'table' && /\b(table|page)\s*\d/i.test(txt))) p.push('about the text itself');
  if (NOTA.test(txt)) p.push('all/none of the above');
  const opts = item.options4 || item.options3 || [];
  if (opts.length && new Set(opts.map((o) => o.toLowerCase().trim())).size !== opts.length) p.push('duplicate options');
  if (opts.length >= 3) { const L = opts.map((o) => o.length), ans = opts.indexOf(item.answer); if (ans >= 0 && L[ans] > 2.2 * Math.max(...L.filter((_, k) => k !== ans)) && L[ans] > 25) p.push('answer much longer than others'); }
  return p;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2);
function similar(a, b) { const A = new Set(norm(a)), B = new Set(norm(b)); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.max(A.size, B.size); }

// ---------- adding ----------
const LOG_KEY = 'medquest.hbRejects';
export function logReject(reason, item) {
  try {
    const l = JSON.parse(localStorage.getItem(LOG_KEY) || '{"counts":{},"recent":[]}');
    l.counts[reason] = (l.counts[reason] || 0) + 1;
    l.recent.unshift({ reason, q: String(item?.question || item?.statement || item?.left || '').slice(0, 120), t: Date.now() });
    l.recent = l.recent.slice(0, 60);
    localStorage.setItem(LOG_KEY, JSON.stringify(l));
  } catch { /* storage full */ }
}
export const rejectLog = () => { try { return JSON.parse(localStorage.getItem(LOG_KEY) || '{"counts":{},"recent":[]}'); } catch { return { counts: {}, recent: [] }; } };

// items: [{ format, question, options3, options4, answer, statement, pairs, explanation, source_sentence, bookId, n (pdf page), heading, fact_type, difficulty, generated_by }]
export async function addItems(items, { model = '' } = {}) {
  const map = await bookMap();
  const existing = await bankAll();
  const added = [];
  for (const it of items) {
    const ch = await chapterOf(it.bookId, it.n, map);
    const page = await hdb.page(it.bookId, it.n);
    const probs = qualityProblems(it);
    if (probs.length) { logReject(probs[0], it); continue; }
    const text = it.question || it.statement || (it.pairs || []).map((p) => p.left + ' ' + p.right).join(' ');
    const dup = [...existing, ...added].find((x) => x.format === it.format && x.chKey === ch?.key && similar(x.question || x.statement || (x.pairs || []).map((p) => p.left + ' ' + p.right).join(' '), text) > 0.85);
    if (dup) { logReject('near-duplicate', it); continue; }
    const row = {
      id: 'hb-' + hash(`${it.format}|${text}|${it.answer || ''}`) + '-' + Date.now().toString(36).slice(-4),
      source: 'harrison21e', bookId: it.bookId, part_no: ch?.part ?? null, chapter_no: ch?.num ?? null, chapter_title: ch?.title || '', chKey: ch?.key || `${it.bookId}:x`,
      heading_path: [ch?.title, it.heading && !String(it.heading).toLowerCase().includes(String(ch?.title || '').toLowerCase().slice(0, 20)) ? it.heading : null].filter(Boolean).join(' › '), printed_pages: [page?.printed ?? null].filter((x) => x != null), pdf_page: it.n,
      format: it.format, topic_heading: shortHeading(it.heading || ch?.title || ''), question: it.question || '', options3: it.options3 || null, options4: it.options4 || null,
      answer: it.answer ?? null, statement: it.statement || null, truth: it.truth ?? null, pairs: it.pairs || null, explanation: it.explanation || '', pearl: it.pearl || '',
      source_sentence: it.source_sentence || '', difficulty: it.difficulty || 1, fact_type: it.fact_type || '', importance: it.importance || 2,
      generated_by: it.generated_by || 'ai', model_used: model, created_at: new Date().toISOString(), status: 'accepted', stats: { shown: 0, correct: 0, wrong: 0 }
    };
    added.push(row);
  }
  if (added.length) { await hdb.put('qbank', added); (await bankAll()).push(...added); }
  return added;
}
const shortHeading = (h) => String(h).replace(/\s+\d+$/, '').split(/\s+/).slice(0, 6).join(' ');

// ---------- reading ----------
export const showSample = () => !!store.setting('showSample');
const live = (q) => q.status === 'accepted' || q.status === 'approved';

export async function counts() {
  const all = (await bankAll()).filter(live);
  const by = new Map();
  for (const q of all) { const c = by.get(q.chKey) || { total: 0, formats: {} }; c.total++; c.formats[q.format] = (c.formats[q.format] || 0) + 1; by.set(q.chKey, c); }
  return { total: all.length, by };
}

// which bank formats feed which game question type
const FORMATS = { mcq: ['options3', 'options4'], any: ['options3', 'options4', 'truefalse', 'fillgap'], truefalse: ['truefalse'], fillgap: ['fillgap'], match: ['pairs'] };
export const formatsFor = (type) => FORMATS[type] || [];

// sel: hb:all | hb:ch:<chKey> | hb:q:<topic> | hb:pg:<from>-<to> | hb:read | hb:weak | hb:ids:<setKey>
export async function selectItems(sel, type = 'mcq') {
  const fm = formatsFor(type);
  if (!fm.length) return [];
  let all = (await bankAll()).filter((q) => live(q) && fm.includes(q.format));
  const [, kind, ...rest] = sel.split(':');
  const arg = rest.join(':');
  if (kind === 'ch') all = all.filter((q) => q.chKey === arg);
  else if (kind === 'pg') { const [a, b] = arg.split('-').map(Number); all = all.filter((q) => q.printed_pages.some((p) => p >= a && p <= (b || a))); }
  else if (kind === 'ids') { let ids = []; try { ids = JSON.parse(localStorage.getItem('medquest.hbSet.' + arg) || '[]'); } catch { /* none */ } const s = new Set(ids); all = all.filter((q) => s.has(q.id)); }
  else if (kind === 'read') {
    let h = []; try { h = JSON.parse(localStorage.getItem('medquest.hbRead') || '[]'); } catch { /* none */ }
    const pages = new Set(h.map((x) => x.bookId + ':' + x.n));
    const chs = new Set((await Promise.all(h.map((x) => chapterOf(x.bookId, x.n)))).filter(Boolean).map((c) => c.key));
    const near = all.filter((q) => pages.has(q.bookId + ':' + q.pdf_page));
    all = near.length >= 10 ? near : all.filter((q) => chs.has(q.chKey));
  } else if (kind === 'weak') {
    const srs = store.get().srs || {};
    all = all.filter((q) => q.stats?.wrong > 0 || srs[q.id]);
  } else if (kind === 'q') {
    const { search } = await import('./search.js');
    const hits = await search(decodeURIComponent(arg), { k: 12 });
    const pages = new Set(hits.map((r) => r.chunk.bookId + ':' + r.chunk.n));
    const map = await bookMap();
    const chs = new Set((await Promise.all(hits.slice(0, 3).map((r) => chapterOf(r.chunk.bookId, r.chunk.n, map)))).filter(Boolean).map((c) => c.key));
    const exact = all.filter((q) => pages.has(q.bookId + ':' + q.pdf_page));
    all = exact.length >= 8 ? exact : all.filter((q) => chs.has(q.chKey));
  }
  if (all.length > 80 && kind !== 'ids') {                       // rotate: never-seen first, then least recently seen
    all = all.map((q) => [q, q.stats?.last || 0, Math.random()]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).slice(0, 80).map((x) => x[0]);
  }
  return all.map((q) => toGame(q, type));
}

// a bank row → the question object the games already understand
export function toGame(q, type) {
  const ref = { book: 'Harrison 21e', chapter: `${q.chapter_no ? 'Ch ' + q.chapter_no + ' ' : ''}${q.chapter_title}${q.printed_pages[0] ? ', p. ' + q.printed_pages[0] : ''}` };
  const base = { id: q.id, hb: true, bookId: q.bookId, pdf_page: q.pdf_page, page: q.printed_pages[0] ?? q.pdf_page, topic: q.topic_heading, chapter_no: q.chapter_no, source_sentence: q.source_sentence,
    explanation: q.explanation + (q.pearl ? ` Pearl: ${q.pearl}` : ''), reference: ref, verified: q.status === 'approved', subjectId: 'harrison', topicId: q.chKey, tag: `Harrison${q.chapter_no ? ' Ch ' + q.chapter_no : ''}` };
  if (q.format === 'pairs') return { ...base, type: 'match', question: `Match: ${q.topic_heading}`, pairs: q.pairs.map((p) => [p.left, p.right]), options: [], answer: -1 };
  if (q.format === 'truefalse') return { ...base, type: 'truefalse', question: q.statement || q.question, options: ['True', 'False'], answer: q.truth === false || q.answer === 'False' ? 1 : 0 };
  const o3 = q.options3 || q.options4?.slice(0, 3), o4 = q.options4 || q.options3;
  const a3 = o3.indexOf(q.answer), a4 = o4.indexOf(q.answer);
  if (q.format === 'fillgap') return { ...base, type: 'fillgap', question: q.question, options: o3, answer: a3 };
  return { ...base, type: 'mcq', question: q.question, options: type === 'mcq' && q.format === 'options4' && !q.options3 ? o4 : o3, answer: type === 'mcq' && q.format === 'options4' && !q.options3 ? a4 : a3, options4: o4.length === 4 ? o4 : null, answer4: o4.length === 4 ? a4 : null };
}

// remember a set of ids (used by chat commands to launch exactly what was just made)
export function saveSet(ids) { const k = Date.now().toString(36); try { localStorage.setItem('medquest.hbSet.' + k, JSON.stringify(ids)); } catch { /* full */ } return k; }

export async function report(id) { const q = (await bankAll()).find((x) => x.id === id); if (q) { q.status = 'reported'; await hdb.put('qbank', q); } }
export async function recordAnswer(id, ok) {
  if (!String(id).startsWith('hb-')) return;
  const q = (await bankAll()).find((x) => x.id === id); if (!q) return;
  q.stats ||= { shown: 0, correct: 0, wrong: 0 }; q.stats.last = Date.now(); q.stats.shown++; ok ? q.stats.correct++ : q.stats.wrong++;
  await hdb.put('qbank', q);
}

// AI questions replace the weaker offline ones of a chapter (kept for history, hidden from play)
export async function retireOffline(chKey) {
  const all = await bankAll();
  const ai = all.filter((q) => q.chKey === chKey && live(q) && q.generated_by !== 'offline').length;
  if (ai < 10) return 0;
  const old = all.filter((q) => q.chKey === chKey && live(q) && q.generated_by === 'offline');
  old.forEach((q) => { q.status = 'retired'; });
  if (old.length) await hdb.put('qbank', old);
  return old.length;
}
