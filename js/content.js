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

// subjectId may be 'all'; topicId may be 'all'
export async function getQuestions({ subject = 'all', topic = 'all', type = 'mcq' } = {}) {
  const idx = await getIndex();
  const subjects = subject === 'all' ? idx.subjects : idx.subjects.filter((s) => s.id === subject);
  const jobs = [];
  for (const s of subjects) for (const t of s.topics) if (topic === 'all' || t.id === topic) jobs.push(getTopic(s.id, t.id));
  const lists = await Promise.all(jobs);
  return lists.flat().filter((q) => !type || q.type === type);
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
