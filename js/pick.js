// Picking on the workstation: flat and round faces of the objects, snap points on them, and the plane under the pointer.
// World coordinates in m; a face has o (origin), n (outward normal), u, v (directions of the model in the face).
'use strict';
(function () {
  const { V, M, D } = App, Tf = App.Tf;
  const FLOOR = { floor: true, o: [0, 0, 0], n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], pts: null, r: 0, id: null };
  const cache = new WeakMap(); // objects are never changed in place, so the faces can be kept
  const toQ = (f, p) => { const d = V.sub(p, f.o); return [V.dot(d, f.u) * 1000, V.dot(d, f.v) * 1000]; };          // world -> mm in the face
  const toP = (f, q) => V.add(f.o, V.add(V.mul(f.u, q[0] / 1000), V.mul(f.v, q[1] / 1000)));                         // mm in the face -> world

  function inside(P, q) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > q[1]) !== (P[j][1] > q[1]) && q[0] < (P[j][0] - P[i][0]) * (q[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
    return c;
  }

  function faces(o) {
    if (cache.has(o)) return cache.get(o);
    const T = App.Cell.pose(o), out = [], w = p => Tf.apply(T, V.mul(p, 0.001)), dir = d => M.mv(T.R, d);
    // u: X of the object on its upper and lower side, horizontal on the other sides
    const axes = n => { const u = V.nrm(Math.abs(n[2]) > 0.9 ? V.sub([1, 0, 0], V.mul(n, n[0])) : V.cross([0, 0, 1], n)); return { n: dir(n), u: dir(u), v: dir(V.cross(n, u)) }; };
    const flat = (n, pts) => { // pts: corners in order, seen from outside against the clock [mm]
      const f = { id: o.id, r: 0, o: w(pts[0]), ...axes(n) }, P = pts.map(w), q = P.map(p => toQ(f, p));
      const mid = [0, 1].map(i => (Math.min(...q.map(x => x[i])) + Math.max(...q.map(x => x[i]))) / 2);
      f.o = toP(f, mid); f.pts = P; f.q = P.map(p => toQ(f, p));
      out.push(f);
    };
    App.Cell.prims(o).forEach(p => {
      if (p.poly) {
        if (p.only === 'solid') return; // parts of the same outline
        const n = p.poly.length, lo = p.poly.map(a => [a[0], a[1], p.z0]), hi = p.poly.map(a => [a[0], a[1], p.z1]);
        flat([0, 0, 1], hi); flat([0, 0, -1], lo.slice().reverse());
        for (let i = 0; i < n; i++) { const j = (i + 1) % n, d = V.nrm(V.sub(lo[j], lo[i])); flat([d[1], -d[0], 0], [lo[i], lo[j], hi[j], hi[i]]); }
      } else if (p.only === 'look') return;
      else if (p.box) {
        const h = p.size.map(x => x / 2), at = (a, s, b, t, c, k) => { const q = p.box.slice(); q[a] += s * h[a]; q[b] += t * h[b]; q[c] += k * h[c]; return q; };
        for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
          const b = (a + 1) % 3, c = (a + 2) % 3, n = [0, 0, 0]; n[a] = s;
          const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([t, k]) => at(a, s, b, t, c, k));
          flat(n, s > 0 ? P : P.reverse());
        }
      } else {
        const a = V.nrm(p.axis);
        [[V.mul(a, -1), p.cyl], [a, V.add(p.cyl, V.mul(a, p.len))]].forEach(([n, c]) => out.push({ id: o.id, r: p.r / 1000, o: w(c), pts: null, ...axes(n) }));
        const e = V.nrm(Math.abs(a[0]) < 0.9 ? V.sub([1, 0, 0], V.mul(a, a[0])) : V.cross([0, 1, 0], a));
        out.push({ id: o.id, side: true, r: p.r / 1000, o: w(p.cyl), ax: dir(a), e: dir(e), len: p.len / 1000 });
      }
    });
    cache.set(o, out);
    return out;
  }

  // nearest face on a ray { o, d }: { face, p, t } or null
  function hit(cell, ray) {
    let best = null;
    const take = (face, t) => { if (t > 1e-6 && (!best || t < best.t - 1e-7)) best = { face, t, p: V.add(ray.o, V.mul(ray.d, t)) }; };
    cell.objects.forEach(o => faces(o).forEach(f => {
      if (f.side) {
        const w = V.sub(ray.o, f.o), a = V.dot(ray.d, f.ax), b = V.dot(w, f.ax), d = V.sub(ray.d, V.mul(f.ax, a)), m = V.sub(w, V.mul(f.ax, b));
        const A = V.dot(d, d), B = V.dot(d, m), C = V.dot(m, m) - f.r * f.r, q = B * B - A * C;
        if (A < 1e-12 || q <= 0 || C < 0) return;
        const t = (-B - Math.sqrt(q)) / A, h = b + a * t;
        if (h >= 0 && h <= f.len) take(f, t);
        return;
      }
      const den = V.dot(ray.d, f.n); if (den > -1e-5) return;
      const t = V.dot(V.sub(f.o, ray.o), f.n) / den; if (t <= 0 || (best && t >= best.t)) return;
      const q = toQ(f, V.add(ray.o, V.mul(ray.d, t)));
      if (f.pts ? inside(f.q, q) : Math.hypot(q[0], q[1]) <= f.r * 1000) take(f, t);
    }));
    if (ray.d[2] < -0.02 && ray.o[2] > 0) { const t = -ray.o[2] / ray.d[2], p = V.add(ray.o, V.mul(ray.d, t)); if (Math.hypot(p[0], p[1]) < 15) take(FLOOR, t); }
    return best;
  }
  // point of a ray on the plane of a face, or null
  function onPlane(f, ray) {
    const den = V.dot(ray.d, f.n); if (Math.abs(den) < 0.03) return null;
    const t = V.dot(V.sub(f.o, ray.o), f.n) / den;
    return t > 0 ? V.add(ray.o, V.mul(ray.d, t)) : null;
  }

  // special points of a flat face; a: direction of the edge there, as an angle in the face [deg]
  function points(f) {
    if (f.floor || f.side) return [];
    if (!f.pts) return [{ kind: 'Centre', p: f.o, a: 0 }].concat([0, 90, 180, 270].map(a => ({ kind: 'Circle edge', a: 0, p: toP(f, [f.r * 1000 * Math.cos(a * D), f.r * 1000 * Math.sin(a * D)]) })));
    const n = f.q.length, out = inside(f.q, [0, 0]) ? [{ kind: 'Centre', p: f.o, a: 0 }] : [];
    f.pts.forEach((p, i) => {
      const j = (i + 1) % n, a = Math.atan2(f.q[j][1] - f.q[i][1], f.q[j][0] - f.q[i][0]) / D;
      out.push({ kind: 'Corner', p, a }, { kind: 'Edge middle', p: V.mul(V.add(p, f.pts[j]), 0.5), a });
    });
    return out;
  }
  const px = (k, p, x, y) => { const s = k.project(p); return s ? Math.hypot(s[0] - x, s[1] - y) : Infinity; };
  function nearest(f, k, x, y, tol) {
    let best = null, d0 = tol;
    points(f).forEach(s => { const d = px(k, s.p, x, y) - (s.kind === 'Corner' ? 2 : 0); if (d < d0) { d0 = d; best = s; } });
    return best;
  }
  // point on the plane of a face with snapping to its special points and to the grid [mm]
  function snapOn(f, p, k, x, y, grid, tol = 12) {
    const s = nearest(f, k, x, y, tol); if (s) return { face: f, ...s };
    let q = toQ(f, p).map(v => Math.round(v / grid) * grid);
    if (!f.floor && (f.pts ? !inside(f.q, q) : Math.hypot(q[0], q[1]) > f.r * 1000)) q = toQ(f, p).map(v => Math.round(v * 10) / 10);
    return { face: f, kind: f.floor ? 'Floor' : 'Face', p: toP(f, q), a: 0 };
  }

  // place for a user frame under the pointer: { face, p, kind, a }
  function frameAt(cell, view, k, x, y, grid) {
    const h = hit(cell, view.ray(x, y));
    if (h && h.face.side) { // round side: Z outwards in steps of 15° around the axis, X along the axis
      const f = h.face, d = V.sub(h.p, f.o), g = Math.round(V.dot(d, f.ax) * 1000 / grid) * grid / 1000, z = Math.max(0, Math.min(f.len, g)), b = V.cross(f.ax, f.e);
      const a = Math.round(Math.atan2(V.dot(d, b), V.dot(d, f.e)) / D / 15) * 15 * D, n = V.add(V.mul(f.e, Math.cos(a)), V.mul(b, Math.sin(a))), p = V.add(V.add(f.o, V.mul(f.ax, z)), V.mul(n, f.r));
      return { kind: 'Round side', p, a: 0, face: { id: f.id, o: p, n, u: f.ax, v: V.cross(n, f.ax), pts: null, r: 0, curved: true } };
    }
    if (h && !h.face.floor) {
      if (h.face.pts) {
        const s = snapOn(h.face, h.p, k, x, y, grid);
        if ((s.kind !== 'Corner' && s.kind !== 'Edge middle') || px(k, s.p, x, y) > 5) return s;
        // exactly on a corner or an edge the pointer is on several faces: take the one that looks up most
        cell.objects.forEach(o => faces(o).forEach(f => {
          if (!f.pts || f.id !== h.face.id || f.n[2] <= s.face.n[2] + 1e-6 || V.dot(V.sub(s.p, view.ray(x, y).o), f.n) >= 0) return;
          const t = points(f).find(q => q.kind === s.kind && V.len(V.sub(q.p, s.p)) < 1e-6); if (t) Object.assign(s, t, { face: f });
        }));
        return s;
      }
      const s = px(k, toP(h.face, [h.face.r * 1000, 0]), ...k.project(h.face.o)) > 40 ? nearest(h.face, k, x, y, 9) : null; // a circle: its centre, unless its edge is meant
      return { face: h.face, ...(s || points(h.face)[0]) };
    }
    // just beside an object: its visible corners
    let best = null, d0 = 10;
    cell.objects.forEach(o => faces(o).forEach(f => {
      if (f.side || !f.pts) return;
      points(f).forEach(s => {
        const d = s.kind === 'Corner' ? px(k, s.p, x, y) - f.n[2] : Infinity; if (d >= d0) return;
        const c = k.project(s.p), r = view.ray(c[0], c[1]), t = V.dot(V.sub(s.p, r.o), r.d); if (V.dot(r.d, f.n) > -0.02) return;
        const b = hit(cell, r); if (b && !b.face.floor && b.t < t - 0.002) return;
        d0 = d; best = { face: f, ...s };
      });
    }));
    return best || (h ? snapOn(h.face, h.p, k, x, y, grid) : null);
  }

  App.Pick = { FLOOR, faces, hit, onPlane, points, nearest, snapOn, frameAt, toQ, toP, inside };
})();
