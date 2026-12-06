// Scoring helpers shared by the arcade games (Medi Runner, Answer Shooter).
import { store } from './store.js';
import { submitScore } from './online.js';
import { recordAnswer } from './bank/loader.js';

// 3 right in a row = x2, 6 = x3, 9+ = x4
export const streakMult = (streak) => Math.min(4, 1 + Math.floor(streak / 3));

// Saves a finished session: progress, Revise queue (wrong ids), local high-score board.
// log = [{ q, picked, ok }]. Returns numbers for the result screen.
export function saveSession({ game, score, log, board = true, bestStreak = 0, challenge = null }) {
  const correct = log.filter((l) => l.ok).length, total = log.length;
  const acc = total ? Math.round((correct / total) * 100) : 0;
  const prevBest = store.get().best[game];
  const rewards = store.recordRound({ game, score, items: log, bestStreak });
  for (const l of log) if (l.q?.bank) recordAnswer(l.q.id, l.ok);          // per-question stats (shown / right / wrong) for the question bank
  const rank = !board || total === 0 ? 0 : store.addScore(game, { score, acc, date: new Date().toLocaleDateString('en-IN') });
  if (board) submitScore({ game, score, acc, total, challenge });   // online leaderboard (if joined; queued when offline)
  const missed = new Map();                 // each missed question once (its last wrong attempt)
  for (const l of log) if (!l.ok) missed.set(l.q.id, l);
  return { rewards, correct, total, acc, rank, prevBest, isBest: total > 0 && (prevBest === undefined || score > prevBest), missed: [...missed.values()] };
}
