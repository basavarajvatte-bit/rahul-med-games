// Harrison Commands — topic resolution, content generation (cache → AI → offline), validation, saving decks, launching.
import { hdb } from './db.js';
import { search, goodEnough, pageLabel, tokens } from './search.js';
import { readyBooks } from './chat.js';
import { askAI, aiKey } from '../pdf/ai.js';
import { validateQuestion, quoteMatch, dedupe, parseJsonReply } from '../pdf/validate.js';
import { buildPool, offlineQuestions } from '../pdf/offline.js';
import { idb, uid } from '../idb.js';
import { ACTIONS } from './actions.js';

const MAX_CHARS = 9000;

// ---------- where the learner is (set by the reader) ----------
export const readerSpot = () => { try { return JSON.parse(sessionStorage.getItem('hb.reader') || 'null'); } catch { return null; } };
export function noteReading(bookId, n) {
  try {
    sessionStorage.setItem('hb.reader', JSON.stringify({ bookId, n }));
    const h = JSON.parse(localStorage.getItem('medquest.hbRead') || '[]').filter((x) => !(x.bookId === bookId && x.n === n));
    h.unshift({ bookId, n, t: Date.now() });
    localStorage.setItem('medquest.hbRead', JSON.stringify(h.slice(0, 30)));
  } catch { /* storage blocked */ }
}

const pageChunk = (p, bookTitle) => ({ kind: 'page', heading: (p.blocks || []).find((b) => b.type === 'heading')?.lines.join(' ') || '', text: p.clean_text || p.raw_text, bookId: p.bookId, n: p.n, printed: p.printed ?? null, ocr: !!p.ocr, title: bookTitle });

async function pagesByPrinted(books, from, to) {
  const out = [];
  for (let num = from; num <= Math.min(to, from + 11); num++) {
    let found = null;
    for (const b of books) {
      if (b.offset != null) { const p = await hdb.page(b.id, num - b.offset); if (p && p.printed === num) { found = pageChunk(p, b.title); break; } }
    }
    if (!found) for (const b of books) { const p = await hdb.page(b.id, num); if (p) { found = pageChunk(p, b.title); break; } }
    if (found) out.push(found);
  }
  return out;
}

const trim = (chunks) => { let n = 0; return chunks.filter((c) => (n += c.text.length) <= MAX_CHARS || n === c.text.length); };
const rangeOf = (chunks) => { const ps = chunks.map((c) => c.printed || c.n); return ps.length ? (Math.min(...ps) === Math.max(...ps) ? `p. ${ps[0]}` : `pp. ${Math.min(...ps)}–${Math.max(...ps)}`) : ''; };

