// "Talk to Harrison" chat screens: #/ask, #/ask/c/<id>, #/ask/list, #/ask/q/<text>, #/ask/about/<book>/<n>/<text>, #/ask/mistakes
import { render, esc, go, onLeave } from '../app.js';
import { store } from '../store.js';
import { hdb } from './db.js';
import { aiKey, aiConfig } from '../pdf/ai.js';
import { getIndex, pageLabel, snippet } from './search.js';
const vocab = async () => { try { const idx = await getIndex(); return (w) => idx.post.has(w); } catch { return () => true; } };
import { blockHtml } from './screens.js';
import { MODES, STARTERS, pageAsked, standalone, retrieve, buildPrompt, streamAI, verify, parseQuizzes, makeGameDeck,
  pageCard, pageExcerpt, readyBooks, chats, autoTitle, langOf } from './chat.js';

const $ = (id) => document.getElementById(id);
const AVATAR = 'icons/harrison.svg';
let chat = null, busy = null;            // busy = AbortController while a reply streams

export async function askScreen(sub, ...rest) {
  if (sub === 'list') return listScreen();
  if (sub === 'c' && rest[0]) { chat = (await chats.get(rest[0])) || newChat(); return chatScreen(); }
  if (sub === 'new') { chat = newChat(); return chatScreen(); }
  if (sub === 'q' && rest[0]) { chat = newChat(); await chatScreen(); return send(rest.join('/')); }
  if (sub === 'about' && rest[1]) {
    chat = newChat('page'); await chatScreen();
    const text = rest.slice(2).join('/');
    return send(text ? `Explain this: "${text}"` : 'Explain this page simply.', { pageCtx: { bookId: rest[0], n: +rest[1] } });
  }
  if (sub === 'mistakes') {
    let m = []; try { m = JSON.parse(sessionStorage.getItem('hb.mistakes') || '[]'); } catch { /* none */ }
    chat = newChat('teach'); await chatScreen();
    if (!m.length) return;
    const lines = m.slice(0, 5).map((x, i) => `${i + 1}) ${x.q} — my answer: ${x.mine || 'no answer'}; correct: ${x.right}`).join('\n');
    return send(`Discuss my mistakes from the game and teach me the right concept:\n${lines}`, { query: m.slice(0, 5).map((x) => x.q + ' ' + x.right).join(' ') });
  }
  const last = (await chats.all())[0];
  chat = last && Date.now() - last.updated < 6 * 3600 * 1000 ? last : newChat();
  return chatScreen();
}

const newChat = (mode = 'ask') => ({ id: chats.newId(), title: 'New chat', mode, msgs: [], updated: Date.now() });

