// Arm configurations: all joint positions that hold the tool at the same point with the same direction.
// Arms with a spherical wrist (FANUC, KUKA, ABB) and arms with three parallel axes (UR) are solved step by step from their
// geometry, every other 6-axis arm numerically from fixed starting points. The same input always gives the same list.
// Also the section "Configuration" of the Move tab and the dialog of the positions panel. Units: m, rad; UI and lists: degrees.
'use strict';
(function () {
  const { V, M, D, R2D, clamp, esc } = App, K = App.Kin, RB = App.Robot, PI2 = 2 * Math.PI;
  const { dot, cross, add, sub, mul, len } = V, rot = M.axisAngle, mv = M.mv;
  const EXACT = 1e-6, CLOSE = 0.005, TILT = 0.02;  // axes that miss each other by less than CLOSE [m], TILT [rad] still give good starting values
  const SAME = 1e-3;                               // joint angles closer than this are one solution [rad]
  const SEEDS = 700;                               // starting points of the numeric search
  const wrap = x => x - PI2 * Math.round(x / PI2);

  // ---------- geometry of the arm at joint angles 0 ----------
  const models = new WeakMap(); // bodies -> model (planning copies share the bodies, the tool is not part of it)
  // middle of the shortest line between two axes, or null when they are parallel
  function meet(a, o, b, p) {
    const n = cross(a, b), nn = dot(n, n); if (nn < 1e-4) return null;
    const d = sub(p, o), x = add(o, mul(a, dot(cross(d, b), n) / nn)), y = add(p, mul(b, dot(cross(d, a), n) / nn));
    return { p: mul(add(x, y), 0.5), gap: len(sub(x, y)) };
  }
  const perp = a => V.nrm(cross(a, Math.abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]));
  function model(rb) {
    if (models.has(rb.bodies)) return models.get(rb.bodies);
    let C = null;
    if (rb.n === 6 && K.chainMask(rb).every(Boolean)) {
      const T = RB.fk(rb, [0, 0, 0, 0, 0, 0]), a = rb.dofs.map(i => V.nrm(mv(T[i].R, rb.bodies[i].joint.axis))), o = rb.dofs.map(i => T[i].t);
      const par = (i, j) => len(cross(a[i], a[j])), m45 = meet(a[3], o[3], a[4], o[4]), m56 = meet(a[4], o[4], a[5], o[5]);
      C = { a, o, kind: 'G', X: null, W: null, exact: false, kF: 1, kW: 1 };
      if (par(1, 2) < TILT && Math.abs(dot(a[0], a[1])) < TILT && m56) {
        const base = Math.max(par(1, 2), Math.abs(dot(a[0], a[1])));
        const s = m45 ? Math.max(m45.gap, m56.gap, len(sub(m45.p, m56.p))) : Infinity, u = Math.max(par(1, 3), m56.gap);
        // spherical wrist: X = W = wrist centre; three parallel axes: X = crossing of axes 5 and 6, W = a point of axis 4
        if (s <= u) Object.assign(C, { way: 'S', X: m56.p, W: m56.p, kind: s < CLOSE ? 'S' : 'G', exact: Math.max(base, s) < EXACT });
        else if (m45) Object.assign(C, { way: 'U', X: m56.p, W: o[3], kind: u < CLOSE ? 'U' : 'G', exact: Math.max(base, u) < EXACT });
      }
      if (C.kind !== 'G') reference(rb, C);
    }
    models.set(rb.bodies, C);
    return C;
  }

  // ---------- names ----------
  // transform of the first n joints
  function upTo(C, q, n) {
    let R = M.I(), t = [0, 0, 0];
    for (let k = 0; k < n; k++) { const E = rot(C.a[k], q[k]); t = add(t, mv(R, sub(C.o[k], mv(E, C.o[k])))); R = M.mul(R, E); }
    return { R, t };
  }
  // The three values that are zero in the singular positions of the arm: distance of the wrist from the plane through axis 1
  // [m], bend of the elbow [m²], bend of the wrist. Their signs can only change by passing such a position.
  function signs(C, q) {
    const T1 = upTo(C, q, 1), u = mv(T1.R, C.a[1]), o2 = App.Tf.apply(T1, C.o[1]), T3 = upTo(C, q, 3), at = p => App.Tf.apply(T3, p);
    const X = C.kind === 'S' ? at(C.X) : App.Tf.apply(upTo(C, q, 4), C.X), up = C.a[0][2] < -1e-6 ? -1 : 1;
    const f = dot(sub(X, C.o[0]), cross(u, C.a[0]));
    return { f, e: -up * (f < 0 ? -1 : 1) * dot(cross(sub(at(C.W), o2), sub(at(C.o[2]), o2)), u), w: dot(cross(C.a[3], mv(rot(C.a[4], q[4]), C.a[5])), C.a[4]) };
  }
  // The home position shows which side is the front and which way the wrist normally bends.
  function reference(rb, C) {
    const h = signs(C, rb.home), T1 = upTo(C, rb.home, 1), u = mv(T1.R, C.a[1]), fwd = cross(u, C.a[0]);
    const mid = signs(C, rb.joints.map((j, k) => (k ? (Math.max(j.lo, -Math.PI) + Math.min(j.hi, Math.PI)) / 2 : 0))).f, off = dot(sub(App.Tf.apply(T1, C.o[1]), C.o[0]), fwd);
    const f = Math.abs(h.f) > 0.02 ? h.f : Math.abs(off) > 0.005 ? off : Math.abs(mid) > 0.02 ? mid : 1;
    C.kF = f < 0 ? -1 : 1;
    if (Math.abs(h.w) > 0.05) { C.kW = h.w < 0 ? -1 : 1; return; }
    // straight wrist in the home position: down is normal, or forward when the forearm stands upright
    const R4 = upTo(C, rb.home, 4).R, a4 = mv(R4, C.a[3]), a5 = mv(R4, C.a[4]), down = dot(cross(a4, [0, 0, -1]), a5), s = Math.abs(down) > 0.3 ? down : dot(cross(a4, mul(fwd, C.kF)), a5);
    C.kW = s < 0 ? -1 : 1;
  }
  function label(C, q) {
    const s = signs(C, q), F = s.f * C.kF > -1e-7, U = s.e > -1e-9, N = s.w * C.kW > -1e-7;
    return { id: `${F ? 'F' : 'B'}-${U ? 'U' : 'D'}-${N ? 'N' : 'F'}`, text: `${F ? 'Front' : 'Back'}, elbow ${U ? 'up' : 'down'}, wrist ${N ? 'not flipped' : 'flipped'}` };
  }
  const numbered = i => ({ id: 'C' + (i + 1), text: 'Configuration ' + (i + 1) });
  // Name of one position. Empty for arms of other shapes: there the configurations only have numbers within their list.
  function name(rb, q) {
    const C = model(rb);
    return C && C.kind !== 'G' ? label(C, q) : { id: '', text: '' };
  }

  // ---------- closed solution ----------
  // angles t with A cos t + B sin t = c; `any` when every angle fits
  function trig(A, B, c, any, slack) {
    const r = Math.hypot(A, B); if (r < 1e-7) return Math.abs(c) < 1e-6 + slack ? [any] : [];
    const x = c / r; if (Math.abs(x) > 1 + 1e-6 + slack) return [];
    const m = Math.atan2(B, A), d = Math.acos(clamp(x, -1, 1));
    return d < 1e-8 || Math.PI - d < 1e-8 ? [m + d] : [m + d, m - d];
  }
  // angle about axis a that turns x to y; `any` when one of them lies on the axis
  function turn(a, x, y, any) {
    const p = sub(x, mul(a, dot(a, x))), r = sub(y, mul(a, dot(a, y)));
    return len(p) < 1e-7 || len(r) < 1e-7 ? any : Math.atan2(dot(a, cross(p, r)), dot(p, r));
  }
  // G: motion of the last link from joint angles 0 to the target; near: chosen where the target leaves an axis free
  function closed(C, G, near) {
    const { a, o, X, W } = C, u = a[1], out = [], slack = C.exact ? 0 : 0.05, flat = v => sub(v, mul(u, dot(u, v)));
    const v = sub(App.Tf.apply(G, X), o[0]), av = dot(a[0], v), U = C.way === 'U';
    // joints 2 and 3 turn about parallel axes: P is where W has to be
    const arm = (P, fn) => {
      const w = flat(sub(W, o[2])), b = flat(sub(o[2], o[1])), d = flat(sub(P, o[1]));
      for (const q3 of trig(dot(b, w), dot(b, cross(a[2], w)), (dot(d, d) - dot(b, b) - dot(w, w)) / 2, near[2], slack * 0.1)) {
        const q2 = turn(u, add(b, mv(rot(a[2], q3), w)), d, near[1]);
        fn(q2, q3, M.mul(rot(u, q2), rot(a[2], q3)));
      }
    };
    // q5 from the angle between axis 6 and the axis c
    const bend = (c, y) => trig(dot(c, a[5]) - dot(c, a[4]) * dot(a[4], a[5]), dot(c, cross(a[4], a[5])), y - dot(c, a[4]) * dot(a[4], a[5]), near[4], slack);
    for (const q1 of trig(dot(u, v) - dot(u, a[0]) * av, -dot(u, cross(a[0], v)), dot(u, sub(X, o[0])) - dot(u, a[0]) * av, near[0], slack * 0.1)) {
      const Rt = rot(a[0], -q1), Q = M.mul(Rt, G.R), back = p => add(o[0], mv(Rt, sub(p, o[0])));
      if (!U) {
        arm(back(add(o[0], v)), (q2, q3, R23) => {
          const Q4 = M.mul(M.T(R23), Q), z = mv(Q4, a[5]);
          for (const q5 of bend(a[3], dot(a[3], z))) {
            const R5 = rot(a[4], q5), q4 = turn(a[3], mv(R5, a[5]), z, near[3]), x = perp(a[5]);
            out.push([q1, q2, q3, q4, q5, turn(a[5], x, mv(M.T(M.mul(rot(a[3], q4), R5)), mv(Q4, x)), 0)]);
          }
        });
      } else {
        for (const q5 of bend(u, dot(u, mv(Q, a[5])))) {
          const R5 = rot(a[4], q5), q6 = turn(a[5], mv(M.T(Q), u), mv(M.T(R5), u), near[5]), R6 = rot(a[5], q6), R234 = M.mul(Q, M.T(M.mul(R5, R6)));
          const p5 = add(o[4], mv(M.T(R5), sub(W, o[4]))), p6 = add(o[5], mv(M.T(R6), sub(p5, o[5]))), x = perp(a[3]);
          arm(back(App.Tf.apply(G, p6)), (q2, q3, R23) => out.push([q1, q2, q3, turn(a[3], x, mv(M.T(R23), mv(R234, x)), 0), q5, q6]));
        }
      }
    }
    return out;
  }

  // ---------- numeric solution ----------
  const J = new Float64Array(36), A = new Float64Array(36), Y = new Float64Array(6), Rk = new Float64Array(9), Z = new Float64Array(18), P = new Float64Array(18), err = { e: new Float64Array(6), P: 0, R: 0 };
  // error of joint angles q against the target G, seen at the point c; fills J (rows: position, direction · L).
  // Written out without small arrays, because a search takes several thousand steps.
  function errorAt(C, G, c, L, q) {
    const R = Rk, g = G.R, e = err.e; let tx = 0, ty = 0, tz = 0;
    R[0] = R[4] = R[8] = 1; R[1] = R[2] = R[3] = R[5] = R[6] = R[7] = 0;
    for (let k = 0; k < 6; k++) {
      const a = C.a[k], o = C.o[k], x = a[0], y = a[1], z = a[2], cs = Math.cos(q[k]), sn = Math.sin(q[k]), v = 1 - cs, i = k * 3;
      for (let r = 0; r < 3; r++) Z[i + r] = R[r * 3] * x + R[r * 3 + 1] * y + R[r * 3 + 2] * z;
      P[i] = R[0] * o[0] + R[1] * o[1] + R[2] * o[2] + tx; P[i + 1] = R[3] * o[0] + R[4] * o[1] + R[5] * o[2] + ty; P[i + 2] = R[6] * o[0] + R[7] * o[1] + R[8] * o[2] + tz;
      const e0 = cs + x * x * v, e1 = x * y * v - z * sn, e2 = x * z * v + y * sn, e3 = y * x * v + z * sn, e4 = cs + y * y * v, e5 = y * z * v - x * sn, e6 = z * x * v - y * sn, e7 = z * y * v + x * sn, e8 = cs + z * z * v;
      for (let r = 0; r < 9; r += 3) { const m = R[r], n = R[r + 1], w = R[r + 2]; R[r] = m * e0 + n * e3 + w * e6; R[r + 1] = m * e1 + n * e4 + w * e7; R[r + 2] = m * e2 + n * e5 + w * e8; }
      tx = P[i] - R[0] * o[0] - R[1] * o[1] - R[2] * o[2]; ty = P[i + 1] - R[3] * o[0] - R[4] * o[1] - R[5] * o[2]; tz = P[i + 2] - R[6] * o[0] - R[7] * o[1] - R[8] * o[2];
    }
    const X = R[0] * c[0] + R[1] * c[1] + R[2] * c[2] + tx, W = R[3] * c[0] + R[4] * c[1] + R[5] * c[2] + ty, V3 = R[6] * c[0] + R[7] * c[1] + R[8] * c[2] + tz;
    e[0] = g[0] * c[0] + g[1] * c[1] + g[2] * c[2] + G.t[0] - X; e[1] = g[3] * c[0] + g[4] * c[1] + g[5] * c[2] + G.t[1] - W; e[2] = g[6] * c[0] + g[7] * c[1] + g[8] * c[2] + G.t[2] - V3;
    let rx = 0, ry = 0, rz = 0, tr = 0;
    for (let i = 0; i < 3; i++) { const a = R[i], b = R[3 + i], d = R[6 + i], u = g[i], v = g[3 + i], w = g[6 + i]; rx += b * w - d * v; ry += d * u - a * w; rz += a * v - b * u; tr += a * u + b * v + d * w; }
    rx /= 2; ry /= 2; rz /= 2; e[3] = rx * L; e[4] = ry * L; e[5] = rz * L;
    for (let k = 0; k < 6; k++) {
      const i = k * 3, a = Z[i], b = Z[i + 1], d = Z[i + 2], x = X - P[i], y = W - P[i + 1], z = V3 - P[i + 2];
      J[k] = b * z - d * y; J[6 + k] = d * x - a * z; J[12 + k] = a * y - b * x; J[18 + k] = a * L; J[24 + k] = b * L; J[30 + k] = d * L;
    }
    const s = Math.hypot(rx, ry, rz);
    err.P = Math.hypot(e[0], e[1], e[2]); err.R = tr < 0 ? Math.max(1, s) : s; // s is also zero for a turn by 180°
    return err;
  }
  // J Jᵀ + l I, factorised in A
  function normal(l) {
    for (let i = 0; i < 6; i++) for (let j = 0; j <= i; j++) { let s = i === j ? l : 0; for (let k = 0; k < 6; k++) s += J[i * 6 + k] * J[j * 6 + k]; A[i * 6 + j] = s; }
    return RB.cholesky(A, 6);
  }
  function refine(C, G, c, L, q, steps) {
    q = q.slice();
    for (let i = 0; i <= steps; i++) {
      const r = errorAt(C, G, c, L, q), s = r.P * r.P + r.R * r.R * L * L;
      if (r.P < 1e-9 && r.R < 1e-9) return q;
      if (i === steps) return r.P < 1e-6 && r.R < 1e-6 ? q : null;
      if (!normal(1e-3 * s + 1e-14)) return null;
      RB.cholSolve(A, 6, r.e, Y);
      const d = [0, 0, 0, 0, 0, 0]; let m = 0;
      for (let k = 0; k < 6; k++) { for (let j = 0; j < 6; j++) d[k] += J[j * 6 + k] * Y[j]; m = Math.max(m, Math.abs(d[k])); }
      const f = m > 0.7 ? 0.7 / m : 1; for (let k = 0; k < 6; k++) q[k] += d[k] * f;
    }
    return null;
  }
  // evenly spread points of the joint space (Halton series)
  let spread = null;
  function seeds() {
    if (spread) return spread;
    spread = [];
    for (let i = 1; i <= SEEDS; i++) spread.push([2, 3, 5, 7, 11, 13].map(b => { let f = 1, r = 0, n = i; while (n) { f /= b; r += f * (n % b); n = Math.floor(n / b); } return (r * 2 - 1) * Math.PI; }));
    return spread;
  }

  // ---------- all solutions ----------
  const apart = (p, q) => { let m = 0; for (let k = 0; k < 6; k++) m = Math.max(m, Math.abs(wrap(p[k] - q[k]))); return m; };
  // solutions without regard to limits, angles as they come: [{ q, id, text }]
  function all(rb, C, pose, near) {
    const T0 = K.tcp(rb, [0, 0, 0, 0, 0, 0]), R = M.mul(pose.R, M.T(T0.R)), G = { R, t: sub(pose.p, mv(R, T0.p)) }, L = Math.max(0.1, (rb.reach || 1) / 3), c = T0.p, out = [];
    const keep = q => { const x = q && out.find(p => apart(p, q) < SAME); if (q && !x) out.push(q); };
    const here = errorAt(C, G, c, L, near); if (here.P < 1e-5 && here.R < 1e-5) out.push(Array.from(near)); // the starting position itself comes first
    if (C.way) for (const q of closed(C, G, near)) keep(refine(C, G, c, L, q, C.exact ? 8 : 30));
    if (C.kind === 'G') {
      for (const q of seeds()) keep(refine(C, G, c, L, q, 22));
      // where an axis is free there are endless solutions: one is enough
      let free = false;
      const list = out.filter(q => { errorAt(C, G, c, L, q); let d = 1; if (normal(1e-18)) for (let i = 0; i < 6; i++) d *= A[i * 7] / L; else d = 0; if (d > 1e-6) return true; if (free) return false; return (free = true); });
      const key = q => q.map(x => { const w = wrap(x); return w < -Math.PI + SAME ? w + PI2 : w; }), order = list.map(q => ({ q, k: key(q) })).sort((x, y) => { for (const i of [0, 2, 1, 4, 3, 5]) if (Math.abs(x.k[i] - y.k[i]) > 0.05) return x.k[i] - y.k[i]; return 0; });
      return order.map((x, i) => Object.assign({ q: x.q }, numbered(i)));
    }
    const n = {};
    return out.map(q => { const l = label(C, q), i = (n[l.id] = (n[l.id] || 0) + 1); return i > 1 ? { q, id: `${l.id}-${i}`, text: `${l.text} (${i})` } : { q, id: l.id, text: l.text }; });
  }
  // the turn of every axis that lies inside the limits and next to `near`; soft limits are preferred; null when there is none
  function place(q, near, lo, hi, slo, shi) {
    const out = [];
    for (let k = 0; k < q.length; k++) {
      const pick = (a, b) => { let r = null; for (let i = Math.ceil((a - 1e-6 - q[k]) / PI2); i <= Math.floor((b + 1e-6 - q[k]) / PI2); i++) { const x = q[k] + i * PI2; if (r === null || Math.abs(x - near[k]) < Math.abs(r - near[k])) r = x; } return r; };
      let x = pick(slo[k], shi[k]); if (x === null) x = pick(lo[k], hi[k]);
      if (x === null) return null;
      out.push(clamp(x, lo[k], hi[k]));
    }
    return out;
  }
  const way = (a, b) => a.reduce((s, x, k) => s + Math.abs(x - b[k]), 0);
  // one axis turned by whole revolutions, as far as the limits allow
  function turns(s, lo, hi) {
    const out = [];
    s.q.forEach((x, k) => { for (const i of [-1, 1, -2, 2]) { const v = x + i * PI2; if (v < lo[k] - 1e-6 || v > hi[k] + 1e-6) continue; const q = s.q.slice(), t = `J${k + 1} ${i > 0 ? '+' : '−'}${Math.abs(i) * 360}°`; q[k] = v; out.push({ q, id: `${s.id}+J${k + 1}${i > 0 ? '+' : '-'}${Math.abs(i) * 360}`, text: `${s.text}, ${t}`, turn: t }); } });
    return out;
  }
  // opt: lo, hi limits (default: those of the joints); slo, shi preferred limits; turns: add whole turns of the nearest solution
  function solve(rb, pose, near, opt = {}) {
    const C = model(rb), j = rb.joints, lo = opt.lo || j.map(x => x.lo), hi = opt.hi || j.map(x => x.hi), n = Array.from(near);
    if (!C || !pose || !n.every(Number.isFinite) || !pose.p.every(Number.isFinite) || !pose.R.every(Number.isFinite)) return [];
    const out = [];
    for (const s of all(rb, C, pose, n)) {
      const q = apart(s.q, n) < 1e-5 && way(s.q, n) < 1e-4 ? n.slice() : place(s.q, n, lo, hi, opt.slo || lo, opt.shi || hi);
      if (q) out.push(Object.assign(s, { q, d: way(q, n) }));
    }
    out.sort((a, b) => a.d - b.d).forEach(s => { delete s.d; });
    return opt.turns && out.length ? out.concat(turns(out[0], lo, hi)) : out;
  }

  // ---------- which of them can be used ----------
  const deg = x => App.fmt(x, 1).replace('-', '−') + '°';
  // Straight way in the joint space, all axes together (p, q in degrees).
  function line(col, p, q, lim) {
    const m = Math.ceil(p.reduce((a, x, k) => Math.max(a, Math.abs(x - q[k])), 0) / 5);
    for (let i = 1; i <= m; i++) if (col.hit(p.map((x, k) => (x + (q[k] - x) * i / m) * D), lim)) return false;
    return true;
  }
  // The same posture with one axis a whole turn further, nearest to q0 first. An arm with long axis ranges (UR) can often go
  // one way round only: the other way the wrist folds against the forearm.
  function others(sim, q, q0) {
    const out = [];
    q.forEach((x, k) => { for (const d of [-360, 360]) { const c = sim.cfg[k]; if (x + d >= c.minDeg - 1e-6 && x + d <= c.maxDeg + 1e-6) { const p = q.slice(); p[k] = clamp(x + d, c.minDeg, c.maxDeg); out.push(p); } } });
    return out.sort((a, b) => way(a, q0) - way(b, q0));
  }
  // sim: the simulation or a planning copy (sim.planner()); opt.turns adds whole turns of single axes to the present solution
  function list(sim, qDeg, opt) {
    const was = sim.quiet; sim.quiet = true; // a question, not a motion: no warning colours
    try { return entries(sim, qDeg, opt); } finally { sim.quiet = was; }
  }
  function entries(sim, qDeg, opt = {}) {
    const rb = sim.rb, col = sim.col, q0 = Array.from(qDeg, Number), near = q0.map(x => x * D), rad = k => sim.cfg.map(c => c[k] * D);
    if (q0.length !== rb.n || !q0.every(Number.isFinite)) return [];
    const slo = rad('minDeg'), shi = rad('maxDeg');
    let sols = solve(rb, K.tcp(rb, near), near, { slo, shi, turns: !!opt.turns });
    if (!sols.length) sols = [Object.assign({ q: near }, numbered(0))]; // not a 6-axis chain: only the position itself
    const lim = col.limits(near, App.Collide.PLAN), from = lim.slice(), n = rb.n; from.pairs = lim.pairs;
    // The last link and the tool are in the same place in every configuration: they keep the clearance they have now.
    col.pairs.forEach((p, i) => { const same = (p.a === 'tool' || p.a === 'held' || p.a === n - 1) && (p.o || p.b === null); if (!same) lim[i] = p.m + App.Collide.PLAN * (p.e != null ? p.e : p.m === App.Collide.MARGIN ? 1 : 0); else if (lim[i] < 0) lim[i] = p.m; });
    return sols.map(s => {
      const current = s.q.every((x, k) => Math.abs(x - near[k]) < 1e-4); let q = current ? q0.slice() : s.q.map(x => Math.round(x * R2D * 1e6) / 1e6);
      const k = q.findIndex((x, i) => x < sim.cfg[i].minDeg - 1e-4 || x > sim.cfg[i].maxDeg + 1e-4);
      let why = '';
      if (k >= 0) why = `J${k + 1} at ${deg(q[k])} is outside its soft limits (${deg(sim.cfg[k].minDeg)} to ${deg(sim.cfg[k].maxDeg)})`;
      else { const p = current ? col.contact(near) : col.hit(s.q, lim); if (p) why = col.text(p); }
      if (k < 0) q.forEach((x, i) => { q[i] = clamp(x, Math.min(x, sim.cfg[i].maxDeg), Math.max(x, sim.cfg[i].minDeg)); });
      if (!why && !current && !s.turn) {
        const alt = others(sim, q, q0);
        if (alt.length && !line(col, q0, q, from)) { const p = alt.find(x => line(col, q0, x, from)); if (p) q = p; }
      }
      const r = { q, id: s.id, text: s.text, current, free: !why, why };
      if (s.turn) r.turn = s.turn;
      return r;
    });
  }

  // ==================== moving ====================
  const st = () => App.state || {}, theSim = () => st().sim || null;
  const ui = { el: null, list: [], key: '', at: 0, turns: false, msg: '', bad: false, job: null, busy: false, seq: 0, ghost: null, painted: '' };
  const pause = () => new Promise(r => setTimeout(r, 0));
  const refs = s => s.ax.map(a => a.ref);
  const still = s => s.ax.every((a, k) => (a.mode === 'MAN' || (a.refv === 0 && Math.abs(a.ref - a.target) < 1e-9)) && Math.abs(s.qd[k]) * R2D < 0.2);
  const inside = (s, q) => q.map((x, k) => clamp(x, s.cfg[k].minDeg, s.cfg[k].maxDeg));
  const lower = t => (/^J\d/.test(t) ? t : t[0].toLowerCase() + t.slice(1));
  // why the arm can't be moved now, or ''
  function blocked(s) {
    if (s.estop) return 'Release the E-STOP to move the arm.';
    if (s.jog) return 'The arm is being moved.';
    const c = App.Control, b = (c && c.blocked && c.blocked(s)) || (s.ext ? 'The program controls the axes.' : s.tune ? 'Auto-tune is running.' : s.ax.some(a => a.step) ? 'A controller test is running.' : '');
    if (b) return b;
    const m = s.ax.findIndex(a => a.mode !== 'AUTO');
    return m >= 0 ? `J${m + 1} is in MANUAL mode. Switch it to AUTO first.` : s.running && !still(s) ? 'The arm is moving.' : '';
  }
  // reason why a move of all axes from any position isn't free, or null
  function check(s, from, to) { const w = s.wayTo(from, null, to); return w ? (w.pair ? s.col.text(w.pair) : 'The move takes too long') : null; }
  // the same position with the tool 100 mm higher, or drawn back along its axis
  function raised(s, q) {
    const c = K.tcp(s.rb, q.map(x => x * D)), lo = s.cfg.map(x => x.minDeg * D), hi = s.cfg.map(x => x.maxDeg * D);
    for (const v of [[0, 0, 0.1], mul([c.R[2], c.R[5], c.R[8]], -0.1)]) {
      const r = K.ik(s.rb, { p: add(c.p, v), R: c.R }, q.map(x => x * D), { lo, hi, maxIter: 60 });
      if (r.ok && r.q.every((x, k) => Math.abs(x * R2D - q[k]) < 90)) return inside(s, r.q.map(x => x * R2D));
    }
    return null;
  }
  // free way from a to one of the goals (the same posture, axes turned differently): { legs: [positions], over } or { why };
  // in portions, stops when alive() is false
  async function route(s, a, goals, alive) {
    let why = '';
    for (const b of goals) { const w = check(s, a, b); if (!w) return { legs: [b], over: '' }; why = why || w; await pause(); if (!alive()) return { why, gone: true }; }
    const H = inside(s, s.rb.home.map(x => x * R2D)), Ha = H.map((x, k) => (k ? x : a[0])), Ra = raised(s, a), known = new Map();
    const free = async (p, q) => { const key = p.concat(q).map(x => x.toFixed(3)).join(); if (!known.has(key)) { await pause(); known.set(key, alive() && !check(s, p, q)); } return known.get(key); };
    for (const b of goals.slice(0, 3)) {
      const P = { H, Ha, Ra, Hb: H.map((x, k) => (k ? x : b[0])), Rb: raised(s, b) };
      for (const w of [['Ra'], ['Rb'], ['Ra', 'Rb'], ['Ha'], ['Hb'], ['H'], ['Ha', 'Hb'], ['Ra', 'Ha', 'Hb'], ['Ha', 'Hb', 'Rb'], ['Ra', 'Ha', 'Hb', 'Rb']]) {
        if (w.some(x => !P[x])) continue;
        const path = [a, ...w.map(x => P[x]), b]; let ok = true;
        for (let i = 1; ok && i < path.length; i++) ok = await free(path[i - 1], path[i]);
        if (!alive()) return { why, gone: true };
        if (ok) return { legs: path.slice(1), why, over: w.some(x => x[0] === 'H') ? 'the home position' : 'a raised position' };
      }
    }
    return { why, gone: !alive() };
  }
  function say(t, bad) { ui.msg = t || ''; ui.bad = !!bad; paint(); }
  // moves the arm to an entry of the list; error text or null
  async function go(x) {
    const s = theSim(); if (!s || !x) return 'No simulation is open.';
    if (ui.busy || ui.job) return 'The arm is moving.';
    let e = blocked(s); if (e) { say(e, true); return e; }
    const from = refs(s), rev = s.world ? s.world.rev : 0, same = () => theSim() === s && !blocked(s) && (s.world ? s.world.rev : 0) === rev && refs(s).every((v, k) => Math.abs(v - from[k]) < 1e-6);
    ui.busy = true; ghost(null); say('Looking for a free way…');
    let r; try { r = await route(s, from, x.turn ? [x.q] : [x.q, ...others(s, x.q, from)], same); } catch (err) { console.error(err); r = { why: err.message }; } finally { ui.busy = false; }
    if (!r.legs && !r.gone) { const w = s.wayTo(from, null, x.q); if (w && w.pair) s.refused(w.pair, w.q); }
    if (!r.legs) e = r.gone ? 'The arm or the workstation changed meanwhile. Try again.' : `Not possible: ${lower(r.why)} on the way, and no free detour was found. Move the arm to another place first.`;
    else if (!same()) e = blocked(s) || 'The arm or the workstation changed meanwhile. Try again.';
    else e = (App.Control && App.Control.ensureRunning ? App.Control.ensureRunning() : s.start()) || s.moveTo(r.legs[0].slice());
    if (e) { say(e, true); return e; }
    ui.job = { s, legs: r.legs, i: 0 };
    s.log('EVENT', -1, `Configuration: ${x.text}${r.over ? ` (over ${r.over})` : ''}`);
    say(r.over ? `Direct way blocked (${lower(r.why)}). Moving over ${r.over}.` : `Moving to: ${lower(x.text)}`);
    return null;
  }
  function stop() { const j = ui.job; if (!j) return; ui.job = null; if (j.s === theSim() && j.s.running && !blockedByOther(j)) j.s.halt('stopped by hand'); say('Stopped.'); }
  const blockedByOther = j => j.s.estop || j.s.jog || j.s.ext || (App.Control && App.Control.runner && App.Control.runner.active());
  // next part of a way with several parts
  function follow() {
    const j = ui.job; if (!j) return;
    const s = j.s, leg = j.legs[j.i];
    if (s !== theSim()) { ui.job = null; ui.msg = ''; return; }
    if (!s.running || blockedByOther(j) || s.ax.some((a, k) => a.mode !== 'AUTO' || Math.abs(a.target - leg[k]) > 1e-6)) { ui.job = null; say('The motion was interrupted.', true); return; }
    if (!still(s)) return;
    if (++j.i >= j.legs.length) { ui.job = null; say(''); return; }
    const e = s.moveTo(j.legs[j.i].slice());
    if (e) { ui.job = null; say(e, true); }
  }

  // ==================== section of the Move tab ====================
  function ghost(q) {
    const v = st().viewer; if (!v || !v.setGhost || ui.ghost === q) return;
    ui.ghost = q; try { v.setGhost(q ? q.map(x => x * D) : null); } catch (e) { console.error(e); }
  }
  const visible = () => !!(ui.el && ui.el.clientWidth);
  // changes of the workstation (for example parts on a conveyor) are taken over once per second only
  function update() {
    const s = theSim(); if (!s || !visible() || ui.busy || ui.job || (s.running && !still(s))) return;
    const w = s.world, now = performance.now(), key = JSON.stringify([refs(s).map(x => +x.toFixed(4)), s.cfg.map(c => [c.minDeg, c.maxDeg]), w ? [w.toolNo, w.rev, w.opening, w.tool && w.tool.tcp] : 0, ui.turns]), all = key + (w ? '|' + w.version : '');
    if (s === ui.sim && (all === ui.all || (key === ui.key && now - ui.at < 1000))) return;
    if (key !== ui.key || s !== ui.sim) ui.msg = '';
    Object.assign(ui, { sim: s, key, all, at: now });
    try { ui.list = list(s, refs(s), { turns: ui.turns }); } catch (e) { console.error(e); ui.list = []; }
    rows();
  }
  const ordered = l => l.filter(x => !x.turn && (x.free || x.current)).concat(l.filter(x => !x.turn && !x.free && !x.current), l.filter(x => x.turn));
  function hasTurns(s) { const q = refs(s); return q.some((x, k) => x + 360 <= s.cfg[k].maxDeg + 1e-4 || x - 360 >= s.cfg[k].minDeg - 1e-4); }
  function rows() {
    const box = ui.el.querySelector('.cf-list'), s = theSim(), l = (ui.shown = ordered(ui.list)), n = l.filter(x => !x.turn).length;
    const html = l.map((x, i) => `<div class="cf-row${x.current ? ' on' : ''}${x.free ? '' : ' no'}" role="listitem" data-i="${i}"><i class="cf-dot"></i>
      <span class="cf-t">${x.turn ? `Same, ${esc(x.turn)}` : esc(x.text)}${x.why ? `<small>${esc(x.why)}</small>` : ''}</span>${x.current ? '<span class="cf-cur">Present</span>' : x.free ? `<button class="sm" aria-label="Move to: ${esc(x.turn ? 'Same, ' + x.turn : x.text)}">Move</button>` : '<span class="cf-cur">Not available</span>'}</div>`).join('')
      + (n === 1 && l.length === 1 ? '<div class="cf-note">This tool position can be reached in this way only.</div>' : '');
    if (box._h !== html) { const f = box.contains(document.activeElement) ? document.activeElement.closest('.cf-row').dataset.i : null; ghost(null); box._h = html; box.innerHTML = html; if (f != null) { const b = box.querySelector(`[data-i="${f}"] button`) || box.querySelector('button'); if (b) b.focus(); } }
    const t = ui.el.querySelector('.cf-turns'); t.hidden = !s || !(ui.turns || hasTurns(s)); t.textContent = ui.turns ? 'Hide whole turns' : 'Show whole turns';
    ui.painted = ''; paint();
  }
  function paint() {
    if (!visible()) return;
    const s = theSim(), moving = !!ui.job || ui.busy, b = !s ? '' : moving ? '' : blocked(s), text = moving ? ui.msg : b || ui.msg, key = [text, moving, !!ui.job, !!b, ui.bad, !!s].join('|');
    if (ui.painted === key) return;
    ui.painted = key;
    const $ = c => ui.el.querySelector(c);
    ui.el.classList.toggle('cf-off', !s);
    $('.cf-list').classList.toggle('cf-wait', moving || !!b);
    ui.el.querySelectorAll('.cf-list button').forEach(x => { x.disabled = moving || !!b; x.title = moving ? 'The arm is moving.' : b || 'Move the arm to this configuration; the tool returns to the same point'; });
    $('.cf-turns').disabled = moving || !!b;
    $('.cf-msgT').textContent = text; $('.cf-msg').hidden = !text; $('.cf-msg').classList.toggle('warn', !moving && !!text && (!!b || ui.bad));
    $('.cf-stop').hidden = !ui.job;
  }
  function live() {
    follow();
    if (!ui.el) return;
    if (!visible()) { ghost(null); return; }
    update(); paint();
  }
  function build(el) {
    if (!el) return;
    ui.el = el; ui.key = ui.all = ui.painted = '';
    el.classList.add('cf-root');
    el.innerHTML = `<div class="cf-msg" hidden><span class="cf-msgT" role="status"></span><button class="sm cf-stop" title="Stop this motion (Esc)" hidden>Stop</button></div>
      <div class="cf-list" role="list" aria-label="Configurations for this tool position"></div>
      <button class="sm cf-turns" title="Positions with one axis turned by 360°, for example to unwind a cable" hidden>Show whole turns</button>`;
    const box = el.querySelector('.cf-list'), of = e => { const r = e.target.closest('.cf-row'); return r ? ui.shown[+r.dataset.i] : null; }, show = e => { const x = of(e); ghost(x && !x.current && !ui.job && !ui.busy && theSim() && still(theSim()) ? x.q : null); };
    box.addEventListener('click', e => { const b = e.target.closest('button'), x = of(e); if (b && !b.disabled && x) go(x); });
    box.addEventListener('pointerover', show); box.addEventListener('focusin', show);
    box.addEventListener('pointerleave', () => ghost(null)); box.addEventListener('focusout', () => ghost(null));
    el.querySelector('.cf-turns').addEventListener('click', () => { ui.turns = !ui.turns; update(); });
    el.querySelector('.cf-stop').addEventListener('click', stop);
    el.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.job) { e.preventDefault(); e.stopPropagation(); stop(); } });
    live();
  }
  if (App.on) {
    App.on('live', live);
    App.on('robot', () => { ghost(null); Object.assign(ui, { list: [], shown: [], key: '', all: '', sim: null, job: null, msg: '', turns: false }); if (ui.el) { const b = ui.el.querySelector('.cf-list'); b._h = ''; b.innerHTML = ''; ui.painted = ''; } live(); });
    ['tool', 'cell', 'config'].forEach(n => App.on(n, () => { ui.key = ui.all = ''; live(); }));
  }

  // ==================== dialog ====================
  // list: entries of App.Config.list; → joint angles [deg] of the chosen one, or null
  async function pick(entries, title) {
    const l = ordered(Array.isArray(entries) ? entries.filter(x => x && Array.isArray(x.q)) : []), start = l.findIndex(x => x.current); let sel = start;
    if (!l.some(x => x.free && !x.current)) {
      const rest = l.filter(x => !x.current);
      await App.Auth.modal(title || 'Configuration', `<p>${rest.length ? 'No other configuration can be used for this position.' : 'This tool position can be reached in this way only.'}</p>${rest.length ? `<ul>${rest.map(x => `<li>${esc(x.text)}: ${esc(lower(x.why || 'not free'))}</li>`).join('')}</ul>` : ''}`, [{ label: 'Close', value: null, pri: true }]);
      return null;
    }
    const html = `<p>The tool stays at the same point; only the arm is placed differently.</p><div class="cf-pick" role="radiogroup" aria-label="Configurations">${l.map((x, i) => `<label class="cf-row${x.free || x.current ? '' : ' no'}"><input type="radio" name="cf-pick" value="${i}"${i === start ? ' checked' : ''}${x.free || x.current ? '' : ' disabled'}>
      <span class="cf-t">${esc(x.text)}<small>${x.why ? esc(x.why) : `<span class="cf-q">${x.q.map((v, k) => `J${k + 1} ${esc(App.fmt(v, 1).replace('-', '−'))}`).join('  ')}</span>`}</small></span>${x.current ? '<span class="cf-cur">Present</span>' : ''}</label>`).join('')}</div>`;
    const done = App.Auth.modal(title || 'Configuration', html, [{ label: 'Cancel', value: null }, { label: 'Use this configuration', value: true, pri: true, check: () => sel >= 0 && sel !== start }]);
    const box = document.querySelector('#mBody .cf-pick'), ok = document.querySelector('#mBtns button.pri');
    const mark = () => { ok.disabled = sel < 0 || sel === start; ok.title = ok.disabled ? 'Choose another configuration first' : ''; };
    box.addEventListener('change', e => { sel = +e.target.value; mark(); }); mark();
    return (await done) === true && l[sel] ? l[sel].q.slice() : null;
  }

  App.Config = { name, solve, list, build, pick, go, stop, model };
})();
