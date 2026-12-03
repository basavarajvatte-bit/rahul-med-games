// Harrison Commands — Action Registry + offline command parser (Hinglish/English).
// Each action: icon, title, description (also sent to the AI as a tool), parameters, content type, minimum items,
// where it plays ('game' = full screen, 'chat' = inside the chat, 'link' = opens an app screen) and whether it is built yet.

export const ACTIONS = {
  play_runner:     { ic: '🏃', title: 'Medi Runner', desc: 'Endless running game; 3-option questions on a topic (+4/−4).', content: 'mcq', min: 10, def: 12, play: 'game', game: 'medirunner', ready: true },
  play_shooter:    { ic: '🎯', title: 'Answer Shooter', desc: 'Shoot the right balloon of 3; endless (+4/−4).', content: 'mcq', min: 10, def: 12, play: 'game', game: 'shooter', ready: true },
  quiz_blitz:      { ic: '⚡', title: 'Quiz Blitz', desc: 'Timed 4-option MCQ quiz.', content: 'mcq', min: 5, def: 10, play: 'game', game: 'quizblitz', ready: true },
  match_pairs:     { ic: '🧩', title: 'Match the Pair', desc: 'Match pairs (drug↔mechanism, poison↔antidote, disease↔organism…): tap-to-match in chat or card-flip game.', content: 'pairs', min: 4, def: 6, play: 'chat', game: 'drugmatch', ready: true },
  truefalse_swipe: { ic: '👆', title: 'True/False Swipe', desc: 'Swipe true or false statements.', content: 'truefalse', min: 5, def: 10, play: 'game', game: 'swipe', ready: true },
  fill_the_gap:    { ic: '✏️', title: 'Fill the Gap', desc: 'Fill the missing word from the book sentence.', content: 'fillgap', min: 5, def: 10, play: 'game', game: 'fillgap', ready: true },
  make_mcq:        { ic: '📝', title: 'MCQs in chat', desc: 'MCQ cards inside the chat with instant feedback and page.', content: 'mcq', min: 3, def: 10, play: 'chat', ready: true },
  flashcards:      { ic: '🃏', title: 'Flashcards', desc: 'Flip cards with Know it / Again (spaced repetition).', content: 'flashcard', min: 3, def: 10, play: 'chat', ready: true },
  viva:            { ic: '🎓', title: 'Viva', desc: 'Oral exam in the chat, graded per answer.', play: 'talk', def: 10, ready: true },
  teach_me:        { ic: '🧑‍🏫', title: 'Teach me', desc: 'Socratic step-by-step teaching of a topic.', play: 'talk', ready: true },
  ward_round:      { ic: '🛏', title: 'Ward Round', desc: 'A case from the book, step by step, with choices.', play: 'talk', ready: true },
  summarize:       { ic: '📋', title: 'Summary', desc: 'Summary of a topic/page: 5 bullets, exam notes, Hinglish or table.', play: 'talk', ready: true },
  mnemonic:        { ic: '🧠', title: 'Mnemonic', desc: 'A memory trick for a topic or list.', play: 'talk', ready: true },
  compare:         { ic: '⚖️', title: 'Compare', desc: 'Comparison table of two topics from the book, with pages.', play: 'talk', ready: true },
  show_page:       { ic: '📄', title: 'Show page', desc: 'Exact text of a page / page range / table, plus the original page.', play: 'chat', ready: true },
  revise_mistakes: { ic: '🔁', title: 'Revise my mistakes', desc: 'Replay my wrong questions (Revise list).', play: 'link', href: '#/revise', ready: true },
  daily_dose:      { ic: '📅', title: "Today's revision", desc: "Today's spaced-repetition set.", play: 'link', href: '#/revise', ready: true },
  replay_deck:     { ic: '🔄', title: 'Play a saved deck again', desc: 'Replay an earlier generated game/deck (e.g. "yesterday\'s dengue game").', play: 'chat', ready: true },
  set_study_focus: { ic: '🎯', title: 'Study focus', desc: 'Set the topic I want to focus on.', play: 'chat', ready: true },
  help:            { ic: '❓', title: 'What can you do?', desc: 'Show everything Harrison can do.', play: 'chat', ready: true },
  order_steps:     { ic: '🔢', title: 'Order the Steps', desc: 'Put management/algorithm steps in order.', ready: false },
  table_hero:      { ic: '📊', title: 'Table Hero', desc: 'Fill the hidden cells of a book table.', ready: false },
  lab_detective:   { ic: '🔬', title: 'Lab Detective', desc: 'Interpret lab values from the book criteria.', ready: false },
  boss_battle:     { ic: '👹', title: 'Boss Battle', desc: 'A chapter boss with HP.', ready: false },
  escape_room:     { ic: '🚪', title: 'Escape Room', desc: '5 clue cards → find the diagnosis/poison/antidote.', ready: false },
  spot_the_error:  { ic: '🔍', title: 'Spot the Error', desc: 'Find the wrong statement in a page.', ready: false },
  rapid_fire:      { ic: '🔥', title: 'Rapid Fire', desc: '60-second rapid questions.', ready: false }
};

