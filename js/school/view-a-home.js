// Dashboard of the administrator: the numbers, new requests, and what needs attention.
'use strict';
(function () {
  const { h, shell, button, linkBtn, field, fail, ask, year, money, ago, icon } = App.UI, t = (...a) => App.t(...a), S = () => App.School;
  // Yes opens the school, its address, the licence and the teacher in one step; then the e-mail is ready to send.
  async function yes(r) {
    const A = App.Admin, trial = r.kind === 'trial', q = field(t('students'), { type: 'number', min: 1, max: 5000, value: r.seats, box: 'flex:1 1 120px' }), c = field(t('teachers'), { type: 'number', min: 1, max: 1000, placeholder: t('noLimit'), value: trial ? 2 : 5, box: 'flex:1 1 120px' }), u = field(t('until'), { type: 'date', value: trial ? A.plus(A.today(), 0, 0, App.Trial.days) : A.plus(A.today(), 1, 0, -1) });
    const i = trial ? null : field(t('invoice'), { type: 'text', maxlength: 500 }), e = trial ? null : field(t('price'), { type: 'number', min: 0, max: 9999999, step: '0.01', inputmode: 'decimal' });
    const ok = await ask({ title: r.known || r.school, text: `${t(trial ? 'wantTrial' : 'wantOrder')}, @${r.email.split('@')[1]}`, ok: t('approve'), fields: [h('div', { class: 'fs' }, q.box, c.box), u, e, i].filter(Boolean), check: async () => {
      const n = Number(q.el.value), k = c.el.value.trim() ? Number(c.el.value) : null; if (!(Number.isInteger(n) && n >= 1 && n <= 5000)) throw fail('eSeatsNo'); if (k != null && !(Number.isInteger(k) && k >= 1 && k <= 1000)) throw fail('eTeachersNo'); if (!u.el.value || u.el.value < A.today()) throw fail('eDate'); if (e && !e.el.checkValidity()) throw fail('ePrice');
      await S().approve({ request: r.id, l_seats: n, l_ends: u.el.value, l_note: i ? i.el.value.trim() : '', l_teachers: k, l_price: e && e.el.value.trim() ? Number(e.el.value) : null }); return { n, u: u.el.value }; } });
    if (!ok) return; const to = App.mailTo(r.email, r.locale, trial ? 'mailTrial' : 'mailOrder', 'mailText', what => ({ name: r.name, what, n: ok.n, date: year(ok.u), link: App.classroomAddress() }));
    await App.go(); if (await ask({ title: t('approved'), text: t('approvedText', { email: r.email }), ok: t('writeMail'), no: t('done') })) location.href = to;
  }
  const no = async r => { if (await ask({ title: t('declineTitle', { name: r.school }), ok: t('decline'), check: async () => { await S().decline(r.id); return true; } })) await App.go(); };
  App.classroomAddress = () => location.origin + location.pathname.replace(/admin(\.html)?$/, '');
  // a finished e-mail in the language of the reader, opened in the own mail program
  App.mailTo = (to, locale, subject, body, values) => { const lang = App.lang; App.lang = locale === 'sl' ? 'sl' : 'en'; try { const s = t(subject); return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(s)}&body=${encodeURIComponent(t(body, values(s)))}`; } finally { App.lang = lang; } };

  App.Views['a/home'] = async () => {
    const A = App.Admin, [list, asked] = await Promise.all([S().schools(), S().requests()]), sum = f => list.reduce((n, s) => n + (Number(f(s)) || 0), 0), all = list.flatMap(s => s.licences.map(l => ({ s, l }))), now = new Date().getFullYear(), open = all.filter(x => x.l.price > 0 && !x.l.paid_on);
    const active = list.filter(s => A.state(A.main(s))[0] === 'active').length, tile = (big, small, more) => h('div', { class: 'block tile' }, h('span', { class: 'grey' }, small), h('b', {}, big), more ? h('span', { class: 'grey' }, more) : null);
    const todo = []; for (const s of list) { const l = A.main(s), [k] = A.state(l), say = (n, text) => todo.push({ n, s, text });
      if (k === 'active' && A.left(l) <= 30 && !s.licences.some(x => A.state(x)[0] === 'starts')) say(1, t('endsOn', { date: year(l.ends_on) })); else if (k === 'ended') say(3, t('endedOn', { date: year(l.ends_on) }));
      if (s.seats && s.used >= s.seats) say(0, t('allTaken', { n: s.used, m: s.seats })); if (k === 'active' && !s.teachers.length && !s.invited.length) say(2, t('noTeacher')); }
    for (const x of open) todo.push({ n: 2, s: x.s, text: `${t('unpaid')}: ${money(x.l.price)}${x.l.note ? ', ' + x.l.note : ''}` }); todo.sort((a, b) => a.n - b.n);
    const inbox = asked.length ? h('section', { class: 'block t1', style: 'flex:1 1 100%', 'aria-label': t('requests') }, h('h2', {}, t('requests'), h('span', { class: 'cnt' }, asked.length)), h('ul', {}, asked.map((r, i) => h('li', { class: 'set wrap' }, h('span', { class: 'grow', style: 'flex-basis:220px;overflow-wrap:anywhere' }, h('b', {}, r.school), h('br'), h('span', { class: 'grey' }, `${r.name}, ${r.email}`)), h('span', { class: 'nw' }, `${t(r.kind === 'trial' ? 'wantTrial' : 'wantOrder')}, ${r.seats}`), h('span', { class: 'grey nw' }, ago(r.created_at)),
      h('div', { class: 'bs2' }, button(t('approve'), () => yes(r), { kind: i ? '' : 'pri', cls: 'small-b', aria: `${t('approve')}: ${r.school}` }), button(t('decline'), () => no(r), { cls: 'small-b', aria: `${t('decline')}: ${r.school}` })))))) : null;
    return shell({ area: 'a', page: 'home', title: t('dashboard'), cls: 'main anim', actions: button(t('newSchool'), A.newSchool, { kind: asked.length ? '' : 'pri', icon: 'plus' }), main: [inbox, h('div', { class: 'tiles' },
      tile(list.length, t('schools'), t('activeN', { n: active })), tile(sum(s => s.used), t('students'), t('ofPlaces', { n: sum(s => s.seats) })), tile(sum(s => s.teachers.length), t('teachers')), tile(sum(s => s.classes), t('classes')), tile(sum(s => s.handed_in), t('handedIn'), t('last30')),
      tile(money(all.filter(x => x.l.paid_on && x.l.paid_on.startsWith(String(now))).reduce((n, x) => n + Number(x.l.price || 0), 0)), t('paidYear', { year: now }), `${t('unpaid')}: ${money(open.reduce((n, x) => n + Number(x.l.price), 0))}`)),
      h('section', { class: 'block', style: 'flex:1 1 100%', 'aria-label': t('attention') }, h('h2', {}, t('attention')), todo.length ? h('ul', {}, todo.slice(0, 50).map(x => h('li', { class: 'set wrap' }, icon('clock'), h('span', { class: 'grow', style: 'flex-basis:200px;overflow-wrap:anywhere' }, h('b', {}, x.s.name), h('br'), h('span', { class: 'grey' }, x.text)), linkBtn(t('open'), `#/a/school/${x.s.id}`, { cls: 'small-b', aria: `${t('open')}: ${x.s.name}` })))) : h('p', { class: 'grey', style: 'padding-top:16px' }, t('allGood')))] });
  };
})();
