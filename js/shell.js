// Application shell: top bar, menus, windows (left / right / bottom / programming), selection, shortcuts.
'use strict';
(function () {
  const { $, $$, esc, icon } = App, ls = App.Store.ls;
  const { modal, closeModal, confirm, isEng, requireEng } = App.Auth;
  const st = () => App.state, sim = () => App.state.sim, viewer = () => App.state.viewer, open = () => !!App.state.project;

  const info = (title, html) => modal(title, html, [{ label: 'Close', value: true, pri: true }]);

  // ---------- selection ----------
  function select(sel) {
    if (!open() || !(sel >= -1 && sel <= 6)) return;
    if (st().sel === sel) { App.emit('select', sel); return; }
    st().sel = sel; viewer().setSelected(sel);
    App.emit('select', sel);
  }

  // ---------- windows ----------
  const WIN = {
    left: { tabs: App.taskId ? [['task', App.reviewId ? 'Review' : 'Task', 'table'], ['move', 'Move', 'teach'], ['tree', 'Model', 'tree'], ['run', 'Replay', 'run']] : [['tree', 'Model tree', 'tree'], ['move', 'Move', 'teach'], ['run', 'Simulation run', 'run']], size: 330, min: 260, w: 340, h: 620 },
    right: { tabs: [['control', 'Simulation control', 'play']], size: 380, min: 310, w: 400, h: 680 },
    code: { tabs: [['code', 'Programming', 'program']], size: 640, min: 440, w: 820, h: 620 },
    bottom: { tabs: [['trend', 'Trend', 'chart'], ['tuning', 'Tuning', 'stepresp'], ['alarms', 'Alarms', 'alarm']], size: 340, min: 160, w: 800, h: 360 },
  };
  const HIDDEN = ['bottom', 'code']; // closed in a new installation
  const lay = {}; // id -> { shown, floating, tab, size, x, y, w, h }
  const floatX = id => (id === 'right' ? innerWidth - WIN.right.w - 40 : id === 'left' ? 40 : id === 'code' ? 200 : 380);
  const wEl = id => $('#w-' + id);
  let zTop = 30, saveT = 0;
  function initWindows() {
    const saved = ls.get('layout2', {}) || {};
    Object.entries(WIN).forEach(([id, d]) => {
      const s = saved[id] || {}, num = (v, def) => (Number.isFinite(v) ? v : def);
      lay[id] = { shown: s.shown != null ? !!s.shown : !HIDDEN.includes(id) && !(innerWidth < 1000 && id === 'left'), floating: !!s.floating, tab: d.tabs.some(t => t[0] === s.tab) ? s.tab : d.tabs[0][0],
        size: num(s.size, d.size), x: num(s.x, floatX(id)), y: num(s.y, 160), w: num(s.w, d.w), h: num(s.h, d.h) };
      const el = wEl(id), head = document.createElement('div');
      head.className = 'whead';
      head.innerHTML = `<div class="wtabs">${d.tabs.map(t => `<button class="wtab" data-tab="${t[0]}" title="${esc(t[1])}">${icon(t[2])}<span>${esc(t[1])}</span></button>`).join('')}</div>
        ${id === 'code' ? `<button class="wb txt" data-w="pop" title="Open the programming window separately, for example on a second monitor">${icon('float')}<span>Separate window</span></button>` : ''}
        <button class="wb" data-w="float" title="Float / dock">${icon('float')}</button><button class="wb" data-w="hide" title="Minimise">${icon('hide')}</button>`;
      el.prepend(head);
      head.addEventListener('click', e => {
        const t = e.target.closest('[data-tab]'), b = e.target.closest('[data-w]');
        if (t) { lay[id].tab = t.dataset.tab; layout(); }
        else if (b) {
          if (b.dataset.w === 'pop') { popOut(); return; }
          if (b.dataset.w === 'hide') hideWindow(id); else lay[id].floating = !lay[id].floating;
          layout();
        }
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
      if (rail) rail.innerHTML = d.tabs.map(t => `<button data-tab="${t[0]}" title="Show ${esc(t[1])}">${icon(t[2])}<span>${esc(t[1])}</span></button>`).join('');
      if (rail) rail.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) openWindow(id, t.dataset.tab); });
      const sp = $('#s-' + id);
      sp.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        const r = el.getBoundingClientRect(), L = lay[id];
        drag(sp, e, ev => { L.size = id === 'left' ? ev.clientX - r.left : id === 'bottom' ? r.bottom - ev.clientY : r.right - ev.clientX; layout(); });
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
      const room = id === 'bottom' ? m.height - 140 : m.width - (id === 'code' ? 400 : 220) - ['left', 'right', 'code'].reduce((a, o) => a + (o === id ? 0 : side(o)), 0);
      if (m.width) L.size = Math.round(App.clamp(L.size, d.min, Math.max(d.min, room)));
      el.hidden = !L.shown; el.classList.toggle('floating', L.floating);
      $('#s-' + id).hidden = !docked; if ($('#r-' + id)) $('#r-' + id).hidden = L.shown;
      if (L.floating) place(id);
      else { el.removeAttribute('style'); el.style[id === 'bottom' ? 'height' : 'width'] = L.size + 'px'; }
      const fb = $('[data-w=float]', el); fb.innerHTML = icon(L.floating ? (id === 'bottom' || id === 'left' ? id : 'dock') : 'float'); fb.title = L.floating ? 'Dock this window' : 'Float this window';
      $$('.wtab', el).forEach(b => b.classList.toggle('on', b.dataset.tab === L.tab));
      $$('.wpane', el).forEach(p => { p.hidden = p.dataset.pane !== L.tab; });
    });
    saveLayout(); App.emit('resize');
  }
  function saveLayout() { clearTimeout(saveT); saveT = setTimeout(() => ls.set('layout2', lay), 300); }
  function openWindow(id, tab) { const L = lay[id]; if (!L) return; L.shown = true; if (tab) L.tab = tab; if (L.floating) wEl(id).style.zIndex = ++zTop; layout(); if (L.floating) wEl(id).style.zIndex = zTop; }
  // the side windows make room for the programming window and return with it
  let made = [];
  function hideWindow(id) {
    lay[id].shown = false;
    if (id === 'code') { made.forEach(o => { lay[o].shown = true; }); made = []; }
  }
  // the editor inside this window
  function dockProgramming(id) {
    if (!open()) return 'Open a simulation first.';
    if (!$('#start').hidden) showWorkspace();
    const L = lay.code, m = $('#main').getBoundingClientRect().width;
    if (!L.shown && !L.floating) {
      const used = () => ['left', 'right'].reduce((a, o) => a + (lay[o].shown && !lay[o].floating ? lay[o].size : 28), 0);
      L.size = Math.max(L.size, WIN.code.min);
      made = [];
      for (const o of ['left', 'right']) if (lay[o].shown && !lay[o].floating && m - used() - L.size < 360) { lay[o].shown = false; made.push(o); }
    }
    openWindow('code');
    if (id) App.Editor.open(id); else showLoaded();
    App.Editor.focus();
    return null;
  }
  // Programming opens in its own window; an open one comes to the front as it is. Only when the editor is already in
  // this window, a program is opened here.
  let progWin = null;
  const desktop = /Electron/.test(navigator.userAgent), progCh = window.BroadcastChannel ? new BroadcastChannel(App.scoped('armctrl-programming')) : null;
  function openProgramming(id) {
    if (lay.code.shown && id) { dockProgramming(id); return; }
    if (lay.code.shown) popOut(); else openSeparate(id);
  }
  function openSeparate(id) {
    const tell = () => { if (id && progCh) progCh.postMessage({ t: 'open', id }); };
    if (!desktop && progWin && !progWin.closed) { progWin.focus(); tell(); return true; }
    const g = id ? null : open() && App.Control.getProgram(), first = id || (g && g.id);
    const w = window.open('programming.html?' + new URLSearchParams(Object.assign({}, App.taskId && { [App.preview ? 'preview' : 'task']: App.taskId }, App.reviewId && { review: App.reviewId }, App.taskUser && { u: App.taskUser }, first && { id: first })), App.scoped('armctrl-programming'), `popup,width=${Math.min(1280, screen.availWidth)},height=${Math.min(860, screen.availHeight)}`);
    if (w) { progWin = w; w.focus(); return true; }
    if (desktop) { tell(); return true; } // the desktop program answers null when it brings the open window to the front
    App.toast('The browser blocked the new window, so the editor opens here. Allow pop-up windows for this page to use a separate window.', 'warn', 8000);
    dockProgramming(id);
    return false;
  }
  // the editor shows the program of the open simulation (a new one is stored a moment after opening)
  async function showLoaded() {
    const p = st().project, g = p && App.Control.getProgram();
    if (!g || App.Editor.current() === g.id) return;
    for (let i = 0; i < 20 && !(await App.Programs.get(g.id)); i++) await new Promise(r => setTimeout(r, 100));
    if (st().project === p && lay.code.shown && await App.Programs.get(g.id)) App.Editor.open(g.id);
  }
  async function popOut() {
    if (App.Editor.flush) await App.Editor.flush();
    if (openSeparate(App.Editor.current ? App.Editor.current() : null)) { hideWindow('code'); layout(); }
  }
  const tabVisible = (id, tab) => open() && lay[id].shown && lay[id].tab === tab;
  function resetLayout() { made = []; Object.entries(WIN).forEach(([id, d]) => { lay[id] = { shown: !HIDDEN.includes(id), floating: false, tab: d.tabs[0][0], size: d.size, x: floatX(id), y: 160, w: d.w, h: d.h }; }); layout(); }

  // ---------- top bar ----------
  const C = () => App.Control, S = () => App.Session;
  // the workstation is only edited in its own window
  async function editWorkstation() {
    if (!(await requireEng('cell')) || !open()) return;
    if (!App.Cells || !App.Cells.edit) { App.toast('The workstation window is not available.', 'error'); return; }
    App.Cells.edit({ mode: 'sim' });
  }
  const MENUS = {
    view: () => [{ label: 'Position readout', on: !$('#hud').hidden, act: () => { $('#hud').hidden = !$('#hud').hidden; ls.set('hud', !$('#hud').hidden); live(); } },
      { label: 'Reset window layout', act: resetLayout }],
    help: () => [{ label: 'Keyboard and mouse', act: shortcutsHelp }, { label: 'Self-test', act: runSelfTest }, ...(App.taskId ? [] : [{ label: 'Change engineer password', act: App.Auth.changePassword }]), { sep: true }, { label: 'About ArmCtrl', act: about }],
  };
  let menu = null; // { id, btn, items }
  function closeMenu(focus) { if (!menu) return; const b = menu.btn; menu = null; $('#menu').hidden = true; b.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); if (focus) b.focus(); }
  function openMenu(id, btn, focus) {
    closeMenu();
    const items = MENUS[id](), el = $('#menu'), r = btn.getBoundingClientRect();
    menu = { id, btn, items };
    el.innerHTML = items.map((i, n) => (i.sep ? '<hr>' : i.head ? `<div class="mh">${esc(i.head)}</div>`
      : `<button role="${i.on == null ? 'menuitem' : i.radio ? 'menuitemradio' : 'menuitemcheckbox'}"${i.on == null ? '' : ` aria-checked="${!!i.on}"`} data-n="${n}"${i.title ? ` title="${esc(i.title)}"` : ''}><span class="mk">${i.on ? icon('check') : ''}</span>${esc(i.label)}</button>`)).join('');
    el.style.left = r.left + 'px'; el.style.top = r.bottom + 'px'; el.hidden = false;
    btn.classList.add('on'); btn.setAttribute('aria-expanded', 'true');
    if (focus) $('button', el).focus();
  }
  function initTop() {
    $('#bFile').addEventListener('click', showStart);
    $('#bSave').innerHTML = icon('save') + '<span>Save</span>'; $('#bSave').addEventListener('click', () => S().save());
    $('#bProg').innerHTML = icon('program') + '<span>Programming</span>';
    $('#bProg').addEventListener('click', () => openProgramming());
    $('#bModel').innerHTML = icon('cube') + '<span>Modeling</span>'; $('#bModel').addEventListener('click', editWorkstation);
    [['view', '#bView'], ['help', '#bHelp']].forEach(([id, sel]) => {
      const b = $(sel);
      b.addEventListener('click', e => { if (menu && menu.id === id) closeMenu(); else openMenu(id, b, e.detail === 0); });
      b.addEventListener('pointerenter', () => { if (menu && menu.id !== id) openMenu(id, b); });
    });
    $('#menu').addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return; const i = menu.items[b.dataset.n]; closeMenu(); i.act(); });
    document.addEventListener('pointerdown', e => { if (menu && !e.target.closest('#menu') && !menu.btn.contains(e.target)) closeMenu(); }, true);
    window.addEventListener('blur', () => closeMenu());
    $('#menu').addEventListener('keydown', e => {
      const L = $$('#menu button'), i = L.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); L[(i + (e.key === 'ArrowDown' ? 1 : L.length - 1)) % L.length].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
      else if (e.key === 'Tab') closeMenu();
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
    $('#bSave').disabled = !p || !S().dirty;
    $('#bUser').innerHTML = icon(isEng() ? 'user' : 'lock') + `<span>${isEng() ? 'Engineer' : 'Operator'}</span>`;
    $('#bUser').title = isEng() ? 'Logged in as engineer. Click to log out.' : 'Click to log in as engineer';
  }
  function live() {
    const s = sim(); if (!s) return;
    const state = s.estop ? 'E-STOP' : App.Replay.active ? 'Replay' : App.Jog.active(s) ? 'Moving by hand' : s.ext ? 'Program running' : s.running ? 'Running' : 'Stopped';
    setText('#sState', state); const c = 'dot' + (s.estop ? ' est' : s.running ? ' run' : ''); if ($('#sDot').className !== c) $('#sDot').className = c;
    setText('#sTime', 't = ' + App.fmtTime(s.t));
    const n = s.activeAlarms(), un = s.alarms.filter(a => !a.acked).length;
    setText('#sAlm', un ? `${un} unacknowledged alarm${un > 1 ? 's' : ''}` : n ? `${n} active` : 'No alarms');
    $('#sAlm').classList.toggle('al', un > 0);
    setText('#bEstopT', s.estop ? 'RELEASE' : 'E-STOP'); $('#bEstop').classList.toggle('active', !!s.estop);
    const tag = App.Replay.active ? 'REPLAY' : s.ext && !App.Jog.active(s) ? 'PROGRAM' : ''; setText('#hudMode', tag);
    if (!$('#hud').hidden) {
      const T = viewer().T, q = viewer().q;
      s.rb.joints.forEach((_, k) => { const e = $('#hj' + k); if (!e) return; const t = App.fmtSigned(q[k] * App.R2D, 1) + '°'; if (e.lastChild.textContent !== t) e.lastChild.textContent = t; const cl = (k === st().sel ? 'on' : '') + (s.axisAlarm(k) ? ' al' : ''); if (e.className !== cl) e.className = cl; });
      if (T) hudPoint(s, q);
    }
  }
  // tool point in the frame that is selected in the Move tab
  function hudPoint(s, q) {
    if (!$('#hpT')) return;
    const M = App.Move, ref = M.frame || 'BASE', P = App.Jog.pose(s, ref, q) || App.Jog.pose(s, 'BASE', q), n = (s.world && s.world.toolNo) || 0;
    setText('#hpT', 'Tool point in ' + (M.frameName ? M.frameName(ref) : 'Base'));
    P.p.concat(P.r).forEach((v, i) => setText('#hp' + i, App.fmt(v, 1).replace('-', '−')));
    setText('#hpN', M.toolName ? M.toolName(s, n) + (n && !s.world.tools[n - 1].set ? ' (TCP not set)' : '') : '');
  }
  function buildHud() {
    const s = sim(); if (!s) return;
    $('#hud').innerHTML = `<b>Joint angle</b><div>${s.rb.joints.map((_, k) => `<div id="hj${k}"><span>J${k + 1}</span><span></span></div>`).join('')}</div>
      <b id="hpT" style="margin-top:6px"></b><div id="hTcp">${[0, 1, 2].map(i => `<div><span>${'XYZ'[i]}</span><span id="hp${i}"></span><span>R${'XYZ'[i]}</span><span id="hp${i + 3}"></span></div>`).join('')}</div><span id="hpN"></span>`;
  }

  // ---------- help ----------
  function shortcutsHelp() {
    info('Keyboard and mouse', `<table><tbody>${[['F5 / Shift+F5', 'Start / stop the simulation'], ['F9', 'Run the robot program'], ['Ctrl+P', 'Programming: find and open a program'], ['Ctrl+S / Ctrl+Shift+S', 'Save / save as'], ['Ctrl+N / Ctrl+O', 'New simulation / open (start screen)'], ['F6 / Home', 'Fit the robot / home view'],
      ['Space / Enter on − or +', 'Move tab: moves as long as the key is held, or one step'], ['Esc in the Move tab', 'Stop the motion'],
      ['Configuration (Move tab)', 'Other arm postures that reach the same tool point'], ['Red area on the arm', 'A joint has reached its limit, or this is where a collision was met'],
      ['Click a link', 'Select it in the model tree'], ['Middle drag, wheel', 'Pan, zoom'], ['Shift + middle drag', 'Orbit (or use the Orbit tool or the view cube)'], ['Drag or double-click a divider', 'Resize a window / restore its size']].map(([a, b]) => `<tr><td><b>${a}</b></td><td>${b}</td></tr>`).join('')}</tbody></table>`);
  }
  function about() {
    info('About ArmCtrl', `<p><b>ArmCtrl ${esc(App.VERSION)}</b>: simulator for 6-axis robot arms.</p><p>Workstations with obstacles, movable parts and user frames. Gripper and welding torch with their own tool centre point. Moving by hand along the axes of the base, the tool or a user frame.</p><p>Robot programs with MOVJ, MOVL, MOVC and IMOV, tools, frames, shifts, counters, jumps and calls of other programs. Controllers at 1 kHz (PID or industrial cascade), rigid-body dynamics at 2 kHz, collision protection, URDF import.</p><p class="hint">The library robots use approximate geometry and masses. They are not manufacturer data and are not affiliated with the manufacturers.</p>`);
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
  function showWorkspace() { App.Start.hide(); $('.app').hidden = false; layout(); if (shownFor !== st().project) { shownFor = st().project; if (lay.code.shown) setTimeout(showLoaded, 0); } }
  let shownFor = null;

  function keys(e) {
    const mod = $('#modal').classList.contains('open') || e.defaultPrevented, k = e.key, ctrl = e.ctrlKey || e.metaKey, l = k.toLowerCase();
    if (k === 'F5' || k === 'F9' || (ctrl && !e.altKey && ['s', 'o', 'n'].includes(l))) e.preventDefault(); else return;
    if (mod || (App.taskId && ctrl && (l !== 's' || e.shiftKey))) return; // a task has no other simulations
    if (ctrl && l === 'n') App.Start.show('new');
    else if (ctrl && l === 'o') showStart();
    else if (!open() || !$('#start').hidden) return;
    else if (ctrl) e.shiftKey ? S().saveAs() : S().save();
    else if (k === 'F9') C().run();
    else if (e.shiftKey === sim().running) C().startStop(); // F5 only starts, Shift+F5 only stops
  }

  function init() {
    initTop(); initWindows();
    $('#hud').hidden = ls.get('hud', true) === false;
    $('#bUser').addEventListener('click', () => (isEng() ? App.Auth.logout() : requireEng()));
    $('#bEstop').addEventListener('click', () => { const s = sim(); if (s) { s.setEstop(!s.estop); live(); } });
    $('#sAlm').addEventListener('click', () => openWindow('bottom', 'alarms'));
    document.addEventListener('click', e => { const h = e.target.closest('section.g > h4'); if (h && !e.target.closest('button, input, select')) h.parentElement.classList.toggle('cl'); });
    document.addEventListener('keydown', keys);
    App.on('project', refreshTitle); App.on('user', refreshTitle);
    App.on('robot', () => { buildHud(); refreshTitle(); live(); });
    App.on('live', live); App.on('move', live); App.on('tool', live);
    refreshTitle();
  }
  App.Shell = { init, modal, closeModal, confirm, isEng, requireEng, select, showStart, showWorkspace, openWindow, openProgramming, dockProgramming, popOut, tabVisible, editWorkstation };
})();
