// Layout analysis for one PDF page (pure function — runs inside a Web Worker, or on the main thread as a fallback).
// Input: pdf.js text items + the viewport transform. Output: reading-order text (two columns handled),
// blocks (heading / paragraph / caption / table / header / footer) with positions, and page-number candidates.

const mul = (m1, m2) => [
  m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
];
const CAPTION = /^(TABLE|FIGURE|Table|Figure|Fig\.)\s+(\d+[A-Z]?(?:[-–.]\d+[A-Za-z]?)?)/;
const words = (s) => (s.match(/\S+/g) || []).length;
const round = (v, q = 0.5) => Math.round(v / q) * q;

export function analyzePage({ items, vt, width, height }) {
  // 1) tokens in viewport space (origin top-left), baseline y
  const toks = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    const t = mul(vt, it.transform);
    const size = Math.hypot(t[2], t[3]) || it.height || 10;
    const scale = Math.hypot(vt[0], vt[1]) || 1;
    toks.push({ s: it.str, x0: t[4], x1: t[4] + (it.width || it.str.length * size * 0.5) * scale, y: t[5], size, font: it.fontName || '' });
  }
  if (!toks.length) return emptyPage();

  // 2) rows (same baseline) → segments (split at big horizontal gaps: columns or table cells)
  toks.sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const rows = [];
  for (const t of toks) {
    const r = rows[rows.length - 1];
    if (r && Math.abs(t.y - r.y) <= 0.4 * Math.min(t.size, r.size)) { r.toks.push(t); r.size = Math.max(r.size, t.size); }
    else rows.push({ y: t.y, size: t.size, toks: [t] });
  }
  const segs = [];
  for (const r of rows) {
    r.toks.sort((a, b) => a.x0 - b.x0);
    let cur = null;
    for (const t of r.toks) {
      const gap = cur ? t.x0 - cur.x1 : 0;
      if (!cur || gap > Math.max(1.0 * t.size, 6)) {
        if (cur) segs.push(cur);
        cur = { x0: t.x0, x1: t.x1, y: r.y, size: t.size, text: t.s, fonts: { [t.font]: t.s.length } };
      } else {
        const needSpace = gap > 0.12 * t.size && !cur.text.endsWith(' ') && !t.s.startsWith(' ');
        cur.text += (needSpace ? ' ' : '') + t.s;
        cur.x1 = Math.max(cur.x1, t.x1); cur.size = Math.max(cur.size, t.size);
        cur.fonts[t.font] = (cur.fonts[t.font] || 0) + t.s.length;
      }
    }
    if (cur) segs.push(cur);
  }
  for (const s of segs) { s.text = s.text.replace(/\s+/g, ' ').trim(); s.chars = s.text.length; s.font = Object.entries(s.fonts).sort((a, b) => b[1] - a[1])[0][0]; delete s.fonts; }

  // 3) body font size (weighted by characters)
  const sizeW = new Map();
  for (const s of segs) sizeW.set(round(s.size), (sizeW.get(round(s.size)) || 0) + s.chars);
  const body = [...sizeW].sort((a, b) => b[1] - a[1])[0][0];
  const fontW = new Map();
  for (const s of segs) fontW.set(s.font, (fontW.get(s.font) || 0) + s.chars);
  const bodyFont = [...fontW].sort((a, b) => b[1] - a[1])[0][0];

  // 4) page edges (running headers / footers / page numbers)
  for (const s of segs) {
    const top = s.y < height * 0.08, bottom = s.y > height * 0.95;
    s.edge = (top || bottom) && words(s.text) <= 14 ? (top ? 'top' : 'bottom') : null;
  }

  // 5) columns: look for an empty vertical gutter between 30% and 70% of the width
  const main = segs.filter((s) => !s.edge);
  const total = main.reduce((a, s) => a + s.chars, 0) || 1;
  let best = null;
  for (let gx = width * 0.3; gx <= width * 0.7; gx += 2) {
    let cross = 0, left = 0, right = 0;
    for (const s of main) {
      if (s.x0 < gx - 1 && s.x1 > gx + 1) cross += s.chars;
      else if (s.x1 <= gx + 1) left += s.chars; else right += s.chars;
    }
    const d = Math.abs(gx - width / 2);
    if (!best || cross < best.cross || (cross === best.cross && d < best.d)) best = { gx, cross, left, right, d };
  }
  // centre the gutter inside the empty run around the best position
  if (best) {
    let a = best.gx, b = best.gx;
    const crossAt = (x) => main.reduce((n, s) => n + (s.x0 < x - 1 && s.x1 > x + 1 ? s.chars : 0), 0);
    while (a - 2 >= width * 0.25 && crossAt(a - 2) <= best.cross) a -= 2;
    while (b + 2 <= width * 0.75 && crossAt(b + 2) <= best.cross) b += 2;
    best.gx = (a + b) / 2;
  }
  const twoCol = !!best && best.cross <= total * 0.2 && best.left >= total * 0.15 && best.right >= total * 0.15;
  const gx = twoCol ? best.gx : null;
  for (const s of segs) s.col = s.edge ? 'E' : !twoCol ? 'S' : (s.x0 < gx - 1 && s.x1 > gx + 1) ? 'S' : s.x1 <= gx + 1 ? 'L' : 'R';

  // 6) reading order: top edge → [left column then right column, between full-width items] → bottom edge
  const byY = (a, b) => a.y - b.y || a.x0 - b.x0;
  const topE = segs.filter((s) => s.edge === 'top').sort(byY), botE = segs.filter((s) => s.edge === 'bottom').sort(byY);
  const span = segs.filter((s) => s.col === 'S').sort(byY), L = segs.filter((s) => s.col === 'L').sort(byY), R = segs.filter((s) => s.col === 'R').sort(byY);
  const order = [...topE];
  let li = 0, ri = 0;
  for (const sp of span) {
    while (li < L.length && L[li].y < sp.y) order.push(L[li++]);
    while (ri < R.length && R[ri].y < sp.y) order.push(R[ri++]);
    order.push(sp);
  }
  while (li < L.length) order.push(L[li++]);
  while (ri < R.length) order.push(R[ri++]);
  order.push(...botE);

  // 7) blocks
  const rowCount = new Map();   // how many segments share a row inside one column (tables have several)
  for (const s of segs) { const k = `${s.col}|${round(s.y, 2)}`; rowCount.set(k, (rowCount.get(k) || 0) + 1); }
  const cellsInRow = (s) => rowCount.get(`${s.col}|${round(s.y, 2)}`) || 1;
  const isCaps = (t) => { const l = t.replace(/[^A-Za-z]/g, ''); return l.length >= 4 && l === l.toUpperCase(); };
  const isHeading = (s) => !s.edge && words(s.text) <= 14 && !/[.,;:]$/.test(s.text) && /[A-Za-z]{3}/.test(s.text)
    && (s.size >= body * 1.12 || (isCaps(s.text) && words(s.text) <= 8)
        || (s.font !== bodyFont && s.size >= body * 0.98 && words(s.text) <= 10 && !/-$/.test(s.text)));   // short line in another (usually bold) font

  const blocks = [];
  let cur = null, tableMode = null;
  const close = () => { if (cur) blocks.push(cur); cur = null; };
  const bbox = (s) => [s.x0, s.y - s.size, s.x1, s.y + s.size * 0.25];
  const grow = (b, s) => { b.bbox = [Math.min(b.bbox[0], s.x0), Math.min(b.bbox[1], s.y - s.size), Math.max(b.bbox[2], s.x1), Math.max(b.bbox[3], s.y + s.size * 0.25)]; };
  for (let i = 0; i < order.length; i++) {
    const s = order[i], prev = order[i - 1];
    if (s.edge) { close(); tableMode = null; blocks.push({ type: s.edge === 'top' ? 'header' : 'footer', lines: [s.text], bbox: bbox(s), col: 'E', size: s.size }); continue; }
    const cap = s.text.match(CAPTION);
    if (cap) {
      close();
      cur = { type: 'caption', kind: /^t/i.test(cap[1]) ? 'table' : 'figure', num: cap[2].replace('–', '-'), lines: [s.text], bbox: bbox(s), col: s.col, size: s.size };
      tableMode = cur.kind === 'table' ? { col: s.col, start: blocks.length + 1 } : null;
      continue;
    }
    // table rows: after a TABLE caption, or any row with 3+ cells
    const multi = cellsInRow(s) >= 2;
    const lastRowY = cur?.type === 'table' ? cur.rows[cur.rows.length - 1].y : null;
    const cellWrap = cur?.type === 'table' && s.x0 > cur.bbox[0] + 2 * s.size && s.y - lastRowY <= 1.6 * s.size;   // wrapped text inside a later column
    if ((tableMode && s.col === tableMode.col && (multi || cellWrap)) || cellsInRow(s) >= 3) {
      if (cur?.type === 'caption' && cur.kind === 'table') { blocks.push(cur); cur = null; }
      if (cur?.type !== 'table' || cur.col !== s.col) { close(); cur = { type: 'table', rows: [], bbox: bbox(s), col: s.col, size: s.size }; }
      const last = cur.rows[cur.rows.length - 1];
      if (last && Math.abs(last.y - s.y) <= 0.4 * s.size) { last.cells.push({ x: s.x0, t: s.text }); last.cells.sort((a, b) => a.x - b.x); }
      else cur.rows.push({ y: s.y, cells: [{ x: s.x0, t: s.text }] });
      grow(cur, s); continue;
    }
    if (cur?.type === 'caption' && cur.kind === 'figure' && prev && s.col === cur.col && s.y - prev.y <= s.size * 1.5 && Math.abs(s.size - cur.size) < 0.6 && !isHeading(s)) {
      cur.lines.push(s.text); grow(cur, s); continue;                 // caption running over 2+ lines
    }
    tableMode = null;
    if (isHeading(s)) {
      if (cur?.type === 'heading' && cur.col === s.col && Math.abs(cur.size - s.size) < 0.6 && s.y - prev.y <= s.size * 1.6) { cur.lines.push(s.text); grow(cur, s); continue; }
      close(); cur = { type: 'heading', lines: [s.text], bbox: bbox(s), col: s.col, size: s.size, caps: isCaps(s.text) }; continue;
    }
    const newPara = !cur || cur.type !== 'para' || cur.col !== s.col || Math.abs(cur.size - s.size) > 0.8
      || s.y - prev.y > Math.max(cur.lead || s.size * 1.2, s.size) * 1.25 || s.x0 > cur.x0 + s.size * 0.8;
    if (newPara) { close(); cur = { type: 'para', lines: [s.text], bbox: bbox(s), col: s.col, size: s.size, x0: s.x0 }; }
    else { cur.lead = cur.lead || s.y - prev.y; cur.lines.push(s.text); grow(cur, s); }
  }
  close();
  for (const b of blocks) {
    if (b.type === 'table') { b.rows = b.rows.map((r) => r.cells.map((c) => c.t)); b.lines = b.rows.map((r) => r.join('\t')); }
    delete b.x0; delete b.lead;
    b.bbox = b.bbox.map((v) => Math.round(v * 10) / 10);
  }

  // 8) texts: raw = everything in reading order, exactly as printed (line breaks kept, hyphens kept)
  const raw_text = blocks.map((b) => b.lines.join('\n')).join('\n\n');
  const numbers = [];
  for (const s of segs.filter((x) => x.edge)) for (const m of s.text.matchAll(/(?:^|\s|page\s*)(\d{1,5})(?=\s|$)/gi)) numbers.push(+m[1]);
  return { raw_text, blocks, columns: twoCol ? 2 : 1, gutter: gx ? Math.round(gx) : null, bodySize: body, numbers, chars: total, width, height };
}

function emptyPage() { return { raw_text: '', blocks: [], columns: 1, gutter: null, bodySize: 0, numbers: [], chars: 0 }; }

// Text for search / AI only: no running headers or page numbers, hyphenated line breaks joined, paragraphs on one line.
export function cleanText(blocks, running = () => false) {
  const out = [];
  for (const b of blocks) {
    if ((b.type === 'header' || b.type === 'footer') && running(b)) continue;
    if (b.type === 'table') { out.push(b.rows.map((r) => r.join(' | ')).join('\n')); continue; }
    let t = '';
    for (const line of b.lines) {
      if (!t) t = line;
      else if (/[A-Za-z]-$/.test(t) && /^[a-z]/.test(line)) t = t.slice(0, -1) + line;     // "decon-" + "tamination"
      else t += ' ' + line;
    }
    out.push(t);
  }
  return out.join('\n\n');
}

// OCR result (plain lines) → the same page shape
export function ocrPage(lines, width, height) {
  const blocks = [{ type: 'para', lines, bbox: [0, 0, width, height], col: 'S', size: 0 }];
  return { raw_text: lines.join('\n'), blocks, columns: 1, gutter: null, bodySize: 0, numbers: [], chars: lines.join('').length, width, height };
}
