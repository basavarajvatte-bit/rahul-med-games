# MedQuest 🩺⚡

Free, mobile-first game app for MBBS / NEET PG students — learn medicine by playing.
Plain HTML + CSS + JavaScript, installable PWA, works offline, hosted on GitHub Pages.

**Made by Dr. Rahul.**

## Phase status
- [x] Phase 1 – Setup, PWA, Home screen, JSON content system, **Quiz Blitz**
- [x] Extra – **Medi Runner** (endless runner: +4 right, −4 wrong, stop any time; retry of missed questions, pause, local high scores)
- [x] Extra – **Answer Shooter** (shoot the balloon with the right answer; endless, moving targets, golden streak bonus)
- [x] Phase 2 – XP / levels / streak / badges, Revise queue (spaced repetition), stats & weak topics
- [x] **Curated Question Bank** – no PDF upload; questions are written once from free sources, ship inside the app and play instantly offline (see below)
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
js/admin/*.js         Admin: local changes, bulk-text parser, screens (bank.js = verify bank questions by topic)
js/bank/*.js          Question-bank loader (index + lazy chapter files + IndexedDB cache), game adapter, topic search synonyms, picker/empty/coverage screens
js/ask.js             Ask Harrison placeholder (reconnects to the bank in a later phase)
data/bank/            the question bank: index.json, progress.json, <part>/<chapter>.json
tools/validate_bank.py  validates the whole bank (run before every commit)
js/online.js          Online leaderboard, friends, challenges (Supabase RPC calls)
tools/apply_admin_export.py  merges an Admin export (approvals, edits, flags, reports) into data/*.json and data/bank/*.json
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

## Question bank
- **Bank-only rule:** games read only from `data/bank`. The old sample questions in `data/<subject>/` stay hidden unless Settings → *Show old sample questions* is ON (Label It always uses our own drawn diagrams).
- `data/bank/index.json` lists parts → chapters → topics with per-format counts and a cache version `v`; each chapter is one small file `data/bank/<part>/<chapter>.json` (`{ "items": [...] }`), loaded on first use and cached in IndexedDB, so the second start is instant and works offline. **Bump `v` of a chapter and `VERSION` in `sw.js` whenever bank files change.**
- Formats → games: `options3` Medi Runner + Answer Shooter · `options4` Quiz Blitz, Boss, Daily · `truefalse` Swipe · `fillgap` Fill the Gap · `pairs` (≥ 4) Match · `order` Code Blue · `lab` Lab Detective · `case` Diagnose the Patient. 4-option items are trimmed to 3 for the runner/shooter when 3-option items are scarce.
- Item fields: `id, part, chapter, topic, topic_heading, format, question|statement|pairs|steps|case|vignette, options3|options4, answer, explanation, pearl, key_fact, sources[{name,url,licence,accessed}], quote?, difficulty 1–3, fact_type, confidence high|check, verified, tags`.
- Questions are written in our own words from freely reusable sources (see `SOURCES.md`); every question shows its real source. Topic names are plain Internal Medicine topics — nothing is quoted from or attributed to any textbook.
- **Always run `python3 tools/validate_bank.py` before committing bank changes.** `data/bank/progress.json` is the resume list for new sessions.
- Doctor workflow: Settings → *Admin — bank ke sawal verify karo* → pick topic → Verify / Edit / Wrong, or approve the whole topic → Admin home → Export → `python3 tools/apply_admin_export.py <file>`.
- Players: 🚩 *Report wrong* hides a question on that device at once and is included in the Admin export; Settings → *Offline ke liye sab download karo* fetches every chapter file.