// Returns { excerpts, label, source } or { choose: [{label, topic}] } or { missing: 'why' }
export async function resolveTopic(params) {
  const books = await readyBooks();
  if (!books.length) return { missing: 'nobook' };
  if (params.pages) {
    const ex = await pagesByPrinted(books, params.pages[0], params.pages[1]);
    if (!ex.length) return { missing: 'pages' };
    return { excerpts: trim(ex), label: params.pages[0] === params.pages[1] ? `page ${params.pages[0]}` : `pages ${params.pages[0]}–${params.pages[1]}`, source: rangeOf(ex) };
  }
  if (params.table) {
    for (const b of books) {
      const cap = (b.captions || []).find((c) => c.kind === 'table' && c.num.replace(/[–.]/, '-') === params.table);
      if (cap) { const p = await hdb.page(b.id, cap.n); return { excerpts: [pageChunk(p, b.title)], label: `Table ${cap.num}`, source: `Table ${cap.num}, ${cap.p ? 'p. ' + cap.p : 'pdf ' + cap.n}`, tableText: cap.text }; }
    }
    return { missing: 'table' };
  }
  if (params.here === 'page' || params.here === 'chapter' || params.here === 'recent') {
    const spot = readerSpot();
    if (params.here === 'recent') {
      let h = []; try { h = JSON.parse(localStorage.getItem('medquest.hbRead') || '[]').filter((x) => Date.now() - x.t < 36 * 3600e3).slice(0, 6); } catch { /* none */ }
      const ex = []; for (const x of h) { const p = await hdb.page(x.bookId, x.n); const b = books.find((y) => y.id === x.bookId); if (p && b) ex.push(pageChunk(p, b.title)); }
      return ex.length ? { excerpts: trim(ex), label: 'what you just read', source: rangeOf(ex) } : { missing: 'recent' };
    }
    if (!spot) return { missing: 'spot' };
    const b = books.find((x) => x.id === spot.bookId); if (!b) return { missing: 'spot' };
    if (params.here === 'page') { const p = await hdb.page(b.id, spot.n); return { excerpts: [pageChunk(p, b.title)], label: p.printed ? `page ${p.printed}` : `PDF page ${p.n}`, source: rangeOf([pageChunk(p, b.title)]) }; }
    const chs = (b.chapters || []).filter((c) => c.n <= spot.n).sort((x, y) => y.n - x.n);
    const start = chs[0]?.n || 1, next = (b.chapters || []).filter((c) => c.n > start).sort((x, y) => x.n - y.n)[0]?.n || b.pages + 1;
    const ex = []; for (let n = start; n < Math.min(next, start + 12); n++) { const p = await hdb.page(b.id, n); if (p) ex.push(pageChunk(p, b.title)); }
    return { excerpts: trim(ex), label: chs[0] ? `Chapter ${chs[0].num}` : 'this chapter', source: rangeOf(ex) };
  }
  let topic = params.topic;
  if (params.random || !topic) {
    const heads = books.flatMap((b) => (b.headings || []).filter((h) => h.l <= 2 && h.t.length > 4 && !/^\d+\s/.test(h.t)));
    if (!heads.length) return { missing: 'topic' };
    topic = heads[(Math.random() * heads.length) | 0].t;
  }
  const res = await search(topic, { k: 10 });
  if (!goodEnough(res, topic)) return { missing: 'notfound', topic };
  // several different places with similar scores → ask
  const groups = [];
  for (const r of res) {
    const key = (r.chunk.heading || r.chunk.title).toLowerCase();
    const g = groups.find((x) => x.key === key);
    if (g) g.items.push(r); else groups.push({ key, heading: r.chunk.heading || r.chunk.title, items: [r], score: r.score });
  }
  const far = (g1, g2) => { const a = g1.items[0].chunk, b = g2.items[0].chunk; return a.bookId !== b.bookId || Math.abs(a.n - b.n) > 5; };
  if (!params.anyMatch && !params.random && groups.length >= 2 && groups[1].score >= groups[0].score * 0.97 && groups[0].items.length < 3 && far(groups[0], groups[1])) {
    return { choose: groups.slice(0, 3).map((g) => ({ label: `${g.heading} — ${rangeOf(g.items.map((i) => i.chunk))}`, topic: `${topic} ${g.heading}`.slice(0, 80) })), topic };
  }
  const ex = trim(res.map((r) => r.chunk).filter((c, k, a) => a.findIndex((x) => x.text === c.text) === k).slice(0, 8));
  return { excerpts: ex, label: topic, source: `${groups[0].heading ? groups[0].heading + ', ' : ''}${rangeOf(ex)}`, topic };
}

// ---------- deck cache ----------
const typeOf = (action) => ACTIONS[action]?.content;
const topicKey = (label) => tokens(label).sort().join(' ');
export async function findDeck({ action, label, deckId }) {
  try {
    const decks = (await idb.all('decks')).filter((d) => d.hb);
    if (deckId) return decks.find((d) => d.id === deckId) || null;
    const want = typeOf(action), key = topicKey(label || '');
    const hits = decks.filter((d) => (!want || d.hb.type === want || (want === 'mcq' && d.hb.type === 'mcq')) && (!key || d.hb.key === key || key.split(' ').every((w) => d.hb.key.includes(w))));
    return hits.sort((a, b) => b.created.localeCompare(a.created))[0] || null;
  } catch { return null; }
}
export async function deckItems(deckId) { try { return (await idb.byDeck(deckId)).filter((q) => q.status === 'approved'); } catch { return []; } }
export async function listHbDecks() { try { return (await idb.all('decks')).filter((d) => d.hb).sort((a, b) => b.created.localeCompare(a.created)); } catch { return []; } }

// ---------- generation ----------
// ---- free-AI-limit cool-down: after a 429 stop calling the AI for 20 min, then 1 h, 3 h, 6 h if it repeats ----
const COOL_KEY = 'medquest.hbAiCool', STEPS = [20, 60, 180, 360];
const coolGet = () => { try { return JSON.parse(localStorage.getItem(COOL_KEY) || '{}'); } catch { return {}; } };
export const aiCoolingUntil = () => { const c = coolGet(); return c.until > Date.now() ? c.until : 0; };
export const aiCooling = () => aiCoolingUntil() > 0;
export function noteAiLimit() {
  const c = coolGet(), lvl = Math.min((c.lvl ?? -1) + 1, STEPS.length - 1);
  try { localStorage.setItem(COOL_KEY, JSON.stringify({ lvl, until: Date.now() + STEPS[lvl] * 60000 })); } catch { /* blocked */ }
}
export function noteAiOk() { try { localStorage.removeItem(COOL_KEY); } catch { /* blocked */ } }

