// Parts of the profile that are the same for everybody. The pages of the roles put them together.
'use strict';
(function () {
  const { h, button, field, icon, ask, fail, avatar, toggle, note } = App.UI, t = (...a) => App.t(...a), S = () => App.School;

  // 256 x 256 JPEG under 60 kB, drawn new: this also removes the place and the camera from the file
  async function small(file) {
    let b; try { b = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { throw fail('ePhoto'); }
    const c = document.createElement('canvas'), n = Math.min(b.width, b.height); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); g.drawImage(b, (b.width - n) / 2, (b.height - n) / 2, n, n, 0, 0, 256, 256); b.close();
    for (const q of [0.85, 0.7, 0.5, 0.3]) { const u = c.toDataURL('image/jpeg', q); if (u.length < 80000) return u; } throw fail('ePhoto');
  }
  // photos: false = the class turned photos off
  function person(line, photos) {
    const me = S().me, pic = App.UI.myPhoto, f = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const put = async d => { await S().savePhoto(d); App.UI.myPhoto = d; App.go(); };
    const pick = button(t(pic ? 'changePhoto' : 'addPhoto'), () => f.click()); f.addEventListener('change', () => { if (f.files[0]) App.UI.busy(pick, async () => put(await small(f.files[0]))); });
    return h('section', { class: 'block who-b', 'aria-label': t('profile') }, avatar(me.name, 'l', pic), h('h2', {}, me.name), h('p', { class: 'grey' }, line),
      h('div', { class: 'bs' }, photos !== false && [pick, f], pic && button(t('removePhoto'), () => put(null)), button(t('name'), rename, { icon: 'edit' })),
      h('button', { type: 'button', class: 'link out', onclick: () => App.signOut() }, t('signOut')));
  }
  async function rename() {
    const n = field(t('name'), { type: 'text', maxlength: 80, value: S().me.name });
    if (await ask({ title: t('name'), ok: t('save'), fields: [n], check: async () => { const v = n.el.value.trim(); if (!v) throw fail('eEmpty'); await S().saveProfile({ name: v }); return true; } })) App.go();
  }
  function language() {
    const f = field(t('language'), { options: [['en', 'English'], ['sl', 'Slovenščina']], value: App.lang });
    f.el.addEventListener('change', () => App.UI.busy(f.el, async () => { const v = f.el.value; await S().saveProfile({ locale: v }); App.setLang(v); App.go(); }));
    return h('div', {}, h('h2', { style: 'padding-bottom:16px' }, f.box.firstChild), f.el, App.adminPage ? null : h('div', { class: 'stay' }, h('span', { class: 'grow', style: 'font-weight:500' }, t('stay')), toggle(t('stay'), App.schoolStay(), async v => { App.schoolStay(v); })));
  }
  // a code by e-mail first: somebody at an open computer can't take the account
  async function change() {
    const a = S().me.email; let known = false; await S().sendCode(a);
    const c = field(t('codeFromMail'), { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, class: 'code' }), p = App.newPassword(a);
    if (await ask({ title: t('changePassword'), text: t('codeSent', { email: a }), ok: t('save'), fields: [c, p], check: async () => { const v = p.value(), k = c.el.value.replace(/\D/g, ''); if (!known) { if (k.length !== 6) throw fail('eMailCode'); try { await S().verify(a, k); } catch (e) { throw App.errKey(e) === 'eNet' ? e : fail('eMailCode'); } known = true; } await S().setPassword(v); return true; } })) note(t('saved'));
  }
  function ways(cls) {
    const ul = h('ul', { class: 'ways' }), P = { microsoft: ['Microsoft', h('img', { src: 'img/school/ms-symbollockup_mssymbol_19.svg', alt: '', width: 19 })], google: ['Google', h('img', { src: 'img/school/google-g.png', alt: '', width: 24 })], email: [t('email'), icon('mail', 22)] };
    S().ways().then(have => ul.append(...['microsoft', 'google', 'email'].filter(k => have.includes(k) || (k !== 'email' && App.SchoolConfig.signIn.includes(k))).map(k => h('li', {}, h('span', { class: 'wi' }, P[k][1]), h('span', { class: 'grow', style: 'font-weight:500' }, P[k][0]),
      k === 'email' && have.includes(k) ? button(t('changePassword'), change, { cls: 'small-b' }) : null, have.includes(k) ? h('span', { class: 'st', style: 'font-weight:600' }, icon('check'), t('connected')) : button(t('connect'), () => S().connect(k), { cls: 'small-b', aria: `${t('connect')}: ${P[k][0]}` }))))).catch(e => note(App.errText(e)));
    return h('div', { class: cls }, h('h2', {}, t('signInWays')), ul);
  }
  const data = extra => h('section', { class: 'block col', 'aria-label': t('myData') }, h('h2', {}, t('myData')), h('div', { class: 'acts' }, button(t('download'), async () => App.UI.save('robodisce.json', JSON.stringify(await S().exportMe(), null, 2), 'application/json')), extra, button(t('deleteMe'), remove, { kind: 'quiet' })), h('a', { class: 'link', href: 'privacy.html' }, t('privacy')));
  async function remove() {
    const word = t('deleteWord'), w = field(word, { type: 'text', autocomplete: 'off' });
    const ok = await ask({ title: t('deleteTitle'), text: t('deleteText', { word }), ok: t('delete'), fields: [w], check: async () => { if (w.el.value.trim().toUpperCase() !== word) throw fail('eWord', { word }); await S().deleteMe(); return true; } });
    if (ok) await App.leaveBrowser();
  }
  App.Profile = { person, language, ways, data };
})();
