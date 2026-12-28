// Robot programs in an INFORM-like job language (as in MotoSim / Yaskawa teach pendants):
//   MOVJ P001 VJ=25.00     joint interpolation, VJ in % of the axis max speeds
//   MOVL P002 V=200.0      linear TCP motion, V in mm/s
//   MOVC P003 V=150.0      circular motion: three or more consecutive MOVC lines (start, middle, end, [middle, end] ...)
//   IMOV X=0.0 Y=0.0 Z=50.0 V=100.0   relative straight motion in the selected frame (X Y Z in mm, RX RY RZ in degrees)
//   TOOL 1 / FRAME BASE|TOOL|UF1 / SHIFT X=60.0 Y=0.0 Z=0.0 / SHIFT OFF
//   HAND OPEN|CLOSE / ARCON / ARCOF / TIMER T=0.50 / MSG text
//   SET B001 0 / INC B001 / DEC B001 / *LABEL / JUMP *LABEL [IF B001<4]
//   CALL NAME / RET / NOP / END / ' comment
// Positions (P###) are stored as joint angles in degrees, like taught pendant positions.
'use strict';
(function () {
  const { D, R2D, clamp, V, M } = App, K = App.Kin;
  const DT = App.Sim.DT;
  const A_LIN = 2000, W_ROT = 180, A_ROT = 720; // mm/s², °/s, °/s² for Cartesian moves
  const QU = u => u * u * u * (10 - 15 * u + 6 * u * u), DQU = u => 30 * u * u * (1 - u) * (1 - u);
  const PNAME = /^P\d{3}$/;
  const COUNTERS = 100, VMIN = -32768, VMAX = 32767, DEPTH = 10, GUARD = 100000; // GUARD: instructions without motion in a row
  const NO_MOTION = 'Endless loop without any motion or TIMER';

  // ---------- parser ----------
  const EXAMPLE = {
    MOVJ: 'MOVJ P001 VJ=25.00', MOVL: 'MOVL P001 V=100.0', MOVC: 'MOVC P001 V=100.0', TIMER: 'TIMER T=1.00', JUMP: 'JUMP *LABEL',
    IMOV: 'IMOV X=0.0 Y=0.0 Z=50.0 V=100.0', TOOL: 'TOOL 1', FRAME: 'FRAME UF1', SHIFT: 'SHIFT X=60.0 Y=0.0 Z=0.0', HAND: 'HAND CLOSE',
    ARCON: 'ARCON', ARCOF: 'ARCOF', SET: 'SET B001 0', INC: 'INC B001', DEC: 'DEC B001', CALL: 'CALL HOME', RET: 'RET', MSG: 'MSG Part finished',
    NOP: 'NOP', END: 'END',
  };
  const HINT = { // more than the example where it helps
    IMOV: 'IMOV X=0.0 Y=0.0 Z=50.0 V=100.0 (any of X Y Z in mm, RX RY RZ in degrees; V at the end)',
    FRAME: 'FRAME UF1 (or BASE, TOOL)', SHIFT: 'SHIFT X=60.0 Y=0.0 Z=0.0 or SHIFT OFF', HAND: 'HAND OPEN or HAND CLOSE', TOOL: 'TOOL 1 (0 = flange, at most 7)',
    JUMP: 'JUMP *LABEL or JUMP *LABEL IF B001<4',
  };
  const WORD = new RegExp(`^(${Object.keys(EXAMPLE).join('|')})\\b`);
  const callKey = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); // program names are not case-sensitive

  // "X=1.0 RZ=-5" → { X:1, RZ:-5 } or null
  function axisWords(t, allowed) {
    const out = {};
    for (const w of t.split(' ')) {
      const m = /^([A-Z]{1,2})=([+-]?\d+(?:\.\d+)?)$/.exec(w);
      if (!m || !allowed.includes(m[1]) || m[1] in out) return null;
      out[m[1]] = +m[2];
    }
    return out;
  }
  const AX3 = ['X', 'Y', 'Z'], AX6 = AX3.concat('RX', 'RY', 'RZ');

  function parse(src, pos) {
    const ins = [], labels = {}, errors = [];
    const lines = String(src).replace(/\r/g, '').split('\n');
    lines.forEach((raw, li) => {
      const t = raw.replace(/\s+/g, ' ').trim(), U = t.toUpperCase();
      if (!t || t.startsWith("'")) return;
      const err = m => errors.push({ line: li, msg: m });
      const wrong = op => err(`Wrong syntax. Use e.g. ${HINT[op] || EXAMPLE[op]}`);
      const counter = b => { if (+b.slice(1) >= COUNTERS) err(`Counter ${b} does not exist. Use B000 to B099`); return +b.slice(1); };
      const whole = x => { const v = +x; if (!(v >= VMIN && v <= VMAX)) err(`The number must be between ${VMIN} and ${VMAX}`); return v; };
      let m;
      if ((m = /^\*([A-Z0-9_]{1,12})$/.exec(U))) {
        if (labels[m[1]] != null) err(`Label *${m[1]} is defined twice`);
        labels[m[1]] = ins.length; ins.push({ line: li, op: 'LABEL', label: m[1] });
        return;
      }
      if (U[0] === '*') { err('Wrong label. Use * and 1 to 12 letters, digits or _, e.g. *LOOP'); return; }
      const w = WORD.exec(U), op = w && w[1], rest = op ? U.slice(op.length).trim() : '';
      switch (op) {
        case 'MOVJ':
          if (!(m = /^(P\d{3}) VJ=(\d+(?:\.\d+)?)$/.exec(rest))) { wrong(op); break; }
          if (!(+m[2] >= 0.01 && +m[2] <= 100)) err('VJ must be between 0.01 and 100 %');
          ins.push({ line: li, op, p: m[1], v: +m[2] }); break;
        case 'MOVL': case 'MOVC':
          if (!(m = /^(P\d{3}) V=(\d+(?:\.\d+)?)$/.exec(rest))) { wrong(op); break; }
          if (!(+m[2] >= 0.1 && +m[2] <= 2000)) err('V must be between 0.1 and 2000 mm/s');
          ins.push({ line: li, op, p: m[1], v: +m[2] }); break;
        case 'IMOV': {
          m = /^(.+) V=(\d+(?:\.\d+)?)$/.exec(rest);
          const a = m && axisWords(m[1], AX6);
          if (!a) { wrong(op); break; }
          if (!(+m[2] >= 0.1 && +m[2] <= 2000)) err('V must be between 0.1 and 2000 mm/s');
          const d = AX6.map(k => a[k] || 0);
          if (d.slice(0, 3).some(x => Math.abs(x) > 10000)) err('X, Y and Z must be between -10000 and 10000 mm');
          if (d.slice(3).some(x => Math.abs(x) > 360)) err('RX, RY and RZ must be between -360 and 360°');
          ins.push({ line: li, op, d, v: +m[2] }); break;
        }
        case 'TIMER':
          if (!(m = /^T=(\d+(?:\.\d+)?)$/.exec(rest))) { wrong(op); break; }
          if (!(+m[1] >= 0.01 && +m[1] <= 600)) err('T must be between 0.01 and 600 s');
          ins.push({ line: li, op, t: +m[1] }); break;
        case 'TOOL':
          if (!/^[0-7]$/.test(rest)) { wrong(op); break; }
          ins.push({ line: li, op, n: +rest }); break;
        case 'FRAME':
          if (!/^(BASE|TOOL|UF[1-9])$/.test(rest)) { wrong(op); break; }
          ins.push({ line: li, op, ref: rest }); break;
        case 'SHIFT': {
          if (rest === 'OFF') { ins.push({ line: li, op, off: true }); break; }
          const a = axisWords(rest, AX3);
          if (!a) { wrong(op); break; }
          const d = AX3.map(k => a[k] || 0);
          if (d.some(x => Math.abs(x) > 10000)) err('X, Y and Z must be between -10000 and 10000 mm');
          ins.push({ line: li, op, d }); break;
        }
        case 'HAND':
          if (rest !== 'OPEN' && rest !== 'CLOSE') { wrong(op); break; }
          ins.push({ line: li, op, open: rest === 'OPEN' }); break;
        case 'SET':
          if (!(m = /^(B\d{3}) ([+-]?\d+)$/.exec(rest))) { wrong(op); break; }
          ins.push({ line: li, op, b: counter(m[1]), v: whole(m[2]) }); break;
        case 'INC': case 'DEC':
          if (!/^B\d{3}$/.test(rest)) { wrong(op); break; }
          ins.push({ line: li, op, b: counter(rest) }); break;
        case 'JUMP':
          if ((m = /^\*([A-Z0-9_]{1,12})$/.exec(rest))) ins.push({ line: li, op, label: m[1] });
          else if ((m = /^\*([A-Z0-9_]{1,12}) IF (B\d{3}) ?(<>|<=|>=|=|<|>) ?(?:(B\d{3})|([+-]?\d+))$/.exec(rest))) {
            ins.push({ line: li, op, label: m[1], cond: { a: counter(m[2]), cmp: m[3], b: m[4] ? counter(m[4]) : null, v: m[4] ? 0 : whole(m[5]) } });
          } else wrong(op);
          break;
        case 'CALL': {
          const name = t.slice(4).trim();
          if (!name || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/.test(name)) { wrong(op); break; }
          ins.push({ line: li, op, name }); break;
        }
        case 'MSG': {
          const text = raw.trim().slice(3).trim();
          if (!text) { wrong(op); break; }
          if (text.length > 120) err('The text can have at most 120 characters');
          ins.push({ line: li, op, text: text.slice(0, 120) }); break;
        }
        case 'ARCON': case 'ARCOF': case 'RET': case 'NOP': case 'END':
          if (rest) { wrong(op); break; }
          ins.push({ line: li, op }); break;
        default: err(`Unknown instruction "${t.split(' ')[0]}"`);
      }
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

  // plan one motion. start, target, via: joint angles [deg]; returns { traj } or { error }
  // kind IMOV: target = { p, R, turn? } is a tool pose; turn(s) gives the orientation on the way, angle its length [deg]
  function plan(sim, kind, start, target, speed, via) {
    const rb = sim.rb, n = sim.n, cfg = sim.cfg;
    const lim = (q, what) => { for (let k = 0; k < n; k++) if (q[k] < cfg[k].minDeg - 1e-6 || q[k] > cfg[k].maxDeg + 1e-6) return `${what} is outside the soft limits of J${k + 1} (${q[k].toFixed(1)}°)`; return null; };
    const inc = kind === 'IMOV';
    let e = inc ? null : lim(target, 'The target position'); if (e) return { error: e };
    if (via) { e = lim(via, 'The middle position'); if (e) return { error: e }; }
    const vmax100 = cfg.map(c => c.maxSpeed), amax = cfg.map(c => c.maxAccel);
    // the whole path is checked for collisions
    const free = qs => {
      const lim = sim.col.limits(qs[0].map(x => x * D), App.Collide.PLAN), M = qs.length - 1;
      const per = sim.col.steps(); let S = 0; for (let i = 0; i < M; i++) S += Math.max(qs[i].reduce((a, x, k) => a + per[k] * Math.abs(qs[i + 1][k] - x), 0), ...qs[i].map((x, k) => Math.abs(qs[i + 1][k] - x) / 2));
      const N = Math.max(2, Math.ceil(S), Math.min(M, 40)), way = sim.col.way(per);
      for (let i = 1; i <= N; i++) {
        const x = i / N * M, j = Math.min(M - 1, Math.floor(x)), f = x - j, p = sim.col.hit(qs[j].map((a, k) => (a + f * (qs[j + 1][k] - a)) * D), lim, 1, way);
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
    const P0 = K.tcp(rb, rad(start)), P1 = inc ? target : K.tcp(rb, rad(target));
    const q0 = K.quatFromMat(P0.R), q1 = K.quatFromMat(P1.R), theta = inc && target.turn ? target.angle : K.rotAngle(P0.R, P1.R) * R2D;
    const turnAt = inc && target.turn ? target.turn : s => K.matFromQuat(K.slerp(q0, q1, s));
    let pathAt, L;
    if (kind === 'MOVL' || inc) {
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
    if (L < 1e-3 && rot < 1e-3) {
      const to = inc ? start : target;
      return { traj: makeTraj([start.slice(), to.slice()], jointTime([start, to], vmax100, amax), { kind }) };
    }
    const Mn = clamp(Math.ceil(L / 0.5 + rot / 0.5), 2, 6000);
    const lo = cfg.map(c => c.minDeg * D), hi = cfg.map(c => c.maxDeg * D);
    const qs = [start.slice()];
    let qr = rad(start);
    for (let i = 1; i <= Mn; i++) {
      const s = i / Mn, R = turnAt(s);
      const r = K.ik(rb, { p: pathAt(s), R }, qr, { lo, hi, posOnly });
      if (!r.ok) return { error: `The path is not reachable at ${Math.round(s * 100)} % (out of reach, soft limit or singularity)` };
      const qd = r.q.map(x => x * R2D), prev = qs[qs.length - 1];
      for (let k = 0; k < n; k++) if (Math.abs(qd[k] - prev[k]) > 4) return { error: `The path passes close to a singularity at ${Math.round(s * 100)} % (J${k + 1} would jump ${Math.abs(qd[k] - prev[k]).toFixed(1)}°). Use MOVJ or change the points.` };
      qs.push(qd); qr = r.q;
    }
    const end = qs[qs.length - 1];
    if (!inc) for (let k = 0; k < n; k++) if (Math.abs(end[k] - target[k]) > 0.5) return { error: `The target is reached in a different arm configuration than the taught position (J${k + 1} differs by ${Math.abs(end[k] - target[k]).toFixed(1)}°). Use MOVJ.` };
    if (!inc) qs[qs.length - 1] = target.slice();
    e = free(qs); if (e) return { error: e };
    // a pure turn of IMOV has no path length: V then counts in °/s
    const wr = inc && L < 1e-3 ? Math.min(W_ROT, speed) : W_ROT;
    const Tc = Math.max(1.875 * L / speed, Math.sqrt(5.7735 * L / A_LIN), 1.875 * rot / wr, Math.sqrt(5.7735 * rot / A_ROT));
    const Tj = jointTime(qs, vmax100, amax);
    return { traj: makeTraj(qs, Math.max(Tc, Tj), { kind, limited: Tj > Tc * 1.001, length: L }) };
  }

  // ---------- tool poses ----------
  const rad = a => a.map(x => x * D);
  const limits = env => ({ lo: env.cfg.map(c => c.minDeg * D), hi: env.cfg.map(c => c.maxDeg * D), posOnly: env.n < 6 });
  // orientation of a frame in base coordinates, or null when it doesn't exist
  function frameR(env, ref, q) {
    if (ref === 'BASE') return M.I();
    if (ref === 'TOOL') return K.tcp(env.rb, rad(q)).R;
    const f = env.world && env.world.frame ? env.world.frame(ref, rad(q)) : null;
    return f ? f.R : null;
  }
  // joint angles [deg] of the pose q moved by d [m, base axes] with the same orientation, or null
  function moved(env, q, d, near) {
    const P = K.tcp(env.rb, rad(q)), o = limits(env), N = Math.max(1, Math.ceil(V.len(d) / 0.05));
    let x = rad(q), ok = true;
    for (let i = 1; i <= N && ok; i++) { // in small steps, so that the arm configuration stays the same
      const r = K.ik(env.rb, { p: V.add(P.p, V.mul(d, i / N)), R: P.R }, x, o);
      ok = r.ok; x = r.q;
    }
    if (ok) return x.map(a => a * R2D);
    for (const s of [q, near]) { const r = s && K.ik(env.rb, { p: V.add(P.p, d), R: P.R }, rad(s), o); if (r && r.ok) return r.q.map(a => a * R2D); }
    return null;
  }
  // Joint angles [deg] for a tool pose { p [m], R } or null. R = null: the tool points down in base z.
  // near: angles [deg] that the result should be close to. opt.turns: allowed turns about z [rad] when R is null;
  // opt.free: only positions without collision; opt.seeds: more starting positions [deg]
  function solve(env, goal, near, opt = {}) {
    const o = limits(env), rb = env.rb, home = rb.home.map(x => x * R2D), n = env.n;
    const lim = q => q.map((x, k) => clamp(x, env.cfg[k].minDeg, env.cfg[k].maxDeg));
    // first axis turned towards the goal
    const facing = s => {
      const p = K.tcp(rb, rad(s)).p, b = rb.bodies[rb.dofs[0]].joint, z = b ? M.mv(b.R, b.axis)[2] : 0;
      if (Math.abs(z) < 0.9 || Math.hypot(p[0], p[1]) < 1e-3) return null;
      let a = (Math.atan2(goal.p[1], goal.p[0]) - Math.atan2(p[1], p[0])) * R2D * Math.sign(z);
      a = a > 180 ? a - 360 : a < -180 ? a + 360 : a;
      const q = s.slice(); q[0] += a; return lim(q);
    };
    const seeds = [near, near && facing(near), home, facing(home)].concat(opt.seeds || []).filter(Boolean).map(lim);
    if (n === 6) [facing(home) || home].forEach(h => [[0, 20, 20, 0, 0, 0], [0, 20, -20, 0, 40, 0], [0, -20, 30, 0, -40, 0], [0, 0, 0, 180, 0, 0], [0, 0, 0, 0, 0, 180]].forEach(d => seeds.push(lim(h.map((x, k) => x + d[k])))));
    const turns = goal.R ? [null] : opt.turns || Array.from({ length: 12 }, (_, i) => i * Math.PI / 6);
    const ref = near || home;
    let best = null, cost = Infinity;
    for (const t of turns) {
      const R = goal.R || M.rpy(Math.PI, 0, t);
      for (const s of seeds) {
        const r = K.ik(rb, { p: goal.p, R }, rad(s), Object.assign({ maxIter: 60 }, o));
        if (!r.ok) continue;
        const q = r.q.map((x, k) => { // the turn of each axis that is closest to `near`
          let d = x * R2D; const c = env.cfg[k];
          while (d - ref[k] > 180 && d - 360 >= c.minDeg) d -= 360;
          while (d - ref[k] < -180 && d + 360 <= c.maxDeg) d += 360;
          return d;
        });
        const c = q.reduce((a, x, k) => a + Math.abs(x - ref[k]) * (k < 3 ? 2 : 1), 0);
        if (c >= cost - 1e-6 || (opt.free && env.col && env.col.hit(rad(q)))) continue;
        best = q; cost = c;
        if (near && c < 30) return best;
      }
    }
    return best;
  }

  // ---------- program flow: jumps, calls, counters, frame and shift (the same for running and checking) ----------
  const MOVES = { MOVJ: 1, MOVL: 1, MOVC: 1, IMOV: 1 }, SILENT = { LABEL: 1, NOP: 1 };
  class Machine {
    constructor(prog, subs) {
      const unit = p => ({ prog: p, code: parse(p.src, p.pos), key: callKey(p.name) });
      this.main = unit(prog); this.subs = new Map();
      (subs || []).forEach(p => { const u = unit(p); if (u.key !== this.main.key && !this.subs.has(u.key)) this.subs.set(u.key, u); });
      this.reset();
    }
    // start of the main program; the mounted tool stays
    reset() { this.unit = this.main; this.pc = 0; this.stack = []; this.vars = new Int32Array(COUNTERS); this.frame = 'BASE'; this.shift = [0, 0, 0]; this.goal = null; this.arc = false; }
    find(name) { const k = callKey(name); return k === this.main.key ? this.main : this.subs.get(k) || null; }
    // all errors that can be found before the start: [{ prog, line, msg }]
    check() {
      const out = [], state = new Map(), deep = new Map();
      const visit = (u, path) => { // → number of nested calls below u
        if (deep.has(u)) return deep.get(u);
        state.set(u, 1);
        u.code.errors.forEach(e => out.push({ prog: u.prog, line: e.line, msg: e.msg }));
        let d = 0;
        for (const i of u.code.ins) {
          if (i.op !== 'CALL') continue;
          const c = this.find(i.name), way = path.concat(u), err = msg => { if (!out.some(e => e.prog === u.prog && e.line === i.line && e.msg === msg)) out.push({ prog: u.prog, line: i.line, msg }); };
          if (!c) err(`There is no program "${i.name}" for this robot`);
          else if (state.get(c) === 1) err(`Programs must not call each other in a circle: ${way.slice(way.indexOf(c)).concat(c).map(x => x.prog.name).join(' → ')}`);
          else d = Math.max(d, 1 + visit(c, way));
        }
        state.set(u, 2); deep.set(u, d);
        return d;
      };
      if (visit(this.main, []) > DEPTH) { const i = this.main.code.ins.find(x => x.op === 'CALL'); out.push({ prog: this.main.prog, line: i.line, msg: `Calls may be nested ${DEPTH} deep at most` }); }
      return out;
    }
    at() { return this.unit.code.ins[this.pc] || null; }
    // goes back from finished programs; true at the end of the main program
    settle() {
      while (this.pc >= this.unit.code.ins.length) { if (!this.stack.length) return true; const c = this.stack.pop(); this.unit = c.unit; this.pc = c.pc; }
      return false;
    }
    test(c) { const a = this.vars[c.a], b = c.b == null ? c.v : this.vars[c.b]; return { '=': a === b, '<>': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b }[c.cmp]; }
    // executes an instruction that needs neither time nor a device; returns an error text or null.
    // now() gives the present joint angles [deg]
    flow(env, i, now) {
      const count = v => { if (v < VMIN || v > VMAX) return `Counter B${String(i.b).padStart(3, '0')} would leave the range ${VMIN} to ${VMAX}`; this.vars[i.b] = v; this.pc++; return null; };
      switch (i.op) {
        case 'JUMP': this.pc = !i.cond || this.test(i.cond) ? this.unit.code.labels[i.label] : this.pc + 1; return null;
        case 'END': case 'RET': this.pc = this.unit.code.ins.length; return null;
        case 'SET': return count(i.v);
        case 'INC': return count(this.vars[i.b] + 1);
        case 'DEC': return count(this.vars[i.b] - 1);
        case 'CALL': {
          const u = this.find(i.name);
          if (!u) return `There is no program "${i.name}" for this robot`;
          if (this.stack.length >= DEPTH) return `Calls may be nested ${DEPTH} deep at most`;
          this.stack.push({ unit: this.unit, pc: this.pc + 1 }); this.unit = u; this.pc = 0; return null;
        }
        case 'FRAME': if (!frameR(env, i.ref, now())) return `The user frame ${i.ref} does not exist in this workstation`; this.frame = i.ref; this.pc++; return null;
        case 'SHIFT': {
          if (i.off) { this.shift = [0, 0, 0]; this.pc++; return null; }
          const R = frameR(env, this.frame, now()); // kept in base axes, so that a later FRAME doesn't change it
          if (!R) return `The user frame ${this.frame} does not exist in this workstation`;
          this.shift = V.add(this.shift, M.mv(R, V.mul(i.d, 0.001))); this.pc++; return null;
        }
        default: this.pc++; return null; // LABEL, NOP
      }
    }
    // taught position with the present shift: { q } or { error }
    place(env, name, start) {
      const q = this.unit.prog.pos[name];
      if (V.len(this.shift) < 1e-7) return { q };
      const r = moved(env, q, this.shift, start);
      return r ? { q: r } : { error: `${name} can't be reached with the shift X=${this.shift.map(x => (x * 1000).toFixed(1)).join(' Y=').replace(/ Y=([^ ]*)$/, ' Z=$1')} mm in base axes (out of reach, soft limit or singularity)` };
    }
    // plans the motion of instruction i from the joint angles start [deg]: { traj, span, end } or { error, end }
    motion(env, i, start) {
      const n = this.unit.code.ins[this.pc + 1];
      if (i.op === 'IMOV') {
        const no = env.world ? env.world.toolNo : 0;
        let g = this.goal; // an interrupted motion goes to its old target
        if (g && g.tool === no && g.turn) { // the rest of the turn, in the same direction
          const d = g.done, f = g.turn, R0 = K.tcp(env.rb, rad(start)).R;
          g = K.rotAngle(R0, f(d)) < 0.01 ? { p: g.p, R: g.R, tool: no, turn: s => M.mul(M.mul(f(d + (1 - d) * s), M.T(f(d))), R0), angle: g.angle * (1 - d) } : { p: g.p, R: g.R, tool: no };
        }
        if (!g || g.tool !== no) {
          const P = K.tcp(env.rb, rad(start)), F = frameR(env, this.frame, start);
          if (!F) return { error: `The user frame ${this.frame} does not exist in this workstation` };
          const a = rad(i.d.slice(3)), B = M.mul(M.T(F), P.R), turn = s => M.mul(F, M.mul(M.rpy(a[0] * s, a[1] * s, a[2] * s), B));
          g = { p: V.add(P.p, M.mv(F, V.mul(i.d, 0.001))), R: turn(1), turn, angle: Math.abs(i.d[3]) + Math.abs(i.d[4]) + Math.abs(i.d[5]) };
          this.goal = { p: g.p, R: g.R, tool: no, turn, angle: g.angle, done: 0 };
        }
        const r = plan(env, 'IMOV', start, g, i.v);
        if (r.error) { if (!this.goal || !this.goal.done) this.goal = null; return { error: r.error }; }
        return { traj: r.traj, span: 1, end: r.traj.qs[r.traj.M] };
      }
      if (i.role === 'end' || (i.role === 'mid' && !n)) return { error: 'MOVC sequence entered in the middle (check JUMP targets)' };
      const a = this.place(env, i.p, start); if (a.error) return a;
      let r, end = a.q, span = 1;
      if (i.op === 'MOVJ') r = plan(env, 'MOVJ', start, a.q, i.v);
      else if (i.role === 'mid') {
        const b = this.place(env, n.p, a.q); if (b.error) return b;
        end = b.q; span = 2; r = plan(env, 'MOVC', start, b.q, n.v, a.q);
      } else r = plan(env, 'MOVL', start, a.q, i.v);
      return r.error ? { error: r.error, end, span } : { traj: r.traj, span, end };
    }
  }

  // ---------- runner ----------
  class Runner {
    constructor() {
      this.state = 'idle'; this.override = 100; this.rate = 0; this.cycle = 'once'; this.motion = null; this.timer = null; this.wait = null;
      this.msg = ''; this.note = ''; this.prog = null; this.subs = []; this.m = null; this.lit = false; this.first = null; this.plain = null;
    }
    attach(sim) {
      this.sim = sim; this.state = 'idle'; if (this.m) this.m.reset(); this.motion = null; this.timer = null; this.wait = null; this.rate = 0; this.msg = ''; this.note = ''; this.lit = false;
      sim.hook = s => this.update(s);
      sim.onAbort = r => this.abort(r);
    }
    // subs: the programs that are called, see App.Programs.closure
    setProgram(prog, subs) {
      if (this.active()) return false;
      this.arcOff();
      this.prog = prog; this.subs = subs || []; this.m = null; this.state = 'idle'; this.msg = ''; this.note = '';
      return true;
    }
    // new versions of the called programs; a program that was stopped or stepped goes on where it is
    setSubs(subs) {
      if (this.active()) return false;
      const old = this.m, same = (a, b) => !!b && (a === b || (a.prog.id === b.prog.id && a.prog.src === b.prog.src && JSON.stringify(a.prog.pos) === JSON.stringify(b.prog.pos)));
      this.subs = subs || []; this.m = null;
      if (!old || !this.prog) return true;
      const m = this.m = new Machine(this.prog, this.subs), now = u => (u === old.main ? m.main : m.subs.get(u.key));
      const at = old.stack.concat({ unit: old.unit, pc: old.pc }), bad = at.findIndex(x => x.unit !== old.main && !same(x.unit, now(x.unit)));
      m.vars = old.vars; m.frame = old.frame; m.shift = old.shift; m.goal = old.goal; m.arc = old.arc;
      if (bad > 0) { at.length = bad; at[bad - 1].pc--; m.goal = null; } // a changed program is called again
      const cur = at.pop();
      m.stack = at.map(x => ({ unit: now(x.unit), pc: x.pc })); m.unit = now(cur.unit); m.pc = cur.pc;
      return true;
    }
    active() { return this.state === 'run' || this.state === 'hold' || !!this.stopReq || !!this.motion || !!this.timer || !!this.wait; }
    get pc() { return this.m ? this.m.pc : 0; }
    set pc(v) { if (this.m) this.m.pc = v; }
    get code() { return this.m ? this.m.unit.code : null; }
    get vars() { return this.m ? this.m.vars : new Int32Array(COUNTERS); }
    // programs that wait for the end of a call: [{ prog, line }]
    get stack() { return this.m ? this.m.stack.map(x => ({ prog: x.unit.prog, line: (x.unit.code.ins[x.pc - 1] || { line: 0 }).line })) : []; }
    // the program that is being executed now; curLine() is a line of it
    cur() { return this.m ? this.m.unit.prog : this.prog; }
    curLine() { const c = this.code; if (!c) return -1; const i = c.ins[Math.min(this.pc, c.ins.length - 1)]; return i ? i.line : -1; }
    // all programs in use
    programs() { return this.m ? [this.prog].concat(Array.from(this.m.subs.values(), u => u.prog)) : this.prog ? [this.prog].concat(this.subs) : []; }
    where(line = this.curLine(), prog = this.cur()) { return prog && prog !== this.prog ? `${prog.name}, line ${line + 1}` : `line ${line + 1}`; }
    // next instruction after the present one that does something: { prog, line } or null at the end
    ahead() {
      if (!this.m && this.prog && this.first !== this.prog) { this.first = this.prog; this.plain = new Machine(this.prog, this.subs); }
      const m = this.m || (this.prog && this.plain); if (!m) return null;
      let unit = m.unit, pc = m.pc + (this.motion ? this.motion.span || 1 : this.timer || this.wait ? 1 : 0), top = m.stack.length, again = false;
      for (let g = 0; g < 500; g++) {
        const i = unit.code.ins[pc];
        if (!i || i.op === 'END' || (i.op === 'RET' && !top)) {
          if (top) { top--; unit = m.stack[top].unit; pc = m.stack[top].pc; continue; }
          if (again || this.cycle !== 'continuous' || !this.active()) return null;
          again = true; pc = 0; continue;
        }
        if (i.op === 'JUMP' && !i.cond) { pc = unit.code.labels[i.label]; if (pc == null) return null; continue; }
        if (SILENT[i.op]) { pc++; continue; }
        return { prog: unit.prog, line: i.line };
      }
      return null;
    }
    compile() { if (!this.m) this.m = new Machine(this.prog, this.subs); return this.m.main.code; }
    precheck() {
      const s = this.sim;
      if (!this.prog) return 'No program loaded.';
      if (s.estop) return 'Release the E-STOP first.';
      if (!s.running) return 'Start the simulation first (START).';
      const man = s.ax.findIndex(a => a.mode !== 'AUTO'); if (man >= 0) return `J${man + 1} is in MANUAL mode. Switch all axes to AUTO.`;
      if (s.ax.some(a => a.step)) return 'A test is running.';
      if (s.tune) return 'Auto-tune is running.';
      if (s.jog) return 'The arm is being moved by hand. Wait until it stands still.';
      const c = this.compile(), e = this.m.check()[0];
      if (e) return e.prog === this.prog ? `Line ${e.line + 1}: ${e.msg}` : `Program ${e.prog.name}, line ${e.line + 1}: ${e.msg}`;
      if (!c.ins.some(i => !SILENT[i.op] && i.op !== 'JUMP' && i.op !== 'END' && i.op !== 'RET')) return 'The program has no instructions.';
      if (this.programs().some(p => p.robotId && p.robotId !== s.rb.id)) return 'This program was taught on another robot.';
      return null;
    }
    run(step) {
      if (this.state === 'run') return null;
      if (this.state !== 'hold') { const e = this.precheck(); if (e) return e; }
      else if (this.sim.estop || !this.sim.running) return this.sim.estop ? 'Release the E-STOP first.' : 'Start the simulation first (START).';
      if (this.state === 'end' || (this.pc >= this.code.ins.length && !this.m.stack.length)) { this.m.reset(); this.note = ''; }
      this.stepMode = !!step; this.worked = true; this.state = 'run'; this.msg = step ? 'Step' : 'Running';
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: ${step ? 'step' : 'run'} from ${this.where()}`);
      App.emit('prog'); return null;
    }
    hold() { if (this.state !== 'run') return; this.state = 'hold'; this.msg = 'Hold'; this.sim.log('EVENT', -1, `Program ${this.prog.name}: hold at ${this.where()}`); App.emit('prog'); }
    stop() {
      if (!this.active()) { this.arcOff(); if (this.state !== 'idle') { this.state = 'idle'; App.emit('prog'); } return; }
      this.stopReq = true; if (this.state === 'run') this.state = 'hold';
      this.msg = 'Stopping';
      if (!this.sim.running) this.finishStop();
      App.emit('prog');
    }
    // next start line of the main program (0-based source line)
    setLine(line) {
      if (this.active() || !this.prog) return false;
      const c = this.compile(), i = c.ins.findIndex(x => x.line >= line);
      if (i < 0) return false;
      this.arcOff(); this.m.reset(); // what earlier lines have set is not known
      this.pc = i; while (this.pc > 0 && (c.ins[this.pc].role === 'mid' || c.ins[this.pc].role === 'end')) this.pc--;
      this.state = 'idle'; this.msg = ''; this.note = ''; App.emit('prog'); return true;
    }
    rewind() { this.arcOff(); if (this.m) this.m.reset(); this.state = 'idle'; this.msg = ''; this.note = ''; }
    resetPc() { if (this.active()) return false; this.rewind(); App.emit('prog'); return true; }
    clearWork() {
      const g = this.m && this.m.goal, t = this.motion;
      if (g && t && g.turn) g.done += (1 - g.done) * QU(t.T > 0 ? clamp(t.tau / t.T, 0, 1) : 1); // how far an IMOV has come
      this.motion = null; this.timer = null; this.wait = null; this.rate = 0; this.stopReq = false;
    }
    finishStop() {
      this.clearWork(); this.arcOff();
      this.release(); this.state = 'idle'; this.msg = 'Stopped';
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: stopped at ${this.where()}`);
      App.emit('prog');
    }
    // the profile generator takes the axes over again, holding the present reference
    release() {
      const s = this.sim; s.ext = false;
      s.ax.forEach((a, k) => { a.refv = 0; a.target = clamp(a.ref, s.cfg[k].minDeg, s.cfg[k].maxDeg); s.cfg[k].sp = a.target; });
    }
    abort(reason) {
      if (!this.sim) return;
      this.arcOff();
      if (reason === 'reset' && !this.active()) { this.rewind(); App.emit('prog'); return; }
      if (!this.active()) return;
      this.clearWork();
      this.state = 'idle'; this.msg = `Aborted (${reason})`; this.sim.log('EVENT', -1, `Program aborted at ${this.where()} (${reason})`);
      if (reason === 'reset') this.rewind();
      App.emit('prog');
    }
    fail(msg) {
      const s = this.sim, line = this.curLine() + 1, p = this.cur(), sub = p !== this.prog;
      this.clearWork(); this.arcOff();
      this.release(); this.state = 'error'; this.msg = sub ? `Program ${p.name}, line ${line}: ${msg}` : `Line ${line}: ${msg}`;
      s.raise('PROG', -1, 'ALARM', `Program ${p.name}, line ${line}: ${msg}`); s.clear('PROG', -1);
      App.emit('prog');
    }

    // ---------- welding arc: burns only while the program runs ----------
    light(on) {
      const w = this.sim && this.sim.world;
      if (this.lit === on && (!on || !w || w.arc)) return null; // the simulation switches the arc off too
      const e = w && w.setArc ? w.setArc(on) : on ? 'There is no welding torch' : null;
      if (!e || !on) this.lit = on;
      return on ? e : null;
    }
    arcOff() { if (this.m) this.m.arc = false; this.light(false); }
    rest() { this.light(false); } // the simulation was stopped; the arc comes back with the next tick

    // the program takes the axes over
    own(s) { this.worked = true; if (!s.ext) { s.ext = true; s.ax.forEach((a, k) => { a.refv = 0; a.target = a.ref; s.cfg[k].sp = a.ref; }); } }
    // called by the simulation every control tick (1 ms of simulation time)
    update(s) {
      const want = this.state === 'run' ? this.override / 100 : 0;
      this.rate += clamp(want - this.rate, -5 * DT, 5 * DT);
      if (this.rate < 1e-9) this.rate = 0;
      if (this.motion || this.timer || this.wait) {
        const man = s.ax.findIndex(a => a.mode !== 'AUTO');
        if (man >= 0) { this.fail(`J${man + 1} was switched to MANUAL`); return; }
      }
      if (this.m && (this.lit || this.m.arc)) {
        const e = this.light(this.m.arc && (this.state === 'run' || (!!this.motion && this.rate > 0)));
        if (e) { this.fail(e); return; }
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
      if (this.wait) { if (this.state === 'run') this.device(s); return; }
      if (this.state === 'run') this.exec(s);
    }
    // tool change and gripper: first the arm has to stand still, then the device needs its time
    device(s) {
      const w = this.wait, i = w.i, world = s.world;
      w.t += DT;
      if (!w.done) {
        const still = s.ax.every((a, k) => Math.abs(s.qd[k]) * R2D < 0.05 && Math.abs(a.err) < 0.05);
        if (!still && w.t < 2) return;
        if (i.op === 'HAND' && world && world.busy && w.t < 4) return;
        const e = i.op === 'TOOL' ? (s.changeTool ? s.changeTool(i.n) : 'The tool can\'t be changed') : world && world.hand ? world.hand(i.open) : 'There is no gripper';
        if (e) { this.fail(this.sentence(e)); return; }
        w.done = true; w.t = 0;
        if (i.op === 'HAND') return;
      }
      if (i.op === 'HAND' && world.busy && w.t < 5) return;
      this.wait = null; this.next(1);
    }
    sentence(t) { return String(t).replace(/\.$/, ''); }
    next(n) {
      const m = this.m;
      if (m) { m.pc += n; m.goal = null; }
      if (this.stepMode && this.state === 'run') { this.state = 'idle'; this.msg = 'Step done'; this.release(); }
      if (!m || m.settle()) this.endOfProgram();
      App.emit('prog');
    }
    endOfProgram() {
      this.arcOff();
      if (this.m) this.m.reset();
      if (this.cycle === 'continuous' && this.state === 'run') { if (!this.worked) this.fail(NO_MOTION); this.worked = false; return; }
      this.release(); this.state = 'end'; this.msg = 'Program end';
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: end`);
    }
    exec(s) {
      const m = this.m;
      for (let guard = 0; guard < GUARD; guard++) {
        if (m.settle()) { this.endOfProgram(); App.emit('prog'); return; }
        const i = m.at();
        if (i.op === 'TIMER') { this.own(s); this.timer = { left: i.t }; App.emit('prog'); return; }
        if (MOVES[i.op]) {
          const r = m.motion(s, i, s.ax.map(a => a.ref));
          if (r.error) { this.fail(r.error); return; }
          this.motion = r.traj; this.motion.span = r.span;
          s.ext = true; this.worked = true;
          App.emit('prog');
          return;
        }
        if (i.op === 'HAND' || (i.op === 'TOOL' && !(s.world && s.world.toolNo === i.n))) { if (i.op === 'TOOL') this.arcOff(); this.own(s); this.wait = { i, t: 0, done: false }; App.emit('prog'); return; }
        // a step ends after every instruction except labels, NOP, plain jumps and the end of the main program
        const quiet = SILENT[i.op] || (i.op === 'JUMP' && !i.cond) || ((i.op === 'END' || i.op === 'RET') && !m.stack.length);
        let e = null;
        if (i.op === 'ARCON' || i.op === 'ARCOF') { e = this.light(i.op === 'ARCON'); if (!e) { m.arc = i.op === 'ARCON'; m.pc++; } }
        else if (i.op === 'MSG') { this.note = i.text; s.log('EVENT', -1, `Message of program ${m.unit.prog.name}: ${i.text}`); guard += 200; m.pc++; App.emit('prog'); }
        else e = m.flow(s, i, () => s.ax.map(a => a.ref));
        if (e) { this.fail(this.sentence(e)); return; }
        if (this.stepMode && !quiet) { this.next(0); return; }
      }
      this.fail(NO_MOTION);
    }
  }

  // ---------- execution without time ----------
  // lets the page draw and react; a message, because timers of a hidden window are slowed down to one per second
  const breathe = () => new Promise(res => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); res(); }; c.port2.postMessage(0); });
  // Follows jumps, calls, tools and the gripper like the runner. planner: sim.planner() (it is changed).
  // opt: limit = greatest number of motions and waits, ms = greatest calculation time, max = greatest number of problems,
  // alive() → false stops with an error. end: 'end' | 'loop' (repeats itself for ever) | 'limit' | 'error'
  async function simulate(pl, prog, subs, opt = {}) {
    const limit = opt.limit || 3000, ms = opt.ms || 20000, max = opt.max || 5, m = new Machine(prog, subs), out = { problems: [], steps: 0, moves: 0, motions: 0, used: new Set(), time: 0, end: 'end', q: null };   // motions: the arm really moved; used: instructions that were executed
    const add = (msg, line, p) => {
      if (!out.problems.some(e => e.line === line && e.msg === msg && e.progId === p.id)) out.problems.push({ progId: p.id, prog: p.name, line, msg });
      return out.problems.length >= max;
    };
    const bad = m.check();
    if (bad.length) { bad.slice(0, max).forEach(e => add(e.msg, e.line, e.prog)); out.end = 'error'; return out; }
    const w = pl.world, seen = new Map(), t0 = performance.now();
    let q = Array.from(pl.q), last = t0, idle = 0;
    const stop = end => { out.end = end; out.q = q; return out; };
    for (;;) {
      if (m.settle()) return stop(out.problems.length ? 'error' : 'end');
      const now = performance.now();
      if (now - last > 30) { // long programs must not freeze the picture
        if (now - t0 > ms) return stop(out.problems.length ? 'error' : 'limit');
        await breathe();
        if (opt.alive && !opt.alive()) throw new Error('The simulation was closed in the meantime.');
        last = performance.now();
      }
      const i = m.at(), p = m.unit.prog, from = m.pc, unit = m.unit;
      out.steps++;
      if (++idle > GUARD) { add(NO_MOTION, i.line, p); return stop('error'); }
      let e = null;
      if (!MOVES[i.op]) out.used.add(i);
      if (MOVES[i.op]) {
        const r = m.motion(pl, i, q);
        m.goal = null;
        if (r.error && (add(r.error, i.line, p) || !r.end)) return stop('error'); // goes on from the taught position
        if (r.traj && r.traj.T > 1e-3) { out.motions++; for (let k = 0; k < r.span; k++) out.used.add(unit.code.ins[from + k]); }
        q = r.end.slice(); pl.q = q; m.pc += r.span; out.moves++; idle = 0;
        if (r.traj) out.time += r.traj.T;
      } else if (i.op === 'TIMER') { out.time += i.t; out.moves++; idle = 0; m.pc++; }
      else if (i.op === 'TOOL') { if (w && w.toolNo !== i.n) { e = (pl.change || pl.setTool)(i.n); if (e) { add(e.replace(/\.$/, ''), i.line, p); return stop('error'); } } m.pc++; }
      else if (i.op === 'HAND') { e = pl.hand(i.open); out.time += 0.4; idle = 0; m.pc++; }
      else if (i.op === 'ARCON' || i.op === 'ARCOF') { m.arc = i.op === 'ARCON'; e = pl.setArc(m.arc); m.pc++; }
      else if (i.op === 'MSG') m.pc++;
      else {
        e = m.flow(pl, i, () => q);
        if (e) { add(e, i.line, p); return stop('error'); }
        if (i.op === 'JUMP' && m.unit === unit && m.pc <= from) {
          // the same state at the same jump again: the program repeats itself for ever
          const h = w && w.holding, key = [unit.key, from, m.stack.map(x => x.unit.key + x.pc).join(), m.vars.join(), m.frame, m.shift.map(x => x.toFixed(6)).join(), q.map(x => x.toFixed(2)).join(), w ? w.toolNo : 0, w ? w.handTarget : 0, h ? h.id : '', m.arc].join('|');
          if (seen.has(key)) {
            if (seen.get(key) === out.moves) { add(NO_MOTION, i.line, p); return stop('error'); }
            return stop(out.problems.length ? 'error' : 'loop');
          }
          seen.set(key, out.moves);
        }
      }
      if (e && add(e.replace(/\.$/, ''), i.line, p)) return stop('error');
      if (out.moves >= limit) return stop(out.problems.length ? 'error' : 'limit');
    }
  }

  App.Program = { parse, plan, Runner, simulate, breathe, solve, moved, callKey, PNAME, COUNTERS, EXAMPLE };
})();
