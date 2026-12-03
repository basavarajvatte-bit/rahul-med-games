// Online features (Supabase, free tier): nickname "login", leaderboards, friends, Challenge a friend.
// The app talks only to the mq_* database functions. The publishable key below is meant to be public;
// the player's secret key stays on the device (the server stores only its hash).
import { render, esc, go } from './app.js';

const URL_ = 'https://boitdqoazeoebrsfnvfd.supabase.co';
const PUB_KEY = 'sb_publishable_AYusdc638kE6jhbR17ex0g_LfwokmO-';
const P_KEY = 'medquest.player', Q_KEY = 'medquest.outbox';
export const ONLINE_GAMES = { medirunner: 'Medi Runner', shooter: 'Answer Shooter', daily: 'Daily Challenge' };

async function rpc(fn, args) {
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: PUB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args)
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.message || `Server error ${res.status}`);
  return data;
}

// ---- player (stored on this device) ----
export const player = {
  get() { try { return JSON.parse(localStorage.getItem(P_KEY) || 'null'); } catch { return null; } },
  set(p) { try { localStorage.setItem(P_KEY, JSON.stringify(p)); } catch { /* blocked */ } },
  clear() { try { localStorage.removeItem(P_KEY); } catch { /* blocked */ } }
};
const newKey = () => { const a = new Uint8Array(24); crypto.getRandomValues(a); return 'mq_' + [...a].map((b) => b.toString(16).padStart(2, '0')).join(''); };

export async function join(name) {
  const key = player.get()?.key || newKey();
  const me = await rpc('mq_join', { p_key: key, p_name: name });
  player.set({ key, ...me });
  return me;
}
export async function restore(key) {
  const me = await rpc('mq_me', { p_key: key.trim() });
  if (!me) throw new Error('No player found for that code.');
  player.set({ key: key.trim(), ...me });
  return me;
}

// ---- scores: sent now, or kept in an outbox and sent when back online ----
const outbox = {
  get() { try { return JSON.parse(localStorage.getItem(Q_KEY) || '[]'); } catch { return []; } },
  set(l) { try { localStorage.setItem(Q_KEY, JSON.stringify(l.slice(-30))); } catch { /* blocked */ } }
};
export function submitScore({ game, score, acc, total, challenge = null }) {
  if (!ONLINE_GAMES[game] || !player.get() || !total) return;
  outbox.set([...outbox.get(), { game, score, acc, total, challenge, at: Date.now() }]);
  flush();
}
let flushing = false;
export async function flush() {
  const me = player.get();
  if (!me || flushing || !navigator.onLine) return;
  flushing = true;
  try {
    let list = outbox.get();
    while (list.length) {
      const s = list[0];
      try {
        await rpc('mq_submit', { p_key: me.key, p_game: s.game, p_score: Math.round(s.score), p_accuracy: Math.round(s.acc), p_answered: s.total, p_challenge: s.challenge });
      } catch (e) {
        if (/slow down/i.test(e.message)) { setTimeout(flush, 21000); break; }   // server asks to wait 20 s between scores
        if (/Failed to fetch|NetworkError|Load failed/i.test(e.message)) break;  // offline: keep for later
      }                                                                          // other errors (e.g. out of range): drop it
      list = outbox.get().slice(1); outbox.set(list);
    }
  } finally { flushing = false; }
}
window.addEventListener('online', flush);

export const board = (game, period, friends = false, challenge = null) =>
  rpc('mq_board', { p_game: game, p_period: period, p_key: player.get()?.key || null, p_friends: friends, p_challenge: challenge, p_limit: 50 });

// ---- Challenge a friend ----
// also records the creator's score for this challenge (their run used the same seed)
export async function createChallenge({ seed, subject = 'all', topic = 'all', score, acc, total }) {
  const me = player.get(); if (!me) throw new Error('Join the online leaderboard first.');
  return rpc('mq_challenge_new', { p_key: me.key, p_game: 'medirunner', p_seed: seed, p_subject: subject, p_topic: topic,
    p_score: Math.round(score), p_accuracy: Math.round(acc), p_answered: total });
}
export const challengeLink = (code) => `${location.origin}${location.pathname}#/challenge/${code}`;
export function challengeShareHtml(code, score) {
  const text = `🏃‍♂️ I scored ${score} in MedQuest Medi Runner. Same questions for you — can you beat me?\n${challengeLink(code)}`;
  return `<div class="card"><b>⚔️ Challenge a friend</b><p class="small">Your friend gets the <b>same questions</b> in the same order.</p>
    <pre class="share">${esc(text)}</pre>
    <a class="btn wa" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">🟢 Send on WhatsApp</a>
    <a class="btn secondary" href="#/challenge/${code}">🏆 See challenge scores</a></div>`;
}

