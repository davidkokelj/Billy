// Session (the open simulation project), start-up and main loop.
'use strict';
(function () {
  const { $, esc, R2D, clamp } = App, P = App.Params;
  App.state = { rb: null, sim: null, viewer: null, project: null, sel: 0 };
  const st = App.state;

  let dirty = false, imported = [];
  const setDirty = d => { if (dirty !== d) { dirty = d; App.emit('project'); } };

  // ---------- robots ----------
  async function refreshRobots() { imported = (await App.Store.listRobots()).filter(d => { try { return App.Robot.create(d).n === 6; } catch (e) { return false; } }); }
  const getDef = id => (App.Library.has(id) ? App.Library.get(id) : imported.find(d => d.id === id) || null);
  const robots = () => App.Library.ids().map(id => ({ id, name: App.Library.get(id).name, source: 'library', def: App.Library.get(id) }))
    .concat(imported.map(d => ({ id: d.id, name: d.name, source: 'urdf', def: d })));

  // ---------- building ----------
  function initialAxes(rb, p) {
    const defs = App.Sim.defaults(rb); // also gives the values that older files don't have
    if (!p.axes) return defs.map((c, k) => { const v = (rb.joints[k].velocity > 0 ? rb.joints[k].velocity : Math.PI) * R2D; return Object.assign(c, { maxSpeed: Math.floor(v * (p.speedPct || 50) / 10 + 1e-6) / 10 }); });
    const out = defs.map((c, k) => { const o = Object.assign({}, c); P.KEYS.forEach(key => { if (p.axes[k][key] != null) o[key] = Number(p.axes[k][key]); }); o.mode = 'AUTO'; return o; });
    out.forEach((c, k) => {
      const j = rb.joints[k], hw = { lo: j.lo * R2D, hi: j.hi * R2D, vel: (j.velocity > 0 ? j.velocity : Math.PI) * R2D };
      P.FIELDS.forEach(f => { const e = P.validate(f.k, c[f.k], c, hw); if (e) throw new Error(`J${k + 1}, ${f.l}: ${e}`); });
    });
    return out;
  }
  function detach() { const s = st.sim; if (s) { s.stop(); s.hook = null; s.onAbort = null; } }

  function open(p) {
    const base = getDef(p.robotId);
    if (!base) { App.toast(`The robot model "${p.robotName || p.robotId}" is not available on this computer. Import it first.`, 'error', 8000); return false; }
    let rb, s;
    try {
      rb = App.Robot.create(App.Design.apply(base, p.lengths));
      s = new App.Sim.Sim(rb, initialAxes(rb, p), p.payload || 0, { cell: p.cell, tools: p.tools, tool: p.tool });
      s.setControl(p.control || 'pid');
    } catch (e) { console.error(e); App.toast('The simulation could not be opened: ' + e.message, 'error', 8000); return false; }
    if (App.Replay.active) App.Replay.exit();
    detach();
    Object.assign(st, { rb, sim: s, project: JSON.parse(JSON.stringify(p)), sel: 0 });
    App.Shell.showWorkspace();
    st.viewer.setRobot(rb); st.viewer.setWorld(s.world); applyEnv();
    App.Control.loadProgram(p.program, !!p.demo);
    s.events.length = 0; s.log('EVENT', -1, `Simulation "${p.name}" opened (${rb.name})`);
    dirty = false;
    App.emit('robot'); App.emit('project'); App.emit('select', 0); App.emit('live');
    dirty = false; App.emit('project');
    return true;
  }

  // change parameters; rebuilds the robot when link lengths change
  function apply(ch) {
    const p = st.project, old = st.sim;
    if (!old) return 'No simulation is open.';
    try {
      if (ch.control != null && !['pid', 'cascade'].includes(ch.control)) return 'The control type is not known.';
      const axes = ch.axes ? ch.axes.map(c => Object.assign({}, c)) : old.cfg.map(c => Object.assign({}, c));
      if (ch.payload != null && !(ch.payload >= 0 && ch.payload <= 1000)) return 'The payload must be between 0 and 1000 kg.';
      for (let k = 0; k < axes.length; k++) for (const f of P.FIELDS) { const e = P.validate(f.k, axes[k][f.k], axes[k], old.hw[k]); if (e) return `J${k + 1}, ${f.l}: ${e}`; }
      const payload = ch.payload != null ? ch.payload : old.payload;
      if (ch.lengths && JSON.stringify(ch.lengths) !== JSON.stringify(p.lengths || null)) {
        const rb = App.Robot.create(App.Design.apply(getDef(p.robotId), ch.lengths));
        const s = new App.Sim.Sim(rb, axes, payload, { cell: p.cell, tools: p.tools, tool: old.world.toolNo }), cam = Object.assign({}, st.viewer.cam, { tgt: st.viewer.cam.tgt.slice() });
        if (App.Replay.active) App.Replay.exit();
        if (App.Control.runner.active()) App.Control.runner.abort('model changed');
        const prog = App.Control.getProgram();
        detach(); s.setControl(ch.control || old.control);
        // same pose, held by the drives
        for (let k = 0; k < s.n; k++) {
          const q = clamp(old.q[k] * R2D, axes[k].minDeg, axes[k].maxDeg);
          s.q[k] = q / R2D; Object.assign(s.ax[k], { target: q, ref: q, refv: 0, mode: old.ax[k].mode, manOut: old.ax[k].manOut }); s.cfg[k].mode = old.ax[k].mode; s.cfg[k].sp = q;
        }
        s.world.startTool = old.world.startTool; s.qPrev.set(s.q); s.bumplessIntegrators();
        s.events = old.events; s.alarms = old.alarms; s.alarmSeq = old.alarmSeq; s.estop = old.estop;
        p.lengths = ch.lengths.slice(); st.rb = rb; st.sim = s;
        st.viewer.setRobot(rb); st.viewer.setWorld(s.world); Object.assign(st.viewer.cam, cam); st.viewer.setPose(s.q); st.viewer.setSelected(st.sel);
        App.Control.loadProgram(prog, false);
        s.log('EVENT', -1, 'Arm geometry changed');
        App.emit('robot');
      } else {
        if (ch.control) old.setControl(ch.control);
        if (ch.axes) {
          axes.forEach((c, k) => P.FIELDS.forEach(f => { if (c[f.k] !== old.cfg[k][f.k]) old.log('EVENT', k, `${f.l} changed ${old.cfg[k][f.k]} → ${c[f.k]} ${f.u}`); }));
          old.setConfig(axes);
        }
        if (payload !== old.payload) { old.log('EVENT', -1, `Payload changed ${old.payload} → ${payload} kg`); old.setPayload(payload); }
      }
      p.control = st.sim.control;
      App.emit('config'); App.emit('changed');
      return null;
    } catch (e) { console.error(e); return e.message; }
  }
  function applyEnv() { $('#view').dataset.env = 'studio'; }

  // ---------- workstation and tools ----------
  // each returns an error text or null
  function changeWorld(fn) {
    if (!st.sim) return 'No simulation is open.';
    if (App.Replay.active) App.Replay.exit();
    let e; try { e = fn(st.sim, st.project); } catch (x) { console.error(x); e = x.message; }
    if (e) return e;
    st.viewer.setWorld(st.sim.world); st.viewer.setPose(st.sim.q);
    App.emit('changed'); App.emit('live');
    return null;
  }
  const setCell = cell => changeWorld((s, p) => {
    const e = App.Cell.validate(cell) || s.setCell(App.Cell.clean(cell)); if (e) return e;
    p.cell = App.Cell.clean(cell); s.log('EVENT', -1, `Workstation changed: ${p.cell.name}`); App.emit('cell');
    return null;
  });
  const setTools = tools => changeWorld((s, p) => {
    const e = App.Tools.validate(tools) || s.setTools(App.Tools.clean(tools)); if (e) return e;
    p.tools = App.Tools.clean(tools); p.tool = s.world.startTool; // not the tool a program ended with
    return null;
  });
  const setTool = n => changeWorld((s, p) => { const e = s.setTool(n); if (!e) p.tool = s.world.toolNo; return e; });

  // ---------- saving ----------
  function thumb() {
    try {
      const v = st.viewer, d = v.disp, sel = v.sel, tn = v.trailN;
      v.disp = { grid: false, shadow: true, reach: false, labels: false }; v.sel = -9; v.trailN = 0; v.dirty = true; v.render();
      const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240;
      const a = v.cv.width / v.cv.height, h = a > 4 / 3 ? 240 : 320 / a, w = h * a, k = a > 4 / 3 ? 1 : 240 / h;
      cv.getContext('2d').drawImage(v.cv, (320 - w * k) / 2, (240 - h * k) / 2, w * k, h * k);
      v.disp = d; v.sel = sel; v.trailN = tn; v.dirty = true;
      return cv.toDataURL('image/png');
    } catch (e) { return st.project.thumb || null; }
  }
  function record() {
    const s = st.sim;
    return Object.assign({}, st.project, { robotName: st.rb.name, payload: s.payload, control: s.control, modifiedAt: new Date().toISOString(), program: App.Control.getProgram(), thumb: thumb(),
      axes: s.cfg.map(c => { const o = {}; P.KEYS.forEach(k => { o[k] = c[k]; }); return o; }) });
  }
  async function store(rec, quiet) {
    try { await App.Projects.put(rec); }
    catch (e) { App.toast('The simulation could not be saved: ' + (e.message || e), 'error', 8000); return false; }
    if (st.project && st.project.id !== rec.id) App.emit('project');
    Object.assign(st.project, rec); dirty = false;
    App.emit('project'); if (!quiet) App.toast(`"${rec.name}" saved.`, 'ok', 2000);
    return true;
  }
  async function save(quiet) { return st.project ? store(record(), quiet === true) : false; }
  async function saveAs() {
    if (!st.project) return false;
    let name = '';
    const ok = await App.Shell.modal('Save as', `<div class="frow"><span>Name</span><input type="text" id="saName" maxlength="60" value="${esc(st.project.name + ' (copy)')}"></div><div class="msg err" id="saMsg"></div>`,
      [{ label: 'Cancel', value: false }, { label: 'Save', value: true, pri: true, check: async () => { name = $('#saName').value.trim(); if (!name) $('#saMsg').textContent = 'Enter a name.'; return !!name; } }]);
    if (!ok) return false;
    const now = new Date().toISOString(), fresh = App.Projects.create({ name, robotId: st.project.robotId, robotName: st.rb.name, env: 'studio', payload: st.sim.payload, speedPct: st.project.speedPct, demo: st.project.demo });
    return store(Object.assign(record(), { id: fresh.id, name, createdAt: now }));
  }
  async function confirmLeave() {
    if (!st.project || !dirty) return true;
    const v = await App.Shell.modal('Save changes?', `<p>"${esc(st.project.name)}" has unsaved changes.</p>`, [{ label: 'Cancel', value: null }, { label: "Don't save", value: 'no' }, { label: 'Save', value: 'yes', pri: true }]);
    return v === 'no' || (v === 'yes' && (await save()));
  }
  async function close() {
    if (!st.project) return true;
    if (!(await confirmLeave())) return false;
    if (App.Replay.active) App.Replay.exit();
    if (App.Control.runner.active()) App.Control.runner.abort('closed');
    detach();
    Object.assign(st, { rb: null, sim: null, project: null, sel: 0 }); dirty = false;
    $('.app').hidden = true;
    App.emit('robot'); App.emit('project'); App.Shell.showStart();
    return true;
  }
  App.Session = { open, save, saveAs, close, confirmLeave, apply, applyEnv, setCell, setTools, setTool, getDef, robots, refreshRobots, get dirty() { return dirty; } };

  // ---------- main loop ----------
  let last = performance.now(), lastLive = 0, moved = false; const rt = { real: 0, sim: 0 };
  // simulation time follows the clock; also called by a worker while the window is hidden and frames stop
  function advance(now) {
    const s = st.sim, dt = Math.max(0, (now - last) / 1000); last = Math.max(last, now);
    const t0 = s.t, steps = s.advance(dt);
    if (steps || s.running) moved = true;
    if (s.running) { rt.real += Math.min(dt, 0.1); rt.sim += s.t - t0; } else { rt.real = rt.sim = 0; }
    const m = moved; if (!document.hidden) moved = false;
    if (rt.real >= 1) { $('#sRt').textContent = `Speed ${Math.round(rt.sim / rt.real * 100)} %`; rt.real = rt.sim = 0; } else if (!s.running && $('#sRt').textContent) $('#sRt').textContent = '';
    return m;
  }
  function background() {
    try {
      const w = new Worker('js/timer-worker.js');
      w.onmessage = () => {
        const now = performance.now();
        if (!st.sim || now - last < 60) return;
        advance(now); moved = true;
        if (now - lastLive > 100) { lastLive = now; App.emit('live'); }
      };
    } catch (e) { /* the simulation then pauses with the window */ }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const s = st.sim, v = st.viewer, dt = Math.max(0, (now - last) / 1000);
    if (!s) { last = now; return; }
    if (advance(now) && !App.Replay.active) v.setPose(s.q);
    App.emit('frame', dt);
    if (now - lastLive > 100) { lastLive = now; App.emit('live'); }
    v.render();
  }

  async function start() {
    App.on('changed', () => { if (st.project) setDirty(true); });
    App.Shell.init(); App.Trend.build($('#pTrend')); App.Tuning.build($('#pTuning')); App.Alarms.build($('#pAlarms'));
    App.Tree.build($('#pTree'), $('#pRun')); App.Move.build($('#pMove')); App.Control.build($('#pControl')); App.Start.build($('#start'));
    App.Editor.build($('#pCode'), { host: App.ProgHost, standalone: false });
    try { st.viewer = new App.Viewer($('#view')); st.viewer.onSelect = k => App.Shell.select(k); }
    catch (e) { document.body.innerHTML = `<p style="padding:40px">The 3D view cannot start: ${esc(e.message)} ArmCtrl needs WebGL. Turn on hardware acceleration or use another browser.</p>`; throw e; }
    await refreshRobots();
    $('.app').hidden = true;
    if (App.Task) await App.Task.start(); else App.Shell.showStart();
    window.addEventListener('beforeunload', e => { if (dirty || App.Editor.unsaved()) { App.Editor.flush(); e.preventDefault(); e.returnValue = ''; } });
    App.Link.serve(App.ProgHost);
    requestAnimationFrame(frame); background();
  }
  window.addEventListener('DOMContentLoaded', () => { start().catch(e => { console.error(e); App.toast('Start-up error: ' + e.message, 'error', 10000); }); });
})();
