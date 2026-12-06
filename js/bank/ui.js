// Screens that sit around the question bank: the "what to play" picker, empty / finished states, coverage.
import { render, esc, go } from '../app.js';
import { store } from '../store.js';
import { getQuestions } from '../content.js';
import { loadIndex, flatChapters, countFor, chapterCounts, partCounts, searchTopics, nextChapter, itemsOf, seenCount, coverage, select } from './loader.js';

const $ = (id) => document.getElementById(id);
const MIN = { medirunner: 10, shooter: 10, quizblitz: 5, drugmatch: 1, swipe: 5, fillgap: 5, diagnose: 1, codeblue: 1, labdetective: 1 };
export const typeOf = (game) => game.qtype || 'mcq';
const badge = (n) => `<span class="badge ${n ? '' : 'warn'}">${n} ready</span>`;

export async function bankPicker(game, { samplesHtml = '' } = {}) {
  const type = typeOf(game), idx = await loadIndex();
  const sampleOn = !!store.setting('showSample');
  const total = idx.parts.reduce((a, p) => a + countFor(partCounts(p), type), 0);
  if (!idx.parts.length) {
    render(`<h1>${game.ic} ${game.name}</h1><div class="card center"><div style="font-size:44px">📚</div>
      <p><b>Sawal-bank abhi khaali hai.</b></p>
      <p class="muted small">Pehle 5 pilot topics (Dengue, OP poisoning, DKA, Hyponatraemia, CVS approach) aa rahe hain.</p>
      ${sampleOn ? '' : '<button class="btn" id="sampOn">📚 Purane sample sawal chalu karo</button>'}
      <a class="btn ghost" href="#/home">🏠 Home</a></div>${samplesHtml}`);
    const b = $('sampOn'); if (b) b.onclick = () => { store.setSetting('showSample', true); go(`#/play/${game.id}/bank:all/all`); };
    return;
  }
  const chRow = (c) => {
    const n = countFor(chapterCounts(c), type);
    const multi = c.topics.length > 1;
    return `<div class="card hb-chrow"><div class="row"><div style="flex:1;min-width:0"><b>${esc(c.title)}</b>
        ${multi ? `<div class="small muted">${c.topics.length} topics</div>` : ''}</div>${badge(n)}
        ${n ? `<a class="btn-sm go" href="#/play/${game.id}/bank:c:${esc(c.id)}/all">▶ Play</a>` : ''}</div>
        ${multi ? `<div class="list" style="margin-top:8px">${c.topics.map((t) => { const k = countFor(t.counts, type); return k ? `<a href="#/play/${game.id}/bank:t:${esc(t.id)}/all"><span class="ic">📘</span><b>${esc(t.title)}</b><span class="spacer"></span>${badge(k)}</a>` : ''; }).join('')}</div>` : ''}</div>`;
  };
  render(`<h1>${game.ic} ${game.name}</h1>
    <div class="card form"><div class="row"><input id="tq" placeholder="Topic: dengue, DKA, OP, zeher, sugar…" style="flex:1" autocomplete="off"><button class="btn-sm go" id="tgo">▶</button></div><div id="tres"></div></div>
    <div class="list">
      <a href="#/play/${game.id}/bank:all/all"><span class="ic">🎲</span><b>Mixed — all topics</b><span class="spacer"></span>${badge(total)}</a>
      <a href="#/play/${game.id}/bank:weak/all"><span class="ic">❌</span><b>Meri galtiyan</b></a>
      <a href="#/daily"><span class="ic">📅</span><b>Aaj ka daily</b></a>
    </div>
    ${idx.parts.map((p, i) => `<details ${i === 0 ? 'open' : ''}><summary><b>${esc(p.title)}</b> ${badge(countFor(partCounts(p), type))}</summary>
      <a class="btn-sm" href="#/play/${game.id}/bank:p:${esc(p.id)}/all" style="margin:6px 0;display:inline-block">▶ Play whole part</a>${p.chapters.map(chRow).join('')}</details>`).join('')}
    <p class="muted small">Internal Medicine topics · har sawal ke saath uska asli source (naam + link) dikhta hai.</p>${samplesHtml}`);
  const show = () => {
    const q = $('tq').value.trim();
    if (!q) { $('tres').innerHTML = ''; return; }
    const hits = searchTopics(q, idx).map((t) => ({ t, n: countFor(t.counts, type) })).filter((x) => x.n);
    $('tres').innerHTML = hits.length
      ? `<div class="list" style="margin-top:8px">${hits.slice(0, 8).map(({ t, n }) => `<a href="#/play/${game.id}/bank:t:${esc(t.id)}/all"><span class="ic">📘</span><span><b>${esc(t.title)}</b><br><span class="small muted">${esc(t.partTitle)}</span></span><span class="spacer"></span>${badge(n)}</a>`).join('')}</div>`
      : `<p class="small muted" style="margin-top:8px">Is naam ka topic abhi bank me nahi hai.</p>`;
  };
  $('tq').oninput = show;
  $('tgo').onclick = () => { const v = $('tq').value.trim(); if (v) go(`#/play/${game.id}/bank:q:${encodeURIComponent(v)}/all`); };
}

