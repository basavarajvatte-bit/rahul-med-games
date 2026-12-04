// "Talk to Harrison" chat screens: #/ask, #/ask/c/<id>, #/ask/list, #/ask/q/<text>, #/ask/about/<book>/<n>/<text>, #/ask/mistakes
import { render, esc, go, onLeave } from '../app.js';
import { store } from '../store.js';
import { hdb } from './db.js';
import { aiKey, aiConfig } from '../pdf/ai.js';
import { getIndex, pageLabel, snippet } from './search.js';
const vocab = async () => { try { const idx = await getIndex(); return (w) => idx.post.has(w); } catch { return () => true; } };
import { blockHtml } from './screens.js';
import { ACTIONS, EXAMPLES, parseCommand, actionPhrase, toolDeclarations, fromToolCall } from './actions.js';
import { resolveTopic, generate, saveDeck, launchGame, findDeck, deckItems, listHbDecks, whyMissing } from './actrun.js';
import { review, Grade } from '../srs.js';
import { pickTool } from '../pdf/ai.js';
import { MODES, STARTERS, pageAsked, standalone, retrieve, buildPrompt, streamAI, verify, parseQuizzes, makeGameDeck,
  pageCard, pageExcerpt, readyBooks, chats, autoTitle, langOf } from './chat.js';

const $ = (id) => document.getElementById(id);
const AVATAR = 'icons/harrison.svg';
let chat = null, busy = null;            // busy = AbortController while a reply streams

