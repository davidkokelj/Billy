// Automated regression test of the ArmCtrl core (dynamics, control, alarms, import, presets).
// Usage (development only): load this file into the running app and call `await App.runSelfTest()`.
'use strict';
(function () {
  const R2D = App.R2D, RB = App.Robot, V = App.V;
  App.runSelfTest = async function () {
    const results = [];
    const check = (name, ok, info) => results.push({ name, ok: !!ok, info: info === undefined ? '' : info });
    const ticks = (s, n) => { for (let i = 0; i < n; i++) s.tick(); };

    check('SHA-256 of "abc"', App.Auth.selfTest());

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
      cfg.forEach((c, k) => App.Params.KEYS.forEach(key => { const e = App.Params.validate(key, c[key], c, sim0.hw[k]); if (e) errs.push(`J${k + 1}.${key}`); }));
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
          const e = s.startStepTest(k, 10, 2.5) && s.startStepTest(k, -10, 2.5); ticks(s, 2600);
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
      s.setManual(1, s.ax[1].manOut - 3); ticks(s, 250); s.setMode(1, 'AUTO'); ticks(s, 1);
      check('MANUAL → AUTO bumpless', Math.abs(s.ax[1].err) < 0.01);
      const c = s.cfg.map(x => Object.assign({}, x)); c[0].maxTorque = 1; s.setConfig(c); s.setTarget(0, 90); ticks(s, 1500);
      check('Saturation and position error alarms', ['SAT', 'POSERR'].every(t => s.alarms.some(a => a.type === t && a.axis === 0 && a.active)));
      c[0].maxTorque = App.Sim.defaults(RB.create(rb.def))[0].maxTorque; s.setConfig(c); ticks(s, 6000);
      check('Alarms return to normal', !s.alarms.some(a => a.axis === 0 && a.active));
      s.ackAll();
      check('Acknowledge removes cleared alarms', s.alarms.length === 0, s.alarms.map(a => a.type).join(','));
      const c2 = s.cfg.map(x => Object.assign({}, x)); c2[2].maxDeg = s.q[2] * R2D - 10; s.setConfig(c2); ticks(s, 100);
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
      s.setConfig(c2); s.reset(true); s.start(); ticks(s, 100);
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
    // arm geometry (App.Design)
    for (const id of App.Library.ids()) {
      const V = App.V, def = App.Library.get(id), L0 = App.Design.links(def, null), rb0 = RB.create(def);
      check(`${id}: 7 parts, original geometry kept`, L0.length === 7 && App.Design.apply(def, null) === def && App.Design.apply(def, L0.map(l => l.original)) === def);
      const want = L0.map(l => (l.editable ? l.original * 1.3 : null)), d2 = App.Design.apply(def, want), rb2 = RB.create(d2);
      const L2 = App.Design.links(d2, null), T0 = RB.fk(rb0, rb0.home), T2 = RB.fk(rb2, rb0.home);
      const lerr = Math.max(...L0.map((l, i) => Math.abs(L2[i].original - (l.editable ? l.original * 1.3 : l.original))));
      check(`${id}: link lengths ×1.3 are applied`, lerr < 1e-6, `error ${lerr.toExponential(1)} mm`);
      // axis distances in the pose, computed independently from the forward kinematics
      let ferr = 0; for (let i = 1; i < 6; i++) { const a = V.len(V.sub(T0[rb0.dofs[i]].t, T0[rb0.dofs[i - 1]].t)), b = V.len(V.sub(T2[rb2.dofs[i]].t, T2[rb2.dofs[i - 1]].t)); if (L0[i].editable) ferr = Math.max(ferr, Math.abs(b - a * 1.3)); }
      check(`${id}: axes move by the new lengths`, ferr < 1e-9, ferr.toExponential(1));
      check(`${id}: weights unchanged, inertia physical`, d2.bodies.every((b, i) => { const I = b.inertia; return b.mass === def.bodies[i].mass && (!b.mass || I[0] > 0 && I[4] > 0 && I[8] > 0 && I[0] + I[4] >= I[8] - 1e-9 && I[4] + I[8] >= I[0] - 1e-9 && I[0] + I[8] >= I[4] - 1e-9 && Math.abs(I[1] - I[3]) < 1e-9); }));
      const s = new App.Sim.Sim(rb2, App.Sim.defaults(rb2), 0); s.start(); ticks(s, 1500);
      const h = Math.max(...Array.from(s.q).map((x, k) => Math.abs(x * R2D - s.ax[k].target)));
      check(`${id}: lengthened arm holds its position`, s.running && h < 0.05, `${h.toFixed(4)}°`);
      const g1 = RB.gravity(rb0, rb0.home), heavy = RB.create(Object.assign({}, def, { bodies: def.bodies.map((b, i) => (i === rb0.dofs[2] ? Object.assign({}, b, { mass: b.mass * 2 }) : b)) })), g2 = RB.gravity(heavy, rb0.home);
      check(`${id}: weight changes the load`, Math.abs(g2[1] - g1[1]) > 1e-3 || Math.abs(g2[2] - g1[2]) > 1e-3);
    }
    { // a stretched solid box must get the inertia of the longer box
      const box = (m, a, b, c) => [m * (b * b + c * c) / 12, 0, 0, 0, m * (a * a + c * c) / 12, 0, 0, 0, m * (a * a + b * b) / 12];
      const J = { name: 'j', type: 'revolute', R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0.4], axis: [0, 1, 0], lo: -1, hi: 1, effort: 1, velocity: 1, damping: 0, friction: 0 };
      const d = { bodies: [{ name: 'a', parent: -1, mass: 3, com: [0, 0, 0.2], inertia: box(3, 0.1, 0.2, 0.4), visuals: [] }, { name: 'b', parent: 0, mass: 1, com: [0, 0, 0], inertia: box(1, 1, 1, 1), visuals: [], joint: J }], tcp: { body: 1, point: [0, 0, 0] }, reach: 1, home: [0] };
      const r = App.Design.apply(d, [600, null]).bodies[0], ref = box(3, 0.1, 0.2, 0.6);
      check('Stretched box has the exact inertia', r.inertia.every((x, i) => Math.abs(x - ref[i]) < 1e-9) && Math.abs(r.com[2] - 0.3) < 1e-9);
    }
    { // project files
      const P = App.Projects, id = App.Library.ids()[0], def = App.Library.get(id), rb = RB.create(def);
      const p = P.create({ name: 'Test', robotId: id, robotName: def.name }), cfg = App.Sim.defaults(rb);
      check('Project: new record is valid', P.validate(p) === null, P.validate(p) || '');
      p.axes = cfg.map(c => { const o = {}; App.Params.KEYS.forEach(k => { o[k] = c[k]; }); return o; });
      p.program = { id: 'prg-1', name: 'JOB1', src: 'NOP\nEND\n', pos: { P001: [0, 1, 2, 3, 4, 5] } }; p.extra = 'x';
      const r = P.fromFile(P.toFile(p, def)).record;
      check('Project: file round trip', r.axes.every((c, k) => App.Params.KEYS.every(x => c[x] === p.axes[k][x])) && JSON.stringify([r.program, r.name]) === JSON.stringify([p.program, p.name]) && r.id !== p.id && !('extra' in r));
      const refused = f => { const c = JSON.parse(JSON.stringify(p)); f(c); return !!P.validate(c); };
      check('Project: damaged records are refused', refused(c => { c.axes[2].kp = -1; }) && refused(c => { c.axes.pop(); }) && refused(c => { c.program.pos.P001 = [1]; }) && refused(c => { c.thumb = 'javascript:x'; }) && refused(c => { c.lengths = 5; }) && refused(c => { c.env = '"><b>'; }));
      let bad = 0; for (const t of ['', '{}', '[1]', '{"format":"armctrl-program"}']) try { P.fromFile(t); } catch (e) { bad++; }
      check('Project: wrong files are refused', bad === 4);
    }
    // version 1.1: collision protection, industrial control, tuning, program library
    for (const id of App.Library.ids()) {
      const rb = RB.create(App.Library.get(id)), T = App.Tune;
      let me = 0; for (let i = 0; i < 20; i++) { const q = rb.home.map((x, k) => x + Math.sin(i * 7 + k * 3)), A = RB.massMatrix(rb, q), B = RB.massMatrixRnea(rb, q); A.forEach((x, j) => { me = Math.max(me, Math.abs(x - B[j])); }); }
      check(`${id}: both mass matrix methods agree`, me < 1e-10, me.toExponential(1));
      const s = new App.Sim.Sim(rb, App.Sim.defaults(rb), rb.payloadMax);
      check(`${id}: home position is free`, !s.col.hit(rb.home) && s.col.pairs.length > 10, `${s.col.pairs.length} pairs`);
      check(`${id}: default gains have a stiffness level`, s.cfg.every(c => T.level(c, 1, 'pid') === T.DEFAULT && T.level(c, 1, 'cascade') === T.DEFAULT));
      s.setControl('cascade'); s.start(); ticks(s, 500);
      const hold = Math.max(...s.ax.map(a => Math.abs(a.err)));
      const e = s.moveTo(rb.home.map((x, k) => x * R2D + [25, 8, -8, 20, 15, 30][k])); let f = 0;
      for (let i = 0; i < 2500; i++) { s.tick(); s.ax.forEach(a => { f = Math.max(f, Math.abs(a.err)); }); }
      check(`${id}: cascade follows a move`, !e && hold < 0.01 && f < 0.6 && Math.max(...s.ax.map(a => Math.abs(a.err))) < 0.01 && !s.alarms.length, e || `following error ${f.toFixed(3)}°`);
      const old = s.tau.slice(); s.setControl('pid'); ticks(s, 1); let jump = 0; s.tau.forEach((x, k) => { jump = Math.max(jump, Math.abs(x - old[k]) / s.cfg[k].maxTorque); });
      check(`${id}: control change is bumpless`, jump < 0.01, (jump * 100).toFixed(2) + ' %');
      // no step or target may lead into a collision
      ticks(s, 500); let bad = 0, refused = 0, contact = 0;
      for (let k = 0; k < 6; k++) {
        const r = s.safeRange(k);
        for (const d of [-100, 100]) {
          const to = s.ax[k].target + d, free = to >= r.lo && to <= r.hi, err = s.startTest(k, { kind: 'step', size: d, dur: 1 });
          if (err) refused++; else { if (!free) bad++; s.abortStep('test'); s.reset(); s.start(); ticks(s, 100); }
        }
      }
      check(`${id}: unsafe steps are refused`, !bad && refused > 0, `${refused} of 12 refused`);
      let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let run = 0; run < 14; run++) {
        if (!s.running) s.start();
        for (let j = 0; j < 3; j++) { const k = Math.floor(rnd() * 6), c = s.cfg[k]; s.setTarget(k, c.minDeg + rnd() * (c.maxDeg - c.minDeg)); }
        for (let i = 0; i < 500 && s.running; i++) { s.tick(); if (i % 10 === 0 && s.col.contact(Array.from(s.q))) contact++; }
      }
      check(`${id}: links never touch in random moves`, contact === 0);
      // every axis alone, to both ends of its range: arrives without an alarm
      let stops = 0;
      for (let k = 0; k < 6; k++) for (const end of [-999, 999]) {
        s.reset(true); s.alarms = []; s.start(); const to = s.setTarget(k, end); for (let i = 0; i < 12000 && (i < 1500 || Math.abs(s.ax[k].refv) > 0 || i % 1000); i++) s.tick(); ticks(s, 800);
        if (s.alarms.some(a => a.type === 'COLL') || Math.abs(s.q[k] * R2D - to) > 0.05) stops++;
      }
      check(`${id}: axes reach the ends of their free range`, !stops, `${12 - stops} of 12`);
      s.reset(true); s.start(); ticks(s, 200);
      let ev = null; const J = T.inertia(s, 4), te = s.startTune(4); App.on('tune', x => { if (App.selfTestTune) App.selfTestTune(x); }); App.selfTestTune = x => { ev = x; };
      for (let i = 0; i < 5000 && !ev; i++) s.tick();
      App.selfTestTune = null;
      check(`${id}: auto-tune finds the inertia`, !te && ev && !ev.error && Math.abs(ev.J / J - 1) < 0.05, te || (ev && (ev.error || `${(ev.J / J * 100).toFixed(1)} %`)));
    }
    { // a program path through the arm is refused before it starts
      const rb = RB.create(App.Library.get('ur-ur5e')), s = new App.Sim.Sim(rb, App.Sim.defaults(rb), 0), a = rb.home.map(x => x * R2D), b = a.slice(); b[1] = 0;
      const r = App.Program.plan(s, 'MOVJ', a, b, 50);
      check('Program path with a collision is refused', !!r.error && /Collision/.test(r.error), r.error);
      check('Move with a collision is refused', !s.start() && !!s.moveTo(b));
    }
    if (App.Programs) {
      const L = App.Programs, lib = App.Library.get('ur-ur5e'), r = L.create({ name: 'SELFTEST', robotId: lib.id, robotName: lib.name, src: 'NOP\nMOVJ P001 VJ=10.00\nEND', pos: { P001: [0, 1, 2, 3, 4, 5] } }), f = L.fromFile(L.toFile(r));
      check('Program file round trip', !L.validate(r) && f.src === r.src && JSON.stringify(f.pos) === JSON.stringify(r.pos) && f.id !== r.id);
      check('Program names are checked', !!L.nameError('') && !!L.nameError('<b>') && !L.nameError('Pick 1'));
    }
    { // files of version 1.0 have no cascade gains and no control type
      const P = App.Projects, def = App.Library.get(App.Library.ids()[0]), p = P.create({ name: 'Old', robotId: def.id, robotName: def.name });
      p.axes = App.Sim.defaults(RB.create(def)).map(c => { const o = {}; App.Params.KEYS.forEach(k => { if (!App.Params.GAINS.cascade.some(g => g.k === k)) o[k] = c[k]; }); return o; });
      check('Project of version 1.0 is accepted', P.validate(p) === null, P.validate(p) || '');
      check('Project: control type is checked', !!P.validate(Object.assign({}, p, { control: 'x' })) && !P.validate(Object.assign({}, p, { control: 'cascade' })));
    }
    // ---------- workstation, tools, projects (engine) ----------
    for (const id of App.Library.ids()) {
      const def = App.Library.get(id), rb0 = RB.create(def), tl = App.Tools.create('gripper'); tl.tcp = App.Tools.tip(tl); tl.set = true;
      const cell = App.Cell.template('pallet', rb0), mk = () => { const rb = RB.create(def); return new App.Sim.Sim(rb, App.Sim.defaults(rb), 0, { cell, tools: [tl], tool: 1 }); };
      const s = mk(), w = s.world, pl = s.planner(), at = pl.world.items.find(i => i.name === 'Box 1').T.t.slice(), home = Array.from(rb0.home, x => x * R2D);
      check(`${id}: templates are valid`, ['pick', 'pallet', 'weld'].every(t => !App.Cell.validate(App.Cell.template(t, rb0))));
      const q = App.Program.solve(pl, { p: V.add(at, [0, 0, 0.025]), R: App.M.rpy(Math.PI, 0, 0) }, home, { free: true }), way = [0, 0.01, 0.02, 0.03, 0.045, 0.06, 0.08, 0.1].map(z => q && App.Program.moved(pl, q, [0, 0, z])); // straight up in small moves
      const go = to => { const e = s.moveTo(to); for (let i = 0; i < 20000 && (i < 50 || s.ax.some(a => Math.abs(a.refv) > 0)); i++) s.tick(); ticks(s, 200); return e; };
      s.start(); const e1 = way.some(x => !x) || way.slice().reverse().map(go).find(e => e), e2 = w.hand(false); ticks(s, 1000); const held = w.holding && w.holding.name;
      ticks(s, 3000); const B2 = w.items.find(i => i.name === 'Box 2'), wait = V.len(V.sub(B2.T.t, at)); const e3 = way.map(go).find(e => e); ticks(s, 4000);
      check(`${id}: gripper takes a box from the conveyor`, !e1 && !e2 && !e3 && held === 'Box 1' && !s.alarms.length, String(e1 || e2 || e3 || held));
      check(`${id}: next box waits, then comes to the same place`, wait > 0.05 && V.len(V.sub(B2.T.t, at)) < 1e-4, `${(wait * 1000).toFixed(0)} mm`);
      s.setTarget(1, 170); const h = s.hit, p = h && s.col.where(h.pair, h.q);
      { // only a frame is changed: the held part and the other parts stay
        const c = JSON.parse(JSON.stringify(cell)), was = w.items.map(i => i.T.t.join()).join(); c.frames.push({ n: 9, name: 'Test', p: [100, 0, 0], r: [0, 0, 0] });
        const e = s.setCell(c); check(`${id}: changing a frame moves no part`, !e && !!w.holding && w.items.map(i => i.T.t.join()).join() === was && !!w.frame('UF9'), e || '');
      }
      check(`${id}: refused motion shows its place`, !!p && h.kind === 'refused' && p.d < 0.03 && p.p.every(Number.isFinite), h ? s.col.text(h.pair) : '');
      s.reset(true); check(`${id}: reset puts everything back`, !s.hit && !w.holding && w.items.every(i => !i.part || V.len(V.sub(i.T.t, i.home.t)) < 0.12));
    }
    {
      const def = App.Library.get('abb-irb120'), rec = App.Projects.create({ name: 'Test', robotId: def.id, robotName: def.name, demoId: 'pick', cell: App.Cell.template('pick', RB.create(def)), tools: [App.Tools.create('torch')], tool: 1 });
      const back = App.Projects.fromFile(App.Projects.toFile(rec, def)).record;
      check('Workstation, tools and demo stay in the file', ['demoId', 'cell', 'tools', 'tool'].every(k => JSON.stringify(back[k]) === JSON.stringify(rec[k])));
      check('Wrong workstation is refused', !!App.Projects.validate(Object.assign({}, rec, { cell: { objects: [{}] } })) && !!App.Projects.validate(Object.assign({}, rec, { demoId: '<b>' })));
    }
    for (const id of App.Library.ids()) { // a tool or an open gripper that would stand inside something is refused
      const def = App.Library.get(id), rb = RB.create(def), x = Math.round(def.reach * 0.55 * (def.reach < 10 ? 1000 : 1)), tl = App.Tools.create('gripper'); tl.tcp = App.Tools.tip(tl); tl.set = true;
      const mk = (cell, tool) => new App.Sim.Sim(rb, App.Sim.defaults(rb), 0, { cell: Object.assign({ name: 'T', frames: [] }, cell), tools: [tl], tool }), home = Array.from(rb.home, v => v * R2D);
      const put = (s, q) => { s.ax.forEach((a, k) => { a.ref = a.target = q[k]; a.refv = 0; s.q[k] = q[k] / R2D; s.qPrev[k] = s.q[k]; s.cfg[k].sp = q[k]; }); s.bumplessIntegrators(); };
      const t = mk({ objects: [{ id: 't', type: 'table', name: 'Table', size: [300, 300, 120], p: [x, 0, 0] }] }, 0), q = App.Program.solve(t.planner(), { p: [x / 1000, 0, 0.18], R: null }, home, { free: true });
      if (q) { put(t, q); t.start(); }
      const e = q && t.setTool(1); check(`${id}: tool without room is refused`, !!e && /no room/.test(e) && t.world.toolNo === 0, e || 'no position');
      const g = mk({ objects: [{ id: 'w', type: 'box', name: 'Wall', size: [60, 200, 120], p: [x + 45, 0, 0] }] }, 1); g.start(); g.world.hand(false); ticks(g, 1000);
      const r = App.Program.solve(g.planner(), { p: [x / 1000, 0, 0.1], R: null }, home, { free: true, turns: [0] }); if (r) put(g, r);
      const o = r && g.world.hand(true); check(`${id}: gripper without room stays closed`, !!o && /no room/.test(o) && g.world.opening === 0, o || 'no position');
    }
    const failed = results.filter(r => !r.ok);
    return { passed: results.length - failed.length, failed: failed.length, results };
  };
})();
