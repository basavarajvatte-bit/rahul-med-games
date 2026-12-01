// Checks and normalises generated questions (AI or offline) before they reach the Review screen.
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9%./ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const wordsOf = (s) => (String(s ?? '').match(/\S+/g) || []);
const tokens = (s) => norm(s).split(' ').filter((w) => w.length >= 3);

// Share of the quote's words found together in one stretch of the chunk (0–1)
export function quoteMatch(quote, text) {
  const q = tokens(quote), t = tokens(text);
  if (!q.length) return 0;
  const win = Math.max(q.length + 4, Math.ceil(q.length * 1.5)), need = new Map();
  for (const w of q) need.set(w, (need.get(w) || 0) + 1);
  let best = 0;
  const have = new Map();
  const score = () => { let hit = 0; for (const [w, c] of need) hit += Math.min(c, have.get(w) || 0); return hit / q.length; };
  for (let i = 0; i < t.length; i++) {
    have.set(t[i], (have.get(t[i]) || 0) + 1);
    if (i >= win) have.set(t[i - win], have.get(t[i - win]) - 1);
    if (need.has(t[i])) best = Math.max(best, score());
    if (best >= 1) break;
  }
  return best;
}

const fitsFor = (type, opts) => {
  const short = opts.length === 3 && opts.every((o) => wordsOf(o).length <= 6);
  const play = short ? ['quizblitz', 'medirunner', 'shooter', 'boss'] : ['quizblitz', 'medirunner', 'boss'];
  return { mcq: play, fillgap: ['fillgap', ...play], truefalse: ['swipe', 'quizblitz', 'medirunner'], match: ['drugmatch'],
    lab: ['labdetective', ...play], case: ['diagnose', ...play] }[type] || [];
};

// raw: one question object as described in prompts/pdf_questions.txt
// Returns { q } with the app's internal format, or { reason } if rejected.
export function validateQuestion(raw, chunk, meta) {
  const type = String(raw?.type || '').toLowerCase();
  if (!['mcq', 'truefalse', 'fillgap', 'match', 'lab', 'case'].includes(type)) return { reason: 'unknown type' };
  const question = String(raw.question || '').trim();
  if (!question) return { reason: 'empty question' };
  if (wordsOf(question).length > 25) return { reason: 'question over 25 words' };
  const quote = String(raw.source_quote || '').trim();
  if (quoteMatch(quote, chunk.text) < 0.8) return { reason: 'source_quote not found in text' };

  const base = {
    type, question, topic: String(raw.topic || chunk.heading).split(/\s+/).slice(0, 6).join(' '),
    explanation: String(raw.explanation || '').trim() || `From your notes: ${quote}`,
    source_quote: quote, page: Number(raw.page) || chunk.page,
    difficulty: [1, 2, 3].includes(Number(raw.difficulty)) ? Number(raw.difficulty) : 1
  };

  if (type === 'match') {
    const pairs = (raw.pairs || []).filter((p) => Array.isArray(p) && p.length === 2 && p[0] && p[1]).map((p) => [String(p[0]).trim(), String(p[1]).trim()]);
    if (pairs.length < 2) return { reason: 'match needs 2+ pairs' };
    return { q: { ...base, pairs, options: [], answer: -1, fits: fitsFor(type, []) } };
  }

  let options = (raw.options || []).map((o) => String(o).trim()).filter(Boolean);
  if (type === 'truefalse') options = ['True', 'False'];
  const answerText = type === 'truefalse' ? (/^t/i.test(String(raw.answer)) ? 'True' : /^f/i.test(String(raw.answer)) ? 'False' : '') : String(raw.answer || '').trim();
  if (type !== 'truefalse') {
    if (options.length !== 3) return { reason: 'needs exactly 3 options' };
    if (options.some((o) => wordsOf(o).length > 6)) return { reason: 'option over 6 words' };
  }
  if (new Set(options.map(norm)).size !== options.length) return { reason: 'duplicate options' };
  const answer = options.findIndex((o) => norm(o) === norm(answerText));
  if (answer < 0) return { reason: 'answer not in options' };

  const q = { ...base, options, answer, fits: fitsFor(type, options) };
  // optional 4-option set for Quiz Blitz
  const o4 = (raw.options4 || []).map((o) => String(o).trim()).filter(Boolean);
  const a4 = o4.findIndex((o) => norm(o) === norm(answerText));
  if (o4.length === 4 && a4 >= 0 && new Set(o4.map(norm)).size === 4) { q.options4 = o4; q.answer4 = a4; }
  return { q };
}

// Drops near-duplicates: same answer and similar question wording
export function dedupe(list, existing = []) {
  const seen = [...existing];
  const out = [];
  for (const q of list) {
    const ans = q.type === 'match' ? q.pairs.map((p) => norm(p[0])).join('|') : norm(q.options[q.answer]);
    const toks = new Set(tokens(q.question));
    const dup = seen.some((s) => s.ans === ans && jaccard(s.toks, toks) >= 0.6);
    if (!dup) { out.push(q); seen.push({ ans, toks }); }
  }
  return { kept: out, seen };
}
function jaccard(a, b) { let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i || 1); }

export const keyFor = (q) => ({ ans: q.type === 'match' ? q.pairs.map((p) => norm(p[0])).join('|') : norm(q.options[q.answer]), toks: new Set(tokens(q.question)) });

// Pulls the JSON object out of an AI reply (handles ```json fences and extra words)
export function parseJsonReply(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(t); } catch { /* try the outermost braces */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  return null;
}
