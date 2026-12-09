// Automated regression test of the ArmCtrl core (dynamics, control, alarms, import, presets).
// Usage (development only): load this file into the running app and call `await App.runSelfTest()`.
'use strict';
(function () {
  const R2D = App.R2D, RB = App.Robot;
  App.runSelfTest = async function () {
    const results = [];
    const check = (name, ok, info) => results.push({ name, ok: !!ok, info: info === undefined ? '' : info });
    const ticks = (s, n) => { for (let i = 0; i < n; i++) s.tick(); };

    check('SHA-256 of "abc"', App.selfTest());

    for (const id of App.Library.ids()) {
      const def = App.Library.get(id), rb = RB.create(def), n = rb.n;
      // RNEA gravity equals the gradient of the potential energy
      const q0 = rb.home.map((x, i) => x + 0.2 * i), g = RB.gravity(rb, q0), z = new Array(n).fill(0);
      let gerr = 0;
      for (let k = 0; k < n; k++) {
        const a = q0.slice(), b = q0.slice(); a[k] += 1e-6; b[k] -= 1e-6;
        gerr = Math.max(gerr, Math.abs((RB.energy(rb, a, z).pe - RB.energy(rb, b, z).pe) / 2e-6 - g[k]));
      }
      check(`${id}: gravity = dV/dq`, gerr < 1e-5, gerr.toExponential(2));
      // energy conservation of the free system converges with the step size
      const drift = h => {
        let q = rb.home.map((x, i) => x + 0.3 * Math.sin(i + 1)), qd = rb.home.map((_, i) => 0.5 * Math.cos(i));
        const E0 = RB.energy(rb, q, qd).total, qdd = new Array(n);
        for (let s = 0; s < 0.5 / h; s++) {
          const L = RB.massMatrix(rb, q); RB.cholesky(L, n);
          const b = RB.bias(rb, q, qd); RB.cholSolve(L, n, b.map(x => -x), qdd);
          for (let k = 0; k < n; k++) { qd[k] += qdd[k] * h; q[k] += qd[k] * h; }
        }
        return Math.abs(RB.energy(rb, q, qd).total - E0);
      };
      const d1 = drift(4e-4), d2 = drift(1e-4);
      check(`${id}: energy drift converges`, d2 < d1 / 2.5 && d2 < 0.05, `${d1.toFixed(4)} J → ${d2.toFixed(4)} J`);

      // defaults are valid
      const cfg = App.Sim.defaults(rb), errs = [];
      const sim0 = new App.Sim.Sim(rb, cfg, 0);
      cfg.forEach((c, k) => App.UI.KEYS.forEach(key => { const e = App.UI.validate(k, key, c[key], c, sim0.hw[k]); if (e) errs.push(`J${k + 1}.${key}`); }));
      check(`${id}: default parameters valid`, !errs.length, errs.join(', '));

      for (const pl of [0, rb.payloadMax]) {
        const s = new App.Sim.Sim(RB.create(def), cfg, pl);
        s.start(); ticks(s, 1000);
        const hold = Math.max(...Array.from(s.q).map((x, k) => Math.abs(x * R2D - s.ax[k].target)));
        check(`${id} @${pl} kg: holds home under gravity`, hold < 0.01, hold.toFixed(4) + '°');
        for (let k = 0; k < s.n; k++) s.setTarget(k, s.ax[k].target + 30);
        let peak = 0;
        for (let i = 0; i < 5000; i++) { s.tick(); s.ax.forEach(a => { peak = Math.max(peak, Math.abs(a.err)); }); }
        const fin = Math.max(...Array.from(s.q).map((x, k) => Math.abs(x * R2D - s.ax[k].target)));
        check(`${id} @${pl} kg: 30° move of all axes`, peak < 3 && fin < 0.05 && !s.alarms.length, `peak error ${peak.toFixed(2)}°, final ${fin.toFixed(3)}°, alarms ${s.alarms.length}`);
        const st = [];
        for (let k = 0; k < s.n; k++) {
          const e = s.startStepTest(k, 10, 2.5); ticks(s, 2600);
          const r = s.stepResult;
          st.push(e ? 'ERR' : r);
        }
        check(`${id} @${pl} kg: step tests`, st.every(r => r !== 'ERR' && r.overshoot < 25 && r.settle != null && r.settle < 2.3),
          st.map(r => r === 'ERR' ? 'ERR' : `${r.overshoot.toFixed(0)}%/${r.settle == null ? '—' : r.settle.toFixed(2)}s`).join(' '));
      }
    }

    // state machine and alarms
    {
      const rb = RB.create(App.Library.get('kuka-kr6-r900')), s = new App.Sim.Sim(rb, App.Sim.defaults(rb), 0);
      s.start(); s.setTarget(1, -60); ticks(s, 800);
      const q1 = Array.from(s.q); s.setEstop(true);
      check('E-STOP stops and freezes', !s.running && s.advance(0.5) === 0 && Array.from(s.q).every((x, i) => x === q1[i]) && s.start() !== null);
      s.setEstop(false); s.start(); ticks(s, 300);
      check('E-STOP release is bumpless', Math.abs(s.ax[1].err) < 0.01 && s.activeAlarms() === 0, s.ax[1].err.toFixed(4));
      const out0 = s.tau[1] / s.cfg[1].maxTorque * 100; s.setMode(1, 'MAN'); ticks(s, 1);
      check('AUTO → MANUAL bumpless', Math.abs(s.ax[1].out - out0) < 0.5, `${out0.toFixed(2)} → ${s.ax[1].out.toFixed(2)} %`);
      s.setManual(1, s.ax[1].manOut + 5); ticks(s, 500); s.setMode(1, 'AUTO'); ticks(s, 1);
      check('MANUAL → AUTO bumpless', Math.abs(s.ax[1].err) < 0.01);
      const c = s.cfg.map(x => Object.assign({}, x)); c[0].maxTorque = 1; s.setConfig(c); s.setTarget(0, 90); ticks(s, 1500);
      check('Saturation and position error alarms', ['SAT', 'POSERR'].every(t => s.alarms.some(a => a.type === t && a.axis === 0 && a.active)));
      c[0].maxTorque = App.Sim.defaults(RB.create(rb.def))[0].maxTorque; s.setConfig(c); ticks(s, 6000);
      check('Alarms return to normal', !s.alarms.some(a => a.axis === 0 && a.active));
      s.ackAll();
      check('Acknowledge removes cleared alarms', s.alarms.length === 0, s.alarms.map(a => a.type).join(','));
      const c2 = s.cfg.map(x => Object.assign({}, x)); c2[2].maxDeg = s.q[2] * R2D - 10; s.setConfig(c2); ticks(s, 300);
      check('Soft limit alarm and target clamp', s.alarms.some(a => a.type === 'SOFTLIM' && a.active) && s.ax[2].target <= c2[2].maxDeg);
      const c3 = s.cfg.map(x => Object.assign({}, x)); c3[5].kp = 1e6; c3[5].kd = 1e6; c3[5].maxTorque = 1e6; s.setConfig(c3); s.setTarget(5, s.ax[5].target + 20);
      for (let i = 0; i < 500 && s.running; i++) s.tick();
      check('Instability detected and simulation stopped', !s.running && Array.from(s.q).every(Number.isFinite) && s.alarms.some(a => a.type === 'DYN'));
      {
        const s2 = new App.Sim.Sim(RB.create(rb.def), App.Sim.defaults(rb), 0);
        s2.setMode(1, 'MAN'); s2.start(); ticks(s2, 1000);
        check('MANUAL before start holds the axis', Math.abs(s2.q[1] * R2D - s2.rb.home[1] * R2D) < 0.5, (s2.q[1] * R2D).toFixed(3) + '°');
      }
      s.reset(true);
      check('Reset clears state, unacknowledged alarms stay listed', s.t === 0 && s.rec.count === 0 && s.activeAlarms() === 0 && s.alarms.every(a => !a.acked));
      s.start(); ticks(s, 100);
      const csv = s.csv().trim().split('\n');
      check('CSV export', csv.length === 11 && csv[0].split(',').length === 1 + 6 * 5, `${csv.length} lines`);
    }

    // URDF import
    {
      const names = ['testbot.urdf', 'meshes/Base.STL', 'meshes/link1.stl', 'meshes/link2.obj', 'meshes/link3.stl'];
      const files = await Promise.all(names.map(async n => new File([await (await fetch('testdata/testbot/' + n, { cache: 'no-store' })).blob()], n.split('/').pop())));
      const r = await App.Urdf.importFiles(files);
      check('URDF import (binary STL, ASCII STL, OBJ)', r.report.meshes === 4 && r.def.bodies.length === 5 && r.report.dofs.length === 3, `${r.report.triangles} triangles, reach ${(r.def.reach * 1000).toFixed(0)} mm`);
      check('Missing mass estimated from mesh', Math.abs(r.def.bodies[3].mass - 0.9) < 1e-3, r.def.bodies[3].mass.toFixed(4) + ' kg');
      const rb = RB.create(r.def), T = RB.fk(rb, [0, 0, 0]), tcp = App.Tf.apply(T[rb.tcp.body], rb.tcp.point);
      check('Imported kinematics', Math.abs(tcp[0] - 0.65) < 1e-9 && Math.abs(tcp[2] - 0.3) < 1e-9, tcp.map(x => x.toFixed(3)).join(' '));
      const s = new App.Sim.Sim(rb, App.Sim.defaults(rb), 0); s.start();
      s.setTarget(0, 40); s.setTarget(1, 30); s.setTarget(2, -60); ticks(s, 4000);
      check('Imported robot is controlled', Math.abs(s.q[1] * R2D - 30) < 0.05 && !s.alarms.length, Array.from(s.q).map(x => (x * R2D).toFixed(2)).join(' '));
      const txt = await files[0].text(), bad = async (f, re) => { try { await App.Urdf.importFiles(f); return false; } catch (e) { return re.test(e.message); } };
      check('Rejects prismatic joint', await bad([new File([txt.replace('type="continuous"', 'type="prismatic"')], 'a.urdf')], /prismatic/));
      check('Rejects invalid XML', await bad([new File(['<robot><link></robot'], 'a.urdf')], /not valid XML/));
      check('Rejects corrupt mesh with its name', await bad([new File([txt], 'a.urdf'), new File(['garbage'], 'link1.stl')], /link1\.stl/));
      const mr = await App.Urdf.importFiles([new File([txt], 'a.urdf')]);
      check('Reports missing meshes', mr.report.missing.length === 4);
    }
    // inverse kinematics and robot programs
    {
      const K = App.Kin, PR = App.Program, V = App.V, D = App.D;
      for (const id of App.Library.ids()) {
        const rb = RB.create(App.Library.get(id)), s = new App.Sim.Sim(rb, App.Sim.defaults(rb), 0);
        const lo = s.cfg.map(c => c.minDeg * D), hi = s.cfg.map(c => c.maxDeg * D);
        const qT = rb.home.map((x, i) => x + 0.15 * Math.sin(i + 1)), T = K.tcp(rb, qT);
        const ik = K.ik(rb, { p: T.p, R: T.R }, rb.home, { lo, hi }), T2 = ik.ok && K.tcp(rb, ik.q);
        check(`${id}: IK round trip`, ik.ok && V.len(V.sub(T2.p, T.p)) < 1e-6 && K.rotAngle(T2.R, T.R) < 1e-5, ik.ok ? `${(V.len(V.sub(T2.p, T.p)) * 1e6).toFixed(3)} µm` : 'no solution');
        const H = K.tcp(rb, rb.home), sc = Math.min(1, rb.reach / 0.6);
        const at = d => { const r = K.ik(rb, { p: V.add(H.p, d.map(x => x * sc)), R: H.R }, rb.home, { lo, hi }); return r.ok ? r.q.map(x => x * R2D) : null; };
        const a = at([0, -0.1, -0.08]), b = at([0, 0.1, -0.08]), c = at([-0.1, 0, -0.08]);
        if (!(a && b && c)) { check(`${id}: demo positions reachable`, false); continue; }
        const tcpD = q => K.tcp(rb, q.map(x => x * D)).p;
        const L = PR.plan(s, 'MOVL', a, b, 100);
        let dl = 0, vmax = 0;
        if (L.traj) {
          const A = tcpD(a), u = V.nrm(V.sub(tcpD(b), A)), N = 400;
          for (let i = 0; i <= N; i++) {
            const p = tcpD(L.traj.eval(L.traj.T * i / N).q), w = V.sub(p, A);
            dl = Math.max(dl, V.len(V.sub(w, V.mul(u, V.dot(w, u)))));
            if (i) vmax = Math.max(vmax, V.len(V.sub(p, tcpD(L.traj.eval(L.traj.T * (i - 1) / N).q))) / (L.traj.T / N));
          }
        }
        check(`${id}: MOVL straight, speed V`, L.traj && dl < 1e-5 && (L.traj.limited || Math.abs(vmax * 1000 - 100) < 1), L.error || `dev ${(dl * 1e3).toFixed(4)} mm, ${(vmax * 1000).toFixed(1)} mm/s`);
        const C = PR.plan(s, 'MOVC', b, a, 100, c), cc = K.circle3(tcpD(b), tcpD(c), tcpD(a));
        let dc = 0;
        if (C.traj) for (let i = 0; i <= 200; i++) dc = Math.max(dc, Math.abs(V.len(V.sub(tcpD(C.traj.eval(C.traj.T * i / 200).q), cc.c)) - cc.r));
        check(`${id}: MOVC on the circle`, C.traj && dc < 1e-5, C.error || `dev ${(dc * 1e3).toFixed(4)} mm`);
        // run a short job through the simulation and check that it ends at the taught position
        const runner = new PR.Runner(); runner.attach(s);
        runner.setProgram({ name: 'T', robotId: rb.id, src: 'MOVJ P001 VJ=50.00\nMOVL P002 V=200.0\nTIMER T=0.20\nEND\n', pos: { P001: a, P002: b } });
        s.start(); const e = runner.run(false);
        for (let i = 0; i < 20000 && runner.state === 'run'; i++) s.tick();
        ticks(s, 1500);
        const err = Math.max(...b.map((x, k) => Math.abs(s.q[k] * R2D - x)));
        check(`${id}: job runs to the end`, !e && runner.state === 'end' && err < 0.05 && !s.alarms.some(x => x.sev === 'ALARM'), e || `${runner.state}, final error ${err.toFixed(3)}°`);
      }
      const P = { P001: [0, 0, 0, 0, -90, 0] }, perr = src => PR.parse(src, P).errors.map(x => x.line);
      check('Parser: syntax, labels, MOVC groups', perr('MOVJ P001 VJ=200') + '' === '0' && perr('MOVC P001 V=10\nMOVC P001 V=10') + '' === '0'
        && perr('JUMP *X\nFOO\nMOVL P009 V=10') + '' === '0,1,2' && perr("*A\n' c\nMOVJ P001 VJ=10.00\nTIMER T=1\nJUMP *A\nEND") + '' === '');
    }
    const failed = results.filter(r => !r.ok);
    return { passed: results.length - failed.length, failed: failed.length, results };
  };
})();
