// Admin screens (for doctors): check questions, verify / edit / flag them, bulk-add new ones, export the changes.
import { render, esc } from '../app.js';
import { getIndex, getBuiltIn } from '../content.js';
import { admin, slug } from './data.js';
import { parseBulk } from './parse.js';

const $ = (id) => document.getElementById(id);
const TYPES = { mcq: 'MCQ', truefalse: 'True/False', fillgap: 'Fill the gap', match: 'Match', case: 'Patient case', lab: 'Lab report', code: 'Code Blue', label: 'Diagram' };
const SIMPLE = new Set(['mcq', 'truefalse', 'fillgap', 'lab']);
const view = { subject: '', topic: '', type: '', status: 'unverified', search: '', limit: 25 };

// ================= Dashboard =================
export async function adminScreen(sub) {
  if (sub === 'review') return reviewScreen();
  if (sub === 'bulk') return bulkScreen();
  const all = await getBuiltIn({ includeFlagged: true });
  const ver = all.filter((q) => q.verified).length, fl = all.filter((q) => q.flagged).length;
  const pending = admin.count();
  render(`<h1>🛠 Admin</h1>
    <p class="muted">For doctors who check the questions. Changes work on this device straight away. To make them live for everyone, <b>Export</b> them and send the file to the developer.</p>
    <div class="card"><div class="row">
      <div class="stat"><b>${all.length}</b><span class="small">items</span></div>
      <div class="stat"><b style="color:var(--good)">${ver}</b><span class="small">verified</span></div>
      <div class="stat"><b style="color:var(--bad)">${fl}</b><span class="small">flagged</span></div>
      <div class="stat"><b style="color:var(--warn)">${pending}</b><span class="small">unsent changes</span></div></div>
      <div class="pbar" style="margin-top:10px"><i style="width:${all.length ? (ver / all.length) * 100 : 0}%"></i></div>
      <div class="muted small">${all.length ? Math.round((ver / all.length) * 100) : 0}% verified</div></div>
    <a class="btn" href="#/admin/review">✅ Check & verify questions</a>
    <a class="btn secondary" href="#/admin/bulk">➕ Bulk add (paste text)</a>
    <h2>📤 Send your changes</h2>
    <div class="card">
      <p class="small">1. Tap <b>Export changes</b> — a <b>.json</b> file is saved.<br>2. Send that file to the developer (attach it in the Claude chat).<br>3. After it is live, tap <b>Clear sent changes</b>.</p>
      <button class="btn" id="exp" ${pending ? '' : 'disabled'}>⬇ Export changes (${pending})</button>
      <label class="btn secondary" for="imp">⬆ Import a changes file</label><input type="file" id="imp" accept=".json,application/json" hidden>
      <button class="btn ghost" id="clr" ${pending ? '' : 'disabled'}>🗑 Clear sent changes</button>
      <p id="msg" class="small"></p></div>`);
  $('exp').onclick = () => download(`medquest-admin-${new Date().toISOString().slice(0, 10)}.json`, admin.exportData());
  $('clr').onclick = (e) => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = 'Tap again — only if already sent'; return; }
    admin.clear(); adminScreen();
  };
  $('imp').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const n = admin.importData(JSON.parse(await f.text())); $('msg').textContent = `✓ Imported ${n} changes.`; setTimeout(adminScreen, 800); }
    catch (err) { $('msg').textContent = '⚠️ ' + err.message; }
  };
}

