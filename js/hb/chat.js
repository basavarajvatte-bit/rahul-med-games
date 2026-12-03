// "Talk to Harrison" engine: page lookup, follow-up rewriting, retrieval, prompt, streaming, verification, chat storage.
import { hdb } from './db.js';
import { search, goodEnough, pageLabel, queryTerms, tokens } from './search.js';
import { findPage } from './ingest.js';
import { streamAI, askAI, aiConfig } from '../pdf/ai.js';

export const MODES = {
  ask: { label: 'Ask', ic: '💬', text: 'Ask — ANSWER THE QUESTION DIRECTLY FIRST, in the first sentence. Then add the why/mechanism briefly. Only after the answer, end with one short thinking question. Never reply to a question with only a question.' },
  teach: { label: 'Teach me', ic: '🧑‍🏫', text: 'Teach me — teach the topic in small steps (one step per reply, ≤100 words), ask the learner a question after each step, and adapt if the learner is wrong.' },
  viva: { label: 'Viva', ic: '🎓', text: 'Viva — an exam-style oral on this topic. Ask ONE question at a time (10 in total), grade each answer as "Score: N/10" with the model answer and pages, then ask the next.' },
  ward: { label: 'Ward Round', ic: '🛏', text: 'Ward Round — present a patient built ONLY from the excerpts, step by step (history → exam → tests → treatment). Let the learner ask and decide; score each step and explain with pages.' },
  page: { label: 'Page talk', ic: '📄', text: 'Page talk — discuss this one page/table/figure in depth, section by section.' },
  quick: { label: 'Quick answer', ic: '⚡', text: 'Quick answer — no Socratic question; a direct crisp answer (≤80 words) in bullet points.' }
};

export const STARTERS = ['Poisoning ka treatment kya hai?', 'Page 25 pe kya likha hai?', 'Dengue me fluid management samjhao', 'Mujhe hyponatremia ka viva lo'];

const HINGLISH = /\b(kya|hai|hain|ka|ki|ke|ko|me|mein|kaise|kyu|kyun|batao|samjhao|karo|mujhe|muze|aur|nahi|kab|kitna|kitni|wala|lo|do|dijiye|bataiye|iska|uska|hota|hoti|chahiye)\b/i;
export const langOf = (m) => (/[\u0900-\u097F]/.test(m) || HINGLISH.test(m) ? 'Hinglish (Roman Hindi), medical terms in English' : 'English');

// "page 25 pe kya likha hai", "p. 1621", "25 page", "पेज 25"
export function pageAsked(m) {
  if (/\b(first|1st|pehl[ae]|pahl[ae]|starting|shuru)\b.{0,12}\b(page|pg|panna|पेज)\b/i.test(m)) return 'first';
  if (/\b(last|aakhri|akhri|antim)\b.{0,12}\b(page|pg|panna|पेज)\b/i.test(m)) return 'last';
  const r = m.match(/(?:\bpage|\bpg|\bp\.|\bpanna|पेज|पृष्ठ)\s*(?:no\.?|number)?\s*(\d{1,5})\b/i) || m.match(/\b(\d{1,5})\s*(?:no\.?\s*)?(?:page|pg|पेज)\b/i);
  return r ? +r[1] : null;
}

// follow-ups like "aur uska dose?", "children me?", "iska antidote?" borrow the TOPIC of the last real question
const PRONOUN = /\b(uska|iska|inka|unka|iski|uski|iske|uske|it|its|this|that|they|them|same|isme|usme|ismein|usmein)\b/i;
export function standalone(m, history) {
  const prev = [...history].reverse().find((x) => x.role === 'user' && x.topic);
  const words = tokens(m).length;
  if (prev && (words <= 2 || (PRONOUN.test(m) && words <= 5))) return { q: `${prev.topic} ${m}`, topic: prev.topic };
  return { q: m, topic: m };
}

export const excerptLabel = (c) => `[${pageLabel(c)}]`;

let tpl = null;
async function templates() {
  if (!tpl) {
    const [p, a] = await Promise.all(['prompts/harrison_persona.txt', 'prompts/answer.txt'].map((f) => fetch(f).then((r) => r.text())));
    tpl = { persona: p, answer: a };
  }
  return tpl;
}