export const EXAMPLES = {
  play_runner: 'Dengue pe runner game chalao', play_shooter: 'Poisoning pe shooter game', quiz_blitz: 'Sepsis ka quiz, 20 sawal', match_pairs: 'Poisoning ke antidote ka match the pair banao',
  truefalse_swipe: 'Hyponatremia true false', fill_the_gap: 'Toxidromes fill the gap', make_mcq: 'Page 25 se 30 tak 15 MCQ do', flashcards: 'Is page ke flashcards',
  viva: 'Hyponatremia ka viva lo, 5 sawal', teach_me: 'Heart failure padhao', ward_round: 'Dengue ka ward round', summarize: 'Poisoning ka summary 5 bullets me',
  mnemonic: 'Toxidromes ka mnemonic', compare: 'Dengue aur malaria compare karo', show_page: 'Page 25 dikhao', revise_mistakes: 'Meri galtiyon wale sawal dobara do',
  daily_dose: 'Aaj ka revision', replay_deck: 'Kal wala dengue game dobara', set_study_focus: 'Mera focus cardiology pe rakho', help: 'Tum kya kya kar sakte ho?'
};

// ---------------- parser ----------------
const R = (s) => new RegExp(s, 'i');
// order matters: more specific actions first
const RULES = [
  ['help', R('(what can you do|kya kya kar|kya kar sakte|tum kya karte|help\\b|madad|commands?\\b|features?\\b)')],
  ['replay_deck', R('(\\b(kal|kl|pichl[ae]|last|yesterday|previous|purana|purane|saved|wahi|wohi)\\b.{0,30}\\b(game|deck|quiz|runner|shooter|match)\\b.{0,25}\\b(dobara|again|phir se|fir se|replay|wapas)\\b)|\\b(dobara|again|phir se|replay)\\b.{0,20}\\b(kal|pichla|last)\\b.{0,20}\\b(game|deck)\\b')],
  ['revise_mistakes', R('(galti|galtiy|galtiyon|mistakes?|wrong (ones|questions?|answers?)|weak|kamzor).{0,40}\\b(sawal|sawaal|questions?|dobara|again|revise|do\\b|de do|practice|karao)|\\brevise (my )?mistakes')],
  ['daily_dose', R('(daily dose|aaj ka (revision|set|review|dose)|today.?s (set|review|revision|dose)|spaced repetition|due cards)')],
  ['compare', R('\\b(compare|comparison|vs\\.?|versus|difference between|differentiate|antar|farak|fark)\\b')],
  ['mnemonic', R('\\b(mnemonics?|yaad rakhne ka|memory trick|trick (do|batao|banao))\\b')],
  ['summarize', R('\\b(summar\\w*|saar|saransh|short notes|notes banao|exam notes|gist|5 bullets?|bullet points)\\b')],
  ['order_steps', R('(\\b(order|sequence|kram|kramvar|sort)\\b.{0,25}\\b(steps?|lagwao|lagao|me lagao|arrange|karo)\\b|\\bsteps?\\b.{0,25}\\b(order|sequence|kram)\\b)')],
  ['table_hero', R('(\\btable hero\\b|\\btable\\s*\\d+[-–.]\\d+.{0,30}\\b(game|khel|hero|fill|bharo)\\b)')],
  ['escape_room', R('\\bescape\\b')],
  ['spot_the_error', R('(spot the (error|mistake)|find the (error|mistake)|galti (dhoondh|dhundh|pakdo|khojo)|error (dhoondh|dhundh|pakdo))')],
  ['rapid_fire', R('\\b(rapid ?fire|rapid|fast fire|ek minute|1 minute|60 sec(ond)?s?)\\b')],
  ['boss_battle', R('\\bboss\\b')],
  ['ward_round', R('(ward ?round|\\bcase (do|chalao|banao|lo|de)\\b|patient case|clinical case)')],
  ['lab_detective', R('\\b(lab detective|abg|lab (values?|reports?) (interpret|game)|interpret (the )?labs?)\\b')],
  ['truefalse_swipe', R('(true.?(or|\\/|ya)?.?false|\\bt\\/f\\b|sahi.?(ya|\\/)?.?galat|\\bswipe\\b)')],
  ['fill_the_gap', R('(fill (the |in the )?(gap|blank)s?|\\bblanks?\\b|khali jagah|\\bfill\\b)')],
  ['play_runner', R('\\b(runner|run|running|daud|daudo|daudao|dino|race|medi ?runner|jump)\\b|दौड़')],
  ['play_shooter', R('\\b(shoot\\w*|shooter|goli|gun|balloons?|target|nishana)\\b')],
  ['match_pairs', R('\\b(match\\w*|jodi|jodiyan|jodo|pairs?|jod)\\b')],
  ['flashcards', R('\\b(flash ?cards?|flashcards?|cards?)\\b')],
  ['viva', R('\\b(viva|oral|oral exam|exam lo|interview lo)\\b')],
  ['teach_me', R('\\b(padhao|padha do|padhaiye|sikhao|sikha do|teach me|teach|tutor me)\\b')],
  ['quiz_blitz', R('\\b(quiz|blitz|timed|sec(ond)?s? each|second each)\\b')],
  ['make_mcq', R('\\b(mcqs?|sawal|sawaal|swal|questions?|prashn|qs)\\b')],
  ['set_study_focus', R('\\b(focus|dhyan)\\b.{0,30}\\b(rakho|set|karo|pe|on)\\b')],
  ['show_page', R('\\b(page|pg|panna|table)\\b')],
  ['random_fun', R('\\b(random|kuch bhi|anything|surprise|fun (karao|do|kara do))\\b')]
];

