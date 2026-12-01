// Shared result screen: big score, stats, buttons, then answers with explanations.
import { render, esc } from './app.js';

export function showResult({ title, score, isBest, best, stats, extraHtml = '', log, pickHash, pickLabel = '📚 Change topic' }) {
  render(`
    <div class="card center">
      <h1>${title}</h1>
      <div style="font-size:44px;font-weight:800">${score}</div>
      <div class="muted">points ${isBest ? '· 🏆 New best!' : `· best ${best}`}</div>
      <div class="row" style="margin-top:14px">${stats.map(([v, l]) => `<div class="stat"><b>${v}</b><span class="small">${l}</span></div>`).join('')}</div>
    </div>
    <button class="btn" id="again">🔁 Play again</button>
    <a class="btn secondary" href="${pickHash}">${pickLabel}</a>
    <a class="btn ghost" href="#/home">🏠 Home</a>
    ${extraHtml}
    ${log.length ? `<h2>Answers & explanations</h2>` : ''}
    ${log.map(({ q, picked, ok, fixed }, n) => `
      <div class="card review ${ok ? 'ok' : 'no'}">
        <div class="muted small">Q${n + 1} · ${ok ? '✅ Correct' : picked == null ? '⏰ Too late' : '❌ Wrong'}${fixed ? ' · ✅ right later' : ''} ${q.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div>
        <div style="font-weight:600;margin-top:4px">${esc(q.question)}</div>
        ${ok || picked == null ? '' : `<div class="ans">Your answer: <s>${esc(q.options[picked])}</s></div>`}
        <div class="ans">✔ <b>${esc(q.options[q.answer])}</b></div>
        <div>${esc(q.explanation)}</div>
        <div class="ref">📖 ${esc(q.reference?.book)} — ${esc(q.reference?.chapter)}</div>
      </div>`).join('')}
  `);
  document.getElementById('again').onclick = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
}