export function historyText(msgs) {
  const turns = msgs.filter((m) => m.role === 'user' || (m.role === 'bot' && m.text));
  const old = turns.slice(0, -6), last = turns.slice(-6);
  const summary = old.length ? `Earlier topics: ${[...new Set(old.filter((m) => m.role === 'user').map((m) => m.text.slice(0, 60)))].slice(-6).join('; ')}.\n` : '';
  return summary + last.map((m) => `${m.role === 'user' ? 'LEARNER' : 'HARRISON'}: ${m.text.replace(/\s+/g, ' ').slice(0, 600)}`).join('\n') || '(new conversation)';
}

export async function buildPrompt({ mode, message, msgs, excerpts }) {
  const t = await templates();
  const general = aiConfig.get().allowGeneral
    ? 'If the excerpts are not enough, you MAY add general medical knowledge ONLY inside a separate block that starts with the line "GENERAL KNOWLEDGE (not from your book):" and ends with "END GENERAL". No citations inside it.'
    : 'Do NOT use any knowledge outside the excerpts.';
  const ex = excerpts.map((c) => `${excerptLabel(c)} (${c.kind}${c.heading ? ' · ' + c.heading : ''}${c.ocr ? ' · OCR' : ''})\n${c.text}`).join('\n\n---\n\n');
  return t.persona.replace('{mode}', MODES[mode]?.text || MODES.ask.text).replace('{lang}', langOf(message))
    .replace('{history}', historyText(msgs)).replace('{excerpts}', ex || '(none)').replace('{message}', message)
    + '\n\n' + t.answer.replace('{general}', general);
}

export async function retrieve(query, k = 6) {
  const res = await search(query, { k });
  return { results: res, ok: goodEnough(res, query) };
}

export async function readyBooks() {
  return (await hdb.all('books')).filter((b) => b.status === 'ready');
}

export async function pageCard(num) {
  const books = (await readyBooks()).sort((a, b) => (a.part || 0) - (b.part || 0) || (a.offset ?? 0) - (b.offset ?? 0));
  let hit = null;
  if (num === 'first' || num === 'last') {
    const b = num === 'first' ? books[0] : books[books.length - 1];
    const p = b && await hdb.page(b.id, num === 'first' ? 1 : b.pages);
    if (p) hit = { book: b, page: p };
  } else hit = await findPage(books, num, 'printed');
  if (!hit) return null;
  const headings = (hit.page.blocks || []).filter((x) => x.type === 'heading').map((x) => x.lines.join(' '));
  return { bookId: hit.book.id, title: hit.book.title, n: hit.page.n, printed: hit.page.printed, byPdf: !!hit.byPdf || !hit.page.printed, headings };
}

// page excerpts for "explain this page" (whole page as one excerpt)
export async function pageExcerpt(bookId, n) {
  const p = await hdb.page(bookId, n);
  if (!p) return [];
  return [{ kind: 'page', heading: '', text: p.raw_text, bookId, n, printed: p.printed ?? null, ocr: !!p.ocr }];
}

// ---------- verification ----------
const NUM = /(\d+(?:[.,]\d+)?)\s*(%|mg\/kg|mg|mcg|µg|g\/dl|g|kg|ml\/kg|ml|l\b|mmol\/l|meq\/l|mmhg|iu|units?|hours?|h\b|min|days?|weeks?)?/gi;
const contentWords = (s) => new Set(tokens(s).filter((w) => w.length > 3 && !/^\d/.test(w)));