const tpls = {};
async function tpl(name) { return (tpls[name] ||= await (await fetch(`prompts/actions/${name}.txt`)).text()); }
const chunksText = (ex) => ex.map((c) => `[${pageLabel(c)}]${c.heading ? ' ' + c.heading : ''}\n${c.text}`).join('\n\n---\n\n');
const numbersOk = (s, src) => (String(s).match(/\d+(?:\.\d+)?/g) || []).every((n) => src.includes(n));
const pageNum = (lab, ex) => { const m = String(lab || '').match(/(\d+)/); return m ? +m[1] : (ex[0]?.printed || ex[0]?.n); };
const labelFor = (num, ex) => { const c = ex.find((x) => (x.printed || x.n) === num) || ex[0]; return c ? pageLabel(c) : ''; };

// Makes `count` items of a content type from the excerpts. onProgress(text). Returns { items, by: 'cache'|'ai'|'offline', deckId }
export async function generate({ action, excerpts, count, difficulty = 'mixed', label, signal, noCache = false, quick = false, onProgress = () => {} }) {
  const type = typeOf(action);
  let aiError = null;
  const cached = noCache ? null : await findDeck({ action, label });
  if (cached) {
    const items = await deckItems(cached.id);
    const n = type === 'pairs' ? items.reduce((a, q) => a + (q.pairs?.length || 0), 0) : items.length;
    if (n >= count) { onProgress(`Saved deck mila: "${cached.name}"`); return { items, by: 'cache', deckId: cached.id, deckName: cached.name }; }
  }
  const src = excerpts.map((c) => c.text).join('\n').toLowerCase();
  let items = [];
  let by = 'offline';
  if (aiKey.get() && !aiCooling()) {
    by = 'ai';
    onProgress(`${excerpts.length} pages/parts mile → ${count} ${type === 'pairs' ? 'pairs' : type === 'flashcard' ? 'cards' : 'questions'} bana raha hoon…`);
    const want = Math.ceil(count * 1.3);
    const vars = { count: want, topic: label, difficulty, chunks: chunksText(excerpts), pair_type: 'matching', qtype: type === 'mcq' ? 'mcq' : type };
    let prompt;
    if (type === 'pairs') prompt = (await tpl('pairs')).replace('{count}', want).replace('{pair_type}', vars.pair_type).replace('{topic}', label).replace('{chunks}', vars.chunks);
    else if (type === 'flashcard') prompt = (await tpl('flashcard')).replace('{count}', want).replace('{topic}', label).replace('{chunks}', vars.chunks);
    else prompt = (await tpl('mcq')).replaceAll('{qtype}', vars.qtype).replace('{count}', want).replace('{topic}', label).replace('{difficulty}', difficulty).replace('{chunks}', vars.chunks);
    try { items = validateAll(type, parseJsonReply(await askAI(prompt, { signal, quick })), excerpts, src); noteAiOk(); }
    catch (e) { if (signal?.aborted) throw e; by = 'offline'; aiError = e.status || 'network'; if (e.status === 429) noteAiLimit(); onProgress(e.status === 429 ? 'AI limit khatam — book se offline bana raha hoon…' : 'AI nahi mila — book se offline bana raha hoon…'); }
  }
  if (by === 'offline' || items.length < Math.min(count, ACTIONS[action].min)) {
    const off = offlineItems(type, excerpts, count, src);
    items = dedupeItems(type, [...items, ...off]);
    if (by === 'ai' && off.length) by = 'ai+offline';
  }
  items = items.slice(0, count);
  onProgress(`${items.length} ready ✓`);
  return { items, by, aiError };
}

