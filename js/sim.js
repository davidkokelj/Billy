// Simulation: joint controllers (single-loop PID or industrial cascade), motion profiles, rigid-body dynamics,
// collision protection, alarms, recorder, controller tests and load identification.
'use strict';
(function () {
  const { D, R2D, clamp, V } = App, RB = App.Robot;
  const DT = 0.001, SUB = 2, REC_EVERY = 10, CAP = 60000, NF = 5;
  const round = (x, d) => { const p = 10 ** d; return Math.round(x * p) / p; };
  const sig = (x, s) => (x === 0 ? 0 : Number(x.toPrecision(s)));
  const ceil2 = x => { if (!(x > 0)) return 1; const p = 10 ** (Math.floor(Math.log10(x)) - 1); return Math.ceil(x / p) * p; };

  // default per-axis configuration (UI units: degrees, N·m, kg)
  // gains are tuned for the rated payload (point mass at the TCP), like a real controller
  function defaults(rb) {
    RB.setDynamics(rb, null, rb.payloadMax);
    const q = rb.home, n = rb.n, M0 = RB.massMatrix(rb, q), T = RB.fk(rb, q);
    RB.setDynamics(rb, null, 0);
    return rb.dofs.map((bi, k) => {
      const J = rb.bodies[bi].joint, o = T[bi].t;
      // worst-case static torque: masses at their current distance from the axis line
      const ax = App.M.mv(T[bi].R, J.axis), arm = p => V.len(V.cross(ax, V.sub(p, o)));
      let tg = 0;
      RB.subtree(rb, bi).forEach(b => { tg += rb.dyn.m[b] * RB.G * arm(App.Tf.apply(T[b], rb.dyn.com[b])); });
      if (rb.payloadMax > 0 && RB.subtree(rb, bi).includes(rb.tcp.body)) tg += rb.payloadMax * RB.G * arm(App.Tf.apply(T[rb.tcp.body], rb.tcp.point));
      // (rb.dyn is the payload-free model here, so the payload is added explicitly above)
      const Mkk = Math.max(M0[k * n + k], 1e-6);
      const motorJ = Math.max(0.002, round(0.3 * Mkk, 4));
      // w (for torque and friction) is at least 20 rad/s and is raised (up to 60 rad/s) until the full static load gives
      // less than 2° of P-error. The controller gains come from the same formulas as the tuning (js/tune.js).
      const Jeff = Mkk + motorJ, z = 1;
      const w = clamp(Math.sqrt(tg / (Jeff * 2 * D)), 20, 60);
      const maxTorque = J.effort > 0 ? J.effort : ceil2(2.5 * tg + Jeff * w * w * 0.35 + 0.5);
      const velDeg = (J.velocity > 0 ? J.velocity : 180 * D) * R2D;
      // soft limits rounded inwards to 0.1° so that they always lie inside the hard limits
      const lo = Math.ceil(J.lo * R2D * 10 - 1e-6) / 10, hi = Math.floor(J.hi * R2D * 10 + 1e-6) / 10;
      return Object.assign(App.Tune.gains(Jeff, App.Tune.DEFAULT), {
        sp: round(q[k] * R2D, 1), mode: 'AUTO',
        // acceleration limited so that the inertial lag a / w^2 of the PID loop stays below about 1°
        maxSpeed: round(velDeg * 0.5, 1), maxAccel: round(Math.min(velDeg * 1.5, 400), 0),
        mass: round(rb.bodies[bi].mass || 0, 3), motorJ,
        viscous: J.damping > 0 ? J.damping : sig(0.1 * 2 * z * w * Jeff, 3),
        coulomb: J.friction > 0 ? J.friction : sig(0.01 * maxTorque, 3),
        dist: 0, minDeg: lo, maxDeg: hi, maxTorque, errAlarm: 3, speedWarn: 80,
      });
    });
  }

  class Sim {
    // opt: { cell, tools, tool } workstation, list of tools and active tool number (all optional)
    constructor(rb, cfg, payload = 0, opt = {}) {
      this.rb = rb; this.n = rb.n;
      this.cfg = cfg.map(c => Object.assign({}, c));
      this.payload = payload;
      this.hw = rb.joints.map(j => ({ lo: j.lo * R2D, hi: j.hi * R2D, vel: (j.velocity > 0 ? j.velocity : Math.PI) * R2D }));
      this.q = new Float64Array(this.n); this.qPrev = new Float64Array(this.n); this.qd = new Float64Array(this.n); this.tau = new Float64Array(this.n);
      this.alarms = []; this.events = []; this.alarmSeq = 0;
      this.rec = { t: new Float64Array(CAP), d: new Float32Array(CAP * this.n * NF), head: 0, count: 0 };
      this.stepResult = null; this.control = 'pid'; this.lastLimit = null; this.tune = null;
      this.world = new App.World(rb, opt.cell, opt.tools, opt.tool); this.world.sim = this;
      this.jog = null; // motion by hand, see js/jog.js
      this.col = new App.Collide.Model(rb); this.col.setWorld(this.world);
      this.hit = null; this.limitHit = []; // last collision and soft limits that ended a motion, see refused() and atLimit()
      this.col.onHit = (p, q) => { if (!this.quiet) this.refused(p, q); };
      this.applyDynamics();
      this.reset(true);
    }
    applyDynamics() { this.loadRev = this.world.loadRev; RB.setDynamics(this.rb, this.cfg.map(c => c.mass), this.payload, this.world.loads()); }
    // the weight at the flange changed (tool, held part): the controllers take the new weight over at once
    reload() {
      const q = Array.from(this.q), g0 = RB.gravity(this.rb, q);
      this.applyDynamics();
      RB.gravity(this.rb, q).forEach((g, k) => {
        const s = this.ax[k], c = this.cfg[k], d = g - g0[k];
        if (c.ki > 0) s.I = clamp(s.I + d / c.ki, -c.maxTorque / c.ki, c.maxTorque / c.ki);
        s.Iv = clamp(s.Iv + d * (1 - c.tff / 100), -c.maxTorque, c.maxTorque); s.uf += d;
      });
    }

    // ---------- workstation and tool ----------
    // error text while the tool or the workstation may not be changed, or null
    locked() {
      if (this.jog) return 'The arm is being moved by hand.';
      if (this.ext) return 'A program is running.';
      if (this.tune) return 'Auto-tune is running.';
      if (this.ax.some(a => a.step)) return 'A test is running.';
      if (this.running && (this.ax.some(a => a.refv !== 0) || this.qd.some(v => Math.abs(v) * R2D > 0.2))) return 'Wait until the arm stands still.';
      return null;
    }
    changed(what) { this.reload(); this.lim = null; if (what) this.log('EVENT', -1, what); App.emit('tool'); }
    toolText() { const w = this.world; return `Tool ${w.toolNo}${w.tool ? ` (${w.tool.name})` : ' (flange)'} is active`; }
    // tool change of a running program: no question whether the arm is busy
    changeTool(n) {
      const old = this.world.toolNo, e = this.world.changeAt(this.col, n, Array.from(this.q)); if (e) return e;
      if (n !== old) this.changed(this.toolText());
      return null;
    }
    // tool change by hand; reset() returns to this tool
    setTool(n) {
      const e = (n !== this.world.toolNo && this.locked()) || this.changeTool(n); if (e) return e;
      this.world.startTool = n;
      return null;
    }
    setTools(list) {
      const e = App.Tools.validate(list) || this.locked() || this.world.setTools(list); if (e) return e;
      this.changed('Tools changed');
      return null;
    }
    setCell(cell) {
      const e = App.Cell.validate(cell) || this.locked(); if (e) return e;
      const c = App.Cell.clean(cell);
      if (JSON.stringify(c.objects) === JSON.stringify(this.world.cell.objects)) { this.world.cell = c; this.world.touch(); this.changed(); return null; } // only the name or frames: parts, seams and the gripper stay as they are
      const n = this.world.toolNo, start = this.world.startTool;
      this.world.startTool = n; this.world.setCell(cell); this.world.startTool = start;
      this.changed();
      return null;
    }
    // Independent copy for calculating motions beforehand: first argument of App.Program.plan. q: joint angles [deg], default: present setpoints
    planner(q) {
      const rb = Object.assign({}, this.rb, { scratch: null, _chain: null }), world = this.world.fork(rb), col = this.col.fork(rb, world), rad = a => a.map(x => x * D);
      let now = Array.from(q || this.ax.map(a => a.ref));
      const p = { rb, n: this.n, cfg: this.cfg.map(c => Object.assign({}, c)), col, world, lower: this.lower, 
        // a new pose of the arm lets waiting parts of a conveyor go on
        get q() { return now; }, set q(v) { now = v; world.settle(rad(v)); },
        // setTool: only for calculating with another tool; change: like TOOL in a program, with the room for it
        setTool: n => world.setTool(n), change: n => world.changeAt(col, n, rad(p.q)),
        hand: open => (open && !world.ready('gripper') && world.openHits(col, rad(p.q))) || world.handNow(open, rad(p.q)), setArc: on => world.setArc(on), frame: ref => world.frame(ref, rad(p.q)) };
      if (world.holding) world.holding.T = App.Tf.compose(world.flange(rad(p.q)).body, world.rel);
      world.settle(rad(now));
      return p;
    }

    // ---------- events & alarms ----------
    log(sev, axis, msg) {
      const e = { wall: new Date(), t: this.t || 0, sev, axis: axis < 0 ? '—' : 'J' + (axis + 1), msg };
      this.events.unshift(e);
      if (this.events.length > 500) this.events.length = 500;
      App.emit('log', e);
    }
    raise(type, axis, sev, msg) {
      const key = type + ':' + axis;
      let a = this.alarms.find(x => x.key === key);
      if (a && a.active) return;
      if (a) { a.active = true; a.acked = false; a.msg = msg; a.wall = new Date(); a.t = this.t; }
      else { a = { id: ++this.alarmSeq, key, type, axis, sev, msg, active: true, acked: false, wall: new Date(), t: this.t }; this.alarms.unshift(a); }
      if (type === 'PROG') this.limitText(msg);
      if (type === 'SOFTLIM') this.atLimit(axis, this.q[axis] * R2D < this.cfg[axis].minDeg ? 'lo' : 'hi');
      this.log(sev, axis, msg);
      App.emit('alarms');
    }
    clear(type, axis) {
      const a = this.alarms.find(x => x.key === type + ':' + axis);
      if (!a || !a.active) return;
      a.active = false;
      this.log('EVENT', axis, `Returned to normal: ${a.msg}`);
      if (a.acked) this.alarms.splice(this.alarms.indexOf(a), 1);
      App.emit('alarms');
    }
    ack(id) {
      const a = this.alarms.find(x => x.id === id);
      if (!a || a.acked) return;
      a.acked = true;
      if (!a.active) this.alarms.splice(this.alarms.indexOf(a), 1);
      this.log('EVENT', a.axis, `Acknowledged: ${a.msg}`);
      App.emit('alarms');
    }
    ackAll() { this.alarms.slice().forEach(a => this.ack(a.id)); }
    activeAlarms() { return this.alarms.filter(a => a.active).length; }
    axisAlarm(k) { return this.alarms.some(a => a.axis === k && a.active && a.sev === 'ALARM'); }

    // ---------- where motions end ----------
    // A collision stopped or refused a motion. hit = { pair, kind, t, wall, q }: q [rad] is the pose in which the pair is too close (for App.Collide where()).
    // Collisions that a program or a motion by hand finds while planning with sim.col come here by themselves (col.onHit); questions
    // that aren't motions use sim.planner(), whose collision model doesn't report.
    refused(pair, q, kind = 'refused') {
      this.hit = { pair, kind, t: this.t, wall: performance.now(), q: Array.from(q) };
      if (this.hitDue) return;
      this.hitDue = true; Promise.resolve().then(() => { this.hitDue = false; App.emit('hit'); }); // once for several findings
    }
    // axis k was stopped, cut off or refused at its soft limit; side 'lo' | 'hi'
    atLimit(k, side) { this.limitHit[k] = { side, wall: performance.now() }; }
    // the same from the message of a program or of a motion by hand
    limitText(msg) {
      const m = /J(\d+) is at its soft limit \(|outside the soft limits of J(\d+) \(([-−]?[\d.]+)/.exec(msg || ''); if (!m) return;
      const k = +(m[1] || m[2]) - 1, c = this.cfg[k]; if (!c) return;
      const v = m[3] != null ? Number(m[3].replace('−', '-')) : this.ax[k].ref;
      this.atLimit(k, v - c.minDeg < c.maxDeg - v ? 'lo' : 'hi');
    }

    // ---------- state control ----------
    bumplessIntegrators() {
      const g = RB.gravity(this.rb, Array.from(this.q));
      this.ax.forEach((s, k) => this.seedIntegral(k, g[k] - this.cfg[k].dist, g[k]));
    }
    // integral action that gives the torque u at standstill; ff: torque of the model feedforward
    seedIntegral(k, u, ff) {
      const c = this.cfg[k], s = this.ax[k];
      s.I = c.ki > 0 ? clamp(u / c.ki, -c.maxTorque / c.ki, c.maxTorque / c.ki) : 0;
      s.Iv = clamp(u - ff * c.tff / 100, -c.maxTorque, c.maxTorque); s.uf = u; s.refa = 0; s.rv = s.refv || 0;
    }
    setControl(kind) {
      if (kind === this.control) return;
      this.control = kind;
      const g = RB.gravity(this.rb, Array.from(this.q));
      this.ax.forEach((s, k) => this.seedIntegral(k, this.running ? this.tau[k] : g[k] - this.cfg[k].dist, g[k]));
      this.log('EVENT', -1, `Control type: ${kind === 'cascade' ? 'industrial cascade' : 'single-loop PID'}`);
    }
    reset(silent) {
      const home = this.rb.home, tool = this.world.toolNo;
      if (this.onAbort) this.onAbort('reset');
      if (this.jog) this.jog.abort('reset');
      this.endTune('reset');
      this.ext = false; this.guard = false; this.lim = null;
      if (this.hit) { this.hit = null; App.emit('hit'); }
      this.limitHit = [];
      this.t = 0; this.acc = 0; this.ticks = 0;
      this.running = false;
      this.ax = this.cfg.map((c, k) => {
        const h = clamp(home[k] * R2D, c.minDeg, c.maxDeg);
        this.q[k] = h * D; this.qd[k] = 0; this.tau[k] = 0;
        return { target: h, ref: h, refv: 0, I: 0, out: 0, err: 0, mode: c.mode || 'AUTO', manOut: 0, step: null, timers: {} };
      });
      this.cfg.forEach((c, k) => { c.sp = this.ax[k].target; });
      this.qPrev.set(this.q);
      this.world.reset(); this.applyDynamics();
      this.bumplessIntegrators();
      this.rec.head = 0; this.rec.count = 0;
      this.alarms.filter(a => a.active && a.type !== 'ESTOP').forEach(a => { a.active = false; });
      this.alarms = this.alarms.filter(a => a.active || !a.acked);
      if (!silent) this.log('EVENT', -1, 'Simulation reset to home position');
      App.emit('alarms');
      if (this.world.toolNo !== tool) App.emit('tool');
    }
    start() {
      if (this.estop) return 'Release the E-STOP first.';
      if (this.running) return null;
      this.alarms.filter(a => a.type === 'DYN' && a.active).forEach(a => this.clear('DYN', a.axis));
      this.running = true; this.acc = 0; this.lim = null; this.guard = false;
      this.log('EVENT', -1, 'Simulation started');
      return null;
    }
    stop() {
      if (!this.running) return;
      this.abortStep('simulation stopped'); this.endTune('simulation stopped');
      if (this.jog) this.jog.abort('simulation stopped');
      this.world.setArc(false);
      this.running = false;
      this.log('EVENT', -1, 'Simulation stopped');
    }
    setEstop(on) {
      if (on === !!this.estop) return;
      if (on) {
        this.abortStep('E-STOP'); this.endTune('E-STOP');
        if (this.onAbort) this.onAbort('E-STOP');
        if (this.jog) this.jog.abort('E-STOP');
        this.world.setArc(false);
        this.ext = false;
        this.estop = true; this.running = false;
        this.qd.fill(0); this.tau.fill(0);
        this.ax.forEach(s => { s.out = 0; s.refv = 0; });
        this.raise('ESTOP', -1, 'ALARM', 'E-STOP activated — brakes engaged, drives off');
      } else {
        this.estop = false;
        this.ax.forEach((s, k) => { const pv = this.q[k] * R2D; s.target = pv; s.ref = pv; s.refv = 0; this.cfg[k].sp = pv; });
        this.bumplessIntegrators();
        this.clear('ESTOP', -1);
        this.log('EVENT', -1, 'E-STOP released');
      }
    }
    setTarget(k, deg) {
      const c = this.cfg[k];
      if (this.ext) return this.ax[k].target; // a running program owns the setpoints
      if (this.tune || !Number.isFinite(deg)) return this.ax[k].target;
      let v = clamp(deg, c.minDeg, c.maxDeg);
      this.lastLimit = v !== deg ? 'soft limit' : null;
      if (deg <= c.minDeg) this.atLimit(k, 'lo'); else if (deg >= c.maxDeg) this.atLimit(k, 'hi');
      const r = this.sweep(k, v);
      if (r) { v = r.deg; this.lastLimit = r.why; }
      this.ax[k].target = v; c.sp = v;
      return v;
    }

    // ---------- collisions ----------
    fine(k) { return Math.min(2, 1 / this.col.steps()[k]); } // greatest step for checking a move of axis k [deg]
    // moves axis k in thought from its present position to `to` [deg]; returns { deg: last free position, why } or null when free
    sweep(k, to, step = this.fine(k)) {
      const q = Array.from(this.q), q0 = q[k], q1 = to * D, lim = this.col.limits(q, App.Collide.PLAN), n = Math.ceil(Math.abs(q1 - q0) / (step * D));
      const at = f => { q[k] = q0 + (q1 - q0) * f; return this.col.hit(q, lim); };
      for (let i = 1; i <= n; i++) {
        let p = at(i / n);
        if (!p) continue;
        let a = (i - 1) / n, b = i / n;
        while ((b - a) * Math.abs(q1 - q0) > 0.1 * D) { const m = (a + b) / 2, h = at(m); if (h) { b = m; p = h; } else a = m; }
        const d = (q0 + (q1 - q0) * a) * R2D;
        return { deg: q1 > q0 ? Math.floor(d * 10) / 10 < q0 * R2D ? d : Math.floor(d * 10) / 10 : Math.ceil(d * 10) / 10 > q0 * R2D ? d : Math.ceil(d * 10) / 10, why: this.col.text(p) };
      }
      return null;
    }
    // range of axis k that is free from the present position, all other axes standing still [deg]
    safeRange(k, step = 2) {
      this.quiet = true; // a question, not a motion
      const c = this.cfg[k], a = this.sweep(k, c.minDeg, step), b = this.sweep(k, c.maxDeg, step);
      this.quiet = false;
      return { lo: a ? a.deg : c.minDeg, hi: b ? b.deg : c.maxDeg, loWhy: a ? a.why : 'soft limit', hiWhy: b ? b.why : 'soft limit' };
    }
    busy() {
      if (this.estop) return 'Release the E-STOP first.';
      if (!this.running) return 'Start the simulation first.';
      if (this.jog) return 'The arm is being moved by hand.';
      if (this.ext) return 'A program is running.';
      if (this.tune) return 'Auto-tune is running.';
      if (this.ax.some(a => a.step)) return 'A test is already running.';
      const m = this.ax.findIndex(a => a.mode !== 'AUTO');
      return m >= 0 ? `J${m + 1} is in MANUAL mode. Switch it to AUTO first.` : null;
    }
    // Checks a move of all axes [deg] that starts at from with the speeds v (null = at rest), without starting it: { pair, q [rad] } where
    // links would touch, or null. Looks at every 1.5° and at where the axes would come to rest if they braked there, because the
    // protection does the same.
    wayTo(from, v, to) {
      const col = this.col, q0 = from.map(x => x * D), PLAN = App.Collide.PLAN, was = this.quiet, per = col.steps(), S = from.map((x, k) => ({ ref: x, refv: v ? v[k] : 0, target: to[k] }));
      this.quiet = true; // the caller reports
      try {
        const lim = col.limits(q0, PLAN), end = col.limits(q0, PLAN / 3), T = col.pose(q0);
        // links that are close to each other by design have no planning clearance of their own
        col.pairs.forEach((p, i) => { if (p.e == null && p.m < App.Collide.MARGIN && lim[i] >= p.m) { const m = p.m * 1.6; if (col.pairDist(p, T, m) > m) { lim[i] = m; end[i] = p.m * 1.25; } } });
        let last = from;
        for (let i = 0; i < 60000; i++) {
          S.forEach((x, k) => this.profile(x, this.cfg[k], 0.002));
          const done = S.every(x => x.ref === x.target);
          if (!done && S.reduce((a, x, k) => a + per[k] * Math.abs(x.ref - last[k]), 0) < 0.8 && !S.some((x, k) => Math.abs(x.ref - last[k]) > 1.2)) continue;
          last = S.map(x => x.ref);
          for (const [f, l] of done ? [[0, lim]] : [[0, lim], [0.5, end], [1, end]]) {
            const q = S.map((x, k) => (x.ref + f * x.refv * Math.abs(x.refv) / (2 * this.cfg[k].maxAccel)) * D), pair = col.hit(q, l);
            if (pair) return { pair, q };
          }
          if (done) return null;
        }
        return { pair: null, q: null };
      } finally { this.quiet = was; }
    }
    // point-to-point move of all axes; the move is calculated beforehand and refused when links would touch
    moveTo(deg) {
      const e = this.busy(); if (e) return e;
      for (let k = 0; k < this.n; k++) {
        const c = this.cfg[k];
        if (!(deg[k] >= c.minDeg - 1e-6 && deg[k] <= c.maxDeg + 1e-6)) { this.atLimit(k, deg[k] < c.minDeg ? 'lo' : 'hi'); return `J${k + 1}: ${Number(deg[k]).toFixed(1)}° is outside the soft limits (${c.minDeg}° to ${c.maxDeg}°).`; }
      }
      const w = this.wayTo(this.ax.map(s => s.ref), this.ax.map(s => s.refv), deg);
      if (w) { if (w.pair) this.refused(w.pair, w.q); return w.pair ? `${this.col.text(w.pair)} on the way. Move the axes one by one or over another position.` : 'The move takes too long.'; }
      deg.forEach((v, k) => { this.ax[k].target = v; this.cfg[k].sp = v; });
      return null;
    }
    // speed and acceleration limited reference of one axis
    profile(s, c, dt) {
      const tgt = clamp(s.target, c.minDeg, c.maxDeg), e0 = tgt - s.ref;
      const vdes = Math.sign(e0) * Math.min(c.maxSpeed, Math.sqrt(2 * c.maxAccel * Math.abs(e0)));
      s.refv += clamp(vdes - s.refv, -c.maxAccel * dt, c.maxAccel * dt);
      const nr = s.ref + s.refv * dt;
      if ((tgt - s.ref) * (tgt - nr) <= 0) { s.ref = tgt; s.refv = 0; } else s.ref = nr;
    }
    // every 4 ms while moving: stops the arm in time when the braking distance would end in a collision
    protect() {
      const n = this.n, q = this.q, qd = this.qd;
      let vmax = 0; for (let k = 0; k < n; k++) vmax = Math.max(vmax, Math.abs(qd[k]) * R2D, Math.abs(this.ax[k].refv));
      if (vmax < 0.2) { this.lim = null; this.guard = false; return; }
      if (this.col.sync() || !this.lim) this.lim = this.col.limits(Array.from(this.qPrev)); // also after a part was gripped or put down
      // last barrier: brakes on while there is still a gap (links never touch)
      const soon = Array.from(q, (x, k) => x + qd[k] * 0.006), now = this.col.hit(soon, this.lim, 0.35);
      if (now) { this.refused(now, soon, 'stopped'); this.brake(now); return; }
      if (this.guard) return;
      // braking path of the setpoints and of the arm itself
      const ends = [[], []];
      for (let k = 0; k < n; k++) {
        const s = this.ax[k], a = this.cfg[k].maxAccel, checked = this.ext || s.step && s.step.kind === 'step'; // these paths were checked beforehand
        // an axis that follows its setpoint closely stops with it
        const follows = s.mode === 'AUTO' && Math.abs(s.ref - q[k] * R2D) < this.cfg[k].errAlarm;
        const own = q[k] + qd[k] * (0.012 + (checked || follows ? 0 : Math.abs(qd[k]) * R2D / (2 * a)));
        ends[0].push(own); ends[1].push(checked || s.mode === 'MAN' ? own : (s.ref + s.refv * Math.abs(s.refv) / (2 * a)) * D);
      }
      let near = null, at = null;
      for (const e of this.ext ? [ends[0]] : ends) for (const f of [1, 0.5]) if (!near) { at = e.map((x, k) => q[k] + (x - q[k]) * f); near = this.col.hit(at, this.lim); }
      if (!near) return;
      this.refused(near, at, 'stopped');
      this.guard = true;
      this.halt('collision protection');
      this.raise('COLL', -1, 'ALARM', `Motion stopped: ${this.col.text(near)}`); this.clear('COLL', -1);
    }
    // controlled stop of all axes on their acceleration limit
    halt(reason) {
      this.abortStep(reason); this.endTune(reason);
      if (this.onAbort) this.onAbort(reason);
      if (this.jog) this.jog.abort(reason);
      this.world.setArc(false);
      this.ext = false;
      this.ax.forEach((s, k) => {
        if (s.mode === 'MAN') { this.setMode(k, 'AUTO'); s.refv = clamp(this.qd[k] * R2D, -this.hw[k].vel, this.hw[k].vel); }
        s.target = clamp(s.ref + s.refv * Math.abs(s.refv) / (2 * this.cfg[k].maxAccel), this.cfg[k].minDeg, this.cfg[k].maxDeg);
        this.cfg[k].sp = s.target;
      });
    }
    brake(p) {
      const text = this.col.text(p).replace('would hit', 'came too close to');
      this.halt('collision');
      this.qd.fill(0); this.running = false;
      this.ax.forEach((s, k) => { const pv = this.q[k] * R2D; s.ref = pv; s.refv = 0; s.target = clamp(pv, this.cfg[k].minDeg, this.cfg[k].maxDeg); this.cfg[k].sp = s.target; });
      this.bumplessIntegrators();
      this.raise('COLL', -1, 'ALARM', `${text}. Brakes on, simulation stopped`); this.clear('COLL', -1);
    }
    setMode(k, mode) {
      const s = this.ax[k], c = this.cfg[k];
      if (s.mode === mode) return;
      this.abortStep('mode change', k); this.endTune('mode change');
      if (mode === 'MAN') {
        // bumpless: start from the output the PID would give now (also valid before the first tick)
        const u = this.control === 'cascade' ? (this.running ? this.tau[k] : s.uf) : c.kp * (s.ref - this.q[k] * R2D) + c.ki * s.I + c.kd * (s.refv - this.qd[k] * R2D);
        s.manOut = clamp(clamp(u, -c.maxTorque, c.maxTorque) / c.maxTorque * 100, -100, 100);
      }
      else {
        const pv = this.q[k] * R2D;
        s.target = clamp(pv, c.minDeg, c.maxDeg); s.ref = pv; s.refv = 0; c.sp = s.target;
        this.seedIntegral(k, this.tau[k], RB.gravity(this.rb, Array.from(this.q))[k]);
      }
      s.mode = mode; c.mode = mode;
      this.log('EVENT', k, `Mode changed to ${mode === 'MAN' ? 'MANUAL' : 'AUTO'}`);
    }
    setManual(k, pct) { this.ax[k].manOut = clamp(pct, -100, 100); }
    setPayload(kg) { this.endTune('payload changed'); this.payload = Math.max(0, kg); this.applyDynamics(); }
    // replace configuration (after Apply); keeps the integral action continuous
    setConfig(cfg) {
      this.endTune('parameters changed');
      cfg.forEach((c, k) => {
        const old = this.cfg[k], s = this.ax[k];
        if (old.ki > 0 && c.ki > 0) s.I = s.I * old.ki / c.ki;
        else if (c.ki > 0 && !(old.ki > 0)) s.I = this.tau[k] / c.ki;
        else s.I = 0;
        if (c.ki > 0) s.I = clamp(s.I, -c.maxTorque / c.ki, c.maxTorque / c.ki);
        const next = Object.assign({}, c, { mode: s.mode });
        this.cfg[k] = next;
        s.target = clamp(s.target, next.minDeg, next.maxDeg); next.sp = s.target;
      });
      this.applyDynamics();
    }

    // ---------- step test ----------
    startStepTest(k, step, dur) { return this.startTest(k, { kind: 'step', size: step, dur }); }
    // kind 'step': the setpoint jumps; 'move': normal speed and acceleration limited motion
    startTest(k, { kind, size: step, dur }) {
      const s = this.ax[k], c = this.cfg[k], e = this.busy();
      if (e) return e;
      if (!(Math.abs(step) > 0)) return 'The size must not be zero.';
      if (!(dur >= 0.2 && dur <= 30)) return 'Duration must be between 0.2 s and 30 s.';
      const p0 = this.q[k] * R2D;
      if (p0 + step < c.minDeg || p0 + step > c.maxDeg) this.atLimit(k, step < 0 ? 'lo' : 'hi');
      if (p0 + step < c.minDeg || p0 + step > c.maxDeg) return `Target ${(p0 + step).toFixed(1)}° is outside the soft limits of J${k + 1}.`;
      // a raw step overshoots: keep 15 % more room (at most 10°)
      const over = kind === 'step' ? Math.sign(step) * Math.min(10, Math.abs(step) * 0.15) : 0, hit = this.sweep(k, clamp(p0 + step + over, c.minDeg, c.maxDeg));
      if (hit) {
        const room = Math.max(0, Math.abs(hit.deg - p0)), max = Math.floor((kind === 'step' ? Math.max(room / 1.15, room - 10) : room) * 10) / 10;
        return `Not allowed: ${this.lower(hit.why)}. ${max > 0.5 ? `The largest ${kind === 'step' ? 'step' : 'move'} in this direction is ${step > 0 ? '+' : '−'}${max}°.` : 'There is no room in this direction.'}`;
      }
      if (kind === 'move') { // long enough for the motion plus 0.5 s
        const A = Math.abs(step), v = c.maxSpeed, a = c.maxAccel;
        dur = Math.min(60, Math.max(dur, (A > v * v / a ? A / v + v / a : 2 * Math.sqrt(A / a)) + 0.5));
      }
      s.step = { k, kind, p0, step, dur, t0: this.t, ts: [], ys: [], rs: [], us: [] };
      if (kind === 'step') { s.ref = p0 + step; s.refv = 0; s.rv = 0; } else { s.target = p0 + step; c.sp = s.target; }
      this.log('EVENT', k, `${kind === 'step' ? 'Step' : 'Move'} test started: ${step > 0 ? '+' : ''}${step}° for ${dur.toFixed(1)} s`);
      return null;
    }
    lower(t) { return t[0].toLowerCase() + t.slice(1); }
    abortStep(reason, only) {
      this.ax && this.ax.forEach((s, k) => {
        if (!s.step || (only != null && only !== k)) return;
        const pv = this.q[k] * R2D;
        s.step = null; s.target = clamp(pv, this.cfg[k].minDeg, this.cfg[k].maxDeg); s.ref = pv; s.refv = 0; this.cfg[k].sp = s.target;
        this.log('EVENT', k, `Test aborted (${reason})`);
        App.emit('step', null);
      });
    }
    finishStep(k) {
      const s = this.ax[k], st = s.step, A = Math.abs(st.step), sg = Math.sign(st.step);
      const ys = st.ys.map(v => v * sg), ts = st.ts, N = ys.length;
      let peak = -Infinity; ys.forEach(v => { if (v > peak) peak = v; });
      const t10 = ts[ys.findIndex(v => v >= 0.1 * A)], t90 = ts[ys.findIndex(v => v >= 0.9 * A)];
      const move = st.kind === 'move', band = move ? 0.05 : 0.02 * A;
      // a move is settled from the moment the setpoint has arrived
      const arrive = move ? Math.max(0, st.rs.findIndex(v => Math.abs(v - st.step) < 1e-6)) : 0;
      let follow = 0; for (let i = 0; i < N; i++) follow = Math.max(follow, Math.abs(st.rs[i] - st.ys[i]));
      let last = -1;
      for (let i = 0; i < N; i++) if (Math.abs(ys[i] - A) > band) last = i;
      const settle = last === N - 1 ? null : (last < 0 ? 0 : Math.max(0, ts[last + 1] - ts[arrive]));
      const tail = ys.slice(Math.floor(N * 0.9));
      const fin = tail.reduce((a, b) => a + b, 0) / Math.max(1, tail.length);
      this.stepResult = {
        kind: st.kind, control: this.control, follow, rs: st.rs,
        axis: k, step: st.step, dur: st.dur, ts: st.ts, ys: st.ys, us: st.us,
        overshoot: Math.max(0, (peak - A) / A * 100),
        rise: !move && t10 != null && t90 != null ? t90 - t10 : null,
        settle, sse: Math.abs(A - fin),
      };
      s.step = null; s.target = st.p0 + st.step; s.ref = s.target; s.refv = 0; this.cfg[k].sp = s.target;
      this.log('EVENT', k, `${move ? 'Move' : 'Step'} test finished: overshoot ${this.stepResult.overshoot.toFixed(1)} %, settling ${settle == null ? 'not reached' : settle.toFixed(2) + ' s'}`);
      App.emit('step', this.stepResult);
    }

    // ---------- load identification (auto-tune) ----------
    // The axis swings a few degrees with two frequencies; torque = J a + B w + C sign(w) + g0 + g1 (q - q0) is fitted.
    startTune(k) {
      const e = this.busy(); if (e) return e;
      const c = this.cfg[k], p0 = this.q[k] * R2D, r = this.safeRange(k, this.fine(k));
      const room = Math.min(p0 - r.lo, r.hi - p0) - 1;
      const A = Math.min(6, room, 6 * c.maxAccel / 380, 6 * c.maxSpeed / 45);
      if (!(A >= 1)) return `J${k + 1} needs at least 2° of free travel in both directions. Move it away from ${p0 - r.lo < r.hi - p0 ? r.loWhy === 'soft limit' ? 'the soft limit' : 'the obstacle' : r.hiWhy === 'soft limit' ? 'the soft limit' : 'the obstacle'} first.`;
      this.tune = { k, A, p0: this.ax[k].ref, t: 0, T: 4, N: new Float64Array(25), y: new Float64Array(5), n: 0, s: 0, ss: 0, w: 0 };
      this.log('EVENT', k, 'Auto-tune started');
      return null;
    }
    get tuning() { return this.tune ? this.tune.k : -1; }
    stopTune() { this.endTune('cancelled'); }
    endTune(reason) {
      const u = this.tune; if (!u) return;
      this.tune = null;
      const s = this.ax[u.k];
      s.target = clamp(s.ref, this.cfg[u.k].minDeg, this.cfg[u.k].maxDeg); this.cfg[u.k].sp = s.target;
      if (reason) { this.log('EVENT', u.k, `Auto-tune aborted (${reason})`); App.emit('tune', { axis: u.k, error: reason }); return; }
      const x = App.solve(u.N, u.y, 5);
      const res = x ? u.yy - x.reduce((a, v, i) => a + v * u.y[i], 0) : NaN, fit = x ? 1 - res / Math.max(1e-12, u.yy - u.s * u.s / u.n) : 0;
      if (!x || !(x[0] > 0) || !(fit > 0.5)) { this.log('EVENT', u.k, 'Auto-tune failed'); App.emit('tune', { axis: u.k, error: 'The load could not be identified. Increase the torque limit or the acceleration and try again.' }); return; }
      const out = { axis: u.k, J: x[0], viscous: Math.max(0, x[1]), coulomb: Math.max(0, x[2]), gravity: Math.abs(x[3]), fit: clamp(fit, 0, 1) };
      this.log('EVENT', u.k, `Auto-tune finished: inertia ${out.J.toPrecision(3)} kg·m²`);
      App.emit('tune', out);
    }
    tuneRef() {
      const u = this.tune, s = this.ax[u.k], T = u.T;
      const f = t => { const env = Math.min(1, t / 0.5, (T - t) / 0.5), e = env * env * (3 - 2 * env); return e * u.A * (0.6 * Math.sin(2 * Math.PI * 0.8 * t) + 0.4 * Math.sin(2 * Math.PI * 1.7 * t)); };
      u.t += DT;
      if (u.t >= T) { s.ref = u.p0; s.refv = 0; this.endTune(null); return; }
      s.ref = u.p0 + f(u.t); s.refv = (f(Math.min(T, u.t + 5e-4)) - f(u.t - 5e-4)) / 1e-3;
    }
    tuneSample(w0) {
      const u = this.tune, k = u.k; if (u.t < 0.3 || u.t > u.T - 0.2) return;
      const w = this.qd[k], a = (w - w0) / DT, wm = (w + w0) / 2, y = this.tau[k], r = [a, wm, Math.tanh(wm / 0.02), 1, this.q[k] - u.p0 * D];
      for (let i = 0; i < 5; i++) { u.y[i] += r[i] * y; for (let j = 0; j < 5; j++) u.N[i * 5 + j] += r[i] * r[j]; }
      u.n++; u.s += y; u.yy = (u.yy || 0) + y * y;
    }

    // ---------- integration ----------
    // realDt: elapsed wall time [s]; the simulation time advances by realDt * timeScale
    advance(realDt) {
      if (!this.running || this.estop) return 0;
      this.acc += Math.min(realDt, 0.1) * (this.timeScale || 1);
      let k = 0;
      while (this.acc >= DT && k < 600) { this.tick(); this.acc -= DT; k++; }
      if (k >= 600) this.acc = 0;
      return k;
    }
    tick() {
      const n = this.n, q = this.q, qd = this.qd, tau = this.tau, rb = this.rb;
      // program runner (sets ref / refv of all axes while it owns them: this.ext)
      if (this.hook) this.hook(this);
      const jog = this.jog;
      if (jog) { jog.update(this); if (jog !== this.jog) this.limitText(jog.why); }
      if (!this.running) return;
      if (this.world.loadRev !== this.loadRev) this.reload();
      if (this.tune) this.tuneRef();
      if (this.ticks % 4 === 0) { this.protect(); if (!this.running) return; }
      const L = RB.massMatrix(rb, q), b0 = RB.bias(rb, q, qd), cas = this.control === 'cascade';
      for (let k = 0; k < n; k++) L[k * n + k] += this.cfg[k].motorJ + 1e-9;
      // references (1 kHz)
      for (let k = 0; k < n; k++) {
        const s = this.ax[k];
        if (s.mode === 'MAN') { s.refa = 0; s.rv = 0; continue; }
        if ((!s.step || s.step.kind === 'move') && !this.ext && !(this.tune && this.tune.k === k)) this.profile(s, this.cfg[k], DT);
        const lim = 3 * this.cfg[k].maxAccel;
        s.refa += (clamp((s.refv - s.rv) / DT, -lim, lim) - s.refa) * 0.25; s.rv = s.refv;
      }
      // controllers (1 kHz)
      for (let k = 0; k < n; k++) {
        const c = this.cfg[k], s = this.ax[k], pv = q[k] * R2D, pvd = qd[k] * R2D;
        // drives limit the speed: the accelerating torque fades out just above the rated speed
        const fade = u => (Math.sign(u) === Math.sign(pvd) ? u * clamp((1.1 - Math.abs(pvd) / this.hw[k].vel) / 0.1, 0, 1) : u);
        if (s.mode === 'MAN') {
          tau[k] = fade(s.manOut / 100 * c.maxTorque); s.out = tau[k] / c.maxTorque * 100;
          s.ref = pv; s.refv = 0; s.target = clamp(pv, c.minDeg, c.maxDeg); c.sp = s.target; s.err = 0;
          continue;
        }
        const e = s.ref - pv, ed = s.refv - pvd;
        if (cas) {
          // industrial cascade: position P loop -> speed PI loop -> torque, with speed and model feedforward
          const vmax = 1.2 * this.hw[k].vel, ev = clamp(c.kv * e + c.vff / 100 * s.refv, -vmax, vmax) - pvd;
          let ff = 0;
          if (c.tff > 0) {
            ff = b0[k] + c.viscous * s.refv * D + c.coulomb * Math.tanh(s.refv * D / 0.02);
            for (let j = 0; j < n; j++) ff += L[k * n + j] * this.ax[j].refa * D;
            ff *= c.tff / 100;
          }
          const u = c.kvp * ev + s.Iv + ff, tq = clamp(u, -c.maxTorque, c.maxTorque);
          if (!(tq !== u && Math.sign(u) === Math.sign(ev))) s.Iv = clamp(s.Iv + c.kvp * ev * DT * 1000 / c.tn, -c.maxTorque, c.maxTorque);
          s.uf += (tq - s.uf) * DT / (DT + c.tf / 1000);
          tau[k] = fade(s.uf); s.out = tau[k] / c.maxTorque * 100; s.err = e;
          continue;
        }
        const u = c.kp * e + c.ki * s.I + c.kd * ed;
        const tq = clamp(u, -c.maxTorque, c.maxTorque);
        if (!(tq !== u && Math.sign(u) === Math.sign(e))) s.I += e * DT;
        if (c.ki > 0) s.I = clamp(s.I, -c.maxTorque / c.ki, c.maxTorque / c.ki);
        tau[k] = fade(tq); s.uf = tq; s.out = tau[k] / c.maxTorque * 100; s.err = e;
      }
      // dynamics: M(q) qdd = tau + tau_ext - friction - bias, semi-implicit Euler with SUB sub-steps
      if (!RB.cholesky(L, n)) { this.running = false; this.raise('DYN', -1, 'ALARM', 'Dynamics error: mass matrix is not positive definite'); return; }
      const h = DT / SUB, b = b0, w0 = this.tune ? qd[this.tune.k] : 0, net = new Array(n), qdd = new Array(n);
      for (let sub = 0; sub < SUB; sub++) {
        if (sub) RB.bias(rb, q, qd, b);
        for (let k = 0; k < n; k++) {
          const c = this.cfg[k];
          net[k] = tau[k] + c.dist - c.viscous * qd[k] - c.coulomb * Math.tanh(qd[k] / 0.02) - b[k];
        }
        RB.cholSolve(L, n, net, qdd);
        for (let k = 0; k < n; k++) {
          qd[k] += qdd[k] * h; q[k] += qd[k] * h;
          const lo = this.hw[k].lo * D, hi = this.hw[k].hi * D;
          if (q[k] < lo) { q[k] = lo; if (qd[k] < 0) qd[k] = 0; }
          if (q[k] > hi) { q[k] = hi; if (qd[k] > 0) qd[k] = 0; }
        }
      }
      for (let k = 0; k < n; k++) if (!Number.isFinite(q[k]) || !Number.isFinite(qd[k]) || Math.abs(qd[k]) * R2D > 10 * this.hw[k].vel) {
        // numerical instability (e.g. extreme gains): restore the last good state and stop
        q.set(this.qPrev); qd.fill(0); tau.fill(0);
        this.running = false;
        this.raise('DYN', k, 'ALARM', `Simulation unstable on J${k + 1} — check the gains, friction and motor inertia; simulation stopped`);
        this.abortStep('instability'); this.endTune('instability');
        if (this.onAbort) this.onAbort('instability');
        if (this.jog) this.jog.abort('instability');
        this.world.setArc(false);
        this.ext = false;
        this.ax.forEach((s, i) => { const pv = q[i] * R2D; s.ref = pv; s.refv = 0; s.target = clamp(pv, this.cfg[i].minDeg, this.cfg[i].maxDeg); this.cfg[i].sp = s.target; });
        this.bumplessIntegrators();
        return;
      }
      if (this.tune) this.tuneSample(w0);
      this.qPrev.set(q);
      this.t += DT; this.ticks++;
      this.world.update(this);
      // step test sampling
      this.ax.forEach((s, k) => {
        if (!s.step) return;
        const st = s.step;
        st.ts.push(this.t - st.t0); st.ys.push(q[k] * R2D - st.p0); st.us.push(s.out); st.rs.push(s.ref - st.p0);
        if (this.t - st.t0 >= st.dur - 1e-9) this.finishStep(k);
      });
      this.checkAlarms();
      if (this.ticks % REC_EVERY === 0) this.record();
    }
    checkAlarms() {
      const n = this.n;
      for (let k = 0; k < n; k++) {
        const c = this.cfg[k], s = this.ax[k], pv = this.q[k] * R2D, v = Math.abs(this.qd[k] * R2D), vl = this.hw[k].vel;
        this.cond(k, 'POSERR', s.mode === 'AUTO' && !(s.step && s.step.kind === 'step') && Math.abs(s.err) > c.errAlarm, Math.abs(s.err) < 0.9 * c.errAlarm, 0.2, 'ALARM',
          () => `Position error ${Math.abs(s.err).toFixed(2)}° exceeds limit ${c.errAlarm}°`);
        this.cond(k, 'SAT', Math.abs(s.out) >= 99.9, Math.abs(s.out) < 95, 0.5, 'ALARM', () => `Output saturated at 100 % — torque limit ${c.maxTorque} N·m reached`);
        this.cond(k, 'SPEED', v > c.speedWarn / 100 * vl, v < 0.95 * c.speedWarn / 100 * vl, 0.1, 'WARNING',
          () => `Speed ${v.toFixed(1)} °/s above ${c.speedWarn} % of joint limit ${vl.toFixed(0)} °/s`);
        this.cond(k, 'SOFTLIM', pv < c.minDeg - 0.5 || pv > c.maxDeg + 0.5, pv >= c.minDeg - 0.2 && pv <= c.maxDeg + 0.2, 0.05, 'ALARM',
          () => `Position ${pv.toFixed(1)}° is outside the soft limits (${App.fmt(c.minDeg, 1)}° to ${App.fmt(c.maxDeg, 1)}°)`);
      }
    }
    cond(k, type, on, off, delay, sev, msg) {
      const s = this.ax[k];
      const active = this.alarms.some(a => a.key === type + ':' + k && a.active);
      if (on) {
        s.timers[type] = (s.timers[type] || 0) + DT;
        if (!active && s.timers[type] >= delay) this.raise(type, k, sev, msg());
      } else {
        s.timers[type] = 0;
        if (active && off) this.clear(type, k);
      }
    }
    record() {
      const r = this.rec, n = this.n, i = r.head;
      r.t[i] = this.t;
      const o = i * n * NF;
      for (let k = 0; k < n; k++) {
        const s = this.ax[k];
        r.d[o + k * NF] = s.ref; r.d[o + k * NF + 1] = this.q[k] * R2D; r.d[o + k * NF + 2] = s.out;
        r.d[o + k * NF + 3] = this.qd[k] * R2D; r.d[o + k * NF + 4] = this.tau[k];
      }
      r.head = (i + 1) % CAP; r.count = Math.min(CAP, r.count + 1);
    }
    // iterate recorded samples (oldest first) with t >= tFrom
    // recorded joint positions [deg] at time t (nearest sample), or null
    sampleAt(t) {
      const r = this.rec, n = this.n;
      if (!r.count) return null;
      const start = (r.head - r.count + CAP) % CAP, at = j => r.t[(start + j) % CAP];
      let lo = 0, hi = r.count - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (at(mid) < t) lo = mid + 1; else hi = mid; }
      const i = (start + lo) % CAP, out = [];
      for (let k = 0; k < n; k++) out.push(r.d[i * n * NF + k * NF + 1]);
      return { t: r.t[i], q: out };
    }
    recRange() {
      const r = this.rec;
      if (!r.count) return null;
      const start = (r.head - r.count + CAP) % CAP;
      return [r.t[start], r.t[(start + r.count - 1) % CAP]];
    }
    forEachSample(tFrom, fn) {
      const r = this.rec, n = this.n;
      const start = (r.head - r.count + CAP) % CAP;
      for (let j = 0; j < r.count; j++) {
        const i = (start + j) % CAP;
        if (r.t[i] < tFrom) continue;
        fn(r.t[i], r.d, i * n * NF);
      }
    }
    csv() {
      const n = this.n, names = this.rb.joints.map((j, k) => 'J' + (k + 1));
      const head = ['time_s'].concat(...names.map(a => [`${a}_sp_deg`, `${a}_pv_deg`, `${a}_out_pct`, `${a}_vel_degps`, `${a}_torque_Nm`]));
      const lines = [head.join(',')];
      this.forEachSample(-Infinity, (t, d, o) => {
        const row = [t.toFixed(3)];
        for (let k = 0; k < n * NF; k++) row.push(d[o + k].toFixed(4));
        lines.push(row.join(','));
      });
      return lines.join('\n') + '\n';
    }
    snapshot(k) {
      const s = this.ax[k];
      return { target: s.target, ref: s.ref, pv: this.q[k] * R2D, pvd: this.qd[k] * R2D, out: s.out, tau: this.tau[k], err: s.ref - this.q[k] * R2D, mode: s.mode, manOut: s.manOut, step: !!s.step };
    }
  }

  App.Sim = { Sim, defaults, DT, NF };
})();