export function selLabel(game, sel) {
  const [, kind, ...rest] = sel.split(':'), arg = decodeURIComponent(rest.join(':'));
  const what = { all: 'Mixed', weak: 'My mistakes', q: arg, p: 'Part', c: 'Chapter', t: 'Topic' }[kind] || 'Internal Medicine';
  return `${game.name} · ${what}`;
}

// returns true when it drew a screen (game must NOT start)
export async function bankEmptyState(game, sel) {
  const need = MIN[game.id] || 1;
  const n = (await getQuestions({ subject: sel, type: typeOf(game) })).length;
  if (n >= need) return false;
  const idx = await loadIndex();
  const kind = sel.split(':')[1];
  const msg = !idx.parts.length && !store.setting('showSample') ? 'Sawal-bank abhi khaali hai — pehle pilot topics aa rahe hain.'
    : kind === 'weak' ? 'Abhi koi galti record nahi hui — pehle koi game khelo. 🙂'
    : `Is selection me is game ke liye abhi sirf ${n} sawal hain (kam se kam ${need} chahiye). Doosra topic ya "Mixed" try karo.`;
  render(`<h1>${game.ic} ${game.name}</h1><div class="card center"><div style="font-size:40px">📚</div><p>${esc(msg)}</p>
    ${store.setting('showSample') ? '' : '<button class="btn" id="sampOn">📚 Purane sample sawal chalu karo</button>'}
    <a class="btn ghost" href="#/pick/${game.id}">← Kuch aur chuno</a></div>`);
  const b = $('sampOn'); if (b) b.onclick = () => { store.setSetting('showSample', true); window.dispatchEvent(new HashChangeEvent('hashchange')); };
  return true;
}

// chapter / topic with every question already seen at least once
export async function chapterFinished(game, sel, topicId) {
  const kind = sel.split(':')[1];
  if (kind !== 'c' && kind !== 't') return false;
  const rows = await itemsOf(sel);
  if (rows.length < 10 || seenCount(rows.map((r) => r.q.id)) < rows.length) return false;
  const idx = await loadIndex();
  const chId = kind === 'c' ? sel.split(':')[2] : flatChapters(idx).find((c) => c.topics.some((t) => t.id === sel.split(':')[2]))?.id;
  const next = chId ? nextChapter(idx, chId) : null;
  const scope = sel.slice('bank:'.length);
  render(`<h1>${game.ic} ${game.name}</h1><div class="card center"><div style="font-size:48px">🎉</div>
    <p><b>Is chapter ke saare sawal ho gaye 🎉</b></p>
    <a class="btn" href="#/play/${game.id}/bank:weak:${esc(scope)}/all">🔁 Replay weak first</a>
    ${next ? `<a class="btn secondary" href="#/play/${game.id}/bank:c:${esc(next.id)}/all">➡ Next chapter: ${esc(next.title)}</a>` : ''}
    <a class="btn ghost" href="#/play/${game.id}/${esc(sel)}/${esc(topicId)}/again">Phir bhi yehi khelo</a></div>`);
  return true;
}

// Settings → Question bank
export async function coverageScreen() {
  const cov = await coverage(), idx = await loadIndex();
  const label = { done: '✅ done', in_progress: '⏳ in progress', not_started: '🕒 not started' };
  const parts = [...new Set(cov.plan.map((p) => p.part))];
  const total = cov.plan.reduce((a, p) => a + p.items, 0), ver = cov.plan.reduce((a, p) => a + p.verified, 0);
  render(`<h1>📚 Question bank</h1>
    <div class="card"><div class="row"><div class="stat"><b>${total}</b><span class="small">questions</span></div>
      <div class="stat"><b>${ver}</b><span class="small">doctor-verified</span></div>
      <div class="stat"><b>${cov.plan.filter((p) => p.status === 'done').length}/${cov.plan.length}</b><span class="small">topics done</span></div></div>
      ${cov.updated ? `<div class="small muted" style="margin-top:6px">Plan updated ${esc(cov.updated)}</div>` : ''}</div>
    ${parts.length ? parts.map((pt) => `<h2>${esc(pt)}</h2><div class="list">${cov.plan.filter((p) => p.part === pt).map((p) =>
      `<div class="card"><div class="row"><div style="flex:1"><b>${esc(p.title)}</b><div class="small muted">${esc(p.chapter)}</div></div>
        <div style="text-align:right"><div class="small">${esc(label[p.status] || p.status)}</div><div class="small muted">${p.items} Qs · ${p.verified} verified</div></div></div></div>`).join('')}</div>`).join('')
      : '<div class="card center"><p>Abhi koi plan nahi mila.</p></div>'}
    <p class="muted small">"Doctor-verified" tab badhta hai jab aap Admin screen me topic approve karte ho.${idx.parts.length ? '' : ' Bank abhi khaali hai.'}</p>
    <a class="btn secondary" href="#/settings">← Settings</a>`);
}

export { select };
