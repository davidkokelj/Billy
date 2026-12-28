// Dialogs and user levels (operator / engineer). Loaded in the simulator and in the programming window;
// all windows share the same level.
'use strict';
(function () {
  const { $ } = App, ls = App.Store.ls;

  // ---------- dialogs ----------
  let modalResolve = null;
  function modal(title, html, buttons) {
    return new Promise(res => {
      if (modalResolve) modalResolve(null);
      modalResolve = res;
      $('#mTitle').textContent = title;
      $('#mBody').innerHTML = html;
      const bb = $('#mBtns'); bb.innerHTML = '';
      buttons.forEach(b => {
        const e = document.createElement('button');
        e.textContent = b.label; if (b.pri) e.className = 'pri';
        e.addEventListener('click', async () => {
          if (e.disabled) return;
          e.disabled = true;
          try { if (b.check && !(await b.check())) return; } finally { e.disabled = false; }
          if (modalResolve === res) closeModal(b.value);
        });
        bb.appendChild(e);
      });
      $('#modal').classList.add('open');
      const first = $('#mBody input') || $('#mBtns button.pri') || $('#mBtns button');
      if (first) setTimeout(() => { first.focus(); if (first.select) first.select(); }, 30);
    });
  }
  function closeModal(v) { $('#modal').classList.remove('open'); const r = modalResolve; modalResolve = null; if (r) r(v); }
  const confirm = (title, html, okLabel = 'OK') => modal(title, /^\s*</.test(html) ? html : `<p>${html}</p>`, [{ label: 'Cancel', value: false }, { label: okLabel, value: true, pri: true }]).then(v => !!v);
  $('#modal').addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#mBtns button')) { e.preventDefault(); e.stopPropagation(); closeModal(null); }
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); const p = $('#mBtns button.pri'); if (p) p.click(); }
  });

  // ---------- user levels ----------
  let user = 'OPERATOR';
  const chan = window.BroadcastChannel ? new BroadcastChannel(App.scoped('armctrl-user')) : null;
  const isEng = () => !App.taskId && user === 'ENGINEER', stored = () => ls.get('auth', null);
  const randSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const hashPwd = (salt, p) => App.sha256(salt + ':' + p);
  const logEv = m => { const s = App.state && App.state.sim; if (s) s.log('EVENT', -1, m); };
  const selfTest = () => App.sha256('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  function apply(u) {
    if (u === user) return;
    user = u; logEv(isEng() ? 'Engineer logged in' : 'Engineer logged out (operator level)'); App.emit('user');
  }
  function setUser(u) { apply(u); if (chan) chan.postMessage({ user }); }
  if (chan) {
    chan.onmessage = e => {
      const m = e.data;
      if (!m) return;
      if (m.ask) { if (isEng()) chan.postMessage({ user }); }
      else if (m.user === 'OPERATOR' || m.user === 'ENGINEER') apply(m.user);
    };
    chan.postMessage({ ask: true }); // a window that is opened later takes over the present level
  }

  async function setPassword(title, requireOld) {
    const html = (requireOld ? '<div class="frow"><span>Current password</span><input type="password" id="pwOld"></div>'
      : '<p>Changing the robot and its programs is protected by an engineer password. None is set on this computer yet, so choose one now (at least 4 characters).</p>')
      + '<div class="frow"><span>New password</span><input type="password" id="pw1"></div><div class="frow"><span>Repeat password</span><input type="password" id="pw2"></div><div class="msg err" id="pwMsg"></div>';
    return !!(await modal(title, html, [{ label: 'Cancel', value: false }, { label: 'Save password', pri: true, value: true, check: async () => {
      const a = stored(), m = $('#pwMsg');
      if (requireOld && hashPwd(a.salt, $('#pwOld').value) !== a.hash) { m.textContent = 'The current password is wrong.'; return false; }
      const p1 = $('#pw1').value, p2 = $('#pw2').value;
      if (p1.length < 4) { m.textContent = 'The password must have at least 4 characters.'; return false; }
      if (p1 !== p2) { m.textContent = 'The passwords do not match.'; return false; }
      const salt = randSalt();
      if (!ls.set('auth', { salt, hash: hashPwd(salt, p1) })) { m.textContent = 'The password could not be stored.'; return false; }
      return true;
    } }]));
  }
  // task mode: the student may write the program; what the teacher locked stays locked, a password doesn't help
  const can = what => isEng() || !!(App.Task && App.Task.can(what));
  async function requireEng(what) {
    if (isEng() || can(what)) return true;
    if (App.taskId) { App.toast('This is fixed in this task.', 'warn'); return false; }
    if (!selfTest()) { App.toast('Password check failed on this computer. Engineer login is disabled.', 'error'); return false; }
    if (!stored()) { if (!(await setPassword('Set engineer password', false))) return false; setUser('ENGINEER'); App.toast('You are logged in as engineer.', 'ok'); return true; }
    const ok = await modal('Engineer login', '<div class="frow"><span>Password</span><input type="password" id="pwIn"></div><div class="msg err" id="pwMsg"></div>',
      [{ label: 'Cancel', value: false }, { label: 'Log in', pri: true, value: true, check: async () => {
        const a = stored();
        if (hashPwd(a.salt, $('#pwIn').value) === a.hash) return true;
        $('#pwMsg').textContent = 'Wrong password.'; $('#pwIn').select(); logEv('Failed engineer login attempt');
        return false;
      } }]);
    if (ok) setUser('ENGINEER');
    return !!ok;
  }
  const logout = () => setUser('OPERATOR');
  async function changePassword() { if ((await requireEng()) && (await setPassword('Change engineer password', true))) { App.toast('Password changed.', 'ok'); logEv('Engineer password changed'); } }

  App.Auth = { can, modal, closeModal, confirm, isEng, requireEng, logout, changePassword, selfTest };
})();
