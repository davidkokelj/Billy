// Application start-up, robot loading, autosave and the main loop.
'use strict';
(function () {
  const { $ } = App, S = App.Store, ui = App.UI;
  App.state = { rb: null, sim: null, viewer: null };

  // startup self-test of the password hash
  App.selfTest = () => App.sha256('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

  function saveCfg() {
    const s = App.state.sim; if (!s) return;
    S.ls.set('cfg.' + s.rb.id, { payload: s.payload, axes: s.cfg.map((c, k) => Object.assign({}, c, { mode: s.ax[k].mode })) });
    S.ls.set('last', s.rb.id);
  }
  App.saveCfg = saveCfg;
  let saveTimer = 0;
  App.on('changed', () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveCfg, 400); });

  function savedCfg(rb, defs) {
    const d = S.ls.get('cfg.' + rb.id, null);
    if (!d || !Array.isArray(d.axes) || d.axes.length !== rb.n) return null;
    const hw = rb.joints.map(j => ({ lo: j.lo * App.R2D, hi: j.hi * App.R2D, vel: (j.velocity > 0 ? j.velocity : Math.PI) * App.R2D }));
    const out = [];
    for (let k = 0; k < rb.n; k++) {
      const c = Object.assign({}, defs[k]);
      for (const key of ui.KEYS) { const v = Number(d.axes[k][key]); if (!Number.isFinite(v)) return null; c[key] = v; }
      for (const key of ui.KEYS) if (ui.validate(k, key, c[key], c, hw[k])) return null;
      c.mode = 'AUTO'; // always start in AUTO: a restored MANUAL mode with 0 % output would let the axis fall
      out.push(c);
    }
    return { axes: out, payload: Number(d.payload) >= 0 ? Number(d.payload) : 0 };
  }

  App.loadRobot = function (id) {
    const def = ui.getDef(id);
    if (!def) { App.toast(`Robot "${id}" is not available.`, 'error'); return false; }
    let rb, sim;
    try {
      rb = App.Robot.create(def);
      const defs = App.Sim.defaults(rb), sv = savedCfg(rb, defs);
      sim = new App.Sim.Sim(rb, sv ? sv.axes : defs, sv ? sv.payload : 0);
      sim.events.length = 0;
      sim.log('EVENT', -1, `Robot loaded: ${rb.name}${sv ? ' (saved parameters restored)' : ' (default parameters)'}`);
    } catch (e) {
      console.error(e);
      App.toast(`Robot "${def.name}" could not be loaded: ${e.message}`, 'error', 8000);
      return false;
    }
    const old = App.state.sim;
    if (old) { old.stop(); old.hook = null; old.onAbort = null; }
    App.state.rb = rb; App.state.sim = sim;
    App.state.viewer.setRobot(rb);
    ui.onRobot();
    App.ProgUI.loadForRobot();
    App.Anim.onRobot();
    S.ls.set('last', rb.id);
    return true;
  };

  // ---------- main loop ----------
  let last = performance.now(), lastUi = 0, lastProg = 0, lastJog = 0, lastTrend = 0, rtAcc = { real: 0, sim: 0, t: 0 };
  function frame(now) {
    const dt = (now - last) / 1000; last = now;
    const s = App.state.sim, v = App.state.viewer;
    if (s) {
      const t0 = s.t;
      const steps = s.advance(dt);
      if (steps && !App.Anim.replaying) v.setPose(s.q);
      App.Anim.frame(Math.min(dt, 0.1));
      if (steps && s.ext && now - lastProg > 100) { lastProg = now; App.ProgUI.refresh(); }
      if (now - lastJog > 100) { lastJog = now; App.ProgUI.tick(); }
      if (s.running) { rtAcc.real += dt; rtAcc.sim += s.t - t0; } else { rtAcc.real = 0; rtAcc.sim = 0; $('#fRt').textContent = 'RT —'; }
      if (rtAcc.real >= 1) { $('#fRt').textContent = s.running ? `RT ${(rtAcc.sim / rtAcc.real * 100).toFixed(0)} %` : 'RT —'; rtAcc.real = 0; rtAcc.sim = 0; }
      if (now - lastUi > 100) { lastUi = now; ui.refreshLive(); }
      if (App.Panels.isVisible('trend') && (ui.trendDirty || (s.running && !$('#trFreeze').checked)) && now - lastTrend > 50) {
        lastTrend = now; ui.trendDirty = false;
        const frozen = $('#trFreeze').checked;
        const lastS = App.Charts.drawTrend($('#cvTrend'), s, ui.sel, +$('#trWin').value, frozen ? (ui.freezeT || s.t) : s.t);
        $('#lgSp').textContent = lastS ? App.fmt(lastS[1], 2) + '°' : '—';
        $('#lgPv').textContent = lastS ? App.fmt(lastS[2], 2) + '°' : '—';
        $('#lgOut').textContent = lastS ? App.fmt(lastS[3], 1) + ' %' : '—';
      }
      if (App.Panels.isVisible('step') && ui.stepDirty) { ui.stepDirty = false; App.Charts.drawStep($('#cvStep'), ui.lastStep); }
    }
    v.render();
    requestAnimationFrame(frame);
  }

  async function start() {
    ui.init();
    App.Shell.init();
    if (!App.selfTest()) { App.toast('Self-test of the password hash failed. Engineer login is disabled.', 'error', 10000); $('#bUser').disabled = true; }
    try { App.state.viewer = new App.Viewer($('#view')); }
    catch (e) { $('#viewMsg').textContent = '3D view unavailable: ' + e.message; $('#viewMsg').classList.add('on'); throw e; }
    App.state.viewer.onSelect = k => ui.selectAxis(k);
    new ResizeObserver(() => { ui.trendDirty = true; ui.stepDirty = true; }).observe($('#cvTrend').parentElement);
    new ResizeObserver(() => { ui.stepDirty = true; }).observe($('#cvStep').parentElement);
    await ui.fillRobotSelect();
    const lastId = S.ls.get('last', null);
    if (!(lastId && ui.getDef(lastId) && App.loadRobot(lastId))) App.loadRobot(App.Library.ids()[0]);
    window.addEventListener('beforeunload', saveCfg);
    requestAnimationFrame(frame);
  }
  window.addEventListener('DOMContentLoaded', () => { start().catch(e => { console.error(e); App.toast('Start-up error: ' + e.message, 'error', 10000); }); });
})();
