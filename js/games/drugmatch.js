// Drug Match: memory card-flip. Find the pairs (drug ↔ mechanism / side effect / antidote).
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession } from '../scoring.js';

const PAIRS = 6;
// smaller text for long words so they don't break in the middle on a phone
const fitClass = (t) => { const w = Math.max(...t.split(/\s+/).map((x) => x.length)); return w > 15 ? 'xxs' : w > 13 ? 'xs' : w > 10 ? 'sm' : ''; };

export async function startDrugMatch({ subject, topic, label }) {
  const sets = (await getQuestions({ subject, topic, type: 'match' })).filter((s) => s.pairs?.length >= 2);
  if (!sets.length) {
    render(`<div class="card"><b>No match sets here yet.</b><a class="btn" href="#/pick/drugmatch">Choose another</a></div>`);
    return;
  }
  const set = sets[(Math.random() * sets.length) | 0];
  const [left, right] = set.labels || ['Item', 'Match'];
  const n = Math.min(PAIRS, set.pairs.length);
  render(`<div class="card center">
      <div style="font-size:48px">💊</div><h1>Drug Match</h1>
      <p class="muted">${esc(set.topic)}</p>
      <p><b>${esc(set.question)}</b></p>
      <p>Tap two cards to flip them. Find all <b>${n} pairs</b>.<br>
      <span class="mcard-tag l">${esc(left)}</span> cards match <span class="mcard-tag r">${esc(right)}</span> cards.<br>Fewer wrong flips and less time = more points.</p>
      <button class="btn" id="go">Start</button></div>`);
  document.getElementById('go').onclick = () => play(set, n, left, right, label);
}

function play(set, n, left, right) {
  const chosen = shuffle(set.pairs.map((p, i) => ({ p, i }))).slice(0, n);
  const cards = shuffle(chosen.flatMap(({ p, i }) => [{ pair: i, side: 0, text: p[0] }, { pair: i, side: 1, text: p[1] }]));
  const g = { open: [], found: new Set(), moves: 0, mistakes: 0, bad: new Set(), start: Date.now(), lock: false, streak: 0, bestStreak: 0 };

  render(`<div class="hud"><div class="timer" id="t">0:00</div><div class="muted">Pairs <b id="pf">0</b>/${n}</div><div class="muted">Wrong <b id="mk">0</b></div></div>
    <div class="mgrid">${cards.map((c, k) => `
      <button class="mcard" data-k="${k}" aria-label="Hidden card">
        <span class="mface back">💊</span>
        <span class="mface front ${c.side ? 'r' : 'l'}"><span class="mcard-tag ${c.side ? 'r' : 'l'}">${esc(c.side ? right : left)}</span><span class="mtext ${fitClass(c.text)}">${esc(c.text)}</span></span>
      </button>`).join('')}</div>
    <button class="btn ghost" id="quit" style="margin-top:14px">End game</button>`);
  const $ = (id) => document.getElementById(id);
  const els = [...document.querySelectorAll('.mcard')];
  const timer = setInterval(() => { const s = Math.floor((Date.now() - g.start) / 1000); $('t').textContent = `${(s / 60) | 0}:${String(s % 60).padStart(2, '0')}`; }, 500);
  onLeave(() => clearInterval(timer));
  $('quit').onclick = () => finish(true);

  els.forEach((el) => el.onclick = () => {
    const k = +el.dataset.k, c = cards[k];
    if (g.lock || g.found.has(c.pair) || g.open.includes(k)) return;
    el.classList.add('up'); el.setAttribute('aria-label', c.text);
    g.open.push(k);
    if (g.open.length < 2) return;
    g.moves++;
    const [a, b] = g.open.map((x) => cards[x]);
    if (a.pair === b.pair && a.side !== b.side) {
      g.found.add(a.pair); g.streak++; g.bestStreak = Math.max(g.bestStreak, g.streak);
      g.open.forEach((x) => els[x].classList.add('done'));
      g.open = []; fx.right();
      $('pf').textContent = g.found.size;
      if (g.found.size === n) setTimeout(() => finish(false), 600);
    } else {
      g.mistakes++; g.streak = 0; g.bad.add(a.pair); g.bad.add(b.pair);
      $('mk').textContent = g.mistakes; fx.wrong();
      g.lock = true;
      g.open.forEach((x) => els[x].classList.add('nope'));
      setTimeout(() => {
        g.open.forEach((x) => { els[x].classList.remove('up', 'nope'); els[x].setAttribute('aria-label', 'Hidden card'); });
        g.open = []; g.lock = false;
      }, 950);
    }
  });

  function finish(quit) {
    clearInterval(timer);
    const secs = Math.round((Date.now() - g.start) / 1000);
    const score = Math.max(10, g.found.size * 25 - g.mistakes * 8 + (g.found.size === n ? Math.max(0, 90 - secs) : 0));
    // each found pair counts as a right answer; a pair involved in a wrong flip counts as a miss
    const log = chosen.filter(({ i }) => g.found.has(i)).map(({ i }) => ({ ok: !g.bad.has(i),
      q: { id: `${set.id}#${i}`, subject: set.subject, topic: set.topic, revisable: false } }));
    const s = saveSession({ game: 'drugmatch', score, log, board: !quit, bestStreak: g.bestStreak });
    fx.end();
    showResult({
      title: quit ? 'Game ended' : '🎉 All pairs found!', score, isBest: s.isBest, best: s.prevBest ?? 0, rewards: s.rewards,
      stats: [[`${g.found.size}/${n}`, 'pairs'], [g.mistakes, 'wrong flips'], [`${(secs / 60) | 0}:${String(secs % 60).padStart(2, '0')}`, 'time']],
      extraHtml: `<h2>📋 The pairs</h2><div class="card">${chosen.map(({ p, i }) => `<div class="mrow ${g.bad.has(i) ? 'no' : ''}"><b>${esc(p[0])}</b><span>↔</span><span>${esc(p[1])}</span></div>`).join('')}
        <div class="ref">📖 ${esc(set.reference?.book)} — ${esc(set.reference?.chapter)} ${set.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div></div>`,
      log: [], pickHash: '#/pick/drugmatch'
    });
  }
}
