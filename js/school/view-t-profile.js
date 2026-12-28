// Profile of a teacher.
'use strict';
(function () {
  const { h, shell } = App.UI, t = (...a) => App.t(...a), P = App.Profile;
  App.staffProfile = (area, line) => shell({ area, page: 'profile', title: t('profile'), main: [P.person(line, true), h('div', { class: 'stack' }, h('section', { class: 'block two grow' }, P.language(), P.ways('w2')), P.data())] });
  App.Views['t/profile'] = async () => App.staffProfile('t', t('teacher'));
})();
