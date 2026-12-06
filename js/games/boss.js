// Boss Battle: a weekly subject boss with an HP bar. Right answers hit the boss; wrong or slow answers cost a life.
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession } from '../scoring.js';

const HP = 200, LIVES = 3, SECONDS = 20, DMG = { 1: 15, 2: 20, 3: 25 };
// Bosses draw on the shipped question bank: the Phantom favours drug questions, the Dragon everything else.
const PHARMA = new Set(['drug_of_choice', 'dose', 'contraindication', 'antidote', 'mechanism']);
const BOSSES = [
  { subject: 'pharmacology', label: 'Drugs & antidotes', name: 'The Pharma Phantom', emoji: '👻', taunt: 'Your doses are all wrong, doctor!', match: (q) => PHARMA.has(q.fact_type) || q.subject === 'Pharmacology' },
  { subject: 'medicine', label: 'Clinical medicine', name: 'The Fever Dragon', emoji: '🐉', taunt: 'My fever never breaks!', match: (q) => !PHARMA.has(q.fact_type) && q.subject !== 'Pharmacology' }
];
const PLAYABLE = new Set(['mcq', 'truefalse', 'fillgap', 'lab']);

// ISO-style week key in India time, e.g. "2026-W49"
export function weekKey(d = new Date(Date.now() + 5.5 * 3600e3)) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y0) / 864e5 + 1) / 7)).padStart(2, '0')}`;
}
export function bossOfWeek() {
  const n = +weekKey().slice(-2);
  return BOSSES[n % BOSSES.length];
}

export async function bossScreen() {
  const wk = weekKey(), boss = bossOfWeek();
  const rec = (store.get().bossWeeks || {})[wk];
  render(`<h1>🐉 Boss Battle</h1>
    <div class="card boss-card">
      <div class="muted small">Boss of the week · ${wk}</div>
      <div class="boss-big">${boss.emoji}</div><h2 style="margin:0">${esc(boss.name)}</h2>
      <div class="muted">${esc(boss.label)} · ${HP} HP · you have ${LIVES} lives</div>
      ${rec?.defeated ? `<div class="levelup">🏆 Defeated this week! Best score ${rec.best}</div>` : rec ? `<div class="small muted" style="margin-top:8px">Best try this week: ${rec.best} (boss not beaten yet)</div>` : ''}
      <button class="btn" id="fight" style="margin-top:12px">⚔️ Fight</button></div>
    <p class="muted small">Right answer = hit (bigger hits for harder questions; 3 in a row = critical ×1.5). Wrong or slower than ${SECONDS} s = the boss hits you and you lose a life.</p>
    <h2>Practice other bosses</h2>
    <div class="list">${BOSSES.filter((b) => b !== boss).map((b) => `<button class="item" data-b="${b.subject}"><span class="ic">${b.emoji}</span><b>${esc(b.name)}</b><span class="spacer"></span><span class="badge">${esc(b.label)}</span></button>`).join('')}</div>`);
  document.getElementById('fight').onclick = () => fight(boss, true);
  document.querySelectorAll('[data-b]').forEach((b) => b.onclick = () => fight(BOSSES.find((x) => x.subject === b.dataset.b), false));
}

async function fight(boss, weekly) {
  const every = (await getQuestions({ subject: 'all', topic: 'all', type: 'any' })).filter((q) => PLAYABLE.has(q.type) && q.options?.length >= 2);
  let pool = shuffle(every.filter(boss.match).length >= 8 ? every.filter(boss.match) : every);       // too few of this boss's kind: use everything
  if (!pool.length) { render(`<div class="card"><b>No questions for this boss yet.</b></div>`); return; }
  const g = { hp: HP, lives: LIVES, dealt: 0, streak: 0, bestStreak: 0, log: [], i: 0, timer: null, over: false };
  onLeave(() => { clearInterval(g.timer); g.over = true; });
  render(`<div class="boss-arena">
      <div class="row"><span class="boss-emoji" id="be">${boss.emoji}</span>
        <div style="flex:1"><b>${esc(boss.name)}</b><div class="hpbar"><i id="hp" style="width:100%"></i><span id="hpt">${HP} / ${HP}</span></div></div></div>
      <div class="row" style="justify-content:space-between;margin-top:8px"><span id="lives" class="lives">${'❤️'.repeat(LIVES)}</span><span class="timer" id="t">${SECONDS}</span></div>
      <div class="bar" style="margin-top:6px"><i id="tb" style="width:100%;transition:none;background:var(--warn)"></i></div>
    </div>
    <div id="fx" class="boss-fx" aria-live="polite"></div>
    <div id="q"></div>
    <button class="btn ghost" id="flee" style="margin-top:12px">🏃 Run away (end)</button>`);
  const $ = (id) => document.getElementById(id);
  $('flee').onclick = () => end(false, true);
  next();

  function next() {
    if (g.over) return;
    if (g.i >= pool.length) { pool = shuffle(pool); g.i = 0; }
    const q = pool[g.i++], order = shuffle(q.options.map((_, k) => k));
    $('q').innerHTML = `<div class="muted small">${esc(q.topic)} ${'★'.repeat(q.difficulty || 1)}</div>
      ${q.context ? `<div class="small" style="margin:4px 0">${esc(q.context)}</div>` : ''}
      ${q.panel?.length ? `<div class="small mono">${q.panel.map((r) => `${esc(r[0])} <b>${esc(r[1])}</b> ${esc(r[2])}`).join(' · ')}</div>` : ''}${q.ecg ? `<div class="small">ECG: ${esc(q.ecg)}</div>` : ''}
      <div class="qtext">${esc(q.question)}</div>
      <div class="opts">${order.map((k) => `<button class="opt" data-k="${k}"><span>${esc(q.options[k])}</span></button>`).join('')}</div>`;
    const endAt = Date.now() + SECONDS * 1000;
    clearInterval(g.timer);
    g.timer = setInterval(() => {
      const left = Math.max(0, endAt - Date.now());
      $('t').textContent = Math.ceil(left / 1000); $('t').classList.toggle('low', left < 5000);
      $('tb').style.width = (left / (SECONDS * 1000)) * 100 + '%';
      if (left <= 0) answer(q, null);
    }, 100);
    $('q').querySelectorAll('.opt').forEach((b) => b.onclick = () => answer(q, +b.dataset.k, b));
  }

  function answer(q, k, btn) {
    if (g.over || $('q').querySelector('.opt[disabled]')) return;
    clearInterval(g.timer);
    const ok = k === q.answer;
    $('q').querySelectorAll('.opt').forEach((b) => { b.disabled = true; if (+b.dataset.k === q.answer) b.classList.add('right'); });
    if (btn && !ok) btn.classList.add('wrong');
    g.log.push({ q, picked: k, ok });
    if (ok) {
      g.streak++; g.bestStreak = Math.max(g.bestStreak, g.streak);
      const crit = g.streak >= 3, dmg = Math.round((DMG[q.difficulty] || 15) * (crit ? 1.5 : 1));
      g.hp = Math.max(0, g.hp - dmg); g.dealt += dmg;
      $('hp').style.width = (g.hp / HP) * 100 + '%'; $('hpt').textContent = `${g.hp} / ${HP}`;
      const be = $('be'); be.classList.remove('hit'); void be.offsetWidth; be.classList.add('hit');
      $('fx').innerHTML = `<span class="dmg">−${dmg}${crit ? ' CRITICAL!' : ''}</span>`;
      fx.right();
      if (g.hp <= 0) return setTimeout(() => end(true), 700);
      setTimeout(next, 700);
    } else {
      g.streak = 0; g.lives--;
      $('lives').textContent = '❤️'.repeat(g.lives) + '🖤'.repeat(LIVES - g.lives);
      document.querySelector('.boss-arena').classList.remove('ouch'); void document.querySelector('.boss-arena').offsetWidth;
      document.querySelector('.boss-arena').classList.add('ouch');
      $('fx').innerHTML = `<span class="bad">${k === null ? '⏰ Too slow! ' : ''}${esc(boss.taunt)}</span><div class="small">${esc(q.explanation || '')}</div>`;
      fx.wrong();
      if (g.lives <= 0) return setTimeout(() => end(false), 1600);
      setTimeout(next, 1800);
    }
  }

  function end(won, fled = false) {
    if (g.over) return;
    g.over = true; clearInterval(g.timer);
    const score = g.dealt + (won ? 100 + g.lives * 30 : 0);
    const st = store.get(), wk = weekKey();
    if (weekly) {
      st.bossWeeks ||= {};
      const prev = st.bossWeeks[wk];
      st.bossWeeks[wk] = { defeated: !!(prev?.defeated || won), best: Math.max(prev?.best || 0, score) };
    }
    if (won) st.bossWins = (st.bossWins || 0) + 1;
    const r = saveSession({ game: 'boss', score, log: g.log, board: !fled, bestStreak: g.bestStreak });
    won ? fx.end() : fx.wrong();
    showResult({
      title: won ? `🏆 You defeated ${esc(boss.name)}!` : fled ? 'You ran away…' : `💀 ${esc(boss.name)} won this time`,
      score, isBest: r.isBest, best: r.prevBest ?? 0, rewards: r.rewards,
      stats: [[`${g.dealt}`, 'damage'], [`${r.correct}/${r.total}`, 'correct'], ['❤️'.repeat(Math.max(0, g.lives)) || '0', 'lives left']],
      topHtml: `<div class="card center"><div class="boss-big ${won ? 'beaten' : ''}">${boss.emoji}</div>
        <div class="hpbar"><i style="width:${(g.hp / HP) * 100}%"></i><span>${g.hp} / ${HP}</span></div>
        <p class="muted small">${weekly ? (won ? 'Weekly boss beaten — come back next week for a new one!' : 'Try again — the weekly boss stays until Sunday night.') : 'Practice fight (does not count for the weekly boss).'}</p></div>`,
      log: g.log.filter((l) => !l.ok), pickHash: '#/boss', pickLabel: '🐉 Boss menu'
    });
    document.getElementById('again').textContent = '⚔️ Fight again';
    document.getElementById('again').onclick = () => fight(boss, weekly);
  }
}
