// Robot programs in an INFORM-like job language (as in MotoSim / Yaskawa teach pendants):
//   MOVJ P001 VJ=25.00     joint interpolation, VJ in % of the axis max speeds
//   MOVL P002 V=200.0      linear TCP motion, V in mm/s
//   MOVC P003 V=150.0      circular motion: three or more consecutive MOVC lines (start, middle, end, [middle, end] ...)
//   TIMER T=0.50           wait in seconds
//   *LABEL / JUMP *LABEL   labels and jumps;  ' comment;  NOP;  END
// Positions (P###) are stored as joint angles in degrees, like taught pendant positions.
'use strict';
(function () {
  const { D, R2D, clamp } = App, K = App.Kin;
  const DT = App.Sim.DT;
  const A_LIN = 2000, W_ROT = 180, A_ROT = 720; // mm/s², °/s, °/s² for Cartesian moves
  const QU = u => u * u * u * (10 - 15 * u + 6 * u * u), DQU = u => 30 * u * u * (1 - u) * (1 - u);
  const PNAME = /^P\d{3}$/;

  // ---------- parser ----------
  function parse(src, pos) {
    const ins = [], labels = {}, errors = [];
    const lines = String(src).replace(/\r/g, '').split('\n');
    lines.forEach((raw, li) => {
      const t = raw.replace(/\s+/g, ' ').trim(), U = t.toUpperCase();
      if (!t || t.startsWith("'")) return;
      const err = m => errors.push({ line: li, msg: m });
      let m;
      if ((m = /^\*([A-Z0-9_]{1,12})$/.exec(U))) {
        if (labels[m[1]] != null) err(`Label *${m[1]} is defined twice`);
        labels[m[1]] = ins.length; ins.push({ line: li, op: 'LABEL', label: m[1] });
      } else if ((m = /^MOVJ (P\d{3}) VJ=(\d+(?:\.\d+)?)$/.exec(U))) {
        const v = +m[2]; if (!(v >= 0.01 && v <= 100)) err('VJ must be between 0.01 and 100 %');
        ins.push({ line: li, op: 'MOVJ', p: m[1], v });
      } else if ((m = /^(MOVL|MOVC) (P\d{3}) V=(\d+(?:\.\d+)?)$/.exec(U))) {
        const v = +m[3]; if (!(v >= 0.1 && v <= 2000)) err('V must be between 0.1 and 2000 mm/s');
        ins.push({ line: li, op: m[1], p: m[2], v });
      } else if ((m = /^TIMER T=(\d+(?:\.\d+)?)$/.exec(U))) {
        const v = +m[1]; if (!(v >= 0.01 && v <= 600)) err('T must be between 0.01 and 600 s');
        ins.push({ line: li, op: 'TIMER', t: v });
      } else if ((m = /^JUMP \*([A-Z0-9_]{1,12})$/.exec(U))) ins.push({ line: li, op: 'JUMP', label: m[1] });
      else if (U === 'END') ins.push({ line: li, op: 'END' });
      else if (U === 'NOP') ins.push({ line: li, op: 'NOP' });
      else if (/^(MOVJ|MOVL|MOVC|TIMER|JUMP)\b/.test(U)) err(`Wrong syntax. Use e.g. ${{ MOVJ: 'MOVJ P001 VJ=25.00', MOVL: 'MOVL P001 V=100.0', MOVC: 'MOVC P001 V=100.0', TIMER: 'TIMER T=1.00', JUMP: 'JUMP *LABEL' }[U.split(' ')[0]]}`);
      else err(`Unknown instruction "${t.split(' ')[0]}"`);
    });
    ins.forEach(i => {
      if (i.op === 'JUMP' && labels[i.label] == null) errors.push({ line: i.line, msg: `Label *${i.label} is not defined` });
      if (i.p && !(pos && pos[i.p])) errors.push({ line: i.line, msg: `Position ${i.p} is not defined (teach it first)` });
    });
    // MOVC runs: start, then (middle, end) pairs
    for (let i = 0; i < ins.length;) {
      if (ins[i].op !== 'MOVC') { i++; continue; }
      let j = i; while (j < ins.length && ins[j].op === 'MOVC') j++;
      const len = j - i;
      if (len < 3 || len % 2 === 0) errors.push({ line: ins[i].line, msg: `MOVC needs 3, 5, 7 … consecutive MOVC lines (start, middle, end); found ${len}` });
      else for (let k = i; k < j; k++) ins[k].role = k === i ? 'start' : (k - i) % 2 === 1 ? 'mid' : 'end';
      i = j;
    }
    errors.sort((a, b) => a.line - b.line);
    return { ins, labels, errors };
  }

  // ---------- trajectories ----------
  // qs: joint samples [deg] along a geometric path parameter s in [0,1] (uniform); T: duration [s]
  function makeTraj(qs, T, info) {
    const M = qs.length - 1, n = qs[0].length;
    return Object.assign({
      T, M, qs, tau: 0,
      eval(tau) {
        const u = T > 0 ? clamp(tau / T, 0, 1) : 1, s = QU(u), x = s * M, i = Math.min(Math.floor(x), M - 1), f = x - i;
        const q = new Array(n), v = new Array(n), sd = T > 0 ? DQU(u) / T : 0;
        for (let k = 0; k < n; k++) { const a = qs[i][k], b = qs[i + 1][k]; q[k] = a + f * (b - a); v[k] = (b - a) * M * sd; }
        return { q, v };
      },
    }, info);
  }
  // minimal duration so that every axis stays within its speed and acceleration limits
  function jointTime(qs, vmax, amax) {
    const M = qs.length - 1, n = qs[0].length; let T = 0;
    for (let k = 0; k < n; k++) {
      let S = 0; for (let i = 0; i < M; i++) S = Math.max(S, Math.abs(qs[i + 1][k] - qs[i][k]) * M);
      if (S > 0) T = Math.max(T, 1.875 * S / vmax[k], Math.sqrt(5.7735 * S / amax[k]));
    }
    return T;
  }

  // plan one motion. start: joint angles [deg]; returns { traj } or { error }
  function plan(sim, kind, start, target, speed, via) {
    const rb = sim.rb, n = sim.n, cfg = sim.cfg;
    const lim = (q, what) => { for (let k = 0; k < n; k++) if (q[k] < cfg[k].minDeg - 1e-6 || q[k] > cfg[k].maxDeg + 1e-6) return `${what} is outside the soft limits of J${k + 1} (${q[k].toFixed(1)}°)`; return null; };
    let e = lim(target, 'The target position'); if (e) return { error: e };
    if (via) { e = lim(via, 'The middle position'); if (e) return { error: e }; }
    const vmax100 = cfg.map(c => c.maxSpeed), amax = cfg.map(c => c.maxAccel);
    // the whole path is checked for collisions
    const free = qs => {
      const lim = sim.col.limits(qs[0].map(x => x * D), App.Collide.PLAN), M = qs.length - 1;
      let S = 0; for (let i = 0; i < M; i++) S += Math.max(...qs[i].map((x, k) => Math.abs(qs[i + 1][k] - x)));
      const N = Math.max(2, Math.ceil(S / 2), Math.min(M, 40));
      for (let i = 1; i <= N; i++) {
        const x = i / N * M, j = Math.min(M - 1, Math.floor(x)), f = x - j, p = sim.col.hit(qs[j].map((a, k) => (a + f * (qs[j + 1][k] - a)) * D), lim);
        if (p) return `Collision: ${sim.lower(sim.col.text(p))} at ${Math.round(i / N * 100)} % of the path. Go around with another position`;
      }
      return null;
    };
    if (kind === 'MOVJ') {
      const qs = [start.slice(), target.slice()];
      e = free(qs); if (e) return { error: e };
      const T = jointTime(qs, vmax100.map(v => v * speed / 100), amax);
      return { traj: makeTraj(qs, T, { kind }) };
    }
    // Cartesian path: p(s), R(s)
    const rad = a => a.map(x => x * D);
    const P0 = K.tcp(rb, rad(start)), P1 = K.tcp(rb, rad(target));
    const q0 = K.quatFromMat(P0.R), q1 = K.quatFromMat(P1.R), theta = K.rotAngle(P0.R, P1.R) * R2D;
    let pathAt, L;
    if (kind === 'MOVL') {
      L = App.V.len(App.V.sub(P1.p, P0.p)) * 1000;
      pathAt = s => App.V.add(P0.p, App.V.mul(App.V.sub(P1.p, P0.p), s));
    } else {
      const Pv = K.tcp(rb, rad(via)), C = K.circle3(P0.p, Pv.p, P1.p);
      if (!C) return { error: 'The three MOVC points lie on a straight line (or two of them coincide)' };
      L = C.r * C.angle * 1000;
      pathAt = s => { const a = s * C.angle; return App.V.add(C.c, App.V.add(App.V.mul(C.e1, C.r * Math.cos(a)), App.V.mul(C.e2, C.r * Math.sin(a)))); };
    }
    const posOnly = n < 6;
    const rot = posOnly ? 0 : theta;
    if (L < 1e-3 && rot < 1e-3) return { traj: makeTraj([start.slice(), target.slice()], jointTime([start, target], vmax100, amax), { kind }) };
    const Mn = clamp(Math.ceil(L / 0.5 + rot / 0.5), 2, 6000);
    const lo = cfg.map(c => c.minDeg * D), hi = cfg.map(c => c.maxDeg * D);
    const qs = [start.slice()];
    let qr = rad(start);
    for (let i = 1; i <= Mn; i++) {
      const s = i / Mn, R = K.matFromQuat(K.slerp(q0, q1, s));
      const r = K.ik(rb, { p: pathAt(s), R }, qr, { lo, hi, posOnly });
      if (!r.ok) return { error: `The path is not reachable at ${Math.round(s * 100)} % (out of reach, soft limit or singularity)` };
      const qd = r.q.map(x => x * R2D), prev = qs[qs.length - 1];
      for (let k = 0; k < n; k++) if (Math.abs(qd[k] - prev[k]) > 4) return { error: `The path passes close to a singularity at ${Math.round(s * 100)} % (J${k + 1} would jump ${Math.abs(qd[k] - prev[k]).toFixed(1)}°). Use MOVJ or change the points.` };
      qs.push(qd); qr = r.q;
    }
    const end = qs[qs.length - 1];
    for (let k = 0; k < n; k++) if (Math.abs(end[k] - target[k]) > 0.5) return { error: `The target is reached in a different arm configuration than the taught position (J${k + 1} differs by ${Math.abs(end[k] - target[k]).toFixed(1)}°). Use MOVJ.` };
    qs[qs.length - 1] = target.slice();
    e = free(qs); if (e) return { error: e };
    const Tc = Math.max(1.875 * L / speed, Math.sqrt(5.7735 * L / A_LIN), 1.875 * rot / W_ROT, Math.sqrt(5.7735 * rot / A_ROT));
    const Tj = jointTime(qs, vmax100, amax);
    return { traj: makeTraj(qs, Math.max(Tc, Tj), { kind, limited: Tj > Tc * 1.001, length: L }) };
  }

  // ---------- runner ----------
  class Runner {
    constructor() { this.state = 'idle'; this.pc = 0; this.override = 100; this.rate = 0; this.cycle = 'once'; this.motion = null; this.timer = null; this.msg = ''; this.prog = null; this.code = null; }
    attach(sim) {
      this.sim = sim; this.state = 'idle'; this.pc = 0; this.motion = null; this.timer = null; this.rate = 0; this.msg = '';
      sim.hook = s => this.update(s);
      sim.onAbort = r => this.abort(r);
    }
    setProgram(prog) {
      if (this.active()) return false;
      this.prog = prog; this.code = null; this.pc = 0; this.state = 'idle'; this.msg = '';
      return true;
    }
    active() { return this.state === 'run' || this.state === 'hold' || this.stopReq || !!this.motion || !!this.timer; }
    curLine() { const c = this.code; if (!c) return -1; const i = c.ins[Math.min(this.pc, c.ins.length - 1)]; return i ? i.line : -1; }
    compile() { this.code = parse(this.prog.src, this.prog.pos); return this.code; }
    precheck() {
      const s = this.sim;
      if (!this.prog) return 'No program loaded.';
      if (s.estop) return 'Release the E-STOP first.';
      if (!s.running) return 'Start the simulation first (START).';
      const man = s.ax.findIndex(a => a.mode !== 'AUTO'); if (man >= 0) return `J${man + 1} is in MANUAL mode. Switch all axes to AUTO.`;
      if (s.ax.some(a => a.step)) return 'A test is running.';
      if (s.tune) return 'Auto-tune is running.';
      const c = this.compile();
      if (c.errors.length) return `Line ${c.errors[0].line + 1}: ${c.errors[0].msg}`;
      if (!c.ins.some(i => i.op === 'MOVJ' || i.op === 'MOVL' || i.op === 'MOVC' || i.op === 'TIMER')) return 'The program has no instructions.';
      if (this.prog.robotId && this.prog.robotId !== s.rb.id) return 'This program was taught on another robot.';
      return null;
    }
    run(step) {
      if (this.state === 'run') return null;
      if (this.state !== 'hold') { const e = this.precheck(); if (e) return e; }
      else if (this.sim.estop || !this.sim.running) return this.sim.estop ? 'Release the E-STOP first.' : 'Start the simulation first (START).';
      if (this.state === 'end' || this.state === 'error') this.pc = this.state === 'end' ? 0 : this.pc;
      if (this.pc >= this.code.ins.length) this.pc = 0;
      this.stepMode = !!step; this.state = 'run'; this.msg = step ? 'Step' : 'Running';
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: ${step ? 'step' : 'run'} from line ${this.curLine() + 1}`);
      App.emit('prog'); return null;
    }
    hold() { if (this.state !== 'run') return; this.state = 'hold'; this.msg = 'Hold'; this.sim.log('EVENT', -1, `Program ${this.prog.name}: hold at line ${this.curLine() + 1}`); App.emit('prog'); }
    stop() {
      if (!this.active()) { if (this.state !== 'idle') { this.state = 'idle'; App.emit('prog'); } return; }
      this.stopReq = true; if (this.state === 'run') this.state = 'hold';
      this.msg = 'Stopping';
      if (!this.sim.running) this.finishStop();
      App.emit('prog');
    }
    // next start line (0-based source line)
    setLine(line) {
      if (this.active() || !this.prog) return false;
      const c = this.compile(), i = c.ins.findIndex(x => x.line >= line);
      if (i < 0) return false;
      this.pc = i; while (this.pc > 0 && (c.ins[this.pc].role === 'mid' || c.ins[this.pc].role === 'end')) this.pc--;
      this.state = 'idle'; this.msg = ''; App.emit('prog'); return true;
    }
    resetPc() { if (this.active()) return false; this.pc = 0; this.state = 'idle'; this.msg = ''; App.emit('prog'); return true; }
    finishStop() {
      this.stopReq = false; this.motion = null; this.timer = null; this.rate = 0;
      this.release(); this.state = 'idle'; this.msg = 'Stopped';
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: stopped at line ${this.curLine() + 1}`);
      App.emit('prog');
    }
    // the profile generator takes the axes over again, holding the present reference
    release() {
      const s = this.sim; s.ext = false;
      s.ax.forEach((a, k) => { a.refv = 0; a.target = clamp(a.ref, s.cfg[k].minDeg, s.cfg[k].maxDeg); s.cfg[k].sp = a.target; });
    }
    abort(reason) {
      if (!this.sim) return;
      if (reason === 'reset' && !this.active()) { this.pc = 0; this.state = 'idle'; this.msg = ''; App.emit('prog'); return; }
      if (!this.active()) return;
      const was = this.active();
      this.motion = null; this.timer = null; this.rate = 0; this.stopReq = false;
      if (was) { this.state = 'idle'; this.msg = `Aborted (${reason})`; this.sim.log('EVENT', -1, `Program aborted at line ${this.curLine() + 1} (${reason})`); }
      if (reason === 'reset') { this.pc = 0; this.state = 'idle'; this.msg = ''; }
      App.emit('prog');
    }
    fail(msg) {
      const s = this.sim, line = this.curLine() + 1;
      this.motion = null; this.timer = null; this.rate = 0; this.stopReq = false;
      this.release(); this.state = 'error'; this.msg = `Line ${line}: ${msg}`;
      s.raise('PROG', -1, 'ALARM', `Program ${this.prog.name}, line ${line}: ${msg}`); s.clear('PROG', -1);
      App.emit('prog');
    }
    // called by the simulation every control tick (1 ms of simulation time)
    update(s) {
      const want = this.state === 'run' ? this.override / 100 : 0;
      this.rate += clamp(want - this.rate, -5 * DT, 5 * DT);
      if (this.rate < 1e-9) this.rate = 0;
      if (this.motion || this.timer) {
        const man = s.ax.findIndex(a => a.mode !== 'AUTO');
        if (man >= 0) { this.fail(`J${man + 1} was switched to MANUAL`); return; }
      }
      if (this.stopReq && this.rate === 0) { this.finishStop(); return; }
      if (this.motion) {
        const m = this.motion;
        m.tau = Math.min(m.T, m.tau + this.rate * DT);
        const r = m.eval(m.tau), done = m.tau >= m.T - 1e-12;
        for (let k = 0; k < s.n; k++) { const a = s.ax[k]; a.ref = r.q[k]; a.refv = done ? 0 : r.v[k] * this.rate; a.target = r.q[k]; s.cfg[k].sp = r.q[k]; }
        if (done) { this.motion = null; this.next(m.span || 1); }
        return;
      }
      if (this.timer) {
        if (this.state === 'run') this.timer.left -= DT;
        if (this.timer.left <= 1e-9) { this.timer = null; this.next(1); }
        return;
      }
      if (this.state === 'run') this.exec(s);
    }
    next(n) {
      this.pc += n;
      if (this.stepMode && this.state === 'run') { this.state = 'idle'; this.msg = 'Step done'; this.release(); }
      if (!this.code || this.pc >= this.code.ins.length) this.endOfProgram();
      App.emit('prog');
    }
    endOfProgram() {
      if (this.cycle === 'continuous' && this.state === 'run') { this.pc = 0; return; }
      this.release(); this.state = 'end'; this.msg = 'Program end'; this.pc = 0;
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: end`);
    }
    exec(s) {
      const c = this.code;
      for (let guard = 0; guard < 1000; guard++) {
        if (this.pc >= c.ins.length) { this.endOfProgram(); App.emit('prog'); return; }
        const i = c.ins[this.pc];
        if (i.op === 'LABEL' || i.op === 'NOP') { this.pc++; continue; }
        if (i.op === 'JUMP') { this.pc = c.labels[i.label]; continue; }
        if (i.op === 'END') { this.pc = c.ins.length; continue; }
        if (i.op === 'TIMER') { this.timer = { left: i.t }; s.ext = true; App.emit('prog'); return; }
        const start = s.ax.map(a => a.ref), P = this.prog.pos;
        let res, span = 1;
        if (i.op === 'MOVJ') res = plan(s, 'MOVJ', start, P[i.p], i.v);
        else if (i.op === 'MOVL' || i.role === 'start') res = plan(s, 'MOVL', start, P[i.p], i.v);
        else if (i.role === 'mid') { const e = c.ins[this.pc + 1]; res = plan(s, 'MOVC', start, P[e.p], e.v, P[i.p]); span = 2; }
        else { this.fail('MOVC sequence entered in the middle (check JUMP targets)'); return; }
        if (res.error) { this.fail(res.error); return; }
        this.motion = res.traj; this.motion.span = span;
        s.ext = true;
        App.emit('prog');
        return;
      }
      this.fail('Endless loop without any motion or TIMER');
    }
  }

  App.Program = { parse, plan, Runner, PNAME };
})();