function download(name, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ================= Review / verify / edit / flag =================
async function reviewScreen() {
  const idx = await getIndex();
  const subjects = idx.subjects.filter((s) => s.topics.length);
  const sub = subjects.find((s) => s.id === view.subject);
  let all = await getBuiltIn({ subject: view.subject || 'all', topic: view.topic || 'all', includeFlagged: true });
  const term = view.search.toLowerCase();
  const shown = all.filter((q) => (!view.type || q.type === view.type)
    && (!view.status || (view.status === 'unverified' && !q.verified && !q.flagged) || (view.status === 'verified' && q.verified) || (view.status === 'flagged' && q.flagged)
      || (view.status === 'changed' && (admin.change(q.id) || String(q.id).startsWith('adm-'))))
    && (!term || JSON.stringify([q.question, q.options, q.explanation, q.title, q.id]).toLowerCase().includes(term)));
  const sel = (id, label, opts, val) => `<label class="flt">${label}<select id="${id}"><option value="">All</option>${opts.map(([v, t]) => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  render(`<h1>✅ Check questions</h1>
    <div class="filters">
      ${sel('fSub', 'Subject', subjects.map((s) => [s.id, s.name]), view.subject)}
      ${sel('fTop', 'Topic', (sub?.topics || []).map((t) => [t.id, t.name]), view.topic)}
      ${sel('fType', 'Type', Object.entries(TYPES), view.type)}
      ${sel('fStat', 'Status', [['unverified', 'Not checked'], ['verified', 'Verified'], ['flagged', 'Flagged wrong'], ['changed', 'Changed on this phone']], view.status)}
    </div>
    <input id="fSearch" class="search" placeholder="🔍 Search words or ID" value="${esc(view.search)}" autocomplete="off">
    <p class="muted small">${shown.length} shown</p>
    ${shown.length && view.status === 'unverified' ? `<button class="btn secondary" id="verAll">✔ Mark all ${Math.min(shown.length, view.limit)} on screen as verified</button>` : ''}
    <div id="list">${shown.slice(0, view.limit).map(cardHtml).join('') || '<div class="card center muted">Nothing here. Try other filters.</div>'}</div>
    ${shown.length > view.limit ? `<button class="btn secondary" id="more">Show more (${shown.length - view.limit} left)</button>` : ''}
    <a class="btn ghost" href="#/admin">← Admin home</a>`);
  const refresh = () => reviewScreen();
  [['fSub', 'subject'], ['fTop', 'topic'], ['fType', 'type'], ['fStat', 'status']].forEach(([id, k]) => $(id).onchange = (e) => {
    view[k] = e.target.value; if (k === 'subject') view.topic = ''; view.limit = 25; refresh();
  });
  let tmr; $('fSearch').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => { view.search = e.target.value; refresh(); }, 400); };
  if ($('more')) $('more').onclick = () => { view.limit += 25; refresh(); };
  if ($('verAll')) $('verAll').onclick = () => { shown.slice(0, view.limit).forEach((q) => admin.setVerified(q.id, true)); refresh(); };
  document.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => {
    const q = shown.find((x) => x.id === b.dataset.id);
    const act = b.dataset.act;
    if (act === 'verify') { admin.setVerified(q.id, !q.verified); if (!q.verified) admin.setFlag(q.id, null); refresh(); }
    if (act === 'flag') flagForm(q, refresh);
    if (act === 'unflag') { admin.setFlag(q.id, null); refresh(); }
    if (act === 'edit') editForm(q, refresh);
    if (act === 'reset') { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = String(q.id).startsWith('adm-') ? 'Tap again to delete' : 'Tap again to undo'; return; } admin.reset(q.id); refresh(); }
  });
}

function cardHtml(q) {
  const changed = admin.change(q.id) || String(q.id).startsWith('adm-');
  return `<div class="card review ${q.flagged ? 'no' : q.verified ? 'ok' : ''}" id="c-${esc(q.id)}">
    <div class="row wrap small"><span class="badge">${TYPES[q.type] || q.type}</span><span class="badge">${esc(q.subject)} · ${esc(q.topic)}</span>
      ${q.verified ? '<span class="badge" style="color:var(--good)">✔ verified</span>' : ''}${q.flagged ? '<span class="badge" style="color:var(--bad)">🚩 flagged</span>' : ''}
      ${changed ? '<span class="badge warn">changed here</span>' : ''}<span class="muted" style="margin-left:auto">${esc(q.id)}</span></div>
    ${q.flagged ? `<div class="small" style="color:var(--bad);margin-top:6px">🚩 ${esc(q.flagged)}</div>` : ''}
    ${bodyHtml(q)}
    ${q.reference?.book ? `<div class="ref">📖 ${esc(q.reference.book)}${q.reference.chapter ? ' — ' + esc(q.reference.chapter) : ''}</div>` : ''}
    <div class="row wrap" style="margin-top:10px">
      <button class="btn-sm ${q.verified ? '' : 'go'}" data-act="verify" data-id="${esc(q.id)}">${q.verified ? '↩ Unverify' : '✔ Verify'}</button>
      <button class="btn-sm" data-act="edit" data-id="${esc(q.id)}">✏ Edit</button>
      ${q.flagged ? `<button class="btn-sm" data-act="unflag" data-id="${esc(q.id)}">✓ Unflag</button>` : `<button class="btn-sm danger" data-act="flag" data-id="${esc(q.id)}">🚩 Flag wrong</button>`}
      ${changed ? `<button class="btn-sm" data-act="reset" data-id="${esc(q.id)}">${String(q.id).startsWith('adm-') ? '🗑 Delete' : '↩ Undo my changes'}</button>` : ''}
    </div></div>`;
}

function bodyHtml(q) {
  const opts = (list, ans) => `<div class="ropts">${list.map((o, i) => `<div class="${i === ans ? 'ok' : ''}">${i === ans ? '✔' : '•'} ${esc(o)}</div>`).join('')}</div>`;
  if (q.type === 'match') return `<div style="font-weight:600;margin:8px 0">${esc(q.question)}</div><div class="pairs small">${q.pairs.map(([a, b]) => `<div>${esc(a)} ↔ ${esc(b)}</div>`).join('')}</div>`;
  if (q.type === 'case') return `<div style="font-weight:600;margin:8px 0">${esc(q.title)}</div><div class="small">${esc(q.presenting)}</div>
      <div class="small" style="margin-top:6px">Diagnosis: <b>${esc(q.diagnosis.options[q.diagnosis.answer])}</b> · ${q.steps.length} steps</div>
      <div class="small">Best management: ${esc(q.management.options[q.management.best].text)}</div>`;
  if (q.type === 'code') return `<div style="font-weight:600;margin:8px 0">${esc(q.title)}</div><ol class="small">${q.steps.map((s) => `<li>${esc(s.options[s.answer])}</li>`).join('')}</ol>`;
  if (q.type === 'label') return `<div style="font-weight:600;margin:8px 0">${esc(q.question)}</div><ul class="small">${q.prompts.map((p) => `<li>${esc(p.q)} → <b>${esc(p.part)}</b></li>`).join('')}</ul>`;
  return `${q.context ? `<div class="small muted" style="margin-top:6px">${esc(q.context)}</div>` : ''}
    ${q.panel?.length ? `<div class="small mono">${q.panel.map((r) => `${esc(r[0])} <b>${esc(r[1])}</b> ${esc(r[2])}`).join(' · ')}</div>` : ''}${q.ecg ? `<div class="small">ECG: ${esc(q.ecg)}</div>` : ''}
    <div style="font-weight:600;margin:8px 0">${esc(q.question)}</div>${opts(q.options, q.answer)}
    ${q.accept?.length ? `<div class="small muted">Also accepted when typed: ${esc(q.accept.join(', '))}</div>` : ''}
    <div class="small" style="margin-top:6px">${esc(q.explanation || '')}</div>`;
}

function flagForm(q, refresh) {
  const el = $(`c-${q.id}`);
  el.insertAdjacentHTML('beforeend', `<div class="form" style="margin-top:10px"><label>What is wrong?<textarea id="flagNote" rows="2" placeholder="e.g. Answer should be B; dose is 0.5 mg not 5 mg"></textarea></label>
    <div class="row"><button class="btn-sm danger" id="flagSave">🚩 Flag it</button><button class="btn-sm" id="flagCancel">Cancel</button></div>
    <p class="small muted">Flagged questions are hidden from all games until fixed.</p></div>`);
  $('flagNote').focus();
  $('flagCancel').onclick = refresh;
  $('flagSave').onclick = () => { admin.setFlag(q.id, $('flagNote').value.trim() || 'Marked wrong'); admin.setVerified(q.id, false); refresh(); };
}

function editForm(q, refresh) {
  const el = $(`c-${q.id}`);
  const ref = q.reference || {};
  let fields;
  if (SIMPLE.has(q.type)) {
    const tf = q.type === 'truefalse';
    fields = `<label>Question<textarea id="eQ" rows="3">${esc(q.question)}</textarea></label>
      ${tf ? '' : `<label>Options (one per line)<textarea id="eO" rows="${Math.max(3, q.options.length)}">${esc(q.options.join('\n'))}</textarea></label>`}
      <label>Correct answer<select id="eA">${q.options.map((o, i) => `<option value="${i}" ${i === q.answer ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>
      ${q.type === 'fillgap' ? `<label>Also accept when typed (comma separated)<input id="eAcc" value="${esc((q.accept || []).join(', '))}"></label>` : ''}
      <label>Explanation<textarea id="eE" rows="3">${esc(q.explanation || '')}</textarea></label>`;
  } else if (q.type === 'match') {
    fields = `<label>Title<input id="eQ" value="${esc(q.question)}"></label>
      <label>Pairs (one per line: left = right)<textarea id="eP" rows="8">${esc(q.pairs.map((p) => p.join(' = ')).join('\n'))}</textarea></label>`;
  } else {
    const { id: _a, subjectId: _b, topicId: _c, verified: _d, flagged: _e, adminEdited: _f, ...rest } = q;
    fields = `<label>Advanced: edit as JSON (careful — keep the same structure)<textarea id="eJ" rows="14" class="mono" spellcheck="false">${esc(JSON.stringify(rest, null, 1))}</textarea></label>`;
  }
  el.innerHTML = `<div class="form"><div class="small muted">Editing ${esc(q.id)}</div>${fields}
    ${q.type === 'case' || q.type === 'code' || q.type === 'label' ? '' : `<div class="row"><label style="flex:1">Book<input id="eB" value="${esc(ref.book || '')}"></label><label style="flex:1">Chapter<input id="eC" value="${esc(ref.chapter || '')}"></label></div>
    <label>Difficulty<select id="eD">${[1, 2, 3].map((d) => `<option ${d === (q.difficulty || 1) ? 'selected' : ''}>${d}</option>`).join('')}</select></label>`}
    <div class="row"><button class="btn-sm go" id="eSave">💾 Save</button><button class="btn-sm" id="eCancel">Cancel</button></div>
    <p id="eErr" class="small" style="color:var(--bad)"></p></div>`;
  if ($('eO')) $('eO').oninput = () => {                // keep the answer list in step with the options
    const opts = $('eO').value.split('\n').map((s) => s.trim()).filter(Boolean), cur = +$('eA').value;
    $('eA').innerHTML = opts.map((o, i) => `<option value="${i}" ${i === cur ? 'selected' : ''}>${esc(o)}</option>`).join('');
  };
  $('eCancel').onclick = refresh;
  $('eSave').onclick = () => {
    const err = (m) => { $('eErr').textContent = m; };
    let upd = {};
    try {
      if (SIMPLE.has(q.type)) {
        const options = q.type === 'truefalse' ? ['True', 'False'] : $('eO').value.split('\n').map((s) => s.trim()).filter(Boolean);
        if (options.length < 2) return err('Give at least 2 options.');
        if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return err('Options must be different.');
        upd = { question: $('eQ').value.trim(), options, answer: +$('eA').value, explanation: $('eE').value.trim() };
        if (q.type === 'fillgap') { if (!/_{2,}/.test(upd.question)) return err('Keep _____ in the sentence.'); upd.accept = $('eAcc').value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean); }
        if (!upd.question) return err('Question cannot be empty.');
      } else if (q.type === 'match') {
        const pairs = $('eP').value.split('\n').map((l) => l.split(/\s*=\s*/)).filter((p) => p.length === 2 && p[0] && p[1]).map((p) => [p[0].trim(), p[1].trim()]);
        if (pairs.length < 2) return err('Give at least 2 pairs.');
        upd = { question: $('eQ').value.trim() || q.question, pairs };
      } else {
        upd = JSON.parse($('eJ').value);
        if (q.type === 'label' && !Array.isArray(upd.prompts)) return err('prompts must be a list.');
        if ((q.type === 'case' || q.type === 'code') && !Array.isArray(upd.steps)) return err('steps must be a list.');
      }
      if ($('eB')) upd.reference = { book: $('eB').value.trim(), chapter: $('eC').value.trim() };
      if ($('eD')) upd.difficulty = +$('eD').value;
    } catch (e) { return err('Not valid JSON: ' + e.message); }
    admin.setEdit(q.id, upd);
    refresh();
  };
}

// ================= Bulk add =================
const SAMPLE = `Q: Drug of choice for absence seizures in children?
A) Ethosuximide
B) Phenytoin
C) Carbamazepine
D) Lamotrigine
Answer: A
Explanation: Ethosuximide blocks T-type calcium channels in the thalamus.
Ref: KD Tripathi - Antiepileptic drugs

T/F: Phenytoin follows zero-order kinetics at higher doses.
Answer: True

Fill: The antidote for heparin overdose is _____.
Answer: Protamine sulfate
Options: Vitamin K | Tranexamic acid
Accept: protamine

Match: Poisons and antidotes
Labels: Poison | Antidote
Opioids = Naloxone
Benzodiazepines = Flumazenil`;

async function bulkScreen() {
  const idx = await getIndex();
  render(`<h1>➕ Bulk add</h1>
    <p class="muted small">Paste questions as plain text. Leave an empty line between questions. Types: normal MCQ, <b>T/F:</b>, <b>Fill:</b>, <b>Match:</b>.
      <button class="linkbtn" id="showFmt">See the format</button></p>
    <pre id="fmt" class="share" hidden>${esc(SAMPLE)}</pre>
    <div class="card form">
      <label>Subject<select id="bSub">${idx.subjects.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
      <label>Topic<select id="bTop"></select></label>
      <label id="newTopWrap" hidden>New topic name<input id="bNewTop" placeholder="e.g. Antiepileptic drugs" maxlength="40"></label>
      <label>Paste here<textarea id="bText" rows="12" placeholder="Q: …&#10;A) …&#10;B) …&#10;Answer: A" spellcheck="false"></textarea></label>
      <button class="btn" id="bCheck">🔎 Check</button>
    </div>
    <div id="bOut"></div>
    <a class="btn ghost" href="#/admin">← Admin home</a>`);
  const fillTopics = () => {
    const s = idx.subjects.find((x) => x.id === $('bSub').value);
    $('bTop').innerHTML = s.topics.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join('') + '<option value="__new">➕ New topic…</option>';
    $('newTopWrap').hidden = $('bTop').value !== '__new';
  };
  $('bSub').value = 'pharmacology'; fillTopics();
  $('bSub').onchange = fillTopics;
  $('bTop').onchange = () => { $('newTopWrap').hidden = $('bTop').value !== '__new'; };
  $('showFmt').onclick = () => { $('fmt').hidden = !$('fmt').hidden; };
  $('bCheck').onclick = () => {
    const res = parseBulk($('bText').value);
    const good = res.filter((r) => r.q), bad = res.filter((r) => r.error);
    $('bOut').innerHTML = `<h2>${good.length} ready${bad.length ? ` · <span style="color:var(--bad)">${bad.length} need fixing</span>` : ''}</h2>
      ${bad.map((r) => `<div class="card review no"><b>⚠️ ${esc(r.error)}</b><pre class="small mono" style="white-space:pre-wrap;margin:6px 0 0">${esc(r.lines.join('\n'))}</pre></div>`).join('')}
      ${good.map((r) => `<div class="card review ok"><span class="badge">${TYPES[r.q.type]}</span>${bodyHtml({ ...r.q, subject: '', topic: '' })}</div>`).join('')}
      ${good.length ? `<button class="btn" id="bSave">💾 Save ${good.length} question${good.length > 1 ? 's' : ''}</button>` : ''}`;
    if ($('bSave')) $('bSave').onclick = () => {
      const s = idx.subjects.find((x) => x.id === $('bSub').value);
      let topicId = $('bTop').value, topicName;
      if (topicId === '__new') {
        topicName = $('bNewTop').value.trim();
        if (!topicName) { $('bNewTop').focus(); return; }
        topicId = slug(topicName);
        const existing = s.topics.find((t) => t.id === topicId); if (existing) topicName = existing.name;
      } else topicName = s.topics.find((t) => t.id === topicId).name;
      const stamp = Date.now().toString(36);
      admin.add(good.map((r, i) => ({ ...r.q, id: `adm-${stamp}-${i}`, subject: s.name, topic: topicName, subjectId: s.id, topicId, added: new Date().toISOString() })));
      $('bOut').innerHTML = `<div class="card review ok"><b>✓ Saved ${good.length} questions to ${esc(s.name)} · ${esc(topicName)}.</b>
        <p class="small">They are in the games on this device now (marked not verified). Export them from Admin to make them live for everyone.</p></div>`;
      $('bText').value = '';
    };
  };
}