// ONE AI call per page-batch that returns every format together (mcq, truefalse, fillgap, pairs).
// Returns { items: {mcq, truefalse, fillgap, pairs}, by, aiError }. offline:true skips the AI.
export async function generateAll({ excerpts, label, signal, quick = true, offline = false }) {
  const src = excerpts.map((c) => c.text).join('\n').toLowerCase();
  const out = { mcq: [], truefalse: [], fillgap: [], pairs: [] };
  let by = 'offline', aiError = null;
  if (aiKey.get() && !offline && !aiCooling()) {
    by = 'ai';
    try {
      const prompt = (await (await fetch('prompts/harrison_qbank/write_all.txt')).text()).replace('{topic}', () => label).replace('{chunks}', () => chunksText(excerpts));
      const data = parseJsonReply(await askAI(prompt, { signal, quick }));
      noteAiOk();
      for (const t of ['mcq', 'truefalse', 'fillgap']) out[t] = validateAll(t, { questions: (data.questions || []).filter((q) => (q.type || 'mcq') === t) }, excerpts, src);
      out.pairs = validateAll('pairs', { pairs: data.pairs || [] }, excerpts, src);
    } catch (e) { if (signal?.aborted) throw e; by = 'offline'; aiError = e.status || 'network'; if (e.status === 429) noteAiLimit(); }
  }
  if (by === 'offline') {
    for (const [t, n] of [['mcq', 10], ['truefalse', 6], ['fillgap', 6], ['pairs', 8]]) out[t] = offlineItems(t, excerpts, n, src);
  }
  return { items: out, by, aiError };
}

function validateAll(type, data, ex, src) {
  const out = [];
  if (type === 'pairs') {
    const seenL = new Set(), seenR = new Set();
    for (const p of data?.pairs || []) {
      const l = String(p.left || '').trim(), r = String(p.right || '').trim();
      if (!l || !r || l.split(/\s+/).length > 6 || r.split(/\s+/).length > 6) continue;
      if (seenL.has(l.toLowerCase()) || seenR.has(r.toLowerCase())) continue;
      if (quoteMatch(p.source_quote || '', src) < 0.85 || !numbersOk(l + ' ' + r, src)) continue;
      seenL.add(l.toLowerCase()); seenR.add(r.toLowerCase());
      const pg = pageNum(p.printed_page, ex);
      out.push({ left: l, right: r, quote: p.source_quote, page: labelFor(pg, ex) });
    }
    return out;
  }
  if (type === 'flashcard') {
    for (const c of data?.cards || []) {
      const f = String(c.front || '').trim(), b = String(c.back || '').trim();
      if (!f || !b || quoteMatch(c.source_quote || '', src) < 0.85 || !numbersOk(b, src)) continue;
      out.push({ front: f, back: b, quote: c.source_quote, page: labelFor(pageNum(c.page, ex), ex) });
    }
    return dedupeItems(type, out);
  }
  const chunk = { text: src, heading: '', page: ex[0]?.printed || ex[0]?.n };
  for (const raw of data?.questions || []) {
    const v = validateQuestion({ ...raw, type: type === 'mcq' ? 'mcq' : type, page: pageNum(raw.page, ex) }, chunk);
    if (!v.q) continue;
    if (!numbersOk(v.q.question.replace(/_+/g, '') + ' ' + v.q.options[v.q.answer], src)) continue;
    v.q.pageLabel = labelFor(v.q.page, ex);
    out.push(v.q);
  }
  return dedupe(out).kept;
}

function dedupeItems(type, list) {
  if (type === 'pairs') { const s = new Set(), r = new Set(); return list.filter((p) => !s.has(p.left.toLowerCase()) && !r.has(p.right.toLowerCase()) && s.add(p.left.toLowerCase()) && r.add(p.right.toLowerCase())); }
  if (type === 'flashcard') { const s = new Set(); return list.filter((c) => !s.has(c.front.toLowerCase()) && s.add(c.front.toLowerCase())); }
  return dedupe(list).kept;
}