// ================= chat screen =================
async function chatScreen() {
  render(`<div class="hb-chat">
    <div class="hb-head">
      <img src="${AVATAR}" alt="" class="hb-av">
      <div style="flex:1;min-width:0"><b>Harrison (AI)</b><div class="hb-sub">AI teacher inspired by Dr. Tinsley R. Harrison's bedside style — answers only from your book</div></div>
      <a class="icon-btn" href="#/ask/list" title="My chats">🗂</a><button class="icon-btn" id="newc" title="New chat">＋</button>
    </div>
    <div class="hb-modes" id="modes">${Object.entries(MODES).map(([k, m]) => `<button class="chip ${chat.mode === k ? 'on' : ''}" data-mode="${k}">${m.ic} ${m.label}</button>`).join('')}</div>
    <label class="toggle small hb-gen"><span>🌐 Allow general knowledge (shown in a separate box)</span><span class="switch"><input type="checkbox" id="gen" ${aiConfig.get().allowGeneral ? 'checked' : ''}><span></span></span></label>
    <div id="state"></div>
    <div id="msgs" class="hb-msgs"></div>
    <div class="hb-input">
      <button class="icon-btn" id="mic" title="Speak" ${speechOk() ? '' : 'hidden'}>🎙</button>
      <textarea id="msg" rows="1" placeholder="Ask Harrison… (e.g. page 25 pe kya likha hai?)"></textarea>
      <button class="btn-sm go" id="send">➤</button>
    </div>
  </div>`);
  document.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => {
    chat.mode = b.dataset.mode; document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x === b));
    if (chat.msgs.length) chats.save(chat);
    $('msg').placeholder = { teach: 'Topic to learn, e.g. hyponatremia', viva: 'Viva topic, e.g. poisoning', ward: 'Ward round on…, e.g. dengue', page: 'Page no., e.g. page 25', quick: 'Quick question…' }[chat.mode] || 'Ask Harrison…';
  });
  $('newc').onclick = () => { chat = newChat(chat.mode); chatScreen(); };
  $('gen').onchange = (e) => aiConfig.set({ allowGeneral: e.target.checked });
  $('send').onclick = () => { if (busy) { busy.abort(); return; } const v = $('msg').value.trim(); if (v) { $('msg').value = ''; grow(); send(v); } };
  $('msg').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('send').click(); } };
  $('msg').oninput = grow;
  $('mic').onclick = () => listen((t) => { $('msg').value = t; grow(); }, () => $('send').click());
  onLeave(() => { busy?.abort(); speechSynthesis?.cancel?.(); });
  await drawState();
  drawAll();
}
function grow() { const t = $('msg'); if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight) + 'px'; }

async function drawState() {
  const books = await hdb.all('books'), ready = books.filter((b) => b.status === 'ready');
  const el = $('state'); if (!el) return;
  if (!books.length) el.innerHTML = `<div class="card hb-note">📕 <b>Doctor, pehle apni Harrison PDF upload karo.</b><br><span class="small">Read tab → Add Book Part (PDF).</span><a class="btn-sm go" href="#/hb" style="margin-top:8px">Go to Book Library</a></div>`;
  else if (!ready.length) el.innerHTML = `<div class="card hb-note">⏳ Your book is still being read. Chat will work when it shows <b>✓ ready</b> in the Read tab.</div>`;
  else if (!aiKey.get()) el.innerHTML = keyHelp(true);
  else el.innerHTML = '';
  if (ready.length) getIndex().catch(() => {});   // warm up search in the background
}

const keyHelp = (short) => `<div class="card hb-note"><b>🔑 AI key nahi hai</b> — tab tak main tumhari book ke <b>pages + lines</b> dikhaunga (bina AI ke).
  <details ${short ? '' : 'open'}><summary class="small">Free Gemini key kaise laayein?</summary><ol class="small">
  <li>Naye tab me <b>aistudio.google.com</b> kholo aur apne Google account se login karo.</li>
  <li><b>Get API key</b> dabao, phir <b>Create API key</b>.</li>
  <li>Key ke paas <b>Copy</b> icon dabao.</li>
  <li>MedQuest me upar <b>⚙︎ Settings</b> → <b>Your AI API key</b> me paste karo → <b>💾 Save key</b>.</li></ol>
  <p class="small muted">Key sirf aapke device me rehti hai. Kisi ko mat bhejo — chat me bhi nahi.</p></details></div>`;

function drawAll() {
  const box = $('msgs'); if (!box) return;
  if (!chat.msgs.length) {
    box.innerHTML = `<div class="hb-empty"><img src="${AVATAR}" alt="" class="hb-av big"><p>Namaste, Doctor! Ask me anything from your Harrison pages. Every answer comes with page numbers.</p>
      <div class="hb-starters">${STARTERS.map((s) => `<button class="chip" data-start="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`;
    box.querySelectorAll('[data-start]').forEach((b) => b.onclick = () => send(b.dataset.start));
    return;
  }
  box.innerHTML = chat.msgs.map((m, i) => msgHtml(m, i)).join('');
  wire(box);
  box.lastElementChild?.scrollIntoView({ block: 'end' });
}

