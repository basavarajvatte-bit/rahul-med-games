// Questions for the games.
// Bank-only rule: games read ONLY from data/bank (js/bank/loader.js). The old sample questions in data/<subject>/…
// are included only when Settings → "Show old sample questions" is ON (and Label It always uses its own drawn diagrams).
// Admin changes made on this device (js/admin/data.js) are merged in: edits, verified flags, flags, added questions.
import { admin, applyChanges } from './admin/data.js';
import { store } from './store.js';
import * as bank from './bank/loader.js';

let baseIndex = null;
const topicCache = new Map();
const SAMPLE_TYPE = { mcq3: 'mcq', mcq4: 'mcq' };

async function loadBaseIndex() {
  if (!baseIndex) baseIndex = await fetchJSON('data/index.json');
  return baseIndex;
}

// Index of the OLD sample questions, with admin-added topics/questions counted in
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

// subject: 'bank:…' (see js/bank/loader.js select), 'all', or an old sample subject id.  topic: sample topic id or 'all'.
// type: mcq3 | mcq4 | mcq | any | truefalse | fillgap | match | case | code | lab | label
// stable: ignore this device's local filters (reports, verified-only) — used for shared challenges / the Daily set.
export async function getQuestions({ subject = 'all', topic = 'all', type = 'mcq', stable = false } = {}) {
  if (type === 'label') return getBuiltIn({ subject: 'all', topic: 'all', type: 'label' });      // our own drawn diagrams
  const showSample = !!store.setting('showSample');
  const sType = SAMPLE_TYPE[type] || type;
  if (subject.startsWith('bank:')) {
    const list = await bank.select(subject, type, { stable });
    return subject === 'bank:all' && showSample && !stable ? [...list, ...await getBuiltIn({ type: sType })] : list;
  }
  if (subject === 'all') {
    const list = await bank.select('bank:all', type, { stable });
    return showSample && !stable ? [...list, ...await getBuiltIn({ type: sType })] : list;
  }
  return showSample ? getBuiltIn({ subject, topic, type: sType }) : bank.select('bank:all', type, { stable });
}

// Old sample (+ admin-added) questions only. Admin screens use includeFlagged.
export async function getBuiltIn({ subject = 'all', topic = 'all', type = 'any', includeFlagged = false } = {}) {
  const idx = await getIndex();
  const subjects = subject === 'all' ? idx.subjects : idx.subjects.filter((s) => s.id === subject);
  const jobs = [];
  for (const s of subjects) for (const t of s.topics) if (topic === 'all' || t.id === topic) jobs.push(getTopic(s.id, t.id, { includeFlagged }).then((l) => l.map((q) => ({ ...q, subjectId: s.id, topicId: t.id }))));
  const lists = await Promise.all(jobs);
  return lists.flat().filter((q) => !type || type === 'any' || q.type === type);   // 'any' = every type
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
