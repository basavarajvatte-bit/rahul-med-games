// Turns pasted plain text into questions. One question per block; leave an empty line between questions.
//
//   Q: Drug of choice for absence seizures in children?      ("1." / "Q1." / no prefix also work)
//   A) Ethosuximide *                                        (A) A. a) (a) all work; a * marks the answer)
//   B) Phenytoin
//   C) Carbamazepine
//   Answer: A                                                (a letter or the answer text)
//   Explanation: ...   Ref: KD Tripathi - Antiepileptic drugs   Difficulty: 2   Tags: CNS, seizures
//
//   T/F: Atropine causes miosis.         Answer: False
//   Fill: The antidote for heparin is _____.   Answer: Protamine sulfate   Options: Vitamin K | Tranexamic acid   Accept: protamine
//   Match: Poisons and antidotes   Labels: Poison | Antidote   then one line per pair:  Opioids = Naloxone
const FIELDS = [
  ['answer', /^(answer|ans|correct)\s*[:\-]\s*/i], ['explanation', /^(explanation|exp|why|reason)\s*[:\-]\s*/i],
  ['ref', /^(ref|reference|source)\s*[:\-]\s*/i], ['difficulty', /^(difficulty|level|diff)\s*[:\-]\s*/i],
  ['tags', /^tags?\s*[:\-]\s*/i], ['accept', /^accept(ed)?\s*[:\-]\s*/i], ['choices', /^(options?|choices?|wrong)\s*[:\-]\s*/i],
  ['labels', /^labels?\s*[:\-]\s*/i]
];
const TYPE_PREFIX = [
  ['truefalse', /^(t\s*\/\s*f|true\s*\/\s*false)\s*[:\-]\s*/i], ['fillgap', /^fill(\s*the\s*gap)?\s*[:\-]\s*/i], ['match', /^match\s*[:\-]\s*/i]
];
const Q_PREFIX = /^(q(uestion)?\s*\d*\s*[:.)\-]\s*|\d{1,3}\s*[.)]\s+)/i;
const OPTION = /^\(?([a-eA-E])\s*[).:\]]\s+(.+)$/;
const PAIR = /\s(?:=|↔|->|→)\s/;
const MARK = /\s*(\*|\(correct\)|✓|✔)\s*$/i;
const isStart = (l) => Q_PREFIX.test(l) || TYPE_PREFIX.some(([, re]) => re.test(l));
const isAnswer = (l) => FIELDS[0][1].test(l);

export function splitBlocks(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim());
  const blocks = []; let cur = [];
  const push = () => { if (cur.length) blocks.push(cur); cur = []; };
  for (const l of lines) {
    if (!l) { if (cur.some(isAnswer) || cur.some((x) => PAIR.test(x))) push(); continue; }
    if (isStart(l) && cur.some((x) => isAnswer(x) || OPTION.test(x))) push();   // a new question starts after the last one's options/answer
    cur.push(l);
  }
  push();
  return blocks;
}

export function parseBlock(lines) {
  const p = { type: 'mcq', qLines: [], options: [], pairs: [], marked: -1 };
  let last = null;
  lines.forEach((raw, i) => {
    let l = raw;
    if (i === 0) {
      const t = TYPE_PREFIX.find(([, re]) => re.test(l));
      if (t) { p.type = t[0]; l = l.replace(t[1], ''); } else l = l.replace(Q_PREFIX, '');
    }
    const f = FIELDS.find(([, re]) => re.test(l));
    if (f) { p[f[0]] = l.replace(f[1], '').trim(); last = f[0]; return; }
    const m = p.type !== 'match' && l.match(OPTION);
    if (m) {
      let t = m[2].trim();
      if (MARK.test(t)) { t = t.replace(MARK, '').trim(); p.marked = p.options.length; }
      p.options.push(t); last = 'option'; return;
    }
    if (p.type === 'match' && i > 0 && PAIR.test(l)) { const [a, ...b] = l.split(PAIR); p.pairs.push([a.trim(), b.join(' ').trim()]); return; }
    if (last === 'explanation') { p.explanation += ' ' + l; return; }      // explanation can run over several lines
    p.qLines.push(l);
  });
  p.question = p.qLines.join(' ').replace(/\s+/g, ' ').trim();
  return p;
}

