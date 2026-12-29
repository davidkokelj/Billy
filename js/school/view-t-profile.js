// Profile of a teacher.
'use strict';
(function () {
  const { h, shell } = App.UI, t = (...a) => App.t(...a), P = App.Profile;
  // how long the licence runs; ordering is one click, so nobody has to look for a contact
  function licence(l) {
    const { button, year } = App.UI, me = App.School.me, order = () => App.Views.request(el => document.getElementById('app').replaceChildren(el), () => App.go(), { kind: 'order', name: me.name, email: me.email, school: l.school, seats: Math.max(l.seats, l.used, 1) });
    return h('section', { class: 'block', 'aria-label': t('licence') }, h('h2', {}, t('licence')), h('p', { style: 'padding:8px 0' }, l.plan ? `${t(l.plan === 'trial' ? 'planTrial' : 'planShort')}, ${l.valid ? t('untilDate', { date: year(l.ends_on) }) : t('ended')}` : t('none')), h('p', { class: 'grey', style: 'padding-bottom:16px' }, `${t('students')}: ${t('nOfM', { n: l.used, m: l.seats })}`, h('br'), `${t('teachers')}: ${l.teacher_seats == null ? l.teachers_used : t('nOfM', { n: l.teachers_used, m: l.teacher_seats })}`), button(t('orderBtn'), async () => order()));
  }
  App.staffProfile = (area, line, l) => shell({ area, page: 'profile', title: t('profile'), main: [P.person(line, true), h('div', { class: 'stack' }, h('section', { class: 'block two grow' }, P.language(), P.ways('w2')), l && licence(l), P.data())] });
  App.Views['t/profile'] = async () => App.staffProfile('t', t(App.School.me.manages ? 'schoolAdmin' : 'teacher'), await App.School.licence());
})();