// ================= Screens =================
const view = { game: 'medirunner', period: 'daily', friends: false };

export async function onlineScreen() {
  const me = player.get();
  if (!me) return joinView();
  render(`<h1>🌐 Online leaderboard</h1>
    <div class="card"><div class="row"><span style="font-size:32px">🧑‍⚕️</span><div style="flex:1"><b>${esc(me.name)}</b>
      <div class="muted small">Friend code: <b class="mono">${esc(me.friend_code)}</b></div></div><a class="btn-sm" href="#/online/me">⚙️ Profile</a></div></div>
    <div class="seg wide" role="tablist">${Object.entries(ONLINE_GAMES).map(([k, l]) => `<button class="${view.game === k ? 'on' : ''}" data-g="${k}">${l.replace('Daily Challenge', 'Daily').replace('Answer ', '')}</button>`).join('')}</div>
    <div class="seg wide" style="margin-top:8px">${[['daily', 'Today'], ['weekly', 'This week'], ['all', 'All time']].map(([k, l]) => `<button class="${view.period === k ? 'on' : ''}" data-p="${k}">${l}</button>`).join('')}</div>
    <div class="seg wide" style="margin-top:8px">${[[false, '🌍 Everyone'], [true, '👫 Friends']].map(([k, l]) => `<button class="${view.friends === k ? 'on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
    <div id="board" class="card" style="margin-top:12px"><p class="muted center">Loading…</p></div>
    <p class="muted small">Your best score in each period counts. Scores from ${Object.values(ONLINE_GAMES).join(', ')} are sent automatically when you finish.</p>`);
  document.querySelectorAll('[data-g]').forEach((b) => b.onclick = () => { view.game = b.dataset.g; onlineScreen(); });
  document.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => { view.period = b.dataset.p; onlineScreen(); });
  document.querySelectorAll('[data-f]').forEach((b) => b.onclick = () => { view.friends = b.dataset.f === 'true'; onlineScreen(); });
  flush();
  try { boardInto(document.getElementById('board'), await board(view.game, view.period, view.friends)); }
  catch (e) { document.getElementById('board').innerHTML = `<p class="center">⚠️ Could not load the leaderboard. ${navigator.onLine ? esc(e.message) : 'You are offline.'}</p>`; }
}

function boardInto(el, rows) {
  if (!rows?.length) { el.innerHTML = '<p class="muted center">No scores yet — be the first!</p>'; return; }
  el.innerHTML = `<table class="lb"><thead><tr><th>#</th><th>Player</th><th class="num">Score</th><th class="num">Acc.</th></tr></thead><tbody>
    ${rows.map((r) => `<tr class="${r.is_me ? 'me' : ''}"><td>${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</td><td>${esc(r.name)}${r.is_me ? ' (you)' : ''}</td>
      <td class="num"><b>${r.score}</b></td><td class="num">${r.accuracy}%</td></tr>`).join('')}</tbody></table>`;
}

function joinView(msg = '') {
  render(`<h1>🌐 Go online</h1>
    <div class="card form"><p>Pick a nickname to join the leaderboards, add friends and send challenges. <b>No email or password needed.</b></p>
      <label>Nickname<input id="nick" maxlength="20" placeholder="e.g. Dr Rahul" autocomplete="nickname"></label>
      <button class="btn" id="joinBtn">🌐 Join</button>
      <p class="small muted">Only your nickname and scores are shared. Don't use your full name if you prefer privacy.</p></div>
    <details class="card"><summary><b>Already joined on another phone?</b></summary>
      <div class="form" style="margin-top:8px"><label>Paste your secret player code<input id="rkey" autocomplete="off" spellcheck="false"></label>
      <button class="btn secondary" id="restoreBtn">↩ Restore my profile</button></div></details>
    <p id="jmsg" class="small" style="color:var(--bad)">${esc(msg)}</p>`);
  document.getElementById('joinBtn').onclick = async () => {
    const n = document.getElementById('nick').value.trim();
    if (n.length < 2) { document.getElementById('jmsg').textContent = 'Nickname must be at least 2 letters.'; return; }
    try { await join(n); onlineScreen(); } catch (e) { document.getElementById('jmsg').textContent = '⚠️ ' + (navigator.onLine ? e.message : 'You are offline.'); }
  };
  document.getElementById('restoreBtn').onclick = async () => {
    try { await restore(document.getElementById('rkey').value); onlineScreen(); } catch (e) { document.getElementById('jmsg').textContent = '⚠️ ' + e.message; }
  };
}

export async function profileScreen() {
  const me = player.get(); if (!me) return joinView();
  render(`<h1>⚙️ My online profile</h1>
    <div class="card form"><label>Nickname<input id="nick" maxlength="20" value="${esc(me.name)}"></label><button class="btn-sm go" id="rename">💾 Save name</button></div>
    <div class="card"><b>👫 Friends</b><p class="small">Your friend code: <b class="mono" style="font-size:18px">${esc(me.friend_code)}</b> — share it so friends can add you.</p>
      <div class="row"><input id="fcode" class="search" placeholder="Friend's code" maxlength="8" style="flex:1;text-transform:uppercase"><button class="btn-sm go" id="addf">➕ Add</button></div>
      <p id="fmsg" class="small"></p><div id="flist" class="small muted">Loading…</div></div>
    <div class="card"><b>🔑 Secret player code</b><p class="small">Use it to restore your profile on a new phone. <b>Never share it</b> — anyone with it can post scores as you.</p>
      <button class="btn-sm" id="showKey">Show code</button><pre class="share mono" id="key" hidden>${esc(me.key)}</pre></div>
    <button class="btn ghost" id="logout">Leave online mode on this phone</button>
    <a class="btn secondary" href="#/online">← Leaderboard</a>`);
  const $ = (id) => document.getElementById(id);
  const loadFriends = async () => {
    try { const l = await rpc('mq_friend_list', { p_key: me.key }); $('flist').innerHTML = l.length ? l.map((f) => `<div>👤 ${esc(f.name)} <span class="mono">${esc(f.friend_code)}</span></div>`).join('') : 'No friends yet.'; }
    catch { $('flist').textContent = 'Could not load friends (offline?).'; }
  };
  loadFriends();
  $('rename').onclick = async () => { try { await join($('nick').value); $('rename').textContent = '✓ Saved'; } catch (e) { $('rename').textContent = '⚠️ ' + e.message; } };
  $('addf').onclick = async () => {
    try { const r = await rpc('mq_add_friend', { p_key: me.key, p_code: $('fcode').value }); $('fmsg').textContent = `✓ ${r.name} added.`; $('fcode').value = ''; loadFriends(); }
    catch (e) { $('fmsg').textContent = '⚠️ ' + e.message; }
  };
  $('showKey').onclick = () => { $('key').hidden = !$('key').hidden; };
  $('logout').onclick = (e) => {
    if (!e.target.dataset.sure) { e.target.dataset.sure = 1; e.target.textContent = 'Tap again — save your secret code first!'; return; }
    player.clear(); go('#/online');
  };
}

// #/challenge/CODE — open a friend's challenge
export async function challengeScreen(code) {
  render('<div class="card center pad">Loading challenge…</div>');
  let ch;
  try { ch = await rpc('mq_get_challenge', { p_code: code }); } catch (e) { ch = null; }
  if (!ch) { render(`<div class="card"><b>⚠️ Challenge not found.</b><p class="muted">Check the link, or your internet.</p></div><a class="btn" href="#/home">🏠 Home</a>`); return; }
  const me = player.get();
  render(`<div class="card center"><div style="font-size:48px">⚔️</div><h1>${esc(ch.by)} challenged you!</h1>
      <p>Medi Runner with the <b>same questions</b>. Beat their score!</p></div>
    <div id="cboard" class="card"><p class="muted center">Loading scores…</p></div>
    ${me ? `<a class="btn" href="#/play/medirunner/${encodeURIComponent(ch.subject)}/${encodeURIComponent(ch.topic)}/ch:${esc(ch.code)}">▶ Accept & play</a>`
      : `<p class="small">Join the online leaderboard first so your score counts.</p><a class="btn" href="#/online">🌐 Join (no email needed)</a>`}`);
  sessionStorage.setItem('medquest.challenge.' + ch.code, JSON.stringify(ch));
  try { boardInto(document.getElementById('cboard'), await board('medirunner', 'all', false, ch.code)); }
  catch { document.getElementById('cboard').innerHTML = '<p class="muted center">Could not load scores.</p>'; }
}

export async function getChallenge(code) {
  try { const c = sessionStorage.getItem('medquest.challenge.' + code); if (c) return JSON.parse(c); } catch { /* ignore */ }
  try { return await rpc('mq_get_challenge', { p_code: code }); } catch { return null; }
}

