// Sign in: only the ways that really work (App.SchoolConfig.signIn), then the code from the e-mail.
'use strict';
(function () {
  const { h, button, field, icon, logo, clip, busy } = App.UI, t = (...a) => App.t(...a);
  const mini = (...kids) => h('div', { class: 'mini' }, h('main', { class: 'f340' }, logo(), kids));
  App.mini = mini;
  const img = (src, w) => h('span', { class: 'wi' }, h('img', { src, alt: '', width: w, height: w }));
  const back = fn => h('button', { type: 'button', class: 'link', onclick: fn }, icon('back'), t('back'));

  App.Views.signIn = (show, done) => {
    const ways = (App.SchoolConfig && App.SchoolConfig.signIn) || [];
    const err = h('p', { class: 'err', role: 'alert' }), bad = x => { err.textContent = x; };
    const way = (kind, label, pic, fn) => { const b = h('button', { type: 'button', class: 'btn way' }, pic, label); b.addEventListener('click', () => busy(b, fn, bad)); return ways.includes(kind) ? b : null; };
    const start = () => show(h('div', { class: 'login' }, h('main', { class: 'form' }, h('div', { class: 'f340' }, logo(), h('h1', {}, t('signIn')),
      way('microsoft', t('withMicrosoft'), img('img/school/ms-symbollockup_mssymbol_19.svg', 19), () => App.School.provider('microsoft')),
      way('google', t('withGoogle'), img('img/school/google-g.png', 24), () => App.School.provider('google')),
      way('email', t('withEmail'), h('span', { class: 'wi' }, icon('mail', 22)), mail), ways.length ? null : h('p', {}, t('eNoServer')), err,
      h('a', { class: 'link', href: 'privacy.html' }, t('privacy')))), h('div', { class: 'pic' }, clip())));

    async function mail() {
      const e = h('p', { class: 'err', role: 'alert' }), m = field(t('email'), { type: 'email', autocomplete: 'email', required: true }), b = button(t('sendCode'), null, { kind: 'pri', type: 'submit' });
      const f = h('form', { class: 'f340', novalidate: true }, m.el.previousSibling, m.el, e, b);
      f.addEventListener('submit', ev => { ev.preventDefault(); e.textContent = ''; const a = m.el.value.trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)) { e.textContent = t('eMail'); m.el.focus(); return; } busy(b, async () => { await App.School.sendCode(a); code(a); }, x => { e.textContent = x; }); });
      show(mini(h('h1', {}, t('signIn')), f, back(start))); m.el.focus();
    }
    function code(a) {
      const e = h('p', { class: 'err', role: 'alert' }), c = field(t('codeFromMail'), { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, class: 'code' }), b = button(t('signIn'), null, { kind: 'pri', type: 'submit' });
      const f = h('form', { class: 'f340', novalidate: true }, c.el.previousSibling, c.el, e, b);
      f.addEventListener('submit', ev => { ev.preventDefault(); e.textContent = ''; const v = c.el.value.replace(/\D/g, ''); if (v.length !== 6) { e.textContent = t('eMailCode'); c.el.focus(); return; }
        busy(b, async () => { await App.School.verify(a, v); await done(); }, x => { e.textContent = x === t('eNet') ? x : t('eMailCode'); c.el.select(); }); });
      const again = h('button', { type: 'button', class: 'link' }, t('newCode')); again.addEventListener('click', () => busy(again, async () => { e.textContent = ''; await App.School.sendCode(a); App.UI.note(t('checkMail')); }, x => { e.textContent = x; }));
      show(mini(h('h1', {}, t('checkMail')), f, again, back(start))); c.el.focus();
    }
    start();
  };
})();