function drawOne(i) {
  const el = document.querySelector(`[data-msg="${i}"]`);
  if (!el) return drawAll();
  el.outerHTML = msgHtml(chat.msgs[i], i);
  const fresh = document.querySelector(`[data-msg="${i}"]`);
  wire(fresh);
  fresh.scrollIntoView({ block: 'end' });
}

// ---------- rendering ----------
function msgHtml(m, i) {
  if (m.role === 'user') return `<div class="hb-row me" data-msg="${i}"><div class="hb-bubble me">${esc(m.text)}</div></div>`;
  let inner = '';
  if (m.pageCard) inner += pageCardHtml(m.pageCard);
  if (m.text) inner += `<div class="hb-text">${formatReply(m)}</div>`;
  if (m.streaming) inner += '<span class="hb-cursor">▍</span>';
  if (m.results?.length) inner += resultsHtml(m.results, m.text);
  for (const [qi, q] of (m.quizzes || []).entries()) inner += quizHtml(q, i, qi, m.quizAns?.[qi]);
  if (m.game) inner += `<div class="card hb-card"><b>🎮 Game ready (${m.game.n} questions)</b><div class="row wrap" style="margin-top:6px">
      <a class="btn-sm go" href="#/play/medirunner/deck:${m.game.id}/all">🏃 Medi Runner</a><a class="btn-sm go" href="#/play/shooter/deck:${m.game.id}/all">🎯 Answer Shooter</a><a class="btn-sm" href="#/play/quizblitz/deck:${m.game.id}/all">⚡ Quiz Blitz</a></div></div>`;
  if (m.pages?.length) inner += m.pages.map(pageCardHtml).join('');
  if (m.verify && m.verify.checked) inner += `<span class="hb-badge ${m.verify.ok === m.verify.checked ? 'ok' : 'warn'}">${m.verify.ok === m.verify.checked ? '✔' : '⚠'} ${m.verify.ok}/${m.verify.checked} verified from your book</span>`;
  if (m.xp) inner += `<span class="hb-badge ok">+${m.xp} XP</span>`;
  if (m.note) inner += `<div class="hb-note small">${m.note}</div>`;
  const tools = !m.streaming && m.text && !m.local ? `<div class="hb-tools">
      <button class="icon-btn sm" data-speak="${i}" title="Read aloud">🔊</button>
      ${m.excerpts?.length ? ['Explain simply', 'Exam points', 'Quiz me', 'Show pages', 'Make a game'].map((q) => `<button class="chip sm" data-quick="${q}" data-i="${i}">${q}</button>`).join('') : ''}</div>` : '';
  const offers = m.offer ? `<div class="hb-tools">${m.offer.map((o) => `<button class="chip sm" data-offer="${esc(o)}" data-i="${i}">${esc(o)}</button>`).join('')}</div>` : '';
  return `<div class="hb-row" data-msg="${i}"><img src="${AVATAR}" alt="" class="hb-av sm"><div class="hb-bubble">${inner}${tools}${offers}</div></div>`;
}

