// Indexing: reads each PDF page once (resumable), runs layout analysis in a worker, stores exact page text,
// then a whole-book pass finds running headers, printed page numbers, heading levels, chapters, tables and figures.
import { hdb, hash } from './db.js';
import { saveBookFile, readBookFile, storageInfo, mb } from './files.js';
import { analyzePage, cleanText, ocrPage as ocrShape } from './layout.js';
import { openPdf, ocrPage, stopOcr } from '../pdf/extract.js';

export const MAX_MB = 400;
const closePdf = async (d) => { try { await (d.loadingTask?.destroy ? d.loadingTask.destroy() : d.destroy?.()); } catch { /* already closed */ } };

// ---------- layout worker (falls back to the main thread if workers are not available) ----------
let worker = null, seq = 0;
const waiting = new Map();
function analyze(page) {
  if (worker === false) return Promise.resolve(analyzePage(page));
  if (!worker) {
    try {
      worker = new Worker(new URL('./layout-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); e.data.error ? w.rej(new Error(e.data.error)) : w.res(e.data.result); };
      worker.onerror = () => { worker = false; for (const [, w] of waiting) w.rej(new Error('worker failed')); waiting.clear(); };
    } catch { worker = false; return Promise.resolve(analyzePage(page)); }
  }
  const id = ++seq;
  return new Promise((res, rej) => {
    waiting.set(id, { res, rej });
    setTimeout(() => { if (waiting.delete(id)) { worker.terminate?.(); worker = false; rej(new Error('worker timeout')); } }, 20000);
    worker.postMessage({ id, page });
  }).catch(() => analyzePage(page));
}

// ---------- adding books ----------
export const bookIdFor = (f) => 'b' + hash(`${f.name}|${f.size}|${f.lastModified}`);

function guessNumbers(name, outline) {
  const part = name.match(/part[\s_-]*(\d{1,2})/i)?.[1] || null;
  const ch = name.match(/ch(?:apter)?[\s_-]*(\d{1,4})/i)?.[1] || outline?.[0]?.title.match(/chapter\s+(\d{1,4})|^(\d{1,4})\s+\S/i)?.slice(1).find(Boolean) || null;
  return { part: part ? +part : null, chapter: ch ? +ch : null };
}

async function readOutline(doc) {
  try {
    const raw = await doc.getOutline();
    if (!raw) return [];
    const walk = async (items, depth) => {
      const out = [];
      for (const it of items.slice(0, 400)) {
        let n = null;
        try {
          const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
          if (dest?.[0]) n = (await doc.getPageIndex(dest[0])) + 1;
        } catch { /* broken link */ }
        out.push({ title: String(it.title || '').trim(), n, items: depth < 3 && it.items?.length ? await walk(it.items, depth + 1) : [] });
      }
      return out;
    };
    return await walk(raw, 0);
  } catch { return []; }
}

// returns { added: [book], skipped: [{name, reason}] }
export async function addBooks(files) {
  const added = [], skipped = [];
  for (const file of files) {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { skipped.push({ name: file.name, reason: 'not a PDF' }); continue; }
    if (file.size > MAX_MB * 1048576) { skipped.push({ name: file.name, reason: `bigger than ${MAX_MB} MB — please split it into parts` }); continue; }
    const st = await storageInfo();
    if (st.quota && st.quota - st.used < file.size * 1.6) { skipped.push({ name: file.name, reason: `not enough space (free about ${mb(st.quota - st.used)})` }); continue; }
    const id = bookIdFor(file);
    const old = await hdb.get('books', id);
    let doc;
    try { doc = await openPdf(file); } catch (e) { skipped.push({ name: file.name, reason: 'could not open this PDF' }); continue; }
    const outline = await readOutline(doc);
    const meta = await doc.getMetadata().catch(() => null);
    const pages = doc.numPages;
    await closePdf(doc);
    const where = await saveBookFile(id, file);
    const g = guessNumbers(file.name, outline);
    const book = old ? { ...old, fileMissing: false, storedIn: where } : {
      id, file: file.name, size: file.size, pages, storedIn: where, created: new Date().toISOString(), status: 'queued',
      title: (meta?.info?.Title && meta.info.Title.length > 3 && !/^(untitled|anonymous|microsoft word)/i.test(meta.info.Title) && /\s/.test(meta.info.Title.trim()) && !/^[0-9a-f-]{16,}$/i.test(meta.info.Title.trim()) ? meta.info.Title : file.name.replace(/\.pdf$/i, '')).slice(0, 120),
      part: g.part, chapter: g.chapter, outline, offset: null, offsetSource: null
    };
    await hdb.put('books', book);
    if (!old || old.status !== 'ready') await hdb.put('jobs', { id, next: old?.next || 1, queued: Date.now() });
    added.push(book);
  }
  runner.start();
  return { added, skipped };
}

// ---------- the indexing runner (one book at a time, one page at a time) ----------
const listeners = new Set();
export const runner = {
  state: { running: false, paused: false, bookId: null, n: 0, total: 0, msPerPage: 0, error: null, ocrWarn: false },
  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit() { for (const fn of listeners) fn({ ...runner.state }); },
  pause() { runner.state.paused = true; runner.emit(); },
  async start() {
    if (runner.state.running) return;
    runner.state = { ...runner.state, running: true, paused: false, error: null };
    runner.emit();
    try {
      for (;;) {
        const jobs = (await hdb.all('jobs')).sort((a, b) => a.queued - b.queued);
        if (!jobs.length || runner.state.paused) break;
        await indexBook(jobs[0]);
        if (runner.state.paused) break;
      }
    } catch (e) { runner.state.error = e.message || String(e); }
    runner.state.running = false;
    runner.emit();
  }
};

let step = '';
async function indexBook(job) {
  try { return await indexBookSteps(job); }
  catch (e) { throw new Error(`${step}: ${e?.message || e}`); }
}

async function indexBookSteps(job) {
  step = 'starting';
  const book = await hdb.get('books', job.id);
  if (!book) { await hdb.del('jobs', job.id); return; }
  step = 'reading the saved PDF';
  const file = await readBookFile(book.id);
  if (!file) { book.fileMissing = true; book.status = 'paused'; await hdb.put('books', book); throw new Error('the saved copy of this PDF could not be read. Delete this book part and add the PDF again.'); }
  step = 'opening the PDF';
  const doc = await openPdf(file);
  book.status = 'indexing'; await hdb.put('books', book);
  Object.assign(runner.state, { bookId: book.id, total: doc.numPages, n: job.next - 1 });
  runner.emit();
  let times = [];
  try {
    for (let n = job.next; n <= doc.numPages; n++) {
      if (runner.state.paused) { book.status = 'paused'; await hdb.put('books', book); return; }
      const t0 = performance.now();
      const have = await hdb.page(book.id, n);
      if (!have?.hash) {                                            // never re-read a page that is already done
        step = `reading page ${n}`;
        const page = await doc.getPage(n);
        const vp = page.getViewport({ scale: 1 });
        const tc = await page.getTextContent();
        const items = tc.items.filter((i) => 'str' in i).map((i) => ({ str: i.str, transform: i.transform, width: i.width, height: i.height, fontName: i.fontName }));
        step = `arranging page ${n}`;
        let res = await analyze({ items, vt: vp.transform, width: vp.width, height: vp.height });
        let ocr = false, needsOcr = false;
        if (res.chars < 25) {                                          // scanned page: try OCR (needs internet the first time)
          try { const lines = (await ocrPage(doc, n)).map((l) => l.text); if (lines.join('').length > 25) { res = ocrShape(lines, vp.width, vp.height); ocr = true; } else needsOcr = res.chars < 25; }
          catch { needsOcr = true; runner.state.ocrWarn = true; }
        }
        page.cleanup();
        step = `saving page ${n}`;
        await hdb.put('pages', { key: `${book.id}:${n}`, bookId: book.id, n, ...res, clean_text: cleanText(res.blocks, () => false), ocr, needsOcr, hash: hash(res.raw_text) });
      }
      job.next = n + 1;
      await hdb.put('jobs', job);
      times.push(performance.now() - t0); if (times.length > 20) times.shift();
      Object.assign(runner.state, { n, msPerPage: times.reduce((a, b) => a + b, 0) / times.length });
      runner.emit();
    }
  } finally { await closePdf(doc); await stopOcr().catch(() => {}); }
  step = 'finishing the book';
  await finalizeBook(book.id);
  await hdb.del('jobs', book.id);
}

// ---------- whole-book pass ----------
const edgeKey = (t) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

export async function finalizeBook(bookId) {
  const book = await hdb.get('books', bookId);
  // 1) running headers/footers + printed page numbers + heading sizes
  const edgeCount = new Map(), offsets = new Map(), headSizes = new Map();
  let pagesWithNums = 0, pageCount = 0;
  await hdb.eachPage(bookId, (p) => {
    pageCount++;
    for (const k of new Set(p.blocks.filter((b) => b.type === 'header' || b.type === 'footer').map((b) => edgeKey(b.lines.join(' '))))) edgeCount.set(k, (edgeCount.get(k) || 0) + 1);
    if (p.numbers?.length) pagesWithNums++;
    for (const num of new Set(p.numbers || [])) offsets.set(num - p.n, (offsets.get(num - p.n) || 0) + 1);
    for (const b of p.blocks) if (b.type === 'heading') { const s = Math.round(b.size * 2) / 2; headSizes.set(s, (headSizes.get(s) || 0) + 1); }
  });
  const [bestOff, bestCount] = [...offsets].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  if (book.offsetSource !== 'manual') {
    const ok = bestOff !== null && bestCount >= Math.max(2, Math.ceil(pagesWithNums * 0.3));
    book.offset = ok ? bestOff : null; book.offsetSource = ok ? 'auto' : null;
  }
  const minRepeat = pageCount >= 3 ? Math.max(2, Math.ceil(pageCount * 0.25)) : 99;
  const repeated = new Set([...edgeCount].filter(([, c]) => c >= minRepeat).map(([k]) => k));
  const sizes = [...headSizes.keys()].sort((a, b) => b - a);

  // 2) per page: printed number, clean text, heading levels; collect headings, tables, figures
  const headings = [], captions = [];
  let twoCol = 0, ocrPages = 0, needsOcr = 0;
  await hdb.eachPage(bookId, async (p) => {
    p.printed = book.offset !== null && book.offset !== undefined && p.n + book.offset >= 1 ? p.n + book.offset : null;   // front matter has no printed number
    if (p.printedOverride) p.printed = p.printedOverride;
    p.printedSeen = p.printed !== null && (p.numbers || []).includes(p.printed);
    const running = (b) => repeated.has(edgeKey(b.lines.join(' '))) || /^\s*(page\s*)?\d{1,5}\s*$/i.test(b.lines.join(' ')) || (p.bodySize && b.size < p.bodySize * 0.95);
    for (const b of p.blocks) {
      if (b.type === 'header' || b.type === 'footer') b.running = running(b);
      if (b.type === 'heading') {
        const lvl = sizes.indexOf(Math.round(b.size * 2) / 2);
        b.level = Math.min(3, (lvl < 0 ? 2 : lvl) + 1);
        if (b.size <= (p.bodySize || 0) * 1.05) b.level = 3;           // body-size bold/caps headings are the smallest level
        headings.push({ t: b.lines.join(' '), l: b.level, n: p.n, p: p.printed });
      }
      if (b.type === 'caption') captions.push({ kind: b.kind, num: b.num, text: b.lines.join(' '), n: p.n, p: p.printed, bbox: b.bbox });
    }
    p.clean_text = cleanText(p.blocks, (b) => b.running);
    if (p.columns === 2) twoCol++;
    if (p.ocr) ocrPages++;
    if (p.needsOcr) needsOcr++;
    await hdb.put('pages', p);
  });

  // 3) chapters: from the PDF outline, else from top-level headings like "457 Poisoning…" or "CHAPTER 457"
  const chapters = [];
  const fromOutline = (items) => { for (const it of items || []) { const m = it.title.match(/chapter\s+(\d{1,4})|^(\d{1,4})\s+(.+)/i); if (m && it.n) chapters.push({ num: +(m[1] || m[2]), title: it.title, n: it.n }); fromOutline(it.items); } };
  fromOutline(book.outline);
  if (!chapters.length) for (const h of headings) { const m = h.t.match(/^chapter\s+(\d{1,4})\b\s*(.*)|^(\d{1,4})\s+([A-Z].{3,})/i); if (m && h.l === 1) chapters.push({ num: +(m[1] || m[3]), title: (m[2] || m[4] || h.t).trim(), n: h.n }); }
  const seenCh = new Set();
  book.chapters = chapters.filter((c) => !seenCh.has(c.num) && seenCh.add(c.num)).slice(0, 2000);
  if (!book.chapter && book.chapters.length === 1) book.chapter = book.chapters[0].num;
  book.headings = headings.slice(0, 20000);
  book.captions = captions.slice(0, 5000);
  Object.assign(book, { status: 'ready', indexed: new Date().toISOString(), twoColPages: twoCol, ocrPages, needsOcr, pageCount });
  await hdb.put('books', book);
  return book;
}

// change the printed-page offset (and re-run the cheap book pass)
export async function setOffset(bookId, offset) {
  const book = await hdb.get('books', bookId);
  book.offset = offset === null || offset === '' || isNaN(offset) ? null : +offset;
  book.offsetSource = book.offset === null ? null : 'manual';
  await hdb.put('books', book);
  return finalizeBook(bookId);
}

export async function setPageOverride(bookId, n, printed) {
  const p = await hdb.page(bookId, n);
  if (!p) return;
  p.printedOverride = printed ? +printed : null;
  p.printed = p.printedOverride || p.printed;
  if (p.printed != null && p.printed < 1) p.printed = null;
  await hdb.put('pages', p);
}

// "page 25": printed page first, then PDF page
export async function findPage(books, num, prefer = 'printed') {
  for (const b of books) {
    if (prefer === 'printed' && b.offset !== null && b.offset !== undefined) {
      const n = num - b.offset;
      if (n >= 1 && n <= b.pages) { const p = await hdb.page(b.id, n); if (p && p.printed === num) return { book: b, page: p }; }
    }
  }
  for (const b of books) { const p = await hdb.page(b.id, num); if (p) return { book: b, page: p, byPdf: true }; }
  return null;
}