// words that make a sentence a command (so a bare "sawal" inside a normal question isn't treated as one)
const VERB = R('\\b(banao|bana do|bana de|banado|chalao|chala do|chalu|karao|kara do|khilao|khila do|khelna|khel|do\\b|de do|dedo|de\\b|lo\\b|le lo|dikhao|dikha do|make|create|play|start|give|generate|show|open|take|game|karo|kar do|lagwao|lagao|chahiye|want|needs?)\\b');
const QUESTION = R('^(what|why|how|when|which|who|kya|kyu|kyun|kaise|kab|kaun|kitna|kitni|explain|samjhao|batao)\\b|\\?\\s*$');

const STOPWORDS = new Set(('pe par per on about for of the a an ka ke ki ko se me mein mai and aur unke unka unki iske is us uske wala wali wale game games khel karo kar do de dedo lo le banao bana chalao chala karao kara khilao dikhao dikha make create play start give generate show open take please pls mujhe muze mera meri mere hume hamein ek kuch thoda ' +
  'match the pair pairs jodi jodiyan runner shooter quiz blitz mcq mcqs sawal sawaal swal questions question flashcard flashcards cards card viva oral exam padhao sikhao teach me summary summarize notes compare mnemonic table tables page pages se tak to till level hard easy mixed medium aasan kathin tough difficult ' +
  'second seconds sec each wala seedha direct turant abhi now start ready set chapter is iss ye yeh this that topic topics wale par phir fir then also bhi tarah ' +
  'kal kl pichla pichle dobara again replay saved purana true false swipe fill gap blank blanks steps order sequence lagwao lagao arrange ward round case boss escape room spot error rapid fire round in me with ya or bullets bullet 5 points short simple hinglish english lagaa lagaao chahiye want hai h tha').split(' '));

