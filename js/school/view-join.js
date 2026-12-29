// People without a class: an invitation, the class code, and a new teacher's first class.
'use strict';
(function () {
  const { h, button, field, busy } = App.UI, t = (...a) => App.t(...a);
  const out = () => h('button', { type: 'button', class: 'link', onclick: () => App.signOut() }, t('signOut'));
  function one(title, label, attrs, ok, fn, text) {
    const e = h('p', { class: 'err', role: 'alert' }, text), i = field(label, attrs), b = button(ok, null, { kind: 'pri', type: 'submit' }), f = h('form', { class: 'f340', novalidate: true }, i.el.previousSibling, i.el, e, b);
    f.addEventListener('submit', ev => { ev.preventDefault(); e.textContent = ''; const v = i.el.value.trim(); if (!v) { e.textContent = t('eEmpty'); i.el.focus(); return; } busy(b, () => fn(v), x => { e.textContent = x; i.el.focus(); }); });
    return { el: App.mini(h('h1', {}, title), f, out()), focus: () => i.el.focus() };
  }
  App.Views.join = (show, use, text) => { const o = one(t('joinTitle'), t('classCode'), { type: 'text', placeholder: 'ABC-234', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 12, class: 'join' }, t('join'), use, text); show(o.el); o.focus(); };
  App.Views.firstClass = (show, done) => { const o = one(t('createTitle'), t('className'), { type: 'text', autocomplete: 'off', maxlength: 80 }, t('create'), done); if (App.School.me.manages) o.el.querySelector('main').append(h('a', { class: 'link', href: '#/t/school' }, t('school'))); show(o.el); o.focus(); };
  App.Views.confirmCode = (show, code, done) => show(App.mini(h('h1', {}, t('joinTitle')), h('p', { class: 'kc' }, h('b', { class: 'long' }, code)), button(t('join'), async () => done(true), { kind: 'pri' }), button(t('no'), async () => done(false))));
  // the person decides; the answer is stored on the server
  App.Views.invite = (show, inv, done) => {
    const e = h('p', { class: 'err', role: 'alert' }), bad = x => { e.textContent = x; }, go = yes => async () => { e.textContent = ''; await App.School.invite(inv.class_id, yes); await done(); };
    show(App.mini(h('h1', {}, inv.name), inv.teacher && h('p', { class: 'grey' }, inv.teacher), e, button(t('join'), go(true), { kind: 'pri', err: bad }), button(t('no'), go(false), { err: bad })));
  };
})();
