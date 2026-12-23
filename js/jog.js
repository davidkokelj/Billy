// Moving the robot by hand along or around the axes of a coordinate frame (or one joint) at a chosen speed.
// The path is a straight line or a rotation about the tool centre point. It is calculated a short distance ahead of the
// arm in small portions and checked for soft limits, singularities and collisions; the arm brakes before the last free
// point. Units here: mm and degrees along the path, joint angles in degrees.
'use strict';
(function () {
  const { D, R2D, V, M, clamp } = App, K = App.Kin, DT = App.Sim.DT;
  const KIND = {
    lin: { ds: 0.5, acc: 800, vmax: 250, u: 'mm' },     // node distance [mm], acceleration [mm/s²], highest speed [mm/s]
    rot: { ds: 0.25, acc: 240, vmax: 60, u: '°' },
    joint: { ds: 0.5, acc: 240, vmax: 60, u: '°' },
  };
  const BLOCK = 4;        // nodes that are calculated together; the last one is checked for collisions
  const SMOOTH = 40;      // ticks of the moving average that rounds the speed profile
  const TW = SMOOTH * DT;
  const CHECK = 16;       // ticks between two checks of the way ahead while parts of the workstation move
  const JUMP = 2;         // largest joint movement between two nodes [°]; more means a singularity
  const QUEUE = 5;        // steps that may wait for the present one
  const reasons = new WeakMap(); // sim -> why the last motion stopped
  const setWhy = (sim, t) => reasons.set(sim, t || '');
  // tells the 3D view where the motion ended (red area, see js/warn.js); block: { pair } or { k, side }
  function note(sim, block, kind) {
    if (!block) return;
    if (block.pair) sim.refused(block.pair, block.q, kind); else sim.atLimit(block.k, block.side);
  }
  const degT = v => App.fmt(v, 1).replace('-', '−') + '°';

  // ---------- frames and poses ----------
  // transform of a frame in base coordinates, or null; q [rad]
  function frame(sim, ref, q) {
    if (ref === 'BASE') return App.Tf.I();
    if (ref === 'TOOL') { const c = K.tcp(sim.rb, q); return { R: c.R, t: c.p }; }
    return (sim.world && sim.world.frame && sim.world.frame(ref, q)) || null;
  }
  // angles [°] of R = Rz(rz)·Ry(ry)·Rx(rx); for ry = ±90° rx is set to zero
  function angles(R) {
    const c = Math.hypot(R[0], R[3]), ry = Math.atan2(-R[6], c);
    if (c < 1e-6) return [0, ry * R2D, Math.atan2(-R[1], R[4]) * R2D];
    return [Math.atan2(R[7], R[8]) * R2D, ry * R2D, Math.atan2(R[3], R[0]) * R2D];
  }
  // tool centre point in a frame: { p [mm], r [°] } or null; q [rad]
  function pose(sim, ref, q) {
    const F = frame(sim, ref, q); if (!F) return null;
    const c = K.tcp(sim.rb, q), Ft = M.T(F.R);
    return { p: M.mv(Ft, V.sub(c.p, F.t)).map(x => x * 1000), r: angles(M.mul(Ft, c.R)).map(x => (x < -179.95 ? x + 360 : x)) }; // −180° and 180° are the same
  }

  // reason in words when joints would have to turn very fast between two poses
  function singular(q, prev) {
    let m = 0; q.forEach((x, k) => { if (Math.abs(x - prev[k]) > Math.abs(q[m] - prev[m])) m = k; });
    return m === 1 || m === 2 ? 'The arm is almost stretched out and cannot go further with this tool direction'
      : m > 2 ? 'Singular position: J4 and J6 would have to turn very fast. Turn J5 a few degrees first'
        : 'Singular position close to the axis of J1. Choose another direction or move single joints';
  }

  // ---------- one motion ----------
  class Motion {
    // path: { kind, at(s) → { p, R } or joint angles [°], dist (Infinity while a button is held) }
    constructor(sim, path, speed, hold) {
      const k = KIND[path.kind];
      this.path = path; this.hold = hold; this.run = true; this.queue = [];
      this.speed = clamp(speed, k.vmax * 0.004, k.vmax); this.acc = k.acc;
      this.last = Number.isFinite(path.dist) ? Math.max(1, Math.ceil(path.dist / k.ds - 1e-9)) : Infinity;
      this.ds = Number.isFinite(path.dist) ? path.dist / this.last : k.ds;
      this.why = ''; this.block = null; this.n = 0; this.final = false;    // final: the end of the path is known
      this.s = 0; this.v = 0; this.ring = new Float64Array(SMOOTH); this.sum = 0; this.ri = 0;
      this.qs = [sim.ax.map(a => a.ref)];
      this.rv = []; this.ra = [];           // limits of speed² and acceleration from the joints at every node
      this.v2 = []; this.a = [];            // the same for the rounded profile
      this.lim2 = [0];                      // speed² from which the arm can still stop at the end of the known path
      this.lag = Math.ceil(this.speed * TW / this.ds) + 1;
      this.rev = sim.world ? sim.world.rev : 0;
      this.cl = sim.col.limits(this.qs[0].map(x => x * D), App.Collide.PLAN);
      // started just outside the clearance of the protection: limits() leaves 0.02 mm, which must not lead inside it
      sim.col.pairs.forEach((p, i) => { if (this.cl[i] < p.m && this.cl[i] > p.m - 2e-5) this.cl[i] = p.m; });
      this.limits(sim, 0);
      for (let i = 0; i < 2; i++) this.plan(sim);
    }
    get end() { return this.qs.length - 1; }

    // joint angles of node i, or { why }
    node(sim, i, qs) {
      const n = sim.n, prev = qs[i - 1], pp = qs[i - 2], X = this.path.at(i * this.ds);
      let q;
      if (this.path.kind === 'joint') q = X;
      else {
        const rad = a => a.map(x => x * D), opt = { tolP: 1e-9, tolR: 1e-8, maxIter: 40 };
        let r = K.ik(sim.rb, X, rad(pp ? prev.map((x, k) => 2 * x - pp[k]) : prev), opt);
        if (!r.ok) r = K.ik(sim.rb, X, rad(prev), Object.assign(opt, { maxIter: 80 }));
        q = r.ok ? r.q.map(x => x * R2D) : null;
        if (!q) {
          if (!K.ik(sim.rb, X, rad(prev), { posOnly: true, tolP: 1e-5, maxIter: 60 }).ok) return { why: 'The arm cannot reach further in this direction' };
          return { why: singular(prev, pp || prev) };
        }
      }
      for (let k = 0; k < n; k++) {
        const c = sim.cfg[k];
        if ((q[k] < c.minDeg - 1e-6 && q[k] < prev[k] - 1e-9) || (q[k] > c.maxDeg + 1e-6 && q[k] > prev[k] + 1e-9)) return { block: { k, side: q[k] < c.minDeg ? 'lo' : 'hi' }, why: `J${k + 1} is at its soft limit (${degT(q[k] < c.minDeg ? c.minDeg : c.maxDeg)})` };
      }
      if (q.some((x, k) => Math.abs(x - prev[k]) > JUMP)) return { why: singular(q, prev) };
      return { q };
    }
    // calculates and checks the next portion of the path
    plan(sim) {
      if (this.final) return;
      const from = this.end, qs = this.qs, stop = (why, block) => { this.final = true; this.why = why; this.block = block || null; };
      // found ahead of the arm: reported by note() when the arm gets there, not now
      const hit = i => { const was = sim.quiet; sim.quiet = true; try { return sim.col.hit(qs[i].map(x => x * D), this.cl); } finally { sim.quiet = was; } };
      for (let i = from + 1; i <= from + BLOCK && !this.final; i++) {
        const r = this.node(sim, i, qs);
        if (r.why) stop(r.why, r.block); else { qs.push(r.q); if (i >= this.last) this.final = true; }
      }
      // links far away from the tool can move more than the tool: check in between as well
      let a = from;
      while (a < this.end) {
        let b = a + 1;
        while (b < this.end && qs[b + 1].every((x, k) => Math.abs(x - qs[a][k]) < 0.8)) b++;
        let p = hit(b);
        if (p) {
          let g = a; // last free node
          while (b - g > 1) { const m = (g + b) >> 1, h = hit(m); if (h) { b = m; p = h; } else g = m; }
          const q = qs[b].map(x => x * D);
          qs.length = g + 1;
          stop(sim.col.text(p), { pair: p, q });
          break;
        }
        a = b;
      }
      this.limits(sim, from);
    }
    // Parts on a conveyor move after the path was checked: checks the way that the arm needs to stop once more, with
    // additional clearance for the way of the part in this time, and ends the path in front of the part.
    recheck(sim) {
      const w = sim.world, col = sim.col, { qs, ds, cl } = this;
      if (!w || cl.pairs !== col.pairs || !w.items.some(i => i.moving || i.fall)) return;
      const now = Math.ceil(this.s / ds), rad = i => qs[i].map(x => x * D);
      let ac = Infinity; for (let i = Math.max(0, now - 1); i <= Math.min(this.end, now + this.lag * 4); i++) ac = Math.min(ac, this.a[i]);
      const way = this.v * this.v / (2 * ac), first = now + Math.ceil(way * 1.05 / ds) + 1; // the arm can stop at this node
      const to = Math.min(this.end, now + Math.ceil((way * 1.3 + this.v * CHECK * DT) / ds) + 4), time = this.v / ac + TW + CHECK * DT;
      if (first >= this.end) return;
      const T0 = col.pose(sim.ax.map(a => a.ref * D)), near = [];
      col.pairs.forEach((p, i) => {
        const it = p.o && p.o.it; if (!it || !(it.moving || it.fall) || cl[i] < 0) return;
        const b = (w.belts || []).find(x => x.it === it.on), m = cl[i] + (b ? b.v * time : 0), d = col.pairDist(p, T0, m + 1e-3);
        near.push([p, d > m ? m : Math.max(0, d - 2e-5)]); // already closer: only not closer still
      });
      for (let i = now, free = now; near.length && i <= to; i += 2) {
        const q = rad(i), T = col.pose(q), hit = near.find(([p, m]) => col.pairDist(p, T, m) <= m);
        if (!hit) { free = i; continue; }
        const end = Math.max(first, free); if (end >= this.end) return;
        qs.length = end + 1; this.final = true; this.why = col.text(hit[0]); this.block = { pair: hit[0], q };
        this.limits(sim, end);
        return;
      }
    }
    // limits of speed and acceleration from node `from` to the end, then backwards so that the arm can always stop
    limits(sim, from) {
      const { qs, ds, end, speed } = this, n = sim.n;
      for (let i = Math.max(0, from); i <= end; i++) {
        const a = qs[Math.max(0, i - 1)], b = qs[i], c = qs[Math.min(end, i + 1)], w = (Math.min(end, i + 1) - Math.max(0, i - 1)) * ds || ds;
        let v2 = speed * speed, ac = this.acc;
        for (let k = 0; k < n; k++) {
          const d1 = Math.abs(c[k] - a[k]) / w, d2 = i > 0 && i < end ? Math.abs(c[k] - 2 * b[k] + a[k]) / (ds * ds) : 0, C = sim.cfg[k];
          if (d1 > 1e-9) { const m = 0.92 * C.maxSpeed / d1; v2 = Math.min(v2, m * m); ac = Math.min(ac, 0.6 * C.maxAccel / d1); }
          if (d2 > 1e-9) v2 = Math.min(v2, 0.3 * C.maxAccel / d2);
        }
        this.rv[i] = v2; this.ra[i] = ac;
      }
      // the rounded motion is up to TW behind: a slow place counts until the arm has passed it
      for (let i = Math.max(0, from); i <= end; i++) {
        let v2 = this.rv[i], ac = this.ra[i];
        for (let j = Math.max(0, i - this.lag); j < i; j++) { const f = (i - j) * ds / TW; v2 = Math.min(v2, Math.max(this.rv[j], f * f)); ac = Math.min(ac, this.ra[j]); }
        this.v2[i] = v2; this.a[i] = ac;
      }
      this.lim2.length = end + 1; this.lim2[end] = 0;
      for (let i = end - 1, now = Math.floor(this.s / ds); i >= Math.max(0, now); i--) {
        const x = Math.min(this.v2[i], this.lim2[i + 1] + 2 * Math.min(this.a[i], this.a[i + 1]) * ds);
        if (i < from && this.lim2[i] === x) break;
        this.lim2[i] = x;
      }
    }
    // joint angles and their change per mm (or degree) at path position s
    at(s) {
      const { qs, ds, end } = this, n = qs[0].length;
      if (!end) return { q: qs[0].slice(), d: new Array(n).fill(0) };
      const x = clamp(s / ds, 0, end), i = Math.min(Math.floor(x), end - 1), u = x - i, a = qs[i], b = qs[i + 1], pa = qs[i - 1], pb = qs[i + 2];
      const q = new Array(n), d = new Array(n), u2 = u * u, u3 = u2 * u;
      for (let k = 0; k < n; k++) {
        const e = b[k] - a[k];
        // slopes of a smooth curve through the nodes
        const mb = pb ? (pb[k] - a[k]) / 2 : pa ? (3 * b[k] - 4 * a[k] + pa[k]) / 2 : e, ma = pa ? (b[k] - pa[k]) / 2 : pb ? (4 * b[k] - 3 * a[k] - pb[k]) / 2 : e;
        q[k] = a[k] + ma * u + (3 * e - 2 * ma - mb) * u2 + (ma + mb - 2 * e) * u3;
        d[k] = (ma + 2 * (3 * e - 2 * ma - mb) * u + 3 * (ma + mb - 2 * e) * u2) / ds;
      }
      return { q, d };
    }

    // ---------- called by the simulation ----------
    update(sim) {
      const man = sim.ax.findIndex(a => a.mode !== 'AUTO');
      if (man >= 0) { this.queue = []; this.finish(sim, `J${man + 1} was switched to MANUAL`); return; }
      const { ds } = this;
      // a part was gripped or put down: the clearances of the plan no longer fit, so the arm stops on the checked path
      if (this.run && sim.world && sim.world.rev !== this.rev) { this.run = false; this.final = true; this.why = ''; this.queue = []; }
      // enough free path in front of the arm for the full speed
      if (!this.final) {
        const need = this.speed * this.speed / (2 * this.a[this.end]) * 1.3 + this.speed * 0.05 + 2 * BLOCK * ds;
        if (this.end * ds - this.s < Math.min(need, 400)) this.plan(sim);
      }
      if (this.run && ++this.n % CHECK === 0) this.recheck(sim);
      const L = this.end * ds, x = this.s / ds, i = Math.min(Math.floor(x), this.end), j = Math.min(i + 1, this.end), a = Math.max(this.a[i], 1e-3);
      const top = Math.sqrt(Math.max(0, this.lim2[i] + (this.lim2[j] - this.lim2[i]) * (x - i)));
      this.v = Math.min(this.run ? this.v + a * DT : Math.max(0, this.v - a * DT), top, (L - this.s) / DT);
      if (L - this.s < 1e-6) { this.s = L; this.v = 0; } else this.s += this.v * DT;
      const old = this.ring[this.ri];
      this.ring[this.ri] = this.s; this.ri = (this.ri + 1) % SMOOTH; this.sum += this.s - old;
      const still = this.ring.every(v => v === this.s), so = still ? this.s : this.sum / SMOOTH, vo = still ? 0 : (this.s - old) / TW;
      const r = this.at(so);
      for (let k = 0; k < sim.n; k++) { const A = sim.ax[k]; A.ref = r.q[k]; A.refv = r.d[k] * vo; A.target = r.q[k]; sim.cfg[k].sp = r.q[k]; }
      const arrived = this.final && this.s === L;
      if (still && this.v === 0 && (arrived || !this.run)) { if (arrived && this.why) note(sim, this.block, 'stopped'); this.finish(sim, arrived ? this.why : ''); }
    }
    // the arm stands still: the normal motion profile takes the axes over again
    finish(sim, why) {
      if (sim.jog === this) sim.jog = null;
      sim.ext = false;
      sim.ax.forEach((a, k) => { if (a.mode !== 'AUTO') return; a.refv = 0; a.target = clamp(a.ref, sim.cfg[k].minDeg, sim.cfg[k].maxDeg); sim.cfg[k].sp = a.target; });
      setWhy(sim, why);
      const next = !why && this.queue.shift();
      if (next) { const e = begin(sim, next); if (e) setWhy(sim, e); else if (sim.jog) sim.jog.queue = this.queue; }
      App.emit('jog');
    }
    // the simulation was stopped, reset or halted: every axis brakes on its own limit
    abort(reason) {
      const sim = this.sim;
      if (sim.jog === this) sim.jog = null;
      sim.ext = false; this.run = false; this.queue = [];
      sim.ax.forEach((a, k) => {
        if (a.mode !== 'AUTO') return;
        const c = sim.cfg[k];
        a.target = clamp(a.ref + a.refv * Math.abs(a.refv) / (2 * c.maxAccel), c.minDeg, c.maxDeg); c.sp = a.target;
      });
      setWhy(sim, reason === 'reset' || reason === 'closed' ? '' : `Motion aborted: ${reason || 'stopped'}`);
      App.emit('jog');
    }
  }

  // an axis motion is still running: brakes it first, then starts the wanted motion
  class Settle {
    constructor(sim, o) {
      this.sim = sim; this.o = o; this.run = true; this.hold = !!o.hold; this.queue = [];
      sim.ax.forEach((a, k) => { const c = sim.cfg[k]; a.target = clamp(a.ref + a.refv * Math.abs(a.refv) / (2 * c.maxAccel), c.minDeg, c.maxDeg); c.sp = a.target; });
    }
    update(sim) {
      sim.ax.forEach((a, k) => { if (a.mode === 'AUTO') sim.profile(a, sim.cfg[k], DT); });
      if (moving(sim)) return;
      if (this.run) this.queue.unshift(this.o);
      this.finish(sim, '');
    }
  }
  Settle.prototype.finish = Motion.prototype.finish;
  Settle.prototype.abort = Motion.prototype.abort;
  const moving = sim => sim.ax.some(a => a.mode === 'AUTO' && (a.refv !== 0 || Math.abs(a.ref - a.target) > 1e-9));

  // ---------- paths ----------
  // o: { frame: 'BASE'|'TOOL'|'UF1'…|'JOINT', axis, dir, speed, dist?, to? }; returns { path } or { error }
  function makePath(sim, o) {
    const ref = sim.ax.map(a => a.ref), q = ref.map(x => x * D), dist = o.hold ? Infinity : Math.abs(o.dist);
    if (o.frame === 'JOINT') return { path: { kind: 'joint', dist, at: s => ref.map((x, k) => (k === o.axis ? x + o.dir * s : x)) } };
    const F = frame(sim, o.frame, q);
    if (!F) return { error: `The user frame ${o.frame} does not exist.` };
    const c = K.tcp(sim.rb, q), lin = o.axis < 3, i = o.axis % 3;
    if (o.to != null) { // to a number in the frame
      const now = pose(sim, o.frame, q);
      if (lin) { const d = o.to - now.p[i]; o = Object.assign({}, o, { dir: d < 0 ? -1 : 1, dist: Math.abs(d) }); }
      else {
        const r = now.r.slice(); r[i] = o.to;
        const R1 = M.mul(F.R, M.rpy(r[0] * D, r[1] * D, r[2] * D)), Q = K.quatFromMat(M.mul(R1, M.T(c.R))), sg = Q[0] < 0 ? -1 : 1;
        const v = [Q[1] * sg, Q[2] * sg, Q[3] * sg], sn = V.len(v), ang = 2 * Math.atan2(sn, Q[0] * sg) * R2D;
        if (ang < 1e-3) return { path: null };
        const u = V.mul(v, 1 / sn);
        return { path: { kind: 'rot', dist: ang, at: s => ({ p: c.p, R: M.mul(M.axisAngle(u, s * D), c.R) }) } };
      }
      if (o.dist < 1e-4) return { path: null };
    }
    const u = V.mul([F.R[i], F.R[3 + i], F.R[6 + i]], o.dir), len = o.hold ? Infinity : Math.abs(o.dist);
    return { path: lin ? { kind: 'lin', dist: len, at: s => ({ p: V.add(c.p, V.mul(u, s / 1000)), R: c.R }) }
      : { kind: 'rot', dist: len, at: s => ({ p: c.p, R: M.mul(M.axisAngle(u, s * D), c.R) }) } };
  }
  // starts a motion of the standing arm; returns an error text or null
  function begin(sim, o) {
    const e = sim.busy() || (sim.world && sim.world.busy ? 'Wait until the gripper has stopped.' : null); if (e) return e;
    if (moving(sim)) { const w = new Settle(sim, o); w.key = keyOf(o); sim.jog = w; sim.ext = true; return null; }
    const r = makePath(sim, o); if (r.error) return r.error;
    if (!r.path) return null; // already there
    const m = new Motion(sim, r.path, o.speed, !!o.hold);
    if (m.final && !m.end) { note(sim, m.block, 'refused'); return m.why; }
    m.sim = sim; m.key = keyOf(o);
    sim.jog = m; sim.ext = true;
    return null;
  }
  const keyOf = o => [o.frame, o.axis, o.dir, o.speed].join();
  function check(sim, o) {
    if (!sim) return 'No simulation is open.';
    if (!o || !(Number.isInteger(o.axis) && o.axis >= 0 && o.axis < 6) || !(o.speed > 0) || typeof o.frame !== 'string') return 'The motion is not valid.';
    if (o.hold || o.to == null) if (o.dir !== 1 && o.dir !== -1) return 'The motion is not valid.';
    if (!o.hold && !(o.to != null ? Number.isFinite(o.to) : o.dist > 0 && o.dist < 1e5)) return 'The motion is not valid.';
    return null;
  }
  function go(sim, o) {
    let e = check(sim, o); if (e) return e;
    const cur = sim.jog;
    if (cur) {
      if (o.hold && cur.hold && !cur.run && cur.key === keyOf(o) && !cur.why) { cur.run = true; cur.queue = []; return null; } // pressed again while braking
      if (cur.run && cur.hold) return 'Release the other button first.';
      if (cur.run && o.hold) return 'The arm is still moving.';
      if (cur.queue.length >= QUEUE) return 'The arm is still moving.';
      cur.queue.push(o); setWhy(sim, '');
      return null;
    }
    setWhy(sim, '');
    e = begin(sim, o);
    if (e) setWhy(sim, e);
    App.emit('jog');
    return e;
  }

  App.Jog = {
    KIND, frame, angles, pose,
    // hold-to-run: moves until end() is called
    start: (sim, o) => go(sim, Object.assign({}, o, { hold: true, dist: undefined, to: undefined })),
    // a fixed distance [mm or °]
    step: (sim, o) => go(sim, Object.assign({}, o, { hold: false, to: undefined })),
    // to a value [mm or °] of the tool position in a frame; in the tool frame the value is a distance
    to(sim, o) {
      if (o && o.frame === 'TOOL') return !o.value ? null : App.Jog.step(sim, Object.assign({}, o, { dir: o.value < 0 ? -1 : 1, dist: Math.abs(o.value) }));
      return go(sim, Object.assign({}, o, { hold: false, dir: 1, dist: undefined, to: o.value }));
    },
    // smooth stop
    end(sim) { const j = sim && sim.jog; if (!j) return; j.queue = []; j.run = false; if (!sim.running) j.abort('stopped'); },
    active: sim => !!(sim && sim.jog),
    held: sim => !!(sim && sim.jog && sim.jog.run && sim.jog.hold),
    why: sim => (sim && reasons.get(sim)) || '',
    clear: sim => { if (sim) setWhy(sim, ''); },
  };
})();