function formatReply(m) {
  let t = m.text.replace(/QUIZ\s*\n[\s\S]*?\nEND\b/g, '').trim();
  let general = '';
  t = t.replace(/GENERAL KNOWLEDGE \(not from your book\):([\s\S]*?)(END GENERAL|$)/i, (_, g) => { general = g.trim(); return ''; });
  let h = esc(t);
  for (const b of m.verify?.bad || []) {
    const e = esc(b); if (!e || !h.includes(e)) continue;
    let inner = e;
    for (const n of (m.verify.hidden || []).find(([x]) => x === b)?.[1] || []) inner = inner.split(esc(n)).join('<span class="hidnum" title="This number is not in your book — check the page">[number hidden]</span>');
    h = h.replace(e, `<span class="unv" title="Not found exactly in your book — check the page">⚠ ${inner}</span>`);
  }
  const cmap = new Map((m.excerpts || []).map((c) => [pageLabel(c).toLowerCase(), c]));
  h = h.replace(/\[(p\. ?\d+|pdf \d+)\]/gi, (all, lab) => {
    const c = cmap.get(lab.replace(/p\.(\d)/i, 'p. $1').toLowerCase());
    return c ? `<a class="cite" data-cite="${esc(c.bookId)}|${c.n}">${esc(lab)}</a>` : `<span class="cite bad" title="This page was not in the excerpts">${esc(lab)}?</span>`;
  });
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^[-•]\s+(.*)$/gm, '<li>$1</li>').replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>').replace(/<\/li>\s*<li>/g, '</li><li>');
  h = h.split(/\n{2,}/).map((p) => p.startsWith('<ul>') ? p : `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  if (general) h += `<div class="hb-general"><b>🌐 General knowledge (not from your book)</b><p>${esc(general).replace(/\n/g, '<br>')}</p></div>`;
  return h;
}

function resultsHtml(results, q) {
  return `<div class="small muted" style="margin:6px 0 4px">📖 Found in your book:</div>` + results.map((r) => `<a class="card hb-hit" data-cite="${esc(r.chunk.bookId)}|${r.chunk.n}">
    <div class="small"><b>${esc(pageLabel(r.chunk))}</b>${r.chunk.heading ? ' · ' + esc(r.chunk.heading) : ''}${r.chunk.ocr ? ' · <span style="color:var(--warn)">OCR — may have errors</span>' : ''}</div>
    <div class="small">${esc(snippet(r.chunk.text, q || ''))}</div></a>`).join('');
}

function pageCardHtml(pc) {
  return `<div class="card hb-card"><div class="row"><b style="flex:1">📄 ${pc.printed ? `Page ${pc.printed}` : `PDF page ${pc.n}`}</b><span class="small muted">${esc(pc.title || '')}</span></div>
    <div class="hb-pagetext raw" data-pagetext="${esc(pc.bookId)}|${pc.n}"><span class="small muted">Loading exact text…</span></div>
    <div class="row wrap" style="margin-top:6px"><a class="btn-sm" href="#/hb/page/${esc(pc.bookId)}/${pc.n}">Open in reader</a><a class="btn-sm" href="#/hb/page/${esc(pc.bookId)}/${pc.n}/~orig">📄 Original page</a></div>
    <div class="small muted">Exact text from your PDF — not rewritten by AI.</div></div>`;
}

function quizHtml(q, i, qi, picked) {
  return `<div class="card hb-card"><b>❓ ${esc(q.q)}</b>${q.opts.map((o, k) => `<button class="hb-opt ${picked == null ? '' : k === q.ans ? 'ok' : k === picked ? 'no' : ''}" data-quiz="${i}|${qi}|${k}" ${picked == null ? '' : 'disabled'}>${'ABCD'[k]}) ${esc(o)}</button>`).join('')}
    ${picked == null ? '' : `<div class="small" style="margin-top:6px">${picked === q.ans ? '✅ Excellent, Doctor! +10 XP' : '❌ Not quite.'} ${formatReply({ text: q.why, excerpts: chat.msgs[i].excerpts })}</div>`}</div>`;
}

function wire(root) {
  root.querySelectorAll('[data-cite]').forEach((a) => a.onclick = (e) => {
    e.preventDefault();
    const [b, n] = a.dataset.cite.split('|');
    const sent = a.closest('li,p,.unv')?.textContent.replace(/\[.*?\]|⚠/g, '').trim().slice(0, 140) || '';
    go(`#/hb/page/${b}/${n}${sent ? '/' + encodeURIComponent(sent) : ''}`);
  });
  root.querySelectorAll('[data-pagetext]').forEach(async (el) => {
    const [b, n] = el.dataset.pagetext.split('|'); const p = await hdb.page(b, +n);
    el.innerHTML = p ? (p.ocr ? '<div class="small" style="color:var(--warn)">OCR — may have errors</div>' : '') + p.blocks.map(blockHtml).join('') : '<span class="muted">Page not found.</span>';
  });
  root.querySelectorAll('[data-speak]').forEach((b) => b.onclick = () => speak(chat.msgs[+b.dataset.speak].text, b));
  root.querySelectorAll('[data-quick]').forEach((b) => b.onclick = () => quick(b.dataset.quick, +b.dataset.i));
  root.querySelectorAll('[data-offer]').forEach((b) => b.onclick = () => {
    const m = chat.msgs[+b.dataset.i], how = { 'Explain simply': 'simply, like to a first-year student', 'For exams': 'for exams — high-yield points', 'At the bedside': 'at the bedside — how it changes what I do for the patient' }[b.dataset.offer] || 'simply';
    send(`Explain this page ${how}.`, { pageCtx: { bookId: m.pageCard.bookId, n: m.pageCard.n }, mode: 'page' });
  });
  root.querySelectorAll('[data-quiz]').forEach((b) => b.onclick = () => {
    const [i, qi, k] = b.dataset.quiz.split('|').map(Number), m = chat.msgs[i];
    (m.quizAns ||= {})[qi] = k;
    if (k === m.quizzes[qi].ans) { store.bonusXp(10); m.xp = (m.xp || 0) + 10; }
    chats.save(chat); drawOne(i);
  });
}

