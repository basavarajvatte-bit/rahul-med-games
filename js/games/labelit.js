// Label It: tap the correct part on a schematic diagram. Study mode shows every label.
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession, streakMult } from '../scoring.js';
import { DIAGRAMS, diagramSvg, labelSvg } from '../diagrams.js';

const ROUND = 8;

export async function startLabelIt({ subject, topic }) {
  const sets = (await getQuestions({ subject, topic, type: 'label' })).filter((s) => DIAGRAMS[s.diagram] && s.prompts?.length);
  if (!sets.length) { render(`<div class="card"><b>No diagrams here yet.</b><a class="btn" href="#/pick/labelit">Choose another</a></div>`); return; }
  render(`<h1>🫀 Label It</h1><p class="muted">Tap the right part of the diagram. Use <b>Study</b> first to see all the labels.</p>
    <div class="list">${sets.map((s, i) => `<div class="card"><b>${esc(DIAGRAMS[s.diagram].title)}</b>
      <div class="muted small">${s.prompts.length} questions · ${esc(s.subject)}</div>
      <div class="row" style="margin-top:10px"><button class="btn secondary" data-study="${i}" style="flex:1">📖 Study</button><button class="btn" data-play="${i}" style="flex:1">▶ Play</button></div></div>`).join('')}</div>`);
  document.querySelectorAll('[data-study]').forEach((b) => b.onclick = () => study(sets[+b.dataset.study], sets));
  document.querySelectorAll('[data-play]').forEach((b) => b.onclick = () => play(sets[+b.dataset.play], sets));
}

function study(set, sets) {
  const d = DIAGRAMS[set.diagram];
  render(`<h1>📖 ${esc(d.title)}</h1><p class="muted small">${esc(d.note)}</p>
    <div class="dg-wrap">${diagramSvg(set.diagram, { labels: true })}</div>
    <p class="muted small">Simplified teaching schematic — not to scale.</p>
    <button class="btn" id="go">▶ I'm ready — play</button>`);
  document.getElementById('go').onclick = () => play(set, sets);
}

function play(set, sets) {
  const d = DIAGRAMS[set.diagram], byId = Object.fromEntries(d.parts.map((p) => [p.id, p]));
  const list = shuffle(set.prompts.filter((p) => byId[p.part])).slice(0, ROUND);
  const s = { i: 0, score: 0, streak: 0, bestStreak: 0, log: [], locked: false };
  let ended = false;
  onLeave(() => { ended = true; });
  render(`<div class="hud"><b>🫀 ${s.i + 1} / ${list.length}</b><span class="combo" id="c">x1</span><span class="score" id="sc">0</span></div>
    <div class="bar"><i id="pb" style="width:0%"></i></div>
    <div class="qtext" id="q"></div>
    <div class="dg-wrap" id="dg">${diagramSvg(set.diagram)}</div>
    <div id="after"></div>
    <button class="btn ghost" id="quit" style="margin-top:12px">End round</button>`);
  const svg = document.querySelector('#dg svg'), labels = svg.querySelector('.dg-labels');
  document.getElementById('quit').onclick = () => finish(true);
  svg.querySelectorAll('.part').forEach((g) => {
    g.addEventListener('click', () => tap(g.dataset.part));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tap(g.dataset.part); } });
  });
  show();

  function show() {
    if (ended) return;
    if (s.i >= list.length) return finish(false);
    s.locked = false;
    labels.innerHTML = '';
    svg.querySelectorAll('.part').forEach((g) => g.classList.remove('ok', 'no', 'dim'));
    document.getElementById('q').textContent = list[s.i].q;
    document.querySelector('.hud b').textContent = `🫀 ${s.i + 1} / ${list.length}`;
    document.getElementById('pb').style.width = (s.i / list.length) * 100 + '%';
    document.getElementById('after').innerHTML = '';
  }

  function tap(partId) {
    if (s.locked || ended) return;
    s.locked = true;
    const pr = list[s.i], ok = partId === pr.part;
    svg.querySelectorAll('.part').forEach((g) => g.classList.add('dim'));
    const right = svg.querySelector(`.part[data-part="${pr.part}"]`);
    right.classList.remove('dim'); right.classList.add('ok');
    labels.innerHTML = labelSvg(byId[pr.part], 'ok');
    if (!ok) {
      const wrong = svg.querySelector(`.part[data-part="${partId}"]`);
      wrong.classList.remove('dim'); wrong.classList.add('no');
      labels.innerHTML += labelSvg(byId[partId], 'no');
      s.streak = 0; fx.wrong();
    } else {
      s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak);
      s.score += 10 * streakMult(s.streak); fx.right();
    }
    document.getElementById('sc').textContent = s.score;
    document.getElementById('c').textContent = 'x' + streakMult(s.streak);
    s.log.push({ ok, q: { id: `${set.id}#${pr.part}`, subject: set.subject, topic: set.topic, revisable: false }, pr, tapped: partId });
    document.getElementById('after').innerHTML = `<div class="card review ${ok ? 'ok' : 'no'}" style="margin-top:10px">
        <b>${ok ? '✅ Correct!' : `❌ That is the ${esc(byId[partId].name.toLowerCase())}.`}</b>
        <div class="small" style="margin-top:4px">${ok ? '' : `Answer: <b>${esc(byId[pr.part].name)}</b>. `}${esc(pr.why)}</div></div>
      <button class="btn" id="next">${s.i + 1 < list.length ? 'Next →' : 'Finish'}</button>`;
    document.getElementById('next').onclick = () => { s.i++; show(); };
  }

  function finish(quit) {
    if (ended) return;
    ended = true;
    const r = saveSession({ game: 'labelit', score: s.score, log: s.log, board: !quit, bestStreak: s.bestStreak });
    fx.end();
    showResult({
      title: quit ? 'Round ended' : '🏷️ Diagram done!', score: s.score, isBest: r.isBest, best: r.prevBest ?? 0, rewards: r.rewards,
      stats: [[`${r.correct}/${r.total}`, 'correct'], [`${r.acc}%`, 'accuracy'], [s.bestStreak, 'best streak']],
      extraHtml: `${s.log.some((l) => !l.ok) ? `<h2>To revise</h2>${s.log.filter((l) => !l.ok).map((l) => `<div class="card review no">
          <div style="font-weight:600">${esc(l.pr.q)}</div><div class="ans">✔ <b>${esc(byId[l.pr.part].name)}</b> <span class="muted small">(you tapped: ${esc(byId[l.tapped].name)})</span></div>
          <div class="small">${esc(l.pr.why)}</div></div>`).join('')}` : ''}
        <div class="ref">📖 ${esc(set.reference?.book)} — ${esc(set.reference?.chapter)} ${set.verified ? '' : '<span class="badge warn">not yet doctor-verified</span>'}</div>
        <button class="btn secondary" id="studyAgain" style="margin-top:10px">📖 Study this diagram</button>`,
      log: [], pickHash: '#/pick/labelit', pickLabel: '🗂 Other diagrams'
    });
    document.getElementById('again').onclick = () => play(set, sets);
    document.getElementById('studyAgain').onclick = () => study(set, sets);
  }
}
