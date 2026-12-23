// Geometry: procedural meshes, mesh utilities, mass properties.
'use strict';
(function () {
  const { V, D } = App;

  const newMesh = () => ({ v: [], n: [], f: [] });

  function arc(P, ct, cr, a0, a1, f, N = 5) {
    for (let k = 0; k <= N; k++) { const a = (a0 + (a1 - a0) * k / N) * D; P.push([ct + f * Math.cos(a), cr + f * Math.sin(a)]); }
  }
  // closed profile of a solid of revolution with rounded edges: [t (along axis), r]
  function rprof(t0, t1, r0, r1, f) {
    const P = [[t0, 0]];
    arc(P, t0 + f, r0 - f, 180, 90, f);
    arc(P, t1 - f, r1 - f, 90, 0, f);
    P.push([t1, 0]);
    return P;
  }
  const dedupe = P => P.filter((p, i) => i === 0 || Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) > 1e-9);
  function profNormals(P) {
    const sn = [];
    for (let i = 0; i < P.length - 1; i++) {
      const dt = P[i + 1][0] - P[i][0], dr = P[i + 1][1] - P[i][1], l = Math.hypot(dt, dr);
      sn.push([-dr / l, dt / l]);
    }
    return P.map((_, i) => {
      const A = sn[i - 1], B = sn[i];
      if (!A) return B; if (!B) return A;
      const x = A[0] + B[0], y = A[1] + B[1], l = Math.hypot(x, y) || 1;
      return [x / l, y / l];
    });
  }
  // solid of revolution around axis a through o
  function lathe(m, o, a, P, seg = 44) {
    a = V.nrm(a);
    const u = V.nrm(Math.abs(a[2]) < 0.9 ? V.cross(a, [0, 0, 1]) : V.cross(a, [1, 0, 0])), w = V.cross(a, u);
    P = dedupe(P);
    const vn = profNormals(P), base = m.v.length, row = seg + 1;
    for (let i = 0; i < P.length; i++) for (let k = 0; k <= seg; k++) {
      const ph = 2 * Math.PI * k / seg, c = Math.cos(ph), s = Math.sin(ph);
      const d = [u[0] * c + w[0] * s, u[1] * c + w[1] * s, u[2] * c + w[2] * s];
      m.v.push(V.add(V.add(o, V.mul(a, P[i][0])), V.mul(d, P[i][1])));
      m.n.push(V.nrm(V.add(V.mul(a, vn[i][0]), V.mul(d, vn[i][1]))));
    }
    for (let i = 0; i < P.length - 1; i++) for (let k = 0; k < seg; k++) {
      const p = base + i * row + k, q = p + row;
      m.f.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  function hull(pts) {
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of pts.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function circles(cs, N = 56) {
    const P = [];
    for (const [cx, cy, r] of cs) for (let k = 0; k < N; k++) { const a = 2 * Math.PI * k / N; P.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return hull(P);
  }
  // extrude a convex CCW outline (in U,V) between w0..w1 along W with rounded edges of radius f
  function extrude(m, o, U, V_, W, O, w0, w1, f) {
    const n = O.length;
    const en = O.map((a, i) => { const b = O[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [dy / l, -dx / l]; });
    const vn = O.map((_, i) => { const A = en[(i - 1 + n) % n], B = en[i], x = A[0] + B[0], y = A[1] + B[1], l = Math.hypot(x, y); return [x / l, y / l]; });
    const smooth = O.map((_, i) => { const A = en[(i - 1 + n) % n], B = en[i]; return A[0] * B[0] + A[1] * B[1] > 0.9; });
    const P = []; arc(P, w0 + f, -f, 180, 90, f); arc(P, w1 - f, -f, 90, 0, f);
    const Pd = dedupe(P), pn = profNormals(Pd);
    const pos = (i, s, w) => { const q = O[i], d = vn[i]; return V.add(V.add(V.add(o, V.mul(U, q[0] + d[0] * s)), V.mul(V_, q[1] + d[1] * s)), V.mul(W, w)); };
    const dir2 = d => V.add(V.mul(U, d[0]), V.mul(V_, d[1]));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ni = smooth[i] ? vn[i] : en[i], nj = smooth[j] ? vn[j] : en[i];
      const base = m.v.length;
      for (let k = 0; k < Pd.length; k++) {
        const w = Pd[k][0], s = Pd[k][1], pw = pn[k][0], ps = pn[k][1];
        m.v.push(pos(i, s, w)); m.n.push(V.nrm(V.add(V.mul(W, pw), V.mul(dir2(ni), ps))));
        m.v.push(pos(j, s, w)); m.n.push(V.nrm(V.add(V.mul(W, pw), V.mul(dir2(nj), ps))));
      }
      for (let k = 0; k < Pd.length - 1; k++) { const a = base + 2 * k; m.f.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    let cx = 0, cy = 0;
    O.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= n; cy /= n;
    for (const [w, sgn] of [[w0, -1], [w1, 1]]) {
      const c = m.v.length;
      m.v.push(V.add(V.add(V.add(o, V.mul(U, cx)), V.mul(V_, cy)), V.mul(W, w))); m.n.push(V.mul(W, sgn));
      for (let i = 0; i < n; i++) { m.v.push(pos(i, -f, w)); m.n.push(V.mul(W, sgn)); }
      for (let i = 0; i < n; i++) m.f.push(c, c + 1 + i, c + 1 + (i + 1) % n);
    }
  }
  // ---------- closed outlines (any shape, no holes) ----------
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const area = P => P.reduce((s, a, i) => { const b = P[(i + 1) % P.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
  // without double points and points on a straight line, against the clock
  function tidy(P) {
    let Q = P.map(p => p.slice()), again = true;
    while (again && Q.length > 2) {
      again = false;
      for (let i = 0; i < Q.length; i++) {
        const a = Q[(i + Q.length - 1) % Q.length], b = Q[i], c = Q[(i + 1) % Q.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]);
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6 || Math.abs(turn(a, b, c)) <= 1e-6 * Math.max(1, l)) { Q.splice(i, 1); again = true; break; }
      }
    }
    return area(Q) < 0 ? Q.reverse() : Q;
  }
  // true when two sides that are not neighbours meet
  function crosses(P) {
    const n = P.length, on = (a, b, p) => Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1]);
    for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const a = P[i], b = P[(i + 1) % n], c = P[j], d = P[(j + 1) % n], s = [turn(a, b, c), turn(a, b, d), turn(c, d, a), turn(c, d, b)].map(x => (Math.abs(x) < 1e-9 ? 0 : Math.sign(x)));
      if (s[0] * s[1] < 0 && s[2] * s[3] < 0) return true;
      if ((!s[0] && on(a, b, c)) || (!s[1] && on(a, b, d)) || (!s[2] && on(c, d, a)) || (!s[3] && on(c, d, b))) return true;
    }
    return false;
  }
  function triangles(P) { // corner numbers; P against the clock
    const I = P.map((_, i) => i), out = [];
    while (I.length > 3) {
      let k = -1;
      for (let i = 0; i < I.length && k < 0; i++) {
        const a = I[(i + I.length - 1) % I.length], b = I[i], c = I[(i + 1) % I.length], A = P[a], B = P[b], C = P[c];
        if (turn(A, B, C) <= 1e-9) continue;
        if (!I.some(x => x !== a && x !== b && x !== c && turn(A, B, P[x]) >= -1e-9 && turn(B, C, P[x]) >= -1e-9 && turn(C, A, P[x]) >= -1e-9)) { out.push([a, b, c]); k = i; }
      }
      if (k < 0) break; // damaged outline
      I.splice(k, 1);
    }
    if (I.length === 3) out.push(I);
    return out;
  }
  // the outline as few convex pieces, for the collision checks
  function convexParts(P) {
    const L = triangles(P), convex = X => X.every((_, i) => turn(P[X[i]], P[X[(i + 1) % X.length]], P[X[(i + 2) % X.length]]) >= -1e-9);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const A = L[i], B = L[j]; let done = false;
      for (let x = 0; x < A.length && !done; x++) for (let y = 0; y < B.length && !done; y++) {
        if (A[x] !== B[(y + 1) % B.length] || A[(x + 1) % A.length] !== B[y]) continue;
        const X = []; for (let s = 1; s <= A.length; s++) X.push(A[(x + s) % A.length]); for (let s = 2; s < B.length; s++) X.push(B[(y + s) % B.length]);
        if (convex(X)) { L[i] = X; L.splice(j, 1); done = true; }
      }
      if (done) j = i;
    }
    return L.map(X => X.map(i => P[i]));
  }
  function prism(m, P, z0, z1) {
    const n = P.length, T = triangles(P);
    P.forEach((a, i) => {
      const b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, N = [(b[1] - a[1]) / l, (a[0] - b[0]) / l, 0], c = m.v.length;
      m.v.push([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]); m.n.push(N, N, N, N); m.f.push(c, c + 1, c + 2, c, c + 2, c + 3);
    });
    for (const [z, s] of [[z0, -1], [z1, 1]]) { const c = m.v.length; P.forEach(p => { m.v.push([p[0], p[1], z]); m.n.push([0, 0, s]); }); T.forEach(t => m.f.push(c + t[0], c + t[1], c + t[2])); }
  }
  function box(m, c, size) {
    const [sx, sy, sz] = size.map(x => x / 2);
    const faces = [
      [[1, 0, 0], [0, 1, 0], [0, 0, 1], sx, sy, sz], [[-1, 0, 0], [0, 0, 1], [0, 1, 0], sx, sz, sy],
      [[0, 1, 0], [0, 0, 1], [1, 0, 0], sy, sz, sx], [[0, -1, 0], [1, 0, 0], [0, 0, 1], sy, sx, sz],
      [[0, 0, 1], [1, 0, 0], [0, 1, 0], sz, sx, sy], [[0, 0, -1], [0, 1, 0], [1, 0, 0], sz, sy, sx],
    ];
    for (const [nn, a, b, dn, da, db] of faces) {
      const base = m.v.length;
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]])
        { m.v.push(V.add(c, V.add(V.mul(nn, dn), V.add(V.mul(a, s * da), V.mul(b, t * db))))); m.n.push(nn); }
      m.f.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  function sphere(m, c, r) {
    const P = [];
    for (let k = 0; k <= 16; k++) { const a = Math.PI * k / 16; P.push([-r * Math.cos(a), r * Math.sin(a)]); }
    P[0][1] = 0; P[16][1] = 0;
    lathe(m, c, [0, 0, 1], P, 32);
  }

  // indexed mesh -> flat triangle arrays, triangles wound to match normals (outward)
  function finalize(m, scale = 1) {
    const nt = m.f.length / 3, pos = new Float32Array(nt * 9), nrm = new Float32Array(nt * 9);
    for (let t = 0; t < nt; t++) {
      let i0 = m.f[3 * t], i1 = m.f[3 * t + 1], i2 = m.f[3 * t + 2];
      const a = m.v[i0], b = m.v[i1], c = m.v[i2];
      const g = V.cross(V.sub(b, a), V.sub(c, a));
      const nn = V.add(V.add(m.n[i0], m.n[i1]), m.n[i2]);
      if (V.dot(g, nn) < 0) { const tmp = i1; i1 = i2; i2 = tmp; }
      [i0, i1, i2].forEach((idx, k) => {
        const p = m.v[idx], q = m.n[idx], o = t * 9 + k * 3;
        pos[o] = p[0] * scale; pos[o + 1] = p[1] * scale; pos[o + 2] = p[2] * scale;
        nrm[o] = q[0]; nrm[o + 1] = q[1]; nrm[o + 2] = q[2];
      });
    }
    return { pos, nrm };
  }

  // transform flat triangle arrays by {R,t} and scale s (applied before R)
  function transform(pos, nrm, T, s = [1, 1, 1]) {
    const P = new Float32Array(pos.length), N = nrm ? new Float32Array(nrm.length) : null, R = T.R, t = T.t;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i] * s[0], y = pos[i + 1] * s[1], z = pos[i + 2] * s[2];
      P[i] = R[0] * x + R[1] * y + R[2] * z + t[0];
      P[i + 1] = R[3] * x + R[4] * y + R[5] * z + t[1];
      P[i + 2] = R[6] * x + R[7] * y + R[8] * z + t[2];
      if (N) {
        const a = nrm[i], b = nrm[i + 1], c = nrm[i + 2];
        N[i] = R[0] * a + R[1] * b + R[2] * c; N[i + 1] = R[3] * a + R[4] * b + R[5] * c; N[i + 2] = R[6] * a + R[7] * b + R[8] * c;
      }
    }
    return { pos: P, nrm: N };
  }

  // smooth vertex normals for triangle soup, with crease angle; also flips triangles with negative-scale handedness
  function computeNormals(pos, creaseDeg = 35) {
    const nt = pos.length / 9, fn = new Float32Array(nt * 3);
    let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]); }
    const diag = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1, q = 1e5 / diag;
    for (let t = 0; t < nt; t++) {
      const o = t * 9;
      const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
      const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      if (l > 0) { fn[t * 3] = nx / l; fn[t * 3 + 1] = ny / l; fn[t * 3 + 2] = nz / l; }
    }
    const key = i => Math.round(pos[i] * q) + ',' + Math.round(pos[i + 1] * q) + ',' + Math.round(pos[i + 2] * q);
    const groups = new Map();
    for (let c = 0; c < nt * 3; c++) {
      const k = key(c * 3);
      let g = groups.get(k);
      if (!g) groups.set(k, (g = []));
      g.push(c);
    }
    const nrm = new Float32Array(pos.length), cosC = Math.cos(creaseDeg * D);
    groups.forEach(g => {
      for (const c of g) {
        const t = (c / 3) | 0, ax = fn[t * 3], ay = fn[t * 3 + 1], az = fn[t * 3 + 2];
        let sx = 0, sy = 0, sz = 0;
        if (g.length > 64) { sx = ax; sy = ay; sz = az; }
        else for (const c2 of g) {
          const t2 = (c2 / 3) | 0, bx = fn[t2 * 3], by = fn[t2 * 3 + 1], bz = fn[t2 * 3 + 2];
          if (ax * bx + ay * by + az * bz >= cosC) { sx += bx; sy += by; sz += bz; }
        }
        const l = Math.hypot(sx, sy, sz) || 1;
        nrm[c * 3] = sx / l; nrm[c * 3 + 1] = sy / l; nrm[c * 3 + 2] = sz / l;
      }
    });
    return nrm;
  }

  // mass properties of closed, outward-wound triangle soups (divergence theorem)
  function massProps(posList) {
    let Vt = 0;
    const s = [0, 0, 0], C = new Array(9).fill(0);
    for (const pos of posList) for (let i = 0; i < pos.length; i += 9) {
      const a = [pos[i], pos[i + 1], pos[i + 2]], b = [pos[i + 3], pos[i + 4], pos[i + 5]], c = [pos[i + 6], pos[i + 7], pos[i + 8]];
      const v = V.dot(a, V.cross(b, c)) / 6;
      if (!v) continue;
      Vt += v;
      const S = [a[0] + b[0] + c[0], a[1] + b[1] + c[1], a[2] + b[2] + c[2]];
      for (let k = 0; k < 3; k++) s[k] += v * S[k] / 4;
      for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++)
        C[r * 3 + q] += v / 20 * (a[r] * a[q] + b[r] * b[q] + c[r] * c[q] + S[r] * S[q]);
    }
    return { V: Vt, c: Vt ? s.map(x => x / Vt) : [0, 0, 0], C };
  }
  // inertia tensor about the centre of mass for a given total mass
  function inertiaFrom(mp, mass) {
    if (!(mp.V > 1e-12) || !(mass > 0)) return [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const rho = mass / mp.V, C = mp.C.map(x => x * rho), tr = C[0] + C[4] + C[8];
    const Io = [tr - C[0], -C[1], -C[2], -C[3], tr - C[4], -C[5], -C[6], -C[7], tr - C[8]];
    const c = mp.c, cc = V.dot(c, c);
    return Io.map((x, idx) => { const r = (idx / 3) | 0, q = idx % 3; return x - mass * ((r === q ? cc : 0) - c[r] * c[q]); });
  }
  function bounds(pos) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { if (pos[i + k] < mn[k]) mn[k] = pos[i + k]; if (pos[i + k] > mx[k]) mx[k] = pos[i + k]; }
    return { mn, mx };
  }

  // ---------- shapes from a few primitives (workstation objects and tools); units mm ----------
  // { box:[cx,cy,cz], size:[x,y,z], col, f? } or { cyl:[ox,oy,oz], axis, len, r, r1?, col, f? }
  // only:'solid' = collision shape without a picture, only:'look' = picture without a collision shape; move: see App.Tools
  const RIM = 24;
  function primMesh(m, p) {
    if (p.poly) { prism(m, p.poly, p.z0, p.z1); return; }
    if (p.box) {
      const s = p.size, f = Math.min(p.f || 0, Math.min(...s) * 0.4);
      if (!(f > 0)) { box(m, p.box, s); return; }
      const x = s[0] / 2, y = s[1] / 2;
      extrude(m, p.box, [1, 0, 0], [0, 1, 0], [0, 0, 1], [[-x, -y], [x, -y], [x, y], [-x, y]], -s[2] / 2, s[2] / 2, f);
      return;
    }
    const r1 = p.r1 == null ? p.r : p.r1, f = Math.min(p.f || 0, p.len * 0.4, p.r * 0.4, r1 * 0.4);
    if (f > 0) lathe(m, p.cyl, p.axis, rprof(0, p.len, p.r, r1, f), p.r > 8 ? 36 : 16);
    else {
      const flat = (P, n) => { const b = m.v.length; lathe(m, p.cyl, p.axis, P, p.r > 8 ? 36 : 16); if (n) for (let i = b; i < m.n.length; i++) m.n[i] = n; }, a = V.nrm(p.axis);
      flat([[0, p.r], [p.len, r1]]); flat([[0, 0], [0, p.r]], V.mul(a, -1)); flat([[p.len, r1], [p.len, 0]], a);
    }
  }
  // corner points [m] of one primitive
  function primPoints(p) {
    const out = [];
    if (p.poly) p.poly.forEach(q => out.push([q[0], q[1], p.z0], [q[0], q[1], p.z1]));
    else if (p.box) { for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) out.push([p.box[0] + i * p.size[0] / 2, p.box[1] + j * p.size[1] / 2, p.box[2] + k * p.size[2] / 2]); }
    else {
      const a = V.nrm(p.axis), u = V.nrm(Math.abs(a[2]) < 0.9 ? V.cross(a, [0, 0, 1]) : V.cross(a, [1, 0, 0])), w = V.cross(a, u);
      for (const [t, r] of [[0, p.r], [p.len, p.r1 == null ? p.r : p.r1]]) for (let i = 0; i < RIM; i++) {
        const c = Math.cos(2 * Math.PI * i / RIM) * r, s = Math.sin(2 * Math.PI * i / RIM) * r;
        out.push(V.add(p.cyl, V.add(V.mul(a, t), V.add(V.mul(u, c), V.mul(w, s)))));
      }
    }
    return out.map(q => q.map(x => x / 1000));
  }
  // one triangle list per colour (and moving group); colours: name -> { a:[r,g,b] linear, ks, sh }
  function primVisuals(list, colours) {
    const by = new Map();
    for (const p of list) {
      if (p.only === 'solid') continue;
      const k = p.col + '|' + (p.move || 0);
      if (!by.has(k)) by.set(k, { col: colours[p.col], move: p.move || 0, m: newMesh() });
      primMesh(by.get(k).m, p);
    }
    return Array.from(by.values(), g => { const f = finalize(g.m, 0.001); return { pos: f.pos, nrm: f.nrm, color: g.col.a.slice(), ks: g.col.ks, sh: g.col.sh, move: g.move }; });
  }
  const primSolids = list => list.filter(p => p.only !== 'look').map(p => ({ pts: primPoints(p), move: p.move || 0 }));

  App.Geom = { newMesh, arc, rprof, lathe, hull, circles, extrude, box, sphere, finalize, transform, computeNormals, massProps, inertiaFrom, bounds, primVisuals, primSolids, area, tidy, crosses, triangles, convexParts };
})();