// offline (no key / AI limit): table rows → pairs, pattern questions → MCQ/TF/fill-gap, sentences → flashcards
function offlineItems(type, ex, count, src) {
  const chunks = ex.map((c) => ({ text: c.text, heading: c.heading, page: c.printed || c.n, label: pageLabel(c) }));
  if (type === 'pairs') {
    const out = [];
    for (const c of ex) {
      const rows = c.text.split('\n').filter((l) => l.includes(' | '));
      const body = rows.length ? rows : [];
      for (const row of body.slice(1)) {
        const cells = row.split(' | ').map((x) => x.trim());
        if (cells.length >= 2 && cells[0] && cells[1] && cells[0].split(' ').length <= 6 && cells[1].split(' ').length <= 6) out.push({ left: cells[0], right: cells[1], quote: row, page: pageLabel(c) });
      }
      for (const m of c.text.matchAll(/\b([A-Z][\w-]{3,}(?: [\w-]+){0,2}) is the antidote (?:for|to|of) ([\w-]+(?: [\w-]+){0,3})/g)) out.push({ left: m[2], right: m[1], quote: m[0], page: pageLabel(c) });
    }
    return dedupeItems('pairs', out).slice(0, count);
  }
  const pool = buildPool(chunks);
  const raws = [...tableQuestions(ex), ...clozeQuestions(ex), ...chunks.flatMap((ch) => offlineQuestions(ch, pool, 6).map((r) => ({ r, ch })))];
  const qs = [];
  for (const { r, ch } of raws) {
    if (type === 'flashcard') { qs.push({ front: r.type === 'truefalse' ? `True or false: ${r.question}` : r.question, back: `${r.answer} — ${r.source_quote}`, quote: r.source_quote, page: ch.label }); continue; }
    if (type !== 'mcq' && r.type !== type) continue;
    if (type === 'mcq' && r.type === 'truefalse') continue;
    const v = validateQuestion({ ...r, type: type === 'mcq' ? (r.type === 'fillgap' ? 'mcq' : r.type) : type, question: type === 'mcq' && r.type === 'fillgap' ? r.question.replace(/_{3,}/, '___') + ' (fill the blank)' : r.question }, { text: src, heading: ch.heading, page: ch.page });
    if (v.q) { v.q.pageLabel = ch.label; qs.push(v.q); }
  }
  return type === 'flashcard' ? dedupeItems('flashcard', qs).slice(0, count) : dedupe(qs).kept.slice(0, count);
}

// table rows → "Opioids: Antidote?" with other rows' cells as wrong options
function tableQuestions(ex) {
  const out = [];
  for (const c of ex) {
    const lines = c.text.split('\n'), label = pageLabel(c), ch = { heading: c.heading, page: c.printed || c.n, label };
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes(' | ')) continue;
      const block = []; while (i < lines.length && lines[i].includes(' | ')) block.push(lines[i++].split(' | ').map((x) => x.trim()));
      if (block.length < 4) continue;
      const head = block[0], rows = block.slice(1);
      for (let col = 1; col < head.length; col++) for (const r of rows) {
        const ans = r[col], wrong = shuffleA(rows.filter((x) => x !== r && x[col] && x[col] !== ans).map((x) => x[col])).slice(0, 2);
        if (!ans || wrong.length < 2 || [ans, ...wrong].some((o) => o.split(/\s+/).length > 6)) continue;
        out.push({ ch, r: { type: 'mcq', question: `${r[0]}: what is the ${head[col].replace(/\(.*?\)/g, '').trim().toLowerCase()}?`, options: shuffleA([ans, ...wrong]), answer: ans, explanation: `${r.join(' | ')}`, source_quote: r.join(' | '), page: ch.page } });
      }
    }
  }
  return out;
}
// sentence with one key medical word blanked; wrong options = other key words from the same pages
function clozeQuestions(ex) {
  const STOP = /^(patients?|because|between|without|therefore|usually|should|before|after|always|during|which|whether|within|their|these|those|other|about|first|being|there|where|while|dummy|text|chapter)$/i;
  const all = ex.map((c) => c.text).join(' ');
  const vocab = [...new Set((all.match(/\b[A-Za-z][a-z]{6,}\b/g) || []).filter((w) => !STOP.test(w)))];
  const out = [];
  for (const c of ex) {
    const ch = { heading: c.heading, page: c.printed || c.n, label: pageLabel(c) };
    const sents = c.text.replace(/\n/g, ' ').split(/(?<=[.!?])\s+/).filter((x) => x.split(/\s+/).length >= 8 && x.split(/\s+/).length <= 26 && !x.includes(' | '));
    for (const st of sents) {
      const words = (st.match(/\b[A-Za-z][a-z]{6,}\b/g) || []).filter((w) => !STOP.test(w));
      if (!words.length) continue;
      const ans = words.sort((a, b) => b.length - a.length)[0];
      const wrong = shuffleA(vocab.filter((w) => w.toLowerCase() !== ans.toLowerCase() && !st.toLowerCase().includes(w.toLowerCase()))).slice(0, 2);
      if (wrong.length < 2) continue;
      out.push({ ch, r: { type: 'mcq', question: st.replace(ans, '_____').split(/\s+/).slice(0, 25).join(' '), options: shuffleA([ans, ...wrong]), answer: ans, explanation: st, source_quote: st, page: ch.page } });
    }
  }
  return out;
}
const shuffleA = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ---------- saving a deck (replayable from Games → My decks) ----------
export async function saveDeck({ action, label, source, items, difficulty }) {
  const type = typeOf(action);
  const date = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const deck = { id: uid('deck-'), name: `${label.slice(0, 40)} — ${ACTIONS[action].title} — ${date}`, subject: 'medicine', file: 'Harrison Brain', pages: [], created: new Date().toISOString(), status: 'ready',
    hb: { key: topicKey(label), topic: label, type, action, source, difficulty } };
  let qs;
  if (type === 'pairs') {
    qs = [];
    for (let i = 0; i < items.length; i += 6) {
      const set = items.slice(i, i + 6);
      if (set.length < 2) break;
      qs.push({ type: 'match', question: `Match: ${label}`, pairs: set.map((p) => [p.left, p.right]), hbPairs: set, options: [], answer: -1, explanation: set.map((p) => `${p.left} → ${p.right} [${p.page}]`).join('; '), page: set[0].page });
    }
  } else if (type === 'flashcard') qs = items.map((c) => ({ type: 'flashcard', question: c.front, back: c.back, options: [], answer: -1, explanation: c.quote, page: c.page }));
  else qs = items.map((q) => ({ ...q, page: q.pageLabel || q.page }));
  // the same items go into the Harrison Question Bank (games read only from there)
  try {
    const { addItems, saveSet } = await import('./qbank.js');
    const ex = items._excerpts || [];
    const where = (lab) => ex.find((c) => pageLabel(c) === lab) || ex[0] || {};
    const rows = type === 'pairs'
      ? qs.filter((q) => q.hbPairs?.length >= 4).map((q) => { const c = where(q.hbPairs[0].page); return { format: 'pairs', pairs: q.hbPairs.map((p) => ({ left: p.left, right: p.right })), source_sentence: q.hbPairs.map((p) => p.quote).join(' / '), bookId: c.bookId, n: c.n, heading: c.heading }; })
      : type === 'flashcard' ? []
      : qs.map((q) => { const c = where(q.pageLabel || q.page); const o = q.options || []; return q.type === 'truefalse' ? { format: 'truefalse', statement: q.question, truth: q.answer === 0, answer: q.answer === 0 ? 'True' : 'False', source_sentence: q.source_quote, explanation: q.explanation, bookId: c.bookId, n: c.n, heading: c.heading }
        : { format: q.type === 'fillgap' ? 'fillgap' : 'options3', question: q.question, options3: o, options4: q.options4 || null, answer: o[q.answer], source_sentence: q.source_quote, explanation: q.explanation, bookId: c.bookId, n: c.n, heading: c.heading }; });
    const added = rows.filter((r) => r.bookId).length ? await addItems(rows.filter((r) => r.bookId)) : [];
    deck.hb.setKey = saveSet(added.map((r) => r.id));
  } catch { /* bank unavailable */ }
  await idb.put('decks', deck);
  await idb.put('questions', qs.map((q) => ({ ...q, id: uid('hq-'), deckId: deck.id, status: 'approved', subject: 'medicine', topic: label.slice(0, 40), tags: ['harrison'], verified: false })));
  return deck;
}

