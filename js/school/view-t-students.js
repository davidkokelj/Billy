// The table of all points: one row per student, one column per task.
'use strict';
(function () {
  const { h, icon, avatar, shell, linkBtn, button, ask, num, save } = App.UI, t = (...a) => App.t(...a);
  // Excel in Slovenia: semicolons, and a mark at the start for the letters č, š, ž. A cell that begins like a formula stays text.
  const cell = v => { let s = String(v == null ? '' : v); if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; if (typeof v === 'number' && App.lang === 'sl') s = s.replace('.', ','); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  App.Views['t/students'] = async ({ cls }) => {
    const [w, started] = await Promise.all([App.classWork(cls), App.School.started(cls.id)]), tasks = w.tasks.slice().reverse();
    const back = x => x && x.grades && !x.grades.redo, total = s => tasks.reduce((n, a) => { const x = w.of(a, s); return n + (back(x) ? Number(x.grades.points) : 0); }, 0);
    const one = (a, s) => {
      const x = w.of(a, s), name = App.taskTitle(a);
      if (back(x)) return h('a', { class: 'pt', href: App.reviewAddress(a.id, x.id), 'aria-label': `${s.name}, ${name}: ${t('nOfM', { n: num(x.grades.points), m: num(a.max_points) })}` }, num(x.grades.points));
      if (x && !x.grades) return linkBtn(t('review'), App.reviewAddress(a.id, x.id), { kind: 'pink', cls: 'small-b', aria: `${t('review')} ${s.name}, ${name}` });
      return h('span', { class: 'grey' }, t(x ? 'sentBack' : started.has(a.id + ' ' + s.id) ? 'sStarted' : 'sNew'));
    };
    const csv = () => save(`${cls.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.csv`, '\ufeff' + [[t('student'), ...tasks.map(a => App.taskTitle(a)), t('total')], ...w.students.map(s => [s.name, ...tasks.map(a => { const x = w.of(a, s); return back(x) ? Number(x.grades.points) : ''; }), total(s)])].map(r => r.map(cell).join(';')).join('\r\n') + '\r\n', 'text/csv');
    const remove = async s => { if (await ask({ title: t('removeTitle', { name: s.name }), text: t('removeText', { name: s.name }), ok: t('remove'), check: async () => { await App.School.removeStudent(cls.id, s.id); return true; } })) App.go(); };
    return shell({ area: 't', page: 'students', title: t('students'), actions: [w.students.length ? button(t('downloadPoints'), async () => csv()) : null, linkBtn(t('addStudents'), '#/t/settings', { kind: w.students.length ? '' : 'pri', icon: 'plus' })], main: w.students.length
      ? h('section', { class: 'block tb' }, h('div', { class: 'box', tabindex: '0', role: 'region', 'aria-label': t('allPoints') }, h('table', { style: `min-width:${320 + tasks.length * 144}px` },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', class: 'name' }, t('student')), tasks.map(a => h('th', { scope: 'col' }, App.taskTitle(a))), h('th', { scope: 'col' }, t('total')), h('td', { 'aria-hidden': 'true', style: 'border:0;height:auto' }))),
        h('tbody', {}, w.students.map(s => h('tr', {}, h('th', { scope: 'row', class: 'name' }, h('span', {}, avatar(s.name, 'm', w.photos[s.id]), s.name)), tasks.map(a => h('td', {}, one(a, s))), h('td', { class: 'sum' }, num(total(s))), h('td', { style: 'width:64px;padding:8px' }, h('button', { type: 'button', class: 'ib', 'aria-label': t('removeStudent', { name: s.name }), onclick: () => remove(s) }, icon('close')))))))))
      : h('section', { class: 'block grow' }, h('p', {}, t('noStudents'))) });
  };
})();
