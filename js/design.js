// Editable arm geometry: link lengths (mm) and the stretched robot definition that follows from them.
'use strict';
(function () {
  const { V, M } = App;
  const MOVABLE = { revolute: 1, continuous: 1 };
  const MIN_LEN = 1, LO = 0.5, HI = 2, EPS = 1e-6; // mm, factors, mm

  const dofBodies = def => def.bodies.reduce((a, b, i) => { if (b.joint && MOVABLE[b.joint.type]) a.push(i); return a; }, []);

  // Geometry of every link in the frame of its own body: { body, vec (m, own origin -> next origin, null if a fixed body lies between), len (mm) }
  function segments(def) {
    const dofs = dofBodies(def), starts = [0, ...dofs], tcp = def.tcp || { body: def.bodies.length - 1, point: [0, 0, 0] };
    let T = null;
    const pose = () => { if (!T) { const rb = App.Robot.create(def); T = App.Robot.fk(rb, rb.home); } return T; };
    return starts.map((body, i) => {
      const last = i === starts.length - 1;
      let vec = null, len;
      if (last) { if (tcp.body === body) vec = tcp.point; }
      else if (def.bodies[dofs[i]].parent === body) vec = def.bodies[dofs[i]].joint.t;
      if (vec) len = V.len(vec);
      else {
        const P = pose(), end = last ? App.Tf.apply(P[tcp.body], tcp.point) : P[dofs[i]].t;
        len = V.len(V.sub(end, P[body].t));
      }
      return { body, vec, len: len * 1000 };
    });
  }

  // the length that is really used for link i: the entered one when it is usable, otherwise the original
  function effective(seg, want) {
    if (!seg.vec || seg.len < MIN_LEN || want == null || !Number.isFinite(want)) return seg.len;
    return Math.abs(want - seg.len) < EPS ? seg.len : App.clamp(want, seg.len * LO, seg.len * HI);
  }

  function links(def, lengths) {
    const S = segments(def);
    return S.map((s, i) => {
      const b = def.bodies[s.body], last = i === S.length - 1;
      return {
        index: i, sel: i - 1,
        name: i === 0 ? 'Base' : b.name, joint: i === 0 ? null : b.joint.name,
        length: effective(s, lengths && lengths[i]), original: s.len,
        editable: !!s.vec && s.len >= MIN_LEN, min: s.len * LO, max: s.len * HI,
        toward: last ? 'tool point' : `J${i + 1} axis`,
      };
    });
  }

  // E + k d dᵀ
  const stretch = (d, k) => [0, 1, 2, 3, 4, 5, 6, 7, 8].map(x => { const r = (x / 3) | 0, c = x % 3; return (r === c ? 1 : 0) + k * d[r] * d[c]; });

  function mapArray(src, A, normalise) {
    const out = new Float32Array(src.length);
    for (let i = 0; i + 2 < src.length; i += 3) {
      const x = src[i], y = src[i + 1], z = src[i + 2];
      let a = A[0] * x + A[1] * y + A[2] * z, b = A[3] * x + A[4] * y + A[5] * z, c = A[6] * x + A[7] * y + A[8] * z;
      if (normalise) { const l = Math.hypot(a, b, c) || 1; a /= l; b /= l; c /= l; }
      out[i] = a; out[i + 1] = b; out[i + 2] = c;
    }
    return out;
  }

  // inertia about the centre of mass after the affine map A (mass unchanged)
  function mapInertia(I, A) {
    const h = (I[0] + I[4] + I[8]) / 2;
    const S = M.rotateTensor(A, I.map((x, i) => (i % 4 === 0 ? h : 0) - x)); // A Σ Aᵀ
    const tr = S[0] + S[4] + S[8];
    return S.map((x, i) => (i % 4 === 0 ? tr : 0) - x);
  }

  function apply(def, lengths) {
    if (!lengths) return def;
    const S = segments(def), dofs = dofBodies(def), maps = new Map();
    let grow = 0;
    S.forEach((s, i) => {
      const L = effective(s, lengths[i]);
      if (Math.abs(L - s.len) < EPS) return;
      const d = V.nrm(s.vec), f = L / s.len;
      maps.set(s.body, { A: stretch(d, f - 1), N: stretch(d, 1 / f - 1) });
      if (i > 0) grow += (L - s.len) / 1000;
    });
    if (!maps.size) return def;

    const bodies = def.bodies.map((b, i) => {
      const own = maps.get(i), par = b.parent >= 0 ? maps.get(b.parent) : null;
      if (!own && !par) return b;
      const o = Object.assign({}, b);
      if (par && b.joint) o.joint = Object.assign({}, b.joint, { t: M.mv(par.A, b.joint.t) });
      if (own) {
        if (b.com) o.com = M.mv(own.A, b.com);
        if (b.inertia) o.inertia = mapInertia(b.inertia, own.A);
        o.visuals = (b.visuals || []).map(v => Object.assign({}, v, { pos: mapArray(v.pos, own.A, false), nrm: mapArray(v.nrm, own.N, true) }));
      }
      return o;
    });
    const out = Object.assign({}, def, { bodies, reach: Math.max(0.01, (def.reach || 1) + grow) });
    if (def.tcp && maps.has(def.tcp.body)) out.tcp = Object.assign({}, def.tcp, { point: M.mv(maps.get(def.tcp.body).A, def.tcp.point) });
    out.markers = (def.markers || []).map(mk => {
      const m = maps.get(mk.body != null ? mk.body : dofs[mk.dof]);
      return m && mk.point ? Object.assign({}, mk, { point: M.mv(m.A, mk.point) }) : mk;
    });
    return out;
  }

  App.Design = { links, apply };
})();
