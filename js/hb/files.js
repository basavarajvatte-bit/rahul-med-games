// Keeps the uploaded PDF files on this device: Origin Private File System (OPFS) when the browser
// supports writing to it, otherwise as a Blob inside IndexedDB. Also storage usage + "persistent storage".
import { hdb } from './db.js';

const DIR = 'hb-books';

async function opfsDir() {
  if (!navigator.storage?.getDirectory) return null;
  try { const root = await navigator.storage.getDirectory(); return await root.getDirectoryHandle(DIR, { create: true }); }
  catch { return null; }
}

// returns 'opfs' or 'idb'
export async function saveBookFile(bookId, file) {
  const dir = await opfsDir();
  if (dir) {
    try {
      const fh = await dir.getFileHandle(`${bookId}.pdf`, { create: true });
      if (fh.createWritable) {
        const w = await fh.createWritable();
        await w.write(file); await w.close();
        return 'opfs';
      }
    } catch { /* fall back below */ }
  }
  await hdb.put('blobs', { id: bookId, blob: file });
  return 'idb';
}

export async function readBookFile(bookId) {
  const dir = await opfsDir();
  if (dir) {
    try { const fh = await dir.getFileHandle(`${bookId}.pdf`); const f = await fh.getFile(); if (f.size) return f; } catch { /* not in OPFS */ }
  }
  const rec = await hdb.get('blobs', bookId);
  return rec?.blob || null;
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
