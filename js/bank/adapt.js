// Pure helpers (no browser APIs, so Node can test them): which bank formats feed which game, and
// the adapter that turns a bank item into the question object the games already understand.

// game question type -> bank formats
export const FORMATS = {
  mcq3: ['options3'],                       // Medi Runner, Answer Shooter (4-option items are trimmed to 3 if needed)
  mcq4: ['options4'],                       // Quiz Blitz
  mcq: ['options3', 'options4'],
  any: ['options4', 'options3', 'truefalse', 'fillgap', 'lab'],   // Boss, Daily, Revise, stats
  truefalse: ['truefalse'],
  fillgap: ['fillgap'],
  match: ['pairs'],
  case: ['case'],
  code: ['order'],
  lab: ['lab']
};
export const formatsFor = (type) => FORMATS[type] || [];
// formats that may be trimmed into a 3-option question
const TRIMMABLE = new Set(['options4']);

export const trim3 = (opts, answer) => {
  const wrong = opts.filter((o) => o !== answer).slice(0, 2);
  return [answer, ...wrong].sort((a, b) => opts.indexOf(a) - opts.indexOf(b));
};

// bank item -> game question. ctx = { partTitle, chapterTitle, topicTitle }
export function toGame(q, type, ctx = {}) {
  const src = (q.sources || [])[0] || {};
  const base = {
    id: q.id, bank: true, hb: true,                 // hb:true makes scoring.js record per-question stats
    subject: ctx.partTitle || q.part, subjectId: q.part, topicId: q.topic, chapterId: q.chapter,
    topic: q.topic_heading || ctx.topicTitle || q.topic,
    difficulty: q.difficulty || 1, fact_type: q.fact_type || '', confidence: q.confidence || 'high',
    explanation: String(q.explanation || '') + (q.pearl ? ` Pearl: ${q.pearl}` : ''),
    key_fact: q.key_fact || '', quote: q.quote || '', sources: q.sources || [],
    reference: { book: src.name || 'Source', chapter: q.topic_heading || '', url: src.url || '' },
    verified: !!q.verified, tag: 'Internal Medicine'
  };
  switch (q.format) {
    case 'truefalse':
      return { ...base, type: 'truefalse', question: q.statement, options: ['True', 'False'], answer: q.answer === true || q.answer === 'True' ? 0 : 1 };
    case 'pairs':
      return { ...base, type: 'match', question: q.question || `Match: ${q.topic_heading}`, labels: q.labels || ['Item', 'Match'], pairs: q.pairs.map((p) => [p.left, p.right]), options: [], answer: -1 };
    case 'fillgap': {
      const o = q.options3 || q.options4;
      return { ...base, type: 'fillgap', question: q.question, options: o, answer: o.indexOf(q.answer), accept: q.accept };
    }
    case 'lab': {
      const o = q.options4 || q.options3;
      return { ...base, type: 'lab', context: q.vignette, panel: q.panel, ecg: q.ecg, question: q.question, options: o, answer: o.indexOf(q.answer) };
    }
    case 'case':
      return { ...base, ...q.case, type: 'case', question: q.case?.title || q.topic_heading, id: q.id };
    case 'order':
      return { ...base, type: 'code', question: q.question || q.title, title: q.title, emoji: q.emoji, scene: q.scene, rhythm: q.rhythm, seconds: q.seconds, steps: q.steps };
    case 'options3':
    case 'options4':
    default: {
      let opts = q.options3 || q.options4;
      if (type === 'mcq3' && !q.options3 && TRIMMABLE.has(q.format)) opts = trim3(q.options4, q.answer);
      const out = { ...base, type: 'mcq', question: q.question, options: opts, answer: opts.indexOf(q.answer) };
      if (q.options4 && type !== 'mcq3') { out.options4 = q.options4; out.answer4 = q.options4.indexOf(q.answer); }
      return out;
    }
  }
}
