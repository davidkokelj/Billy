// Profile of a student: progress and results, then the own data.
'use strict';
(function () {
  const { h, shell, num, ask, button, section } = App.UI, t = (...a) => App.t(...a), P = App.Profile;
  App.Views['s/profile'] = async ({ cls }) => {
    const W = App.Work, work = W.read(await App.School.work(cls.id)), s = W.sums(work), rows = W.done(work).filter(a => a.s);
    const n = (big, small) => h('div', {}, h('b', {}, big), h('span', { class: 'grey' }, small));
    const table = h('table', { class: 'res' }, h('thead', {}, h('tr', {}, [t('task'), t('points'), cls.show_grades && t('grade')].filter(Boolean).map(x => h('th', { scope: 'col' }, x)), h('th', { scope: 'col', class: 'in-l' }, t('fromTeacher')))),
      h('tbody', {}, rows.map(a => h('tr', {}, h('th', { scope: 'row' }, App.taskTitle(a), h('span', { class: 'in-s' }, (a.g && a.g.message) || '')), h('td', {}, W.state(a)), cls.show_grades && h('td', {}, h('b', {}, (a.g && a.g.grade) || '')), h('td', { class: 'grey in-l' }, (a.g && a.g.message) || '')))));
    const leave = button(t('leave'), async () => { if (await ask({ title: t('leaveTitle', { name: cls.name }), text: t('leaveText'), ok: t('leave'), check: async () => { await App.School.leave(cls.id); return true; } })) await App.begin(); });
    return shell({ area: 's', page: 'profile', title: t('profile'), cls: 'main anim', main: [P.person(cls.name, cls.show_photos), h('div', { class: 'stack' },
      work.length ? h('section', { class: 'block col wide', 'aria-label': t('progress', s) }, h('div', { class: 'nums' }, n(t('nOfM', { n: s.done, m: s.all }), t('tasksDone')), cls.show_points && s.of > 0 && n(t('nOfM', { n: num(s.points), m: num(s.of) }), t('pointsSmall')), cls.show_grades && s.grade != null && n(num(s.grade), t('average'))), W.bar(s)) : null,
      rows.length ? section('grow', t('results'), h('div', { class: 'box', style: 'padding-top:16px', tabindex: '0', role: 'region', 'aria-label': t('results') }, table)) : null,
      h('section', { class: 'block two' }, P.language(), P.ways('w2')), P.data(leave))] });
  };
})();