// ---------- sending ----------
const META = /(real|asli|sach(ch)?|actual)\b.*\bharrison|\bharrison\b.*\b(real|asli|sach)|who are you|tum kaun|aap kaun|kaun ho|are you (an? )?(ai|bot|human|robot)/i;
const HELLO = /^(hi+|hello|hey|namaste|namaskar|good (morning|evening|afternoon)|sir)[\s!.]*$/i;

async function send(text, opts = {}) {
  if (busy) return;
  const mode = /\bviva\b/i.test(text) ? 'viva' : /\b(sikhao|padhao|teach me)\b/i.test(text) ? 'teach' : /\bward round\b/i.test(text) ? 'ward' : opts.mode || chat.mode;
  if (mode !== chat.mode) { chat.mode = mode; document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x.dataset.mode === mode)); }
  const user = { role: 'user', text };
  chat.msgs.push(user);
  if (chat.title === 'New chat') chat.title = autoTitle(text);
  const bot = { role: 'bot', text: '', mode };
  chat.msgs.push(bot);
  const bi = chat.msgs.length - 1;
  drawAll();
  const done = async () => { bot.streaming = false; drawOne(bi); await chats.save(chat); };
  const hing = langOf(text).startsWith('Hinglish');

  // 1) questions about Harrison himself / greetings — answered honestly without AI or book
  if (META.test(text)) {
    bot.local = true;
    bot.text = hing ? 'Nahi Doctor, main asli Dr. Tinsley R. Harrison nahi hoon. Main ek **AI teacher** hoon jo unke warm, bedside teaching style se inspired hai — aur main sirf tumhari upload ki hui book ke pages se padhata hoon, page number ke saath. Batao, aaj ward pe kaunsa patient dekhein? 🩺'
      : 'No, Doctor — I am not the real Dr. Tinsley R. Harrison. I am an **AI teacher** inspired by his warm bedside teaching style, and I teach only from the pages of your own book, with page numbers. Now, which patient shall we see on today\'s round? 🩺';
    return done();
  }
  if (HELLO.test(text)) { bot.local = true; bot.text = hing ? 'Namaste, Doctor! 🩺 Apni book se kuch bhi pucho — jaise "Poisoning ka treatment kya hai?" ya "Page 25 pe kya likha hai?"' : 'Good day, Doctor! 🩺 Ask me anything from your book — for example "What is the treatment of poisoning?" or "What is on page 25?"'; return done(); }

  const books = await readyBooks();
  if (!books.length) {
    bot.local = true;
    bot.text = (await hdb.all('books')).length ? 'Doctor, tumhari book abhi padhi ja rahi hai. **Read** tab me ✓ ready aane do, phir pucho.' : 'Doctor, pehle apni Harrison PDF upload karo. Neeche **Read** tab → **Add Book Part (PDF)**.';
    return done();
  }

  // 2) exact page lookup — never rewritten by AI
  const pnum = !opts.pageCtx && pageAsked(text);
  if (pnum) {
    const pc = await pageCard(pnum);
    bot.local = true;
    const pname = pnum === 'first' ? 'first page' : pnum === 'last' ? 'last page' : `page ${pnum}`;
    if (!pc) { bot.text = hing ? `Doctor, ${pname} tumhari upload ki hui book parts me nahi mila. Jis part me ye page hai, wo PDF Read tab me upload karo.` : `Doctor, page ${pnum} is not in the book parts you uploaded. Please upload the part that contains it (Read tab).`; return done(); }
    bot.pageCard = pc;
    const where = pc.printed ? `page ${pc.printed}` : `PDF page ${pc.n}`;
    const heads = /heading|title|naam|shirshak|topic|chapter/i.test(text) && pc.headings?.length
      ? (hing ? `Is page (${where}) ki headings, bilkul book jaisi:\n` : `Headings on this page (${where}), exactly as printed:\n`) + pc.headings.map((h) => `- **${h}**`).join('\n') + '\n\n' : '';
    bot.text = heads + (hing ? 'Ye raha page, bilkul book jaisa. Isko kaise samjhaun — simple, exam ke liye, ya bedside pe?' : 'Here is the page, exactly as printed. Shall I explain it simply, for exams, or at the bedside?');
    bot.offer = ['Explain simply', 'For exams', 'At the bedside'];
    store.bonusXp(1);
    return done();
  }

  // 3) retrieval
  let excerpts = [];
  if (opts.pageCtx) excerpts = await pageExcerpt(opts.pageCtx.bookId, opts.pageCtx.n);
  else {
    const st = opts.query ? { q: opts.query, topic: opts.query } : standalone(text, chat.msgs.slice(0, -2));
    const q = st.q;
    user.query = q; user.topic = st.topic;
    const { results, ok } = await retrieve(q);
    const prevBot = [...chat.msgs.slice(0, -2)].reverse().find((m) => m.role === 'bot' && m.excerpts?.length);
    const continuing = prevBot && (['teach', 'viva', 'ward', 'page'].includes(mode) || /\?\s*$/.test(prevBot.text.trim()));
    if (ok) excerpts = results.map((r) => r.chunk);
    if (continuing) excerpts = [...excerpts.slice(0, 3), ...prevBot.excerpts].filter((c, k, a) => a.findIndex((x) => x.bookId === c.bookId && x.n === c.n && x.text === c.text) === k).slice(0, 7);
    if (!excerpts.length && !aiConfig.get().allowGeneral) {
      bot.local = true;
      bot.text = hing ? 'Doctor, ye topic tumhare upload kiye pages me nahi mila. Jis chapter me ye topic hai, wo chapter (PDF) **Read** tab me upload karo.' : 'Doctor, I could not find this in the pages you uploaded. Please upload the chapter that covers it (Read tab).';
      if (results.length) { bot.results = results.slice(0, 3); bot.note = 'These are the closest lines I found — they may not answer your question.'; }
      return done();
    }
    if (!aiKey.get()) {                                    // offline / no key → pages + snippets
      bot.local = true;
      bot.text = hing ? 'AI key abhi nahi hai, isliye main tumhari book ki ye lines dikha raha hoon:' : 'No AI key yet, so here are the lines from your book:';
      bot.results = results.slice(0, 5); bot.note = keyHelp(false);
      return done();
    }
  }
  bot.excerpts = excerpts;

  // 4) one-time privacy notice
  if (!aiConfig.get().privacyOk) {
    bot.local = true;
    bot.text = 'Ek baar ki jaankari: jawab banane ke liye sirf ye **chhote hisse (excerpts)** tumhari book se Google Gemini ko jayenge — poori PDF kabhi nahi. Theek hai?';
    bot.offer = ['Haan, theek hai'];
    await done();
    const btn = document.querySelector(`[data-msg="${bi}"] [data-offer]`);
    if (btn) btn.onclick = () => { aiConfig.set({ privacyOk: true }); chat.msgs.splice(bi - 1, 2); send(text, opts); };
    return;
  }

  // 5) AI reply, streamed
  bot.streaming = true; drawOne(bi);
  busy = new AbortController();
  setSendButton(true);
  try {
    const prompt = await buildPrompt({ mode, message: text, msgs: chat.msgs.slice(0, -2), excerpts });
    let last = 0;
    await streamAI(prompt, { signal: busy.signal, onText: (t) => { bot.text = t; if (Date.now() - last > 120) { last = Date.now(); drawOne(bi); } } });
    bot.verify = verify(bot.text, excerpts, await vocab());
    bot.quizzes = parseQuizzes(bot.text);
    if (/\+10 XP/.test(bot.text)) { store.bonusXp(10); bot.xp = 10; }
    store.bonusXp(2);
  } catch (e) {
    const msg = { nokey: keyHelp(false), key: 'Doctor, tumhari AI key accept nahi hui. ⚙︎ Settings me key dobara check karke save karo.', limit: 'Free AI limit abhi khatam ho gayi. Thodi der me try karo — tab tak book ke pages neeche hain.',
      offline: 'Internet nahi mil raha. Thodi der me try karo — book ke pages neeche hain (offline bhi chalte hain).', server: 'AI abhi jawab nahi de raha. Thodi der me try karo.', stopped: 'Stopped.' }[e.kind] || 'Kuch gadbad hui. Thodi der me try karo.';
    if (e.kind !== 'stopped') { bot.note = msg; if (!opts.pageCtx) bot.results = excerpts.slice(0, 4).map((c) => ({ chunk: c })); }
    else bot.note = msg;
  } finally { busy = null; setSendButton(false); }
  return done();
}

