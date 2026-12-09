// Simulation: joint-space PID controllers, motion profiles, rigid-body dynamics, alarms, recorder, step test.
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
      // PID by pole placement on J_eff: kp = J w^2, kd = 2 z w J, ki = J w^3 / 12  (about 12 % overshoot on a raw step).
      // w is at least 20 rad/s and is raised (up to 60 rad/s) until the full static load gives less than 2° of P-error.
      const Jeff = Mkk + motorJ, z = 1;
      const w = clamp(Math.sqrt(tg / (Jeff * 2 * D)), 20, 60);
      const maxTorque = J.effort > 0 ? J.effort : ceil2(2.5 * tg + Jeff * w * w * 0.35 + 0.5);
      const velDeg = (J.velocity > 0 ? J.velocity : 180 * D) * R2D;
      // soft limits rounded inwards to 0.1° so that they always lie inside the hard limits
      const lo = Math.ceil(J.lo * R2D * 10 - 1e-6) / 10, hi = Math.floor(J.hi * R2D * 10 + 1e-6) / 10;
      return {
        sp: round(q[k] * R2D, 1), mode: 'AUTO',
        // acceleration limited so that the inertial lag a / w^2 of the PID loop stays below about 1°
        maxSpeed: round(velDeg * 0.5, 1), maxAccel: round(Math.min(velDeg * 1.5, 400), 0),
        kp: sig(Jeff * w * w * D, 3), ki: sig(Jeff * w * w * w / 12 * D, 3), kd: sig(2 * z * w * Jeff * D, 3),
        mass: round(rb.bodies[bi].mass || 0, 3), motorJ,
        viscous: J.damping > 0 ? J.damping : sig(0.1 * 2 * z * w * Jeff, 3),
        coulomb: J.friction > 0 ? J.friction : sig(0.01 * maxTorque, 3),
        dist: 0, minDeg: lo, maxDeg: hi, maxTorque, errAlarm: 3, speedWarn: 80,
      };
    });
  }

  class Sim {
    constructor(rb, cfg, payload = 0) {
      this.rb = rb; this.n = rb.n;
      this.cfg = cfg.map(c => Object.assign({}, c));
      this.payload = payload;
      this.hw = rb.joints.map(j => ({ lo: j.lo * R2D, hi: j.hi * R2D, vel: (j.velocity > 0 ? j.velocity : Math.PI) * R2D }));
      this.q = new Float64Array(this.n); this.qPrev = new Float64Array(this.n); this.qd = new Float64Array(this.n); this.tau = new Float64Array(this.n);
      this.alarms = []; this.events = []; this.alarmSeq = 0;
      this.rec = { t: new Float64Array(CAP), d: new Float32Array(CAP * this.n * NF), head: 0, count: 0 };
      this.stepResult = null;
      this.applyDynamics();
      this.reset(true);
    }
    applyDynamics() { RB.setDynamics(this.rb, this.cfg.map(c => c.mass), this.payload); }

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

    // ---------- state control ----------
    bumplessIntegrators() {
      const g = RB.gravity(this.rb, Array.from(this.q));
      this.ax.forEach((s, k) => {
        const c = this.cfg[k];
        s.I = c.ki > 0 ? clamp((g[k] - c.dist) / c.ki, -c.maxTorque / c.ki, c.maxTorque / c.ki) : 0;
      });
    }
    reset(silent) {
      const home = this.rb.home;
      if (this.onAbort) this.onAbort('reset');
      this.ext = false;
      this.t = 0; this.acc = 0; this.ticks = 0;
      this.running = false;
      this.ax = this.cfg.map((c, k) => {
        const h = clamp(home[k] * R2D, c.minDeg, c.maxDeg);
        this.q[k] = h * D; this.qd[k] = 0; this.tau[k] = 0;
        return { target: h, ref: h, refv: 0, I: 0, out: 0, err: 0, mode: c.mode || 'AUTO', manOut: 0, step: null, timers: {} };
      });
      this.cfg.forEach((c, k) => { c.sp = this.ax[k].target; });
      this.qPrev.set(this.q);
      this.bumplessIntegrators();
      this.rec.head = 0; this.rec.count = 0;
      this.alarms.filter(a => a.active && a.type !== 'ESTOP').forEach(a => { a.active = false; });
      this.alarms = this.alarms.filter(a => a.active || !a.acked);
      if (!silent) this.log('EVENT', -1, 'Simulation reset to home position');
      App.emit('alarms');
    }
    start() {
      if (this.estop) return 'Release the E-STOP first.';
      if (this.running) return null;
      this.alarms.filter(a => a.type === 'DYN' && a.active).forEach(a => this.clear('DYN', a.axis));
      this.running = true; this.acc = 0;
      this.log('EVENT', -1, 'Simulation started');
      return null;
    }
    stop() {
      if (!this.running) return;
      this.abortStep('simulation stopped');
      this.running = false;
      this.log('EVENT', -1, 'Simulation stopped');
    }
    setEstop(on) {
      if (on === !!this.estop) return;
      if (on) {
        this.abortStep('E-STOP');
        if (this.onAbort) this.onAbort('E-STOP');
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
      const v = clamp(deg, c.minDeg, c.maxDeg);
      this.ax[k].target = v; c.sp = v;
      return v;
    }
    setMode(k, mode) {
      const s = this.ax[k], c = this.cfg[k];
      if (s.mode === mode) return;
      this.abortStep('mode change', k);
      if (mode === 'MAN') {
        // bumpless: start from the output the PID would give now (also valid before the first tick)
        const u = c.kp * (s.ref - this.q[k] * R2D) + c.ki * s.I + c.kd * (s.refv - this.qd[k] * R2D);
        s.manOut = clamp(clamp(u, -c.maxTorque, c.maxTorque) / c.maxTorque * 100, -100, 100);
      }
      else {
        const pv = this.q[k] * R2D;
        s.target = clamp(pv, c.minDeg, c.maxDeg); s.ref = pv; s.refv = 0; c.sp = s.target;
        s.I = c.ki > 0 ? clamp(this.tau[k] / c.ki, -c.maxTorque / c.ki, c.maxTorque / c.ki) : 0;
      }
      s.mode = mode; c.mode = mode;
      this.log('EVENT', k, `Mode changed to ${mode === 'MAN' ? 'MANUAL' : 'AUTO'}`);
    }
    setManual(k, pct) { this.ax[k].manOut = clamp(pct, -100, 100); }
    setPayload(kg) { this.payload = Math.max(0, kg); this.applyDynamics(); }
    // replace configuration (after Apply); keeps the integral action continuous
    setConfig(cfg) {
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
    startStepTest(k, step, dur) {
      const s = this.ax[k], c = this.cfg[k];
      if (this.estop) return 'Release the E-STOP first.';
      if (!this.running) return 'Start the simulation first.';
      if (s.mode !== 'AUTO') return `J${k + 1} must be in AUTO mode.`;
      if (this.ax.some(a => a.step)) return 'A step test is already running.';
      if (this.ext) return 'A program is running.';
      if (!(Math.abs(step) > 0)) return 'Step size must not be zero.';
      if (!(dur >= 0.2 && dur <= 30)) return 'Duration must be between 0.2 s and 30 s.';
      const p0 = this.q[k] * R2D;
      if (p0 + step < c.minDeg || p0 + step > c.maxDeg) return `Target ${(p0 + step).toFixed(1)}° is outside the soft limits of J${k + 1}.`;
      s.step = { k, p0, step, dur, t0: this.t, ts: [], ys: [], us: [] };
      s.ref = p0 + step; s.refv = 0;
      this.log('EVENT', k, `Step test started: ${step > 0 ? '+' : ''}${step}° for ${dur} s`);
      return null;
    }
    abortStep(reason, only) {
      this.ax && this.ax.forEach((s, k) => {
        if (!s.step || (only != null && only !== k)) return;
        const pv = this.q[k] * R2D;
        s.step = null; s.target = clamp(pv, this.cfg[k].minDeg, this.cfg[k].maxDeg); s.ref = pv; s.refv = 0; this.cfg[k].sp = s.target;
        this.log('EVENT', k, `Step test aborted (${reason})`);
        App.emit('step', null);
      });
    }
    finishStep(k) {
      const s = this.ax[k], st = s.step, A = Math.abs(st.step), sg = Math.sign(st.step);
      const ys = st.ys.map(v => v * sg), ts = st.ts, N = ys.length;
      let peak = -Infinity; ys.forEach(v => { if (v > peak) peak = v; });
      const t10 = ts[ys.findIndex(v => v >= 0.1 * A)], t90 = ts[ys.findIndex(v => v >= 0.9 * A)];
      const band = 0.02 * A;
      let last = -1;
      for (let i = 0; i < N; i++) if (Math.abs(ys[i] - A) > band) last = i;
      const settle = last === N - 1 ? null : (last < 0 ? 0 : ts[last + 1]);
      const tail = ys.slice(Math.floor(N * 0.9));
      const fin = tail.reduce((a, b) => a + b, 0) / Math.max(1, tail.length);
      this.stepResult = {
        axis: k, step: st.step, dur: st.dur, ts: st.ts, ys: st.ys, us: st.us,
        overshoot: Math.max(0, (peak - A) / A * 100),
        rise: t10 != null && t90 != null ? t90 - t10 : null,
        settle, sse: Math.abs(A - fin),
      };
      s.step = null; s.target = st.p0 + st.step; s.ref = s.target; s.refv = 0; this.cfg[k].sp = s.target;
      this.log('EVENT', k, `Step test finished: overshoot ${this.stepResult.overshoot.toFixed(1)} %, settling ${settle == null ? 'not reached' : settle.toFixed(2) + ' s'}`);
      App.emit('step', this.stepResult);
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
      if (!this.running) return;
      // controllers (1 kHz)
      for (let k = 0; k < n; k++) {
        const c = this.cfg[k], s = this.ax[k], pv = q[k] * R2D, pvd = qd[k] * R2D;
        if (s.mode === 'MAN') {
          tau[k] = s.manOut / 100 * c.maxTorque; s.out = s.manOut;
          s.ref = pv; s.refv = 0; s.target = clamp(pv, c.minDeg, c.maxDeg); c.sp = s.target; s.err = 0;
          continue;
        }
        if (!s.step && !this.ext) {
          const tgt = clamp(s.target, c.minDeg, c.maxDeg), e0 = tgt - s.ref;
          const vdes = Math.sign(e0) * Math.min(c.maxSpeed, Math.sqrt(2 * c.maxAccel * Math.abs(e0)));
          s.refv += clamp(vdes - s.refv, -c.maxAccel * DT, c.maxAccel * DT);
          const nr = s.ref + s.refv * DT;
          if ((tgt - s.ref) * (tgt - nr) <= 0) { s.ref = tgt; s.refv = 0; } else s.ref = nr;
        }
        const e = s.ref - pv, ed = s.refv - pvd;
        const u = c.kp * e + c.ki * s.I + c.kd * ed;
        const tq = clamp(u, -c.maxTorque, c.maxTorque);
        if (!(tq !== u && Math.sign(u) === Math.sign(e))) s.I += e * DT;
        if (c.ki > 0) s.I = clamp(s.I, -c.maxTorque / c.ki, c.maxTorque / c.ki);
        tau[k] = tq; s.out = tq / c.maxTorque * 100; s.err = e;
      }
      // dynamics: M(q) qdd = tau + tau_ext - friction - bias, semi-implicit Euler with SUB sub-steps
      const L = RB.massMatrix(rb, q);
      for (let k = 0; k < n; k++) L[k * n + k] += this.cfg[k].motorJ + 1e-9;
      if (!RB.cholesky(L, n)) { this.running = false; this.raise('DYN', -1, 'ALARM', 'Dynamics error: mass matrix is not positive definite'); return; }
      const h = DT / SUB, b = new Array(n).fill(0), net = new Array(n), qdd = new Array(n);
      for (let sub = 0; sub < SUB; sub++) {
        RB.bias(rb, q, qd, b);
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
        this.abortStep('instability');
        if (this.onAbort) this.onAbort('instability');
        this.ext = false;
        this.ax.forEach((s, i) => { const pv = q[i] * R2D; s.ref = pv; s.refv = 0; s.target = clamp(pv, this.cfg[i].minDeg, this.cfg[i].maxDeg); this.cfg[i].sp = s.target; });
        this.bumplessIntegrators();
        return;
      }
      this.qPrev.set(q);
      this.t += DT; this.ticks++;
      // step test sampling
      this.ax.forEach((s, k) => {
        if (!s.step) return;
        const st = s.step;
        st.ts.push(this.t - st.t0); st.ys.push(q[k] * R2D - st.p0); st.us.push(s.out);
        if (this.t - st.t0 >= st.dur - 1e-9) this.finishStep(k);
      });
      this.checkAlarms();
      if (this.ticks % REC_EVERY === 0) this.record();
    }
    checkAlarms() {
      const n = this.n;
      for (let k = 0; k < n; k++) {
        const c = this.cfg[k], s = this.ax[k], pv = this.q[k] * R2D, v = Math.abs(this.qd[k] * R2D), vl = this.hw[k].vel;
        this.cond(k, 'POSERR', s.mode === 'AUTO' && !s.step && Math.abs(s.err) > c.errAlarm, Math.abs(s.err) < 0.9 * c.errAlarm, 0.2, 'ALARM',
          () => `Position error ${Math.abs(s.err).toFixed(2)}° exceeds limit ${c.errAlarm}°`);
        this.cond(k, 'SAT', Math.abs(s.out) >= 99.9, Math.abs(s.out) < 95, 0.5, 'ALARM', () => `Output saturated at 100 % — torque limit ${c.maxTorque} N·m reached`);
        this.cond(k, 'SPEED', v > c.speedWarn / 100 * vl, v < 0.95 * c.speedWarn / 100 * vl, 0.1, 'WARNING',
          () => `Speed ${v.toFixed(1)} °/s above ${c.speedWarn} % of joint limit ${vl.toFixed(0)} °/s`);
        this.cond(k, 'SOFTLIM', pv < c.minDeg - 0.5 || pv > c.maxDeg + 0.5, pv >= c.minDeg - 0.2 && pv <= c.maxDeg + 0.2, 0.05, 'ALARM',
          () => `Position ${pv.toFixed(1)}° outside soft limits [${c.minDeg}°, ${c.maxDeg}°]`);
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