export function verify(reply, excerpts, inBook = () => true) {
  const byLabel = new Map(excerpts.map((c) => [pageLabel(c), c]));
  const allText = excerpts.map((c) => c.text).join('\n').toLowerCase().replace(/\s+/g, ' ');
  const body = reply.replace(/GENERAL KNOWLEDGE \(not from your book\):[\s\S]*?(END GENERAL|$)/i, '').replace(/QUIZ[\s\S]*?END/g, '');
  // protect "[p. 12]" so its dot is not taken as the end of a sentence
  const prot = body.replace(/\[p\. ?(\d+)\]/gi, '[p§$1]');
  const sentences = prot.split(/\n+/).flatMap((line) => line.split(/(?<=[.!?]|\])\s+(?=[A-Z0-9*•])/))
    .map((x) => x.trim().replace(/^[-•*]\s+/, '').replace(/\[p§(\d+)\]/g, '[p. $1]')).filter((x) => x.length > 25 && /[a-z]/i.test(x));
  let checked = 0, ok = 0;
  const bad = [], hidden = [];
  for (const s of sentences) {
    const cites = [...s.matchAll(/\[(p\. ?\d+|pdf \d+)\]/gi)].map((m) => m[1].replace(/p\.(\d)/i, 'p. $1').toLowerCase());
    const isQuestion = /\?\s*$/.test(s.replace(/\[.*?\]/g, '').trim());
    const factual = cites.length || /\d/.test(s);
    if (isQuestion || !factual) continue;
    checked++;
    const src = cites.map((l) => byLabel.get(l)).filter(Boolean);
    const srcText = (src.length ? src.map((c) => c.text).join(' ') : '').toLowerCase().replace(/\s+/g, ' ');
    // 1) every number must be in the cited excerpt (or anywhere in the excerpts when uncited)
    const nums = [...s.replace(/\[.*?\]/g, '').matchAll(NUM)].map((m) => m[1]).filter((n) => !/^(1|2|3|4|5|6|7|8|9|10)$/.test(n) || /mg|ml|%/.test(s));
    const missing = nums.filter((n) => !((srcText || allText).includes(n.replace(',', '.')) || (srcText || allText).includes(n)));
    const numsOk = !missing.length;
    // 2) faithfulness: enough of the sentence's content words are in the cited text
    const cw = [...contentWords(s.replace(/\[.*?\]/g, ''))].filter(inBook);
    const overlap = cw.length ? cw.filter((w) => (srcText || allText).includes(w)).length / cw.length : 1;
    const good = src.length > 0 && src.length === cites.length && numsOk && overlap >= 0.3;
    if (good) ok++; else { bad.push(s); if (missing.length) hidden.push([s, missing]); }
  }
  return { checked, ok, bad, hidden };
}

// ---------- quiz blocks ----------
export function parseQuizzes(text) {
  const out = [];
  for (const m of text.matchAll(/QUIZ\s*\n([\s\S]*?)\nEND\b/g)) {
    const b = m[1];
    const q = b.match(/Q:\s*(.+)/)?.[1];
    const opts = ['A', 'B', 'C', 'D'].map((l) => b.match(new RegExp(`^${l}\\)\\s*(.+)$`, 'm'))?.[1]).filter(Boolean);
    const ans = 'ABCD'.indexOf((b.match(/ANSWER:\s*([A-D])/i)?.[1] || '').toUpperCase());
    const why = b.match(/WHY:\s*(.+)/)?.[1] || '';
    if (q && opts.length >= 2 && ans >= 0 && ans < opts.length) out.push({ q, opts, ans, why });
  }
  return out;
}

// ---------- "Make a game": 8 MCQs from the excerpts → a deck playable in every MCQ game ----------
export async function makeGameDeck(excerpts, topic) {
  const { idb, uid } = await import('../idb.js');
  const ex = excerpts.map((c) => `${excerptLabel(c)}\n${c.text}`).join('\n\n---\n\n');
  const prompt = `Make 8 single-best-answer MCQs for a medical student using ONLY these book excerpts. Copy numbers exactly. Return JSON only: {"questions":[{"question":"...","options":["...","...","...","..."],"answer":0,"explanation":"one line","page":"p. 123"}]} where "answer" is the index of the correct option and "page" is the excerpt label used.\n\nEXCERPTS:\n${ex}`;
  const raw = await askAI(prompt);
  let data = null;
  try { data = JSON.parse(raw.replace(/^```json|```$/g, '')); } catch { data = null; }
  const qs = (data?.questions || []).filter((q) => q.question && Array.isArray(q.options) && q.options.length >= 2 && q.answer >= 0 && q.answer < q.options.length);
  if (!qs.length) throw new Error('nogame');
  const deck = { id: uid('deck-'), name: `Harrison: ${topic.slice(0, 40)}`, subject: 'medicine', file: 'Harrison Brain', pages: [], created: new Date().toISOString(), status: 'ready', personal: true };
  await idb.put('decks', deck);
  await idb.put('questions', qs.map((q) => ({ type: 'mcq', question: q.question, options: q.options.slice(0, 4), answer: q.answer, explanation: q.explanation || '',
    page: q.page || '', id: uid('hq-'), deckId: deck.id, status: 'approved', subject: 'medicine', topic: topic.slice(0, 40), tags: ['harrison'], verified: false })));
  return deck.id;
}

// ---------- chat storage ----------
export const chats = {
  all: async () => (await hdb.all('chats')).sort((a, b) => b.updated - a.updated),
  get: (id) => hdb.get('chats', id),
  save: (c) => hdb.put('chats', { ...c, updated: Date.now() }),
  del: (id) => hdb.del('chats', id),
  newId: () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
};
export const autoTitle = (m) => m.replace(/\s+/g, ' ').trim().replace(/^(please|pls|mujhe|muze)\s+/i, '').slice(0, 48) || 'New chat';

export { streamAI };
