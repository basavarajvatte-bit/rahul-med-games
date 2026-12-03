// Book search (on this device, works offline): pages → small chunks (paragraph groups, tables, captions)
// → BM25 keyword index in memory → re-rank (heading match, phrase match, how many query words are covered).
import { hdb } from './db.js';

const STOP = new Set(('a an the of in on at to for and or but is are was were be been being with by from as that this these those it its into than then there their ' +
  'which who whom what when where why how do does did can could should would may might will shall not no yes also such any all some more most very about ' +
  'kya hai hain ka ki ke ko me mein mai par pe se aur ya bhi to toh tha thi the ek kaise kab kyu kyun kyon kaun kahan mujhe muze hume hamein batao bataiye samjhao samjhaiye ' +
  'karo kare karna karte kijiye ho hota hoti hote raha rahi rahe wala wali wale iska uska inka unka iski uski yeh ye woh wo kuch sab please explain tell me give list describe ' +
  'page pg detail details short simple simply bare baare mein about naam').split(' '));

const SYN = {
  'heart attack': 'myocardial infarction', mi: 'myocardial infarction', bp: 'blood pressure hypertension', htn: 'hypertension', dm: 'diabetes mellitus',
  sugar: 'glucose diabetes', tb: 'tuberculosis', ckd: 'chronic kidney disease', aki: 'acute kidney injury', copd: 'chronic obstructive pulmonary disease',
  uti: 'urinary tract infection', dka: 'diabetic ketoacidosis', cad: 'coronary artery disease', chf: 'heart failure', hf: 'heart failure',
  stroke: 'stroke cerebrovascular', fits: 'seizure', seizures: 'seizure', fever: 'fever pyrexia', jaundice: 'jaundice bilirubin',
  overdose: 'overdose poisoning', poison: 'poisoning', treatment: 'treatment management therapy', ilaj: 'treatment management',
  dawai: 'drug therapy', dose: 'dose dosage mg', bacche: 'children pediatric', bachche: 'children pediatric', children: 'children pediatric',
  antidote: 'antidote', lakshan: 'symptoms signs', symptoms: 'symptoms signs clinical features', causes: 'causes etiology', karan: 'causes etiology'
};

export function stem(w) {
  if (w.length <= 3 || /\d/.test(w)) return w;
  return w.replace(/(ies)$/, 'y').replace(/(sses)$/, 'ss').replace(/([^s])s$/, '$1').replace(/(ing|ed)$/, '').replace(/(ic|al)$/, '').slice(0, 12) || w;
}
export function tokens(text, { keepStop = false } = {}) {
  return (text.toLowerCase().normalize('NFKD').match(/[a-z0-9]+(?:\.\d+)?|[ऀ-ॿ]+/g) || [])
    .filter((w) => keepStop || !STOP.has(w)).map(stem);
}
export function queryTerms(q) {
  let s = ' ' + q.toLowerCase() + ' ';
  for (const [k, v] of Object.entries(SYN)) if (s.includes(' ' + k + ' ')) s += ' ' + v;
  return [...new Set(tokens(s))];
}

// ---------- chunking ----------
function pageChunks(p, carry) {
  const out = [];
  let cur = null;
  const push = () => { if (cur && cur.text.trim().length > 20) out.push(cur); cur = null; };
  for (const b of p.blocks || []) {
    if ((b.type === 'header' || b.type === 'footer')) continue;
    const text = b.type === 'table' ? (b.rows || []).map((r) => r.join(' | ')).join('\n') : b.lines.join(' ').replace(/(\w)- (\w)/g, '$1$2');
    if (b.type === 'heading') { push(); carry.heading = text; continue; }
    if (b.type === 'caption' || b.type === 'table') {
      push();
      const last = out[out.length - 1];
      if (b.type === 'table' && last?.kind === 'caption') { last.text += '\n' + text; last.kind = 'table'; continue; }
      out.push({ kind: b.type, heading: carry.heading, text });
      continue;
    }
    if (!cur) cur = { kind: 'para', heading: carry.heading, text: '' };
    cur.text += (cur.text ? '\n' : '') + text;
    if (cur.text.split(/\s+/).length > 140) push();
  }
  push();
  return out.map((c) => ({ ...c, bookId: p.bookId, n: p.n, printed: p.printed ?? null, ocr: !!p.ocr }));
}

