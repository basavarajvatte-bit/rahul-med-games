// Shared result screen: big score, stats, buttons, then answers with explanations.
import { render, esc } from './app.js';

function hbReturn() {
  try { const r = JSON.parse(sessionStorage.getItem('hb.return') || 'null'); return r && Date.now() - r.t < 3 * 3600e3 ? r : null; } catch { return null; }
}

export function showResult({ title, score, isBest, best, stats, extraHtml = '', log, pickHash, pickLabel = '📚 Change topic', rewards, topHtml = '' }) {
  render(`
    <div class="card center">
      <h1>${title}</h1>
      <div style="font-size:44px;font-weight:800">${score}</div>
      <div class="muted">points ${isBest ? '· 🏆 New best!' : `· best ${best}`}</div>
      <div class="row" style="margin-top:14px">${stats.map(([v, l]) => `<div class="stat"><b>${v}</b><span class="small">${l}</span></div>`).join('')}</div>
    </div>
    ${topHtml}
    ${rewards ? rewardsHtml(rewards) : ''}
    ${hbReturn() ? '<button class="btn" id="hbBack">🩺 Back to Harrison</button>' : ''}
    <button class="btn ${hbReturn() ? 'secondary' : ''}" id="again">🔁 Play again</button>
    <a class="btn secondary" href="${pickHash}">${pickLabel}</a>
    <a class="btn ghost" href="#/home">🏠 Home</a>
    ${log.some((x) => !x.ok && x.q?.options) ? '<button class="btn secondary" id="discuss">🩺 Discuss my mistakes with Harrison</button>' : ''}
    ${extraHtml}
    ${log.length ? `<h2>Answers & explanations</h2>` : ''}
    ${log.map(({ q, picked, ok, fixed, typed }, n) => `
      <div class="card review ${ok ? 'ok' : 'no'}">
        <div class="muted small">Q${n + 1} · ${ok ? '✅ Correct' : picked == null && typed === undefined ? '⏰ Too late' : '❌ Wrong'}${fixed ? ' · ✅ right later' : ''} ${q.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div>
        <div style="font-weight:600;margin-top:4px">${esc(q.question)}</div>
        ${ok ? '' : typed !== undefined ? `<div class="ans">You typed: <s>${esc(typed)}</s></div>` : picked == null ? '' : `<div class="ans">Your answer: <s>${esc(q.options[picked])}</s></div>`}
        <div class="ans">✔ <b>${esc(q.options[q.answer])}</b></div>
        <div>${esc(q.explanation)}</div>
        <div class="ref">📖 ${esc(q.reference?.book)} — ${esc(q.reference?.chapter)}</div>
      </div>`).join('')}
  `);
  const back = document.getElementById('hbBack');
  if (back) back.onclick = () => {
    const ret = hbReturn();
    const wrong = log.filter((x) => !x.ok && x.q?.options?.length);
    const res = { title, score, correct: log.filter((x) => x.ok).length, total: log.length, xp: rewards?.xp || 0, label: ret.label, action: ret.action, deckId: ret.deckId,
      mistakes: wrong.slice(0, 3).map((x) => ({ q: x.q.question, right: x.q.options[x.q.answer], mine: x.picked == null ? (x.typed || '') : x.q.options[x.picked] })) };
    try { sessionStorage.setItem('hb.lastResult', JSON.stringify(res)); sessionStorage.removeItem('hb.return'); } catch { /* blocked */ }
    location.hash = `#/ask/c/${ret.chatId}/result`;
  };
  const d = document.getElementById('discuss');
  if (d) d.onclick = () => {
    const m = log.filter((x) => !x.ok && x.q?.options).slice(0, 5).map((x) => ({ q: x.q.question, right: x.q.options[x.q.answer], mine: x.picked == null ? (x.typed || '') : x.q.options[x.picked] }));
    try { sessionStorage.setItem('hb.mistakes', JSON.stringify(m)); } catch { /* blocked */ }
    location.hash = '#/ask/mistakes';
  };
  document.getElementById('again').onclick = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
}

// XP bar, level-up and new badges after a round
export function rewardsHtml({ xp, levelUp, badges, level }) {
  return `<div class="card">
    <div class="row"><b>${level.icon} Level ${level.level} · ${level.title}</b><span class="spacer"></span>${xp ? `<span class="badge warn">+${xp} XP</span>` : ''}</div>
    <div class="bar" style="margin:8px 0 4px"><i style="width:${level.pct}%"></i></div>
    <div class="muted small">${level.xp - level.from} / ${level.to - level.from} XP to level ${level.level + 1}</div>
    ${levelUp ? `<div class="levelup">⬆️ Level up! You are now <b>Level ${levelUp.level} · ${levelUp.title}</b></div>` : ''}
    ${badges.map((b) => `<div class="levelup">🏅 New badge: <b>${b.ic} ${b.name}</b> — ${b.desc}</div>`).join('')}
  </div>`;
}