function setSendButton(stop) { const b = $('send'); if (b) { b.textContent = stop ? '■ Stop' : '➤'; b.classList.toggle('danger', stop); } }

async function quick(kind, i) {
  const m = chat.msgs[i];
  if (kind === 'Show pages') {
    const seen = new Set(); m.pages = [];
    for (const c of m.excerpts) { const k = c.bookId + ':' + c.n; if (seen.has(k) || m.pages.length >= 3) continue; seen.add(k); const b = await hdb.get('books', c.bookId); m.pages.push({ bookId: c.bookId, n: c.n, printed: c.printed, title: b?.title }); }
    await chats.save(chat); return drawOne(i);
  }
  if (kind === 'Make a game') {
    if (!aiKey.get()) { m.note = keyHelp(false); return drawOne(i); }
    m.note = '⏳ Making 8 questions from these pages…'; drawOne(i);
    try { const id = await makeGameDeck(m.excerpts, chat.title); m.game = { id, n: 8 }; m.note = ''; }
    catch (e) { m.note = e.message === 'nogame' ? 'Game nahi ban paya. Ek baar aur try karo.' : 'AI abhi jawab nahi de raha. Thodi der me try karo.'; }
    await chats.save(chat); return drawOne(i);
  }
  const ask = { 'Explain simply': 'Explain that more simply, with one everyday example.', 'Exam points': 'Give me the high-yield exam points on this as short bullets.', 'Quiz me': 'Quiz me: ask me ONE multiple-choice question on this in the QUIZ format.' }[kind];
  const prevQ = [...chat.msgs.slice(0, i)].reverse().find((x) => x.role === 'user')?.query;
  return sendWith(ask, m.excerpts, prevQ);
}

