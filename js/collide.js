// Self-collision and floor protection. Every link is a set of convex hulls (one per solid of its mesh);
// distances between hulls come from the GJK algorithm. Units: metres, joint angles in radians.
'use strict';
(function () {
  const { V, M } = App;
  const MARGIN = 0.008;      // clearance that is kept between links [m]
  const PLAN = 0.006;        // additional clearance of planned motions [m]
  const MAX_PARTS = 8;       // hulls per body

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
  const sub = V.sub, dot = V.dot, cross = V.cross;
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
    const c = V.len(v);
    if (c - h1.r - h2.r > far) return c - h1.r - h2.r;
    if (c < 1e-9) v = [1, 0, 0];
    for (let it = 0; it < 32; it++) {
      support(h1, T1, -v[0], -v[1], -v[2], pa); support(h2, T2, v[0], v[1], v[2], pb);
      const w = [pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]], vl = V.len(v), low = dot(v, w) / vl;
      if (low > far) return low;
      if (s.length && (vl - low < 1e-5 || s.some(p => Math.abs(p[0] - w[0]) + Math.abs(p[1] - w[1]) + Math.abs(p[2] - w[2]) < 1e-9))) return vl;
      s.push(w);
      const r = s.length === 1 ? { v: s[0], s } : s.length === 2 ? seg(s[0], s[1]) : s.length === 3 ? tri(s[0], s[1], s[2]) : tetra(s[0], s[1], s[2], s[3]);
      if (!r) return 0;
      v = r.v; s = r.s;
      if (dot(v, v) < 1e-12) return 0;
    }
    return V.len(v);
  }

  // ---------- model ----------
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
    }
    lowest(list, T) {
      let z = Infinity;
      for (const x of list) {
        const R = T[x.body].R, t = T[x.body].t, p = x.h.pts, c = x.h.c;
        if (R[6] * c[0] + R[7] * c[1] + R[8] * c[2] + t[2] - x.h.r > z) continue;
        for (let i = 0; i < x.h.n * 3; i += 3) { const v = R[6] * p[i] + R[7] * p[i + 1] + R[8] * p[i + 2] + t[2]; if (v < z) z = v; }
      }
      return z;
    }
    pairDist(p, T, far) {
      if (p.b === null) return Math.max(0, this.lowest(this.own[p.a], T) - this.floor);
      let d = Infinity;
      for (const x of this.own[p.a]) for (const y of this.own[p.b]) { d = Math.min(d, distance(x.h, T[x.body], y.h, T[y.body], Math.min(far, d))); if (d === 0) return 0; }
      return d;
    }
    // Clearances to keep when moving away from pose q: a pair that is already closer than its margin may not get closer.
    // extra: additional clearance for planned motions, so that they end before the protection acts.
    limits(q, extra = 0) {
      const T = App.Robot.fk(this.rb, q);
      return this.pairs.map(p => {
        const m = p.m + (p.m === MARGIN ? extra : 0), d = this.pairDist(p, T, m * 1.2 + 1e-3);
        return d > m ? m : d > 1e-3 ? (extra ? d - 2e-5 : d * 0.95) : -1;
      });
    }
    // first pair that is too close, or null; lim from limits()
    hit(q, lim, scale = 1) {
      const T = App.Robot.fk(this.rb, q);
      for (let i = 0; i < this.pairs.length; i++) {
        const p = this.pairs[i], l = lim ? lim[i] : p.m, m = l < 0 ? -1 : Math.max(l * scale, Math.min(l, 0.0012));
        if (m >= 0 && this.pairDist(p, T, m) <= m) return p;
      }
      return null;
    }
    // first pair in contact (no clearance left), or null
    contact(q) {
      const T = App.Robot.fk(this.rb, q);
      return this.pairs.find(p => this.pairDist(p, T, 5e-4) < 5e-4) || null;
    }
    text(p) {
      const nm = a => (a < 0 ? 'the base' : `link ${a + 1}`), s = nm(p.b === null ? p.a : p.b);
      return `${s[0].toUpperCase()}${s.slice(1)} would hit ${p.b === null ? 'the floor' : nm(p.a)}`;
    }
  }
  App.Collide = { Model, MARGIN, PLAN, distance, hullsOf };
})();
