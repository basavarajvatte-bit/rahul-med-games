// Medi Runner: a fixed 2-minute endless run. Original code and art (doctor runner, pill bottles,
// syringes, virus blobs). Game feel inspired by the BSD-licensed Chromium offline runner; no code or
// sprites copied. No lives, no game over, score never goes down.
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { streakMult as mult, saveSession } from '../scoring.js';
import { rng } from './daily.js';
import { player, getChallenge, createChallenge, challengeShareHtml } from '../online.js';

const ROUND = 120;          // seconds per race
const FREE_TIME = 4;        // full points if answered within this many seconds
const ptsFactor = (sec) => (sec <= FREE_TIME ? 1 : Math.max(0.3, 1 - (sec - FREE_TIME) * 0.1)); // slow answer = fewer points (min 30%)
const ASK_AT = 3.5;         // ask when obstacle is this many seconds away
const GRAV = 2600, JUMP_V = 820;
const BASE = { 1: 10, 2: 15, 3: 20 };
const TYPES = ['pill', 'syringe', 'virus'];
const speedAt = (t) => 260 + 300 * Math.min(1, t / ROUND);   // px/s, rises over the round
const levelAt = (t) => (t < 40 ? 1 : t < 80 ? 2 : 3);          // question difficulty rises too

// Every race uses a seed, so the same seed + same question list = same questions in the same order.
// That is what makes "Challenge a friend" fair. Challenges use built-in questions only (the same on every phone).
const builtInOnly = (q) => !q.deckId && !String(q.id).startsWith('adm-');
const newSeed = () => Math.random().toString(36).slice(2, 10);

export async function startMediRunner({ subject, topic, label, extra }) {
  let ch = null;
  if (extra?.startsWith('ch:')) {
    ch = await getChallenge(extra.slice(3));
    if (!ch) { render(`<div class="card"><b>⚠️ Challenge not found (are you online?).</b></div><a class="btn" href="#/home">🏠 Home</a>`); return; }
  }
  let all = (await getQuestions({ subject, topic, type: 'mcq' })).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  if (ch) all = all.filter(builtInOnly);
  const shareable = !ch && !subject.startsWith('deck:') && all.length > 0 && all.every(builtInOnly);
  if (!all.length) {
    render(`<div class="card"><b>No questions here yet.</b><a class="btn" href="#/pick/medirunner">Choose topic</a></div>`);
    return;
  }
  const board = store.board('medirunner').slice(0, 5);
  render(`<div class="card center">
      <div style="font-size:48px">🏃‍♂️</div><h1>Medi Runner</h1>
      <p class="muted">${ch ? `⚔️ Challenge from <b>${esc(ch.by)}</b> — same questions for both of you` : esc(label.replace('Medi Runner · ', ''))}</p>
      <p>A <b>2-minute race</b>. Before each obstacle a question pops up with 2 choices.<br>
      Take your time — the doctor waits at the obstacle until you answer. Fast answers get <b>full points</b>, slow ones a bit less.<br>
      Right = jump + points (3 in a row = <b>x2</b>). Wrong = you stumble and slow down. No game over!</p>
      <button class="btn" id="go">Start race</button>
    </div>
    ${board.length ? `<h2>🏆 Your best races</h2><div class="card">${board.map((b, i) =>
      `<div class="row"><b>#${i + 1}</b><span class="spacer"></span><b>${b.score}</b><span class="muted small">${b.acc}% · ${esc(b.date)}</span></div>`).join('')}</div>` : ''}`);
  document.getElementById('go').onclick = () => run(all, { seed: ch ? ch.seed : newSeed(), ch, shareable, subject, topic });
}

