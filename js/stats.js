// Profile & stats: level, streak, badges, subject progress, weak topics, best scores.
import { render, esc, GAMES } from './app.js';
import { getIndex, getQuestions } from './content.js';
import { store, levelInfo, BADGES } from './store.js';

export async function statsScreen() {
  const s = store.get(), lv = levelInfo(s.xp), life = store.totals(), q = store.queueInfo();
  const acc = life.total ? Math.round((life.correct / life.total) * 100) : 0;
  const [idx, all] = await Promise.all([getIndex(), getQuestions({ type: 'any' }).then((l) => l.filter((q) => q.type !== 'match'))]);
  const icons = Object.fromEntries(idx.subjects.map((x) => [x.name, x.icon]));

  // subject progress = share of that part's / subject's questions answered right at least once
  const subjects = [...new Set(all.map((x) => x.subject))].map((name) => {
    const qs = all.filter((x) => x.subject === name);
    const learned = qs.filter((x) => s.qstats[x.id]?.r > 0).length;
    let r = 0, w = 0;
    for (const x of qs) { r += s.qstats[x.id]?.r || 0; w += s.qstats[x.id]?.w || 0; }
    return { name, icon: icons[name] || '🩺', total: qs.length, learned, acc: r + w ? Math.round((r / (r + w)) * 100) : null };
  });

  // weak topics = lowest accuracy, at least 3 answers
  const weak = Object.entries(s.topics).map(([key, v]) => {
    const [subject, topic] = key.split('|');
    const sub = idx.subjects.find((x) => x.name === subject), t = sub?.topics.find((x) => x.name === topic);
    const link = sub ? (t ? `#/play/quizblitz/${sub.id}/${t.id}` : null) : `#/play/quizblitz/bank:q:${encodeURIComponent(topic)}/all`;
    return { subject, topic, link, n: v.r + v.w, acc: Math.round((v.r / (v.r + v.w)) * 100), wrong: v.w };
  }).filter((x) => x.n >= 3 && x.acc < 80).sort((a, b) => a.acc - b.acc || b.wrong - a.wrong).slice(0, 6);

  const bests = GAMES.filter((g) => g.ready && s.best[g.id] !== undefined);

  render(`<h1>📊 My progress</h1>
    <div class="card hero">
      <div class="row"><span style="font-size:40px">${lv.icon}</span><div><b style="font-size:20px">Level ${lv.level} · ${lv.title}</b>
        <div class="muted small">${s.xp} XP total</div></div></div>
      <div class="bar" style="margin:10px 0 4px;background:rgba(255,255,255,.3)"><i style="width:${lv.pct}%;background:#fff"></i></div>
      <div class="muted small">${lv.to - s.xp} XP to level ${lv.level + 1} · Intern → Resident (5) → Consultant (10) → Professor (20)</div>
    </div>
    <div class="card"><div class="row">
      <div class="stat"><b>🔥 ${store.streak()}</b><span class="small">day streak</span></div>
      <div class="stat"><b>${life.rounds}</b><span class="small">rounds</span></div>
      <div class="stat"><b>${acc}%</b><span class="small">accuracy</span></div>
      <div class="stat"><b>${q.total}</b><span class="small">to revise</span></div></div></div>

    <h2>📚 Subjects</h2>
    ${subjects.map((x) => `<div class="card"><div class="row"><b>${x.icon} ${esc(x.name)}</b><span class="spacer"></span>
      <span class="muted small">${x.learned}/${x.total} learned${x.acc !== null ? ` · ${x.acc}% right` : ''}</span></div>
      <div class="pbar"><i style="width:${x.total ? (x.learned / x.total) * 100 : 0}%"></i></div></div>`).join('')}

    <h2>🎯 Weak topics</h2>
    ${weak.length ? `<div class="list">${weak.map((w) => `<a href="${w.link || '#/games'}"><span class="ic">⚠️</span>
        <span><b>${esc(w.topic)}</b><br><span class="muted small">${esc(w.subject)} · ${w.acc}% right of ${w.n}</span></span>
        <span class="spacer"></span><span class="badge warn">Practice</span></a>`).join('')}</div>`
      : `<p class="muted">No weak topics yet. Topics show up here when you get under 80% right (after 3+ answers).</p>`}

    <h2>🏅 Badges (${Object.keys(s.badges).length}/${BADGES.length})</h2>
    <div class="badges">${BADGES.map((b) => `<div class="bdg ${s.badges[b.id] ? '' : 'off'}"><span class="ic">${b.ic}</span><b>${b.name}</b><div class="muted">${b.desc}</div></div>`).join('')}</div>

    ${bests.length ? `<h2>🏆 Best scores</h2><div class="card">${bests.map((g) => `<div class="row" style="padding:4px 0"><span>${g.ic} ${g.name}</span><span class="spacer"></span><b>${s.best[g.id]}</b></div>`).join('')}</div>` : ''}
    <p class="muted small center">Progress is saved only on this phone/iPad.</p>`);
}
