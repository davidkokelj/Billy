// Collisions of the arm with itself, the floor, the workstation, the tool and the held part. Every link is a set of convex hulls (one per solid of its mesh);
// distances between hulls come from the GJK algorithm. Units: metres, joint angles in radians.
'use strict';
(function () {
  const { V, M } = App;
  const MARGIN = 0.008;      // clearance that is kept between links [m]
  const PLAN = 0.006;        // additional clearance of planned motions [m]
  const MAX_PARTS = 8;       // hulls per body
  const TOOL = 0.002;        // clearance of the tool to fixed objects and the floor [m]
  const SOFT = 0.002;        // where contact is allowed, hulls are this much smaller, so that only real penetration is found [m]
  const TOUCH = 1e-4;        // distance of two smaller hulls that counts as penetration [m]

  // directions for reducing a mesh to its extreme points (subdivided icosahedron, 162 directions)
  const DIRS = (() => {
    const g = (1 + Math.sqrt(5)) / 2, v = [], key = new Map();
    const add = p => { const n = V.nrm(p), k = n.map(x => x.toFixed(6)).join(); if (!key.has(k)) { key.set(k, v.length); v.push(n); } return key.get(k); };
    const P = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]].map(add);
    let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map(f => f.map(i => P[i]));
    for (let s = 0; s < 2; s++) F = F.flatMap(([a, b, c]) => { const m = (i, j) => add(V.add(v[i], v[j])), x = m(a, b), y = m(b, c), z = m(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]]; });
    return v;
  })();

  // solids of one body: triangles that share vertices belong together
  function solids(visuals) {
    const out = [];
    for (const vis of visuals || []) {
      const P = vis.pos, nv = Math.floor(P.length / 3), id = new Int32Array(nv), map = new Map(), pts = [], par = [];
      for (let i = 0; i < nv; i++) {
        const k = Math.round(P[i * 3] * 2e4) + ',' + Math.round(P[i * 3 + 1] * 2e4) + ',' + Math.round(P[i * 3 + 2] * 2e4);
        let j = map.get(k);
        if (j === undefined) { j = pts.length; map.set(k, j); pts.push([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]); par.push(j); }
        id[i] = j;
      }
      const find = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
      for (let i = 0; i + 2 < nv; i += 3) { const a = find(id[i]); par[find(id[i + 1])] = a; par[find(id[i + 2])] = a; }
      const groups = new Map();
      pts.forEach((p, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(p); });
      out.push(...groups.values());
    }
    return out;
  }
  const box = pts => pts.reduce((b, p) => { for (let i = 0; i < 3; i++) { if (p[i] < b[0][i]) b[0][i] = p[i]; if (p[i] > b[1][i]) b[1][i] = p[i]; } return b; }, [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]);
  const inside = (a, b) => [0, 1, 2].every(i => a[0][i] >= b[0][i] - 1e-3 && a[1][i] <= b[1][i] + 1e-3);
  function extreme(pts) {
    const keep = new Set();
    for (const d of DIRS) { let bi = 0, b = -Infinity; for (let i = 0; i < pts.length; i++) { const x = pts[i][0] * d[0] + pts[i][1] * d[1] + pts[i][2] * d[2]; if (x > b) { b = x; bi = i; } } keep.add(bi); }
    return Array.from(keep, i => pts[i]);
  }
  function hullsOf(visuals) {
    let list = solids(visuals).filter(p => p.length > 2).map(p => { const b = box(p); return { p, b, size: V.len(V.sub(b[1], b[0])) }; }).sort((x, y) => y.size - x.size);
    // small solids inside the box of a larger one (screws, caps, covers) don't matter
    const big = [];
    for (const s of list) if (!big.some(o => inside(s.b, o.b))) big.push(s);
    list = big;
    if (list.length > MAX_PARTS) {
      const mid = s => V.mul(V.add(s.b[0], s.b[1]), 0.5), rest = list.splice(MAX_PARTS);
      const extra = list.map(() => []);
      rest.forEach(s => { let bi = 0, bd = Infinity; list.forEach((o, i) => { const d = V.len(V.sub(mid(o), mid(s))); if (d < bd) { bd = d; bi = i; } }); extra[bi].push(...s.p); });
      list.forEach((o, i) => { if (extra[i].length) o.p = o.p.concat(extra[i]); });
    }
    return list.map(s => {
      const e = extreme(s.p), b = box(e), c = V.mul(V.add(b[0], b[1]), 0.5), pts = new Float64Array(e.length * 3);
      e.forEach((p, i) => pts.set(p, i * 3));
      return { pts, n: e.length, c, r: Math.max(...e.map(p => V.len(V.sub(p, c)))) };
    });
  }

  // ---------- GJK ----------
  function support(h, T, dx, dy, dz, out) {
    const R = T.R, t = T.t, x = R[0] * dx + R[3] * dy + R[6] * dz, y = R[1] * dx + R[4] * dy + R[7] * dz, z = R[2] * dx + R[5] * dy + R[8] * dz, p = h.pts;
    let b = -Infinity, bi = 0;
    for (let i = 0, e = h.n * 3; i < e; i += 3) { const s = p[i] * x + p[i + 1] * y + p[i + 2] * z; if (s > b) { b = s; bi = i; } }
    const a = p[bi], c = p[bi + 1], d = p[bi + 2];
    out[0] = R[0] * a + R[1] * c + R[2] * d + t[0]; out[1] = R[3] * a + R[4] * c + R[5] * d + t[1]; out[2] = R[6] * a + R[7] * c + R[8] * d + t[2];
  }
  const sub = V.sub, dot = V.dot, cross = V.cross, len = a => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); // Math.hypot is many times slower
  // closest point to the origin on a segment / triangle; returns { v, s: remaining simplex }
  function seg(a, b) {
    const ab = sub(b, a), t = -dot(a, ab), l = dot(ab, ab);
    if (t <= 0 || l < 1e-18) return { v: a, s: [a] };
    if (t >= l) return { v: b, s: [b] };
    return { v: V.add(a, V.mul(ab, t / l)), s: [a, b] };
  }
  function tri(a, b, c) {
    const ab = sub(b, a), ac = sub(c, a), n = cross(ab, ac), nn = dot(n, n);
    if (nn > 1e-24) {
      const inAB = dot(cross(ab, n), a) >= 0, inBC = dot(cross(sub(c, b), n), b) >= 0, inCA = dot(cross(sub(a, c), n), c) >= 0;
      // cross(edge, n) points out of the triangle; the origin is inside an edge when -(p) · out <= 0, i.e. p · out >= 0
      if (inAB && inBC && inCA) return { v: V.mul(n, dot(a, n) / nn), s: [a, b, c] };
    }
    let best = seg(a, b);
    for (const r of [seg(b, c), seg(c, a)]) if (dot(r.v, r.v) < dot(best.v, best.v)) best = r;
    return best;
  }
  function tetra(a, b, c, d) {
    let best = null;
    for (const [p, q, r, o] of [[a, b, c, d], [a, c, d, b], [a, d, b, c], [b, d, c, a]]) {
      const n = cross(sub(q, p), sub(r, p)), side = dot(n, sub(o, p)), org = -dot(n, p);
      if (Math.abs(side) > 1e-18 && side * org >= 0) continue; // the origin is on the inner side of this face
      const x = tri(p, q, r);
      if (!best || dot(x.v, x.v) < dot(best.v, best.v)) best = x;
    }
    return best; // null: the origin is inside
  }
  const pa = [0, 0, 0], pb = [0, 0, 0];
  // distance between two hulls; stops early once it is certainly greater than `far` (returns a lower bound > far)
  function distance(h1, T1, h2, T2, far) {
    let v = sub(App.Tf.apply(T1, h1.c), App.Tf.apply(T2, h2.c)), s = [];
    const c = len(v);
    if (c - h1.r - h2.r > far) return c - h1.r - h2.r;
    if (c < 1e-9) v = [1, 0, 0];
    for (let it = 0; it < 32; it++) {
      support(h1, T1, -v[0], -v[1], -v[2], pa); support(h2, T2, v[0], v[1], v[2], pb);
      const w = [pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]], vl = len(v), low = dot(v, w) / vl;
      if (low > far) return low;
      if (s.length && (vl - low < 1e-5 || s.some(p => Math.abs(p[0] - w[0]) + Math.abs(p[1] - w[1]) + Math.abs(p[2] - w[2]) < 1e-9))) return vl;
      s.push(w);
      const r = s.length === 1 ? { v: s[0], s } : s.length === 2 ? seg(s[0], s[1]) : s.length === 3 ? tri(s[0], s[1], s[2]) : tetra(s[0], s[1], s[2], s[3]);
      if (!r) return 0;
      v = r.v; s = r.s;
      if (dot(v, v) < 1e-12) return 0;
    }
    return len(v);
  }

  // hull of a convex solid (corner points), and the same hull made smaller by s on every side of its box
  function hullOf(pts) {
    const b = box(pts), c = V.mul(V.add(b[0], b[1]), 0.5), P = new Float64Array(pts.length * 3);
    pts.forEach((p, i) => P.set(p, i * 3));
    return { pts: P, n: pts.length, c, r: Math.max(...pts.map(p => V.len(V.sub(p, c)))) };
  }
  function smaller(pts, s) {
    const b = box(pts), f = [0, 1, 2].map(i => { const e = b[1][i] - b[0][i]; return e > 0 ? Math.max(0.2, (e - 2 * s) / e) : 1; });
    return hullOf(pts.map(p => p.map((x, i) => { const m = (b[0][i] + b[1][i]) / 2; return m + (x - m) * f[i]; })));
  }
  const I0 = App.Tf.I();
  // one sphere around all hulls of a list that belong to the same body, null when they move against each other
  function ball(list) {
    if (list.ball !== undefined) return list.ball;
    if (!list.length || list.some(x => x.body !== list[0].body)) return (list.ball = null);
    const P = []; for (const x of list) for (let i = 0; i < x.h.n; i++) P.push([x.h.pts[i * 3], x.h.pts[i * 3 + 1], x.h.pts[i * 3 + 2]]);
    const b = box(P), c = V.mul(V.add(b[0], b[1]), 0.5); let r = 0; for (const p of P) r = Math.max(r, len(sub(p, c)));
    return (list.ball = { c, r: r + 1e-9, body: list[0].body });
  }
  // middle of a hull in pose T, kept in C; without a number (before sync) nothing is kept
  const middle = (C, T, x) => (x.i === undefined ? App.Tf.apply(T[x.body], x.h.c) : C[x.i] || (C[x.i] = App.Tf.apply(T[x.body], x.h.c)));
  const gap = (c, r, e, s) => { const u = c[0] - e[0], v = c[1] - e[1], w = c[2] - e[2]; return Math.sqrt(u * u + v * v + w * w) - r - s; };
  // distance of a point to an axis-parallel box
  function boxDist(p, lo, hi) {
    const x = p[0] < lo[0] ? lo[0] - p[0] : p[0] > hi[0] ? p[0] - hi[0] : 0, y = p[1] < lo[1] ? lo[1] - p[1] : p[1] > hi[1] ? p[1] - hi[1] : 0, z = p[2] < lo[2] ? lo[2] - p[2] : p[2] > hi[2] ? p[2] - hi[2] : 0;
    return Math.sqrt(x * x + y * y + z * z);
  }

  // Closest points of two hulls: { a, b, d } in base coordinates. For hulls that overlap, d = 0 and a, b are points near the overlap.
  function closest(h1, T1, h2, T2) {
    const c1 = App.Tf.apply(T1, h1.c), c2 = App.Tf.apply(T2, h2.c);
    for (const f of [1, 0.9, 0.7, 0.5, 0.3, 0.1]) { // smaller and smaller around their centres until they are apart
      const pt = (p, c) => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f, c[2] + (p[2] - c[2]) * f];
      let v = sub(c1, c2), s = [], apart = true;
      if (V.len(v) < 1e-9) v = [1, 0, 0];
      for (let it = 0; it < 40; it++) {
        support(h1, T1, -v[0], -v[1], -v[2], pa); support(h2, T2, v[0], v[1], v[2], pb);
        const a = pt(pa, c1), b = pt(pb, c2), w = sub(a, b), vl = V.len(v); w.a = a; w.b = b;
        if (s.length && (vl - dot(v, w) / vl < 1e-6 || s.some(p => V.len(sub(p, w)) < 1e-9))) break;
        s.push(w);
        const r = s.length === 1 ? { v: s[0], s } : s.length === 2 ? seg(s[0], s[1]) : s.length === 3 ? tri(s[0], s[1], s[2]) : tetra(s[0], s[1], s[2], s[3]);
        if (!r || dot(r.v, r.v) < 1e-12) { apart = false; break; }
        v = r.v; s = r.s;
      }
      if (!apart) continue;
      // shares of the simplex corners in the closest point
      let k = [1];
      if (s.length === 2) { const e = sub(s[1], s[0]), t = dot(sub(v, s[0]), e) / dot(e, e); k = [1 - t, t]; }
      if (s.length === 3) { const e = sub(s[1], s[0]), g = sub(s[2], s[0]), n = cross(e, g), nn = dot(n, n), x = sub(v, s[0]), t = dot(cross(x, g), n) / nn, u = dot(cross(e, x), n) / nn; k = [1 - t - u, t, u]; }
      const mix = key => s.reduce((o, w, i) => V.add(o, V.mul(w[key], k[i])), [0, 0, 0]);
      return { a: mix('a'), b: mix('b'), d: f === 1 ? V.len(v) : 0 };
    }
    return { a: c1, b: c2, d: 0 };
  }

  // ---------- model ----------
  // Bodies are named by the number of their link (-1: base), 'tool' and 'held'. A pair is { a, b } (b = null: floor) or
  // { a, o } with an object o of the workstation; m: clearance to keep, e: share of the additional clearance of planned
  // motions, soft: contact is allowed, only penetration counts.
  class Model {
    constructor(rb) {
      this.rb = rb;
      this.hulls = []; // { h, body, owner }
      rb.bodies.forEach((b, i) => hullsOf(b.visuals).forEach(h => this.hulls.push({ h, body: i, owner: b.owner })));
      const T = App.Robot.fk(rb, rb.home), own = {};
      this.hulls.forEach(x => (own[x.owner] = own[x.owner] || []).push(x));
      this.own = own;
      const base = own[-1] || [];
      this.floor = Math.min(0, ...base.map(x => this.lowest([x], T)));
      this.pairs = [];
      for (let a = -1; a < rb.n; a++) {
        if (!own[a]) continue;
        // neighbours are separated by the limits of their joint
        for (let b = a + 2; b < rb.n; b++) if (own[b]) this.pairs.push({ a, b });
        if (a >= 1) this.pairs.push({ a, b: null });
      }
      // links that touch in the home position by design are not checked, close ones get a smaller clearance
      this.pairs = this.pairs.filter(p => { const d = this.pairDist(p, T, MARGIN * 2); p.m = Math.min(MARGIN, d * 0.5); return d > 1e-4; });
      // links that touch in nearly every position overlap by design (coarse meshes of imported models)
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const hits = this.pairs.map(() => 0), N = 40;
      for (let i = 0; i < N; i++) {
        const Tr = App.Robot.fk(rb, rb.joints.map(j => { const lo = Math.max(j.lo, -Math.PI), hi = Math.min(j.hi, Math.PI); return lo + rnd() * (hi - lo); }));
        this.pairs.forEach((p, k) => { if (p.b !== null && this.pairDist(p, Tr, 1e-4) <= 1e-4) hits[k]++; });
      }
      this.pairs = this.pairs.filter((p, k) => hits[k] < N * 0.95);
      this.self = this.pairs; this.pairs.forEach(p => { p.key = p.a + '|' + p.b; });
      this.world = null; this.rev = 0; this.cellRev = 0; this.objs = []; this.tools = {}; this.nb = rb.bodies.length;
    }

    // ---------- workstation, tool and held part ----------
    setWorld(world) { this.world = world || null; this.rev = 0; this.cellRev = 0; this.sync(); }
    // Checks needed per degree of each axis, so that nothing moves more than 8 mm between two checks and thin objects are not passed.
    // Counted with the greatest distance of anything the axis moves: links, tool and held part, the arm stretched out.
    steps() {
      const B = this.rb.bodies, F = this.rb.flange, T = App.Robot.fk(this.rb, new Array(this.rb.n).fill(0)), far = new Array(this.rb.n).fill(0);
      for (const a in this.own) for (const x of this.own[a] || []) {
        let i = x.body, r = V.len(x.h.c) + x.h.r;
        if (i >= this.nb) { r += i === this.nb + 3 ? V.len(this.world.rel.t) : V.len(F.point) + 0.05; i = F.body; } // held part, tool
        for (; i >= 0; i = B[i].parent) { if (B[i].dof >= 0) far[B[i].dof] = Math.max(far[B[i].dof], r); if (B[i].parent >= 0) r += V.len(V.sub(T[i].t, T[B[i].parent].t)); }
      }
      return far.map(r => r * Math.PI / 180 / 0.008);
    }
    // independent model for planning; shares everything that doesn't change
    fork(rb, world) {
      if (this.world && this.world.cellRev !== this.cellRev) this.sync(); // the workstation was replaced
      const m = Object.assign(Object.create(Model.prototype), this, { rb, own: Object.assign({}, this.own), world, rev: 0, onHit: null });
      m.objs = this.objs.map((o, i) => (o.fixed ? o : this.objOf(world.items[i])));
      return m;
    }
    objOf(it) {
      const s = it.shape;
      if (!s.soft) { s.hulls = s.hulls || it.solids.map(hullOf); s.soft = it.solids.map(p => smaller(p, SOFT)); }
      const o = { it, name: it.name, fixed: it.fixed, T: null, lo: null, hi: null, hulls: s.hulls.map((h, i) => ({ h, hs: s.soft[i], T: it.T, lo: null, hi: null })) };
      this.moved(o);
      return o;
    }
    // new pose of an object
    moved(o) {
      o.T = o.it.T; o.lo = [Infinity, Infinity, Infinity]; o.hi = [-Infinity, -Infinity, -Infinity];
      const R = o.T.R, t = o.T.t;
      for (const y of o.hulls) {
        y.T = o.T; y.lo = [Infinity, Infinity, Infinity]; y.hi = [-Infinity, -Infinity, -Infinity];
        for (let i = 0, p = y.h.pts; i < p.length; i += 3) for (let k = 0; k < 3; k++) { const v = R[k * 3] * p[i] + R[k * 3 + 1] * p[i + 1] + R[k * 3 + 2] * p[i + 2] + t[k]; if (v < y.lo[k]) y.lo[k] = v; if (v > y.hi[k]) y.hi[k] = v; }
        for (let k = 0; k < 3; k++) { if (y.lo[k] < o.lo[k]) o.lo[k] = y.lo[k]; if (y.hi[k] > o.hi[k]) o.hi[k] = y.hi[k]; }
      }
    }
    // greatest distance from the robot origin that a body can reach
    radius(list) {
      const B = this.rb.bodies, d = B.map(() => 0);
      B.forEach((b, i) => { if (b.parent >= 0) d[i] = d[b.parent] + V.len(b.joint.t); });
      const F = this.rb.flange;
      return Math.max(...list.map(x => (x.body < this.nb ? d[x.body] + V.len(x.h.c) + x.h.r
        : x.body === this.nb + 3 ? d[F.body] + V.len(this.world.rel.t) + V.len(x.h.c) + x.h.r : d[F.body] + V.len(F.point) + V.len(x.h.c) + x.h.r + 0.05)));
    }
    // tool: hulls and the pairs with the own arm (the last two links and what touches by design are left out)
    toolOf(tool) {
      const c = this.tools[tool.type]; if (c) return c;
      const n = this.rb.n, nb = this.nb, hulls = App.Tools.solids(tool).map(s => ({ h: hullOf(s.pts), hs: smaller(s.pts, SOFT), body: nb + (s.move > 0 ? 1 : s.move < 0 ? 2 : 0) }));
      const own = Object.assign({}, this.own, { tool: hulls }), M1 = Object.assign(Object.create(Model.prototype), this, { own, world: { tool, opening: tool.type === 'gripper' ? App.Tools.TYPES.gripper.stroke : 0, holding: null } });
      let P = []; for (let a = -1; a <= n - 3; a++) if (own[a]) P.push({ a, b: 'tool', m: MARGIN, key: a + '|tool' });
      const T = M1.pose(this.rb.home);
      P = P.filter(p => { const d = M1.pairDist(p, T, MARGIN * 2); p.m = Math.min(MARGIN, d * 0.5); return d > 1e-4; });
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, hits = P.map(() => 0), N = 40;
      for (let i = 0; i < N; i++) { const Tr = M1.pose(this.rb.joints.map(j => { const lo = Math.max(j.lo, -Math.PI), hi = Math.min(j.hi, Math.PI); return lo + rnd() * (hi - lo); })); P.forEach((p, k) => { if (M1.pairDist(p, Tr, 1e-4) <= 1e-4) hits[k]++; }); }
      return (this.tools[tool.type] = { hulls, pairs: P.filter((p, k) => hits[k] < N * 0.95) });
    }
    // brings the list of pairs up to date after a change of workstation, tool or held part; true when it changed
    sync() {
      const w = this.world; if (!w || w.rev === this.rev) return false;
      this.rev = w.rev;
      if (w.cellRev !== this.cellRev) { this.cellRev = w.cellRev; this.objs = w.items.map(i => this.objOf(i)); }
      const n = this.rb.n, own = this.own, out = this.self.slice(), tool = w.tool, held = w.holding, far = {};
      delete own.tool; delete own.held;
      if (tool) { const t = this.toolOf(tool); own.tool = t.hulls; out.push(...t.pairs, { a: 'tool', b: null, m: TOOL, e: 1 / 3 }); }
      if (held) {
        const o = this.objs.find(x => x.it === held);
        own.held = o.hulls.map(y => ({ h: y.h, hs: y.hs, body: this.nb + 3 }));
        for (let a = -1; a <= n - 3; a++) if (own[a]) out.push({ a, b: 'held', m: TOOL, e: 1 / 3 });
        out.push({ a: 'held', b: null, m: TOUCH, e: 1 / 6, soft: true });
      }
      const movers = []; for (let a = 0; a < n; a++) if (own[a]) movers.push(a);
      if (tool) movers.push('tool'); if (held) movers.push('held');
      movers.forEach(a => { far[a] = this.radius(own[a]) + 0.03; });
      for (const o of this.objs) {
        if (o.it === held) continue;
        if (!o.fixed && o.T !== o.it.T) this.moved(o);
        for (const a of movers) {
          if (o.fixed && boxDist([0, 0, 0], o.lo, o.hi) > far[a]) continue; // out of reach
          const soft = a === 'held' || (a === 'tool' && !o.fixed);
          out.push({ a, o, m: soft ? TOUCH : a === 'tool' ? TOOL : MARGIN, e: soft ? (a === 'held' ? 1 / 6 : 1 / 12) : a === 'tool' ? 1 / 3 : 1, soft });
        }
      }
      let i = 0; for (const a in own) for (const x of own[a]) x.i = i++;
      out.forEach(p => { if (!p.key) p.key = p.a + (p.o ? '>' + p.o.it.id : '|' + p.b); });
      this.pairs = out;
      return true;
    }
    // transforms of all bodies, then tool, finger +, finger -, held part
    pose(q) {
      const T = App.Robot.fk(this.rb, q), w = this.world;
      T.c = null;
      if (!w || !w.tool) return T;
      const F = this.rb.flange, B = T[F.body], R = M.mul(B.R, F.R), t = V.add(M.mv(B.R, F.point), B.t), h = w.opening / 2000, nb = this.nb;
      T[nb] = { R, t };
      if (h) { T[nb + 1] = { R, t: [t[0] + R[0] * h, t[1] + R[3] * h, t[2] + R[6] * h] }; T[nb + 2] = { R, t: [t[0] - R[0] * h, t[1] - R[3] * h, t[2] - R[6] * h] }; } else T[nb + 1] = T[nb + 2] = T[nb];
      if (w.holding) T[nb + 3] = App.Tf.compose(B, w.rel);
      return T;
    }
    // distance of a body to an object; far pairs are skipped by their boxes and count with the distance of the box, never as "endless" (see way)
    objDist(p, T, far) {
      const o = p.o, C = T.c || (T.c = []); let d = Infinity;
      if (!o.fixed && o.T !== o.it.T) this.moved(o);
      for (const x of this.own[p.a]) {
        const c = C[x.i] || (C[x.i] = App.Tf.apply(T[x.body], x.h.c)), r = x.h.r;
        const all = boxDist(c, o.lo, o.hi) - r; if (all > Math.min(far, d)) { d = Math.min(d, all); continue; }
        for (const y of o.hulls) {
          const f = Math.min(far, d);
          if (o.hulls.length > 1) { const one = boxDist(c, y.lo, y.hi) - r; if (one > f) { d = Math.min(d, one); continue; } }
          d = Math.min(d, distance(p.soft ? x.hs : x.h, T[x.body], p.soft ? y.hs : y.h, y.T, f));
          if (d === 0) return 0;
        }
      }
      return d;
    }
    lowest(list, T, soft) {
      let z = Infinity;
      for (const x of list) {
        const h = soft ? x.hs : x.h, R = T[x.body].R, t = T[x.body].t, p = h.pts, c = h.c;
        if (R[6] * c[0] + R[7] * c[1] + R[8] * c[2] + t[2] - h.r > z) continue;
        for (let i = 0; i < h.n * 3; i += 3) { const v = R[6] * p[i] + R[7] * p[i + 1] + R[8] * p[i + 2] + t[2]; if (v < z) z = v; }
      }
      return z;
    }
    pairDist(p, T, far) {
      if (p.o) return this.objDist(p, T, far);
      if (p.b === null) return Math.max(0, this.lowest(this.own[p.a], T, p.soft) - this.floor);
      const C = T.c || (T.c = []), A = this.own[p.a], B = this.own[p.b], ba = ball(A), bb = ball(B), eb = bb && App.Tf.apply(T[bb.body], bb.c); let d = Infinity;
      if (ba && bb) { const low = gap(App.Tf.apply(T[ba.body], ba.c), ba.r, eb, bb.r); if (low > far) return low; }
      for (const x of A) {
        const c = middle(C, T, x);
        if (bb) { const low = gap(c, x.h.r, eb, bb.r); if (low > Math.min(far, d)) { d = Math.min(d, low); continue; } }
        for (const y of B) {
          const e = middle(C, T, y), f = Math.min(far, d), low = gap(c, x.h.r, e, y.h.r);
          d = Math.min(d, low > f ? low : distance(x.h, T[x.body], y.h, T[y.body], f)); // most pairs are far apart: their spheres are enough
          if (d === 0) return 0;
        }
      }
      return d;
    }
    // Clearances to keep when moving away from pose q: a pair that is already closer than its margin may not get closer.
    // extra: additional clearance for planned motions, so that they end before the protection acts.
    limits(q, extra = 0) {
      this.sync();
      const T = this.pose(q), out = this.pairs.map(p => { // 1/12: links that are close by design
        const m = p.m + extra * (p.e != null ? p.e : p.m === MARGIN ? 1 : 1 / 12), d = this.pairDist(p, T, m * 1.2 + 1e-3);
        return d > m ? m : d > (p.soft ? TOUCH : 1e-3) ? (extra ? d - 2e-5 : d * 0.95) : -1;
      });
      out.pairs = this.pairs; out.plan = extra > 0;
      return out;
    }
    // the same limits after bodies came or went (a part was gripped or put down meanwhile)
    remap(lim) {
      if (lim.next && lim.next.pairs === this.pairs) return lim.next;
      const old = new Map(lim.pairs.map((p, i) => [p.key, lim[i]])), out = this.pairs.map(p => (old.has(p.key) ? old.get(p.key) : p.m));
      out.pairs = this.pairs; out.plan = lim.plan; lim.next = out;
      return out;
    }
    // For checks along one path: a pair that was far apart is checked again only when the arm has moved that far. Same result, less work.
    // per: checks per degree from steps(), one check is at most 8 mm; both bodies of a pair can move, so the movement counts twice.
    way(per) { return { per, q: null, pairs: null, gap: null }; }
    // first pair that is too close, or null; lim from limits(), way: see above
    hit(q, lim, scale = 1, way = null) {
      this.sync();
      if (lim && lim.pairs && lim.pairs !== this.pairs) lim = this.remap(lim);
      const T = this.pose(q); let gone = 0;
      if (way) {
        if (way.pairs !== this.pairs) { way.pairs = this.pairs; way.gap = new Float64Array(this.pairs.length); }
        else { for (let k = 0; k < q.length; k++) gone += way.per[k] * Math.abs(q[k] - way.q[k]); gone *= 0.016 * App.R2D; }
        way.q = q;
      }
      for (let i = 0; i < this.pairs.length; i++) {
        const p = this.pairs[i], l = lim ? lim[i] : p.m, m = l < 0 ? -1 : Math.max(l * scale, Math.min(l, 0.0012));
        if (m < 0) continue;
        if (way) {
          if ((way.gap[i] -= gone) > m + 1e-4) continue;
          if ((way.gap[i] = this.pairDist(p, T, m + 0.03)) > m + 1e-4) continue;
        }
        if (this.pairDist(p, T, m) <= m) {
          // found while a motion is planned (limits with additional clearance): the simulation notes the place, see Sim.refused
          if (this.onHit && lim && lim.plan) this.onHit(p, q);
          return p;
        }
      }
      return null;
    }
    // first pair in contact (no clearance left), or null
    contact(q) {
      this.sync();
      const T = this.pose(q);
      return this.pairs.find(p => (p.soft ? this.pairDist(p, T, 1e-5) <= 1e-5 : this.pairDist(p, T, 5e-4) < 5e-4)) || null;
    }
    // Place of a collision: the closest points a, b of a pair in pose q [rad], p in the middle, distance d, and what belongs to it:
    // bodies (index in rb.bodies; the tool counts as the body it is mounted on, tool: true) and items (id). null when the pair no longer exists.
    where(p, q) {
      this.sync();
      const A = p && this.own[p.a], B = p && !p.o && p.b !== null ? this.own[p.b] : null;
      if (!A || (!p.o && p.b !== null && !B) || (p.o && !this.objs.includes(p.o))) return null;
      if (p.o && !p.o.fixed && p.o.T !== p.o.it.T) this.moved(p.o);
      const T = this.pose(q), out = { p: null, a: null, b: null, d: Infinity, bodies: [], items: [], tool: false }; let bx = null, by = null;
      for (const x of A) {
        if (T[x.body] === undefined) return null;
        if (!p.o && p.b === null) { // floor: middle of the lowest corners
          const z = this.lowest([x], T), d = Math.max(0, z - this.floor); if (d >= out.d) continue;
          const P = []; for (let i = 0; i < x.h.n; i++) { const v = App.Tf.apply(T[x.body], [x.h.pts[i * 3], x.h.pts[i * 3 + 1], x.h.pts[i * 3 + 2]]); if (v[2] < z + 1e-3) P.push(v); }
          const m = V.mul(P.reduce(V.add, [0, 0, 0]), 1 / P.length); Object.assign(out, { a: [m[0], m[1], z], b: [m[0], m[1], this.floor], d }); bx = x; continue;
        }
        for (const y of p.o ? p.o.hulls : B) {
          const Ty = p.o ? y.T : T[y.body], far = distance(x.h, T[x.body], y.h, Ty, out.d); if (far > out.d || (far === 0 && out.d === 0)) continue;
          const c = closest(x.h, T[x.body], y.h, Ty); if (c.d < out.d) { Object.assign(out, c); bx = x; by = y; }
        }
      }
      if (!bx) return null;
      out.p = V.mul(V.add(out.a, out.b), 0.5);
      for (const [n, x] of p.o || p.b === null ? [[p.a, bx]] : [[p.a, bx], [p.b, by]]) {
        if (n === 'held') out.items.push(this.world.holding.id);
        else { out.bodies.push(n === 'tool' ? this.rb.flange.body : x.body); if (n === 'tool') out.tool = true; }
      }
      if (p.o) out.items.push(p.o.it.id);
      return out;
    }
    text(p) {
      const w = this.world, nm = a => (a === 'tool' ? (w && w.tool && w.tool.type === 'torch' ? 'the torch' : 'the gripper') : a === 'held' ? 'the held part' : a < 0 ? 'the base' : `link ${a + 1}`), s = nm(p.o || p.b === null ? p.a : p.b);
      return `${s[0].toUpperCase()}${s.slice(1)} would hit ${p.o ? p.o.name : p.b === null ? 'the floor' : nm(p.a)}`;
    }
  }
  App.Collide = { Model, MARGIN, PLAN, distance, hullsOf };
})();
