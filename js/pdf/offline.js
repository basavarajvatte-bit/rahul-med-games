// Offline question maker (no AI, free). Simple sentence patterns → fill-the-gap, true/false, 3-option MCQ.
// Output uses the same raw schema as the AI prompt, so both go through validateQuestion().
// These are marked "auto-simple" and always need a doctor's review.
const STOP = new Set(['is', 'are', 'was', 'were', 'can', 'may', 'will', 'has', 'have', 'the', 'and', 'with', 'for', 'from', 'that', 'this', 'which', 'causes', 'include', 'includes']);
const DRUG = /(mycin|micin|cillin|cycline|azole|floxacin|pril|sartan|olol|alol|dipine|statin|tidine|prazole|mab|nib|vir|caine|zepam|zolam|thiazide|semide|parin|platin|rubicin|quine|sunate|amol|oxine|azide|lukast|gliptin|glitazone|formin|pamil|tiazem|oxin)$/i;
const NUM = /\b\d+(?:\.\d+)?(?:\s?(?:to|-|–)\s?\d+(?:\.\d+)?)?(?:\/\d+)?\s?(?:%|mg|g|ml|mL|mmol\/L|mEq\/L|mmHg|days?|weeks?|months?|hours?|years?|mm|cm|kg|serotypes|petechiae)?/;
const UNIT = (s) => (s.match(/[a-z%\/]+$/i) || [''])[0].toLowerCase().replace(/s$/, '');

