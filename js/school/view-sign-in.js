// Sign in: only the ways that really work (App.SchoolConfig.signIn), then the code from the e-mail.
'use strict';
(function () {
  const { h, button, field, icon, logo, clip, busy } = App.UI, t = (...a) => App.t(...a);
  const mini = (...kids) => h('div', { class: 'mini' }, h('main', { class: 'f340' }, logo(), kids));
  App.mini = mini;
  const TRIAL = App.Trial = { seats: 15, days: 30 };      // what a free trial starts with; the administrator can change it for each school
  const img = (src, w) => h('span', { class: 'wi' }, h('img', { src, alt: '', width: w, height: w }));
  const back = fn => h('button', { type: 'button', class: 'link', onclick: fn }, icon('back'), t('back'));

  App.Views.signIn = (show, done, text) => {
    const ways = (App.SchoolConfig && App.SchoolConfig.signIn) || [];
    const err = h('p', { class: 'err', role: 'alert' }, text), bad = x => { err.textContent = x; };
    const way = (kind, label, pic, fn) => { const b = h('button', { type: 'button', class: ways.length > 1 ? 'btn way' : 'btn way pri' }, pic, label); b.addEventListener('click', () => busy(b, fn, bad)); return ways.includes(kind) ? b : null; };
    const leaving = () => { try { sessionStorage.setItem('robodisce.signing', '1'); } catch (e) { /* off */ } };   // so an invite link still works without a question
    const start = () => show(h('div', { class: 'login' }, h('main', { class: 'form' }, h('div', { class: 'f340' }, logo(), h('h1', {}, t('signIn')),
      way('microsoft', t('withMicrosoft'), img('img/school/ms-symbollockup_mssymbol_19.svg', 19), () => { leaving(); return App.School.provider('microsoft'); }),
      way('google', t('withGoogle'), img('img/school/google-g.png', 24), () => { leaving(); return App.School.provider('google'); }),
      way('email', t('withEmail'), h('span', { class: 'wi' }, icon('mail', 22)), mail), ways.length ? null : h('p', {}, t('eNoServer')), err,
      ways.length ? h('button', { type: 'button', class: 'link', onclick: () => App.Views.request(show, start) }, t('forSchools')) : null,
      h('a', { class: 'link', href: 'privacy.html' }, t('privacy')))), h('div', { class: 'pic' }, clip(true))));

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