// Returns { q } in the app's format (no id/subject yet) or { error }
export function toQuestion(p) {
  const diff = { easy: 1, medium: 2, hard: 3 }[String(p.difficulty || '').toLowerCase()] || Math.min(3, Math.max(1, parseInt(p.difficulty, 10) || 1));
  const [book, chapter] = splitRef(p.ref || '');
  const base = { type: p.type, difficulty: diff, explanation: (p.explanation || '').trim(), reference: { book, chapter },
    tags: p.tags ? p.tags.split(/[,;]/).map((t) => t.trim()).filter(Boolean) : [], verified: false };
  if (!p.question) return { error: 'No question text found.' };

  if (p.type === 'match') {
    if (p.pairs.length < 2) return { error: 'A Match set needs at least 2 lines like "Opioids = Naloxone".' };
    const labels = (p.labels || 'Item | Match').split('|').map((s) => s.trim()).filter(Boolean);
    return { q: { ...base, question: p.question, labels: labels.length === 2 ? labels : ['Item', 'Match'], pairs: p.pairs } };
  }
  if (p.type === 'truefalse') {
    const a = String(p.answer || '').trim();
    if (!/^(t|f|true|false)$/i.test(a)) return { error: 'True/False needs "Answer: True" or "Answer: False".' };
    return { q: { ...base, question: p.question, options: ['True', 'False'], answer: /^t/i.test(a) ? 0 : 1 } };
  }
  if (p.type === 'fillgap') {
    const ans = String(p.answer || '').trim();
    if (!ans) return { error: 'Fill the gap needs "Answer: ..." (the missing word).' };
    let question = p.question;
    if (!/_{2,}/.test(question)) {                     // no blank written: blank out the answer if it appears in the line
      const i = question.toLowerCase().indexOf(ans.toLowerCase());
      if (i < 0) return { error: 'Put _____ where the missing word goes.' };
      question = question.slice(0, i) + '_____' + question.slice(i + ans.length);
    }
    question = question.replace(/_{2,}/, '_____');
    const wrong = [...p.options, ...String(p.choices || '').split('|').map((s) => s.trim())].filter((o) => o && o.toLowerCase() !== ans.toLowerCase());
    if (wrong.length < 1) return { error: 'Add wrong choices, e.g. "Options: Vitamin K | Tranexamic acid".' };
    const options = [ans, ...wrong].slice(0, 5);
    const accept = p.accept ? p.accept.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
    return { q: { ...base, question, options, answer: 0, accept } };
  }
  // MCQ
  const options = p.options;
  if (options.length < 2) return { error: 'An MCQ needs at least 2 options (A) … B) …).' };
  if (options.length > 5) return { error: 'Use at most 5 options.' };
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return { error: 'Two options are the same.' };
  let answer = p.marked;
  const a = String(p.answer || '').trim();
  if (a) {
    const letter = a.match(/^\(?([a-eA-E])\)?\.?(\s|$)/);
    answer = letter ? 'abcde'.indexOf(letter[1].toLowerCase()) : options.findIndex((o) => o.toLowerCase() === a.toLowerCase());
  }
  if (answer < 0 || answer >= options.length) return { error: 'Could not find the answer. Write "Answer: B" or put * after the right option.' };
  return { q: { ...base, question: p.question, options, answer } };
}

function splitRef(r) {
  if (!r) return ['', ''];
  const m = r.split(/\s[-–—]\s|:\s|,\s(?=ch|chapter)/i);
  return m.length > 1 ? [m[0].trim(), m.slice(1).join(' - ').trim()] : [r.trim(), ''];
}

export function parseBulk(text) {
  return splitBlocks(text).map((lines) => ({ lines, ...toQuestion(parseBlock(lines)) }));
}