export function parseCommand(text, ctx = {}) {
  const t = ' ' + String(text).replace(/\s+/g, ' ').trim() + ' ';
  // multi-step plans: "X padhao, phir 10 MCQ, phir runner"
  const parts = t.split(/\s*(?:,\s*)?\b(?:phir|fir|then|uske baad|iske baad|and then|after that|aur phir|fir uske baad)\b\s*/i).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    const steps = parts.map((p) => parseOne(p, ctx, true)).filter(Boolean);
    if (steps.length > 1) {
      const topic = steps.find((s) => s.params.topic)?.params.topic;
      for (const s of steps) if (!s.params.topic && !s.params.pages && !s.params.here && topic) s.params.topic = topic;
      return { action: 'create_plan', params: { steps }, confidence: 0.9 };
    }
  }
  return parseOne(t, ctx);
}

// small typo fixer: "runer" → runner, "shoter" → shooter, "flascard" → flashcard …
const KEYWORDS = ['runner', 'shooter', 'match', 'flashcards', 'flashcard', 'quiz', 'viva', 'summary', 'compare', 'mnemonic', 'padhao', 'sikhao', 'chalao', 'banao', 'sawal', 'questions', 'game'];
const SAFE = new Set('dikhao dikha likhao rakho karao khilao batao bataao lagao lagwao chahiye dobara samjhao samjha sikha padha machine catch batch watch patch march'.split(' '));
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function fixTypos(t) {
  return t.replace(/[a-z]{4,}/g, (w) => {
    if (KEYWORDS.includes(w) || STOPWORDS.has(w) || SAFE.has(w)) return w;
    const k = KEYWORDS.find((x) => x.length >= 5 && lev(w, x) <= (x.length >= 8 ? 2 : 1));
    return k || w;
  });
}

