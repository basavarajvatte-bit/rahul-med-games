// Web Worker: runs page layout analysis off the main thread so the screen never freezes.
import { analyzePage } from './layout.js';

self.onmessage = (e) => {
  const { id, page } = e.data;
  try { self.postMessage({ id, result: analyzePage(page) }); }
  catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};
