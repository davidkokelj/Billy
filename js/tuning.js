// Bottom window, tab "Tuning": auto-tune, stiffness, controller test and expert gains, like the tuning tool of a servo drive.
'use strict';
(function () {
  const { esc, fmt, R2D, clamp } = App, P = App.Params, TU = App.Tune;
  const sim = () => App.state && App.state.sim;
  const vis = () => !!App.Shell && App.Shell.tabVisible('bottom', 'tuning');
  const KINDS = { move: 'Smooth move', step: 'Step' };
  const ABOUT = {
    cascade: 'Position, speed and torque loops inside each other, with feedforward: how real servo drives work.',
    pid: 'One PID loop turns the position error directly into motor torque: simple, but it lags behind.',
  };
  const TUNE_TIME = 4; // duration of one identification [s of simulation time]
  const ui = {
    el: null, $: {}, axis: 0, kind: 'move', note: '', noteErr: false, drag: false, dirty: true,
    ident: [], inertia: [], level: [], results: [], start: [], range: null, rangeAxis: -1, testing: false,
    auto: null, drafts: {}, gainKey: '',
  };
  const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
  const setClass = (n, c) => { if (n.className !== c) n.className = c; };
  const setDis = (n, d) => { if (n.disabled !== !!d) n.disabled = !!d; };
  const setHidden = (n, h) => { if (n.hidden !== !!h) n.hidden = !!h; };
  const num = t => { const s = String(t).trim().replace(',', '.').replace('−', '-'); return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN; };
  const show = v => (Number.isFinite(v) ? String(+v.toPrecision(5)) : '');
  const sig3 = v => (Number.isFinite(v) ? String(+v.toPrecision(3)) : '—');
  const signed = v => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(1) + '°';
  const axisName = k => 'J' + (k + 1);

  // ==================== view ====================
  function build(el) {
    ui.el = el;
    el.classList.add('tu-root');
    el.innerHTML = `
      <div class="tu-left"><div class="tu-cols">
        <div class="tu-block">
          <div class="tu-line"><label for="tu-axis">Axis</label><select id="tu-axis"></select>
            <div class="seg tu-grow" id="tu-control" role="group" aria-label="Control type of the whole robot"><button data-v="cascade" title="For all axes">Industrial cascade</button><button data-v="pid" title="For all axes">PID</button></div></div>
          <p class="tu-hint" id="tu-about"></p>
        </div>
        <div class="tu-block">
          <h4>1. Auto-tune</h4>
          <div class="tu-line"><button class="pri" id="tu-auto" title="Moves the axis a few degrees, measures its load and calculates the gains">Tune this axis</button><button id="tu-all" title="One axis after the other">Tune all axes</button><button id="tu-cancel" hidden>Cancel</button></div>
          <div class="tu-prog" id="tu-prog" hidden><i id="tu-bar"></i></div>
          <p class="tu-msg" id="tu-amsg" role="status"></p>
          <dl class="tu-ident" id="tu-ident" hidden>
            <div><dt>Inertia</dt><dd id="tu-iJ"></dd></div><div><dt>Gravity torque</dt><dd id="tu-iG"></dd></div>
            <div><dt>Friction</dt><dd id="tu-iC"></dd></div><div><dt>Viscous friction</dt><dd id="tu-iV"></dd></div>
            <div><dt>Quality of the fit</dt><dd id="tu-iF"></dd></div></dl>
        </div>
        <div class="tu-block">
          <h4>2. Stiffness <span id="tu-lev"></span></h4>
          <div class="tu-line"><span class="tu-lbl">soft</span><input type="range" id="tu-stiff" min="${TU.MIN || 1}" max="${TU.MAX || 10}" step="1" aria-label="Stiffness"><span class="tu-lbl">stiff</span></div>
        </div>
        <div class="tu-block">
          <h4>3. Test</h4>
          <div class="seg" id="tu-kind" role="group" aria-label="Kind of test"><button data-v="move" title="Motion with normal speed and acceleration">Smooth move</button><button data-v="step" title="The setpoint jumps: the hardest test">Step</button></div>
          <div class="tu-line"><label for="tu-size">Size</label><div class="in"><input id="tu-size" type="text" inputmode="decimal" autocomplete="off" value="10"><span class="u">°</span></div>
            <label for="tu-dur">Time</label><div class="in"><input id="tu-dur" type="text" inputmode="decimal" autocomplete="off" value="3"><span class="u">s</span></div></div>
          <p class="tu-hint" id="tu-range"></p>
          <div class="tu-line"><button class="pri" id="tu-run">Run test</button><button id="tu-back" title="Move back to the position before the test">Back</button></div>
          <p class="tu-msg" id="tu-tmsg" role="status"></p>
        </div>
        <details class="tu-block" id="tu-expert"><summary>Expert gains</summary>
          <div id="tu-gains"></div>
          <div class="tu-line"><button class="pri" id="tu-apply">Apply</button><button id="tu-def" title="Fill in the default gains of this axis; Apply confirms them">Restore defaults</button></div>
          <p class="tu-msg" id="tu-gmsg" role="status"></p>
        </details>
      </div></div>
      <div class="tu-right">
        <div class="tu-top"><p id="tu-advice"></p><button id="tu-export">Export…</button></div>
        <div class="tu-kpis">${[['os', 'Overshoot'], ['set', 'Settling time'], ['fol', 'Following error'], ['sse', 'Remaining error']].map(([i, l]) =>
          `<div class="tu-kpi" id="tu-k-${i}"><span>${l}</span><b>—</b><em></em></div>`).join('')}</div>
        <div class="tu-chart"><canvas id="tu-cv" aria-label="Chart of the last test"></canvas></div>
      </div>`;
    el.querySelectorAll('[id]').forEach(n => { ui.$[n.id.slice(3)] = n; });
    const $ = ui.$;
    $.axis.addEventListener('change', () => App.Shell.select(+$.axis.value));
    $.control.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) setControl(b.dataset.v); });
    $.kind.addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) { ui.kind = b.dataset.v; limitSize(); refresh(); } });
    $.auto.addEventListener('click', () => autoTune([ui.axis]));
    $.all.addEventListener('click', () => { const s = sim(); if (s) autoTune(s.cfg.map((_, k) => k)); });
    $.cancel.addEventListener('click', cancelAuto);
    $.stiff.addEventListener('pointerdown', () => { ui.drag = true; });
    ['pointerup', 'pointercancel'].forEach(ev => window.addEventListener(ev, () => { ui.drag = false; }));
    $.stiff.addEventListener('input', () => { setText($.lev, $.stiff.value); });
    $.stiff.addEventListener('change', () => { ui.drag = false; setStiffness(+$.stiff.value); });
    $.size.addEventListener('change', limitSize);
    $.size.addEventListener('input', () => $.size.parentElement.classList.remove('bad'));
    $.dur.addEventListener('input', () => $.dur.parentElement.classList.remove('bad'));
    [$.size, $.dur].forEach(n => n.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); limitSize(); runTest(); } }));
    $.run.addEventListener('click', runTest);
    $.back.addEventListener('click', () => { if (ui.start[ui.axis] != null) App.Control.moveAxis(ui.axis, ui.start[ui.axis]); });
    $.gains.addEventListener('input', e => { const k = e.target.dataset.k; if (k) { ui.drafts[k] = e.target.value; gainMsg(''); checkGains(); } });
    $.gains.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyGains(); } });
    $.apply.addEventListener('click', applyGains);
    $.def.addEventListener('click', defaultGains);
    $.export.addEventListener('click', () => { const r = last(); if (r) App.Export.dialog({ kind: 'test', result: r }); });
    onRobot();
  }

  // ---------- model data ----------
  // the identified inertia is only valid for the load it was measured with
  const loadSig = s => JSON.stringify([s.payload, s.cfg.map(c => [c.mass, c.motorJ])]);
  const identOf = (s, k) => { const i = ui.ident[k]; return i && i.sig === loadSig(s) ? i : null; };
  function inertiaOf(s, k) {
    const id = identOf(s, k); if (id) return id.J;
    const g = loadSig(s), c = ui.inertia[k];
    if (c && c.sig === g) return c.J;
    const J = TU.inertia(s, k); // depends on the pose: kept, so that the level stays the same while the arm moves
    ui.inertia[k] = { sig: g, J };
    return J;
  }
  const last = () => { const l = ui.results[ui.axis]; return l && l.length ? l[l.length - 1] : null; };
  // latest earlier test of the same axis that can be compared
  function previous() {
    const l = ui.results[ui.axis], r = last();
    if (!r) return null;
    for (let i = l.length - 2; i >= 0; i--) if (l[i].kind === r.kind && Math.abs(l[i].step - r.step) < 0.05) return l[i];
    return null;
  }
  // a few axes changed: gains of one or several axes, through the session
  function applyAxes(changes) {
    const s = sim(), axes = s.cfg.map(c => Object.assign({}, c));
    changes.forEach(([k, g]) => Object.assign(axes[k], g));
    return App.Session.apply({ axes });
  }
  const busyText = s => (ui.auto || s.tuning >= 0 ? 'Auto-tune is running.' : s.ax.some(a => a.step) ? 'A test is running.' : s.ext ? 'A program is running.' : '');

  // ==================== changes ====================
  // login if necessary; false when the simulation changed meanwhile or something is running
  async function mayChange() {
    const s = sim();
    if (!s || !(await App.Shell.requireEng()) || sim() !== s) return false;
    const b = busyText(s);
    if (b) { App.toast(b, 'warn'); return false; }
    return true;
  }
  async function setControl(v) {
    if (!sim() || sim().control === v) return;
    if (await mayChange()) { const e = App.Session.apply({ control: v }); if (e) App.toast(e, 'error', 6000); }
    refresh();
  }
  async function setStiffness(level) {
    const k = ui.axis;
    if (await mayChange()) {
      ui.drafts = {};
      const s = sim(), e = applyAxes([[k, TU.gains(inertiaOf(s, k), level)]]);
      if (e) App.toast(e, 'error', 6000); else ui.level[k] = level;
    }
    refresh();
  }

  // ---------- expert gains ----------
  const gainFields = () => P.GAINS[sim().control] || [];
  function gainMsg(t, err) { setText(ui.$.gmsg, t); setClass(ui.$.gmsg, 'tu-msg' + (err ? ' err' : '')); }
  function renderGains() {
    const s = sim(), key = s ? s.control + ui.axis : '';
    if (key !== ui.gainKey) {
      ui.gainKey = key; ui.drafts = {}; gainMsg('');
      ui.$.gains.innerHTML = s ? gainFields().map(f => `<div class="tu-gain"><label for="tu-g-${f.k}">${esc(f.l)}</label><div class="in"><input id="tu-g-${f.k}" data-k="${f.k}" type="text" inputmode="decimal" autocomplete="off"><span class="u">${esc(f.u)}</span></div><span class="tu-hint">${esc(f.hint ? f.hint(s.hw[ui.axis]) : '')}</span></div>`).join('') : '';
    }
    if (s) checkGains();
  }
  // writes the values and marks wrong ones; returns { gains, error }
  function checkGains() {
    const s = sim(), k = ui.axis, c = Object.assign({}, s.cfg[k]), gains = {};
    let error = null, n = 0;
    ui.$.gains.querySelectorAll('input[data-k]').forEach(i => { const f = i.dataset.k; if (ui.drafts[f] != null) c[f] = num(ui.drafts[f]); });
    ui.$.gains.querySelectorAll('input[data-k]').forEach(i => {
      const f = i.dataset.k, d = ui.drafts[f], t = d != null ? d : show(s.cfg[k][f]);
      if (i !== document.activeElement && i.value !== t) i.value = t;
      const e = d != null ? P.validate(f, c[f], c, s.hw[k]) : null;
      i.parentElement.classList.toggle('bad', !!e);
      if (e) error = error || `${gainFields().find(x => x.k === f).l}: ${e}`;
      if (d != null && show(c[f]) !== show(s.cfg[k][f])) { gains[f] = c[f]; n++; }
    });
    setDis(ui.$.apply, !n && !error);
    return { gains, error, n };
  }
  async function applyGains() {
    const k = ui.axis;
    if (!(await mayChange()) || ui.axis !== k) return;
    const r = checkGains();
    if (r.error) { gainMsg(r.error, true); return; }
    if (!r.n) return;
    const e = applyAxes([[k, r.gains]]);
    if (e) { gainMsg(e, true); return; }
    ui.drafts = {}; gainMsg('Applied.');
    refresh();
  }
  function defaultGains() {
    const { rb, project } = App.state;
    if (!rb || !project) return;
    try {
      // calculated on a separate robot: the calculation changes its dynamics
      const def = App.Session.getDef(rb.id) || rb.def, d = App.Sim.defaults(App.Robot.create(App.Design.apply(def, project.lengths)))[ui.axis];
      gainFields().forEach(f => { if (Number.isFinite(d[f.k])) ui.drafts[f.k] = show(d[f.k]); });
      const r = checkGains();
      gainMsg(r.n ? 'Default values filled in. Press Apply to use them.' : 'The default gains are already set.');
    } catch (e) { console.error(e); gainMsg('The default values could not be calculated.', true); }
  }

  // ==================== auto-tune ====================
  // one axis after the other; the work is done in the 'live' event, never inside a control tick
  async function autoTune(axes) {
    if (!(await mayChange())) return;
    const s = sim();
    if (!s.running) App.Control.startStop();
    if (!s.running) return;
    ui.auto = { sim: s, axes, i: 0, state: 'wait', since: performance.now(), t0: 0, got: null, errors: [], done: 0 };
    refresh();
  }
  function cancelAuto() {
    const a = ui.auto; if (!a) return;
    ui.auto = null;
    if (a.sim === sim() && a.sim.tuning >= 0) a.sim.stopTune();
    autoMsg(a.done ? `Cancelled. ${a.done} of ${a.axes.length} axes tuned.` : 'Cancelled.');
    refresh();
  }
  function autoMsg(t, err) { setText(ui.$.amsg, t); setClass(ui.$.amsg, 'tu-msg' + (err ? ' err' : '')); }
  function onTune(r) {
    const a = ui.auto;
    if (a && r && a.state === 'run' && r.axis === a.axes[a.i]) a.got = r;
  }
  function stepAuto() {
    const a = ui.auto, s = sim(); if (!a) return;
    if (a.sim !== s) { ui.auto = null; return; }
    const k = a.axes[a.i];
    if (a.got) {
      const r = a.got; a.got = null;
      let e = r.error || null;
      if (!e) {
        ui.ident[k] = Object.assign({ sig: loadSig(s) }, r);
        const level = ui.level[k] || TU.DEFAULT;
        if (k === ui.axis) ui.drafts = {};
        e = App.Shell.isEng() ? applyAxes([[k, TU.gains(r.J, level)]]) : 'Engineer access is required to change the gains.';
        if (!e) { ui.level[k] = level; a.done++; }
      }
      if (e) a.errors.push(`${axisName(k)}: ${e}`);
      a.i++; a.state = 'wait'; a.since = performance.now();
    }
    if (a.state === 'wait') {
      if (a.i >= a.axes.length || !s.running) {
        if (a.i < a.axes.length && !a.errors.length) a.errors.push('The simulation was stopped.');
        ui.auto = null;
        const many = a.axes.length > 1, ok = many ? `${a.done} of ${a.axes.length} axes tuned.` : a.done ? `${axisName(a.axes[0])} is tuned. Check it with a test.` : '';
        autoMsg([ok].concat(a.errors).filter(Boolean).join(' '), a.errors.length > 0);
        refresh();
        return;
      }
      // the arm must stand still; after 5 s the engine decides
      if (App.Control.atRest() || performance.now() - a.since > 5000) {
        const e = s.startTune(k);
        if (e) { a.errors.push(`${axisName(k)}: ${e}`); a.i++; a.since = performance.now(); } else { a.state = 'run'; a.t0 = s.t; }
      }
    }
    if (a.i < a.axes.length) autoMsg(`Measuring ${axisName(a.axes[a.i])}` + (a.axes.length > 1 ? ` (${a.i + 1} of ${a.axes.length})…` : '…'));
    const part = a.state === 'run' ? clamp((s.t - a.t0) / TUNE_TIME, 0, 1) : 0;
    ui.$.bar.style.width = Math.round((a.i + part) / a.axes.length * 100) + '%';
  }

  // ==================== test ====================
  // allowed size relative to the present position: { lo, hi, loWhy, hiWhy }; force: also while the arm moves
  function allowed(force) {
    const s = sim(), k = ui.axis;
    if (force || (App.Control.atRest() && vis())) {
      const r = App.Control.range(k); if (!r) return null;
      const pv = s.q[k] * R2D, step = ui.kind === 'step';
      // a raw step overshoots, so the engine keeps up to 15 % (at most 10°) more distance from an obstacle
      const room = (x, why) => { const d = Math.max(0, Math.abs(x) - 0.02); return Math.floor((step && why !== 'soft limit' ? Math.max(d / 1.15, d - 10) : d) * 10 + 1e-6) / 10; };
      ui.range = { lo: r.lo < pv ? -room(r.lo - pv, r.loWhy) : 0, hi: r.hi > pv ? room(r.hi - pv, r.hiWhy) : 0, loWhy: r.loWhy, hiWhy: r.hiWhy };
      ui.rangeAxis = k;
    }
    return ui.rangeAxis === k ? ui.range : null;
  }
  function testMsg(t, err) { setText(ui.$.tmsg, t); setClass(ui.$.tmsg, 'tu-msg' + (err ? ' err' : '')); }
  // returns the size, or null when it is not usable; a size that would hit a limit or a link is refused
  function limitSize() {
    const s = sim(), inp = ui.$.size; if (!s) return null;
    const v = num(inp.value), bad = !Number.isFinite(v) || v === 0;
    inp.parentElement.classList.toggle('bad', bad);
    if (bad) { testMsg('Enter a size other than zero.', true); return null; }
    const a = allowed(true); if (!a) return v;
    const x = clamp(v, a.lo, a.hi);
    if (x === v) { testMsg(''); return v; }
    if (x === 0) { testMsg(`There is no room in this direction (${v > 0 ? a.hiWhy : a.loWhy}). Use ${v > 0 ? 'a negative' : 'a positive'} size.`, true); return null; }
    inp.parentElement.classList.add('bad');
    testMsg(`${signed(v)} is not allowed: ${v > 0 ? a.hiWhy : a.loWhy}. The largest size in this direction is ${signed(x)}.`, true);
    return null;
  }
  async function runTest() {
    const k = ui.axis;
    if (!(await mayChange()) || ui.axis !== k) return;
    const s = sim(), dur = num(ui.$.dur.value), badDur = !(dur >= 0.2 && dur <= 30);
    ui.$.dur.parentElement.classList.toggle('bad', badDur);
    if (badDur) { testMsg('The time must be between 0.2 and 30 s.', true); return; }
    const size = limitSize();
    if (size == null) return;
    if (!s.running) App.Control.startStop();
    if (!s.running) return;
    const pv = s.q[k] * R2D, e = s.startTest(k, { kind: ui.kind, size, dur });
    if (e) { testMsg(e, true); return; }
    ui.start[k] = pv; ui.testing = true;
    testMsg(`Test of ${axisName(k)} is running…`);
    refresh();
  }
  function onStep(r) {
    if (!ui.el || !sim()) return;
    if (!r) { if (ui.testing) testMsg('The test was aborted.', true); ui.testing = false; return; }
    if (r !== sim().stepResult) return; // from another simulation (self-test)
    ui.testing = false;
    const l = ui.results[r.axis] = ui.results[r.axis] || [];
    l.push(r); if (l.length > 8) l.shift();
    testMsg('');
    if (r.axis === ui.axis) renderResult();
  }

  // ---------- result ----------
  const grade = (v, good, fair) => (v <= good ? 'good' : v <= fair ? 'fair' : 'poor');
  function judge(r) {
    const move = r.kind === 'move';
    return {
      os: move ? grade(r.overshoot, 1, 3) : grade(r.overshoot, 10, 25),
      set: r.settle == null ? 'poor' : move ? grade(r.settle, 0.2, 0.6) : grade(r.settle, 0.5, 1),
      fol: move ? grade(r.follow, 0.3, 1) : null, // a step begins with an error of the full size
      sse: grade(r.sse, 0.05, 0.2),
    };
  }
  function advice(r, g) {
    const cas = r.control === 'cascade', c = sim().cfg[r.axis], n = r.us.length;
    let sat = 0; for (let i = 0; i < n; i++) if (Math.abs(r.us[i]) >= 99) sat++;
    // crossings of the target in the last third, with a visible amplitude
    let cross = 0, side = 0; const band = Math.max(0.02, Math.abs(r.step) * 0.01);
    for (let i = Math.floor(n * 0.67); i < n; i++) { const e = r.ys[i] - r.step, d = e > band ? 1 : e < -band ? -1 : 0; if (d && d !== side) { if (side) cross++; side = d; } }
    if (cross >= 3) return 'The axis keeps oscillating: lower the stiffness.';
    if (sat > n * 0.05) return 'The motor reaches its torque limit: use a smaller size or a lower acceleration.';
    if (g.os !== 'good') return cas ? `Overshoot is ${g.os === 'poor' ? 'high' : 'visible'}: lower the stiffness or raise Tn.` : `Overshoot is ${g.os === 'poor' ? 'high' : 'visible'}: lower Ki or raise Kd.`;
    if (g.fol && g.fol !== 'good') {
      if (cas) return c.vff < 95 || c.tff < 95 ? 'The arm lags behind: set both feedforwards to 100 %.' : 'The arm lags behind: raise the stiffness.';
      return 'The arm lags behind: raise the stiffness, or use the industrial control.';
    }
    if (g.sse !== 'good') return cas ? 'An error remains: raise the stiffness or lower Tn.' : 'An error remains: raise the stiffness or Ki.';
    if (g.set !== 'good') return r.settle == null ? 'The axis did not settle: test for a longer time or raise the stiffness.' : 'The axis settles slowly: raise the stiffness.';
    return 'Good tuning. Nothing needs to be changed.';
  }
  function renderResult() {
    const r = last(), $ = ui.$, g = r ? judge(r) : {};
    const put = (id, val) => {
      const n = $['k-' + id], v = g[id] || '';
      setText(n.children[1], val); setText(n.children[2], v); setClass(n, 'tu-kpi' + (v ? ' ' + v : ''));
    };
    put('os', r ? `${fmt(r.overshoot, 1)} %` : '—');
    put('set', !r ? '—' : r.settle == null ? 'not reached' : `${fmt(r.settle, 2)} s`);
    put('fol', r ? `${fmt(r.follow, 2)}°` : '—');
    put('sse', r ? `${fmt(r.sse, 3)}°` : '—');
    $['k-set'].title = r && r.kind === 'move' ? 'Time after the end of the setpoint motion until the error stays below 0.05°' : 'Time until the position stays within 2 % of the step';
    setText($.advice, r ? advice(r, g) : `No test of ${axisName(ui.axis)} yet. Run one in step 3.`);
    setDis($.export, !r);
    ui.dirty = true;
  }

  // ==================== refresh ====================
  function refresh() {
    if (!ui.el) return;
    const s = sim(), $ = ui.$, k = ui.axis;
    if (!s || k >= s.n) return;
    if ($.axis.value !== String(k)) $.axis.value = String(k);
    const mark = (box, v) => box.querySelectorAll('button').forEach(b => { const on = b.dataset.v === v; if (b.classList.contains('on') !== on) b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    mark($.control, s.control); mark($.kind, ui.kind);
    setText($.about, ABOUT[s.control] || '');
    // step 1
    const id = identOf(s, k), old = !id && !!ui.ident[k];
    setHidden($.ident, !id);
    if (id) {
      setText($.iJ, `${sig3(id.J)} kg·m²`); setText($.iG, `${sig3(id.gravity)} N·m`); setText($.iC, `${sig3(id.coulomb)} N·m`); setText($.iV, `${sig3(id.viscous)} N·m·s/rad`);
      setText($.iF, `${fmt(id.fit * 100, 0)} % (${id.fit >= 0.95 ? 'good' : id.fit >= 0.8 ? 'fair' : 'poor, tune again'})`);
    }
    if (!ui.auto && old && !$.amsg.textContent) autoMsg('The load has changed. Tune this axis again.');
    // step 2
    const lev = TU.level(s.cfg[k], inertiaOf(s, k), s.control);
    if (lev != null) ui.level[k] = lev;
    if (!ui.drag) {
      const v = String(lev != null ? lev : ui.level[k] || TU.DEFAULT);
      if ($.stiff.value !== v) $.stiff.value = v;
      setText($.lev, lev != null ? String(lev) : 'custom');
    }
    renderGains();
    live();
  }
  function live() {
    const s = sim(), $ = ui.$, k = ui.axis;
    if (!s || !ui.el || k >= s.n) return;
    const busy = busyText(s), test = s.ax.some(a => a.step), auto = !!ui.auto;
    setHidden($.auto, auto); setHidden($.all, auto); setHidden($.cancel, !auto); setHidden($.prog, !auto);
    [$.auto, $.all, $.stiff, $.def].forEach(n => setDis(n, busy));
    $.control.querySelectorAll('button').forEach(b => setDis(b, busy));
    setDis($.run, busy); setText($.run, test ? 'Testing…' : 'Run test');
    const st = ui.start[k];
    setDis($.back, busy || st == null || Math.abs(s.ax[k].target - st) < 0.05);
    const a = allowed(false);
    setText($.range, a ? `Allowed now: ${signed(a.lo)} to ${signed(a.hi)}` : 'Allowed range: shown when the arm stands still.');
    const why = a ? `Down: ${a.loWhy}. Up: ${a.hiWhy}.` : '';
    if ($.range.title !== why) $.range.title = why;
  }

  // ==================== chart ====================
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function ticks(lo, hi, count) {
    const raw = (hi - lo) / count, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * p).find(x => x >= raw * 0.999) || raw, out = [];
    for (let i = Math.ceil(lo / step - 1e-6); i * step <= hi + step * 1e-6; i++) out.push(i * step + 0);
    let dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    if (Math.abs(step / 10 ** -dec - Math.round(step / 10 ** -dec)) > 1e-6) dec++;
    return { out, dec };
  }
  function draw() {
    const cv = ui.$.cv, box = cv.parentElement.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = Math.round(box.width), H = Math.round(box.height);
    if (W < 80 || H < 50) return;
    const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    const g = cv.getContext('2d'), r = last(), old = previous();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const muted = css('--muted'), text = css('--text'), cSp = css('--sp'), cPv = css('--pv'), cErr = css('--out'), mono = css('--mono') || 'monospace';
    if (!r) {
      g.font = '14px "Segoe UI", sans-serif'; g.fillStyle = muted; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('The result of the test appears here', W / 2, H / 2);
      return;
    }
    const L = 50, R = 12, T = 6, B = 20, gap = 10, two = H >= 110, errH = two ? Math.max(30, Math.round((H - T - B) * 0.3)) : 0;
    const main = { y: T, h: H - T - B - (two ? errH + gap : 0) }, low = { y: H - B - errH, h: errH };
    const w = W - L - R, X = t => L + clamp(t / r.dur, 0, 1) * w;
    const extent = (arrs, pad) => { let lo = 0, hi = 0; arrs.forEach(a => a.forEach(v => { if (v < lo) lo = v; if (v > hi) hi = v; })); const d = (hi - lo || 0.01) * pad; return [lo - d, hi + d]; };
    const plot = (A, yr, n) => {
      const Y = v => A.y + (1 - (v - yr[0]) / (yr[1] - yr[0])) * A.h, yt = ticks(yr[0], yr[1], n), xt = ticks(0, r.dur, Math.max(3, Math.floor(w / 90)));
      g.fillStyle = '#fff'; g.fillRect(L, A.y, w, A.h);
      g.font = `12px ${mono}`; g.lineWidth = 1; g.strokeStyle = css('--line2'); g.fillStyle = muted; g.textBaseline = 'middle'; g.textAlign = 'right';
      yt.out.forEach(v => { const y = Math.round(Y(v)) + 0.5; g.beginPath(); g.moveTo(L, y); g.lineTo(L + w, y); g.stroke(); g.fillText(v.toFixed(yt.dec), L - 6, clamp(y, A.y + 5, A.y + A.h - 4)); });
      xt.out.forEach(v => { const x = Math.round(X(v)) + 0.5; g.beginPath(); g.moveTo(x, A.y); g.lineTo(x, A.y + A.h); g.stroke(); });
      if (A.y + A.h > H - B - 2) { // time labels below the lowest plot
        g.textBaseline = 'top';
        xt.out.forEach((v, i) => { g.textAlign = i === 0 ? 'left' : X(v) > L + w - 18 ? 'right' : 'center'; g.fillText(v.toFixed(xt.dec) + ' s', X(v), H - B + 5); });
      }
      g.strokeStyle = css('--line'); g.strokeRect(L + 0.5, A.y + 0.5, w - 1, A.h - 1);
      const line = (ts, f, col, width, alpha, dash) => {
        const N = ts.length, k = Math.max(1, Math.floor(N / 1500));
        g.save(); g.beginPath(); g.rect(L, A.y, w, A.h); g.clip();
        g.strokeStyle = col; g.lineWidth = width; g.globalAlpha = alpha; g.setLineDash(dash || []); g.lineJoin = 'round'; g.beginPath();
        for (let i = 0; i < N && ts[i] <= r.dur + 1e-6; i += k) { if (i) g.lineTo(X(ts[i]), Y(f(i))); else g.moveTo(X(ts[i]), Y(f(i))); }
        g.stroke(); g.restore();
      };
      const caption = (y, items) => { // right-aligned legend on a white ground
        g.font = '12px "Segoe UI", sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'left';
        let x = L + w - 8 - items.reduce((a, i) => a + g.measureText(i[0]).width + (i[1] ? 22 : 0) + 12, -12);
        g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(x - 5, y - 8, L + w - 3 - x + 5, 16);
        items.forEach(([t, col, alpha, dash]) => {
          if (col) { g.save(); g.globalAlpha = alpha; g.strokeStyle = col; g.lineWidth = 2; g.setLineDash(dash || []); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 16, y); g.stroke(); g.restore(); x += 22; }
          g.fillStyle = text; g.fillText(t, x, y); x += g.measureText(t).width + 12;
        });
      };
      return { line, caption };
    };
    const up = r.step > 0, dash = [6, 3];
    const p = plot(main, extent([r.rs, r.ys].concat(old ? [old.ys] : []), 0.08), Math.max(2, Math.floor(main.h / 28)));
    if (old) p.line(old.ts, i => old.ys[i], cPv, 2, 0.35);
    p.line(r.ts, i => r.rs[i], cSp, 1.6, 1, dash);
    p.line(r.ts, i => r.ys[i], cPv, 2, 1);
    // a positive motion leaves the lower right corner free
    p.caption(up ? main.y + main.h - 12 : main.y + 12, [[`${axisName(r.axis)}, ${KINDS[r.kind] || r.kind} ${signed(r.step)}`]].concat(w > 380 ? [['Setpoint', cSp, 1, dash], ['Position', cPv, 1]] : []).concat(old && w > 480 ? [['Previous test', cPv, 0.35]] : []));
    if (!two) return;
    const err = (x, i) => x.rs[i] - x.ys[i], E = [r.rs.map((_, i) => err(r, i))];
    if (old) E.push(old.rs.map((_, i) => err(old, i)));
    const q = plot(low, extent(E, 0.1), Math.max(1, Math.floor(low.h / 22)));
    if (old) q.line(old.ts, i => E[1][i], cErr, 1.6, 0.35);
    q.line(r.ts, i => E[0][i], cErr, 1.6, 1);
    q.caption(low.y + 11, [['Following error °', cErr, 1]]);
  }

  // ==================== events ====================
  function onRobot() {
    if (!ui.el) return;
    const s = sim();
    Object.assign(ui, { auto: null, testing: false, ident: [], inertia: [], level: [], results: [], start: [], range: null, rangeAxis: -1, drafts: {}, gainKey: '' });
    if (!s) return;
    const sel = App.state.sel;
    ui.axis = Number.isInteger(sel) && sel >= 0 && sel < s.n ? sel : clamp(ui.axis, 0, s.n - 1);
    ui.$.axis.innerHTML = s.rb.joints.map((j, k) => { const n = String(j.name || ''); return `<option value="${k}">${axisName(k)}${n && n.toUpperCase() !== axisName(k) ? ' ' + esc(n) : ''}</option>`; }).join('');
    autoMsg(''); testMsg(''); gainMsg('');
    refresh(); renderResult();
  }
  App.on('robot', onRobot);
  App.on('select', sel => {
    const s = sim();
    if (!ui.el || !s || !(sel >= 0 && sel < s.n) || sel === ui.axis) return;
    ui.axis = sel; ui.drag = false;
    if (!ui.auto) autoMsg('');
    if (!ui.testing) testMsg('');
    ui.$.size.parentElement.classList.remove('bad');
    refresh(); renderResult();
  });
  App.on('config', () => { if (sim()) refresh(); });
  App.on('user', () => { if (sim()) refresh(); });
  App.on('tune', onTune);
  App.on('step', onStep);
  App.on('resize', () => { ui.dirty = true; });
  App.on('live', () => {
    if (!ui.el || !sim()) return;
    if (ui.auto) stepAuto(); // continues while another tab is open
    if (vis()) live();
  });
  App.on('frame', () => { if (ui.dirty && ui.el && sim() && vis()) { ui.dirty = false; draw(); } });

  App.Tuning = { build };
})();
