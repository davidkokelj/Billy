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
      tcp: def.tcp || { body: bodies.length - 1, point: [0, 0, 0] },
      reach: def.reach || 1,
      payloadMax: def.payloadMax || 0,
      markers: def.markers || [],
      joints: dofs.map(i => bodies[i].joint),
      dyn: null,
    };
    setDynamics(rb, null, 0);
    return rb;
  }

  // effective mass properties: optional per-dof mass overrides and a payload point mass at the TCP
  function setDynamics(rb, massOverride, payload) {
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
    const k = rb.tcp.body, mp = Math.max(0, payload || 0);
    if (mp > 0) {
      const p = rb.tcp.point, m0 = m[k], c0 = com[k], mt = m0 + mp;
      const c = V.mul(V.add(V.mul(c0, m0), V.mul(p, mp)), 1 / mt);
      const shift = (mass, r) => { const rr = V.dot(r, r); return [0, 1, 2, 3, 4, 5, 6, 7, 8].map(idx => { const a = (idx / 3) | 0, b = idx % 3; return mass * ((a === b ? rr : 0) - r[a] * r[b]); }); };
      I[k] = M.add(M.add(I[k], shift(m0, V.sub(c0, c))), shift(mp, V.sub(p, c)));
      m[k] = mt; com[k] = c;
    }
    rb.dyn = { m, com, I, payload: mp };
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
  function massMatrix(rb, q) {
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

  App.Robot = { create, setDynamics, fk, rnea, gravity, bias, massMatrix, cholesky, cholSolve, energy, subtree, G };
})();
