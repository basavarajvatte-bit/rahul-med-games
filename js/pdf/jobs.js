// Runs question generation for a deck, one chunk at a time. Progress is saved after every chunk,
// so an AI run can resume if the app is closed. The chunk text is deleted when the job finishes.
import { idb, uid } from '../idb.js';
import { offlineQuestions, buildPool } from './offline.js';
import { buildPrompt, askAI, waitBetweenCalls, sleep } from './ai.js';
import { validateQuestion, dedupe, keyFor, parseJsonReply } from './validate.js';

export async function runJob(deckId, { onProgress = () => {}, signal } = {}) {
  const job = await idb.get('jobs', deckId);
  const deck = await idb.get('decks', deckId);
  if (!job || !deck) throw new Error('Nothing to resume.');
  const pool = job.mode === 'offline' ? buildPool(job.chunks) : null;
  let seen = (await idb.byDeck(deckId)).map(keyFor);
  job.log ||= []; job.made ||= 0;

  for (let i = job.next; i < job.chunks.length; i++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const chunk = job.chunks[i];
    onProgress({ i, total: job.chunks.length, chunk, made: job.made });
    let raws = [];
    if (job.mode === 'offline') raws = offlineQuestions(chunk, pool, job.n);
    else {
      const prompt = await buildPrompt(chunk, { subject: deck.subject, n: job.n });
      const waitMsg = (ms, e) => onProgress({ i, total: job.chunks.length, chunk, made: job.made, wait: ms, error: e.message });
      let parsed = parseJsonReply(await askAI(prompt, { signal, onWait: waitMsg }));
      if (!parsed?.questions) parsed = parseJsonReply(await askAI(prompt, { signal, onWait: waitMsg }));   // one retry for bad JSON
      if (!parsed?.questions) job.log.push({ page: chunk.page, heading: chunk.heading, reason: 'AI reply was not valid JSON — section skipped' });
      else raws = parsed.questions;
    }
    const valid = [];
    for (const r of raws) {
      const v = validateQuestion(r, chunk);
      if (v.q) valid.push(v.q);
      else job.log.push({ page: chunk.page, heading: chunk.heading, reason: v.reason });
    }
    const d = dedupe(valid, seen); seen = d.seen;
    const items = d.kept.map((q) => ({
      ...q, id: uid('pq-'), deckId, status: 'pending', method: job.mode,
      tags: job.mode === 'offline' ? ['auto-simple'] : ['ai'],
      subject: deck.subject, source: `pdf:${deck.file}`, verified: false
    }));
    if (items.length) await idb.put('questions', items);
    job.made += items.length;
    job.next = i + 1;
    if (job.mode !== 'offline' || i % 10 === 9 || i === job.chunks.length - 1) await idb.put('jobs', job);
    if (job.mode !== 'offline' && i < job.chunks.length - 1) await sleep(waitBetweenCalls(), signal);   // respect free limits
  }
  // finished: forget the PDF text, keep only questions + page numbers
  deck.log = job.log.slice(-200);
  deck.status = 'ready';
  await idb.put('decks', deck);
  await idb.del('jobs', deckId);
  return { made: job.made, skipped: job.log.length };
}

export async function pendingJobs() {
  const jobs = await idb.all('jobs');
  const decks = new Map((await idb.all('decks')).map((d) => [d.id, d]));
  return jobs.map((j) => ({ ...j, deck: decks.get(j.id) })).filter((j) => j.deck);
}
