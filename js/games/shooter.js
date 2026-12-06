// Answer Shooter: aim the syringe-gun at the balloon with the right answer.
// Original code; every picture is drawn from simple shapes, every sound is made with WebAudio.
// Endless: no lives, no game over. +4 right, -4 wrong (score may go below zero), miss = 0.
import { render, esc, onLeave } from '../app.js';
import { getQuestions, shuffle } from '../content.js';
import { store } from '../store.js';
import { fx } from '../fx.js';
import { showResult } from '../result.js';
import { saveSession } from '../scoring.js';

const RIGHT = 4, WRONG = -4, GOLD_BONUS = 4, GOLD_EVERY = 5;
const BULLET_SPEED = 950;          // px per second
const MAX_ANGLE = 1.2;             // ~70° either side of straight up
const COLORS = ['#f472b6', '#f59e0b', '#2dd4bf'];

export async function startShooter({ subject = 'all', topic = 'all' } = {}) {
  const all = (await getQuestions({ subject, topic, type: 'mcq3' })).filter((q) => q.options.length >= 3);   // needs 3 balloons
  if (!all.length) { render(`<div class="card"><b>No questions yet.</b></div>`); return; }
  const board = store.board('shooter').slice(0, 5);
  render(`<div class="card center">
      <div style="font-size:48px">🎯</div><h1>Answer Shooter</h1>
      <p>Three balloons, one right answer. <b>Drag</b> to aim, <b>let go</b> (or tap FIRE) to shoot.</p>
      <p class="muted">Right +4 · Wrong −4 · Miss = shoot again.<br>5 right in a row = 🌟 golden bonus +4.<br>Every 10 questions the balloons start moving. Tap Stop when you're done.</p>
      <button class="btn" id="go">Start</button>
    </div>
    ${board.length ? `<h2>🏆 Your best sessions</h2><div class="card">${board.map((b, i) =>
      `<div class="row"><b>#${i + 1}</b><span class="spacer"></span><b>${b.score}</b><span class="muted small">${b.acc}% · ${esc(b.date)}</span></div>`).join('')}</div>` : ''}`);
  document.getElementById('go').onclick = () => run(all);
}