export async function askScreen(sub, ...rest) {
  if (sub === 'list') return listScreen();
  if (sub === 'tests') return testsScreen();
  if (sub === 'c' && rest[0] && rest[1] === 'result') return resultIntoChat(rest[0]);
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
      <button class="icon-btn" id="helpBtn" title="What can you do?">❓</button><a class="icon-btn" href="#/ask/list" title="My chats">🗂</a><button class="icon-btn" id="newc" title="New chat">＋</button>
    </div>
    <div class="hb-modes" id="modes">${Object.entries(MODES).map(([k, m]) => `<button class="chip ${chat.mode === k ? 'on' : ''}" data-mode="${k}">${m.ic} ${m.label}</button>`).join('')}</div>
    <label class="toggle small hb-gen"><span>🌐 Allow general knowledge (shown in a separate box)</span><span class="switch"><input type="checkbox" id="gen" ${aiConfig.get().allowGeneral ? 'checked' : ''}><span></span></span></label>
    <div id="state"></div>
    <div id="msgs" class="hb-msgs"></div>
    <div class="hb-input">
      <div class="hb-slash" id="slash" hidden></div>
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
  $('msg').oninput = () => {
    grow();
    const v = $('msg').value, sl = $('slash');
    if (v.startsWith('/')) {
      const q = v.slice(1).toLowerCase();
      sl.innerHTML = Object.entries(EXAMPLES).filter(([a, ex]) => !q || a.includes(q) || ex.toLowerCase().includes(q) || ACTIONS[a].title.toLowerCase().includes(q))
        .map(([a, ex]) => `<button class="chip sm" data-fill="${esc(ex)}">${ACTIONS[a].ic} ${esc(ACTIONS[a].title)}</button>`).join('');
      sl.hidden = false;
      sl.querySelectorAll('[data-fill]').forEach((b) => b.onclick = () => { $('msg').value = b.dataset.fill; sl.hidden = true; $('msg').focus(); grow(); });
    } else sl.hidden = true;
  };
  $('helpBtn').onclick = () => send('What can you do?');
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
  inner += extraHtml(m, i);
  if (m.note) inner += `<div class="hb-note small">${m.note}</div>`;
  const tools = !m.streaming && m.text && !m.local ? `<div class="hb-tools">
      <button class="icon-btn sm" data-speak="${i}" title="Read aloud">🔊</button>
      ${m.excerpts?.length ? ['Explain simply', 'Exam points', 'Quiz me', 'Show pages', 'Make a game'].map((q) => `<button class="chip sm" data-quick="${q}" data-i="${i}">${q}</button>`).join('') : ''}</div>
      ${m.topic ? `<div class="hb-tools">${['match_pairs', 'play_runner', 'make_mcq', 'viva'].map((a) => `<button class="chip sm act" data-cmd="${esc(actionPhrase(a, m.topic))}">${ACTIONS[a].ic} ${esc(ACTIONS[a].title)}</button>`).join('')}</div>` : ''}` : '';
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
  // markdown tables (compare / table summaries)
  h = h.replace(/((?:^\|.*\|\s*$\n?){2,})/gm, (blk) => {
    const rows = blk.trim().split('\n').filter((r) => !/^\|[\s:|-]+\|$/.test(r.trim()));
    return '<table>' + rows.map((r, k) => '<tr>' + r.trim().replace(/^\||\|$/g, '').split('|').map((c) => k ? `<td>${c.trim()}</td>` : `<th>${c.trim()}</th>`).join('') + '</tr>').join('') + '</table>\n\n';
  });
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^[-•]\s+(.*)$/gm, '<li>$1</li>').replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>').replace(/<\/li>\s*<li>/g, '</li><li>');
  h = h.split(/\n{2,}/).map((p) => p.startsWith('<ul>') || p.startsWith('<table>') ? p : `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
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
  wireExtra(root);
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

  // 2a) commands: "dengue pe runner chalao" → Harrison does it
  if (!opts.pageCtx && !opts.noCmd) {
    let cmd = opts.cmd || parseCommand(text);
    if (!cmd && aiKey.get() && COMMANDISH.test(text) && !/\?\s*$/.test(text)) cmd = await aiPick(text);
    const singlePage = cmd?.action === 'show_page' && cmd.params.pages && cmd.params.pages[0] === cmd.params.pages[1];
    if (cmd && !singlePage) return runCommand(cmd, bot, bi, hing, done);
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
  bot.topic = (user.topic || '').split(/\s+/).filter((w) => w.length > 2 && !/^(kya|hai|what|is|the|ka|ki|ke|how|why|treatment|explain|samjhao|batao)$/i.test(w)).slice(0, 4).join(' ') || null;
  return streamInto(bot, bi, { mode, message: text, excerpts, results: !opts.pageCtx });
}

async function streamInto(bot, bi, { mode, message, excerpts, results = true }) {
  bot.excerpts = excerpts;
  bot.streaming = true; drawOne(bi);
  busy = new AbortController();
  setSendButton(true);
  try {
    const prompt = await buildPrompt({ mode, message, msgs: chat.msgs.slice(0, -2), excerpts });
    let last = 0;
    await streamAI(prompt, { signal: busy.signal, onText: (t) => { bot.text = t; if (Date.now() - last > 120) { last = Date.now(); drawOne(bi); } } });
    bot.verify = verify(bot.text, excerpts, await vocab());
    bot.quizzes = parseQuizzes(bot.text);
    if (/\+10 XP/.test(bot.text)) { store.bonusXp(10); bot.xp = 10; }
    store.bonusXp(2);
  } catch (e) {
    const msg = { nokey: keyHelp(false), key: 'Doctor, tumhari AI key accept nahi hui. ⚙︎ Settings me key dobara check karke save karo.', limit: 'Free AI limit abhi khatam ho gayi. Thodi der me try karo — tab tak book ke pages neeche hain.',
      offline: 'Internet nahi mil raha. Thodi der me try karo — book ke pages neeche hain (offline bhi chalte hain).', server: 'AI abhi jawab nahi de raha. Thodi der me try karo.', stopped: 'Stopped.' }[e.kind] || 'Kuch gadbad hui. Thodi der me try karo.';
    bot.note = msg;
    if (e.kind !== 'stopped' && results) bot.results = excerpts.slice(0, 4).map((c) => ({ chunk: c }));
  } finally { busy = null; setSendButton(false); }
  bot.streaming = false; drawOne(bi); await chats.save(chat);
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

// =====================================================================
// Harrison Commands: understand → find topic → make content → play
// =====================================================================
const COMMANDISH = /\b(banao|bana do|chalao|chala do|karao|khilao|khel|game|make|create|play|start|generate|lagwao|practice|test me|quiz)\b/i;
const autoStart = () => { try { return localStorage.getItem('medquest.hbAuto') === '1'; } catch { return false; } };

async function aiPick(text) {
  try {
    const fc = await pickTool(`${await (await fetch('prompts/harrison_agent.txt')).text()}\n\nLEARNER: ${text}`, toolDeclarations());
    return fromToolCall(fc);
  } catch { return null; }
}

async function runCommand(cmd, bot, bi, hing, done) {
  const { action, params } = cmd;
  bot.local = true;
  const A = ACTIONS[action];
  if (action === 'create_plan') {
    bot.plan = { steps: params.steps.map((st) => ({ ...st, status: 'todo' })) };
    bot.text = hing ? 'Bahut khoob, Doctor! Ye raha aaj ka plan — ek-ek karke chalte hain:' : 'Very well, Doctor! Here is the plan — one step at a time:';
    return done();
  }
  if (action === 'help') { bot.help = true; bot.text = hing ? 'Doctor, main ye sab kar sakta hoon — kisi bhi chip pe tap karo, ya apne shabdon me bolo:' : 'Doctor, here is what I can do — tap any chip or just say it in your words:'; return done(); }
  if (action === 'revise_mistakes' || action === 'daily_dose') {
    const q = store.queueInfo();
    bot.text = q.total ? (hing ? `Doctor, tumhari Revise list me **${q.total}** sawal hain (${q.due} aaj due). Chalo, galtiyan sudhaarte hain!` : `Doctor, your Revise list has **${q.total}** questions (${q.due} due today). Let's fix those mistakes!`)
      : (hing ? 'Doctor, abhi Revise list khaali hai — koi game khelo, galat sawal yahan aa jayenge.' : 'Doctor, your Revise list is empty — play a game and wrong answers will come here.');
    bot.links = [['🔁 Open Revise', '#/revise']];
    return done();
  }
  if (action === 'set_study_focus') {
    try { localStorage.setItem('medquest.hbFocus', params.topic || ''); } catch { /* blocked */ }
    bot.text = hing ? `Theek hai Doctor, focus: **${params.topic || '—'}**. Iske suggestions ab isi topic pe dunga.` : `All right, Doctor — focus set to **${params.topic || '—'}**. My suggestions will use this topic.`;
    bot.cmdChips = params.topic ? ['play_runner', 'make_mcq', 'match_pairs'].map((a) => actionPhrase(a, params.topic)) : null;
    return done();
  }
  if (action === 'replay_deck') {
    const all = await listHbDecks();
    const d = (params.topic && await findDeck({ label: params.topic })) || all.find((x) => ACTIONS[x.hb.action]?.play === 'game') || all[0];
    if (!d) { bot.text = hing ? 'Doctor, koi saved game nahi mila. Naya bana dun?' : 'Doctor, I found no saved game. Shall I make a new one?'; bot.cmdChips = params.topic ? [actionPhrase('play_runner', params.topic)] : null; return done(); }
    const n = (await deckItems(d.id)).length;
    bot.act = { action: d.hb.action, params: {}, label: d.hb.topic, source: d.hb.source, count: n, difficulty: d.hb.difficulty || 'mixed', status: 'confirm', deckId: d.id, replay: true };
    bot.text = hing ? `Mil gaya, Doctor: **${d.name}**.` : `Found it, Doctor: **${d.name}**.`;
    return done();
  }
  if (!A?.ready) {
    const alt = action === 'table_hero' ? ['match_pairs', 'quiz_blitz', 'make_mcq'] : action === 'order_steps' ? ['teach_me', 'make_mcq', 'flashcards'] : ['play_runner', 'match_pairs', 'make_mcq'];
    const topic = params.table ? `Table ${params.table}` : params.topic || 'this topic';
    bot.text = hing ? `Doctor, **${A?.title || 'ye game'}** abhi ban raha hai — agle update me aayega. Tab tak inme se ek try karo:` : `Doctor, **${A?.title || 'this game'}** is coming in the next update. Meanwhile try one of these:`;
    bot.cmdChips = alt.map((a) => params.table ? `${ACTIONS[a].title} from table ${params.table}` : actionPhrase(a, topic));
    return done();
  }
  if (action === 'compare') {
    if (!params.a || !params.b) { bot.text = hing ? 'Doctor, kin do topics ko compare karun? Jaise "Dengue aur malaria compare karo".' : 'Doctor, which two topics? E.g. "Compare dengue and malaria".'; return done(); }
    const [ra, rb] = await Promise.all([resolveTopic({ topic: params.a, anyMatch: true }), resolveTopic({ topic: params.b, anyMatch: true })]);
    const ex = [...(ra.excerpts || []).slice(0, 4), ...(rb.excerpts || []).slice(0, 4)];
    if (!ex.length) { bot.text = whyMissing(ra.excerpts ? rb : ra); bot.links = [['📖 Book Library', '#/hb']]; return done(); }
    const note = !ra.excerpts ? `(${params.a} not found in your pages) ` : !rb.excerpts ? `(${params.b} not found in your pages) ` : '';
    const instr = (await tplText('compare')).replaceAll('{a}', params.a).replaceAll('{b}', params.b) + ' (A markdown table IS allowed for this reply.) ' + note;
    return talk(bot, bi, ex, 'quick', instr);
  }
  if (action === 'show_page') {
    const r = await resolveTopic(params);
    if (r.missing) { bot.text = whyMissing(r); return done(); }
    bot.pages = [];
    const seen = new Set();
    for (const c of r.excerpts) { const k = c.bookId + ':' + c.n; if (seen.has(k) || bot.pages.length >= 5) continue; seen.add(k); bot.pages.push({ bookId: c.bookId, n: c.n, printed: c.printed, title: c.title }); }
    bot.text = (hing ? `Ye rahe ${r.label}, bilkul book jaise:` : `Here is ${r.label}, exactly as printed:`) + (r.tableText ? `\n**${r.tableText}**` : '');
    bot.excerpts = r.excerpts;
    bot.cmdChips = [`${r.label} ke flashcards`, `${r.label} se 10 MCQ do`];
    return done();
  }

  // everything else needs a topic from the book
  const r = await resolveTopic(params);
  if (r.missing) { bot.text = whyMissing(r); if (r.missing === 'notfound' || r.missing === 'nobook') bot.links = [['📖 Go to Library', '#/hb']]; return done(); }
  if (r.choose) {
    bot.text = hing ? 'Doctor, ye topic kai jagah hai. Kaunsa?' : 'Doctor, this appears in a few places. Which one?';
    bot.choose = { action, params, options: [...r.choose, { label: 'Sab (all)', topic: r.topic, any: true }] };
    return done();
  }
  if (A.play === 'talk') {
    const topic = r.label;
    const instr = action === 'viva' ? (await tplText('viva')).replace('{topic}', topic).replace('{count}', params.count || 5)
      : action === 'summarize' ? (await tplText('summary')).replace('{topic}', topic).replace('{style}', params.style || '5 bullets') + (params.style === 'a table' ? ' (A markdown table IS allowed for this reply.)' : '')
      : action === 'mnemonic' ? (await tplText('mnemonic')).replace('{topic}', topic)
      : action === 'teach_me' ? `Teach me ${topic} step by step. Start with step 1 only, then ask me one question.`
      : `Start a ward round on ${topic}: present the patient's first complaint only and ask me what I want to ask or examine first.`;
    const mode = { viva: 'viva', teach_me: 'teach', ward_round: 'ward' }[action] || 'quick';
    if (['viva', 'teach', 'ward'].includes(mode)) { chat.mode = mode; document.querySelectorAll('[data-mode]').forEach((x) => x.classList.toggle('on', x.dataset.mode === mode)); }
    if (!aiKey.get()) { bot.text = hing ? `**${A.title}** ke liye AI key chahiye. Tab tak ${topic} ki book lines:` : `**${A.title}** needs an AI key. Meanwhile, the book lines on ${topic}:`; bot.results = r.excerpts.slice(0, 5).map((c) => ({ chunk: c })); bot.note = keyHelp(false); return done(); }
    bot.local = false;
    return talk(bot, bi, r.excerpts, mode, instr);
  }
  // content actions → action card
  const count = Math.max(A.min || 1, params.count || A.def || 10);
  bot.act = { action, params, label: r.label, source: r.source, count, difficulty: params.difficulty || 'mixed', status: 'confirm', excerpts: r.excerpts, okShort: !!(params.auto || autoStart()) };
  bot.excerpts = r.excerpts;
  bot.text = funLine(action, r.label, hing);
  if (!aiKey.get()) bot.note = 'No AI key: questions will be made offline from your book lines (simpler, fewer). Add a free key in ⚙︎ Settings for better ones.';
  await done();
  if (params.auto || autoStart()) startAct(bi);
}

