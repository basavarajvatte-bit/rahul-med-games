// Loads the JSON content system: data/index.json lists subjects -> topics -> file.
// Admin changes made on this device (js/admin/data.js) are merged in: edits, verified flags, flags, added questions.
import { admin, applyChanges } from './admin/data.js';
import { store } from './store.js';

let baseIndex = null;
const topicCache = new Map();

async function loadBaseIndex() {
  if (!baseIndex) baseIndex = await fetchJSON('data/index.json');
  return baseIndex;
}

// Index with admin-added topics/questions counted in
export async function getIndex() {
  const base = await loadBaseIndex();
  const added = admin.get().added;
  if (!added.length) return base;
  const idx = { ...base, subjects: base.subjects.map((s) => ({ ...s, topics: s.topics.map((t) => ({ ...t, types: { ...(t.types || {}) } })) })) };
  for (const q of added) {
    const s = idx.subjects.find((x) => x.id === q.subjectId);
    if (!s) continue;
    let t = s.topics.find((x) => x.id === q.topicId);
    if (!t) { t = { id: q.topicId, name: q.topic, file: null, count: 0, types: {}, admin: true }; s.topics.push(t); }
    t.count = (t.count || 0) + 1;
    t.types[q.type] = (t.types[q.type] || 0) + 1;
  }
  return idx;
}

export async function getTopic(subjectId, topicId, { includeFlagged = false } = {}) {
  const idx = await getIndex();
  const subject = idx.subjects.find((s) => s.id === subjectId);
  const topic = subject?.topics.find((t) => t.id === topicId);
  if (!topic) return [];
  let base = [];
  if (topic.file) {
    if (!topicCache.has(topic.file)) {
      const data = await fetchJSON(`data/${topic.file}`);
      topicCache.set(topic.file, data.questions || []);
    }
    base = topicCache.get(topic.file);
  }
  const added = admin.get().added.filter((q) => q.subjectId === subjectId && q.topicId === topicId);
  const list = [...base, ...added].map(applyChanges).map((q) => ({ ...q, source: 'sample' }));
  return includeFlagged ? list : list.filter((q) => !q.flagged);      // flagged-wrong questions never reach games
}

// subjectId may be 'all', 'deck:all' (all PDF decks) or 'deck:<id>'; topicId may be 'all'.
// 'all' = built-in questions + approved questions from the student's PDF decks.
// Harrison-only rule: unless Settings → "Show non-Harrison questions" is ON, every game gets ONLY Harrison Question Bank items.
export async function getQuestions({ subject = 'all', topic = 'all', type = 'mcq' } = {}) {
  const qb = await import('./hb/qbank.js');
  if (subject.startsWith('hb:')) return withSamples(await qb.selectItems(subject, type), type);
  if (!store.setting('showSample')) return subject.startsWith('deck:') ? [] : withSamples(await qb.selectItems('hb:all', type), type);
  if (subject.startsWith('deck:')) return deckQuestions(subject.slice(5), type);
  const extra = subject === 'all' && topic === 'all' ? await deckQuestions('all', type) : [];
  return [...await getBuiltIn({ subject, topic, type }), ...extra];
}

// Instant play: while the Harrison bank is still small (or this game has no Harrison format yet), top up with built-in samples
// so a game always starts at once. Harrison questions always come first.
const TOPUP = 15;
export async function sampleCount(type = 'mcq') { try { return (await getBuiltIn({ type })).length; } catch { return 0; } }
async function withSamples(hb, type) {
  if (hb.length >= TOPUP) return hb;
  try { return [...hb, ...shuffle(await getBuiltIn({ type })).slice(0, TOPUP - hb.length)]; } catch { return hb; }
}

// Built-in (+ admin-added) questions only. Admin screens use includeFlagged.
export async function getBuiltIn({ subject = 'all', topic = 'all', type = 'any', includeFlagged = false } = {}) {
  const idx = await getIndex();
  const subjects = subject === 'all' ? idx.subjects : idx.subjects.filter((s) => s.id === subject);
  const jobs = [];
  for (const s of subjects) for (const t of s.topics) if (topic === 'all' || t.id === topic) jobs.push(getTopic(s.id, t.id, { includeFlagged }).then((l) => l.map((q) => ({ ...q, subjectId: s.id, topicId: t.id }))));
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
