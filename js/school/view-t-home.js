// Home of a teacher: what waits for a review, and how many have handed in.
'use strict';
(function () {
  const { h, icon, avatar, shell, linkBtn, ago, short, classTitle, section } = App.UI, t = (...a) => App.t(...a);
  App.reviewAddress = (a, s) => `app.html?task=${a}&review=${s}&u=${App.School.me.id.slice(0, 8)}`;
  // everything the pages of a teacher need of a class
  App.classWork = async cls => {
    const S = App.School, [students, tasks, blocked] = await Promise.all([S.students(cls.id), S.assignments(cls.id), S.blocked(cls.id)]), newest = await S.newest(tasks.map(a => a.id));
    return { students, tasks, blocked, newest, of: (a, s) => newest.get(a.id + ' ' + s.id) || null, photos: cls.show_photos ? await S.photos(students.map(s => s.id)) : {} };
  };
  App.blockedLine = text => text && h('section', { class: 'block blocked', role: 'status' }, App.errText(new Error(text)));
  App.Views['t/home'] = async ({ cls }) => {
    const w = await App.classWork(cls), wait = [];
    for (const a of w.tasks) for (const s of w.students) { const x = w.of(a, s); if (x && !x.grades) wait.push({ a, s, x }); }
    wait.sort((p, q) => q.x.handed_in_at.localeCompare(p.x.handed_in_at));
    const n = w.students.length, now = Date.now();
    return shell({ area: 't', page: 'home', title: classTitle('t', cls), actions: linkBtn(t('newTask'), '#/t/new', { kind: wait.length ? '' : 'pri', icon: 'plus' }), cls: 'main anim', main: [App.blockedLine(w.blocked),
      h('section', { class: 'block t1', 'aria-label': t('toReview') }, h('h2', {}, t('toReview'), wait.length ? h('span', { class: 'cnt' }, wait.length) : null), wait.length ? h('ul', {}, wait.slice(0, 100).map(({ a, s, x }, i) => h('li', { class: 'rv' }, avatar(s.name, '', w.photos[s.id]),
        h('span', { class: 'who' }, h('b', {}, s.name), h('span', { class: 'grey' }, App.taskTitle(a))), h('span', { class: 'when' }, ago(x.handed_in_at), x.late ? ` · ${t('late')}` : ''), linkBtn(t('review'), App.reviewAddress(a.id, x.id), { kind: i ? '' : 'pri', aria: `${t('review')} ${s.name}, ${App.taskTitle(a)}` })))) : h('p', { class: 'grey' }, t('nothingToReview'))),
      section('t2', t('handedIn'), w.tasks.length ? h('ul', {}, w.tasks.map(a => { const k = w.students.filter(s => w.of(a, s)).length; return h('li', { class: 'hi' }, h('div', {}, h('a', { class: 'tn', href: `#/t/task/${a.id}`, 'aria-label': `${t('edit')}: ${App.taskTitle(a)}` }, App.taskTitle(a), icon('edit', 18)), h('span', { class: 'grey nw' }, a.due_at ? (Date.parse(a.due_at) > now ? t('due', { date: short(a.due_at) }) : short(a.due_at)) : '')),
        h('div', { class: 'hb' }, h('div', { class: 'track' }, h('div', { class: 'fill', style: `width:${n ? k / n * 100 : 0}%` })), h('b', { class: 'nw' }, t('nOfM', { n: k, m: n })))); })) : h('p', { class: 'grey' }, t('noTasks')))] });
  };
})();