const funLine = (a, topic, hing) => ({
  play_runner: hing ? `Chalo Doctor, dekhte hain ${topic} me kitna tez daudte ho! 🏃` : `Very well, Doctor — let's see how fast you run through ${topic}! 🏃`,
  play_shooter: hing ? `Nishana lagao, Doctor — ${topic} ke sahi jawab pe! 🎯` : `Take aim, Doctor — only the right answers on ${topic}! 🎯`,
  match_pairs: hing ? `Jodiyan milao, Doctor — ${topic}! 🧩` : `Let's match some pairs on ${topic}, Doctor! 🧩`,
  quiz_blitz: hing ? `Ghadi chal rahi hai, Doctor — ${topic} quiz! ⚡` : `The clock is ticking, Doctor — ${topic} quiz! ⚡`,
  make_mcq: hing ? `${topic} ke MCQ, yahin chat me. ✍️` : `MCQs on ${topic}, right here in the chat. ✍️`,
  flashcards: hing ? `${topic} ke flashcards — palto, yaad karo. 🃏` : `Flashcards on ${topic} — flip and remember. 🃏`
}[a] || (hing ? `Taiyaar, Doctor — ${topic}.` : `Ready, Doctor — ${topic}.`));

const tplCache = {};
const tplText = async (n) => (tplCache[n] ||= await (await fetch(`prompts/actions/${n}.txt`)).text());

