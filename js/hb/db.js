// Harrison Brain storage (this device only; nothing here is ever uploaded).
// IndexedDB "medquest-hb":
//   books  { id, title, file, size, pages, part, chapter, outline[], status, offset, created, ... }
//   pages  { key: "<bookId>:<n>", bookId, n, printed, raw_text, clean_text, blocks[], columns, ocr, hash, ... }
//   jobs   { id: bookId, next, startedAt, msPerPage }
//   blobs  { id: bookId, blob }   ← only used when OPFS is not available
//   chats  { id, title, mode, updated, msgs[] }   ← Harrison chat history
//   meta   { k, v }   ← backup mirror of small state (prepare progress)
//   qbank  { id, source, bookId, chapter_no, … }   ← Harrison Question Bank (Phase Q1)
const DB = 'medquest-hb', VERSION = 4;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result, have = (n) => db.objectStoreNames.contains(n);
      if (!have('books')) db.createObjectStore('books', { keyPath: 'id' });
      if (!have('pages')) db.createObjectStore('pages', { keyPath: 'key' }).createIndex('bookId', 'bookId');
      if (!have('jobs')) db.createObjectStore('jobs', { keyPath: 'id' });
      if (!have('blobs')) db.createObjectStore('blobs', { keyPath: 'id' });
      if (!have('chats')) db.createObjectStore('chats', { keyPath: 'id' });
      if (!have('meta')) db.createObjectStore('meta', { keyPath: 'k' });
      if (!have('qbank')) { const q = db.createObjectStore('qbank', { keyPath: 'id' }); q.createIndex('chKey', 'chKey'); q.createIndex('bookId', 'bookId'); }
    };
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => { db.close(); dbp = null; }; resolve(db); };
    req.onerror = () => { dbp = null; reject(req.error); };
  });
  return dbp;
}
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });
const result = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const hdb = {
  async get(store, key) { const db = await open(); return result(db.transaction(store).objectStore(store).get(key)); },
  async all(store) { const db = await open(); return result(db.transaction(store).objectStore(store).getAll()); },
  async put(store, ...items) {
    const db = await open(), tx = db.transaction(store, 'readwrite'), os = tx.objectStore(store);
    for (const it of items.flat()) os.put(it);
    return done(tx);
  },
  async del(store, ...keys) {
    const db = await open(), tx = db.transaction(store, 'readwrite'), os = tx.objectStore(store);
    for (const k of keys.flat()) os.delete(k);
    return done(tx);
  },
  page: (bookId, n) => hdb.get('pages', `${bookId}:${n}`),
  async pageKeys(bookId) {
    const db = await open();
    return result(db.transaction('pages').objectStore('pages').index('bookId').getAllKeys(bookId));
  },
  // calls fn(page) for every stored page of a book, in batches (keeps memory low for big books)
  async eachPage(bookId, fn, batch = 100) {
    const keys = (await hdb.pageKeys(bookId)).sort((a, b) => +a.split(':')[1] - +b.split(':')[1]);
    for (let i = 0; i < keys.length; i += batch) {
      const db = await open(), os = db.transaction('pages').objectStore('pages');
      const pages = await Promise.all(keys.slice(i, i + batch).map((k) => result(os.get(k))));
      for (const p of pages) if (p) await fn(p);
    }
  },
  async deleteBook(bookId) {
    const keys = await hdb.pageKeys(bookId);
    const db = await open(), tx = db.transaction(['books', 'pages', 'jobs', 'blobs'], 'readwrite');
    tx.objectStore('books').delete(bookId); tx.objectStore('jobs').delete(bookId); tx.objectStore('blobs').delete(bookId);
    for (const k of keys) tx.objectStore('pages').delete(k);
    return done(tx);
  }
};

// small fast string hash (FNV-1a, 32-bit) for "has this page changed?"
export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}
