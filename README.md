# MedQuest 🩺⚡

Free, mobile-first game app for MBBS / NEET PG students — learn medicine by playing.
Plain HTML + CSS + JavaScript, installable PWA, works offline, hosted on GitHub Pages.

**Made by Dr. Rahul.**

## Phase status
- [x] Phase 1 – Setup, PWA, Home screen, JSON content system, **Quiz Blitz**
- [x] Extra – **Medi Runner** (endless runner: +4 right, −4 wrong, stop any time; retry of missed questions, pause, local high scores)
- [x] Extra – **Answer Shooter** (shoot the balloon with the right answer; endless, moving targets, golden streak bonus)
- [x] Phase 2 – XP / levels / streak / badges, Revise queue (spaced repetition), stats & weak topics
- [x] Extra – **PDF → Questions** (offline or Gemini AI, Review screen, decks, export/import)
- [x] Phase 3 – Drug Match, True/False Swipe, Fill the Gap
- [x] Phase 4 – Diagnose the Patient (5 cases)
- [x] Phase 5 – Lab Detective (18 reports), Code Blue (4 emergencies)
- [x] Phase 6 – Label It (heart, brachial plexus, cranial nerves), Boss Battle (weekly), Daily Challenge (WhatsApp share)
- [x] Phase 7 – Admin screen (verify / edit / flag / bulk add / export)
- [x] Phase 8 – Online: nickname login (no email), leaderboards (Medi Runner, Answer Shooter, Daily — today / week / all time, everyone / friends), friends by code, "Challenge a friend" with the same question set

## Folder layout
```
index.html            app page
css/style.css         all styles (dark + light)
js/app.js             screens + game list
js/store.js           progress saved on device (localStorage)
js/content.js         loads questions from /data
js/fx.js              sound + vibration
js/games/quizblitz.js Quiz Blitz game
js/games/medirunner.js Medi Runner game (canvas)
js/games/shooter.js   Answer Shooter game (canvas)
js/games/drugmatch.js Drug Match (card flip)
js/games/swipe.js     True/False Swipe
js/games/fillgap.js   Fill the Gap (type or pick)
js/games/diagnose.js  Diagnose the Patient (virtual patient cases)
js/games/labdetective.js Lab Detective (labs, ABG, ECG descriptions)
js/games/codeblue.js  Code Blue (timed emergency steps)
js/games/labelit.js   Label It (tap the part)
js/diagrams.js        the hand-drawn SVG diagrams for Label It
js/games/boss.js      Boss Battle (weekly boss rotation)
js/games/daily.js     Daily Challenge (same 10 questions per day for everyone)
js/scoring.js         shared scoring + session saving
js/srs.js             spaced-repetition scheduler (FSRS-4.5 formulas)
js/revise.js          Revise queue screen
js/stats.js           My progress: level, badges, subjects, weak topics
js/idb.js             IndexedDB storage for PDF decks
js/admin/*.js         Admin: local changes, bulk-text parser, screens
js/online.js          Online leaderboard, friends, challenges (Supabase RPC calls)
tools/apply_admin_export.py  merges an Admin export into data/*.json
js/pdf/*.js           PDF reading, cleaning, offline + AI question makers, validation, screens
vendor/pdfjs/         pdf.js (Apache-2.0)
prompts/              AI prompt text
js/result.js          shared result screen
data/index.json       list of subjects → topics → file
data/<subject>/<topic>.json   the questions
sw.js                 offline cache (bump VERSION after changes)
```

## How to add questions
1. Open (or create) `data/<subject>/<topic>.json`, e.g. `data/pharmacology/ans.json`.
2. Add an item to the `questions` list:

```json
{
  "id": "pharm-ans-011",
  "subject": "Pharmacology",
  "topic": "Autonomic Nervous System",
  "type": "mcq",
  "difficulty": 2,
  "question": "Your question text?",
  "options": ["Option A", "Option B", "Option C", "Option D"],
  "answer": 1,
  "explanation": "2–3 lines on why the answer is right.",
  "reference": { "book": "KD Tripathi, Essentials of Medical Pharmacology", "chapter": "Anticholinesterases" },
  "tags": ["antidote"],
  "verified": false
}
```