async function talk(bot, bi, excerpts, mode, instruction) {
  bot.local = false;
  return streamInto(bot, bi, { mode, message: instruction, excerpts });
}

// ---------- action card: settings → generate → play ----------
let genAbort = null;
async function startAct(i) {
  const m = chat.msgs[i], a = m.act, A = ACTIONS[a.action];
  if (a.status === 'gen') return;
  a.status = 'gen'; a.progress = 'Pages dhoondh raha hoon…'; drawOne(i);
  genAbort = new AbortController();
  try {
    let items, deckId = a.deckId;
    if (deckId && !a.fresh) items = await deckItems(deckId);
    else {
      const g = await generate({ action: a.action, excerpts: a.excerpts, count: a.count, difficulty: a.difficulty, label: a.label, signal: genAbort.signal, onProgress: (t) => { a.progress = t; drawOne(i); } });
      items = g.items; deckId = g.deckId; a.by = g.by;
    }
    const n = A.content === 'pairs' && items[0]?.pairs ? items.reduce((s, q) => s + (q.hbPairs || q.pairs.map(([l, r]) => ({ left: l, right: r }))).length, 0) : items.length;
    a.made = n;
    if (n < A.min) { a.status = 'short'; drawOne(i); return chats.save(chat); }
    if (n < a.count && !a.okShort) { a.status = 'few'; a.items = items; drawOne(i); return chats.save(chat); }
    if (!deckId) { items._excerpts = a.excerpts; const d = await saveDeck({ action: a.action, label: a.label, source: a.source, items, difficulty: a.difficulty }); deckId = d.id; a.deckName = d.name; }
    a.deckId = deckId; a.status = 'ready';
    await openActivity(i, items);
  } catch (e) {
    a.status = 'confirm'; a.progress = genAbort?.signal.aborted ? 'Cancelled.' : 'Kuch gadbad hui — dobara Start dabao.';
  } finally { genAbort = null; }
  drawOne(i); chats.save(chat);
}

