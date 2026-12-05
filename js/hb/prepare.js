// "Prepare questions" for one chapter: pages → ONE AI call per 3-page batch (or offline) → quality checks → Harrison Question Bank.
// Resumable: the next page-batch is remembered (localStorage + a copy in IndexedDB), so closing the app never repeats finished work.
// Called by the auto-prepare manager (autoprep.js) and by Harrison chat commands.
import { hdb } from './db.js';
import { bookMap, addItems } from './qbank.js';
import { generateAll, aiCooling } from './actrun.js';
import { pageLabel } from './search.js';
import { aiConfig, aiKey, waitBetweenCalls, sleep } from '../pdf/ai.js';

const PAGES_PER_BATCH = 3;
const stateKey = (k) => 'medquest.hbPrep.' + k;
export const prepState = (k) => { try { return JSON.parse(localStorage.getItem(stateKey(k)) || 'null'); } catch { return null; } };
export function saveState(k, s) {
  try { localStorage.setItem(stateKey(k), JSON.stringify(s)); } catch { /* full */ }
  hdb.put('meta', { k: stateKey(k), v: s }).catch(() => {});            // mirror: a localStorage wipe must not restart everything
}
export async function restoreStates() {                                   // copy IndexedDB mirror back when localStorage lost it
  try { for (const m of await hdb.all('meta')) if (m.k.startsWith('medquest.hbPrep.') && !localStorage.getItem(m.k)) localStorage.setItem(m.k, JSON.stringify(m.v)); } catch { /* none */ }
}

async function batchExcerpts(ch, b) {
  const out = [];
  for (let n = ch.from + b * PAGES_PER_BATCH; n <= Math.min(ch.to, ch.from + (b + 1) * PAGES_PER_BATCH - 1); n++) {
    const p = await hdb.page(ch.bookId, n);
    if (!p) continue;
    const head = (p.blocks || []).filter((x) => x.type === 'heading').map((x) => x.lines.join(' '));
    const text = p.clean_text || p.raw_text;
    if (text && text.trim().length > 60) out.push({ kind: 'page', heading: head[0] || ch.title, text, bookId: p.bookId, n: p.n, printed: p.printed ?? null, ocr: !!p.ocr });
  }
  return out;
}

const pageOf = (ex, page, label) => ex.find((c) => (label && pageLabel(c) === label) || (c.printed || c.n) === page) || ex[0];

function toRows(g, ex, ch, by) {
  const items = [];
  for (const kind of ['mcq', 'truefalse', 'fillgap']) {
    for (const q of g.items[kind]) {
      const c = pageOf(ex, q.page, q.pageLabel);
      const common = { source_sentence: q.source_quote, explanation: q.explanation, bookId: c.bookId, n: c.n, heading: q.topic && q.topic !== ch.title ? q.topic : c.heading, difficulty: q.difficulty, generated_by: by };
      if (kind === 'truefalse') items.push({ ...common, format: 'truefalse', statement: q.question, truth: q.answer === 0, answer: q.answer === 0 ? 'True' : 'False' });
      else if (kind === 'fillgap') items.push({ ...common, format: 'fillgap', question: q.question, options3: q.options, answer: q.options[q.answer] });
      else items.push({ ...common, format: 'options3', question: q.question, options3: q.options, options4: q.options4 || null, answer: q.options[q.answer] });
    }
  }
  const pairs = g.items.pairs;
  for (let i = 0; i + 4 <= pairs.length; i += 6) {
    const set = pairs.slice(i, i + 6), c = pageOf(ex, null, set[0].page);
    items.push({ format: 'pairs', pairs: set.map((p) => ({ left: p.left, right: p.right })), question: '', source_sentence: set.map((p) => p.quote).join(' / '), bookId: c.bookId, n: c.n, heading: c.heading, generated_by: by });
  }
  return items;
}

// opts: onProgress, signal, gate (async → 'ai' | 'offline'; may wait), quick (single AI try, caller handles waiting)
export async function prepareChapter(chKey, { onProgress = () => {}, signal, gate, quick = false } = {}) {
  const ch = (await bookMap()).find((c) => c.key === chKey);
  if (!ch) throw new Error('chapter not found');
  const batches = Math.ceil((ch.to - ch.from + 1) / PAGES_PER_BATCH);
  const st = prepState(chKey) || { next: 0, batches, made: 0, started: Date.now() };
  st.batches = batches; st.done = false;
  for (let b = st.next; b < batches; b++) {
    if (signal?.aborted) break;
    const mode = gate ? await gate() : (aiKey.get() ? 'ai' : 'offline');
    if (signal?.aborted || mode === 'stop') break;
    onProgress({ ...st, b, msg: `Pages ${ch.from + b * PAGES_PER_BATCH}… padh raha hoon` });
    const ex = await batchExcerpts(ch, b);
    if (ex.length) {
      if (mode === 'ai' && quick) await sleep(waitBetweenCalls(), signal);        // gentle pace on the free AI limit
      const g = await generateAll({ excerpts: ex, label: ch.title, signal, quick, offline: mode === 'offline' });
      if (g.aiError && aiKey.get() && mode === 'ai' && quick) {                     // AI failed: do NOT save weak offline questions, retry this same batch later
        const err = new Error(g.aiError === 429 ? 'AI ki free limit khatam' : 'AI abhi nahi mila (internet?)'); err.status = g.aiError; err.retry = true; throw err;
      }
      const by = g.by === 'offline' ? 'offline' : 'ai';
      const added = await addItems(toRows(g, ex, ch, by), { model: aiConfig.get().model });
      st.made += added.length; st.by = by === 'offline' ? 'offline' : (st.by === 'offline' && !st.upgrade ? 'mixed' : 'ai');
    }
    st.next = b + 1;
    saveState(chKey, st);
    onProgress({ ...st, b: b + 1, msg: `${st.made} sawal ready` });
  }
  if (st.next >= batches) { st.done = true; saveState(chKey, st); }
  return st;
}