function run(all, meta) {
  const rnd = rng('medirunner-' + meta.seed);
  render(`
    <div class="hud"><div class="timer" id="mt">2:00</div><div class="combo" id="mm">x1</div><div class="score" id="ms">0</div><button class="icon-btn" id="pz" aria-label="Pause">⏸</button></div>
    <div class="mr-stage" id="stage"><canvas id="cv" aria-label="Runner track. Tap to jump."></canvas>
      <button class="mr-pause" id="pzov" hidden>⏸ Paused<br><span class="small muted">Take your time to read. Tap here or ▶ to continue.</span></button></div>
    <div class="mr-panel" id="mp"></div>
    <button class="btn ghost" id="quit" style="margin-top:12px">End race</button>`);
  const $ = (id) => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d'), stage = $('stage'), panel = $('mp');
  const css = getComputedStyle(document.documentElement);
  const col = { text: css.getPropertyValue('--text').trim(), card: css.getPropertyValue('--card').trim(),
    card2: css.getPropertyValue('--card2').trim(), accent: css.getPropertyValue('--accent').trim(), muted: css.getPropertyValue('--muted').trim() };

  let W = 360, H = 220, dpr = 1;
  const resize = () => {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = stage.clientWidth; H = stage.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const ro = new ResizeObserver(resize); ro.observe(stage); resize();

  const used = new Set();
  const g = { t: 0, score: 0, streak: 0, bestStreak: 0, log: [], obs: null, nextSpawn: 1.2, y: 0, vy: 0,
    slowUntil: -1, stumbleUntil: -1, q: null, qStart: 0, qDone: true, floats: [], dist: 0, running: true, paused: false };
  const runnerX = () => Math.min(90, W * 0.18);
  const groundY = () => H - 30;

  idlePanel('Tap the track to jump · answer questions to clear obstacles');

  // ---- input ----
  const tapJump = (e) => { e.preventDefault(); if (canFreeJump()) jump(); };
  cv.addEventListener('pointerdown', tapJump);
  const key = (e) => {
    if (e.key === 'p' || e.key === 'P') togglePause();
    if (e.code === 'Space') { e.preventDefault(); if (canFreeJump()) jump(); }
    if (!g.qDone && (e.key === '1' || e.key === '2')) panel.querySelectorAll('.opt')[+e.key - 1]?.click();
  };
  document.addEventListener('keydown', key);
  let hidden = false, userPause = false;
  const syncPause = () => { g.paused = hidden || userPause; last = performance.now(); };
  const vis = () => { hidden = document.hidden; syncPause(); };
  function togglePause(force) {
    userPause = typeof force === 'boolean' ? force : !userPause;
    $('pz').textContent = userPause ? '▶' : '⏸';
    $('pz').setAttribute('aria-label', userPause ? 'Resume' : 'Pause');
    $('pzov').hidden = !userPause;
    syncPause();
  }
  $('pz').onclick = () => togglePause();
  $('pzov').onclick = () => togglePause(false);
  document.addEventListener('visibilitychange', vis);
  $('quit').onclick = () => finish(true);

  let last = performance.now(), raf = requestAnimationFrame(frame);
  onLeave(stop);
  function stop() {
    g.running = false; cancelAnimationFrame(raf); ro.disconnect();
    document.removeEventListener('keydown', key); document.removeEventListener('visibilitychange', vis);
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!g.paused) update(dt);
    if (!g.running) return;
    draw();
    raf = requestAnimationFrame(frame);
  }

  function canFreeJump() { return g.y === 0 && g.qDone && !(g.obs && g.obs.state === 'failed'); }
  function jump() { if (g.y === 0) { g.vy = JUMP_V; g.y = 0.01; } }

  function update(dt) {
    g.t += dt;
    if (g.t >= ROUND) return finish(false);
    const base = speedAt(g.t);
    let v = g.t < g.slowUntil ? base * 0.45 : base;

    if (g.y > 0) { g.vy -= GRAV * dt; g.y += g.vy * dt; if (g.y <= 0) { g.y = 0; g.vy = 0; } }

    // spawn the next obstacle
    if (!g.obs && g.t >= g.nextSpawn && ROUND - g.t > FREE_TIME + 1) {
      g.obs = { x: Math.max(W + 40, runnerX() + base * (ASK_AT + 0.25)), type: TYPES[(Math.random() * 3) | 0], state: 'idle', fly: null };
    }
    const o = g.obs;
    // the doctor stops in front of an obstacle until its question is answered
    if (o && o.state === 'asking' && !o.fly && o.x - v * dt - (runnerX() + 18) < 6) v = 0;
    g.dist += v * dt;
    if (o) {
      if (o.fly) { o.x += o.fly.vx * dt; o.fly.vy += GRAV * dt; o.fly.y += o.fly.vy * dt; o.fly.r += o.fly.vr * dt; }
      else o.x -= v * dt;
      const gap = o.x - (runnerX() + 18);                 // distance to the runner's front
      if (o.state === 'idle' && gap / base <= ASK_AT) ask();
      if (o.state === 'cleared' && g.y === 0 && gap < base * 0.3) jump();
      if (o.state === 'failed' && gap <= 0 && !o.fly) {   // trip over it
        g.slowUntil = g.t + 1; g.stumbleUntil = g.t + 1;
        o.fly = { vx: 260, vy: -700, y: 0, r: 0, vr: 9 };
        if (store.setting('vibration') && navigator.vibrate) navigator.vibrate(40);
      }
      if (o.x < -60 || (o.fly && o.fly.y > 400)) { g.obs = null; g.nextSpawn = g.t + 0.4 + Math.random() * 0.6; }
    }

    for (const f of g.floats) { f.life -= dt; f.y -= 40 * dt; }
    g.floats = g.floats.filter((f) => f.life > 0);

    // HUD (cheap text updates)
    const left = Math.ceil(ROUND - g.t), m = (left / 60) | 0, s = left % 60;
    const tTxt = `${m}:${String(s).padStart(2, '0')}`;
    if ($('mt').textContent !== tTxt) { $('mt').textContent = tTxt; $('mt').classList.toggle('low', left <= 10); }
    if (!g.qDone) {
      const f = ptsFactor(g.t - g.qStart), bar = $('qbar'), lbl = $('qpts');
      if (bar) bar.style.width = f * 100 + '%';
      const txt = `+${qPoints(f)} pts`;
      if (lbl && lbl.textContent !== txt) lbl.textContent = txt;
    }
  }

  // Wrong questions come back later in the same race (after 2 other questions) until answered right.
  const retry = [];            // { q, due }
  let asked = 0;
  function pickQuestion() {
    asked++;
    const back = retry.find((r) => asked >= r.due);
    if (back) return withChoices(back.q, true);
    const lvl = levelAt(g.t);
    let pool = all.filter((q) => !used.has(q.id) && q.difficulty === lvl);
    if (!pool.length) pool = all.filter((q) => !used.has(q.id) && q.difficulty <= lvl);
    if (!pool.length) pool = all.filter((q) => !used.has(q.id));
    if (!pool.length) { used.clear(); pool = all; }
    const q = pool[(rnd() * pool.length) | 0];
    used.add(q.id);
    return withChoices(q, false);
  }
  function withChoices(q, again) {
    const wrongs = q.options.map((_, i) => i).filter((i) => i !== q.answer);
    const wrong = wrongs[(rnd() * wrongs.length) | 0];
    return { q, again, choices: rnd() < 0.5 ? [q.answer, wrong] : [wrong, q.answer] };
  }

  function ask() {
    g.obs.state = 'asking';
    const { q, choices, again } = pickQuestion();
    g.q = q; g.qStart = g.t; g.qDone = false;
    panel.innerHTML = `
      <div class="row" style="margin-bottom:8px"><div class="bar" style="flex:1;margin:0"><i id="qbar" style="width:100%;transition:none"></i></div><b id="qpts" class="small">+${qPoints(1)} pts</b></div>
      ${again ? '<div class="badge warn" style="margin-bottom:6px">🔁 Try again — you missed this one</div>' : ''}
      <div class="mr-q">${esc(q.question)}</div>
      <div class="mr-opts">${choices.map((k) => `<button class="opt" data-k="${k}">${esc(q.options[k])}</button>`).join('')}</div>`;
    panel.querySelectorAll('.opt').forEach((b) => b.onclick = () => resolve(+b.dataset.k));
  }

  function resolve(pick) {
    if (g.qDone) return;
    g.qDone = true;
    if (userPause) togglePause(false);   // answering resumes the race
    const q = g.q, o = g.obs, ok = pick === q.answer;
    g.log.push({ q, picked: pick, ok });
    panel.querySelectorAll('.opt').forEach((b) => {
      b.disabled = true;
      if (+b.dataset.k === q.answer) b.classList.add('right');
      else if (+b.dataset.k === pick) b.classList.add('wrong');
    });
    if (ok) {
      const pts = qPoints(ptsFactor(g.t - g.qStart)); // uses the streak this answer creates
      g.streak++; g.bestStreak = Math.max(g.bestStreak, g.streak);
      g.score += pts; addFloat(`+${pts}`, '#22c55e'); fx.right();
      const r = retry.findIndex((x) => x.q === q); if (r >= 0) retry.splice(r, 1);
      if (o) o.state = 'cleared';
    } else {
      g.streak = 0; addFloat(pick == null ? 'Too late!' : 'Oops!', '#ef4444'); fx.wrong();
      if (o) o.state = 'failed';
      const r = retry.find((x) => x.q === q);
      if (r) r.due = asked + 3; else retry.push({ q, due: asked + 3 });
    }
    $('ms').textContent = g.score;
    $('mm').textContent = 'x' + mult(g.streak);
    const qRef = q;
    setTimeout(() => { if (g.running && g.qDone && g.q === qRef) idlePanel(ok ? streakMsg() : '🔁 This question will come back — get it right next time!'); }, ok ? 650 : 1400);
  }

  function qPoints(f) { return Math.max(1, Math.round((BASE[g.q?.difficulty] || 10) * mult(g.streak + 1) * f)); }
  function streakMsg() { return g.streak >= 3 ? `🔥 ${g.streak} in a row — x${mult(g.streak)} points!` : 'Nice! Keep going…'; }
  function idlePanel(msg) { panel.innerHTML = `<div class="mr-idle muted">${esc(msg)}</div>`; }
  function addFloat(text, color) { g.floats.push({ text, color, x: runnerX() + 10, y: groundY() - 90, life: 0.9 }); }

  // ---- drawing (simple shapes only, no images) ----
  function draw() {
    const gy = groundY(), rx = runnerX();
    ctx.clearRect(0, 0, W, H);

    // far hospital skyline (parallax)
    ctx.fillStyle = col.card2;
    const span = 150, off = (g.dist * 0.25) % span;
    for (let i = -1; i < W / span + 2; i++) {
      const id = Math.floor(g.dist * 0.25 / span) + i;
      const h = 40 + ((id * 37) % 5) * 14, x = i * span - off, w = 70 + ((id * 13) % 3) * 18;
      ctx.fillRect(x, gy - h, w, h);
      if (id % 3 === 0) { ctx.fillStyle = col.card; ctx.fillRect(x + w / 2 - 3, gy - h + 8, 6, 18); ctx.fillRect(x + w / 2 - 9, gy - h + 14, 18, 6); ctx.fillStyle = col.card2; }
    }
    // ground
    ctx.fillStyle = col.muted; ctx.fillRect(0, gy, W, 2);
    const dash = 46, doff = g.dist % dash;
    for (let x = -doff; x < W; x += dash) ctx.fillRect(x, gy + 10, 16, 2);

    if (g.obs && g.obs.x > W + 10 && !g.obs.fly) {           // incoming warning at the right edge
      const pulse = 0.6 + 0.4 * Math.sin(g.t * 10);
      ctx.globalAlpha = pulse; ctx.fillStyle = '#f59e0b';
      ctx.beginPath(); ctx.moveTo(W - 8, gy - 22); ctx.lineTo(W - 26, gy - 34); ctx.lineTo(W - 26, gy - 10); ctx.fill();
      ctx.globalAlpha = 1;
    } else if (g.obs) drawObstacle(g.obs, gy);
    drawRunner(rx, gy - g.y);

    ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center';
    for (const f of g.floats) { ctx.globalAlpha = Math.min(1, f.life * 2); ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y); }
    ctx.globalAlpha = 1;
  }

  function drawRunner(x, footY) {
    const stumbling = g.t < g.stumbleUntil;
    const phase = g.y > 0 ? 0 : Math.sin(g.dist / 14);
    ctx.save(); ctx.translate(x, footY);
    if (stumbling) ctx.rotate(0.35 + Math.sin(g.t * 30) * 0.06);
    ctx.lineCap = 'round';
    // legs
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(-8 * phase, 0); ctx.moveTo(0, -22); ctx.lineTo(8 * phase, 0); ctx.stroke();
    // white coat
    ctx.fillStyle = '#f8fafc'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.5;
    roundRect(-12, -50, 24, 32, 6); ctx.fill(); ctx.stroke();
    // red cross on coat
    ctx.fillStyle = '#ef4444'; ctx.fillRect(3, -44, 3, 9); ctx.fillRect(0.5, -41, 8, 3);
    // arm swinging
    ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(0, -44); ctx.lineTo(10 * -phase, -28); ctx.stroke();
    // stethoscope
    ctx.strokeStyle = '#0ea5e9'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-2, -46, 7, 0.2, Math.PI - 0.2); ctx.stroke();
    // head + hair
    ctx.fillStyle = '#c68642'; ctx.beginPath(); ctx.arc(0, -60, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1f2937'; ctx.beginPath(); ctx.arc(0, -63, 10, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111'; ctx.fillRect(4, -62, 2.5, 2.5);
    ctx.restore();
  }

  function drawObstacle(o, gy) {
    ctx.save();
    ctx.translate(o.x, gy + (o.fly ? o.fly.y : 0));
    if (o.fly) ctx.rotate(o.fly.r);
    if (o.type === 'pill') {
      ctx.fillStyle = '#f97316'; roundRect(-13, -34, 26, 34, 4); ctx.fill();
      ctx.fillStyle = '#f8fafc'; roundRect(-15, -42, 30, 9, 3); ctx.fill(); ctx.fillRect(-10, -24, 20, 10);
      ctx.fillStyle = '#f97316'; ctx.fillRect(-6, -21, 12, 3);
    } else if (o.type === 'syringe') {
      ctx.fillStyle = '#64748b'; ctx.fillRect(-11, -4, 22, 4); ctx.fillRect(-2, -14, 4, 10);   // plunger
      ctx.fillStyle = '#bae6fd'; ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 1.5;
      roundRect(-7, -46, 14, 32, 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#38bdf8'; ctx.fillRect(-5, -32, 10, 16);                               // liquid
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -46); ctx.lineTo(0, -60); ctx.stroke();
    } else {
      const bob = o.fly ? 0 : Math.sin(g.t * 6) * 3, cy = -20 + bob;
      ctx.fillStyle = '#22c55e';
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + g.t; ctx.beginPath(); ctx.arc(Math.cos(a) * 20, cy + Math.sin(a) * 20, 4, 0, Math.PI * 2); ctx.fill(); }
      ctx.beginPath(); ctx.arc(0, cy, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#14532d'; ctx.beginPath(); ctx.arc(-5, cy - 3, 2.5, 0, Math.PI * 2); ctx.arc(5, cy - 3, 2.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

  function finish(quit) {
    if (!g.running) return;
    stop();
    const { rewards, correct, total, acc, rank, prevBest, isBest, missed } = saveSession({ game: 'medirunner', score: g.score, log: g.log, board: !quit, bestStreak: g.bestStreak, challenge: meta.ch?.code || null });
    fx.end();
    // missed questions, marked if they were answered right later in the race
    const wrongLog = missed.map((l) => ({ ...l, fixed: !retry.some((r) => r.q === l.q) }));
    const fixedCount = wrongLog.filter((l) => l.fixed).length;
    showResult({
      title: quit ? 'Race ended' : '🏁 Finish line!', score: g.score,
      isBest, best: prevBest || 0, rewards,
      stats: [[`${correct}/${total}`, 'correct'], [`${acc}%`, 'accuracy'], [g.bestStreak, 'best streak']],
 extraHtml: (wrongLog.length ? `<p class="center">🔁 Fixed in the race: <b>${fixedCount} of ${wrongLog.length}</b> missed questions</p>` : '') + (rank ? `<p class="center muted">#${rank} on your local high-score board</p>` : `<p class="center muted small">Ended early — not saved on the high-score board.</p>`),
      log: wrongLog.length ? wrongLog : [], pickHash: '#/pick/medirunner'
    });
    if (!wrongLog.length && total) document.querySelector('main').insertAdjacentHTML('beforeend', '<div class="card center">🎯 No wrong answers — perfect run!</div>');
    // ---- online: challenge results / Challenge a friend ----
    const host = document.createElement('div');
    document.getElementById('again').insertAdjacentElement('beforebegin', host);
    if (meta.ch) host.innerHTML = `<a class="btn" href="#/challenge/${esc(meta.ch.code)}">🏆 See the challenge scores</a>`;
    else if (!quit && total && meta.shareable) {
      if (!player.get()) host.innerHTML = `<a class="btn secondary" href="#/online">🌐 Go online to challenge friends</a>`;
      else {
        host.innerHTML = `<button class="btn" id="chal">⚔️ Challenge a friend (same questions)</button>`;
        document.getElementById('chal').onclick = async (e) => {
          e.target.disabled = true; e.target.textContent = 'Creating challenge…';
          try { const code = await createChallenge({ seed: meta.seed, subject: meta.subject, topic: meta.topic, score: g.score, acc, total }); host.innerHTML = challengeShareHtml(code, g.score); }
          catch (err) { e.target.disabled = false; e.target.textContent = '⚠️ ' + (navigator.onLine ? err.message : 'You are offline') + ' — tap to retry'; }
        };
      }
    }
  }
}
