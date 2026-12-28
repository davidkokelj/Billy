// Sign in: only the ways that really work (App.SchoolConfig.signIn). E-mail and password; the first time, and after a forgotten password, a code by e-mail comes first.
'use strict';
(function () {
  const { h, button, field, icon, logo, clip, busy } = App.UI, t = (...a) => App.t(...a);
  const mini = (...kids) => h('div', { class: 'mini' }, h('main', { class: 'f340' }, logo(), kids));
  App.mini = mini;
  const TRIAL = App.Trial = { seats: 15, days: 30 };      // what a free trial starts with; the administrator can change it for each school
  const img = (src, w) => h('span', { class: 'wi' }, h('img', { src, alt: '', width: w, height: w }));
  const back = fn => h('button', { type: 'button', class: 'link', onclick: fn }, icon('back'), t('back'));

  const ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  // a new password: the server asks for 10 characters, here the easiest ones are stopped too
  App.newPassword = email => {
    const p = field(t('newPassword'), { type: 'password', autocomplete: 'new-password', maxlength: 72 }), hint = h('p', { class: 'grey', id: 'pwHint' }, t('passwordHint')), see = h('input', { type: 'checkbox', id: 'pwSee' }); p.el.setAttribute('aria-describedby', 'pwHint'); see.addEventListener('change', () => { p.el.type = see.checked ? 'text' : 'password'; });
    const who = h('input', { type: 'email', autocomplete: 'username', value: email, hidden: true, readonly: true, tabindex: '-1' });      // so the browser stores the password with the right address
    return { el: p.el, box: h('div', { class: 'f' }, who, p.box, hint, h('div', { class: 'ck' }, see, h('label', { for: 'pwSee' }, t('showPassword')))),
      value: () => { const v = p.el.value, name = email.split('@')[0].toLowerCase(), l = v.toLowerCase(); if (v.length < 10) throw App.UI.fail('eShort'); if (/^\d+$|^(.)\1+$|^(password|passwort|geslo|robodisce|armctrl|qwert[yz]\w*)\d*$/i.test(v) || (name.length > 3 && l.replace(/[\d\W_]+$/, '') === name)) throw App.UI.fail('eEasy'); return v; } };
  };
  // after the first code, and after a forgotten password
  App.Views.password = (show, email, done) => {
    const p = App.newPassword(email), e = h('p', { class: 'err', role: 'alert' }), b = button(t('save'), null, { kind: 'pri', type: 'submit' }), f = h('form', { class: 'f340', novalidate: true }, p.box, e, b);
    f.addEventListener('submit', ev => { ev.preventDefault(); e.textContent = ''; busy(b, async () => { await App.School.setPassword(p.value()); await done(); }, x => { e.textContent = x; p.el.focus(); }); });
    show(mini(h('h1', {}, t('choosePassword')), f, h('button', { type: 'button', class: 'link', onclick: () => App.signOut() }, t('signOut')))); p.el.focus();
  };

  // only the administrator: a code from an app on the phone. made = { id, totp } when the phone is new
  App.Views.second = (show, id, made, done) => {
    const e = h('p', { class: 'err', role: 'alert' }), c = field(t('phoneCode'), { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, class: 'code' }), b = button(t('next'), null, { kind: 'pri', type: 'submit' }), f = h('form', { class: 'f340', novalidate: true }, c.box, e, b);
    f.addEventListener('submit', ev => { ev.preventDefault(); e.textContent = ''; const v = c.el.value.replace(/\D/g, ''); if (v.length !== 6) { e.textContent = t('ePhone'); c.el.focus(); return; } busy(b, async () => { await App.School.phoneCode(id, v); await done(); }, x => { e.textContent = x; c.el.select(); }); });
    show(mini(h('h1', {}, t('secondStep')), made ? [h('p', {}, t('scan')), h('img', { class: 'qr', src: made.totp.qr_code, alt: '' }), h('p', { class: 'secret' }, made.totp.secret), h('p', { class: 'grey' }, t('keepKey'))] : null, f, h('button', { type: 'button', class: 'link', onclick: () => App.signOut() }, t('signOut')))); c.el.focus();
  };

  App.Views.signIn = (show, done, text) => {
    const ways = ((App.SchoolConfig && App.SchoolConfig.signIn) || []).filter(k => !App.adminPage || k === 'email');
    const err = h('p', { class: 'err', role: 'alert' }, text), bad = x => { err.textContent = x; };
    const way = (kind, label, pic, fn) => { const b = h('button', { type: 'button', class: 'btn way' }, pic, label); b.addEventListener('click', () => busy(b, fn, bad)); return ways.includes(kind) ? b : null; };
    const leaving = () => { try { sessionStorage.setItem('robodisce.signing', '1'); } catch (e) { /* off */ } };   // so an invite link still works without a question
    const start = () => show(h('div', { class: 'login' }, h('main', { class: 'form' }, h('div', { class: 'f340' }, logo(), h('h1', {}, t('signIn')),
      way('microsoft', t('withMicrosoft'), img('img/school/ms-symbollockup_mssymbol_19.svg', 19), () => { leaving(); return App.School.provider('microsoft'); }),
      way('google', t('withGoogle'), img('img/school/google-g.png', 24), () => { leaving(); return App.School.provider('google'); }),
      ways.includes('email') ? login() : null, ways.length ? null : h('p', {}, t('eNoServer')), err,
      ways.length && !App.adminPage ? h('button', { type: 'button', class: 'link', onclick: () => App.Views.request(show, start) }, t('forSchools')) : null,
      h('a', { class: 'link', href: 'privacy.html' }, t('privacy')))), h('div', { class: 'pic' }, clip(true))));

    function login() {
      const m = field(t('email'), { type: 'email', autocomplete: 'username' }), p = field(t('password'), { type: 'password', autocomplete: 'current-password' }), b = button(t('signIn'), null, { kind: 'pri', type: 'submit' });
      const f = h('form', { class: 'f340', novalidate: true }, m.box, p.box, b, button(t('firstTime'), async () => mail(t('firstTime'), m.el.value)), h('button', { type: 'button', class: 'link', onclick: () => mail(t('forgotten'), m.el.value) }, t('forgotten')));
      f.addEventListener('submit', ev => { ev.preventDefault(); err.textContent = ''; const a = m.el.value.trim().toLowerCase(); if (!ADDRESS.test(a)) { bad(t('eMail')); m.el.focus(); return; } if (!p.el.value) { bad(t('eEmpty')); p.el.focus(); return; }
        busy(b, async () => { await App.School.login(a, p.el.value); await done(); }, x => { bad(x); p.el.select(); }); });
      return f;
    }
    function mail(title, typed) {
      const e = h('p', { class: 'err', role: 'alert' }), m = field(t('email'), { type: 'email', autocomplete: 'email', required: true, value: typed }), b = button(t('sendCode'), null, { kind: 'pri', type: 'submit' });
      const f = h('form', { class: 'f340', novalidate: true }, m.el.previousSibling, m.el, e, b);
      f.addEventListener('submit', ev => { ev.preventDefault(); e.textContent = ''; const a = m.el.value.trim().toLowerCase(); if (!ADDRESS.test(a)) { e.textContent = t('eMail'); m.el.focus(); return; } busy(b, async () => { await App.School.sendCode(a); code(a); }, x => { e.textContent = x; }); });
      show(mini(h('h1', {}, title), f, back(start))); m.el.focus();
    }
    function code(a) {
      const e = h('p', { class: 'err', role: 'alert' }), c = field(t('codeFromMail'), { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, class: 'code' }), b = button(t('next'), null, { kind: 'pri', type: 'submit' });
      const f = h('form', { class: 'f340', novalidate: true }, c.el.previousSibling, c.el, e, b);
      f.addEventListener('submit', ev => { ev.preventDefault(); e.textContent = ''; const v = c.el.value.replace(/\D/g, ''); if (v.length !== 6) { e.textContent = t('eMailCode'); c.el.focus(); return; }
        busy(b, async () => { await App.School.verify(a, v); await done(true); }, x => { e.textContent = x === t('eNet') ? x : t('eMailCode'); c.el.select(); }); });
      const again = h('button', { type: 'button', class: 'link' }, t('newCode')); again.addEventListener('click', () => busy(again, async () => { e.textContent = ''; await App.School.sendCode(a); App.UI.note(t('checkMail')); }, x => { e.textContent = x; }));
      show(mini(h('h1', {}, t('checkMail')), h('p', {}, t('codeSent', { email: a })), f, again, back(start))); c.el.focus();
    }
    start();
  };

  // Free trial or licences. Works without an account; the administrator answers by e-mail.
  App.Views.request = (show, goBack, me = {}) => {
    const k = field(t('want'), { options: [['trial', t('wantTrial')], ['order', t('wantOrder')]], value: me.kind || 'trial' }), n = field(t('name'), { type: 'text', autocomplete: 'name', maxlength: 80, value: me.name }), s = field(t('school'), { type: 'text', autocomplete: 'organization', maxlength: 120, value: me.school }),
      m = field(t('schoolMail'), { type: 'email', autocomplete: 'email', maxlength: 200, value: me.email }), q = field(t('students'), { type: 'number', min: 1, max: 5000, value: me.seats || TRIAL.seats }), e = h('p', { class: 'err', role: 'alert' }), b = button(t('send'), null, { kind: 'pri', type: 'submit' });
    const about = h('p', { class: 'grey' }), tell = () => { const on = k.el.value === 'trial'; about.textContent = on ? t('trialText', TRIAL) : ''; q.box.hidden = on; }; k.el.addEventListener('change', tell); tell();
    const f = h('form', { class: 'f340', novalidate: true }, k.box, about, n.box, s.box, m.box, q.box, e, b);
    f.addEventListener('submit', ev => { ev.preventDefault(); e.textContent = ''; const stop = (x, key) => { e.textContent = t(key); x.el.focus(); }, a = m.el.value.trim().toLowerCase(), seats = k.el.value === 'trial' ? TRIAL.seats : Number(q.el.value);
      if (!n.el.value.trim()) return stop(n, 'eEmpty'); if (!s.el.value.trim()) return stop(s, 'eEmpty'); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(a)) return stop(m, 'eMail'); if (!(Number.isInteger(seats) && seats >= 1 && seats <= 5000)) return stop(q, 'eSeatsNo');
      return busy(b, async () => { await App.School.request({ kind: k.el.value, person: n.el.value.trim(), school: s.el.value.trim(), mail: a, places: seats, lang: App.lang }); show(mini(h('h1', { tabindex: '-1' }, t('sent')), h('p', { role: 'status' }, t('sentText', { email: a })), back(goBack))); }, x => { e.textContent = x; }); });
    show(mini(h('h1', {}, t('forSchools')), f, back(goBack))); (me.name ? q : k).el.focus();
  };
})();
