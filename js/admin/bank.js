// Admin for the question bank: list by topic, filter (not checked / reported / check / flagged), verify, edit, flag,
// and approve a whole topic at once. Changes live in js/admin/data.js and go out through Export.
import { render, esc } from '../app.js';
import { admin } from './data.js';
import { loadIndex, flatChapters, loadChapter, reports } from '../bank/loader.js';
import { applyChanges } from './data.js';

const $ = (id) => document.getElementById(id);
const view = { topic: '', status: 'unverified', limit: 20 };
const FMT = { options3: '3-option', options4: '4-option', truefalse: 'True/False', fillgap: 'Fill gap', pairs: 'Match', order: 'Code Blue', lab: 'Lab', case: 'Case' };

function body(q) {
  const a = (x) => `<div class="ans">✔ <b>${esc(x)}</b></div>`;
  if (q.format === 'truefalse') return `<div style="font-weight:600">${esc(q.statement)}</div>${a(q.answer === true || q.answer === 'True' ? 'True' : 'False')}`;
  if (q.format === 'pairs') return `<div style="font-weight:600">${esc(q.question || '')}</div>${q.pairs.map((p) => `<div class="small">${esc(p.left)} ↔ <b>${esc(p.right)}</b></div>`).join('')}`;
  if (q.format === 'order') return `<div style="font-weight:600">${esc(q.title || q.question || '')}</div><ol class="small">${(q.steps || []).map((s) => `<li>${esc(typeof s === 'string' ? s : s.text || s.label || JSON.stringify(s))}</li>`).join('')}</ol>`;
  if (q.format === 'case') return `<div style="font-weight:600">${esc(q.case?.title || q.topic_heading)}</div><div class="small">${esc(q.vignette || '')}</div>`;
  const opts = q.options3 || q.options4 || [];
  return `${q.vignette ? `<div class="small muted">${esc(q.vignette)}</div>` : ''}<div style="font-weight:600">${esc(q.question)}</div>
    <div class="small">${opts.map((o) => `${o === q.answer ? '✔ <b>' + esc(o) + '</b>' : esc(o)}`).join(' · ')}</div>`;
}

function card(q, rep) {
  const src = (q.sources || [])[0] || {};
  const ok = /^https:\/\//.test(src.url || '');
  return `<div class="card review ${q.flagged ? 'no' : q.verified ? 'ok' : ''}" id="c-${esc(q.id)}">
    <div class="row wrap small"><span class="badge">${FMT[q.format] || q.format}</span><span class="badge">${esc(q.topic_heading || q.topic)}</span>
      ${q.verified ? '<span class="badge" style="color:var(--good)">✔ verified</span>' : ''}${q.flagged ? '<span class="badge" style="color:var(--bad)">🚩 flagged</span>' : ''}
      ${rep ? '<span class="badge warn">📣 reported</span>' : ''}${q.confidence === 'check' ? '<span class="badge warn">⚠ check</span>' : ''}
      <span class="muted" style="margin-left:auto">${esc(q.id)}</span></div>
    ${q.flagged ? `<div class="small" style="color:var(--bad);margin-top:6px">🚩 ${esc(q.flagged)}</div>` : ''}
    <div style="margin-top:6px">${body(q)}</div>
    <div class="small" style="margin-top:4px">${esc(q.explanation || '')}${q.pearl ? ` <i>Pearl: ${esc(q.pearl)}</i>` : ''}</div>
    <div class="small muted">Key fact: ${esc(q.key_fact || '')}</div>
    <div class="ref">📖 ${ok ? `<a href="${esc(src.url)}" target="_blank" rel="noopener">${esc(src.name || 'Source')} ↗</a>` : esc(src.name || 'Source')} · ${esc(src.licence || '')}</div>
    <div class="row wrap" style="margin-top:10px">
      <button class="btn-sm ${q.verified ? '' : 'go'}" data-act="verify" data-id="${esc(q.id)}">${q.verified ? '↩ Unverify' : '✔ Verify'}</button>
      <button class="btn-sm" data-act="edit" data-id="${esc(q.id)}">✏ Edit</button>
      ${q.flagged ? `<button class="btn-sm" data-act="unflag" data-id="${esc(q.id)}">Remove flag</button>` : `<button class="btn-sm danger" data-act="flag" data-id="${esc(q.id)}">🚩 Wrong</button>`}
      ${admin.change(q.id) ? `<button class="btn-sm" data-act="reset" data-id="${esc(q.id)}">↩ Undo my change</button>` : ''}</div></div>`;
}