// ---------- index ----------
let IDX = null, building = null;
async function signature() {
  const books = (await hdb.all('books')).filter((b) => b.status === 'ready');
  return { books, sig: books.map((b) => b.id + ':' + b.indexed + ':' + b.offset).sort().join('|') };
}

export async function getIndex(onProgress) {
  const { books, sig } = await signature();
  if (IDX && IDX.sig === sig) return IDX;
  if (building?.sig === sig) return building.p;
  const p = (async () => {
    const chunks = [], post = new Map(), lens = [];
    let pagesDone = 0;
    const totalPages = books.reduce((a, b) => a + b.pages, 0);
    for (const b of books) {
      const carry = { heading: '' };
      await hdb.eachPage(b.id, (pg) => {
        for (const c of pageChunks(pg, carry)) {
          const id = chunks.length;
          c.title = b.title;
          chunks.push(c);
          const tf = new Map();
          for (const t of tokens(c.heading + ' ' + c.text)) tf.set(t, (tf.get(t) || 0) + 1);
          let len = 0;
          for (const [t, f] of tf) { len += f; let a = post.get(t); if (!a) post.set(t, a = []); a.push(id, f); }
          lens.push(len);
          c.htoks = new Set(tokens(c.heading));
        }
        if (++pagesDone % 200 === 0) onProgress?.(pagesDone, totalPages);
      }, 200);
    }
    const avg = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
    IDX = { sig, books, chunks, post, lens, avg };
    building = null;
    return IDX;
  })();
  building = { sig, p };
  return p;
}

// returns [{ chunk, score, cover }] best first
export async function search(q, { k = 6, bookIds = null } = {}) {
  const idx = await getIndex();
  const terms = queryTerms(q);
  if (!terms.length || !idx.chunks.length) return [];
  const N = idx.chunks.length, scores = new Map(), hits = new Map();
  const K1 = 1.2, B = 0.75;
  for (const t of terms) {
    const a = idx.post.get(t); if (!a) continue;
    const df = a.length / 2, idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    for (let i = 0; i < a.length; i += 2) {
      const id = a[i], f = a[i + 1];
      if (bookIds && !bookIds.includes(idx.chunks[id].bookId)) continue;
      const s = idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * idx.lens[id] / idx.avg));
      scores.set(id, (scores.get(id) || 0) + s);
      hits.set(id, (hits.get(id) || 0) + 1);
    }
  }
  const qLow = q.toLowerCase(), qWords = tokens(q);
  const bigrams = qWords.slice(1).map((w, i) => qWords[i] + ' ' + w);
  const ranked = [...scores].map(([id, s]) => {
    const c = idx.chunks[id], cover = hits.get(id) / terms.length;
    let bonus = 1 + 0.6 * cover;
    const hm = terms.filter((t) => c.htoks.has(t)).length; if (hm) bonus += 0.25 * hm;
    if (bigrams.length) { const ct = tokens(c.text).join(' '); bonus += 0.2 * bigrams.filter((b) => ct.includes(b)).length; }
    if (c.kind === 'table' && /dose|antidote|criteria|table|classification|mg/.test(qLow)) bonus += 0.3;
    return { chunk: c, score: s * bonus, cover };
  }).sort((a, b) => b.score - a.score);
  // keep at most 2 chunks from the same page
  const per = new Map(), out = [];
  for (const r of ranked) {
    const key = r.chunk.bookId + ':' + r.chunk.n;
    if ((per.get(key) || 0) >= 2) continue;
    per.set(key, (per.get(key) || 0) + 1);
    out.push(r);
    if (out.length >= k) break;
  }
  return out;
}

// is the best hit good enough to answer from?
export function goodEnough(results, q) {
  if (!results.length) return false;
  const terms = queryTerms(q).length;
  return results[0].cover >= (terms <= 2 ? 0.99 : 0.5) || results[0].score > 9;
}

export const pageLabel = (c) => (c.printed ? `p. ${c.printed}` : `pdf ${c.n}`);

export function snippet(text, q, len = 220) {
  const terms = queryTerms(q), low = text.toLowerCase();
  let at = -1;
  for (const t of terms) { const i = low.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
  const start = Math.max(0, at - 60);
  return (start ? '…' : '') + text.slice(start, start + len).replace(/\s+/g, ' ') + (start + len < text.length ? '…' : '');
}