async function sendWith(text, excerpts, query) {
  // same as send() step 5, but with fixed excerpts
  if (busy) return;
  chat.msgs.push({ role: 'user', text, query });
  const bot = { role: 'bot', text: '', mode: chat.mode, excerpts, streaming: true };
  chat.msgs.push(bot); const bi = chat.msgs.length - 1;
  drawAll();
  if (!aiKey.get()) { bot.streaming = false; bot.local = true; bot.note = keyHelp(false); bot.results = excerpts.slice(0, 4).map((c) => ({ chunk: c })); drawOne(bi); return chats.save(chat); }
  busy = new AbortController(); setSendButton(true);
  try {
    const prompt = await buildPrompt({ mode: chat.mode, message: text, msgs: chat.msgs.slice(0, -2), excerpts });
    let last = 0;
    await streamAI(prompt, { signal: busy.signal, onText: (t) => { bot.text = t; if (Date.now() - last > 120) { last = Date.now(); drawOne(bi); } } });
    bot.verify = verify(bot.text, excerpts, await vocab()); bot.quizzes = parseQuizzes(bot.text);
    if (/\+10 XP/.test(bot.text)) { store.bonusXp(10); bot.xp = 10; }
  } catch (e) { bot.note = e.kind === 'stopped' ? 'Stopped.' : 'AI abhi jawab nahi de raha. Thodi der me try karo.'; }
  finally { busy = null; setSendButton(false); bot.streaming = false; drawOne(bi); await chats.save(chat); }
}

