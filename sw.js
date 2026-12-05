// Offline support. Bump VERSION whenever files change so phones get the update.
const VERSION = 'medquest-v23';
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/app.js', 'js/store.js', 'js/content.js', 'js/fx.js', 'js/games/quizblitz.js', 'js/games/medirunner.js', 'js/games/shooter.js', 'js/games/drugmatch.js', 'js/games/swipe.js', 'js/games/fillgap.js', 'js/games/diagnose.js', 'js/games/labdetective.js', 'js/games/codeblue.js', 'js/games/labelit.js', 'js/games/boss.js', 'js/games/daily.js', 'js/diagrams.js', 'js/admin/data.js', 'js/admin/parse.js', 'js/admin/screens.js', 'js/online.js', 'js/result.js', 'js/scoring.js', 'js/srs.js', 'js/revise.js', 'js/stats.js', 'js/idb.js',
  'js/pdf/extract.js', 'js/pdf/clean.js', 'js/pdf/offline.js', 'js/pdf/validate.js', 'js/pdf/ai.js', 'js/pdf/jobs.js', 'js/pdf/screens.js',
  'js/hb/db.js', 'js/hb/files.js', 'js/hb/layout.js', 'js/hb/layout-worker.js', 'js/hb/opfs-writer.js', 'js/hb/ingest.js', 'js/hb/screens.js', 'js/hb/search.js', 'js/hb/chat.js', 'js/hb/chatui.js', 'js/hb/actions.js', 'js/hb/actrun.js', 'js/hb/qbank.js', 'js/hb/prepare.js', 'js/hb/picker.js', 'js/hb/autoprep.js', 'prompts/harrison_qbank/write_all.txt', 'prompts/harrison_agent.txt', 'prompts/actions/mcq.txt', 'prompts/actions/pairs.txt', 'prompts/actions/flashcard.txt', 'prompts/actions/viva.txt', 'prompts/actions/summary.txt', 'prompts/actions/compare.txt', 'prompts/actions/mnemonic.txt', 'prompts/harrison_persona.txt', 'prompts/answer.txt', 'icons/harrison.svg',
  'prompts/pdf_questions.txt', 'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'data/index.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(SHELL);
    // Pre-cache every topic file listed in data/index.json so all questions work offline.
    try {
      const idx = await (await fetch('data/index.json')).json();
      const files = idx.subjects.flatMap((s) => s.topics.map((t) => 'data/' + t.file));
      await cache.addAll(files);
    } catch { /* will be cached on first use instead */ }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== VERSION) await caches.delete(key);
    self.clients.claim();
  })());
});

// Network first (fresh content when online), cache fallback (works offline).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;   // API calls go straight to the network
  e.respondWith((async () => {
    try {
      const res = await fetch(e.request);
      if (res.ok) (await caches.open(VERSION)).put(e.request, res.clone());
      return res;
    } catch {
      return (await caches.match(e.request, { ignoreSearch: true })) || caches.match('index.html');
    }
  })());
});