Rules:
- `answer` is the **position** of the right option, counting from **0** (0 = first option, 1 = second…).
- `difficulty`: 1 easy, 2 medium, 3 hard.
- `id` must be unique.
- New items always start with `"verified": false`; a doctor sets it to `true` after checking.
- Write original questions only — never copy textbook or question-bank text.
### Other question types (same topic file, different `type`)
- **True/False** (Swipe): `"type": "truefalse"`, `"options": ["True", "False"]`, `"answer": 0` for true or `1` for false.
- **Fill the gap**: `"type": "fillgap"`, put `_____` in the sentence, give 3 `options`, `answer` = position of the right one,
  and `"accept": ["other spellings", "abbreviations"]` for typed answers (UK/US spellings and small typos are handled automatically).
- **Drug Match** set: `"type": "match"`, `"labels": ["Drug", "Antidote"]`, `"pairs": [["Opioids", "Naloxone"], ...]` (8–12 pairs; 6 are used per game). Keep card text short (2–3 words).

- **Patient case** (Diagnose the Patient): `"type": "case"` in `data/medicine/cases.json` — presenting complaint, vitals,
  `steps` (history / exam / tests, each with `result`, `min` time, `pts` cost and `key: true` for essential steps plus a `miss` note),
  `critical` (minutes before the patient worsens + what happens), `diagnosis` (4 options) and `management` (4 options, each with `pts` and an `outcome` story).

- **Lab report** (Lab Detective): `"type": "lab"`, `context`, `panel` rows `[name, value, unit, normal range, "H"|"L"|""]`, optional `ecg` text, 4 `options`, `answer`.
- **Emergency** (Code Blue): `"type": "code"`, `scene`, `rhythm`, `seconds` per decision, and ordered `steps` (`prompt`, 4 `options`, `answer`, `why`, `after` = new situation).

- **Diagram set** (Label It): `"type": "label"`, `diagram` = a key in `js/diagrams.js`, `prompts` = `[{ "q": "Tap the left ventricle.", "part": "lv", "why": "..." }]`.

The Daily Challenge picks 10 built-in questions using the India date as a seed, so every phone gets the same set on the same day (as long as everyone has the same app version).

The tools that build the starter data live outside the app; `data/index.json` lists, for every topic, how many questions of each type it has (`"types"`), which decides which games show that topic.

3. **New topic file?** Also add it to that subject's `topics` list in `data/index.json`:
   `{ "id": "ans", "name": "Autonomic Nervous System", "file": "pharmacology/ans.json", "count": 10 }`
4. Bump `VERSION` in `sw.js` (e.g. `medquest-v2`) so installed apps refresh.

(Phase 7 will add an Admin screen with a "Bulk add" box so questions can be pasted as plain text.)

## Admin (for doctors)
Settings → **🛠 Admin**. Check questions (filter by subject/topic/type/status, search), **✔ Verify**, **✏ Edit**, **🚩 Flag wrong**
(flagged questions are hidden from all games), and **➕ Bulk add** by pasting plain text (format shown in the app).
Changes apply on that device at once. To make them live for everyone: **Export changes** → send the `.json` file to the developer →
`python3 tools/apply_admin_export.py medquest-admin-YYYY-MM-DD.json` → commit → bump `VERSION` in `sw.js`.
`data/*.json` is the source of truth for all questions.

## Online (Supabase, free tier)
Home → **🌐 Online leaderboard & friends**. A player picks a nickname; the app keeps a secret player code on the phone
(the server stores only its hash) — no email or password. Scores from Medi Runner, Answer Shooter and the Daily Challenge
are sent automatically (kept in an outbox while offline). Friends add each other with an 8-letter friend code.
After a Medi Runner race (built-in questions only) **⚔️ Challenge a friend** makes a link; the friend gets the same questions
in the same order (every race is driven by a seed).
Database: Supabase project *study-companion*, tables `mq_*`. The tables cannot be read directly; the app calls only the
`mq_*` database functions (join, submit, board, friends, challenges), which check the player code and score limits.

## Make questions from a PDF (in the app)
Home → **📄 Make questions from a PDF** → Upload → choose pages → Offline or AI → **Review** (✔ Approve / ✏ Edit / 🗑 Delete).
Only approved questions are played. Each PDF becomes a **deck** (My PDF decks: rename, export/import `.json`, delete).
In any game's picker, **Play from** lets you choose All questions, My PDF decks, or one deck.
- Offline mode: simple pattern-based questions (marked *auto-simple*).
- AI mode: Settings → *AI question maker* → paste your free Google Gemini key. The prompt is in `prompts/pdf_questions.txt`.
- The PDF itself is never stored; only questions + page numbers are kept (in IndexedDB on the device).

