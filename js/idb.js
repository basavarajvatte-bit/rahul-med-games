// Tiny IndexedDB wrapper for PDF decks (they can be large, so not in localStorage).
// Stores: decks {id,...}, questions {id, deckId, status, ...}, jobs {id = deckId, chunks, next, ...}
const DB = 'medquest-decks', VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('decks', { keyPath: 'id' });
      db.createObjectStore('questions', { keyPath: 'id' }).createIndex('deckId', 'deckId');
      db.createObjectStore('jobs', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
  });
  return dbp;
}

const done = (tx) => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error); });
const result = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const idb = {
  async get(store, key) { const db = await open(); return result(db.transaction(store).objectStore(store).get(key)); },
  async all(store) { const db = await open(); return result(db.transaction(store).objectStore(store).getAll()); },
  async byDeck(deckId) { const db = await open(); return result(db.transaction('questions').objectStore('questions').index('deckId').getAll(deckId)); },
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
  async deleteDeck(deckId) {
    const qs = await idb.byDeck(deckId);
    const db = await open(), tx = db.transaction(['decks', 'questions', 'jobs'], 'readwrite');
    tx.objectStore('decks').delete(deckId); tx.objectStore('jobs').delete(deckId);
    for (const q of qs) tx.objectStore('questions').delete(q.id);
    return done(tx);
  }
};

export const uid = (p = '') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
