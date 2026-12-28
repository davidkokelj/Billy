// What a student's tasks look like: one place decides the state, home, tasks and profile only draw it.
'use strict';
(function () {
  const { h, icon, picture, long, num, ask } = App.UI, t = (...a) => App.t(...a);
  // state: new, started, waiting, points, redo, over. open = the student still has something to do
  function read(list) {
    const now = Date.now();
    return list.map(a => {
      const s = a.submissions[0] || null, g = s && s.returned, end = a.kind === 'test' && a.started_at ? Date.parse(a.started_at) + a.minutes * 6e4 : null, due = a.due_at ? Date.parse(a.due_at) : null;
      const gone = a.kind === 'test' ? (end ? now > end : due && now > due) : due && now > due && !a.late_allowed;
      const state = s && !g ? 'waiting' : g && !g.redo ? 'points' : gone ? 'over' : g && g.redo ? 'redo' : a.draft || a.started_at ? 'started' : 'new';
      return Object.assign({}, a, { s, g, state, open: ['new', 'started', 'redo'].includes(state), lateNow: !!(due && now > due) });
    });
  }
  const NEVER = 8e15, dueOf = a => (a.due_at ? Date.parse(a.due_at) : NEVER), at = a => Date.parse((a.g && a.g.at) || (a.s && a.s.handed_in_at) || a.due_at || 0);
  const todo = l => l.filter(a => a.open).sort((a, b) => (b.state === 'redo') - (a.state === 'redo') || dueOf(a) - dueOf(b));      // "change needed" is always first
  const done = l => l.filter(a => !a.open).sort((a, b) => at(b) - at(a));
  function sums(l) {
    const r = l.filter(a => a.state === 'points'), p = r.filter(a => a.g.points != null), g = r.filter(a => a.g.grade != null);
    return { all: l.length, done: r.length, wait: l.filter(a => a.state === 'waiting').length, points: p.reduce((x, a) => x + Number(a.g.points), 0), of: p.reduce((x, a) => x + Number(a.max_points), 0), grade: g.length ? Math.round(g.reduce((x, a) => x + a.g.grade, 0) / g.length * 10) / 10 : null };
  }
  function state(a) {
    const st = (key, ic, cls = '') => h('span', { class: 'st ' + cls }, ic && icon(ic), t(key));
    if (a.state === 'points') return h('span', { class: 'st p' }, icon('check'), a.g.points == null ? t('done') : `${num(a.g.points)}/${num(a.max_points)}`);
    return { new: () => st('sNew', null, 'grey'), started: () => st('sStarted', 'edit'), waiting: () => st('sWaiting', 'clock', 'grey'), redo: () => st('sRedo', 'redo'), over: () => st('sOver', null, 'grey') }[a.state]();
  }
  const address = a => `app.html?task=${a.id}&u=${App.School.me.id.slice(0, 8)}`;
  // a test asks first: from then on the time runs on the server
  async function openTest(a) {
    if (a.started_at || await ask({ title: t('testTitle'), text: t('testText', { n: a.minutes }), ok: t('start'), check: async () => { await App.School.startTest(a.id); return true; } })) location.href = address(a);
  }
  // a line that opens the task; nothing to open after the time of a test is over
  function row(a, cls, ...kids) {
    if (a.kind === 'test' && !a.open) return h('div', { class: `row dead ${cls}` }, kids);
    return a.kind === 'test' ? h('button', { type: 'button', class: `row ${cls}`, onclick: () => openTest(a) }, kids) : h('a', { class: `row ${cls}`, href: address(a) }, kids);
  }
  const bar = s => { const txt = t(s.wait ? 'progressWait' : 'progress', s); return h('div', { class: 'segs', role: 'img', 'aria-label': txt }, Array.from({ length: Math.min(s.all, 40) }, (_, i) => { const n = s.all > 40 ? Math.floor((i + 0.5) * s.all / 40) : i; return h('span', { class: n < s.done ? 'd' : n < s.done + s.wait ? 'w' : '' }); })); };
  // the second line of a task in the list
  function line(a) {
    if (a.state === 'redo') return a.g.message || (a.due_at ? t('due', { date: long(a.due_at) }) : '');
    if (a.open) return [a.due_at ? t('due', { date: long(a.due_at) }) : '', a.lateNow ? t('late') : ''].filter(Boolean).join(' · ');
    if (a.g && a.g.message) return a.g.message;
    return a.s ? [t('handedInAt', { date: long(a.s.handed_in_at) }), a.s.late ? t('late') : ''].filter(Boolean).join(' · ') : '';
  }
  App.Work = { read, todo, done, sums, state, row, bar, line, address, picture };
})();
