# Credits & licences

MedQuest is original code. Every list below must stay complete when something new is added.

## Libraries
| Library | Used for | Licence | Status |
|---|---|---|---|
| ts-fsrs | Spaced repetition (Revise queue) | MIT | **Not used yet** — could not be downloaded in the build environment. `js/srs.js` is MedQuest's own implementation of the published FSRS-4.5 formulas and default parameters; it can be swapped for ts-fsrs later. |
| KAPLAY | Was requested for Answer Shooter | MIT | **Not used yet** — package downloads were blocked in the build environment, so Answer Shooter uses MedQuest's own canvas code instead. Can be switched in later. |

## Online services (optional)
| Service | Used for | Notes |
|---|---|---|
| Supabase (free tier) | Online leaderboards, friends, challenges | Project *study-companion*, `mq_*` tables; only nickname, friend code and scores are stored. |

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
All questions are written originally for MedQuest, in our own words, from freely reusable sources. Every question shows its real source (name + link), and the full list with licences and access dates is in `SOURCES.md`.
- Topic names are plain Internal Medicine topics. No question, text or fact is attributed to any specific textbook.
- "Harrison (AI)" (coming back in a later phase) is an AI teacher in a warm bedside style, inspired by Dr. Tinsley R. Harrison. It is not the real person.
- Old sample questions (hidden by default) cite books by name and chapter only; they are being replaced by the bank.
