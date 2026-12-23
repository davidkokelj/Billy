// Run-time state of the workstation and the active tool: fingers, held part, falling parts, conveyors, weld seams.
// Everything follows from the simulation time only, so the same program always gives the same result. Units: m, rad (opening in mm).
'use strict';
(function () {
  const { V, M, D } = App, Tf = App.Tf;
  const DT = 0.001, G = 9.80665;
  const HAND_TIME = 0.4, HAND_SPEED = 200;      // [s], [mm/s]
  const PAD = 8;                                // half height of the finger pads around the tool centre point [mm]
  const END = 0.010, GAP = 0.040;               // conveyor: distance of the first part from the end of the belt, gap between waiting parts [m]
  const TOL = 0.008;                            // a part may be this deep in its support when it is put down [m]
  const WELD_NEAR = 0.015, WELD_STEP = 0.002, WELD_MAX = 6000;
  const inv = T => { const R = M.T(T.R); return { R, t: V.mul(M.mv(R, T.t), -1) }; };

  // one object of the workstation; shapes are calculated once and shared by all copies
  class Item {
    constructor(o, shape) {
      this.o = o; this.id = o.id; this.name = o.name; this.type = o.type; this.part = !!o.part; this.fixed = !this.part;
      this.shape = shape || {}; this.home = App.Cell.pose(o); this.T = this.home;
      this.held = false; this.moving = false; this.on = null; this.fall = null;
    }
    get visuals() { return this.shape.visuals || (this.shape.visuals = App.Cell.visuals(this.o)); }
    get solids() { return this.shape.solids || (this.shape.solids = App.Cell.solids(this.o)); }
    get centre() { return [0, 0, this.o.size[2] / 2000]; }
  }

  // ---------- support below a part ----------
  const poly = pts => App.Geom.hull(pts.map(p => [p[0], p[1]]));
  // convex polygons overlap by more than e
  function overlap(A, B, e) {
    for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-9) continue;
      const nx = (b[1] - a[1]) / l, ny = (a[0] - b[0]) / l; let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const p of A) { const x = p[0] * nx + p[1] * ny; if (x < a0) a0 = x; if (x > a1) a1 = x; }
      for (const p of B) { const x = p[0] * nx + p[1] * ny; if (x < b0) b0 = x; if (x > b1) b1 = x; }
      if (Math.min(a1, b1) - Math.max(a0, b0) <= e) return false;
    }
    return true;
  }
  const hull = pts => { const b = pts.reduce((m, p) => p.map((x, i) => [Math.min(m[i][0], x), Math.max(m[i][1], x)]), [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]]), c = b.map(x => (x[0] + x[1]) / 2); return { pts: Float64Array.from(pts.flat()), n: pts.length, c, r: Math.max(...pts.map(p => V.len(V.sub(p, c)))) }; };
  // turns the part so that its lowest side (or, for a cylinder, its end or its shell) lies flat; the middle stays where it is
  function level(it, T) {
    const R = T.R; let v, to;
    if (it.type === 'cylinder' && Math.abs(R[8]) < Math.SQRT1_2) { v = [R[2], R[5], R[8]]; to = V.nrm([v[0], v[1], 0]); }
    else {
      const i = it.type === 'cylinder' ? 2 : [0, 1, 2].reduce((a, b) => (Math.abs(R[6 + b]) > Math.abs(R[6 + a]) + 1e-9 ? b : a), 2);
      v = [R[i], R[3 + i], R[6 + i]]; to = [0, 0, v[2] < 0 ? -1 : 1];
    }
    const a = V.cross(v, to), s = V.len(a);
    if (s < 1e-12) return T;
    const R2 = M.mul(M.axisAngle(V.mul(a, 1 / s), Math.atan2(s, V.dot(v, to))), R), c = it.centre;
    return { R: R2, t: V.sub(Tf.apply(T, c), M.mv(R2, c)) };
  }

  class World {
    constructor(rb, cell, tools, toolNo) {
      this.rb = rb; this.sim = null;
      this.version = 1;                         // grows with every visible change
      this.rev = 1;                             // grows when bodies come or go (tool, held part, objects): collision model
      this.loadRev = 1;                         // grows when the weight at the flange changes: dynamics
      this.tools = App.Tools.clean(tools || []);
      this.startTool = Number.isInteger(toolNo) && toolNo > 0 && toolNo <= this.tools.length ? toolNo : 0;
      this.setCell(cell);
    }
    get tool() { return this.toolNo > 0 ? this.tools[this.toolNo - 1] : null; }
    touch(all) { this.version++; if (all) { this.rev++; this.loadRev++; } }

    // ---------- building ----------
    setCell(cell) {
      this.cell = App.Cell.clean(cell);
      this.items = this.cell.objects.map(o => new Item(o));
      this.belts = this.items.filter(i => i.type === 'conveyor' && i.o.speed > 0).map(it => ({ it, L: it.o.size[0] / 2000, v: it.o.speed / 1000, u: [it.T.R[0], it.T.R[3], it.T.R[6]], w: [it.T.R[1], it.T.R[4], it.T.R[7]], idle: false }));
      this.cellRev = (this.cellRev || 0) + 1;
      this.reset();
    }
    reset() {
      this.toolNo = this.startTool; App.Tools.mount(this.rb, this.tool);
      this.opening = this.stroke(); this.handTarget = this.opening; this.left = 0; this.busy = false;
      this.holding = null; this.rel = null; this.grab = null;
      this.arc = false; this.welds = []; this.weldN = 0; this.seam = null; this.tipAt = null;
      this.items.forEach(i => { i.T = i.home; i.held = false; i.moving = false; i.on = null; i.fall = null; });
      this.items.forEach(i => { if (i.part) this.place(i, 0.0005); });
      this.touch(true);
    }
    stroke() { const t = this.tool; return t && t.type === 'gripper' ? App.Tools.TYPES.gripper.stroke : 0; }
    // independent copy for planning
    fork(rb) {
      const w = Object.assign(Object.create(World.prototype), this, { rb, sim: null, welds: [], weldN: 0, seam: null, tipAt: null, grab: null });
      w.items = this.items.map(i => Object.assign(new Item(i.o, i.shape), { T: i.T, held: i.held, moving: i.moving, on: i.on, fall: i.fall && Object.assign({}, i.fall) }));
      const at = i => (i ? w.items[this.items.indexOf(i)] : null);
      w.items.forEach(i => { i.on = at(i.on); if (i.fall) i.fall.on = at(i.fall.on); });
      w.holding = at(this.holding);
      w.belts = this.belts.map(b => Object.assign({}, b, { it: at(b.it), idle: false }));
      App.Tools.mount(rb, w.tool);
      return w;
    }
    snapshot() {
      return { tools: this.tools, toolNo: this.toolNo, opening: this.opening, handTarget: this.handTarget, left: this.left, busy: this.busy, holding: this.holding, rel: this.rel, arc: this.arc,
        items: this.items.map(i => ({ T: i.T, held: i.held, moving: i.moving, on: i.on, fall: i.fall && Object.assign({}, i.fall) })), welds: this.welds.map(s => s.slice()) };
    }
    restore(s) {
      ['tools', 'toolNo', 'opening', 'handTarget', 'left', 'busy', 'holding', 'rel', 'arc'].forEach(k => { this[k] = s[k]; });
      s.items.forEach((x, i) => { Object.assign(this.items[i], x, { fall: x.fall && Object.assign({}, x.fall) }); });
      this.welds = s.welds.map(x => x.slice()); this.weldN = this.welds.reduce((a, x) => a + x.length, 0); this.seam = null; this.tipAt = null; this.grab = null;
      App.Tools.mount(this.rb, this.tool); this.belts.forEach(b => { b.idle = false; });
      this.touch(true);
    }

    // ---------- tool ----------
    setTool(n) {
      if (!Number.isInteger(n) || n < 0 || n > this.tools.length) return `Tool ${n} does not exist in this simulation.`;
      if (n === this.toolNo) return null;
      if (this.holding) return 'Open the gripper first: it holds a part.';
      this.toolNo = n; App.Tools.mount(this.rb, this.tool);
      this.opening = this.stroke(); this.handTarget = this.opening; this.left = 0; this.busy = false; this.grab = null;
      this.arc = false; this.seam = null; this.tipAt = null;
      this.touch(true);
      return null;
    }
    // a tool that would stand inside something is refused: for a pair that already touches there is no protection
    toolIn(col, q) { col.sync(); const T = col.pose(q); return col.pairs.find(p => p.a === 'tool' && !p.soft && col.pairDist(p, T, 1e-4) <= 1e-4) || null; }
    changeAt(col, n, q) {
      const old = this.toolNo, was = ['opening', 'handTarget', 'left', 'busy', 'arc'].map(k => [k, this[k]]), had = this.toolIn(col, q), e = this.setTool(n);
      if (e || n === old || !n || had) return e;
      const p = this.toolIn(col, q); if (!p) return null;
      const m = `There is no room for tool ${n} here: ${col.text(p)}.`;
      this.setTool(old); was.forEach(([k, v]) => { this[k] = v; }); this.touch(true); return m;
    }
    // text when the fingers would open into something, else null
    openHits(col, q) {
      const o = this.opening, max = this.stroke(); let hit = null;
      if (!this.toolIn(col, q)) for (let x = o; x < max && !hit;) { x = Math.min(max, x + 4); this.opening = x; hit = this.toolIn(col, q); }
      this.opening = o; return hit ? `There is no room to open the gripper: ${col.text(hit)}.` : null;
    }
    setTools(list) {
      const next = App.Tools.clean(list), same = n => n > 0 && next[n - 1] && next[n - 1].type === (this.tools[n - 1] || {}).type;
      if (this.holding && !same(this.toolNo)) return 'Open the gripper first: it holds a part.';
      if (this.toolNo && !same(this.toolNo)) { this.toolNo = 0; this.opening = this.handTarget = 0; this.left = 0; this.busy = false; this.arc = false; this.seam = null; }
      if (!same(this.startTool)) this.startTool = 0;
      this.tools = next; App.Tools.mount(this.rb, this.tool);
      this.touch(true);
      return null;
    }
    ready(type) {
      const t = this.tool, what = type === 'gripper' ? 'gripper' : 'welding torch';
      if (!t) return `No tool is active. Select a ${what} first.`;
      if (t.type !== type) return `Tool ${this.toolNo} (${t.name}) is not a ${what}.`;
      if (!t.set) return `Set the TCP of tool ${this.toolNo} (${t.name}) first.`;
      if (this.sim && this.sim.estop) return 'Release the E-STOP first.';
      if (this.sim && !this.sim.running) return 'Start the simulation first.';
      return null;
    }
    hand(open) {
      const e = this.ready('gripper') || (open && this.sim ? this.openHits(this.sim.col, Array.from(this.sim.q)) : null); if (e) return e;
      this.handTarget = open ? this.stroke() : 0; this.left = HAND_TIME; this.busy = true; this.grab = null;
      if (open && this.holding) this.release();
      this.touch();
      return null;
    }
    setArc(on) {
      if (on) { const e = this.ready('torch'); if (e) return e; }
      if (this.arc !== !!on) { this.arc = !!on; this.seam = null; this.tipAt = null; this.touch(); }
      return null;
    }
    // true tool centre point and axes in base coordinates; q [rad]
    flange(q) { const F = this.rb.flange, T = App.Robot.fk(this.rb, q)[F.body]; return { body: T, T: Tf.compose(T, { R: F.R, t: F.point }) }; }
    // point masses for the dynamics
    loads() {
      const t = this.tool, F = this.rb.flange, out = [];
      if (t) out.push({ m: App.Tools.TYPES[t.type].mass, p: V.add(F.point, M.mv(F.R, App.Tools.com(t))), body: F.body });
      if (this.holding) out.push({ m: this.holding.o.mass, p: Tf.apply(this.rel, this.holding.centre), body: F.body });
      return out;
    }
    // coordinate frame in base coordinates, or null; q [rad] is needed for TOOL
    frame(ref, q) {
      if (ref === 'BASE') return Tf.I();
      if (ref === 'TOOL') { if (!q) return null; const c = App.Kin.tcp(this.rb, q); return { R: c.R, t: c.p }; }
      const m = /^UF([1-9])$/.exec(ref), f = m && this.cell.frames.find(x => x.n === +m[1]);
      return f ? App.Cell.toT(f.p, f.r) : null;
    }

    // ---------- gripping ----------
    // extent of a part along the finger axis (flange x) seen from the middle of the gripper [mm]
    span(it, Fi) {
      const T = Tf.compose(Fi, it.T); let a = Infinity, b = -Infinity;
      if (it.type === 'cylinder') {
        const r = it.o.size[0] / 2000, c = Math.abs(T.R[2]), s = Math.sqrt(Math.max(0, 1 - c * c)), z = it.o.size[2] / 1000, m = T.t[0] + T.R[2] * z / 2;
        a = m - c * z / 2 - s * r; b = m + c * z / 2 + s * r;
      } else for (const p of it.solids[0]) { const x = T.R[0] * p[0] + T.R[1] * p[1] + T.R[2] * p[2] + T.t[0]; if (x < a) a = x; if (x > b) b = x; }
      return [a * 1000, b * 1000];
    }
    // part between the finger pads, or null
    between(Fi) {
      const z0 = App.Tools.tip(this.tool)[2], w = this.stroke() / 2; let best = null, n0 = 0;
      for (const it of this.items) {
        if (!it.part || it.held) continue;
        const T = Tf.compose(Fi, it.T), c = Tf.apply(T, it.centre), S = it.o.size;
        if (V.len(V.sub(c, [0, 0, z0 / 1000])) > V.len(S) / 2000 + (w + PAD) / 1000) continue;
        const B = inv(T); let n = 0;
        for (let z = -PAD; z <= PAD; z += PAD / 2) for (const y of [-6, 0, 6]) for (let x = -w; x <= w; x += 2) {
          const p = Tf.apply(B, [x / 1000, y / 1000, (z0 + z) / 1000]);
          if (p[2] * 1000 < 0 || p[2] * 1000 > S[2]) continue;
          if (it.type === 'cylinder' ? Math.hypot(p[0], p[1]) * 2000 <= S[0] : Math.abs(p[0]) * 2000 <= S[0] && Math.abs(p[1]) * 2000 <= S[1]) n++;
        }
        if (n > n0) { n0 = n; best = it; }
      }
      return best;
    }
    // one step of closing; F: { body, T } flange pose
    close(F, next) {
      const Fi = inv(F.T);
      if (!this.grab) this.grab = this.between(Fi);
      const it = this.grab;
      if (!it) { this.opening = next; return; }
      const [a, b] = this.span(it, Fi), h = next / 2;
      if (b - a > this.opening + 0.5) return;   // wider than the fingers are open: they stay where they are
      let shift = 0, grip = false;
      if (b - a >= next) { shift = -(a + b) / 2; grip = true; } else if (b > h) shift = h - b; else if (a < -h) shift = -h - a;
      if (shift) { it.T = { R: it.T.R, t: V.add(it.T.t, V.mul([F.T.R[0], F.T.R[3], F.T.R[6]], shift / 1000)) }; it.span = null; }
      this.opening = grip ? Math.min(this.opening, b - a) : next;
      if (grip) this.hold(it, F);
    }
    hold(it, F) {
      it.held = true; it.moving = false; it.fall = null; it.on = null;
      this.holding = it; this.rel = Tf.compose(inv(F.body), it.T); this.grab = null;
      this.wake(it);
      this.touch(true);
    }
    release() {
      const it = this.holding; if (!it) return;
      it.held = false; this.holding = null; this.rel = null;
      this.place(it, 0);
      this.touch(true);
    }
    // parts that stood on `it` lose their support, conveyors look again
    wake(it) {
      this.items.forEach(x => { if (x.part && x.on === it && !x.held) this.place(x, 0); });
      this.belts.forEach(b => { b.idle = false; });
    }

    // ---------- gravity ----------
    // where the part comes to rest when it falls straight down from its pose: { T, on (item or null = floor), h: height of fall }
    rest(it) {
      const T = level(it, it.T), pts = it.solids[0].map(p => Tf.apply(T, p)), bottom = Math.min(...pts.map(p => p[2])), A = poly(pts);
      const lo = [0, 1].map(i => Math.min(...pts.map(p => p[i]))), hi = [0, 1].map(i => Math.max(...pts.map(p => p[i])));
      let z = 0, on = null, h = null;
      for (const x of this.items) {
        if (x === it || x.held) continue;
        const flat = Math.max(Math.abs(x.T.R[6]), Math.abs(x.T.R[7]), Math.abs(x.T.R[8])) > 1 - 1e-9;
        for (const s of x.solids) {
          const P = s.map(p => Tf.apply(x.T, p)); let top = -Infinity, out = false;
          for (const p of P) if (p[2] > top) top = p[2];
          for (const i of [0, 1]) if (P.every(p => p[i] < lo[i]) || P.every(p => p[i] > hi[i])) out = true;
          if (out || top <= z || (flat && top > bottom + TOL) || !overlap(A, poly(P), 0.001)) continue;
          if (flat) { z = top; on = x; continue; }
          // inclined shape: lower the part until it touches
          const a = h || (h = hull(it.solids[0])), b = hull(P), I = Tf.I(); let y = bottom + TOL, d = 0;
          for (let i = 0; i < 200 && y > z; i++) { d = App.Collide.distance(a, { R: T.R, t: [T.t[0], T.t[1], T.t[2] + y - bottom] }, b, I, 10); if (d < 2e-5) break; y -= d; }
          if (y > z) { z = Math.min(y, bottom + TOL); on = x; if (y === bottom + TOL) z = bottom; }
        }
      }
      return { T: { R: T.R, t: [T.t[0], T.t[1], T.t[2] + z - bottom] }, on, h: bottom - z };
    }
    // puts the part down: at once when it already stands (within tol [m]), otherwise it falls
    place(it, tol) {
      const r = this.rest(it), turn = App.Kin.rotAngle(it.T.R, r.T.R);
      this.belts.forEach(b => { b.idle = false; });
      it.span = null;
      if (r.h <= Math.max(tol, 1e-5) && turn < 1e-3) { it.T = r.T; it.on = r.on; it.fall = null; it.moving = false; }
      else it.fall = { from: it.T, to: r.T, on: r.on, t: 0, h: Math.max(r.h, 0), time: Math.max(Math.sqrt(2 * Math.max(r.h, 0) / G), turn > 0.02 ? 0.1 : 0.001) }, it.on = null, it.moving = true;
    }
    drop(it, dt) {
      const f = it.fall; f.t += dt;
      if (f.t >= f.time - 1e-12) {
        it.T = f.to; it.on = f.on; it.fall = null; it.moving = false; it.span = null;
        this.place(it, 1e-4); // the support may have moved away meanwhile
      } else {
        const u = f.t / f.time, z = f.h > 0 ? u * u : u, K = App.Kin, R = K.matFromQuat(K.slerp(K.quatFromMat(f.from.R), K.quatFromMat(f.to.R), u));
        const c = it.centre, a = Tf.apply(f.from, c), b = Tf.apply(f.to, c), p = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * z];
        it.T = { R, t: V.sub(p, M.mv(R, c)) };
      }
      this.version++;
    }

    // ---------- conveyors ----------
    // extent of a part along (0) and across (1) the belt, relative to its origin
    beltSpan(it, b) {
      if (it.span && it.span.b === b.it) return it.span;
      const s = { b: b.it, z1: 0, a0: Infinity, a1: -Infinity, c0: Infinity, c1: -Infinity };
      for (const p of it.solids[0]) { const v = M.mv(it.T.R, p), a = V.dot(v, b.u), c = V.dot(v, b.w); s.a0 = Math.min(s.a0, a); s.a1 = Math.max(s.a1, a); s.c0 = Math.min(s.c0, c); s.c1 = Math.max(s.c1, c); s.z1 = Math.max(s.z1, v[2]); }
      return (it.span = s);
    }
    // flange(): present flange pose, for the barrier; returns true when a part has moved
    belt(b, dt, flange) {
      const o = b.it.T.t, on = [];
      this.items.forEach((it, i) => { if (it.part && it.on === b.it && !it.held && !it.fall) { const s = this.beltSpan(it, b), d = V.sub(it.T.t, o); on.push({ it, i, s, a: V.dot(d, b.u), c: V.dot(d, b.w) }); } });
      on.sort((x, y) => (y.a + y.s.a1) - (x.a + x.s.a1) || x.i - y.i);
      let any = false, wait = false, B = null;
      on.forEach((x, k) => {
        let end = b.L - END;
        for (let j = 0; j < k; j++) { const y = on[j]; if (Math.min(x.c + x.s.c1, y.c + y.s.c1) - Math.max(x.c + x.s.c0, y.c + y.s.c0) > -0.002) end = Math.min(end, y.a + y.s.a0 - GAP); }
        const lead = x.a + x.s.a1; let d = Math.min(b.v * dt, end - lead);
        // like a light barrier: parts wait before a held part or a gripper that is down at the belt
        if (d > 1e-7 && this.stroke() && flange) {
          const low = p => p.z0 < x.s.z1 + 0.01, H = (B || (B = this.barrier(b, flange()))).filter(low);
          const held = H.filter(p => p.held), hand = H.filter(p => !p.held);
          for (const P of [held, hand]) {
            if (!P.length) continue;
            const a0 = Math.min(...P.map(p => p.a0)), c0 = Math.min(...P.map(p => p.c0)), c1 = Math.max(...P.map(p => p.c1));
            // parts in front of it, and parts that are already between the open fingers, go on
            if (Math.min(x.c + x.s.c1, c1) - Math.max(x.c + x.s.c0, c0) < -0.01 || (P === held ? x.a + (x.s.a0 + x.s.a1) / 2 > a0 : lead > a0)) continue;
            const m = a0 - GAP - lead; if (m < d) { d = m; wait = true; }
          }
        }
        const go = d > 1e-7;
        if (go) { x.a += d; this.shift(x.it, V.mul(b.u, d)); any = true; }
        if (x.it.moving !== go) { x.it.moving = go; this.version++; }
      });
      if (any) this.version++; else if (!wait) b.idle = true; // while a part waits, the belt looks again every tick
      return any;
    }
    // held part and gripper above a belt: start along it, extent across it, height z0 of the lowest point above it
    barrier(b, F) {
      const T = b.it.T, up = [T.R[2], T.R[5], T.R[8]], out = [], h = this.opening / 2000;
      const add = (P, X, held) => {
        const s = { a0: Infinity, a1: -Infinity, c0: Infinity, c1: -Infinity, z0: Infinity, held };
        for (const p of P) { const v = V.sub(Tf.apply(X, p), T.t), a = V.dot(v, b.u), c = V.dot(v, b.w); s.a0 = Math.min(s.a0, a); s.a1 = Math.max(s.a1, a); s.c0 = Math.min(s.c0, c); s.c1 = Math.max(s.c1, c); s.z0 = Math.min(s.z0, V.dot(v, up) - b.it.o.size[2] / 1000); }
        if (s.a1 > -b.L && s.a0 < b.L) out.push(s);
      };
      if (this.holding) add(this.holding.solids[0], Tf.compose(F.body, this.rel), true);
      for (const s of App.Tools.solids(this.tool)) add(s.pts, { R: F.T.R, t: V.add(F.T.t, V.mul([F.T.R[0], F.T.R[3], F.T.R[6]], s.move * h)) }, false);
      return out;
    }
    // moves a part together with everything that stands on it
    shift(it, d) { it.T = { R: it.T.R, t: V.add(it.T.t, d) }; for (const x of this.items) if (x.part && x.on === it && !x.held && !x.fall) this.shift(x, d); }

    // ---------- every control tick ----------
    update(sim) {
      let F = null; const flange = () => F || (F = this.flange(sim.q));
      if (this.busy) {
        const o = this.opening, to = this.handTarget, s = HAND_SPEED * DT;
        if (to > o) this.opening = Math.min(to, o + s); else if (to < o && !this.holding) this.close(flange(), Math.max(to, o - s));
        this.left -= DT; if (this.left <= 1e-9) { this.left = 0; this.busy = false; this.grab = null; }
        this.version++;
      }
      if (this.holding) { const T = Tf.compose(flange().body, this.rel), a = T.t, b = this.holding.T.t; this.holding.T = T; if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 1e-8) this.version++; }
      if (this.items.length) {
        for (const it of this.items) if (it.fall) this.drop(it, DT);
        for (const b of this.belts) if (!b.idle) this.belt(b, DT, flange);
      }
      if (this.arc) this.weld(flange().T);
    }
    weld(F) {
      const t = App.Tools.tip(this.tool), p = Tf.apply(F, [t[0] / 1000, t[1] / 1000, t[2] / 1000]);
      if (this.tipAt && V.len(V.sub(p, this.tipAt)) < WELD_STEP) return;
      this.tipAt = p;
      if (this.weldN >= WELD_MAX) return;
      if (!this.nearObject(p)) { this.seam = null; return; }
      if (!this.seam) { this.seam = []; this.welds.push(this.seam); }
      this.seam.push(p); this.weldN++; this.version++;
    }
    nearObject(p) {
      const P = { pts: Float64Array.from(p), n: 1, c: p, r: 0 }, I = Tf.I();
      return this.items.some(it => {
        const L = it.shape.hulls || (it.shape.hulls = it.solids.map(hull));
        return L.some(h => App.Collide.distance(P, I, h, it.T, WELD_NEAR) <= WELD_NEAR);
      });
    }

    // ---------- without time, for planning ----------
    // hand command that is finished at once; q [rad]
    handNow(open, q) {
      const e = this.ready('gripper'); if (e) return e;
      const F = this.flange(q);
      if (this.holding) this.holding.T = Tf.compose(F.body, this.rel);
      this.handTarget = open ? this.stroke() : 0; this.grab = null; this.busy = false; this.left = 0;
      if (open) { this.release(); this.opening = this.handTarget; }
      else for (let i = 0; i < 1000 && !this.holding && this.opening > 0; i++) { const o = this.opening; this.close(F, Math.max(0, o - HAND_SPEED * DT)); if (this.opening === o) break; }
      this.settle(q); this.touch();
      return null;
    }
    // falling parts lie, conveyors have brought their parts to the end (or to the barrier); q [rad]: pose of the arm
    settle(q) {
      if (!this.belts.some(b => !b.idle) && !this.items.some(i => i.fall)) return;
      let F = null; const flange = q ? () => F || (F = this.flange(q)) : null;
      for (let n = 0; n < 20; n++) {
        let any = false;
        for (const it of this.items) if (it.fall) { this.drop(it, 1e3); any = true; }
        for (const b of this.belts) if (!b.idle && this.belt(b, 1e3, flange)) any = true;
        if (!any) return;
      }
    }
  }
  World.World = World; World.inv = inv;
  App.World = World;
})();
