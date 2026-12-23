// Application shell: dialogs, user levels, ribbon, windows (left / right / bottom), selection, shortcuts.
'use strict';
(function () {
  const { $, $$, esc, icon } = App, ls = App.Store.ls;
  const st = () => App.state, sim = () => App.state.sim, viewer = () => App.state.viewer, open = () => !!App.state.project;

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
        e.addEventListener('click', async () => { if (b.check && !(await b.check())) return; closeModal(b.value); });
        bb.appendChild(e);
      });
      $('#modal').classList.add('open');
      const first = $('#mBody input') || $('#mBtns button.pri') || $('#mBtns button');
      if (first) setTimeout(() => { first.focus(); if (first.select) first.select(); }, 30);
    });
  }
  function closeModal(v) { $('#modal').classList.remove('open'); const r = modalResolve; modalResolve = null; if (r) r(v); }
  const confirm = (title, html, okLabel = 'OK') => modal(title, /^\s*</.test(html) ? html : `<p>${html}</p>`, [{ label: 'Cancel', value: false }, { label: okLabel, value: true, pri: true }]).then(v => !!v);
  const info = (title, html) => modal(title, html, [{ label: 'Close', value: true, pri: true }]);

  // ---------- user levels ----------
  let user = 'OPERATOR';
  const isEng = () => user === 'ENGINEER', auth = () => ls.get('auth', null);
  const randSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const hashPwd = (salt, p) => App.sha256(salt + ':' + p);
  const logEv = m => { const s = sim(); if (s) s.log('EVENT', -1, m); };
  function setUser(u) { user = u; logEv(isEng() ? 'Engineer logged in' : 'Engineer logged out (operator level)'); App.emit('user'); }
  async function setPassword(title, requireOld) {
    const html = (requireOld ? '<div class="frow"><span>Current password</span><input type="password" id="pwOld"></div>'
      : '<p>Changing the robot and its program is protected by an engineer password. None is set on this computer yet, so choose one now (at least 4 characters).</p>')
      + '<div class="frow"><span>New password</span><input type="password" id="pw1"></div><div class="frow"><span>Repeat password</span><input type="password" id="pw2"></div><div class="msg err" id="pwMsg"></div>';
    return !!(await modal(title, html, [{ label: 'Cancel', value: false }, { label: 'Save password', pri: true, value: true, check: async () => {
      const a = auth(), m = $('#pwMsg');
      if (requireOld && hashPwd(a.salt, $('#pwOld').value) !== a.hash) { m.textContent = 'The current password is wrong.'; return false; }
      const p1 = $('#pw1').value, p2 = $('#pw2').value;
      if (p1.length < 4) { m.textContent = 'The password must have at least 4 characters.'; return false; }
      if (p1 !== p2) { m.textContent = 'The passwords do not match.'; return false; }
      const salt = randSalt();
      if (!ls.set('auth', { salt, hash: hashPwd(salt, p1) })) { m.textContent = 'The password could not be stored.'; return false; }
      return true;
    } }]));
  }
  async function requireEng() {
    if (isEng()) return true;
    if (!App.selfTest()) { App.toast('Password check failed on this computer. Engineer login is disabled.', 'error'); return false; }
    if (!auth()) { if (!(await setPassword('Set engineer password', false))) return false; setUser('ENGINEER'); App.toast('You are logged in as engineer.', 'ok'); return true; }
    const ok = await modal('Engineer login', '<div class="frow"><span>Password</span><input type="password" id="pwIn"></div><div class="msg err" id="pwMsg"></div>',
      [{ label: 'Cancel', value: false }, { label: 'Log in', pri: true, value: true, check: async () => {
        const a = auth();
        if (hashPwd(a.salt, $('#pwIn').value) === a.hash) return true;
        $('#pwMsg').textContent = 'Wrong password.'; $('#pwIn').select(); logEv('Failed engineer login attempt');
        return false;
      } }]);
    if (ok) setUser('ENGINEER');
    return !!ok;
  }
  async function changePassword() { if ((await requireEng()) && (await setPassword('Change engineer password', true))) { App.toast('Password changed.', 'ok'); logEv('Engineer password changed'); } }

  // ---------- selection ----------
  function select(sel) {
    if (!open() || !(sel >= -1 && sel <= 6)) return;
    if (st().sel === sel) { App.emit('select', sel); return; }
    st().sel = sel; viewer().setSelected(sel);
    App.emit('select', sel);
  }

  // ---------- windows ----------
  const WIN = {
    left: { title: 'Model', tabs: [['tree', 'Model tree', 'tree'], ['run', 'Simulation run', 'run']], size: 320, min: 240, w: 330, h: 620 },
    right: { title: 'Simulation control', tabs: [['control', 'Simulation control', 'play']], size: 380, min: 300, w: 400, h: 680 },
    bottom: { title: 'Analysis', tabs: [['trend', 'Trend', 'chart'], ['step', 'Step response', 'stepresp'], ['digital', 'Digital values', 'table'], ['alarms', 'Alarms & events', 'alarm']], size: 250, min: 140, w: 760, h: 320 },
  };
  const lay = {}; // id -> { shown, floating, tab, size, x, y, w, h }
  const floatX = id => (id === 'right' ? innerWidth - WIN.right.w - 40 : id === 'left' ? 40 : 380);
  const wEl = id => $('#w-' + id);
  let zTop = 30, saveT = 0;
  function initWindows() {
    const saved = ls.get('layout1', {}) || {};
    Object.entries(WIN).forEach(([id, d]) => {
      const s = saved[id] || {}, num = (v, def) => (Number.isFinite(v) ? v : def);
      lay[id] = { shown: s.shown != null ? !!s.shown : id !== 'bottom' && !(innerWidth < 1000 && id === 'left'), floating: !!s.floating, tab: d.tabs.some(t => t[0] === s.tab) ? s.tab : d.tabs[0][0],
        size: num(s.size, d.size), x: num(s.x, floatX(id)), y: num(s.y, 160), w: num(s.w, d.w), h: num(s.h, d.h) };
      const el = wEl(id), head = document.createElement('div');
      head.className = 'whead';
      head.innerHTML = `<div class="wtabs">${d.tabs.map(t => `<button class="wtab" data-tab="${t[0]}">${icon(t[2])}<span>${esc(t[1])}</span></button>`).join('')}</div>
        <button class="wb" data-w="float" title="Float / dock">${icon('float')}</button><button class="wb" data-w="hide" title="Hide">${icon('hide')}</button>`;
      el.prepend(head);
      head.addEventListener('click', e => {
        const t = e.target.closest('[data-tab]'), b = e.target.closest('[data-w]');
        if (t) { lay[id].tab = t.dataset.tab; layout(); }
        else if (b) { if (b.dataset.w === 'hide') lay[id].shown = false; else lay[id].floating = !lay[id].floating; layout(); }
      });
      head.addEventListener('pointerdown', e => {
        const L = lay[id];
        if (!L.floating || e.button !== 0 || e.target.closest('button')) return;
        const ox = e.clientX - L.x, oy = e.clientY - L.y;
        drag(head, e, ev => { L.x = ev.clientX - ox; L.y = ev.clientY - oy; place(id); });
      });
      el.addEventListener('pointerdown', () => { if (lay[id].floating) el.style.zIndex = ++zTop; }, true);
      new ResizeObserver(() => {
        const L = lay[id], r = el.getBoundingClientRect();
        if (L.floating && L.shown && r.width && (Math.abs(r.width - L.w) > 1 || Math.abs(r.height - L.h) > 1)) { L.w = r.width; L.h = r.height; saveLayout(); }
        App.emit('resize');
      }).observe(el);
      const rail = $('#r-' + id);
      rail.innerHTML = d.tabs.map(t => `<button data-tab="${t[0]}" title="Show ${esc(t[1])}">${icon(t[2])}<span>${esc(t[1])}</span></button>`).join('');
      rail.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) openWindow(id, t.dataset.tab); });
      const sp = $('#s-' + id);
      sp.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        const r = el.getBoundingClientRect(), L = lay[id];
        drag(sp, e, ev => { L.size = id === 'left' ? ev.clientX - r.left : id === 'right' ? r.right - ev.clientX : r.bottom - ev.clientY; layout(); });
      });
      sp.addEventListener('dblclick', () => { lay[id].size = d.size; layout(); });
    });
    window.addEventListener('resize', layout);
    layout();
  }
  function drag(el, e, move) {
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ }
    document.body.classList.add('dragging');
    const up = () => { ['pointerup', 'pointercancel'].forEach(n => el.removeEventListener(n, up)); el.removeEventListener('pointermove', move); document.body.classList.remove('dragging'); saveLayout(); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function place(id) {
    const L = lay[id], s = wEl(id).style;
    L.w = App.clamp(L.w, 260, innerWidth - 20); L.h = App.clamp(L.h, 160, innerHeight - 20);
    L.x = App.clamp(L.x, 80 - L.w, innerWidth - 80); L.y = App.clamp(L.y, 0, innerHeight - 40);
    Object.assign(s, { left: L.x + 'px', top: L.y + 'px', width: L.w + 'px', height: L.h + 'px' });
  }
  function layout() {
    const m = $('#main').getBoundingClientRect(), side = id => (lay[id].shown && !lay[id].floating ? lay[id].size : 0);
    Object.entries(WIN).forEach(([id, d]) => {
      const L = lay[id], el = wEl(id), docked = L.shown && !L.floating;
      // the 3D view always keeps some room
      const room = id === 'bottom' ? m.height - 140 : m.width - 220 - side(id === 'left' ? 'right' : 'left');
      if (m.width) L.size = Math.round(App.clamp(L.size, d.min, Math.max(d.min, room)));
      el.hidden = !L.shown; el.classList.toggle('floating', L.floating);
      $('#s-' + id).hidden = !docked; $('#r-' + id).hidden = L.shown;
      if (L.floating) place(id);
      else { el.removeAttribute('style'); el.style[id === 'bottom' ? 'height' : 'width'] = L.size + 'px'; }
      const fb = $('[data-w=float]', el); fb.innerHTML = icon(L.floating ? (id === 'bottom' ? 'bottom' : id === 'left' ? 'left' : 'dock') : 'float'); fb.title = L.floating ? 'Dock this window' : 'Float this window';
      $$('.wtab', el).forEach(b => b.classList.toggle('on', b.dataset.tab === L.tab));
      $$('.wpane', el).forEach(p => { p.hidden = p.dataset.pane !== L.tab; });
    });
    saveLayout(); App.emit('resize'); refreshRibbon();
  }
  function saveLayout() { clearTimeout(saveT); saveT = setTimeout(() => ls.set('layout1', lay), 300); }
  function openWindow(id, tab) { const L = lay[id]; if (!L) return; L.shown = true; if (tab) L.tab = tab; if (L.floating) wEl(id).style.zIndex = ++zTop; layout(); if (L.floating) wEl(id).style.zIndex = zTop; }
  const toggleWindow = id => { lay[id].shown = !lay[id].shown; layout(); };
  const tabVisible = (id, tab) => open() && lay[id].shown && lay[id].tab === tab;
  function resetLayout() { Object.entries(WIN).forEach(([id, d]) => { lay[id] = { shown: id !== 'bottom', floating: false, tab: d.tabs[0][0], size: d.size, x: floatX(id), y: 160, w: d.w, h: d.h }; }); layout(); }

  // ---------- ribbon ----------
  function display(key) { const c = viewer().dd.querySelector(`input[data-k="${key}"]`); if (c) { c.checked = !c.checked; c.dispatchEvent(new Event('change')); } refreshRibbon(); }
  const C = () => App.Control, r = () => App.Control.runner, S = () => App.Session;
  const winBtn = (id, label, ic) => ({ id: 'w' + id, label, ic, act: () => toggleWindow(id), on: () => lay[id] && lay[id].shown });
  const TABS = [
    { id: 'sim', label: 'Simulation', groups: [
      { label: 'Run', items: [
        { id: 'start', label: () => (sim() && sim().running ? 'Stop' : 'Start'), ic: () => (sim() && sim().running ? 'stop' : 'play'), big: true, tip: 'Start (F5) / stop (Shift+F5) the simulation', act: () => C().startStop(), en: () => sim() && !sim().estop },
        { id: 'reset', label: 'Reset', ic: 'reset', big: true, tip: 'Move all axes to the home position and clear the recording', act: () => C().reset(), en: () => sim() && !sim().estop } ] },
      { label: 'Program', items: [
        { id: 'prun', label: 'Run program', ic: 'run', big: true, tip: 'Run the robot program (F9)', act: () => C().run(), en: () => sim() && r().state !== 'run' },
        { id: 'pstep', label: 'Step', ic: 'step', act: () => C().step(), en: () => sim() && (!r().active() || r().state === 'hold') },
        { id: 'phold', label: 'Hold', ic: 'pause', act: () => C().hold(), en: () => sim() && r().state === 'run' },
        { id: 'pstop', label: 'Stop', ic: 'stop', act: () => C().stop(), en: () => sim() && r().active() } ] },
      { label: 'Project', items: [
        { id: 'save', label: 'Save', ic: 'save', tip: 'Save the simulation (Ctrl+S)', act: () => S().save() },
        { id: 'saveas', label: 'Save as', ic: 'saveas', act: () => S().saveAs() },
        { id: 'new', label: 'New', ic: 'new', tip: 'New simulation (Ctrl+N)', act: () => App.Start.show('new') } ] },
      { label: 'Safety', items: [
        { id: 'ack', label: 'Acknowledge', ic: 'check', tip: 'Acknowledge all alarms', act: () => sim().ackAll(), en: () => sim() && sim().alarms.some(a => !a.acked) },
        { id: 'alm', label: 'Alarms', ic: 'alarm', act: () => openWindow('bottom', 'alarms') } ] } ] },
    { id: 'view', label: 'View', groups: [
      { label: 'Windows', items: [
        winBtn('left', 'Model tree', 'left'), winBtn('right', 'Simulation control', 'dock'), winBtn('bottom', 'Analysis', 'bottom'),
        { id: 'only3d', label: '3D view only', ic: 'cube', act: () => { const any = Object.values(lay).some(L => L.shown); Object.values(lay).forEach(L => { L.shown = !any; }); layout(); }, on: () => Object.values(lay).every(L => !L.shown) },
        { id: 'rlay', label: 'Reset layout', ic: 'reset', act: resetLayout } ] },
      { label: 'Camera', items: [['iso', 'Isometric'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top']].map(([v, l]) => ({ id: 'v' + v, label: l, ic: 'cube', act: () => viewer().view(v) }))
        .concat([{ id: 'fit', label: 'Zoom to fit', ic: 'fit', tip: 'Fit the robot (F6)', act: () => viewer().fit() }]) },
      { label: 'Show', items: [['grid', 'Floor grid', 'grid'], ['reach', 'Reach', 'run'], ['shadow', 'Shadow', 'base'], ['labels', 'Joint labels', 'teach']].map(([k, l, ic]) => ({ id: 'd' + k, label: l, ic, act: () => display(k), on: () => viewer() && viewer().disp[k] }))
        .concat([{ id: 'dhud', label: 'Position readout', ic: 'table', act: () => { $('#hud').hidden = !$('#hud').hidden; ls.set('hud', !$('#hud').hidden); refreshRibbon(); }, on: () => !$('#hud').hidden }]) },
      { label: 'Environment', items: [['studio', 'Studio'], ['workshop', 'Workshop'], ['dark', 'Dark']].map(([k, l]) => ({ id: 'e' + k, label: l, ic: 'home', act: () => { st().project.env = k; S().applyEnv(); App.emit('changed'); refreshRibbon(); }, on: () => st().project && st().project.env === k })) } ] },
    { id: 'an', label: 'Analysis', groups: [
      { label: 'Results', items: WIN.bottom.tabs.map(([id, l, ic]) => ({ id: 'a' + id, label: l, ic, big: true, act: () => openWindow('bottom', id), on: () => lay.bottom && tabVisible('bottom', id) })) },
      { label: 'Export', items: [
        { id: 'xcsv', label: 'Trend data (CSV)', ic: 'export', act: () => App.Analysis.exportTrend() },
        { id: 'xlog', label: 'Event log (CSV)', ic: 'export', act: () => App.Analysis.exportLog() } ] },
      { label: 'Motion', items: [{ id: 'rep', label: 'Replay & tool path', ic: 'replay', big: true, act: () => openWindow('left', 'run') }] } ] },
    { id: 'tools', label: 'Tools', groups: [
      { label: 'User', items: [
        { id: 'login', label: () => (isEng() ? 'Log out' : 'Engineer login'), ic: () => (isEng() ? 'user' : 'lock'), big: true, act: () => (isEng() ? setUser('OPERATOR') : requireEng()) },
        { id: 'pwd', label: 'Change password', ic: 'key', act: changePassword } ] },
      { label: 'Program files', items: [
        { id: 'pnew', label: 'New program', ic: 'new', act: () => C().newProgram() },
        { id: 'popen', label: 'Open program', ic: 'open', act: () => C().openProgram() },
        { id: 'psave', label: 'Save program', ic: 'save', act: () => C().saveProgram() } ] },
      { label: 'Diagnostics', items: [{ id: 'self', label: 'Self-test', ic: 'check', big: true, act: runSelfTest }] } ] },
    { id: 'help', label: 'Help', groups: [{ label: 'Help', items: [
      { id: 'keys', label: 'Shortcuts', ic: 'help', big: true, act: shortcutsHelp }, { id: 'about', label: 'About', ic: 'info', big: true, act: about } ] }] },
  ];
  const ITEMS = {}; let rtab = 'sim';
  const val = v => (typeof v === 'function' ? v() : v);
  function initRibbon() {
    TABS.forEach(t => t.groups.forEach(g => g.items.forEach(i => { ITEMS[i.id] = i; })));
    $('#rtabs').innerHTML = '<button class="rfile" id="bFile" title="Start screen, open, save">File</button>' + TABS.map(t => `<button class="rtab" data-t="${t.id}">${t.label}</button>`).join('');
    $('#ribbon').innerHTML = TABS.map(t => `<div class="rpage" data-t="${t.id}">${t.groups.map(g => `<div class="rgrp"><div class="ritems">${g.items.map(i =>
      `<button class="rbtn ${i.big ? 'big' : ''}" data-i="${i.id}" title="${esc(i.tip || val(i.label))}"><span class="ri">${icon(val(i.ic))}</span><span class="rl">${esc(val(i.label))}</span></button>`).join('')}</div><div class="rcap">${g.label}</div></div>`).join('')}</div>`).join('');
    $('#bFile').addEventListener('click', showStart);
    $$('#rtabs .rtab').forEach(b => b.addEventListener('click', () => { rtab = b.dataset.t; showTab(); }));
    $('#ribbon').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b && !b.disabled && open()) { ITEMS[b.dataset.i].act(); refreshRibbon(); } });
    showTab();
  }
  function showTab() { $$('#rtabs .rtab').forEach(b => b.classList.toggle('on', b.dataset.t === rtab)); $$('#ribbon .rpage').forEach(p => { p.hidden = p.dataset.t !== rtab; }); refreshRibbon(); }
  function refreshRibbon() {
    if (!open()) return;
    $$('#ribbon .rpage:not([hidden]) [data-i]').forEach(b => {
      const i = ITEMS[b.dataset.i], en = i.en ? !!i.en() : true, on = i.on ? !!i.on() : false;
      if (b.disabled === en) b.disabled = !en;
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
      if (typeof i.label === 'function') { const l = i.label(), s = $('.rl', b); if (s.textContent !== l) { s.textContent = l; $('.ri', b).innerHTML = icon(val(i.ic)); } }
    });
  }

  // ---------- title and status bar ----------
  const setText = (sel, t) => { const e = $(sel); if (e.textContent !== t) e.textContent = t; };
  function refreshTitle() {
    const p = st().project;
    setText('#tName', p ? p.name + (S().dirty ? ' •' : '') : 'ArmCtrl');
    setText('#tRobot', p ? st().rb.name : '');
    $('#tName').title = p && S().dirty ? 'Unsaved changes' : '';
    document.title = p ? `${S().dirty ? '• ' : ''}${p.name} – ArmCtrl` : 'ArmCtrl – robot arm simulator';
    $('#qSave').disabled = !p || !S().dirty;
    $('#bUser').innerHTML = icon(isEng() ? 'user' : 'lock') + `<span>${isEng() ? 'Engineer' : 'Operator'}</span>`;
    $('#bUser').title = isEng() ? 'Logged in as engineer. Click to log out.' : 'Click to log in as engineer';
  }
  function live() {
    const s = sim(); if (!s) return;
    const state = s.estop ? 'E-STOP' : App.Replay.active ? 'Replay' : s.ext ? 'Program running' : s.running ? 'Running' : 'Stopped';
    setText('#sState', state); const c = 'dot' + (s.estop ? ' est' : s.running ? ' run' : ''); if ($('#sDot').className !== c) $('#sDot').className = c;
    setText('#sTime', 't = ' + App.fmtTime(s.t));
    const n = s.activeAlarms(), un = s.alarms.filter(a => !a.acked).length;
    setText('#sAlm', un ? `${un} unacknowledged alarm${un > 1 ? 's' : ''}` : n ? `${n} active` : 'No alarms');
    $('#sAlm').classList.toggle('al', un > 0);
    setText('#bEstopT', s.estop ? 'RELEASE' : 'E-STOP'); $('#bEstop').classList.toggle('active', !!s.estop);
    const tag = App.Replay.active ? 'REPLAY' : s.ext ? 'PROGRAM' : ''; setText('#hudMode', tag);
    if (!$('#hud').hidden) {
      const T = viewer().T, q = viewer().q;
      s.rb.joints.forEach((_, k) => { const e = $('#hj' + k); if (!e) return; const t = App.fmtSigned(q[k] * App.R2D, 1) + '°'; if (e.lastChild.textContent !== t) e.lastChild.textContent = t; const cl = (k === st().sel ? 'on' : '') + (s.axisAlarm(k) ? ' al' : ''); if (e.className !== cl) e.className = cl; });
      if (T) setText('#hTcp', App.Tf.apply(T[s.rb.tcp.body], s.rb.tcp.point).map(x => App.fmt(x * 1000, 1)).join('  '));
    }
    refreshRibbon();
  }
  function buildHud() { const s = sim(); if (s) $('#hud').innerHTML = `<b>Joint position</b><div>${s.rb.joints.map((_, k) => `<div id="hj${k}"><span>J${k + 1}</span><span></span></div>`).join('')}</div><b style="margin-top:6px">Tool point [mm]</b><div id="hTcp"></div>`; }

  // ---------- help ----------
  function shortcutsHelp() {
    info('Keyboard and mouse', `<table><tbody>${[['F5 / Shift+F5', 'Start / stop the simulation'], ['F9', 'Run the robot program'], ['Ctrl+S / Ctrl+Shift+S', 'Save / save as'], ['Ctrl+N / Ctrl+O', 'New simulation / open (start screen)'], ['F6 / Home', 'Fit the robot / home view'],
      ['Click a link', 'Select it in the model tree'], ['Middle drag, wheel', 'Pan, zoom'], ['Shift + middle drag', 'Orbit (or use the Orbit tool or the view cube)'], ['Drag or double-click a divider', 'Resize a window / restore its size']].map(([a, b]) => `<tr><td><b>${a}</b></td><td>${b}</td></tr>`).join('')}</tbody></table>`);
  }
  function about() {
    info('About ArmCtrl', `<p><b>ArmCtrl ${esc(App.VERSION)}</b>: simulator for 6-axis robot arms.</p><p>PID position control at 1 kHz, rigid-body dynamics (recursive Newton–Euler) at 2 kHz, robot programs with MOVJ, MOVL and MOVC, URDF import.</p><p class="hint">The library robots use approximate geometry and masses. They are not manufacturer data and are not affiliated with the manufacturers.</p>`);
  }
  async function runSelfTest() {
    if (!App.runSelfTest) {
      const ok = await new Promise(res => { const s = document.createElement('script'); s.src = 'testdata/selftest.js'; s.onload = () => res(true); s.onerror = () => res(false); document.head.appendChild(s); });
      if (!ok) { App.toast('The self-test file is not available.', 'error'); return; }
    }
    App.toast('Self-test running…');
    await new Promise(res => setTimeout(res, 50));
    const t = await App.runSelfTest();
    info('Self-test', `<p>${t.passed} of ${t.results.length} checks passed.</p><div class="scroll" style="max-height:50vh"><table><tbody>${t.results.map(x => `<tr><td>${x.ok ? 'OK' : '<b style="color:var(--alarm)">FAIL</b>'}</td><td>${esc(x.name)}</td><td class="n">${esc(x.info)}</td></tr>`).join('')}</tbody></table></div>`);
  }

  // ---------- start screen / workspace ----------
  function showStart() { App.Start.show('home'); }
  function showWorkspace() { App.Start.hide(); $('.app').hidden = false; layout(); }

  function keys(e) {
    const mod = $('#modal').classList.contains('open'), k = e.key, ctrl = e.ctrlKey || e.metaKey, l = k.toLowerCase();
    if (k === 'F5' || k === 'F9' || (ctrl && !e.altKey && ['s', 'o', 'n'].includes(l))) e.preventDefault(); else return;
    if (mod) return;
    if (ctrl && l === 'n') App.Start.show('new');
    else if (ctrl && l === 'o') showStart();
    else if (!open() || !$('#start').hidden) return;
    else if (ctrl) e.shiftKey ? S().saveAs() : S().save();
    else if (k === 'F9') C().run();
    else if (e.shiftKey === sim().running) C().startStop(); // F5 only starts, Shift+F5 only stops
  }

  function init() {
    initWindows(); initRibbon();
    $('#hud').hidden = ls.get('hud', true) === false;
    $('#modal').addEventListener('keydown', e => {
      if (e.key === 'Escape' && $('#mBtns button')) { e.stopPropagation(); closeModal(null); }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); const p = $('#mBtns button.pri'); if (p) p.click(); }
    });
    $('#qSave').innerHTML = icon('save'); $('#qSave').addEventListener('click', () => S().save());
    $('#bUser').addEventListener('click', () => (isEng() ? setUser('OPERATOR') : requireEng()));
    $('#bEstop').addEventListener('click', () => { const s = sim(); if (s) { s.setEstop(!s.estop); live(); } });
    $('#sAlm').addEventListener('click', () => openWindow('bottom', 'alarms'));
    document.addEventListener('click', e => { const h = e.target.closest('section.g > h4'); if (h && !e.target.closest('button, input, select')) h.parentElement.classList.toggle('cl'); });
    document.addEventListener('keydown', keys);
    App.on('project', refreshTitle); App.on('user', () => { refreshTitle(); refreshRibbon(); });
    App.on('robot', () => { buildHud(); refreshTitle(); live(); });
    App.on('prog', refreshRibbon); App.on('live', live);
    refreshTitle();
  }
  App.Shell = { init, modal, closeModal, confirm, isEng, requireEng, select, showStart, showWorkspace, openWindow, tabVisible };
})();
