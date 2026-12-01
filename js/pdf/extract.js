// Reads a PDF in the browser with pdf.js (bundled in /vendor/pdfjs, Apache-2.0).
// Pages without a text layer (scans) can be read with tesseract.js OCR, loaded only when needed.
let pdfjsP = null;
function loadPdfjs() {
  pdfjsP ||= import('../../vendor/pdfjs/pdf.min.mjs').then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
    return m;
  });
  return pdfjsP;
}

export async function openPdf(file) {
  const pdfjs = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  return pdfjs.getDocument({ data, isEvalSupported: false }).promise;
}

// Returns lines for one page: [{ text, size, y }] in reading order, plus whether the page looks scanned.
export async function pageLines(doc, n) {
  const page = await doc.getPage(n);
  const tc = await page.getTextContent();
  const lines = [];
  let cur = null;
  for (const it of tc.items) {
    if (!('str' in it)) continue;
    const size = Math.round(Math.hypot(it.transform[2], it.transform[3]) * 10) / 10 || it.height || 10;
    const y = it.transform[5];
    if (cur && Math.abs(y - cur.y) > Math.max(2, size * 0.5)) { lines.push(cur); cur = null; }
    if (!cur) cur = { text: '', size: 0, y, chars: 0 };
    if (it.str) {
      const needSpace = cur.text && !cur.text.endsWith(' ') && !it.str.startsWith(' ');
      cur.text += (needSpace ? ' ' : '') + it.str;
      if (it.str.trim()) { cur.size = Math.max(cur.size, size); cur.chars += it.str.length; }
    }
    if (it.hasEOL) { lines.push(cur); cur = null; }
  }
  if (cur) lines.push(cur);
  const out = lines.map((l) => ({ text: l.text.replace(/\s+/g, ' ').trim(), size: l.size, y: l.y })).filter((l) => l.text);
  const chars = out.reduce((a, l) => a + l.text.length, 0);
  page.cleanup();
  return { lines: out, scanned: chars < 25 };
}

// ---- OCR fallback (tesseract.js, Apache-2.0). Needs internet the first time it is used. ----
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let tessP = null, worker = null;
function loadTesseract() {
  tessP ||= new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve(window.Tesseract);
    const s = document.createElement('script');
    s.src = TESS_URL; s.async = true;
    s.onload = () => resolve(window.Tesseract);
    s.onerror = () => { tessP = null; reject(new Error('Could not load the OCR reader (needs internet the first time).')); };
    document.head.appendChild(s);
  });
  return tessP;
}

export async function ocrPage(doc, n) {
  const T = await loadTesseract();
  worker ||= await T.createWorker('eng');
  const page = await doc.getPage(n);
  const vp = page.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = vp.width; canvas.height = vp.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  const { data } = await worker.recognize(canvas);
  page.cleanup();
  canvas.width = canvas.height = 0;
  return data.text.split('\n').map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).map((text, i) => ({ text, size: 0, y: -i }));
}

export async function stopOcr() { if (worker) { await worker.terminate(); worker = null; } }
