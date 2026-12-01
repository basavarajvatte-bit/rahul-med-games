// Spaced-repetition scheduler for the Revise queue.
// Own implementation of the published FSRS-4.5 formulas (default parameters, 90% target retention).
// No third-party code. Kept in one small module so it can be swapped for the MIT "ts-fsrs" library later
// (it could not be downloaded in the build environment).
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461,
  2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const DECAY = -0.5, FACTOR = 19 / 81, RETENTION = 0.9, MAX_DAYS = 365;
const DAY = 86_400_000, RELEARN_MS = 10 * 60_000;   // a missed card comes back after 10 minutes

export const Grade = { Again: 1, Hard: 2, Good: 3, Easy: 4 };

const clampD = (d) => Math.min(10, Math.max(1, d));
const initD = (g) => clampD(W[4] - (g - 3) * W[5]);

// Chance (0–1) the card is still remembered now
export function retrievability(card, now = Date.now()) {
  if (!card?.last) return 0;
  return Math.pow(1 + (FACTOR * ((now - card.last) / DAY)) / card.S, DECAY);
}

// Returns the updated card after a review with the given grade.
export function review(card, grade, now = Date.now()) {
  let S, D;
  if (!card || !card.reps) {
    S = W[grade - 1]; D = initD(grade);
  } else {
    const R = retrievability(card, now);
    D = clampD(W[7] * initD(3) + (1 - W[7]) * (card.D - W[6] * (grade - 3)));
    if (grade === Grade.Again) {
      S = Math.min(card.S, W[11] * Math.pow(card.D, -W[12]) * (Math.pow(card.S + 1, W[13]) - 1) * Math.exp(W[14] * (1 - R)));
    } else {
      S = card.S * (Math.exp(W[8]) * (11 - card.D) * Math.pow(card.S, -W[9]) * (Math.exp(W[10] * (1 - R)) - 1)
        * (grade === Grade.Hard ? W[15] : 1) * (grade === Grade.Easy ? W[16] : 1) + 1);
    }
  }
  S = Math.max(0.1, S);
  const days = Math.min(MAX_DAYS, Math.max(1, Math.round((S / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1))));
  return {
    S, D, last: now,
    due: grade === Grade.Again ? now + RELEARN_MS : now + days * DAY,
    reps: (card?.reps || 0) + 1,
    lapses: (card?.lapses || 0) + (grade === Grade.Again ? 1 : 0)
  };
}

export const isMastered = (card) => card && card.S >= 21;   // remembered for 3+ weeks
