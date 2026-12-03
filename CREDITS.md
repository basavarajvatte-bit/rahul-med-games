# Credits & licences

MedQuest is original code. Every list below must stay complete when something new is added.

## Libraries
| Library | Used for | Licence | Status |
|---|---|---|---|
| pdf.js (pdfjs-dist 6.2.108, legacy build) | Reading PDF text in the browser | Apache-2.0 (`vendor/pdfjs/LICENSE`) | **Bundled** in `vendor/pdfjs/`, works offline |
| tesseract.js 5.1.1 | OCR for scanned PDF pages only | Apache-2.0 | **Not bundled** (could not be downloaded in the build environment). Loaded from jsDelivr only when a scanned page is found, so it needs internet the first time. |
| ts-fsrs | Spaced repetition (Revise queue) | MIT | **Not used yet** — could not be downloaded in the build environment. `js/srs.js` is MedQuest's own implementation of the published FSRS-4.5 formulas and default parameters; it can be swapped for ts-fsrs later. |
| KAPLAY | Was requested for Answer Shooter | MIT | **Not used yet** — package downloads were blocked in the build environment, so Answer Shooter uses MedQuest's own canvas code instead. Can be switched in later. |

## Online services (optional)
| Service | Used for | Notes |
|---|---|---|
| Supabase (free tier) | Online leaderboards, friends, challenges | Project *study-companion*, `mq_*` tables; only nickname, friend code and scores are stored. |
| Google Gemini API | AI mode of PDF → Questions | Uses the student's own free key, saved only on their device. Only the text of the chosen pages is sent. |

## Graphics
All pictures are drawn in code from simple shapes (canvas / SVG): the Label It diagrams (heart, brachial plexus, cranial nerves — simplified schematics), the doctor runner, pill bottles, syringes,
virus blobs, balloons, the syringe-blaster, app icons. No image files from other sources.
Emoji are the device's own system emoji.

## Sounds
All sound effects are generated live with the Web Audio API (`js/fx.js`). No audio files.

## Ideas / references (no code or assets copied)
- Chromium offline "T-Rex runner" (BSD licence) — game-feel reference for Medi Runner only.
  No Google sprites, code or branding.
- OpenLabyrinth, Diagnosis game (GPL / non-commercial) — ideas only, no code.

## Content
All questions are written originally for MedQuest. Reference books are cited by name and chapter only.