// ================= chat list =================
async function listScreen(q = '') {
  const all = await chats.all();
  const low = q.toLowerCase();
  const list = q ? all.filter((c) => c.title.toLowerCase().includes(low) || c.msgs.some((m) => (m.text || '').toLowerCase().includes(low))) : all;
  render(`<h1>🗂 My chats with Harrison</h1>
    <a class="btn" href="#/ask/new">＋ New chat</a>
    <input id="cs" class="search" placeholder="Search in chats…" value="${esc(q)}" style="margin:12px 0">
    ${list.length ? list.map((c) => `<div class="card row"><a href="#/ask/c/${c.id}" style="flex:1;min-width:0"><b>${esc(c.title)}</b><div class="small muted">${MODES[c.mode]?.ic || '💬'} ${c.msgs.filter((m) => m.role === 'user').length} questions · ${new Date(c.updated).toLocaleDateString()}</div></a>
      <button class="btn-sm danger" data-del="${c.id}">🗑</button></div>`).join('') : '<p class="muted center">No chats yet.</p>'}`);
  $('cs').oninput = (e) => { clearTimeout($('cs')._t); $('cs')._t = setTimeout(() => listScreen(e.target.value).then(() => { const i = $('cs'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }), 250); };
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Sure?'; return; }
    await chats.del(b.dataset.del); listScreen(q);
  });
}

// ================= voice =================
export const speechOk = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);
export function listen(onText, onEnd) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; if (!SR) return;
  const r = new SR(); r.lang = 'en-IN'; r.interimResults = true; r.continuous = false;
  const mic = document.getElementById('mic') || document.getElementById('homeMic');
  mic?.classList.add('listening');
  let final = '';
  r.onresult = (e) => { final = [...e.results].map((x) => x[0].transcript).join(' '); onText(final); };
  r.onend = () => { mic?.classList.remove('listening'); if (final.trim()) onEnd?.(); };
  r.onerror = () => mic?.classList.remove('listening');
  try { r.start(); } catch { mic?.classList.remove('listening'); }
}
function speak(text, btn) {
  if (!window.speechSynthesis) return;
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
  const clean = text.replace(/QUIZ[\s\S]*?END/g, '').replace(/\[(p\. ?\d+|pdf \d+)\]/gi, '').replace(/\*\*/g, '').replace(/^[-•]\s*/gm, '');
  const u = new SpeechSynthesisUtterance(clean);
  const vs = speechSynthesis.getVoices();
  u.voice = vs.find((v) => /en-IN/i.test(v.lang) && /male|rishi|prabhat/i.test(v.name)) || vs.find((v) => /daniel|arthur|rishi|en-GB/i.test(v.name + v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  u.rate = 0.92; u.pitch = 0.85;
  btn?.classList.add('listening'); u.onend = () => btn?.classList.remove('listening');
  speechSynthesis.speak(u);
}
