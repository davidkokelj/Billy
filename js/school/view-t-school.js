// The school: teachers, who teaches which class, and the accounts of the students. Only for the teacher who manages the school.
'use strict';
(function () {
  const { h, shell, button, field, fail, note, ask, toggle, icon, avatar } = App.UI, t = (...a) => App.t(...a), S = () => App.School, MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  // name and address, with buttons on the right
  const who = (name, mail, ...x) => h('li', { class: 'set wrap' }, h('span', { class: 'grow', style: 'flex-basis:200px;overflow-wrap:anywhere' }, h('b', {}, name || mail), name ? [h('br'), h('span', { class: 'grey' }, mail)] : null), x);
  const count = (n, m) => h('span', { class: 'cnt' }, m == null ? n : t('nOfM', { n, m }));
  // the same block for the school and for the administrator: o.add(mail, name), o.drop(mail), o.remove(person), o.more(person) = extra button
  App.teachersBlock = (s, o) => {
    const m = field(t('email'), { type: 'email', autocomplete: 'off', maxlength: 200, box: 'flex:1.6 1 200px' }), n = field(t('name'), { type: 'text', autocomplete: 'off', maxlength: 80, box: 'flex:1 1 140px' });
    const add = async () => { const a = m.el.value.trim().toLowerCase(); if (!MAIL.test(a)) { m.el.focus(); throw fail('eMail'); } await o.add(a, n.el.value.trim()); note(t(App.SchoolConfig.mail ? 'teacherMailed' : 'teacherAdded', { email: a }), 6000); await App.go(); };
    const gone = async x => { if (await ask({ title: t('removeTeacher', { name: x.name }), text: t('teacherGoneText'), ok: t('remove'), check: async () => { await o.remove(x.id); return true; } })) await App.go(); };
    return h('section', { class: 'block col', style: 'flex:1 1 440px', 'aria-label': t('teachers') }, h('h2', {}, t('teachers'), count(s.teachers_used, s.teacher_seats)),
      h('ul', {}, s.teachers.map(x => who(x.name, x.email, x.manages ? h('span', { class: 'role r-m' }, t('schoolAdmin')) : null, o.more && !x.manages ? o.more(x) : null, x.id === S().me.id || (x.manages && !o.more) ? null : button(t('remove'), () => gone(x), { cls: 'small-b', aria: t('removeStudent', { name: x.name }) }))),
        s.invited.map(x => who(x.name, x.email, h('span', { class: 'grey' }, t('notYet')), button(t('remove'), async () => { await o.drop(x.email); await App.go(); }, { cls: 'small-b', aria: t('removeStudent', { name: x.email }) })))),
      h('form', { class: 'fs add', novalidate: true, onsubmit: e => e.preventDefault() }, m.box, n.box, button(t('addTeacher'), add, { type: 'submit', icon: 'plus' })));
  };
  App.Views['t/school'] = async () => {
    const s = await S().schoolPeople(), names = new Map(s.teachers.map(x => [x.id, x.name]));
    const staff = async c => {
      const bad = h('p', { class: 'err', role: 'alert' });
      await ask({ title: c.name, only: true, ok: t('done'), fields: [h('div', {}, s.teachers.map(x => h('div', { class: 'set' }, h('span', { class: 'grow' }, x.name), toggle(x.name, c.teachers.includes(x.id), async on => { bad.textContent = ''; try { await S().classTeacher(c.id, x.id, on); } catch (e) { bad.textContent = App.errText(e); throw e; } })))), bad] });
      await App.refresh(); await App.go();
    };
    const drop = async x => { if (await ask({ title: t('dropTitle', { name: x.name }), text: t('removeAccountText'), ok: t('delete'), check: async () => { await S().removeAccountHere(x.id); return true; } })) await App.go(); };
    // the role goes to a colleague: this page closes for the person who had it
    const hand = async x => { if (await ask({ title: t('makeAdminTitle', { name: x.name }), text: t('handOverText'), ok: t('makeAdmin'), check: async () => { await S().handOver(x.id); return true; } })) { await App.refresh(); note(t('handedOver', { name: x.name }), 6000); await App.go(); } };
    const find = h('input', { type: 'search', 'aria-label': t('search'), placeholder: t('search'), class: 'find' }), empty = h('p', { class: 'grey', hidden: true }, t('nobody'));
    const rows = s.students.map(x => ({ key: `${x.name} ${x.email} ${x.classes.join(' ')}`.toLowerCase(), el: h('tr', {}, h('th', { scope: 'row', class: 'name' }, h('span', {}, avatar(x.name, 'm'), x.name)), h('td', { style: 'overflow-wrap:anywhere' }, x.email), h('td', { class: x.classes.length ? null : 'grey' }, x.classes.join(', ') || t('noClassYet')), h('td', { style: 'width:64px;padding:8px' }, h('button', { type: 'button', class: 'ib', 'aria-label': `${t('delete')}: ${x.name}`, onclick: () => drop(x) }, icon('close')))) }));
    find.addEventListener('input', () => { const q = find.value.trim().toLowerCase(); let n = 0; for (const r of rows) { r.el.hidden = !r.key.includes(q); if (!r.el.hidden) n++; } empty.hidden = n > 0; });
    return shell({ area: 't', page: 'school', title: s.name, main: [
      App.teachersBlock(s, { add: (m, n) => S().addTeacher(m, n), drop: m => S().dropInvite(m), remove: id => S().removeColleague(id), more: x => button(t('makeAdmin'), () => hand(x), { cls: 'small-b', aria: `${t('makeAdmin')}: ${x.name}` }) }),
      h('section', { class: 'block', style: 'flex:1 1 360px', 'aria-label': t('classes') }, h('h2', {}, t('classes')), s.classes.length ? h('ul', {}, s.classes.map(c => h('li', { class: 'set wrap' }, h('span', { class: 'grow', style: 'flex-basis:180px;overflow-wrap:anywhere' }, h('b', {}, c.name), h('br'), h('span', { class: 'grey' }, c.teachers.map(id => names.get(id)).filter(Boolean).join(', '))), button(t('teachers'), () => staff(c), { cls: 'small-b', aria: `${t('teachers')}: ${c.name}` })))) : h('p', { class: 'grey', style: 'padding-top:16px' }, t('noClasses'))),
      h('section', { class: 'block tb', 'aria-label': t('students') }, h('div', { class: 'bar' }, h('h2', {}, t('students'), count(s.used, s.seats)), h('span', { class: 'grey grow' }, s.domains.map(d => '@' + d).join(', ')), rows.length > 5 ? find : null), rows.length ? h('div', { class: 'box', tabindex: '0', role: 'region', 'aria-label': t('accounts') }, h('table', { style: 'min-width:640px' }, h('thead', {}, h('tr', {}, h('th', { scope: 'col', class: 'name' }, t('student')), h('th', { scope: 'col' }, t('email')), h('th', { scope: 'col' }, t('class')), h('td', { 'aria-hidden': 'true', style: 'border:0;height:auto' }))), h('tbody', {}, rows.map(r => r.el)))) : h('p', { class: 'grey pad' }, t('noStudents')), empty),
      s.blocked.length ? h('section', { class: 'block', style: 'flex:1 1 100%', 'aria-label': t('removedAccounts') }, h('h2', {}, t('removedAccounts')), h('ul', {}, s.blocked.map(m => who('', m, button(t('allowAgain'), async () => { await S().unblock(m); await App.go(); }, { cls: 'small-b', aria: `${t('allowAgain')}: ${m}` }))))) : null] });
  };
})();