function parseOne(text, ctx, inPlan = false) {
  const t = fixTypos(text.toLowerCase());
  let action = null;
  for (const [a, re] of RULES) if (re.test(t)) { action = a; break; }
  if (!action) return null;
  // "questions" / "page" / "table" alone are only commands when there is a doing-word, not a plain question
  if (['make_mcq', 'show_page', 'random_fun', 'set_study_focus'].includes(action) && !VERB.test(t) && !(inPlan && action === 'make_mcq')) return null;
  if (action === 'make_mcq' && QUESTION.test(t.trim()) && !/\d+\s*(mcq|sawal|sawaal|questions?)/i.test(t)) return null;
  if (action === 'teach_me' && /\?\s*$/.test(t.trim()) && !/padhao|sikhao|teach/.test(t)) return null;

  const params = {};
  // pages
  const pr = t.match(/\b(?:page|pg|pages|panna)\s*(?:no\.?\s*)?(\d{1,5})\s*(?:se|to|-|–|till|tak|and|aur)\s*(?:page\s*)?(\d{1,5})/i);
  const p1 = t.match(/\b(?:page|pg|panna)\s*(?:no\.?\s*)?(\d{1,5})\b/i) || t.match(/\b(\d{1,5})\s*(?:no\.?\s*)?(?:page|pg)\b(?!s)/i);
  if (pr) params.pages = [+pr[1], +pr[2]].sort((a, b) => a - b);
  else if (p1) params.pages = [+p1[1], +p1[1]];
  const tb = t.match(/\btable\s*(\d+[-–.]\d+|\d+)\b/i);
  if (tb) params.table = tb[1].replace(/[–.]/, '-');
  if (/\b(is|iss|ye|yeh|this|current)\s*(page|panna)\b/.test(t)) params.here = 'page';
  else if (/\b(is|iss|ye|yeh|this|current)\s*(chapter|adhyay)\b/.test(t)) params.here = 'chapter';
  else if (/\b(jo abhi padha|abhi padha|just read|i read|padha hua)\b/.test(t)) params.here = 'recent';
  if (/\b(galti|galtiyon|mistakes?|weak|kamzor)\b/.test(t) && action !== 'revise_mistakes') params.here = 'weak';
  if (/\b(random|kuch bhi|anything|surprise)\b/.test(t)) params.random = true;
  // count, seconds, difficulty, auto-start
  const sec = t.match(/(\d{1,3})\s*(?:sec|second|seconds|secs|s)\b/);
  if (sec) params.seconds = +sec[1];
  const cnt = action === 'compare' ? null : t.replace(/(\d{1,3})\s*(?:sec|second|seconds|secs|s)\b/g, '').replace(/\b(?:page|pg|pages|panna|table|chapter)\s*\d+(?:[-–.]\d+)?(?:\s*(?:se|to|-|–|till|tak)\s*(?:page\s*)?\d+)?/g, '')
    .match(/\b(\d{1,3})\s*(?:mcqs?|sawal|sawaal|swal|questions?|qs?|cards?|flashcards?|pairs?|jodi|jodiyan|items?|steps?|ques)?\b/);
  if (cnt && +cnt[1] > 0 && +cnt[1] <= 100) params.count = +cnt[1];
  if (/\b(hard|kathin|tough|difficult|mushkil|tagda)\b/.test(t)) params.difficulty = 'hard';
  else if (/\b(easy|aasan|asan|simple|basic)\b/.test(t)) params.difficulty = 'easy';
  if (/\b(seedha|sidha|direct|directly|turant|abhi start|start karo|start kar do|jaldi)\b/.test(t)) params.auto = true;
  // pair type
  if (action === 'match_pairs') params.pair_type = pairType(t);
  if (action === 'summarize') params.style = /table/.test(t) ? 'a table' : /hinglish/.test(t) ? 'Hinglish bullets' : /exam/.test(t) ? 'exam notes' : '5 bullets';
  if (action === 'compare') {
    const body = topicText(t.replace(/\b(compare|comparison|karo|kar do|table me|table mein|in a table|difference between|differentiate|antar|farak|fark|batao)\b/g, ' '), true);
    const [a, b] = body.split(/\s+(?:aur|and|vs\.?|versus|or|ya|&|से)\s+/i).map((s) => s.trim()).filter(Boolean);
    if (a && b) { params.a = a; params.b = b; params.topic = `${a} vs ${b}`; }
  }
  if (!params.topic) { const tp = topicText(t); if (tp) params.topic = tp; }
  if (action === 'random_fun') { const g = ['play_runner', 'play_shooter', 'match_pairs', 'quiz_blitz']; action = g[(Math.random() * g.length) | 0]; params.random = true; }
  return { action, params, confidence: 0.85 };
}

export function pairType(t) {
  if (/antidote|zehar|poison/.test(t)) return 'poison ↔ antidote';
  if (/side.?effect|adverse|toxicity|nuksan/.test(t)) return 'drug ↔ side effect';
  if (/mechanism|moa|kaise kaam|action/.test(t)) return 'drug ↔ mechanism';
  if (/organism|bacteria|virus|causative|kisse hota|cause/.test(t)) return 'disease ↔ causative organism';
  if (/\bsigns?\b|lakshan/.test(t)) return 'sign ↔ disease';
  if (/\btests?\b|finding|investigation/.test(t)) return 'test ↔ finding';
  if (/eponym|naam wala|named/.test(t)) return 'eponym ↔ description';
  if (/drug|dawa|dawai|medicine/.test(t)) return 'drug ↔ use';
  return 'term ↔ meaning';
}

