// Cleans extracted PDF lines and splits them into topic chunks.
// pages: [{ page, lines: [{ text, size, y }] }]
const MAX_WORDS = 1500, MIN_WORDS = 40;
const words = (s) => (s.match(/\S+/g) || []).length;
const isPageNumber = (t) => /^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i.test(t) || /^[-–—]\s*\d{1,4}\s*[-–—]$/.test(t);
const keyOf = (t) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

export function cleanPages(pages) {
  // 1) running headers/footers: the same text in the top/bottom 2 lines of many pages
  const counts = new Map();
  for (const p of pages) {
    const edge = [...p.lines.slice(0, 2), ...p.lines.slice(-2)];
    for (const k of new Set(edge.map((l) => keyOf(l.text)))) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const minRepeat = Math.max(3, Math.ceil(pages.length * 0.3));
  const repeated = new Set([...counts].filter(([, c]) => c >= minRepeat).map(([k]) => k));

  // 2) body font size = most common size (weighted by characters)
  const sizeW = new Map();
  for (const p of pages) for (const l of p.lines) if (l.size) sizeW.set(l.size, (sizeW.get(l.size) || 0) + l.text.length);
  const body = [...sizeW].sort((a, b) => b[1] - a[1])[0]?.[0] || 0;

  const blocks = [];  // { kind: 'h' | 't', text, page }
  for (const p of pages) {
    p.lines.forEach((l, i) => {
      const t = l.text;
      const atEdge = i < 2 || i >= p.lines.length - 2;
      const small = body && l.size && l.size <= body * 1.05 && words(t) <= 12 && !/[.;,]$/.test(t); // headers/footers: short, not heading-sized, no full stop
      if (isPageNumber(t) || (atEdge && small && repeated.has(keyOf(t)))) return;
      if (atEdge && body && l.size && l.size < body * 0.9 && words(t) <= 10) return;  // small print at the page edge
      blocks.push({ kind: isHeading(l, body) ? 'h' : 't', text: t, page: p.page });
    });
  }
  return blocks;
}

function isHeading(l, body) {
  const t = l.text, n = words(t);
  if (n === 0 || n > 12 || !/[A-Za-z]{3}/.test(t) || /[.,;]$/.test(t)) return false;
  if (body && l.size >= body * 1.15) return true;
  const letters = t.replace(/[^A-Za-z]/g, '');
  return letters.length >= 4 && n <= 8 && letters === letters.toUpperCase();   // ALL CAPS short line
}

// Joins text lines into paragraphs (fixing "hyphen-\nated" breaks) and splits into chunks.
export function chunkBlocks(blocks, fallbackHeading = 'Notes') {
  const chunks = [];
  let cur = null;
  const push = () => { if (cur && words(cur.text) >= 8) chunks.push({ ...cur, text: cur.text.trim() }); cur = null; };
  for (const b of blocks) {
    if (b.kind === 'h') {
      if (cur && words(cur.text) >= MIN_WORDS) push();
      if (cur) { cur.heading = titleCase(b.text); continue; }      // tiny section: just rename it
      cur = { heading: titleCase(b.text), page: b.page, text: '' };
      continue;
    }
    if (!cur) cur = { heading: `${fallbackHeading} p.${b.page}`, page: b.page, text: '' };
    if (!cur.text) cur.page = b.page;
    cur.text = joinLine(cur.text, b.text);
    if (words(cur.text) > MAX_WORDS) {                       // split long sections at a sentence end
      const cut = cur.text.lastIndexOf('. ', Math.floor(cur.text.length * 0.95));
      const rest = cut > 0 ? cur.text.slice(cut + 2) : '';
      if (cut > 0) cur.text = cur.text.slice(0, cut + 1);
      const heading = cur.heading.replace(/ \(cont\.\)$/, '');
      push();
      cur = { heading: `${heading} (cont.)`, page: b.page, text: rest };
    }
  }
  push();
  return chunks;
}

function joinLine(acc, line) {
  if (!acc) return line;
  if (/[A-Za-z]-$/.test(acc) && /^[a-z]/.test(line)) return acc.slice(0, -1) + line;   // hyphen line-break
  return acc + ' ' + line;
}

function titleCase(t) {
  const s = t.replace(/^\d+(\.\d+)*\s+/, '').replace(/\s+/g, ' ').trim();     // drop "3.2 " numbering
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

export const wordCount = words;