async function openActivity(i, items) {
  const m = chat.msgs[i], a = m.act, A = ACTIONS[a.action];
  if (A.play === 'game') return launchGame(a.action, a.deckId, { chatId: chat.id, label: a.label, msg: i });
  const all = items || await deckItems(a.deckId);
  if (a.action === 'make_mcq') {
    m.quizzes = all.map((q) => ({ q: q.question, opts: q.options4 || q.options, ans: q.options4 ? q.answer4 : q.answer, why: `${q.explanation || ''} [${q.pageLabel || q.page}]` }));
    m.quizAns = {};
  } else if (a.action === 'flashcards') {
    const cards = all[0]?.front ? all : all.map((q) => ({ front: q.question, back: q.back, quote: q.explanation, page: q.page, id: q.id }));
    m.cards = { list: cards.map((c, k) => ({ ...c, id: c.id || `${a.deckId}-${k}` })), i: 0, flip: false, known: 0, again: 0 };
  } else if (a.action === 'match_pairs') {
    const pairs = all[0]?.left ? all : all.flatMap((q) => q.hbPairs || q.pairs.map(([l, r]) => ({ left: l, right: r, page: q.page })));
    const use = pairs.slice(0, 8);
    m.match = { pairs: use, right: shuffle(use.map((_, k) => k)), sel: null, done: [], wrong: 0 };
  }
  m.excerpts ||= a.excerpts;
}
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

function actHtml(m, i) {
  const a = m.act, A = ACTIONS[a.action];
  const counts = A.content === 'pairs' ? [4, 6, 10] : A.play === 'game' && A.min >= 10 ? [12, 20, 40] : [5, 10, 20];
  const chip = (k, v, on, label = v) => `<button class="chip sm ${on ? 'on' : ''}" data-set="${i}|${k}|${v}">${label}</button>`;
  let body = '';
  if (a.status === 'confirm') body = `<div class="row wrap" style="gap:6px;margin:8px 0">${a.replay ? '' : counts.map((c) => chip('count', c, a.count === c)).join('')}<span style="width:8px"></span>${a.replay ? '' : ['easy', 'mixed', 'hard'].map((d) => chip('difficulty', d, a.difficulty === d, d[0].toUpperCase() + d.slice(1))).join('')}</div>
      ${a.progress ? `<div class="small muted">${esc(a.progress)}</div>` : ''}
      <div class="row wrap" style="gap:6px"><button class="btn-sm go" data-start="${i}">Start ▶</button><button class="btn-sm" data-change="${i}">Change topic</button></div>`;
  else if (a.status === 'gen') body = `<div class="small" style="margin:8px 0">⏳ ${esc(a.progress || '')}</div><button class="btn-sm danger" data-cancel="${i}">Cancel</button>`;
  else if (a.status === 'short') body = `<p class="small">Doctor, is topic me sirf <b>${a.made}</b> ban paaye — game ke liye kam se kam ${A.min} chahiye.</p><button class="btn-sm go" data-more="${i}">Add related pages</button>`;
  else if (a.status === 'few') body = `<p class="small">Doctor, is topic me sirf <b>${a.made}</b> ban paaye — ${a.made} se khelein ya related topic add karun?</p><div class="row wrap" style="gap:6px"><button class="btn-sm go" data-playn="${i}">Play ${a.made}</button><button class="btn-sm" data-more="${i}">Add related</button></div>`;
  else if (a.status === 'ready') body = `<div class="row wrap" style="gap:6px;margin-top:8px">${A.play === 'game' ? `<button class="btn-sm go" data-start="${i}">▶ Play again</button>` : ''}${a.action === 'match_pairs' ? `<button class="btn-sm" data-flip="${i}">🃏 Card-flip game</button>` : ''}<span class="small muted">${a.by === 'offline' ? 'made offline from your book' : a.by === 'cache' ? 'from saved deck' : ''}</span></div>`;
  return `<div class="card hb-card hb-act"><div class="row"><span style="font-size:26px">${A.ic}</span><div style="flex:1"><b>${A.title} — ${esc(a.label)}</b><div class="small muted">${esc(a.source || '')} · ${a.made ?? a.count} ${A.content === 'pairs' ? 'pairs' : A.content === 'flashcard' ? 'cards' : 'questions'}</div></div></div>${body}</div>`;
}

