// "Prepare questions" for one chapter: pages → (AI or offline) items in every game format → quality checks → Harrison Question Bank.
// Resumable: the next page-batch is remembered, so closing the app and pressing Prepare again continues.
// (Phase Q2 upgrades the inside of prepareBatch to facts → questions → AI judge.)
import { hdb } from './db.js';
import { bookMap, addItems } from './qbank.js';
import { generate } from './actrun.js';
import { pageLabel } from './search.js';
import { aiConfig } from '../pdf/ai.js';

const PAGES_PER_BATCH = 3;
const stateKey = (k) => 'medquest.hbPrep.' + k;
export const prepState = (k) => { try { return JSON.parse(localStorage.getItem(stateKey(k)) || 'null'); } catch { return null; } };
const saveState = (k, s) => { try { localStorage.setItem(stateKey(k), JSON.stringify(s)); } catch { /* full */ } };

async function batchExcerpts(ch, b) {
  const out = [];
  for (let n = ch.from + b * PAGES_PER_BATCH; n <= Math.min(ch.to, ch.from + (b + 1) * PAGES_PER_BATCH - 1); n++) {
    const p = await hdb.page(ch.bookId, n);
    if (!p) continue;
    const head = (p.blocks || []).filter((x) => x.type === 'heading').map((x) => x.lines.join(' '));
    // split the page into its heading sections so each item keeps its own heading
    const text = p.clean_text || p.raw_text;
    if (text && text.trim().length > 60) out.push({ kind: 'page', heading: head[0] || ch.title, text, bookId: p.bookId, n: p.n, printed: p.printed ?? null, ocr: !!p.ocr });
  }
  return out;
}

const pageOf = (ex, page, label) => ex.find((c) => (label && pageLabel(c) === label) || (c.printed || c.n) === page) || ex[0];

export async function prepareChapter(chKey, { onProgress = () => {}, signal } = {}) {
  const ch = (await bookMap()).find((c) => c.key === chKey);
  if (!ch) throw new Error('chapter not found');
  const batches = Math.ceil((ch.to - ch.from + 1) / PAGES_PER_BATCH);
  const st = prepState(chKey) || { next: 0, batches, made: 0, started: Date.now() };
  st.batches = batches;
  for (let b = st.next; b < batches; b++) {
    if (signal?.aborted) break;
    onProgress({ ...st, b, msg: `Pages ${ch.from + b * PAGES_PER_BATCH}… padh raha hoon` });
    const ex = await batchExcerpts(ch, b);
    if (ex.length) {
      const items = [];
      const jobs = [['play_runner', 10, 'mcq'], ['truefalse_swipe', 6, 'truefalse'], ['fill_the_gap', 6, 'fillgap'], ['match_pairs', 8, 'pairs']];
      for (const [action, count, kind] of jobs) {
        if (signal?.aborted) break;
        let g;
        try { g = await generate({ action, excerpts: ex, count, label: ch.title, signal, noCache: true, onProgress: (t) => onProgress({ ...st, b, msg: t }) }); }
        catch (e) { if (signal?.aborted) break; continue; }
        const by = g.by === 'offline' ? 'offline' : 'ai';
        if (kind === 'pairs') {
          const pairs = g.items;
          for (let i = 0; i + 4 <= pairs.length; i += 6) {
            const set = pairs.slice(i, i + 6), c = pageOf(ex, null, set[0].page);
            items.push({ format: 'pairs', pairs: set.map((p) => ({ left: p.left, right: p.right })), question: '', source_sentence: set.map((p) => p.quote).join(' / '), bookId: c.bookId, n: c.n, heading: c.heading, generated_by: by });
          }
          continue;
        }
        for (const q of g.items) {
          const c = pageOf(ex, q.page, q.pageLabel);
          const common = { source_sentence: q.source_quote, explanation: q.explanation, bookId: c.bookId, n: c.n, heading: q.topic && q.topic !== ch.title ? q.topic : c.heading, difficulty: q.difficulty, generated_by: by };
          if (kind === 'truefalse') items.push({ ...common, format: 'truefalse', statement: q.question, truth: q.answer === 0, answer: q.answer === 0 ? 'True' : 'False' });
          else if (kind === 'fillgap') items.push({ ...common, format: 'fillgap', question: q.question, options3: q.options, answer: q.options[q.answer] });
          else items.push({ ...common, format: 'options3', question: q.question, options3: q.options, options4: q.options4 || null, answer: q.options[q.answer] });
        }
      }
      if (signal?.aborted) break;
      const added = await addItems(items, { model: aiConfig.get().model });
      st.made += added.length;
    }
    st.next = b + 1;
    saveState(chKey, st);
    onProgress({ ...st, b: b + 1, msg: `${st.made} questions ready` });
  }
  if (st.next >= batches) { st.done = true; saveState(chKey, st); }
  return st;
}