const PATTERNS = [
  { kind: 'fact', re: /\b((?:drug|treatment|investigation) of choice|gold standard(?: test| investigation)?|most common (?:cause|site|type|organism|presentation|complication))\s+(for|of|in)\s+(.{3,60}?)\s+(?:is|are)\s+(.{2,70}?)\s*(?:[.,;]|$)/i,
    make: (m) => ({ q: `${cap(m[1])} ${m[2]} ${m[3]} is:`, ans: m[4] }) },
  { kind: 'cause', re: /^(.{3,60}?)\s+(?:is|are)\s+(?:usually |mainly |commonly |most commonly )?caused by\s+(?:the\s+)?(.{2,70}?)\s*(?:[.,;]|$)/i,
    make: (m) => ({ q: `${cap(m[1])} is caused by:`, ans: m[2] }) },
  { kind: 'name', re: /^(.{3,60}?)\s+(?:is|are)\s+(?:also\s+)?(?:known as|called|termed)\s+(.{2,60}?)\s*(?:[.,;]|$)/i,
    make: (m) => ({ q: `${cap(m[1])} is also known as:`, ans: m[2] }) },
  { kind: 'class', re: /^([A-Z][A-Za-z0-9\-' ]{2,40}?)\s+(is|are)\s+(an?|the)\s+(.{4,160}?)\.?$/,
    make: (m) => { const head = m[4].split(/\s+(?:transmitted|caused|used|with|that|which|in|of|by|for|from|and|where|whose)\b|,/)[0];
      return { q: `${m[1]} ${m[2]} ${m[3]}:`, ans: head }; } }
];

// Latin-looking "Genus species" names (Plasmodium vivax, Aedes aegypti, Mycobacterium tuberculosis)
const isOrganism = (t) => { const m = t.match(/^([A-Z][a-z]{3,}) ([a-z]{4,})$/);
  return !!m && /(um|us|es|a|ia|o|is|ae)$/.test(m[1]) && /(i|um|us|is|ae|a|ax|ans|ensis|alis|oides|ii|es)$/.test(m[2]) && !STOP.has(m[2]); };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const nWords = (s) => (s.match(/\S+/g) || []).length;
const cleanAns = (s) => s.replace(/^(the|a|an)\s+/i, '').replace(/[.;:,]+$/, '').trim();
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function sentences(text) {
  return text.replace(/\b(e\.g|i\.e|etc|vs|Dr|approx)\./gi, '$1§').split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((s) => s.replace(/§/g, '.').trim()).filter((s) => nWords(s) >= 4);
}

function category(term) {
  if (/\d/.test(term)) return 'num:' + UNIT(term);
  if (term.split(' ').some((w) => DRUG.test(w) && w.length >= 6)) return 'drug';
  if (isOrganism(term)) return 'organism';
  return 'term';
}

// Collects candidate wrong options from the whole PDF, grouped by kind
export function buildPool(chunks) {
  const pool = new Map();
  const add = (t, kind) => {
    t = cleanAns(t); if (!t || nWords(t) > 6 || t.length < 3) return;
    const c = kind === 'class' ? 'class' : category(t);
    if (!pool.has(c)) pool.set(c, new Set());
    pool.get(c).add(t);
  };
  for (const ch of chunks) {
    for (const s of sentences(ch.text)) {
      for (const p of PATTERNS) { const m = s.match(p.re); if (m) add(p.make(m).ans, p.kind); }
      for (const w of s.match(/\b[A-Za-z][a-z]{5,}\b/g) || []) if (DRUG.test(w)) add(w.toLowerCase(), 'x');
      for (const m of s.matchAll(/\b([A-Z][a-z]{3,}) ([a-z]{4,})\b/g)) if (isOrganism(m[0])) add(m[0], 'x');
      const n = s.match(NUM); if (n && /\D/.test(n[0].trim()) && UNIT(n[0].trim())) add(n[0].trim(), 'x');
    }
  }
  return pool;
}

function distractors(answer, kind, pool, avoidText) {
  const c = kind === 'class' ? 'class' : category(answer);
  const lowAns = answer.toLowerCase(), avoid = avoidText.toLowerCase();
  let cands = [...(pool.get(c) || [])].filter((t) => {
    const l = t.toLowerCase();
    return l !== lowAns && !l.includes(lowAns) && !lowAns.includes(l) && !avoid.includes(l);
  });
  if (cands.length < 2 && c.startsWith('num:')) {                  // make up nearby numbers
    const v = parseFloat(answer); const unit = answer.replace(/^[\d.\s\-–to/]+/, '');
    if (!isNaN(v) && !/[-–]|to/.test(answer)) cands.push(...[v * 2, Math.max(1, Math.round(v / 2)), v + 5].filter((x) => x !== v).map((x) => `${x}${unit ? ' ' + unit.trim() : ''}`));
  }
  return shuffle(cands).slice(0, 2);
}

// Makes up to n raw questions for one chunk
export function offlineQuestions(chunk, pool, n = 5) {
  const out = [], used = new Set();
  const sents = sentences(chunk.text).filter((s) => nWords(s) <= 30);
  const kinds = ['mcq', 'fillgap', 'truefalse'];
  let turn = 0;
  for (const s of sents) {
    if (out.length >= n) break;
    if (used.has(s)) continue;
    const want = kinds[turn % 3];
    const item = (want === 'truefalse' ? trueFalse(s, chunk, pool) : null) || fromPattern(s, chunk, pool, want) || (want !== 'truefalse' ? trueFalse(s, chunk, pool) : null);
    if (item) { out.push(item); used.add(s); turn++; }
  }
  return out;
}

function fromPattern(s, chunk, pool, want) {
  for (const p of PATTERNS) {
    const m = s.match(p.re); if (!m) continue;
    let { q, ans } = p.make(m); ans = cleanAns(ans);
    if (!ans || nWords(ans) > 6 || nWords(q) > 25) continue;
    const wrong = distractors(ans, p.kind, pool, q);
    if (wrong.length < 2) continue;
    const options = shuffle([ans, ...wrong]);
    const base = { topic: chunk.heading, explanation: `From your notes (p.${chunk.page}): ${s}`, source_quote: s, difficulty: 1, page: chunk.page, answer: ans, options };
    if (want === 'fillgap') {
      const i = s.toLowerCase().indexOf(ans.toLowerCase());
      const cloze = i >= 0 ? s.slice(0, i) + '_____' + s.slice(i + ans.length) : null;
      if (cloze && nWords(cloze) <= 25) return { ...base, type: 'fillgap', question: cloze };
    }
    return { ...base, type: 'mcq', question: q };
  }
  return null;
}

function trueFalse(s, chunk, pool) {
  if (nWords(s) > 25) return null;
  const base = { type: 'truefalse', topic: chunk.heading, source_quote: s, difficulty: 1, page: chunk.page, options: ['True', 'False'] };
  if (Math.random() < 0.5) {                                   // make a false version by swapping a term
    for (const [c, set] of pool) {
      for (const t of set) {
        const i = s.toLowerCase().indexOf(t.toLowerCase());
        if (i < 0) continue;
        const swap = shuffle([...set].filter((x) => x.toLowerCase() !== t.toLowerCase() && !s.toLowerCase().includes(x.toLowerCase())))[0];
        if (!swap || c === 'class') continue;
        return { ...base, question: s.slice(0, i) + swap + s.slice(i + t.length), answer: 'False', explanation: `False. Your notes (p.${chunk.page}) say: ${s}` };
      }
    }
  }
  const hasFact = [...pool.values()].some((set) => [...set].some((t) => s.toLowerCase().includes(t.toLowerCase())));
  if (!hasFact) return null;
  return { ...base, question: s, answer: 'True', explanation: `True — stated in your notes (p.${chunk.page}).` };
}