function cardsHtml(m, i) {
  const c = m.cards, card = c.list[c.i];
  if (!card) return `<div class="card hb-card center"><b>🃏 Deck done!</b><div class="small">Know it: ${c.known} · Again: ${c.again}</div><button class="btn-sm" data-cardreset="${i}">↺ Go again</button></div>`;
  return `<div class="card hb-card"><div class="small muted">Card ${c.i + 1} / ${c.list.length}</div>
    <button class="hb-flash ${c.flip ? 'back' : ''}" data-cardflip="${i}">${c.flip ? `<b>${esc(card.back)}</b><div class="small muted" style="margin-top:6px">${esc(card.page || '')}</div>` : `${esc(card.front)}<div class="small muted" style="margin-top:6px">tap to flip</div>`}</button>
    ${c.flip ? `<div class="row" style="gap:6px"><button class="btn-sm danger" data-cardgrade="${i}|again" style="flex:1">↺ Again</button><button class="btn-sm go" data-cardgrade="${i}|know" style="flex:1">✓ Know it</button></div>` : ''}</div>`;
}

function matchHtml(m, i) {
  const g = m.match, left = g.pairs.map((p, k) => k);
  const all = g.done.length === g.pairs.length;
  return `<div class="card hb-card"><b>🧩 Tap a left item, then its pair</b> <span class="small muted">${g.done.length}/${g.pairs.length} · wrong ${g.wrong}</span>
    <div class="hb-match"><div>${left.map((k) => `<button class="hb-mi ${g.done.includes(k) ? 'ok' : g.sel === k ? 'sel' : ''}" data-ml="${i}|${k}" ${g.done.includes(k) ? 'disabled' : ''}>${esc(g.pairs[k].left)}</button>`).join('')}</div>
    <div>${g.right.map((k) => `<button class="hb-mi ${g.done.includes(k) ? 'ok' : ''}" data-mr="${i}|${k}" ${g.done.includes(k) ? 'disabled' : ''}>${esc(g.pairs[k].right)}</button>`).join('')}</div></div>
    ${all ? `<div class="small" style="margin-top:6px">🎉 All matched, Doctor! ${g.wrong ? `${g.wrong} wrong tries.` : 'Perfect!'} ${g.pairs.map((p) => `${esc(p.left)} → ${esc(p.right)} <span class="cite">${esc(p.page || '')}</span>`).join(' · ')}</div>` : ''}</div>`;
}

function planHtml(m, i) {
  const steps = m.plan.steps, next = steps.findIndex((s) => s.status !== 'done');
  return `<div class="card hb-card"><b>📋 Plan</b>${steps.map((s, k) => `<div class="small" style="margin:4px 0">${s.status === 'done' ? '✅' : k === next ? '▶️' : '⬜'} ${ACTIONS[s.action]?.ic || '•'} ${ACTIONS[s.action]?.title || s.action}${s.params.topic ? ' — ' + esc(s.params.topic) : ''}${s.params.count ? ` (${s.params.count})` : ''}</div>`).join('')}
    ${next >= 0 ? `<button class="btn-sm go" data-planstep="${i}|${next}">${next === 0 ? 'Start ▶' : 'Next step ▶'}</button>` : '<div class="small">🎉 Plan complete, Doctor!</div>'}</div>`;
}

function helpHtml() {
  return `<div class="hb-tools">${Object.entries(EXAMPLES).map(([a, ex]) => `<button class="chip sm" data-cmd="${esc(ex)}">${ACTIONS[a].ic} ${esc(ex)}</button>`).join('')}</div>`;
}

