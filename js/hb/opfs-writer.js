// Saves a PDF into the device's private file area (OPFS) from a worker.
// Safari can only write OPFS files this way (createSyncAccessHandle works only inside workers).
self.onmessage = async (e) => {
  const { name, file } = e.data;
  let h = null;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('hb-books', { create: true });
    const fh = await dir.getFileHandle(name, { create: true });
    h = await fh.createSyncAccessHandle();
    h.truncate(0);
    const STEP = 4 * 1048576;
    for (let at = 0; at < file.size; at += STEP) {
      const buf = new Uint8Array(await file.slice(at, at + STEP).arrayBuffer());
      let done = 0;
      while (done < buf.length) done += h.write(buf.subarray(done), { at: at + done });
    }
    h.flush();
    const size = h.getSize();
    h.close(); h = null;
    self.postMessage({ ok: size === file.size, size });
  } catch (err) {
    try { h?.close(); } catch { /* ignore */ }
    self.postMessage({ ok: false, error: String(err?.message || err) });
  }
};