// open a full-screen game; the result screen offers "Back to Harrison"
export async function launchGame(action, deckId, ret) {
  try { sessionStorage.setItem('hb.return', JSON.stringify({ ...ret, action, deckId, t: Date.now() })); } catch { /* blocked */ }
  let setKey = null;
  try { setKey = (await idb.all('decks')).find((d) => d.id === deckId)?.hb?.setKey; } catch { /* none */ }
  location.hash = setKey ? `#/play/${ACTIONS[action].game}/hb:ids:${setKey}/all` : `#/play/${ACTIONS[action].game}/deck:${deckId}/all`;
}

export const whyMissing = (r, hing = true) => ({
  nobook: 'Doctor, pehle apni Harrison PDF upload karo (Read tab).',
  notfound: `Doctor, "${r.topic}" abhi tumhare upload kiye pages me nahi mila. Jis chapter me ye hai, wo PDF upload karo.`,
  pages: 'Doctor, ye pages tumhare upload kiye book parts me nahi mile.',
  table: 'Doctor, ye table number tumhari book me nahi mila. Table ka number dobara check karo (jaise "Table 457-2").',
  spot: 'Doctor, pehle Read tab me koi page kholo — phir "is page" / "is chapter" bolo.',
  recent: 'Doctor, pichhle din me koi page padha hua nahi mila. Read tab me padho, phir bolo.',
  topic: 'Doctor, kaunsa topic? Topic ka naam bhi likho.'
}[r.missing] || 'Doctor, ye topic nahi mila.');
