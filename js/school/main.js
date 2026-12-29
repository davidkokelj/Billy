// Start and router of the classroom. Checks the role before anything is drawn; the database checks again.
'use strict';
(function () {
  const S = App.School, V = App.Views, UI = App.UI, { h, note } = UI, root = document.getElementById('app'), CODE = 'robodisce.join', NEW = 'robodisce.newpass', t = (...a) => App.t(...a);
  const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* off */ } } };
  const show = el => { root.replaceChildren(el); window.scrollTo(0, 0); };
  let ready = false, run = 0;

  App.setLang = v => { App.lang = v === 'sl' ? 'sl' : 'en'; document.documentElement.lang = App.lang; App.schoolLang(App.lang); };
  App.pickClass = (area, id) => ss.set('robodisce.class.' + area, id);
  const mine = area => S.me.classes.filter(c => c.role === (area === 't' ? 'teacher' : 'student')), pick = area => { const l = mine(area), id = ss.get('robodisce.class.' + area); return l.find(c => c.id === id) || l[0] || null; };
  const teacher = () => S.me.role === 'teacher' || mine('t').length > 0;
  const homeArea = () => (App.adminPage ? 'a' : teacher() ? 't' : 's'), HOME = { a: '#/a/home', t: '#/t/home', s: '#/s/home' };
  const may = area => (area === 'a' || App.adminPage ? area === 'a' && App.adminPage && S.me.role === 'admin' : area === 't' ? teacher() || S.me.role === 'admin' : area === 's' ? mine('s').length > 0 : false);

  function problem(e, again) { console.warn(e); show(App.mini(h('p', { role: 'alert' }, App.errText(e)), UI.button(t('again'), again, { kind: 'pri' }))); }

  // draws the page of the address
  App.go = async () => {
    if (!ready) return; const my = ++run;
    const m = /^#\/([sta])\/([a-z]+)(?:\/([0-9a-f-]{36}))?$/.exec(location.hash), area = m && m[1], page = m && m[2], id = m && m[3], home = HOME[homeArea()];
    if (!m || !may(area) || !V[`${area}/${page}`] || (area === 't' && page === 'school' && !S.me.manages) || (['t/task', 'a/school'].includes(`${area}/${page}`) && !id)) { if (location.hash !== home) { location.replace(home); return; } }
    const a = m ? area : homeArea(), cls = a === 'a' ? null : pick(a);
    if (a === 's' && !cls) { join(); return; }
    if (a === 't' && !cls && !['profile', 'settings', 'school'].includes(page)) { V.firstClass(show, createClass); return; }
    try {
      const el = await V[`${a}/${page}`]({ cls, id }); if (my !== run) return;
      const before = root.firstChild && root.dataset.page; if (before !== `${a}/${page}`) { root.classList.add('enter'); setTimeout(() => root.classList.remove('enter'), 700); } show(el); root.dataset.page = `${a}/${page}`; const title = root.querySelector('h1'); document.title = `${title ? (title.querySelector('option:checked') || title).textContent : ''} – RoboDisce`;
      if (before && before !== root.dataset.page && title) title.focus({ preventScroll: true });
    } catch (e) { if (my === run) problem(e, App.go); }
  };
  async function createClass(name) { const id = await S.createClass(name); App.pickClass('t', id); await S.start(); await App.go(); }
  App.createClass = createClass;
  // what is shown after a class or role has changed
  App.refresh = async () => { await S.start(); };

  // the code of a class
  async function use(code) {
    const r = await S.join(code.trim().toUpperCase().replace(/\s+/g, '')); App.pickClass('s', r.class_id); await App.begin('s');
  }
  const join = text => V.join(show, use, text);

  // after every sign-in: account, kept code, invitations, page. area = where to go first
  App.begin = async (area, fresh) => {
    ready = false; run++; fresh = fresh || ss.get('robodisce.signing') === '1' || ss.get(NEW) === '1'; ss.set('robodisce.signing', null);
    try {
      if (!(await S.session())) { signIn(); return; }
      await S.start(); App.setLang(S.me.locale || App.lang);
      // the page of the administrator: the phone before everything else
      if (App.adminPage) {
        if (S.me.role !== 'admin') { show(App.mini(h('p', { role: 'alert' }, t('onlyAdmin')), UI.button(t('signOut'), () => App.signOut(), { kind: 'pri' }))); return; }
        const s = await S.second(); if (s.state !== 'ok') { const made = s.state === 'new' ? await S.newPhone() : null; V.second(show, made ? made.id : s.id, made, () => App.begin(area, fresh)); return; }
      }
      if (S.me.password === false || ss.get(NEW) === '1') { V.password(show, S.me.email, () => { ss.set(NEW, null); return App.begin(area, fresh); }); return; } if (!S.me.locale) S.saveProfile({ locale: App.lang }).catch(() => {});
      S.photo().then(p => { if (p && !UI.myPhoto) { UI.myPhoto = p; const a = root.querySelector('.acc .av'); if (a) a.replaceWith(UI.avatar('', '', p)); } }).catch(() => {});
      let code = ss.get(CODE), bad = null;
      // somebody who was already signed in only clicked a link: ask first, then act
      if (code && !fresh && !(await new Promise(done => V.confirmCode(show, code, done)))) { ss.set(CODE, null); code = null; }
      if (code) {
        try { App.pickClass('s', (await S.join(code)).class_id); area = 's'; ss.set(CODE, null); await S.start(); }
        catch (e) { if (App.errKey(e) === 'eNet') throw e; ss.set(CODE, null); bad = App.errText(e); }
      }
      if (S.me.invites.length && !App.adminPage) { V.invite(show, S.me.invites[0], () => App.begin('s')); return; }
      if (homeArea() === 's' && !mine('s').length && !(area === 't' && may('t'))) { join(bad); return; }
      if (bad) note(bad, 8000);
      ready = true;
      const h0 = location.hash; if (area && may(area) && !(h0.startsWith(`#/${area}/`))) location.replace(HOME[area]);
      await App.go();
    } catch (e) { if (e.refused) signIn(e.gone ? '' : App.errText(e)); else problem(e, () => App.begin(area, fresh)); }
  };
  function signIn(bad) { root.removeAttribute('data-page'); document.title = 'RoboDisce'; UI.myPhoto = null; V.signIn(show, code => { ss.set(NEW, code ? '1' : null); return App.begin(null, true); }, bad); }

  // sign out: nothing of this person stays in the browser, but unsent work is not thrown away silently
  App.leaveBrowser = async () => { const id = S.me && S.me.id; ready = false; await S.signOut(); if (id) await S.forget(id); history.replaceState(null, '', location.pathname); signIn(); };
  App.signOut = async () => { if (S.unsent() && !(await UI.ask({ title: t('unsentTitle'), text: t('unsentText'), ok: t('signOutAnyway') }))) return; await App.leaveBrowser(); };

  // the page of the administrator closes itself after 15 minutes without a touch
  if (App.adminPage) { let last = Date.now(); for (const k of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(k, () => { last = Date.now(); }, { passive: true }); setInterval(() => { if (S.me && Date.now() - last > 9e5) { last = Date.now(); document.querySelectorAll('dialog').forEach(d => d.close()); App.leaveBrowser(); } }, 15000); }

  const q = new URLSearchParams(location.search), code = (q.get('join') || '').trim().toUpperCase();
  if (q.has('join')) { if (/^[A-Z0-9-]{3,14}$/.test(code)) ss.set(CODE, code); q.delete('join'); history.replaceState(null, '', location.pathname + (q.size ? '?' + q : '') + location.hash); }
  // Google or Microsoft came back without an account: the address says why
  const why = q.get('error_description') || (q.get('error') && 'refused'), refused = () => { const e = why && App.errKey(why); return why ? (e ? App.t(e) : App.t('eAny')) : ''; };
  if (why) { for (const k of ['error', 'error_code', 'error_description']) q.delete(k); ss.set('robodisce.signing', null); history.replaceState(null, '', location.pathname + (q.size ? '?' + q : '')); }
  App.setLang(App.schoolLang() || (/^sl\b/i.test(navigator.language || '') ? 'sl' : 'en'));
  window.addEventListener('hashchange', () => App.go());
  if (App.schoolClient()) { S.onSignOut(() => { ready = false; signIn(); }); if (why) S.session().then(s => (s ? App.begin() : signIn(refused())), () => signIn(refused())); else App.begin(); } else signIn();
})();
