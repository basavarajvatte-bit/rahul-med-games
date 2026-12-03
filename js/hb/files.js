// Keeps the uploaded PDF files on this device: Origin Private File System (OPFS) when the browser
// supports writing to it, otherwise as a Blob inside IndexedDB. Also storage usage + "persistent storage".
import { hdb } from './db.js';

const DIR = 'hb-books';

async function opfsDir() {
  if (!navigator.storage?.getDirectory) return null;
  try { const root = await navigator.storage.getDirectory(); return await root.getDirectoryHandle(DIR, { create: true }); }
  catch { return null; }
}

function writeInWorker(name, file) {
  return new Promise((resolve) => {
    let w;
    try { w = new Worker(new URL('./opfs-writer.js', import.meta.url)); } catch { return resolve(false); }
    const t = setTimeout(() => { w.terminate(); resolve(false); }, 10 * 60 * 1000);
    w.onmessage = (e) => { clearTimeout(t); w.terminate(); resolve(!!e.data.ok); };
    w.onerror = () => { clearTimeout(t); w.terminate(); resolve(false); };
    w.postMessage({ name, file });
  });
}

// returns 'opfs' or 'idb'. Checks that the saved copy has the full size.
export async function saveBookFile(bookId, file) {
  const name = `${bookId}.pdf`;
  const dir = await opfsDir();
  if (dir) {
    try {
      const fh = await dir.getFileHandle(name, { create: true });
      if (fh.createWritable) {                                   // Chrome / Android
        const w = await fh.createWritable();
        await w.write(file); await w.close();
        if ((await fh.getFile()).size === file.size) return 'opfs';
      }
    } catch { /* try the worker way */ }
    if (await writeInWorker(name, file)) return 'opfs';          // Safari / iPad
    try { await dir.removeEntry(name); } catch { /* nothing saved */ }
  }
  // last choice: a copy of the bytes inside IndexedDB (a fresh Blob, not the picked File, which Safari may lose)
  const blob = new Blob([await file.arrayBuffer()], { type: 'application/pdf' });
  await hdb.put('blobs', { id: bookId, blob, size: file.size });
  return 'idb';
}

export async function readBookFile(bookId) {
  const dir = await opfsDir();
  if (dir) {
    try { const fh = await dir.getFileHandle(`${bookId}.pdf`); const f = await fh.getFile(); if (f.size) return f; } catch { /* not in OPFS */ }
  }
  const rec = await hdb.get('blobs', bookId);
  if (!rec?.blob) return null;
  try { await rec.blob.slice(0, 8).arrayBuffer(); return rec.blob; }   // make sure the browser can still read it
  catch { return null; }
}

export async function deleteBookFile(bookId) {
  const dir = await opfsDir();
  if (dir) { try { await dir.removeEntry(`${bookId}.pdf`); } catch { /* not there */ } }
  await hdb.del('blobs', bookId);
}

export async function storageInfo() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {};
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  return { used: est.usage || 0, quota: est.quota || 0, persisted };
}

export async function askPersistent() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}

export const mb = (b) => (b / 1048576).toFixed(b > 100 * 1048576 ? 0 : 1) + ' MB';
