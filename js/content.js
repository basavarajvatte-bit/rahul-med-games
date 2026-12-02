// Loads the JSON content system: data/index.json lists subjects -> topics -> file.
let indexCache = null;
const topicCache = new Map();

export async function getIndex() {
  if (!indexCache) indexCache = await fetchJSON('data/index.json');
  return indexCache;
}

export async function getTopic(subjectId, topicId) {
  const idx = await getIndex();
  const subject = idx.subjects.find((s) => s.id === subjectId);
  const topic = subject?.topics.find((t) => t.id === topicId);
  if (!topic) return [];
  if (!topicCache.has(topic.file)) {
    const data = await fetchJSON(`data/${topic.file}`);
    topicCache.set(topic.file, data.questions || []);
  }
  return topicCache.get(topic.file);
}

// subjectId may be 'all', 'deck:all' (all PDF decks) or 'deck:<id>'; topicId may be 'all'.
// 'all' = built-in questions + approved questions from the student's PDF decks.
export async function getQuestions({ subject = 'all', topic = 'all', type = 'mcq' } = {}) {
  if (subject.startsWith('deck:')) return deckQuestions(subject.slice(5), type);
  const extra = subject === 'all' && topic === 'all' ? await deckQuestions('all', type) : [];
  return [...await builtIn({ subject, topic, type }), ...extra];
}

async function builtIn({ subject, topic, type }) {
  const idx = await getIndex();
  const subjects = subject === 'all' ? idx.subjects : idx.subjects.filter((s) => s.id === subject);
  const jobs = [];
  for (const s of subjects) for (const t of s.topics) if (topic === 'all' || t.id === topic) jobs.push(getTopic(s.id, t.id));
  const lists = await Promise.all(jobs);
  return lists.flat().filter((q) => !type || type === 'any' || q.type === type);   // 'any' = every type
}

// Approved PDF-deck questions in the game format. Only types with answer options can be played as MCQs.
export async function deckQuestions(deckId = 'all', type = 'mcq') {
  try {
    const { idb } = await import('./idb.js');
    const decks = new Map((await idb.all('decks')).map((d) => [d.id, d]));
    const qs = deckId === 'all' ? await idb.all('questions') : await idb.byDeck(deckId);
    return qs.filter((q) => q.status === 'approved' && decks.has(q.deckId))
      .filter((q) => type === 'mcq' || type === 'any' ? q.options?.length >= 2 && q.answer >= 0 : q.type === type)
      .map((q) => ({ ...q, kind: q.type, type: type === 'mcq' ? 'mcq' : q.type, verified: false,
        reference: { book: `My deck: ${decks.get(q.deckId).name}`, chapter: `page ${q.page}` } }));
  } catch { return []; }   // IndexedDB unavailable
}

// Decks that have approved questions playable in a game of this question type
export async function listDecks(type = 'mcq') {
  try {
    const { idb } = await import('./idb.js');
    const decks = await idb.all('decks'), qs = await idb.all('questions');
    const playable = (q) => type === 'mcq' ? q.options?.length >= 2 : type === 'case' || type === 'code' ? !!q.steps : q.type === type;
    return decks.map((d) => ({ ...d, approved: qs.filter((q) => q.deckId === d.id && q.status === 'approved' && playable(q)).length }))
      .filter((d) => d.approved).sort((a, b) => b.created.localeCompare(a.created));
  } catch { return []; }
}

async function fetchJSON(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Could not load ${path}`);
  return res.json();
}

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
