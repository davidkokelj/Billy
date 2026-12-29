// Who changed what in the schools and licences. Only the values that are different.
'use strict';
(function () {
  const { h, shell, year, money } = App.UI, t = (...a) => App.t(...a);
  const LABEL = { name: 'name', domain: 'domains', plan: 'licence', seats: 'students', teachers: 'teachers', starts_on: 'from', ends_on: 'until', price: 'price', paid_on: 'paidOn', active: 'active', note: 'invoice' }, KIND = { schools: 'school', licences: 'licence', school_domains: 'domains', teacher_codes: 'teacherCode', licence_files: 'invoiceFile' };
  const val = (k, v) => (v == null || v === '' ? '–' : k === 'active' ? t(v ? 'active' : 'off') : /_on$/.test(k) ? year(v) : k === 'price' ? money(v) : k === 'plan' ? t(App.Admin.PLAN[v]) : k === 'domain' ? '@' + v : String(v));
  const read = x => (x && x.sub ? Object.assign({}, x, { domain: '*.' + x.domain }) : x || {});
  const said = x => { const o = read(x.old), n = read(x.new), ks = Object.keys(LABEL).filter(k => (k in o || k in n) && (o[k] == null ? null : o[k]) !== (n[k] == null ? null : n[k])); return x.old && x.new ? ks.map(k => `${t(LABEL[k])}: ${val(k, o[k])} → ${val(k, n[k])}`).join(', ') : `${t(x.new ? 'added' : 'deleted')}: ${t(KIND[x.what])}${x.what === 'teacher_codes' ? '' : ' ' + ks.filter(k => ![null, undefined, ''].includes((x.new ? n : o)[k])).map(k => val(k, (x.new ? n : o)[k])).join(', ')}`; };
  App.Views['a/history'] = async () => {
    const past = await App.School.history();
    return shell({ area: 'a', page: 'history', title: t('history'), main: h('section', { class: 'block tb', 'aria-label': t('history') }, h('div', { class: 'box', tabindex: '0', role: 'region', 'aria-label': t('change') }, h('table', { style: 'min-width:660px' }, h('thead', {}, h('tr', {}, ['when', 'school', 'change', 'who'].map(k => h('th', { scope: 'col' }, t(k))))),
      h('tbody', {}, past.map(x => h('tr', {}, h('td', { class: 'nw grey' }, new Date(x.at).toLocaleString(App.lang === 'sl' ? 'sl-SI' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' })), h('td', {}, x.school), h('td', { style: 'overflow-wrap:anywhere' }, said(x)), h('td', { class: 'grey' }, x.who))))))) });
  };
})();