function resultHtml(m, i) {
  const r = m.result;
  return `<div class="card hb-card"><b>🏁 ${esc(r.title || 'Result')}</b><div class="row" style="margin:6px 0">
      <div class="stat"><b>${r.score}</b><span class="small">score</span></div><div class="stat"><b>${r.total ? Math.round(100 * r.correct / r.total) : 0}%</b><span class="small">accuracy</span></div>
      <div class="stat"><b>${r.correct}/${r.total}</b><span class="small">right</span></div>${r.xp ? `<div class="stat"><b>+${r.xp}</b><span class="small">XP</span></div>` : ''}</div>
    ${r.mistakes.length ? `<div class="small"><b>${r.mistakes.length} mistake${r.mistakes.length > 1 ? 's' : ''} to discuss</b> — tap one:</div>${r.mistakes.map((x, k) => `<button class="hb-opt" data-mistake="${i}|${k}">❌ ${esc(x.q)}</button>`).join('')}` : '<div class="small">No mistakes — excellent, Doctor! 🎉</div>'}
    <div class="row wrap" style="gap:6px;margin-top:8px"><button class="btn-sm go" data-again="${i}">🔁 Play again</button><button class="btn-sm" data-harder="${i}">💪 Harder</button>
      <button class="btn-sm" data-cmd="${esc(r.label)} padhao">🧑‍🏫 Teach me this topic</button><button class="btn-sm" data-next="${i}">➡ Next topic</button></div></div>`;
}

// called from msgHtml
export function extraHtml(m, i) {
  let h = '';
  if (m.act) h += actHtml(m, i);
  if (m.cards) h += cardsHtml(m, i);
  if (m.match) h += matchHtml(m, i);
  if (m.plan) h += planHtml(m, i);
  if (m.help) h += helpHtml();
  if (m.result) h += resultHtml(m, i);
  if (m.choose) h += `<div class="hb-tools">${m.choose.options.map((o, k) => `<button class="chip sm" data-choose="${i}|${k}">${esc(o.label)}</button>`).join('')}</div>`;
  if (m.links) h += `<div class="hb-tools">${m.links.map(([t, href]) => `<a class="btn-sm go" href="${href}">${esc(t)}</a>`).join('')}</div>`;
  if (m.cmdChips) h += `<div class="hb-tools">${m.cmdChips.map((c) => `<button class="chip sm" data-cmd="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
  return h;
}