## Licence notes
See CREDITS.md for every library and asset.

Original code. Medi Runner's game feel is inspired by the BSD-licensed Chromium offline runner; no code, sprites or Google branding are used (the doctor, pill bottle, syringe and virus are drawn from simple shapes). Ideas only (no code) taken from OpenLabyrinth / other GPL or non-commercial projects.
Spaced repetition (Phase 2) will use the MIT-licensed `ts-fsrs` library.

## 📕 Harrison Brain (Phase B1 — Book Library)
- Home → **Harrison Brain** → **Add Book Part (PDF)**. Pick one or many chapter/part PDFs of your own book.
- The app reads every page once on your device (two-column order, headers/footers, headings, tables, figure captions) and keeps the exact text. Pause/Resume works, and it continues after the app is closed. Done pages are never read again.
- Printed page numbers are found automatically (offset = printed − PDF page). Fix them in **Check page mapping**.
- Backup saves page texts and fixes to a file on your device (PDFs not included). Personal study only.
- Privacy: book files, page text and backups are never uploaded and are blocked from git by `.gitignore`. Tests use `tools/hb_dummy_pdf.py`, a dummy book written for tests.

## 🩺 Talk to Harrison (AI chat)
- Tap the big **Harrison** button in the bottom bar (or type in "Ask Harrison anything" on Home).
- "Harrison (AI)" is an AI teacher inspired by Dr. Tinsley R. Harrison's bedside style. It is not the real person and answers only from your uploaded book pages, with page chips like [p. 1621].
- Book search runs on the device (keyword BM25 + re-rank). Only small excerpts go to your own Gemini key, after a one-time notice. Numbers not found in the book are hidden and the sentence is marked ⚠. A badge shows how many sentences were verified.
- "page 25 pe kya likha hai" shows the exact stored page text (never AI-rewritten).
- Modes: Ask, Teach me, Viva, Ward Round, Page talk, Quick answer. Also: quiz cards, "Make a game" (8 MCQs → Medi Runner / Answer Shooter), voice in/out, saved chats with search.
- Without a key, or when offline, it shows matching book lines instead of an AI answer.

## 🗣 Harrison Commands ("say it → Harrison does it")
- In the Harrison chat, type or speak things like "Dengue pe runner game chalao", "Poisoning ke antidote ka match the pair banao", "Page 25 se 30 tak 15 MCQ do", "Is page ke flashcards", "Heart failure padhao, phir 10 MCQ, phir runner".
- `js/hb/actions.js` = Action Registry + offline Hinglish/English parser (+ Gemini function calling when the parser is unsure). `js/hb/actrun.js` = topic resolution (topic / pages / table / this page / this chapter / just read / random), generation (saved deck → AI → offline from tables and sentences), validation, decks, launching.
- Prompts: `prompts/harrison_agent.txt`, `prompts/actions/*.txt`. Type "/" in the chat for the command menu, ❓ for help. Parser test screen: `#/ask/tests`.
- Games open full screen and show "🩺 Back to Harrison" on the result screen, which posts a result card with mistakes to discuss.

## 📗 Harrison Question Bank (Phase Q1)
- Rule: every game gets questions ONLY from the Harrison Question Bank (IndexedDB store `qbank` on the device; never committed). The 154 built-in sample questions are tagged `source: "sample"` and hidden unless Settings → "Show non-Harrison questions" is ON (default OFF).
- Every bank item carries chapter no/title, heading path, printed page (attached by code from the page metadata) and the exact source sentence.
- Before each game: Harrison picker (chapters from the Book Map with "N questions ready / Not prepared", topic search, page range, "Jo maine padha", "Meri galtiyan", "Mixed"). No questions → "Prepare now" / "Upload".
- "⚙ Prepare" makes a chapter's questions in batches of 3 pages (AI or offline), with code quality checks (no "according to the text", no all/none of the above, no near-duplicates) and a rejection log. Phase Q2 adds facts → questions → AI judge.

## Auto-prepare (no Prepare buttons)
After a PDF is read, `js/hb/autoprep.js` makes questions for every chapter by itself, one chapter and one 3-page batch at a time (one AI call per batch, or the offline generator when there is no key / the free limit is hit). It pauses while a game is running, waits out Gemini limits (20 min → 1 h → 3 h → 6 h), resumes after a restart from the saved batch, and upgrades offline-only chapters when a key is added. It only works while the app is open. Games start at once: Harrison questions first, built-in samples top up while the bank is still small.