function topicText(t, keepJoin = false) {
  const words = t.replace(/[“”"'.,!?;:()/]/g, ' ').split(/\s+/).filter(Boolean)
    .filter((w) => keepJoin || (!/^\d+$/.test(w) && !/^\d+[-–]\d+$/.test(w)))
    .filter((w) => (keepJoin && /^(aur|and|vs|versus|or|ya)$/.test(w)) || !STOPWORDS.has(w));
  const s = words.join(' ').replace(/\b(drugs?|dawai)\s+(side effects?|mechanisms?)\b/, '$1 $2').trim();
  return s.length >= 3 ? s : '';
}

// strings the user can say/tap for each action on a topic
export const actionPhrase = (a, topic) => ({
  play_runner: `${topic} pe runner game chalao`, play_shooter: `${topic} pe shooter game`, quiz_blitz: `${topic} ka quiz`, match_pairs: `${topic} ka match the pair banao`,
  make_mcq: `${topic} pe 10 MCQ do`, flashcards: `${topic} ke flashcards banao`, viva: `${topic} ka viva lo, 5 sawal`, teach_me: `${topic} padhao`,
  summarize: `${topic} ka summary`, mnemonic: `${topic} ka mnemonic`
}[a] || `${topic} ${ACTIONS[a]?.title || ''}`);

// tool list for Gemini function calling
export function toolDeclarations() {
  const P = { topic: { type: 'STRING', description: 'topic words, e.g. "dengue" or "poisoning antidotes"' }, count: { type: 'INTEGER' }, difficulty: { type: 'STRING', enum: ['easy', 'mixed', 'hard'] },
    page_from: { type: 'INTEGER' }, page_to: { type: 'INTEGER' }, pair_type: { type: 'STRING' }, a: { type: 'STRING' }, b: { type: 'STRING' }, style: { type: 'STRING' }, here: { type: 'STRING', enum: ['page', 'chapter', 'recent', 'weak'] } };
  return Object.entries(ACTIONS).filter(([, x]) => x.ready).map(([name, x]) => ({ name, description: x.desc, parameters: { type: 'OBJECT', properties: P } }));
}
export function fromToolCall(fc) {
  if (!fc?.name || !ACTIONS[fc.name]) return null;
  const a = fc.args || {}, params = {};
  for (const k of ['topic', 'count', 'difficulty', 'pair_type', 'a', 'b', 'style', 'here']) if (a[k] != null && a[k] !== '') params[k] = a[k];
  if (a.page_from) params.pages = [a.page_from, a.page_to || a.page_from];
  return { action: fc.name, params, confidence: 0.8, by: 'ai' };
}

// ---------------- automated parser tests (Part 8) ----------------
export const PARSER_TESTS = [
  ['Dengue pe runner game chalao', 'play_runner', { topic: 'dengue' }],
  ['Poisoning ke antidote ka match the pair banao', 'match_pairs', { topic: 'poisoning antidote' }],
  ['Page 25 se 30 tak 15 MCQ do', 'make_mcq', { count: 15, pages: [25, 30] }],
  ['Is chapter pe shooter game', 'play_shooter', { here: 'chapter' }],
  ['Hyponatremia ka viva lo, 5 sawal', 'viva', { topic: 'hyponatremia', count: 5 }],
  ['Meri galtiyon wale sawal dobara do', 'revise_mistakes', {}],
  ['Diabetes drugs aur unke side effects ki jodi banao', 'match_pairs', { topic: 'diabetes drugs side effects' }],
  ['DKA management ke steps order me lagwao', 'order_steps', { topic: 'dka management' }],
  ['Table 457-2 ka game banao', 'table_hero', { table: '457-2' }],
  ['Dengue aur malaria compare karo table me', 'compare', { a: 'dengue', b: 'malaria' }],
  ['Heart failure padhao, phir 10 MCQ, phir runner', 'create_plan', {}],
  ['Kal wala dengue game dobara', 'replay_deck', { topic: 'dengue' }],
  ['Random topic pe kuch bhi fun karao', 'random', {}],
  ['Is page ke flashcards', 'flashcards', { here: 'page' }],
  ['Hard level ka quiz on sepsis, 20 sawal, 30 second each', 'quiz_blitz', { topic: 'sepsis', count: 20, difficulty: 'hard', seconds: 30 }],
  ['dengue runner', 'play_runner', { topic: 'dengue' }],
  ['Harrison, dengue pe runner chalao', 'play_runner', { topic: 'dengue' }],
  ['play runner on hyponatremia', 'play_runner', { topic: 'hyponatremia' }],
  ['sepsis par daud wala game', 'play_runner', { topic: 'sepsis' }],
  ['poisoning pe goli wala game khilao', 'play_shooter', { topic: 'poisoning' }],
  ['shoot game on anemia', 'play_shooter', { topic: 'anemia' }],
  ['Antibiotics aur unke organisms ki jodi', 'match_pairs', { topic: 'antibiotics organisms' }],
  ['match the following for toxidromes', 'match_pairs', { topic: 'toxidromes' }],
  ['drug mechanism pairs for heart failure banao', 'match_pairs', { topic: 'drug mechanism heart failure' }],
  ['give me 10 mcqs on asthma', 'make_mcq', { topic: 'asthma', count: 10 }],
  ['asthma pe 5 sawal do', 'make_mcq', { topic: 'asthma', count: 5 }],
  ['Make 20 questions from page 100 to 105', 'make_mcq', { count: 20, pages: [100, 105] }],
  ['quiz on thyroid', 'quiz_blitz', { topic: 'thyroid' }],
  ['thyroid ka timed quiz do 15 sawal', 'quiz_blitz', { topic: 'thyroid', count: 15 }],
  ['easy quiz on anemia seedha start karo', 'quiz_blitz', { topic: 'anemia', difficulty: 'easy', auto: true }],
  ['flashcards banao hepatitis pe', 'flashcards', { topic: 'hepatitis' }],
  ['20 flash cards of cirrhosis', 'flashcards', { topic: 'cirrhosis', count: 20 }],
  ['mera COPD ka viva lo', 'viva', { topic: 'copd' }],
  ['take my oral exam on stroke', 'viva', { topic: 'stroke' }],
  ['pneumonia sikhao', 'teach_me', { topic: 'pneumonia' }],
  ['teach me nephrotic syndrome', 'teach_me', { topic: 'nephrotic syndrome' }],
  ['poisoning ka summary 5 bullets me do', 'summarize', { topic: 'poisoning' }],
  ['short notes banao on toxidromes', 'summarize', { topic: 'toxidromes' }],
  ['toxidromes ka mnemonic batao', 'mnemonic', { topic: 'toxidromes' }],
  ['difference between type 1 and type 2 diabetes', 'compare', { a: 'type 1', b: 'type 2 diabetes' }],
  ['CKD vs AKI', 'compare', { a: 'ckd', b: 'aki' }],
  ['page 25 dikhao', 'show_page', { pages: [25, 25] }],
  ['show me page 3401', 'show_page', { pages: [3401, 3401] }],
  ['true false game on dengue', 'truefalse_swipe', { topic: 'dengue' }],
  ['sahi galat wala game poisoning pe', 'truefalse_swipe', { topic: 'poisoning' }],
  ['fill in the blanks on malaria', 'fill_the_gap', { topic: 'malaria' }],
  ['tum kya kya kar sakte ho', 'help', {}],
  ['what can you do?', 'help', {}],
  ['dengue ka ward round karao', 'ward_round', { topic: 'dengue' }],
  ['aaj ka revision do', 'daily_dose', {}],
  ['Poisoning ka treatment kya hai?', null, {}],
  ['Dengue me fluid management samjhao', null, {}],
  ['What is the antidote for opioid poisoning?', null, {}],
  ['runer game on dengu', 'play_runner', { topic: 'dengu' }]
];

export function runParserTests() {
  return PARSER_TESTS.map(([text, want, wantP]) => {
    const got = parseCommand(text);
    const act = got?.action === 'create_plan' ? 'create_plan' : got?.params?.random && want === 'random' ? 'random' : got?.action ?? null;
    let ok = act === want;
    if (ok && got) for (const [k, v] of Object.entries(wantP)) {
      const g = got.params[k];
      if (k === 'topic') ok &&= !!g && v.split(' ').every((w) => g.includes(w));
      else ok &&= JSON.stringify(g) === JSON.stringify(v) || (typeof v === 'string' && String(g || '').includes(v));
    }
    return { text, want, wantP, got, ok };
  });
}