export function wireExtra(root) {
  const on = (sel, fn) => root.querySelectorAll(sel).forEach((b) => b.onclick = () => fn(b));
  on('[data-cmd]', (b) => send(b.dataset.cmd));
  on('[data-set]', (b) => { const [i, k, v] = b.dataset.set.split('|'); const a = chat.msgs[+i].act; a[k] = k === 'count' ? +v : v; drawOne(+i); });
  on('[data-start]', (b) => { const i = +b.dataset.start, a = chat.msgs[i].act; if (a.status === 'ready') return openActivity(i); startAct(i); });
  on('[data-cancel]', () => genAbort?.abort());
  on('[data-change]', (b) => { const a = chat.msgs[+b.dataset.change].act; const box = $('msg'); box.value = actionPhrase(a.action, ''); box.focus(); grow(); });
  on('[data-playn]', (b) => { const a = chat.msgs[+b.dataset.playn].act; a.okShort = true; a.count = a.made; a.status = 'confirm'; startAct(+b.dataset.playn); });
  on('[data-more]', async (b) => {
    const i = +b.dataset.more, a = chat.msgs[i].act;
    const { search } = await import('./search.js');
    const extra = (await search(a.label, { k: 16 })).map((r) => r.chunk);
    a.excerpts = [...a.excerpts, ...extra].filter((c, k, arr) => arr.findIndex((x) => x.bookId === c.bookId && x.n === c.n && x.text === c.text) === k).slice(0, 14);
    a.status = 'confirm'; a.fresh = true; startAct(i);
  });
  on('[data-flip]', (b) => { const a = chat.msgs[+b.dataset.flip].act; launchGame('match_pairs', a.deckId, { chatId: chat.id, label: a.label }); });
  on('[data-cardflip]', (b) => { const m = chat.msgs[+b.dataset.cardflip]; m.cards.flip = !m.cards.flip; drawOne(+b.dataset.cardflip); });
  on('[data-cardgrade]', (b) => {
    const [i, g] = b.dataset.cardgrade.split('|'), m = chat.msgs[+i], c = m.cards, card = c.list[c.i];
    let st = {}; try { st = JSON.parse(localStorage.getItem('medquest.hbcards') || '{}'); } catch { /* none */ }
    st[card.id] = review(st[card.id], g === 'know' ? Grade.Good : Grade.Again);
    try { localStorage.setItem('medquest.hbcards', JSON.stringify(st)); } catch { /* full */ }
    if (g === 'know') { c.known++; store.bonusXp(2); } else { c.again++; c.list.push(card); }
    c.i++; c.flip = false; drawOne(+i); chats.save(chat);
  });
  on('[data-cardreset]', (b) => { const c = chat.msgs[+b.dataset.cardreset].cards; c.i = 0; c.known = c.again = 0; c.list = c.list.filter((x, k, a) => a.findIndex((y) => y.id === x.id) === k); drawOne(+b.dataset.cardreset); });
  on('[data-ml]', (b) => { const [i, k] = b.dataset.ml.split('|').map(Number); chat.msgs[i].match.sel = k; drawOne(i); });
  on('[data-mr]', (b) => {
    const [i, k] = b.dataset.mr.split('|').map(Number), g = chat.msgs[i].match;
    if (g.sel == null) return;
    const ok = g.sel === k;
    g.sel = null;
    if (ok) { g.done.push(k); if (g.done.length === g.pairs.length) store.bonusXp(10); drawOne(i); }
    else { g.wrong++; b.classList.add('shake'); setTimeout(() => drawOne(i), 350); }
    chats.save(chat);
  });
  on('[data-planstep]', (b) => {
    const [i, k] = b.dataset.planstep.split('|').map(Number), m = chat.msgs[i], st = m.plan.steps[k];
    st.status = 'done'; chats.save(chat);
    send(actionPhrase(st.action, st.params.topic || '') + (st.params.count ? `, ${st.params.count} sawal` : ''), { cmd: st });
  });
  on('[data-choose]', (b) => {
    const [i, k] = b.dataset.choose.split('|').map(Number), m = chat.msgs[i], o = m.choose.options[k];
    send(actionPhrase(m.choose.action, o.any ? m.choose.params.topic || o.topic : o.topic), { cmd: { action: m.choose.action, params: { ...m.choose.params, topic: o.topic, anyMatch: true } } });
  });
  on('[data-mistake]', (b) => { const [i, k] = b.dataset.mistake.split('|').map(Number), x = chat.msgs[i].result.mistakes[k]; send(`Explain my mistake: "${x.q}" — I chose "${x.mine || 'nothing'}", correct is "${x.right}".`, { query: `${x.q} ${x.right}`, noCmd: true }); });
  on('[data-again]', (b) => { const r = chat.msgs[+b.dataset.again].result; launchGame(r.action, r.deckId, { chatId: chat.id, label: r.label }); });
  on('[data-harder]', (b) => { const r = chat.msgs[+b.dataset.harder].result; send(`${actionPhrase(r.action, r.label)} hard level`, { cmd: { action: r.action, params: { topic: r.label, difficulty: 'hard', anyMatch: true } } }); });
  on('[data-next]', async (b) => {
    const r = chat.msgs[+b.dataset.next].result, books = await readyBooks();
    const heads = books.flatMap((x) => (x.headings || []).filter((h) => h.l <= 2 && h.t.length > 4));
    const at = heads.findIndex((h) => h.t.toLowerCase().includes(String(r.label).toLowerCase().split(' ')[0]));
    const nx = heads[(at + 1) % heads.length] || heads[0];
    if (nx) send(actionPhrase(r.action, nx.t), { cmd: { action: r.action, params: { topic: nx.t, anyMatch: true } } });
  });
}

// game result → back into the chat
export async function resultIntoChat(chatId) {
  let r = null; try { r = JSON.parse(sessionStorage.getItem('hb.lastResult') || 'null'); sessionStorage.removeItem('hb.lastResult'); } catch { /* none */ }
  chat = (await chats.get(chatId)) || newChat();
  if (r) {
    const hing = true;
    chat.msgs.push({ role: 'bot', local: true, result: r, text: r.total && r.correct / r.total >= 0.8 ? (hing ? `Shabaash, Doctor! ${r.label} pe badhiya khele. 🎉` : `Well played, Doctor! 🎉`) : (hing ? `Achha prayas, Doctor. Chalo galtiyon se seekhte hain — har galti ek naya pearl hai.` : `Good effort, Doctor. Let's learn from the mistakes.`) });
    await chats.save(chat);
  }
  return chatScreen();
}

// ================= parser test screen (#/ask/tests) =================
async function testsScreen() {
  const { runParserTests } = await import('./actions.js');
  const r = runParserTests(), ok = r.filter((x) => x.ok).length;
  render(`<h1>🧪 Command tests</h1><div class="card"><b>${ok}/${r.length}</b> correct (${Math.round(100 * ok / r.length)}%) — target ≥ 95%</div>
    <table class="lb"><thead><tr><th>Command</th><th>Picked</th></tr></thead><tbody>
    ${r.map((x) => `<tr class="${x.ok ? '' : 'me'}"><td class="small">${x.ok ? '✅' : '❌'} ${esc(x.text)}</td><td class="small"><b>${esc(x.got?.action || 'answer (no action)')}</b><br><span class="muted">${esc(JSON.stringify(x.got?.params || {}))}</span></td></tr>`).join('')}
    </tbody></table>`);
}