function run(all) {
  render(`
    <div class="as-hud"><div class="as-topic" id="tp">…</div><div class="score" id="sc">0</div>
      <button class="icon-btn" id="mute" aria-label="Sound">${store.setting('sound') ? '🔊' : '🔇'}</button></div>
    <div class="as-stage" id="stage"><canvas id="cv" aria-label="Shooting range. Drag to aim, release to shoot."></canvas></div>
    <div class="row" style="margin-top:10px"><button class="btn secondary" id="stop" style="flex:1">■ Stop</button><button class="btn" id="fire" style="flex:2">🔫 FIRE</button></div>`);
  const $ = (id) => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d'), stage = $('stage');
  const css = getComputedStyle(document.documentElement);
  const col = { text: css.getPropertyValue('--text').trim(), card2: css.getPropertyValue('--card2').trim(), muted: css.getPropertyValue('--muted').trim(), bg: css.getPropertyValue('--bg').trim() };

  let W = 360, H = 560;
  const g = { t: 0, score: 0, streak: 0, bestStreak: 0, answered: 0, log: [], angle: 0, state: 'aim', bullet: null,
    q: null, targets: [], layout: null, banner: null, parts: [], floats: [], until: 0, golden: false, running: true, aiming: false };
  let deck = shuffle(all), deckI = 0;

  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = stage.clientWidth; H = stage.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (g.q) layoutText();
  };
  const ro = new ResizeObserver(resize); ro.observe(stage); resize();

  // ---- geometry ----
  const gunX = () => W / 2, gunY = () => H - 34, BARREL = 66;
  const rx = () => Math.min((W - 36) / 6, 96), ry = () => rx() * 1.3;   // tall balloons = room for 3 short lines
  const rowY = () => Math.max(ry() + 46, H * 0.2);
  const panel = () => { const h = Math.min(130, H * 0.22); return { x: 12, y: gunY() - BARREL - 22 - h, w: W - 24, h }; };
  const level = () => Math.floor(g.answered / 10);              // 0 = still, then moving and faster
  const tip = () => ({ x: gunX() + Math.sin(g.angle) * BARREL, y: gunY() - Math.cos(g.angle) * BARREL });

  // targets slide on a loop once the level rises; returns every visible copy (for the wrap-around)
  function targetSpots(i) {
    const lv = level(), sp = Math.max(W / 3, 2 * rx() + 12), L = 3 * sp;
    const bob = Math.sin(g.t * 2 + i * 2) * 4;
    if (lv === 0) return [{ x: sp * (i + 0.5) + (W - L) / 2, y: rowY() + bob }];
    const speed = Math.min(150, 25 + lv * 20) * (lv % 2 ? 1 : -1);
    let x = (((sp * (i + 0.5) + g.t * speed) % L) + L) % L + (W - L) / 2;
    const out = [{ x, y: rowY() + bob }];
    if (x > L - rx() + (W - L) / 2) out.push({ x: x - L, y: rowY() + bob });
    if (x < rx() + (W - L) / 2) out.push({ x: x + L, y: rowY() + bob });
    return out;
  }

  // ---- questions ----
  function nextQuestion() {
    if (deckI >= deck.length) { deck = shuffle(all); deckI = 0; }
    const q = deck[deckI++];
    const wrongs = shuffle(q.options.map((_, i) => i).filter((i) => i !== q.answer)).slice(0, 2);
    const keys = shuffle([q.answer, ...wrongs]);                 // right answer lands in a random slot
    const colors = shuffle(COLORS);
    g.q = q;
    g.targets = keys.map((k, i) => ({ k, color: colors[i], alive: true, shake: 0 }));
    g.state = 'aim'; g.banner = null; g.bullet = null;
    $('tp').textContent = `${q.subject} · ${q.topic}`;
    layoutText();
  }
  function layoutText() {
    const p = panel();
    g.layout = { q: fit(g.q.question, p.w - 28, 4, 18, 12, '600'),
      opts: g.targets.map((t) => fit(g.q.options[t.k], rx() * 1.72, 3, 16, 10, '700')) };
  }
  // wrap text into maxLines, shrinking the font; ellipsis if it still does not fit
  function fit(text, maxW, maxLines, big, small, weight) {
    for (let size = big; size >= small; size--) {
      ctx.font = `${weight} ${size}px system-ui, sans-serif`;
      const lines = wrap(text, maxW);
      if (lines.length <= maxLines) return { size, weight, lines };
    }
    ctx.font = `${weight} ${small}px system-ui, sans-serif`;
    const lines = wrap(text, maxW).slice(0, maxLines);
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
    lines[maxLines - 1] = last + '…';
    return { size: small, weight, lines };
  }
  function wrap(text, maxW) {
    const words = String(text).split(/\s+/), lines = []; let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width <= maxW || !line) line = test; else { lines.push(line); line = w; }
    }
    if (line) lines.push(line);
    return lines;
  }

  // ---- input ----
  const aimAt = (e) => {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const a = Math.atan2(x - gunX(), gunY() - Math.min(y, gunY() - 20));
    g.angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, a));
  };
  cv.addEventListener('pointerdown', (e) => { e.preventDefault(); g.aiming = true; cv.setPointerCapture(e.pointerId); aimAt(e); });
  cv.addEventListener('pointermove', (e) => { if (g.aiming) aimAt(e); });
  cv.addEventListener('pointerup', (e) => { if (!g.aiming) return; g.aiming = false; aimAt(e); fire(); });
  cv.addEventListener('pointercancel', () => { g.aiming = false; });
  $('fire').onclick = fire;
  $('stop').onclick = finish;
  $('mute').onclick = () => { store.setSetting('sound', !store.setting('sound')); $('mute').textContent = store.setting('sound') ? '🔊' : '🔇'; };
  const key = (e) => {
    if (e.key === 'ArrowLeft') g.angle = Math.max(-MAX_ANGLE, g.angle - 0.06);
    if (e.key === 'ArrowRight') g.angle = Math.min(MAX_ANGLE, g.angle + 0.06);
    if (e.code === 'Space' || e.key === 'Enter') { e.preventDefault(); fire(); }
  };
  document.addEventListener('keydown', key);

  function fire() {
    if (g.state !== 'aim' || !g.running) return;
    const p = tip();
    g.bullet = { x: p.x, y: p.y, vx: Math.sin(g.angle) * BULLET_SPEED, vy: -Math.cos(g.angle) * BULLET_SPEED, trail: [] };
    g.state = 'flying'; fx.shoot();
  }

  // ---- loop ----
  let last = performance.now(), raf = requestAnimationFrame(frame);
  onLeave(stop);
  function stop() { g.running = false; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('keydown', key); }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!document.hidden) update(dt);
    if (!g.running) return;
    draw();
    raf = requestAnimationFrame(frame);
  }

  function update(dt) {
    g.t += dt;
    const b = g.bullet;
    if (g.state === 'flying' && b) {
      b.trail.push(b.x, b.y); if (b.trail.length > 12) b.trail.splice(0, 2);
      b.x += b.vx * dt; b.y += b.vy * dt;
      const R = rx(), RY = ry();
      g.targets.forEach((t, i) => {
        if (g.state !== 'flying' || !t.alive) return;
        for (const s of targetSpots(i)) {
          if (((b.x - s.x) / R) ** 2 + ((b.y - s.y) / RY) ** 2 <= 1) { hit(i, s); return; }
        }
      });
      if (g.state === 'flying' && (b.y < -20 || b.x < -20 || b.x > W + 20)) {
        g.state = 'aim'; g.bullet = null; fx.miss(); addFloat('Missed — shoot again', W / 2, rowY() + ry() + 40, col.muted, 15);
      }
    }
    if (g.state === 'result' && g.t >= g.until) nextQuestion();
    for (const p of g.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; p.life -= dt; }
    g.parts = g.parts.filter((p) => p.life > 0);
    for (const f of g.floats) { f.y -= 30 * dt; f.life -= dt; }
    g.floats = g.floats.filter((f) => f.life > 0);
    for (const t of g.targets) t.shake = Math.max(0, t.shake - dt);
  }

  function hit(i, spot) {
    const t = g.targets[i], q = g.q, ok = t.k === q.answer;
    g.bullet = null; g.state = 'result'; g.answered++;
    g.log.push({ q, picked: t.k, ok });
    if (ok) {
      t.alive = false; burst(spot.x, spot.y, t.color, 26);
      g.score += RIGHT; g.streak++; g.bestStreak = Math.max(g.bestStreak, g.streak);
      g.banner = { text: 'RIGHT ✔', color: '#22c55e', sub: null };
      fx.right();
      if (g.streak % GOLD_EVERY === 0) {             // golden streak bonus
        g.score += GOLD_BONUS; fx.gold();
        burst(gunX(), gunY() - 40, '#facc15', 40, true);
        addFloat(`🌟 ${g.streak} in a row! +${GOLD_BONUS}`, W / 2, rowY() + ry() + 70, '#facc15', 20);
      }
      g.until = g.t + 1.0;
    } else {
      t.shake = 0.5; burst(spot.x, spot.y, '#ef4444', 10);
      g.score += WRONG; g.streak = 0;
      const first = String(q.explanation).split(/(?<=\.)\s/)[0];
      g.banner = { text: 'WRONG ✘', color: '#ef4444', sub: `✔ ${q.options[q.answer]} — ${first}` };
      g.reveal = q.answer;
      fx.wrong();
      g.until = g.t + 1.5 + Math.min(1.5, first.length / 60);   // a little longer for long explanations
    }
    if (g.banner.sub) { const p = panel(); g.banner.subFit = fit(g.banner.sub, p.w - 28, 4, 16, 11, '500'); }
    addFloat(ok ? `+${RIGHT}` : `${WRONG}`, spot.x, spot.y - ry(), ok ? '#22c55e' : '#ef4444', 22);
    $('sc').textContent = g.score;
  }
  function burst(x, y, color, n, gold) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, s = 120 + Math.random() * (gold ? 380 : 260);
      g.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - (gold ? 200 : 0), life: 0.5 + Math.random() * 0.5, color, r: gold ? 4 : 3 + Math.random() * 3 });
    }
  }
  function addFloat(text, x, y, color, size) { g.floats.push({ text, x, y, color, size, life: 1.1 }); }

  // ---- drawing ----
  function draw() {
    ctx.clearRect(0, 0, W, H);
    const p = panel();
    // targets
    g.targets.forEach((t, i) => { if (t.alive) for (const s of targetSpots(i)) drawBalloon(t, i, s); });
    // question / explanation panel behind the gun
    ctx.fillStyle = col.card2; ctx.globalAlpha = 0.92; rr(p.x, p.y, p.w, p.h, 14); ctx.fill(); ctx.globalAlpha = 1;
    const showSub = g.banner && g.banner.subFit;
    drawLines(showSub ? g.banner.subFit : g.layout.q, W / 2, p.y + p.h / 2, p.w - 28, showSub ? '#bbf7d0' : col.text);
    // aim line (dotted), skipping the part behind the panel
    if (g.state === 'aim') {
      const s = tip(); ctx.fillStyle = col.text; ctx.globalAlpha = 0.55;
      for (let d = 14; d < H * 1.2; d += 16) {
        const x = s.x + Math.sin(g.angle) * d, y = s.y - Math.cos(g.angle) * d;
        if (y < -5 || x < -5 || x > W + 5) break;
        if (y > p.y && y < p.y + p.h && x > p.x && x < p.x + p.w) continue;
        ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // bullet
    const b = g.bullet;
    if (b) {
      const gold = (g.streak + 1) % GOLD_EVERY === 0;  // this shot could earn the golden bonus
      ctx.strokeStyle = gold ? '#facc15' : '#38bdf8'; ctx.lineWidth = 3; ctx.globalAlpha = 0.5;
      ctx.beginPath(); for (let k = 0; k < b.trail.length; k += 2) (k ? ctx.lineTo : ctx.moveTo).call(ctx, b.trail[k], b.trail[k + 1]); ctx.stroke();
      ctx.globalAlpha = 1; ctx.fillStyle = gold ? '#facc15' : '#7dd3fc';
      ctx.beginPath(); ctx.arc(b.x, b.y, gold ? 7 : 5, 0, Math.PI * 2); ctx.fill();
    }
    drawGun();
    // particles + floating text
    for (const q of g.parts) { ctx.globalAlpha = Math.min(1, q.life * 2); ctx.fillStyle = q.color; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const f of g.floats) { ctx.globalAlpha = Math.min(1, f.life * 2); ctx.fillStyle = f.color; ctx.font = `800 ${f.size}px system-ui, sans-serif`; ctx.fillText(f.text, f.x, f.y); }
    ctx.globalAlpha = 1;
    // big RIGHT / WRONG
    if (g.banner) {
      const y = rowY() + ry() + 34;
      ctx.font = `900 ${Math.min(44, W * 0.11)}px system-ui, sans-serif`;
      ctx.lineWidth = 6; ctx.strokeStyle = col.bg; ctx.strokeText(g.banner.text, W / 2, y);
      ctx.fillStyle = g.banner.color; ctx.fillText(g.banner.text, W / 2, y);
    }
    if (level() > 0 && g.state === 'aim' && g.answered % 10 === 0 && g.answered) {
      ctx.font = '700 14px system-ui, sans-serif'; ctx.fillStyle = '#f59e0b'; ctx.fillText(`Level ${level() + 1}: moving targets!`, W / 2, 16);
    }
  }

  function drawBalloon(t, i, s) {
    const R = rx(), RY = ry(), correct = g.state === 'result' && g.reveal === t.k && g.banner?.color === '#ef4444';
    const sx = s.x + (t.shake ? Math.sin(g.t * 60) * 5 : 0);
    // string
    ctx.strokeStyle = col.muted; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(sx, s.y + RY); ctx.quadraticCurveTo(sx + 8, s.y + RY + 18, sx, s.y + RY + 32); ctx.stroke();
    if (correct) {                                   // highlight the right answer after a wrong hit
      ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 6; ctx.globalAlpha = 0.6 + 0.4 * Math.sin(g.t * 12);
      ctx.beginPath(); ctx.ellipse(sx, s.y, R + 7, RY + 7, 0, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.fillStyle = t.shake ? '#ef4444' : t.color;
    ctx.beginPath(); ctx.ellipse(sx, s.y, R, RY, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(sx - 6, s.y + RY + 6); ctx.lineTo(sx + 6, s.y + RY + 6); ctx.lineTo(sx, s.y + RY - 2); ctx.fill();   // knot
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.ellipse(sx - R * 0.45, s.y - RY * 0.45, R * 0.16, RY * 0.24, -0.5, 0, Math.PI * 2); ctx.fill();
    drawLines(g.layout.opts[i], sx, s.y, R * 1.72, '#111827');
  }

  function drawLines(L, cx, cy, maxW, color) {
    if (!L) return;
    ctx.font = `${L.weight} ${L.size}px system-ui, sans-serif`; ctx.fillStyle = color;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lh = L.size * 1.22, top = cy - ((L.lines.length - 1) * lh) / 2;
    L.lines.forEach((ln, k) => ctx.fillText(ln, cx, top + k * lh, maxW));
  }

  function drawGun() {                               // original "syringe blaster"
    const x = gunX(), y = gunY();
    ctx.save(); ctx.translate(x, y); ctx.rotate(g.angle);
    ctx.fillStyle = '#94a3b8'; ctx.fillRect(-2, -BARREL - 14, 4, 16);                  // needle
    ctx.fillStyle = '#e0f2fe'; ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 2;
    rr(-11, -BARREL, 22, BARREL - 8, 5); ctx.fill(); ctx.stroke();                      // barrel
    ctx.fillStyle = g.streak % GOLD_EVERY === GOLD_EVERY - 1 ? '#facc15' : '#38bdf8';
    ctx.fillRect(-8, -BARREL + 10, 16, BARREL - 26);                                     // liquid (gold before a bonus shot)
    ctx.strokeStyle = '#0284c7'; ctx.lineWidth = 1;
    for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(-11, -BARREL + 14 + k * 9); ctx.lineTo(-4, -BARREL + 14 + k * 9); ctx.stroke(); }
    ctx.restore();
    ctx.fillStyle = '#334155'; ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.fill();          // base
    ctx.fillStyle = '#ef4444'; ctx.fillRect(x - 3, y - 10, 6, 20); ctx.fillRect(x - 10, y - 3, 20, 6); // red cross
  }
  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

  function finish() {
    if (!g.running) return;
    stop();
    const s = saveSession({ game: 'shooter', score: g.score, log: g.log, bestStreak: g.bestStreak });
    fx.end();
    showResult({
      title: '🎯 Session over', score: g.score, isBest: s.isBest, best: s.prevBest ?? 0, rewards: s.rewards,
      stats: [[s.total, 'answered'], [`${s.acc}%`, 'accuracy'], [g.bestStreak, 'best streak']],
      extraHtml: s.rank ? `<p class="center muted">#${s.rank} on your local high-score board</p>` : '',
      log: s.missed, pickHash: '#/games', pickLabel: '🎮 Other games'
    });
  }

  cv._test = { g, spots: targetSpots };   // used by automated tests only
  nextQuestion();
}
