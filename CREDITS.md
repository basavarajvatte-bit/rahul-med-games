# Credits & licences

MedQuest is original code. Every list below must stay complete when something new is added.

## Libraries
| Library | Used for | Licence | Status |
|---|---|---|---|
| (none yet) | The app is plain HTML/CSS/JavaScript with no external libraries. | — | — |
| ts-fsrs | Spaced repetition (Revise queue) | MIT | **Not used yet** — could not be downloaded in the build environment. `js/srs.js` is MedQuest's own implementation of the published FSRS-4.5 formulas and default parameters; it can be swapped for ts-fsrs later. |
| KAPLAY | Was requested for Answer Shooter | MIT | **Not used yet** — package downloads were blocked in the build environment, so Answer Shooter uses MedQuest's own canvas code instead. Can be switched in later. |

## Graphics
All pictures are drawn in code from simple shapes (canvas / SVG): the doctor runner, pill bottles, syringes,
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
