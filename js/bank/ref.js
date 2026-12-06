// The small "source + verification + report" line shown under every explanation.
import { esc } from '../app.js';

const safeUrl = (u) => /^https:\/\//i.test(u || '') ? u : '';

export function refHtml(q) {
  if (!q) return '';
  if (q.bank) {
    const src = (q.sources || [])[0] || {}, url = safeUrl(src.url);
    const badge = q.verified ? '<span class="badge">✔ Doctor-verified</span>' : '<span class="badge warn">📚 Source-checked (not yet doctor-verified)</span>';
    const check = q.confidence === 'check' ? ' <span class="badge warn">⚠ practice may differ — check</span>' : '';
    return `<div class="ref">📖 Source: ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(src.name || 'Source')} ↗</a>` : esc(src.name || 'Source')} ${badge}${check}
      <button class="btn-sm" data-report="${esc(q.id)}" style="margin-left:6px">🚩 Report wrong</button></div>`;
  }
  return `<div class="ref">📖 ${esc(q.reference?.book)} — ${esc(q.reference?.chapter)} ${q.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div>`;
}
