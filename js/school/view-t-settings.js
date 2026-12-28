// Settings of a class: how students come in, what they see, and the classes themselves.
'use strict';
(function () {
  const { h, shell, button, field, fail, note, ask, toggle, section, classTitle, copy } = App.UI, t = (...a) => App.t(...a), S = () => App.School;
  const row = (label, ...x) => h('div', { class: 'set' }, h('span', { class: 'grow', style: 'font-weight:500;overflow-wrap:anywhere' }, label), x);
  App.Views['t/settings'] = async ({ cls }) => {
    const [all, ids] = await Promise.all([S().classes(), S().teaching()]), my = all.filter(c => ids.includes(c.id)), k = cls && my.find(c => c.id === cls.id), old = my.filter(c => c.archived), out = [];
    const again = async () => { await App.refresh(); await App.go(); };
    if (k) {
      const [blocked, open] = await Promise.all([S().blocked(k.id), S().openInvites(k.id)]), link = `${location.origin}${location.pathname}?join=${k.join_code}`;
      const mails = field(t('orMails'), { rows: 4, placeholder: t('perLine') });
      const add = async () => { const l = mails.el.value.split(/[\s,;]+/).filter(Boolean); if (!l.length) throw fail('eMail'); const n = await S().addEmails(k.id, l); mails.el.value = ''; note(t('mailsAdded', { n })); App.go(); };
      const replace = async () => { if (await ask({ title: t('newCodeTitle'), text: t('newCodeText'), ok: t('replace'), check: async () => { await S().replaceCode(k.id); return true; } })) App.go(); };
      const see = (label, key) => row(label, toggle(label, k[key], async on => { await S().saveClass(k.id, { [key]: on }); cls[key] = on; }));
      out.push(App.blockedLine(blocked),
        section('col', t('addStudents'), h('div', { class: 'kc' }, h('span', { class: 'grey' }, t('classCode')), h('b', {}, k.join_code)), button(t('copyInvite'), () => copy(link), { icon: 'copy' }), button(t('newCodeBtn'), replace),
          h('div', { style: 'padding-top:10px' }, mails.box), open ? h('p', { class: 'grey' }, t('invitedOpen', { n: open })) : null, button(t('add'), add, { kind: 'pri', cls: 'start' })),
        section('', t('see'), h('div', { style: 'height:14px' }), see(t('points'), 'show_points'), see(t('grades'), 'show_grades'), see(t('tests'), 'show_tests'), see(t('photos'), 'show_photos')),
        section('col', t('others'), button(t('copyLink'), () => copy(link), { icon: 'copy', cls: 'start' })));
    }
    const others = k ? out.pop() : null, column = [others];
    const nu = async () => { const n = field(t('className'), { type: 'text', maxlength: 80 }); await ask({ title: t('newClass'), ok: t('create'), fields: [n], check: async () => { const x = n.el.value.trim(); if (!x) throw fail('eEmpty'); await App.createClass(x); return true; } }); };
    const act = (c, title, text, ok, fn) => async () => { if (await ask({ title: t(title, { name: c.name }), text: t(text), ok: t(ok), check: async () => { await fn(); return true; } })) await again(); };
    column.push(section('grow', t('classes'), h('div', { style: 'height:14px' }), my.filter(c => !c.archived).map(c => row(c.name, button(t('archive'), act(c, 'archiveTitle', 'archiveText', 'archive', () => S().saveClass(c.id, { archived: true })), { cls: 'small-b', aria: `${t('archive')}: ${c.name}` }))),
      old.map(c => h('div', { class: 'set', style: 'flex-wrap:wrap;padding:8px 0;gap:8px 16px' }, h('span', { class: 'grow', style: 'flex-basis:100%' }, h('b', {}, c.name), h('span', { class: 'grey' }, ` · ${t('archived')}`)), button(t('openAgain'), act(c, 'openTitle', 'openText', 'openAgain', () => S().saveClass(c.id, { archived: false })), { cls: 'small-b', aria: `${t('openAgain')}: ${c.name}` }), button(t('delete'), act(c, 'deleteClass', 'deleteClassText', 'delete', () => S().deleteClass(c.id)), { cls: 'small-b', aria: `${t('delete')}: ${c.name}` }))),
      h('div', { style: 'padding-top:14px;border-top:1px solid var(--line)' }, button(t('newClass'), nu, { icon: 'plus' }))));
    out.push(h('div', { class: 'stack' }, column));
    return shell({ area: 't', page: 'settings', title: k && my.filter(c => !c.archived).length > 1 ? classTitle('t', cls) : t('settings'), cls: 'main sets', main: out });
  };
})();