export async function bankAdminScreen() {
  const idx = await loadIndex(), chs = flatChapters(idx);
  const topics = chs.flatMap((c) => c.topics.map((t) => ({ ...t, chapter: c.title, ch: c })));
  if (!topics.length) {
    return render(`<h1>✅ Check bank questions</h1><div class="card center"><p>Bank abhi khaali hai — pilot topics aane ke baad yahan verify kar paoge.</p></div><a class="btn ghost" href="#/settings">← Settings</a>`);
  }
  if (!view.topic) view.topic = topics[0].id;
  const t = topics.find((x) => x.id === view.topic) || topics[0];
  const data = await loadChapter(t.ch);
  const rep = reports();
  const all = data.items.filter((q) => q.topic === t.id).map((q) => applyChanges(q));
  const shown = all.filter((q) => view.status === 'unverified' ? !q.verified && !q.flagged
    : view.status === 'verified' ? q.verified : view.status === 'flagged' ? q.flagged
    : view.status === 'reported' ? rep[q.id] : view.status === 'check' ? q.confidence === 'check' : true);
  const opt = (v, l) => `<option value="${v}" ${view.status === v ? 'selected' : ''}>${l}</option>`;
  render(`<h1>✅ Check bank questions</h1>
    <div class="filters">
      <label class="flt">Topic<select id="fTop">${topics.map((x) => `<option value="${esc(x.id)}" ${x.id === t.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>
      <label class="flt">Show<select id="fStat">${opt('unverified', 'Not checked')}${opt('reported', 'Reported wrong')}${opt('check', 'Confidence = check')}${opt('flagged', 'Flagged')}${opt('verified', 'Verified')}${opt('all', 'All')}</select></label>
    </div>
    <p class="muted small">${shown.length} shown · ${all.filter((q) => q.verified).length}/${all.length} verified in this topic</p>
    ${all.some((q) => !q.verified && !q.flagged) ? `<button class="btn secondary" id="verTopic">✔ Approve whole topic (${all.filter((q) => !q.verified && !q.flagged).length} questions)</button>` : ''}
    <div id="list">${shown.slice(0, view.limit).map((q) => card(q, rep[q.id])).join('') || '<div class="card center muted">Yahan kuch nahi.</div>'}</div>
    ${shown.length > view.limit ? `<button class="btn secondary" id="more">Show more (${shown.length - view.limit} left)</button>` : ''}
    <a class="btn secondary" href="#/admin">📤 Export / Import (Admin home)</a><a class="btn ghost" href="#/settings">← Settings</a>`);
  const refresh = () => bankAdminScreen();
  $('fTop').onchange = (e) => { view.topic = e.target.value; view.limit = 20; refresh(); };
  $('fStat').onchange = (e) => { view.status = e.target.value; view.limit = 20; refresh(); };
  if ($('more')) $('more').onclick = () => { view.limit += 20; refresh(); };
  if ($('verTopic')) $('verTopic').onclick = (e) => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Pakka? Dobara dabao — topic ke saare sawal verified ho jayenge'; return; }
    all.filter((q) => !q.verified && !q.flagged).forEach((q) => admin.setVerified(q.id, true)); refresh();
  };
  document.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => {
    const q = all.find((x) => x.id === b.dataset.id), act = b.dataset.act;
    if (act === 'verify') { admin.setVerified(q.id, !q.verified); if (!q.verified) admin.setFlag(q.id, null); refresh(); }
    if (act === 'unflag') { admin.setFlag(q.id, null); refresh(); }
    if (act === 'reset') { admin.reset(q.id); refresh(); }
    if (act === 'flag') {
      $(`c-${q.id}`).insertAdjacentHTML('beforeend', `<div class="form" style="margin-top:10px"><label>Kya galat hai?<textarea id="fn" rows="2" placeholder="e.g. Answer B hona chahiye"></textarea></label>
        <div class="row"><button class="btn-sm danger" id="fs">🚩 Flag</button><button class="btn-sm" id="fc">Cancel</button></div></div>`);
      $('fc').onclick = refresh; $('fs').onclick = () => { admin.setFlag(q.id, $('fn').value.trim() || 'Marked wrong'); admin.setVerified(q.id, false); refresh(); };
    }
    if (act === 'edit') {
      const f = q.format === 'truefalse' ? [['statement', q.statement]] : [['question', q.question]];
      f.push(['explanation', q.explanation], ['key_fact', q.key_fact]);
      $(`c-${q.id}`).insertAdjacentHTML('beforeend', `<div class="form" style="margin-top:10px">${f.map(([k, v]) => `<label>${k}<textarea data-f="${k}" rows="2">${esc(v || '')}</textarea></label>`).join('')}
        <div class="row"><button class="btn-sm go" id="es">💾 Save</button><button class="btn-sm" id="ec">Cancel</button></div>
        <p class="small muted">Options / answer badalne ho to 🚩 Wrong se note karo — developer fix karega.</p></div>`);
      $('ec').onclick = refresh;
      $('es').onclick = () => { const o = {}; document.querySelectorAll(`#c-${CSS.escape(q.id)} [data-f]`).forEach((el) => { o[el.dataset.f] = el.value.trim(); }); admin.setEdit(q.id, o); refresh(); };
    }
  });
}
