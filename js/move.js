// Move tab of the left window: moves the arm by hand, joint by joint or along and around the axes of a frame.
// The motion itself is calculated by js/jog.js (frames) and by the control window (joint targets).
'use strict';
(function () {
  const { esc, fmt, R2D, clamp, $$ } = App, ls = App.Store.ls;
  const AXES = ['X', 'Y', 'Z', 'RX', 'RY', 'RZ'];
  const MODES = [['JOINT', 'Joints'], ['BASE', 'Base'], ['TOOL', 'Tool'], ['UF', 'User frame']];
  const STEPS = { lin: [0, 0.1, 1, 10, 50], rot: [0, 0.1, 1, 5, 10], joint: [0, 0.1, 1, 5, 10] }; // 0 = as long as the button is held
  const SPEEDS = [[10, 2.4], [50, 12], [100, 24], [250, 60]]; // mm/s, °/s
  const ui = { el: null, mode: 'BASE', uf: 'UF1', step: 0, speed: 1, rows: [], built: '', held: null, msg: '', slide: null, slideT: 0, toolHtml: '', ufHtml: '', stepHtml: '', speedHtml: '' };
  const sim = () => App.state && App.state.sim;
  const $m = s => ui.el.querySelector('#mv-' + s);
  const num = t => { const s = String(t).trim().replace(',', '.').replace('−', '-'); return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN; };
  const round3 = x => +x.toFixed(3), txt = v => fmt(v, 1).replace('-', '−'), degText = v => txt(v) + '°', numText = v => String(+v.toFixed(1));
  // DOM writes only when something changed
  const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
  const setHtml = (n, h) => { if (n._h !== h) { n._h = h; n.innerHTML = h; } };
  const setClass = (n, c) => { if (n.className !== c) n.className = c; };
  const setDis = (n, d) => { if (n.disabled !== !!d) n.disabled = !!d; };
  const setTitle = (n, t) => { if (n.title !== t) n.title = t; };
  const setHid = (n, h) => { if (n.hidden !== !!h) n.hidden = !!h; };

  // ---------- frames and tools ----------
  const frames = s => ((s && s.world && s.world.cell && s.world.cell.frames) || []);
  const tools = s => (s && s.world && s.world.tools) || [];
  const toolNo = s => (s && s.world && s.world.toolNo) || 0;
  const toolName = (s, n) => (n ? `Tool ${n}, ${(tools(s)[n - 1] || {}).name || ''}` : 'Tool 0, flange');
  // frame of the buttons, or null when there is no user frame
  function frame() {
    if (ui.mode !== 'UF') return ui.mode;
    const f = frames(sim());
    return f.length ? (f.some(x => 'UF' + x.n === ui.uf) ? ui.uf : 'UF' + f[0].n) : null;
  }
  // frame of the position readouts: the tool position is always zero in its own frame, so the base is used there
  const shown = () => (ui.mode === 'UF' && frame()) || 'BASE';
  function frameName(ref) {
    const f = ref !== 'BASE' && frames(sim()).find(x => 'UF' + x.n === ref);
    return ref === 'BASE' ? 'Base' : ref === 'TOOL' ? 'Tool' : f && f.name ? `${ref}, ${f.name}` : ref;
  }
  const kindOf = k => (ui.mode === 'JOINT' ? 'joint' : k < 3 ? 'lin' : 'rot');
  const speedOf = k => SPEEDS[ui.speed][kindOf(k) === 'lin' ? 0 : 1];
  const stepOf = k => STEPS[kindOf(k)][ui.step];

  // ---------- state ----------
  const testing = s => s.ax.some(a => a.step);
  // why the arm can't be moved by hand now, or ''
  function blocked(s) {
    if (s.estop) return 'Release the E-STOP to move the arm.';
    if (App.Jog.active(s)) return '';
    if (App.Control.runner.active() || s.ext) return 'The program controls the arm. Stop it to move by hand.';
    if (testing(s)) return 'A controller test is running.';
    return s.tune ? 'Auto-tune is running.' : '';
  }
  // leaves the replay and starts the simulation when necessary; error text or null
  function ready(s) {
    if (App.Control.ensureRunning) return App.Control.ensureRunning();
    if (App.Replay && App.Replay.active) App.Replay.exit();
    return s.running ? null : s.start();
  }
  function say(t) { ui.msg = t || ''; paintMsg(); }

  // ---------- build ----------
  const seg = (id, label) => `<div class="mv-line"><span class="mv-lbl">${label}</span><div class="seg mv-seg" id="mv-${id}" role="group" aria-label="${label}"></div><span class="mv-u" id="mv-${id}U"></span></div>`;
  function build(el) {
    if (!el) return;
    ui.el = el;
    const o = ls.get('move', null) || {};
    if (MODES.some(m => m[0] === o.mode)) ui.mode = o.mode;
    if (/^UF[1-9]$/.test(o.uf)) ui.uf = o.uf;
    if (Number.isInteger(o.step) && o.step >= 0 && o.step < 5) ui.step = o.step;
    if (Number.isInteger(o.speed) && SPEEDS[o.speed]) ui.speed = o.speed;
    el.classList.add('mv-root');
    el.innerHTML = `<div class="mv-empty hint" id="mv-none">No simulation is open.</div>
      <div class="mv-top" id="mv-top">
        <div class="seg mv-modes" id="mv-mode" role="group" aria-label="Coordinates">${MODES.map(m => `<button data-v="${m[0]}">${m[1]}</button>`).join('')}</div>
        <div class="mv-line" id="mv-ufL"><label class="mv-lbl" for="mv-uf">Frame</label><select id="mv-uf"></select></div>
        <div class="mv-line"><label class="mv-lbl" for="mv-tool">Tool</label><select id="mv-tool"></select><span class="mv-hand" id="mv-hand"><button data-h="1" title="Open the gripper">Open</button><button data-h="0" title="Close the gripper; it takes a part between the fingers">Close</button></span></div>
        <div class="mv-hint" id="mv-tcp"><span></span><button class="sm" id="mv-tcpB">Set TCP…</button></div>
        ${seg('step', 'Step')}${seg('speed', 'Speed')}
        <div class="mv-msg" id="mv-msg"><span id="mv-msgT" role="status"></span><button class="sm" id="mv-stop" title="Stop this motion (Esc)">Stop</button></div>
      </div>
      <div class="mv-body" id="mv-body"><div id="mv-rows"></div>
        <section class="g mv-cfg" id="mv-cfg"><h4 title="Click to collapse or expand">Configuration</h4><div id="mv-config"></div></section></div>`;
    // other joint positions for the same tool point, see js/config.js
    if (App.Config && App.Config.build) App.Config.build($m('config')); else $m('cfg').hidden = true;
    $m('cfg').classList.toggle('cl', !!o.cfgClosed);
    $m('cfg').firstElementChild.addEventListener('click', () => setTimeout(save, 0)); // the shell folds the section
    const pick = (id, fn) => $m(id).addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) { letGo(); fn(b.dataset.v); save(); refresh(); } });
    pick('mode', v => { if (ui.mode !== v) { stopMotion(); ui.mode = v; ui.msg = ''; App.Jog.clear(sim()); App.emit('move'); } });
    pick('step', v => { ui.step = +v; });
    pick('speed', v => { ui.speed = +v; });
    $m('uf').addEventListener('change', e => { stopMotion(); ui.uf = e.target.value; save(); App.emit('move'); refresh(); });
    $m('tool').addEventListener('change', e => { const er = selectTool(+e.target.value); e.target._h = null; ui.toolHtml = ''; say(er); refresh(); });
    $m('hand').addEventListener('click', e => { const b = e.target.closest('button[data-h]'); if (b) hand(b.dataset.h === '1'); });
    $m('tcpB').addEventListener('click', () => { if (App.Tree.show) App.Tree.show('t' + toolNo(sim())); });
    $m('stop').addEventListener('click', stopMotion);
    bind($m('rows'));
    el.addEventListener('keydown', e => { if (e.key === 'Escape' && App.Jog.active(sim())) { e.preventDefault(); e.stopPropagation(); letGo(); stopMotion(); } }, true);
    // a button that is held must never keep the arm moving when the release gets lost
    ['pointerup', 'pointercancel'].forEach(n => window.addEventListener(n, e => { if (ui.held && ui.held.src === e.pointerId) letGo(); ui.rows.forEach(r => { r.drag = false; }); }, true));
    window.addEventListener('blur', letGo);
    window.addEventListener('pagehide', letGo);
    document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); });
    refresh();
  }
  const save = () => ls.set('move', { mode: ui.mode, uf: ui.uf, step: ui.step, speed: ui.speed, cfgClosed: $m('cfg').classList.contains('cl') });

  // ---------- rows ----------
  const pm = (k, name) => [-1, 1].map(d => `<button class="mv-pm" data-d="${d}" aria-label="${name} ${d < 0 ? 'minus' : 'plus'}">${d < 0 ? '−' : '+'}</button>`);
  function jointName(s, k) { const n = String(s.rb.joints[k].name || ''); return n.toUpperCase() === 'J' + (k + 1) ? '' : n; }
  function renderRows() {
    const s = sim(), box = $m('rows'), fr = frame(), key = !s ? '' : ui.mode === 'JOINT' ? 'J:' + s.rb.joints.map((_, k) => jointName(s, k)).join('|') : !fr ? 'none' : ui.mode === 'TOOL' ? 'T' : 'C';
    if (ui.built === key) return;
    letGo(); ui.built = key; ui.rows = [];
    if (!s) { box.innerHTML = ''; return; }
    if (key === 'none') {
      box.innerHTML = `<div class="mv-nof"><p>This workstation has no user frame.</p><p class="hint">A user frame is a coordinate system on a table or a part. Create one at the present tool position in the model tree, or place it in the workstation window.</p><button id="mv-newF">Show frames in the model tree</button></div>`;
      $m('newF').addEventListener('click', () => { if (App.Tree.show) App.Tree.show('frames'); });
      return;
    }
    if (ui.mode === 'JOINT') {
      box.innerHTML = s.rb.joints.map((_, k) => {
        const J = 'J' + (k + 1), n = jointName(s, k), b = pm(k, J);
        return `<div class="mv-ax" data-k="${k}"><div class="mv-axh"><b>${J}</b><span class="mv-axn" title="${esc(n)}">${esc(n)}</span><span class="mv-pv" title="Present position"></span>
            <div class="seg mv-am" role="group" aria-label="${J} mode"><button data-m="AUTO" title="Position control">AUTO</button><button data-m="MAN" title="Constant motor output, no position control">MANUAL</button></div></div>
          <div class="mv-axm">${b[0]}<input type="range" step="0.1" aria-label="${J} target">${b[1]}<div class="in"><input class="mv-num" type="text" inputmode="decimal" autocomplete="off" aria-label="${J} target value"><span class="u">°</span></div></div>
          <div class="mv-note"></div></div>`;
      }).join('');
      ui.rows = $$('.mv-ax', box).map(r => ({
        el: r, pv: r.querySelector('.mv-pv'), modes: $$('[data-m]', r), btns: $$('[data-d]', r), rng: r.querySelector('input[type=range]'), num: r.querySelector('.mv-num'),
        unit: r.querySelector('.u'), note: r.querySelector('.mv-note'), r: null, limit: '', limitV: null, drag: false,
      }));
      markSel();
      return;
    }
    const tool = ui.mode === 'TOOL';
    box.innerHTML = `<div class="mv-cart${tool ? ' mv-rel' : ''}"><div class="mv-ch"><span></span>${tool ? '' : '<span class="mv-r">Position</span>'}<span class="mv-c">Move</span><span class="mv-r">${tool ? 'Move by' : 'Go to'}</span></div>${AXES.map((a, k) => {
      const b = pm(k, a), u = k < 3 ? 'mm' : '°';
      return `<div class="mv-row" data-k="${k}"><b title="${k < 3 ? `Along the ${a} axis` : `Around the ${a[1]} axis`}">${a}</b>${tool ? '' : '<span class="mv-val"></span>'}<span class="mv-two">${b.join('')}</span>
        <div class="in"><input class="mv-num" type="text" inputmode="decimal" autocomplete="off" aria-label="${a} ${tool ? 'distance' : 'target'} in ${u === '°' ? 'degrees' : 'millimetres'}" title="${tool ? 'Distance' : 'Target'} in a straight line at the selected speed; Enter starts"><span class="u">${u}</span></div></div>`;
    }).join('')}</div><div class="mv-pos hint" id="mv-pos"></div>`;
    ui.rows = $$('.mv-row', box).map(r => ({ el: r, val: r.querySelector('.mv-val'), btns: $$('[data-d]', r), num: r.querySelector('.mv-num') }));
  }
  function markSel() { if (ui.mode === 'JOINT') ui.rows.forEach((r, k) => { r.el.classList.toggle('on', k === App.state.sel); }); }

  // ---------- painting ----------
  function paintSegs() {
    const mark = (id, v) => $$('button', $m(id)).forEach(b => { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const j = ui.mode === 'JOINT';
    const btn = (v, t, title) => `<button data-v="${v}" title="${title}">${t}</button>`;
    setHtml($m('step'), STEPS.lin.map((v, i) => (i ? btn(i, String(j ? STEPS.joint[i] : v), j ? `${STEPS.joint[i]}° with every press` : `${v} mm or ${STEPS.rot[i]}° with every press`) : btn(0, 'Hold', 'Moves as long as the button is held'))).join(''));
    setHtml($m('speed'), SPEEDS.map((v, i) => btn(i, j ? v[1] : v[0], j ? `${v[1]} °/s` : `${v[0]} mm/s along an axis, ${v[1]} °/s around an axis`)).join(''));
    setText($m('stepU'), j ? '°' : 'mm, °'); setText($m('speedU'), j ? '°/s' : 'mm/s');
    mark('mode', ui.mode); mark('step', ui.step); mark('speed', ui.speed);
    const auto = j && ui.step > 0; // joint steps use the speed limits of the axes
    $$('button', $m('speed')).forEach(b => setDis(b, auto));
    setTitle($m('speed'), auto ? 'Single joint steps use the maximum speed of the axis (Model tree)' : '');
  }
  function paintTools(s, why) {
    const list = tools(s), n = toolNo(s), t = n ? list[n - 1] : null, sel = $m('tool');
    const h = `<option value="0">Tool 0, flange</option>` + list.map((x, i) => `<option value="${i + 1}">Tool ${i + 1}, ${esc(x.name)}${x.set ? '' : ' (TCP not set)'}</option>`).join('');
    if (h !== ui.toolHtml) { ui.toolHtml = h; sel.innerHTML = h; }
    if (sel !== document.activeElement && sel.value !== String(n)) sel.value = String(n);
    const w = s.world, held = w && w.holding, busy = why || (App.Jog.active(s) ? 'The arm is moving.' : '');
    setDis(sel, busy || held || !list.length);
    setTitle(sel, !list.length ? 'No other tool. Add one in the model tree under Tools' : held ? 'The gripper holds a part. Open it before changing the tool' : busy || 'Active tool: its tool centre point (TCP) is moved');
    const grip = t && t.type === 'gripper';
    setHid($m('hand'), !grip);
    if (grip) {
      const open = (w.handTarget != null ? w.handTarget : w.opening) > 0, no = busy || (!t.set ? 'Set the TCP of this tool first' : w.busy ? 'The gripper is moving' : '');
      $$('button', $m('hand')).forEach(b => { const on = (b.dataset.h === '1') === open; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); setDis(b, no); setTitle(b, no || (b.dataset.h === '1' ? 'Open the gripper' : 'Close the gripper; it takes a part between the fingers')); });
    }
    const hint = $m('tcp'); setHid(hint, !(t && !t.set));
    if (t && !t.set) setText(hint.firstElementChild, `TCP of tool ${n} not set. The flange point is used.`);
  }
  function paintMsg() {
    if (!ui.el) return;
    const s = sim(); if (!s) return;
    const act = App.Jog.active(s), b = blocked(s), why = App.Jog.why(s), fr = frame();
    const t = act ? (App.Jog.held(s) ? 'Moving…' : 'Moving. Press Stop or Esc to end the motion.') : b || ui.msg || (why ? `${why}.` : '')
      || (!fr ? '' : ui.step ? 'Press a button for one step.' : 'Hold a button to move.');
    setText($m('msgT'), t.replace(/\.\.$/, '.')); // some reasons end with a full stop
    setClass($m('msg'), 'mv-msg' + (!act && (b || ui.msg || why) ? ' warn' : ''));
    setHid($m('stop'), !act || App.Jog.held(s));
  }
  const valueOf = (s, k) => (s.ax[k].mode === 'MAN' ? s.ax[k].manOut : s.ax[k].target);
  function paintJoints(s, why, force) {
    const act = document.activeElement, jog = App.Jog.active(s);
    ui.rows.forEach((r, k) => {
      const man = s.ax[k].mode === 'MAN', c = s.cfg[k], v = valueOf(s, k), t = numText(v);
      setText(r.pv, degText(s.q[k] * R2D));
      r.modes.forEach(b => { const on = (b.dataset.m === 'MAN') === man; if (b.classList.contains('on') !== on) { b.classList.toggle('on', on); } b.setAttribute('aria-pressed', String(on)); setDis(b, why || jog); });
      setText(r.unit, man ? '%' : '°');
      const lo = man ? -100 : r.r ? Math.ceil(r.r.lo * 10 - 1e-6) / 10 : c.minDeg, hi = man ? 100 : r.r ? Math.floor(r.r.hi * 10 + 1e-6) / 10 : c.maxDeg;
      const min = numText(Math.min(lo, hi)), max = numText(Math.max(lo, hi));
      if (r.rng.min !== min) r.rng.min = min;
      if (r.rng.max !== max) r.rng.max = max;
      if ((force || (!r.drag && !(ui.slide && ui.slide.k === k))) && r.rng.dataset.v !== t + min + max) { r.rng.dataset.v = t + min + max; r.rng.value = t; }
      if ((force || r.num !== act) && r.num.value !== t) r.num.value = t;
      [r.rng, r.num].forEach(n => setDis(n, why || jog)); r.btns.forEach(n => setDis(n, why));
      const lim = !man && r.limit && s.ax[k].target === r.limitV ? r.limit : '', range = `${degText(+min)} to ${degText(+max)}`;
      setText(r.note, man ? 'Motor output in %. The position is not controlled.' : lim || `Range ${range}`);
      setClass(r.note, 'mv-note' + (lim ? ' lim' : man ? ' man' : '')); setTitle(r.rng, man ? 'Motor output' : `Range ${range}`);
      setTitle(r.note, !man && r.r ? `Free range now. Minimum: ${r.r.loWhy}. Maximum: ${r.r.hiWhy}.` : '');
    });
  }
  function paintCart(s, why) {
    const rep = App.Replay && App.Replay.active, v = App.state.viewer, q = rep && v && v.q ? v.q : Array.from(s.q), ref = shown();
    let P = null; try { P = App.Jog.pose(s, ref, q); } catch (e) { /* the frame was removed a moment ago */ }
    const all = P ? P.p.concat(P.r) : null, jog = App.Jog.active(s);
    ui.rows.forEach((r, k) => {
      if (r.val) setText(r.val, all ? txt(all[k]) : '—');
      r.btns.forEach(b => setDis(b, why)); setDis(r.num, why || jog);
    });
    const pos = $m('pos'); if (pos) setText(pos, ui.mode === 'TOOL' && all ? `Position in Base: X ${txt(all[0])}  Y ${txt(all[1])}  Z ${txt(all[2])} mm` : '');
  }
  function refresh(force) {
    if (!ui.el) return;
    const s = sim();
    setHid($m('none'), !!s); setHid($m('top'), !s); setHid($m('body'), !s);
    renderRows();
    if (!s) return;
    paintSegs();
    const f = frames(s), fr = frame(), h = f.map(x => `<option value="UF${x.n}">UF${x.n}${x.name ? ', ' + esc(x.name) : ''}</option>`).join('');
    setHid($m('ufL'), ui.mode !== 'UF' || !f.length);
    if (h !== ui.ufHtml) { ui.ufHtml = h; $m('uf').innerHTML = h; }
    if (fr && ui.mode === 'UF' && $m('uf').value !== fr) $m('uf').value = fr;
    live(force === true);
  }
  function live(force) {
    const s = sim(); if (!ui.el || !s) return;
    if (ui.held && (!ui.held.btn.isConnected || !ui.el.clientWidth)) letGo(); // the tab was closed while the button was held
    if (!ui.el.clientWidth && !force) return;
    const why = blocked(s);
    paintTools(s, why); paintMsg();
    if (ui.mode === 'JOINT') { updateRanges(s); paintJoints(s, why, force); } else paintCart(s, why);
  }
  // free ranges are calculated one per call, only while the arm stands still and the tab is visible
  function updateRanges(s) {
    if (!ui.el.clientWidth || App.Jog.active(s) || !App.Control.atRest || !App.Control.atRest()) return;
    for (let k = 0; k < ui.rows.length; k++) { const r = App.Control.range(k); if (ui.rows[k].r !== r) { ui.rows[k].r = r; return; } }
  }

  // ---------- moving ----------
  function press(btn, src) {
    const s = sim(), row = btn.closest('[data-k]');
    if (!s || !row || btn.disabled) return;
    const k = +row.dataset.k, dir = +btn.dataset.d;
    if (ui.held) { letGo(); say('Two buttons were pressed. The motion was stopped.'); return; }
    if (ui.mode === 'JOINT') { pick(k); if (s.ax[k].mode === 'MAN') { if (!blocked(s)) s.setManual(k, round3(s.ax[k].manOut + dir * (stepOf(k) || 1))); live(); return; } }
    const fr = frame(), b = blocked(s); if (!fr) return;
    if (b) { say(b); return; }
    ui.msg = '';
    const e = ready(s); if (e) { say(e); return; }
    const st = stepOf(k);
    if (ui.mode === 'JOINT' && st) { if (App.Jog.active(s)) return; moveJoint(k, round3(valueOf(s, k) + dir * st)); return; }
    if (st) App.Jog.step(s, { frame: fr, axis: k, dir, dist: st, speed: speedOf(k) });
    else if (!App.Jog.start(s, { frame: fr, axis: k, dir, speed: speedOf(k) })) { ui.held = { btn, src }; btn.classList.add('mv-on'); }
    paintMsg();
  }
  function letGo() {
    const h = ui.held; if (!h) return;
    ui.held = null; h.btn.classList.remove('mv-on');
    App.Jog.end(sim()); paintMsg();
  }
  function stopMotion() { const s = sim(); if (App.Jog.active(s)) App.Jog.end(s); }
  function goTo(k, inp) {
    const s = sim(), v = num(inp.value), fr = frame();
    if (!inp.value.trim()) { inp.value = ''; return; }
    if (!Number.isFinite(v)) { say('Enter a number.'); inp.select(); return; }
    if (Math.abs(v) > (k < 3 ? 10000 : 360)) { say(k < 3 ? 'Enter a number between −10000 and 10000 mm.' : 'Enter an angle between −360° and 360°.'); inp.select(); return; }
    const b = App.Jog.active(s) ? 'The arm is still moving.' : blocked(s) || ready(s); if (b) { say(b); return; }
    ui.msg = ''; inp.value = '';
    App.Jog.to(s, { frame: fr, axis: k, value: v, speed: speedOf(k) });
    paintMsg();
  }
  const pick = k => { if (App.state.sel !== k) App.Shell.select(k); };
  // one joint to an angle under position control
  function moveJoint(k, deg) {
    const s = sim(), row = ui.rows[k];
    let e = blocked(s) || (App.Jog.active(s) ? 'The arm is still moving.' : '') || (s.ax[k].mode !== 'AUTO' ? `J${k + 1} is in MANUAL mode. Switch it to AUTO first.` : '') || ready(s);
    if (!e) {
      App.Jog.clear(s);
      const r = App.Control.moveAxis(k, deg), v = s.ax[k].target;
      if (r === false) e = 'The joint cannot be moved now.';
      else if (row) {
        const why = r && typeof r === 'object' ? r.why : s.lastLimit;
        row.limit = why ? `Stops at ${degText(v)}: ${why}` : ''; row.limitV = v;
      }
    }
    if (e) ui.rows.forEach(r => { r.drag = false; r.rng.dataset.v = ''; });
    say(e); paintJoints(s, blocked(s), !!e);
  }
  function setValue(k, v) {
    const s = sim(); if (!s) return;
    if (s.ax[k].mode === 'MAN') { if (!blocked(s)) s.setManual(k, v); live(); } else moveJoint(k, v);
  }
  function flushSlide() { clearTimeout(ui.slideT); ui.slideT = 0; const x = ui.slide; ui.slide = null; if (x && sim() && ui.mode === 'JOINT') setValue(x.k, x.v); }
  function bind(box) {
    const rowOf = e => { const r = e.target.closest('[data-k]'); return r ? +r.dataset.k : -1; }, pmOf = e => e.target.closest('button[data-d]');
    let mine = 0; // time of the last press that was handled here: the click after it is ignored
    box.addEventListener('pointerdown', e => {
      const b = pmOf(e), k = rowOf(e);
      if (b && e.button === 0) { mine = performance.now(); try { b.setPointerCapture(e.pointerId); } catch (_) { /* synthetic */ } press(b, e.pointerId); return; }
      if (e.target.type === 'range' && !e.target.disabled && ui.rows[k]) { ui.rows[k].drag = true; if (sim().ax[k].mode !== 'MAN' && App.Control.range) { ui.rows[k].r = App.Control.range(k); live(); } }
    });
    box.addEventListener('lostpointercapture', e => { if (ui.held && ui.held.src === e.pointerId) letGo(); });
    box.addEventListener('contextmenu', e => { if (pmOf(e)) { e.preventDefault(); letGo(); } });
    box.addEventListener('keydown', e => {
      const b = pmOf(e);
      if (b && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); mine = performance.now(); if (!e.repeat) press(b, 'key'); return; }
      if (!e.target.classList.contains('mv-num') || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      const k = rowOf(e), s = sim();
      e.preventDefault(); e.stopPropagation();
      if (ui.mode !== 'JOINT') { if (e.key === 'Enter') goTo(k, e.target); else { e.target.value = ''; ui.msg = ''; paintMsg(); } return; }
      if (e.key === 'Escape' && s) e.target.value = numText(valueOf(s, k));
      e.target.blur();
    });
    box.addEventListener('keyup', e => { if (e.key !== ' ' && e.key !== 'Enter') return; if (pmOf(e)) { e.preventDefault(); mine = performance.now(); } if (ui.held && ui.held.src === 'key') letGo(); });
    box.addEventListener('focusout', () => { if (ui.held && ui.held.src === 'key') letGo(); });
    box.addEventListener('focusin', e => { const k = rowOf(e); if (ui.mode === 'JOINT' && k >= 0) pick(k); });
    box.addEventListener('click', e => {
      const k = rowOf(e), s = sim(), m = e.target.closest('button[data-m]'), b = pmOf(e);
      if (k < 0 || !s) return;
      if (ui.mode === 'JOINT') pick(k);
      if (m) { if (s.ax[k].mode !== m.dataset.m && !blocked(s) && !App.Jog.active(s)) { s.setMode(k, m.dataset.m); ui.rows[k].limit = ''; live(true); } return; }
      // a click without pointer or key (assistive technology) is one short step
      if (b && e.detail === 0 && performance.now() - mine > 700) { const st = ui.step; if (!st) ui.step = 2; press(b, 'click'); ui.step = st; }
    });
    box.addEventListener('input', e => {
      if (e.target.type !== 'range') return;
      const k = rowOf(e);
      if (ui.slide && ui.slide.k !== k) flushSlide();
      ui.slide = { k, v: +e.target.value };
      if (!ui.slideT) ui.slideT = setTimeout(flushSlide, 60); // each target is checked for collisions, so not on every mouse event
    });
    box.addEventListener('change', e => {
      const k = rowOf(e), s = sim();
      if (k < 0 || !s || ui.mode !== 'JOINT') return;
      if (e.target.type === 'range') { flushSlide(); e.target.dataset.v = ''; ui.rows[k].drag = false; live(); return; }
      const v = num(e.target.value);
      if (!Number.isFinite(v)) say('Enter a number.');
      else if (e.target.value !== numText(valueOf(s, k))) setValue(k, v);
      live(true);
    });
  }

  // ---------- tool ----------
  function selectTool(n) {
    const s = sim(); if (!s || !App.Session.setTool || n === toolNo(s)) return '';
    if (blocked(s)) return blocked(s);
    return App.Session.setTool(n) || '';
  }
  function hand(open) {
    const s = sim(); if (!s || !s.world || !s.world.hand) return;
    say(blocked(s) || ready(s) || s.world.hand(open));
    live();
  }

  // ---------- events ----------
  App.on('robot', () => { letGo(); ui.msg = ''; ui.slide = null; ui.built = ''; refresh(true); });
  App.on('project', () => { if (!sim()) { letGo(); ui.msg = ''; } refresh(); });
  App.on('live', () => live());
  App.on('jog', () => { const s = sim(); if (ui.held && !App.Jog.active(s)) { ui.held.btn.classList.remove('mv-on'); ui.held = null; } paintMsg(); });
  App.on('tool', () => refresh());
  App.on('cell', () => { refresh(); App.emit('move'); });
  App.on('config', () => { ui.rows.forEach(r => { r.limit = ''; r.r = null; }); refresh(); });
  App.on('select', markSel);

  // frame: frame of the position readouts ('BASE' or a user frame); mode as selected in the tab
  App.Move = { build, frameName, toolName, get frame() { return shown(); }, get mode() { return ui.mode; } };
})();
