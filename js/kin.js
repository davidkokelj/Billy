// Kinematics helpers: TCP pose, geometric Jacobian, damped-least-squares inverse kinematics,
// quaternions and circle geometry for Cartesian motions (MOVL / MOVC).
'use strict';
(function () {
  const { V, M } = App, RB = App.Robot;

  // TCP pose for joint angles q [rad]: { p: [m], R: 3x3 row-major (axes of the tool frame), T: all body transforms }
  function tcp(rb, q) {
    const T = RB.fk(rb, q), Tt = T[rb.tcp.body];
    return { p: App.Tf.apply(Tt, rb.tcp.point), R: M.mul(Tt.R, rb.tcp.R), T };
  }
  // movable joints that move the TCP
  function chainMask(rb) {
    if (rb._chain) return rb._chain;
    const anc = new Set(); let b = rb.tcp.body;
    while (b >= 0) { anc.add(b); b = rb.bodies[b].parent; }
    return (rb._chain = rb.dofs.map(bi => anc.has(bi)));
  }
  // 6 x n geometric Jacobian (rows: vx vy vz wx wy wz), row-major
  function jacobian(rb, T, p) {
    const n = rb.n, J = new Float64Array(6 * n), mask = chainMask(rb);
    rb.dofs.forEach((bi, k) => {
      if (!mask[k]) return;
      const z = M.mv(T[bi].R, rb.bodies[bi].joint.axis), o = T[bi].t, v = V.cross(z, V.sub(p, o));
      J[k] = v[0]; J[n + k] = v[1]; J[2 * n + k] = v[2]; J[3 * n + k] = z[0]; J[4 * n + k] = z[1]; J[5 * n + k] = z[2];
    });
    return J;
  }
  // orientation error vector (rad) that rotates Rc towards Rd
  function rotErr(Rc, Rd) {
    let e = [0, 0, 0];
    for (let i = 0; i < 3; i++) e = V.add(e, V.cross([Rc[i], Rc[3 + i], Rc[6 + i]], [Rd[i], Rd[3 + i], Rd[6 + i]]));
    return V.mul(e, 0.5);
  }
  const rotAngle = (A, B) => { const R = M.mul(M.T(A), B), c = (R[0] + R[4] + R[8] - 1) / 2; return Math.acos(Math.max(-1, Math.min(1, c))); };

  // Damped least squares IK. target {p, R}; q0 [rad]. Orientation is ignored for arms with fewer than 6 axes.
  function ik(rb, target, q0, opt = {}) {
    const n = rb.n, posOnly = opt.posOnly != null ? opt.posOnly : n < 6;
    const m = posOnly ? 3 : 6, L = opt.lenScale || 0.3, tolP = opt.tolP || 1e-6, tolR = opt.tolR || 1e-5;
    const lo = opt.lo, hi = opt.hi, maxIt = opt.maxIter || 100;
    let q = Array.from(q0), lam2 = 1e-6, best = null;
    for (let it = 0; it < maxIt; it++) {
      const c = tcp(rb, q), ep = V.sub(target.p, c.p), eo = posOnly ? [0, 0, 0] : rotErr(c.R, target.R);
      const errP = V.len(ep), errR = V.len(eo);
      if (!best || errP + errR * L < best.errP + best.errR * L) best = { q: q.slice(), errP, errR };
      if (errP < tolP && errR < tolR) return { q, ok: true, errP, errR, iter: it };
      const J = jacobian(rb, c.T, c.p), e = posOnly ? ep : ep.concat(V.mul(eo, L));
      // A = J J^T + lam^2 I  (rotation rows scaled by L)
      const Jm = new Float64Array(m * n);
      for (let r = 0; r < m; r++) for (let k = 0; k < n; k++) Jm[r * n + k] = J[r * n + k] * (r >= 3 ? L : 1);
      const A = new Float64Array(m * m);
      for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) { let s = 0; for (let k = 0; k < n; k++) s += Jm[i * n + k] * Jm[j * n + k]; A[i * m + j] = s + (i === j ? lam2 : 0); }
      if (!RB.cholesky(A, m)) { lam2 *= 10; continue; }
      const y = new Array(m); RB.cholSolve(A, m, e, y);
      let dq = new Array(n).fill(0), mx = 0;
      for (let k = 0; k < n; k++) { let s = 0; for (let r = 0; r < m; r++) s += Jm[r * n + k] * y[r]; dq[k] = s; mx = Math.max(mx, Math.abs(s)); }
      if (mx > 0.2) dq = dq.map(x => x * 0.2 / mx);
      for (let k = 0; k < n; k++) { q[k] += dq[k]; if (lo) q[k] = Math.min(Math.max(q[k], lo[k]), hi[k]); }
    }
    const c = tcp(rb, q), errP = V.len(V.sub(target.p, c.p)), errR = posOnly ? 0 : V.len(rotErr(c.R, target.R));
    if (errP < tolP * 10 && errR < tolR * 10) return { q, ok: true, errP, errR, iter: maxIt };
    return { q: best.q, ok: false, errP: best.errP, errR: best.errR, iter: maxIt };
  }

  // ---------- quaternions [w, x, y, z] ----------
  function quatFromMat(R) {
    const t = R[0] + R[4] + R[8];
    let q;
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [0.25 * s, (R[7] - R[5]) / s, (R[2] - R[6]) / s, (R[3] - R[1]) / s]; }
    else if (R[0] > R[4] && R[0] > R[8]) { const s = Math.sqrt(1 + R[0] - R[4] - R[8]) * 2; q = [(R[7] - R[5]) / s, 0.25 * s, (R[1] + R[3]) / s, (R[2] + R[6]) / s]; }
    else if (R[4] > R[8]) { const s = Math.sqrt(1 + R[4] - R[0] - R[8]) * 2; q = [(R[2] - R[6]) / s, (R[1] + R[3]) / s, 0.25 * s, (R[5] + R[7]) / s]; }
    else { const s = Math.sqrt(1 + R[8] - R[0] - R[4]) * 2; q = [(R[3] - R[1]) / s, (R[2] + R[6]) / s, (R[5] + R[7]) / s, 0.25 * s]; }
    const l = Math.hypot(...q); return q.map(x => x / l);
  }
  function matFromQuat(q) {
    const [w, x, y, z] = q;
    return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
      2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  }
  function slerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = b.map(x => -x); d = -d; }
    if (d > 0.9995) { const r = a.map((x, i) => x + (b[i] - x) * t), l = Math.hypot(...r); return r.map(x => x / l); }
    const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
    return a.map((x, i) => x * wa + b[i] * wb);
  }

  // circle through three points: { c, r, e1, e2, angle } or null when they are (nearly) collinear
  function circle3(p1, p2, p3) {
    const a = V.sub(p2, p1), b = V.sub(p3, p1), u = V.cross(a, b), uu = V.dot(u, u);
    if (uu < 1e-12 || Math.sqrt(uu) < 1e-4 * V.len(a) * V.len(b)) return null;
    const c = V.add(p1, V.mul(V.cross(V.sub(V.mul(b, V.dot(a, a)), V.mul(a, V.dot(b, b))), u), 1 / (2 * uu)));
    const r = V.len(V.sub(p1, c)), e1 = V.mul(V.sub(p1, c), 1 / r), e2 = V.cross(V.nrm(u), e1);
    const ang = p => { const d = V.sub(p, c); let t = Math.atan2(V.dot(d, e2), V.dot(d, e1)); if (t <= 1e-12) t += 2 * Math.PI; return t; };
    return { c, r, e1, e2, angle: ang(p3), mid: ang(p2) };
  }

  App.Kin = { tcp, jacobian, ik, rotErr, rotAngle, quatFromMat, matFromQuat, slerp, circle3, chainMask };
})();
