// Robot model: kinematic tree, forward kinematics, rigid-body dynamics (recursive Newton-Euler).
'use strict';
(function () {
  const { V, M } = App;
  const MOVABLE = { revolute: 1, continuous: 1 };

  // def.bodies: [{ name, parent, joint|null, mass, com, inertia, visuals }], topologically sorted
  function create(def) {
    const bodies = def.bodies.map(b => Object.assign({}, b));
    const dofs = [];
    bodies.forEach((b, i) => {
      if (i === 0 && b.parent !== -1) throw new Error('First body must be the root.');
      if (i > 0 && !(b.parent >= 0 && b.parent < i)) throw new Error(`Body "${b.name}" is not in topological order.`);
      b.dof = b.joint && MOVABLE[b.joint.type] ? dofs.push(i) - 1 : -1;
    });
    if (!dofs.length) throw new Error('The model has no revolute joints.');
    // owner dof of each body: nearest movable ancestor-or-self
    bodies.forEach((b, i) => { b.owner = b.dof >= 0 ? b.dof : (b.parent >= 0 ? bodies[b.parent].owner : -1); });
    const rb = {
      def, id: def.id, name: def.name, source: def.source || 'library',
      bodies, dofs, n: dofs.length,
      home: def.home ? def.home.slice() : new Array(dofs.length).fill(0),
      flange: null, tcp0: null, tcp: null, tool: null, // see flangeOf
      reach: def.reach || 1,
      payloadMax: def.payloadMax || 0,
      markers: def.markers || [],
      joints: dofs.map(i => bodies[i].joint),
      dyn: null,
    };
    flangeOf(rb, def.tcp || { body: bodies.length - 1, point: [0, 0, 0] });
    setDynamics(rb, null, 0);
    return rb;
  }

  // Sets rb.flange (where tools are mounted, z pointing away from the robot) and rb.tcp0 (tool centre point without a tool).
  // Both are { body, point, R } in the frame of the body. They are the same except for imported arms whose
  // tool point lies inside the last link: there the flange is the outer face of the mesh.
  function flangeOf(rb, tcp) {
    const B = rb.bodies, body = tcp.body, p = tcp.point.slice(), last = B[body].owner >= 0 ? rb.dofs[B[body].owner] : -1, T = last >= 0 ? fk(rb, new Array(rb.n).fill(0)) : null;
    let R = Array.isArray(tcp.R) && tcp.R.length === 9 ? tcp.R.slice() : null, out = 0;
    if (last >= 0) {
      const inv = { R: M.T(T[body].R), t: V.mul(M.mv(M.T(T[body].R), T[body].t), -1) }, rel = i => ({ R: M.mul(inv.R, T[i].R), t: App.Tf.apply(inv, T[i].t) }), L = rel(last);
      let z = R ? [R[2], R[5], R[8]] : V.nrm(M.mv(L.R, B[last].joint.axis));
      // extent of the last link (all parts that turn with it) along the axis, seen from the tool point
      let lo = Infinity, hi = -Infinity;
      const far = s => { lo = Infinity; hi = -Infinity; B.forEach((b, i) => { if (b.owner !== B[last].dof) return; const E = rel(i), d = M.mv(M.T(E.R), s), o = V.dot(V.sub(E.t, p), s); (b.visuals || []).forEach(v => { const a = v.pos; for (let k = 0; k < a.length; k += 3) { const x = a[k] * d[0] + a[k + 1] * d[1] + a[k + 2] * d[2] + o; if (x < lo) lo = x; if (x > hi) hi = x; } }); }); };
      if (!R) {
        // outwards: from the axis to the tool point, or else from the axis before, or else to where the mesh is
        const prev = B[last].parent >= 0 && B[B[last].parent].owner >= 0 ? rel(rb.dofs[B[B[last].parent].owner]).t : null;
        let s = V.dot(V.sub(p, L.t), z);
        if (Math.abs(s) < 1e-3 && prev) s = V.dot(V.sub(L.t, prev), z);
        if (Math.abs(s) < 1e-3) { far(z); s = Number.isFinite(lo) ? (lo + hi) / 2 : 1; }
        if (s < 0) z = V.mul(z, -1);
        const x0 = [[1, 0, 0], [0, 1, 0]].find(a => Math.abs(V.dot(a, z)) < 0.9), x = V.nrm(V.sub(x0, V.mul(z, V.dot(x0, z)))), y = V.cross(z, x);
        R = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
      }
      if (rb.source !== 'library') { far(z); if (hi > 0.002) out = hi; }
    }
    R = (R || M.I()).map(x => (Math.abs(x) < 1e-12 ? 0 : x));
    rb.tcp0 = { body, point: p, R };
    rb.flange = { body, point: out ? V.add(p, V.mul([R[2], R[5], R[8]], out)) : p.slice(), R: R.slice() };
    rb.tcp = { body, point: p.slice(), R: R.slice() };
  }

  // Effective mass properties: optional per-dof mass overrides, a payload point mass at the flange (tool centre point
  // without a tool) and further point masses loads = [{ m, p, body }] (tool, held part). rb.dyn.payload is the sum of all of them.
  function setDynamics(rb, massOverride, payload, loads) {
    const m = [], com = [], I = [];
    rb.bodies.forEach((b, i) => {
      let mi = b.mass || 0, ci = (b.com || [0, 0, 0]).slice(), Ii = (b.inertia || [0, 0, 0, 0, 0, 0, 0, 0, 0]).slice();
      if (massOverride && b.dof >= 0 && Number.isFinite(massOverride[b.dof])) {
        const mn = Math.max(0, massOverride[b.dof]);
        if (mi > 1e-9) Ii = Ii.map(x => x * mn / mi);
        else Ii = [1, 0, 0, 0, 1, 0, 0, 0, 1].map(x => x * mn * 5e-4);
        mi = mn;
      }
      m.push(mi); com.push(ci); I.push(Ii);
    });
    let sum = 0;
    for (const l of [{ m: payload, p: rb.tcp0.point, body: rb.tcp0.body }].concat(loads || [])) {
      const k = l.body, mp = Math.max(0, l.m || 0), p = l.p;
      if (!(mp > 0)) continue;
      sum += mp;
      const m0 = m[k], c0 = com[k], mt = m0 + mp;
      const c = V.mul(V.add(V.mul(c0, m0), V.mul(p, mp)), 1 / mt);
      const shift = (mass, r) => { const rr = V.dot(r, r); return [0, 1, 2, 3, 4, 5, 6, 7, 8].map(idx => { const a = (idx / 3) | 0, b = idx % 3; return mass * ((a === b ? rr : 0) - r[a] * r[b]); }); };
      I[k] = M.add(M.add(I[k], shift(m0, V.sub(c0, c))), shift(mp, V.sub(p, c)));
      m[k] = mt; com[k] = c;
    }
    rb.dyn = { m, com, I, payload: sum };
  }

  // world transforms of all bodies
  function fk(rb, q) {
    const B = rb.bodies, T = new Array(B.length);
    for (let i = 0; i < B.length; i++) {
      const b = B[i];
      if (b.parent < 0) { T[i] = { R: M.I(), t: [0, 0, 0] }; continue; }
      const P = T[b.parent], J = b.joint;
      let R = M.mul(P.R, J.R);
      const t = V.add(P.t, M.mv(P.R, J.t));
      if (b.dof >= 0) R = M.mul(R, M.axisAngle(J.axis, q[b.dof]));
      T[i] = { R, t };
    }
    return T;
  }

  // inverse dynamics: tau = M(q) qdd + C(q,qd) qd + g(q)    (world-frame RNEA)
  function rnea(rb, q, qd, qdd, g, tau) {
    const B = rb.bodies, nb = B.length, dyn = rb.dyn;
    const Rw = new Array(nb), o = new Array(nb), z = new Array(nb), w = new Array(nb), wd = new Array(nb), ao = new Array(nb);
    const f = new Array(nb), nm = new Array(nb);
    for (let i = 0; i < nb; i++) {
      const b = B[i];
      if (b.parent < 0) {
        Rw[i] = M.I(); o[i] = [0, 0, 0]; z[i] = null; w[i] = [0, 0, 0]; wd[i] = [0, 0, 0]; ao[i] = [0, 0, g];
      } else {
        const p = b.parent, J = b.joint;
        const Rpo = M.mul(Rw[p], J.R);
        o[i] = V.add(o[p], M.mv(Rw[p], J.t));
        const r = V.sub(o[i], o[p]);
        ao[i] = V.add(ao[p], V.add(V.cross(wd[p], r), V.cross(w[p], V.cross(w[p], r))));
        if (b.dof >= 0) {
          const k = b.dof, zi = M.mv(Rpo, J.axis), wz = V.mul(zi, qd[k]);
          Rw[i] = M.mul(Rpo, M.axisAngle(J.axis, q[k]));
          z[i] = zi;
          w[i] = V.add(w[p], wz);
          wd[i] = V.add(V.add(wd[p], V.mul(zi, qdd[k])), V.cross(w[p], wz));
        } else {
          Rw[i] = Rpo; z[i] = null; w[i] = w[p]; wd[i] = wd[p];
        }
      }
      const mi = dyn.m[i];
      const rc = M.mv(Rw[i], dyn.com[i]);
      const ac = V.add(ao[i], V.add(V.cross(wd[i], rc), V.cross(w[i], V.cross(w[i], rc))));
      const F = V.mul(ac, mi);
      const Iw = M.rotateTensor(Rw[i], dyn.I[i]);
      const N = V.add(M.mv(Iw, wd[i]), V.cross(w[i], M.mv(Iw, w[i])));
      f[i] = F;
      nm[i] = V.add(N, V.cross(rc, F));
    }
    for (let i = nb - 1; i > 0; i--) {
      const b = B[i], p = b.parent;
      if (b.dof >= 0) tau[b.dof] = V.dot(z[i], nm[i]);
      f[p] = V.add(f[p], f[i]);
      nm[p] = V.add(nm[p], V.add(nm[i], V.cross(V.sub(o[i], o[p]), f[i])));
    }
    return tau;
  }

  const G = 9.80665;
  function gravity(rb, q) {
    const z = new Array(rb.n).fill(0);
    return rnea(rb, q, z, z, G, new Array(rb.n).fill(0));
  }
  function bias(rb, q, qd, out) { const z = new Array(rb.n).fill(0); return rnea(rb, q, qd, z, G, out || new Array(rb.n).fill(0)); }
  // joint-space inertia matrix from composite rigid bodies (one pass; see massMatrixRnea for the reference method)
  function massMatrix(rb, q) {
    const B = rb.bodies, nb = B.length, n = rb.n, dyn = rb.dyn, T = fk(rb, q), Mm = new Float64Array(n * n);
    const S = rb.scratch && rb.scratch.length === nb * 10 ? rb.scratch : (rb.scratch = new Float64Array(nb * 10)); // m, m c (3), inertia about the world origin (6)
    for (let i = 0; i < nb; i++) {
      const R = T[i].R, t = T[i].t, c = dyn.com[i], I = dyn.I[i], m = dyn.m[i], o = i * 10;
      const x = R[0] * c[0] + R[1] * c[1] + R[2] * c[2] + t[0], y = R[3] * c[0] + R[4] * c[1] + R[5] * c[2] + t[1], z = R[6] * c[0] + R[7] * c[1] + R[8] * c[2] + t[2];
      // R I
      const a0 = R[0] * I[0] + R[1] * I[3] + R[2] * I[6], a1 = R[0] * I[1] + R[1] * I[4] + R[2] * I[7], a2 = R[0] * I[2] + R[1] * I[5] + R[2] * I[8];
      const b0 = R[3] * I[0] + R[4] * I[3] + R[5] * I[6], b1 = R[3] * I[1] + R[4] * I[4] + R[5] * I[7], b2 = R[3] * I[2] + R[4] * I[5] + R[5] * I[8];
      const c0 = R[6] * I[0] + R[7] * I[3] + R[8] * I[6], c1 = R[6] * I[1] + R[7] * I[4] + R[8] * I[7], c2 = R[6] * I[2] + R[7] * I[5] + R[8] * I[8];
      S[o] = m; S[o + 1] = m * x; S[o + 2] = m * y; S[o + 3] = m * z;
      S[o + 4] = a0 * R[0] + a1 * R[1] + a2 * R[2] + m * (y * y + z * z);  // xx
      S[o + 5] = b0 * R[3] + b1 * R[4] + b2 * R[5] + m * (x * x + z * z);  // yy
      S[o + 6] = c0 * R[6] + c1 * R[7] + c2 * R[8] + m * (x * x + y * y);  // zz
      S[o + 7] = a0 * R[3] + a1 * R[4] + a2 * R[5] - m * x * y;            // xy
      S[o + 8] = a0 * R[6] + a1 * R[7] + a2 * R[8] - m * x * z;            // xz
      S[o + 9] = b0 * R[6] + b1 * R[7] + b2 * R[8] - m * y * z;            // yz
    }
    for (let i = nb - 1; i > 0; i--) { const o = i * 10, p = B[i].parent * 10; for (let k = 0; k < 10; k++) S[p + k] += S[o + k]; }
    const ax = new Array(nb);
    for (let k = 0; k < n; k++) { const i = rb.dofs[k]; ax[i] = M.mv(T[i].R, B[i].joint.axis); }
    for (let k = 0; k < n; k++) {
      const i = rb.dofs[k], a = ax[i], p = T[i].t, o = i * 10, m = S[o], hx = S[o + 1], hy = S[o + 2], hz = S[o + 3];
      // unit rotation about the axis: velocity of the world origin v = p x a; momentum f = m v + a x h, l = I a + h x v
      const vx = p[1] * a[2] - p[2] * a[1], vy = p[2] * a[0] - p[0] * a[2], vz = p[0] * a[1] - p[1] * a[0];
      const fx = m * vx + a[1] * hz - a[2] * hy, fy = m * vy + a[2] * hx - a[0] * hz, fz = m * vz + a[0] * hy - a[1] * hx;
      const lx = S[o + 4] * a[0] + S[o + 7] * a[1] + S[o + 8] * a[2] + hy * vz - hz * vy;
      const ly = S[o + 7] * a[0] + S[o + 5] * a[1] + S[o + 9] * a[2] + hz * vx - hx * vz;
      const lz = S[o + 8] * a[0] + S[o + 9] * a[1] + S[o + 6] * a[2] + hx * vy - hy * vx;
      for (let j = i; j >= 0; j = B[j].parent) {
        const d = B[j].dof; if (d < 0) continue;
        const b = ax[j], r = T[j].t;
        const v = b[0] * (lx - (r[1] * fz - r[2] * fy)) + b[1] * (ly - (r[2] * fx - r[0] * fz)) + b[2] * (lz - (r[0] * fy - r[1] * fx));
        Mm[d * n + k] = v; Mm[k * n + d] = v;
      }
    }
    return Mm;
  }
  function massMatrixRnea(rb, q) {
    const n = rb.n, Mm = new Float64Array(n * n), z = new Array(n).fill(0), e = new Array(n).fill(0), col = new Array(n).fill(0);
    for (let j = 0; j < n; j++) {
      e.fill(0); e[j] = 1;
      rnea(rb, q, z, e, 0, col);
      for (let i = 0; i < n; i++) Mm[i * n + j] = col[i];
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { const a = 0.5 * (Mm[i * n + j] + Mm[j * n + i]); Mm[i * n + j] = a; Mm[j * n + i] = a; }
    return Mm;
  }
  // Cholesky factorisation in place (lower), returns false if not positive definite
  function cholesky(A, n) {
    for (let j = 0; j < n; j++) {
      let s = A[j * n + j];
      for (let k = 0; k < j; k++) s -= A[j * n + k] * A[j * n + k];
      if (!(s > 0)) return false;
      const d = Math.sqrt(s);
      A[j * n + j] = d;
      for (let i = j + 1; i < n; i++) {
        let t = A[i * n + j];
        for (let k = 0; k < j; k++) t -= A[i * n + k] * A[j * n + k];
        A[i * n + j] = t / d;
      }
    }
    return true;
  }
  function cholSolve(L, n, b, x) {
    for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i * n + k] * x[k]; x[i] = s / L[i * n + i]; }
    for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k]; x[i] = s / L[i * n + i]; }
    return x;
  }

  // kinetic + potential energy (for verification)
  function energy(rb, q, qd) {
    const T = fk(rb, q), dyn = rb.dyn;
    const Mm = massMatrix(rb, q), n = rb.n;
    let ke = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) ke += 0.5 * qd[i] * Mm[i * n + j] * qd[j];
    let pe = 0;
    T.forEach((Tr, i) => { const c = App.Tf.apply(Tr, dyn.com[i]); pe += dyn.m[i] * G * c[2]; });
    return { ke, pe, total: ke + pe };
  }

  // descendants of body i (including i)
  function subtree(rb, i) {
    const out = [i];
    rb.bodies.forEach((b, k) => { if (k > i) { let p = b.parent; while (p > i) p = rb.bodies[p].parent; if (p === i) out.push(k); } });
    return out;
  }

  App.Robot = { create, setDynamics, fk, rnea, gravity, bias, massMatrix, massMatrixRnea, cholesky, cholSolve, energy, subtree, G };
})();
