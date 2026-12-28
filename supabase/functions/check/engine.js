// Made by tools/build-engine.mjs. Do not edit.
/* eslint-disable */
const window = { document: { querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }, addEventListener() {} }, document = window.document, location = undefined;
// ---- core.js
(function () { const App = window.App;
// Core: namespace, math, events, hashing, DOM helpers.
'use strict';
(function () {
  const App = (window.App = window.App || {});
  const D = Math.PI / 180;
  App.D = D;
  App.R2D = 180 / Math.PI;
  App.VERSION = '1.3.0';
  // School task: every task has its own programs, projects, settings and window links, so nothing mixes on a shared computer.
  // u = who works here (first part of the user id): two students at one computer never see each other's work.
  // An id that is not valid must never open the normal library or the student's view, so it gives an error page (js/task.js).
  const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search); // the server has no address
  const id = k => (!q || !q.has(k) ? null : /^[a-z0-9-]{1,60}$/.test(q.get(k)) ? q.get(k) : '-');
  App.preview = !!(q && q.has('preview'));   // ?preview=<task>: a teacher looks at a task before giving it to a class; nothing is saved or handed in
  App.taskId = id('task') || id('preview') || (q && q.has('review') ? '-' : null);
  App.reviewId = id('review'); // a teacher looks at a handed-in program
  App.taskUser = App.taskId ? id('u') : null;
  App.taskError = [App.taskId, App.reviewId, App.taskUser].includes('-');
  App.scoped = name => (App.taskId ? `${name}-task-${App.taskId}${App.preview ? '-preview' : App.reviewId ? '-review-' + App.reviewId : ''}${App.taskUser ? '-u-' + App.taskUser : ''}` : name);
  App.clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- 3-vectors ----------
  App.V = {
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    len: a => Math.hypot(a[0], a[1], a[2]),
    nrm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  };

  // ---------- 3x3 matrices, row-major arrays of 9 ----------
  App.M = {
    I: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
    mul(A, B) {
      const C = new Array(9);
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
        C[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
      return C;
    },
    mv: (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]],
    T: A => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]],
    add: (A, B) => A.map((x, i) => x + B[i]),
    scale: (A, s) => A.map(x => x * s),
    axisAngle(a, t) {
      const c = Math.cos(t), s = Math.sin(t), C = 1 - c, x = a[0], y = a[1], z = a[2];
      return [c + x * x * C, x * y * C - z * s, x * z * C + y * s,
              y * x * C + z * s, c + y * y * C, y * z * C - x * s,
              z * x * C - y * s, z * y * C + x * s, c + z * z * C];
    },
    // URDF convention: R = Rz(yaw) * Ry(pitch) * Rx(roll)
    rpy(r, p, y) {
      const cr = Math.cos(r), sr = Math.sin(r), cp = Math.cos(p), sp = Math.sin(p), cy = Math.cos(y), sy = Math.sin(y);
      return [cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr,
              sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr,
              -sp, cp * sr, cp * cr];
    },
    // R * A * R^T
    rotateTensor(R, A) { return App.M.mul(App.M.mul(R, A), App.M.T(R)); },
  };

  // ---------- rigid transforms {R, t} ----------
  App.Tf = {
    I: () => ({ R: App.M.I(), t: [0, 0, 0] }),
    make: (R, t) => ({ R, t }),
    compose: (A, B) => ({ R: App.M.mul(A.R, B.R), t: App.V.add(App.M.mv(A.R, B.t), A.t) }),
    apply: (T, p) => App.V.add(App.M.mv(T.R, p), T.t),
  };

  // linear system A x = b (n x n, row major) by Gauss elimination with scaling; null when singular
  App.solve = (A, b, n) => {
    const s = Array.from({ length: n }, (_, i) => Math.sqrt(A[i * n + i])), m = [];
    if (s.some(x => !(x > 0))) return null;
    for (let i = 0; i < n; i++) { m.push([]); for (let j = 0; j < n; j++) m[i].push(A[i * n + j] / (s[i] * s[j])); m[i].push(b[i] / s[i]); }
    for (let c = 0; c < n; c++) {
      let p = c; for (let i = c + 1; i < n; i++) if (Math.abs(m[i][c]) > Math.abs(m[p][c])) p = i;
      if (Math.abs(m[p][c]) < 1e-10) return null;
      [m[c], m[p]] = [m[p], m[c]];
      for (let i = 0; i < n; i++) if (i !== c) { const f = m[i][c] / m[c][c]; for (let j = c; j <= n; j++) m[i][j] -= f * m[c][j]; }
    }
    return m.map((r, i) => r[n] / r[i] / s[i]);
  };

  // ---------- events ----------
  const handlers = {};
  App.on = (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); };
  App.emit = (ev, data) => { (handlers[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(ev, e); } }); };

  // ---------- SHA-256 (constants derived from primes, verified at startup) ----------
  App.sha256 = (() => {
    const primes = [];
    for (let n = 2; primes.length < 64; n++) if (primes.every(p => n % p)) primes.push(n);
    const frac = x => Math.floor((x - Math.floor(x)) * 4294967296) >>> 0;
    const K = primes.map(p => frac(Math.cbrt(p)));
    const H0 = primes.slice(0, 8).map(p => frac(Math.sqrt(p)));
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    return function (msg) {
      const bytes = new TextEncoder().encode(msg);
      const l = bytes.length, nBlocks = (l + 9 + 63) >> 6;
      const w = new Uint32Array(nBlocks * 16);
      for (let i = 0; i < l; i++) w[i >> 2] |= bytes[i] << (24 - (i & 3) * 8);
      w[l >> 2] |= 0x80 << (24 - (l & 3) * 8);
      const bits = l * 8;
      w[nBlocks * 16 - 1] = bits >>> 0;
      w[nBlocks * 16 - 2] = Math.floor(bits / 4294967296);
      const H = H0.slice(), W = new Uint32Array(64);
      for (let b = 0; b < nBlocks; b++) {
        for (let t = 0; t < 16; t++) W[t] = w[b * 16 + t];
        for (let t = 16; t < 64; t++) {
          const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
          const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
          W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
        }
        let a = H[0], bb = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
        for (let t = 0; t < 64; t++) {
          const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
          const ch = (e & f) ^ (~e & g);
          const t1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
          const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
          const maj = (a & bb) ^ (a & c) ^ (bb & c);
          const t2 = (S0 + maj) >>> 0;
          h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
        }
        H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + bb) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
        H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
      }
      return H.map(x => x.toString(16).padStart(8, '0')).join('');
    };
  })();

  // ---------- DOM helpers ----------
  App.$ = (s, r = document) => r.querySelector(s);
  App.$$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  App.esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  App.fmt = (v, d = 1) => { if (!Number.isFinite(v)) return '—'; const t = v.toFixed(d); return Number(t) === 0 ? t.replace('-', '') : t; };
  // zero has no sign, so that a value at rest doesn't flicker between +0.0 and −0.0
  App.fmtSigned = (v, d = 1) => { if (!Number.isFinite(v)) return '—'; const t = Math.abs(v).toFixed(d); return (Number(t) === 0 ? '' : v < 0 ? '−' : '+') + t; };
  App.fmtTime = s => {
    const ms = Math.floor((s % 1) * 10), tot = Math.floor(s);
    const h = Math.floor(tot / 3600), m = Math.floor((tot % 3600) / 60), sec = tot % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${ms}`;
  };

  App.toast = (msg, kind = 'info', ms = 4000) => {
    const box = App.$('#toasts');
    if (!box) { console.log(msg); return; }
    const t = document.createElement('div');
    t.className = 'toast ' + kind;
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
  };

  // Save text to a file: native picker where available, otherwise a download.
  App.saveText = async (name, text, mime, ext) => {
    if (window.showSaveFilePicker) {
      try {
        const h = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase() + ' file', accept: { [mime]: ['.' + ext] } }] });
        const w = await h.createWritable();
        await w.write(text); await w.close();
        return h.name;
      } catch (e) {
        if (e && e.name === 'AbortError') return null;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return name;
  };

  App.pickFiles = ({ accept = '', multiple = false, directory = false } = {}) => new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file';
    if (accept) inp.accept = accept;
    inp.multiple = multiple;
    if (directory) inp.webkitdirectory = true;
    inp.style.display = 'none';
    inp.addEventListener('change', () => { resolve(Array.from(inp.files || [])); inp.remove(); });
    inp.addEventListener('cancel', () => { resolve([]); inp.remove(); });
    document.body.appendChild(inp);
    inp.click();
  });
})();

}).call(window);
// ---- geom.js
(function () { const App = window.App;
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

}).call(window);
// ---- robot.js
(function () { const App = window.App;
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

}).call(window);
// ---- library.js
(function () { const App = window.App;
// Built-in robot library. Geometry and kinematics are approximations based on public data.
'use strict';
(function () {
  const G = App.Geom, D = App.D;
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const { lathe, extrude, circles, rprof } = G;

  const MAT = {
    yel: { a: [0.90, 0.56, 0.00], ks: 0.30, sh: 34 },
    dark: { a: [0.028, 0.030, 0.036], ks: 0.28, sh: 48 },
    base: { a: [0.050, 0.055, 0.064], ks: 0.20, sh: 26 },
    steel: { a: [0.40, 0.42, 0.45], ks: 0.85, sh: 90 },
    white: { a: [0.74, 0.75, 0.76], ks: 0.25, sh: 40 },
    dkgrey: { a: [0.10, 0.105, 0.11], ks: 0.30, sh: 40 },
    orange: { a: [0.92, 0.20, 0.015], ks: 0.30, sh: 34 },
    urgrey: { a: [0.50, 0.52, 0.55], ks: 0.45, sh: 50 },
    urblue: { a: [0.03, 0.17, 0.52], ks: 0.35, sh: 40 },
  };

  const concat = arrs => { const n = arrs.reduce((s, a) => s + a.length, 0), out = new Float32Array(n); let o = 0; arrs.forEach(a => { out.set(a, o); o += a.length; }); return out; };

  // spec units: mm and degrees
  function makeRobot(spec) {
    const S = 0.001;
    const bodies = spec.links.map((L, i) => {
      const parts = [];
      L.build((mat, fn) => { const m = G.newMesh(); fn(m); parts.push({ mat, fm: G.finalize(m, S) }); });
      const byMat = new Map();
      parts.forEach(p => { if (!byMat.has(p.mat)) byMat.set(p.mat, []); byMat.get(p.mat).push(p.fm); });
      const visuals = Array.from(byMat, ([mat, list]) => ({ color: mat.a, ks: mat.ks, sh: mat.sh, pos: concat(list.map(x => x.pos)), nrm: concat(list.map(x => x.nrm)) }));
      const mp = G.massProps(parts.map(p => p.fm.pos));
      const mass = L.mass || 0;
      const J = L.joint;
      return {
        name: L.name, parent: i === 0 ? -1 : i - 1,
        joint: J ? { name: J.name, type: 'revolute', R: App.M.I(), t: J.origin.map(x => x * S), axis: App.V.nrm(J.axis), lo: J.lo * D, hi: J.hi * D, effort: 0, velocity: J.vel * D, damping: 0, friction: 0 } : null,
        mass, com: mp.c, inertia: G.inertiaFrom(mp, mass), visuals,
      };
    });
    return {
      id: spec.id, name: spec.name, maker: spec.maker, source: 'library', description: spec.description,
      bodies, home: spec.home.map(x => x * D),
      tcp: { body: spec.tcp.body, point: spec.tcp.point.map(x => x * S) },
      reach: spec.reach * S, payloadMax: spec.payloadMax,
      markers: (spec.markers || []).map(mk => ({ dof: mk.dof, body: mk.body, point: mk.point ? mk.point.map(x => x * S) : null, R: mk.R ? mk.R * S : null })),
    };
  }

  const SPECS = {};

  SPECS['fanuc-lrmate-200id-4s'] = () => makeRobot({
    id: 'fanuc-lrmate-200id-4s', name: 'FANUC LR Mate 200iD/4S', maker: 'FANUC',
    description: 'Compact 6-axis, 550 mm reach, 4 kg payload (approximate model).',
    reach: 550, payloadMax: 4, home: [0, 0, 0, 0, -90, 0],
    tcp: { body: 6, point: [55, 0, 0] },
    markers: [{ dof: 0, body: 1, point: [0, 0, 165], R: 120 }, { dof: 1, R: 96 }, { dof: 2, R: 82 }, { dof: 3, body: 4, point: [150, 0, 0], R: 64 }, { dof: 4, R: 50 }, { dof: 5, body: 6, point: [55, 0, 0], R: 40 }],
    links: [
      { name: 'base', build: P => {
        P(MAT.base, m => extrude(m, [0, 0, 0], X, Y, Z, circles([[-72, -72, 24], [72, -72, 24], [72, 72, 24], [-72, 72, 24]]), 0, 60, 7));
        P(MAT.dark, m => extrude(m, [0, 0, 0], X, Y, Z, circles([[-112, -28, 5], [-100, -28, 5], [-100, 28, 5], [-112, 28, 5]], 16), 12, 48, 3));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Z, rprof(58, 74, 88, 88, 3)));
      } },
      { name: 'link1', mass: 4.5, joint: { name: 'J1', origin: [0, 0, 0], axis: Z, lo: -170, hi: 170, vel: 450 }, build: P => {
        P(MAT.yel, m => lathe(m, [0, 0, 0], Z, rprof(72, 250, 84, 84, 12)));
        P(MAT.yel, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 205, 80], [50, 330, 74]]), -64, 64, 12));
        P(MAT.dark, m => lathe(m, [50, 0, 330], Y, rprof(62, 126, 48, 48, 6)));
        P(MAT.steel, m => lathe(m, [50, 0, 330], Y, rprof(124, 134, 32, 30, 3), 32));
      } },
      { name: 'link2', mass: 3.5, joint: { name: 'J2', origin: [50, 0, 330], axis: Y, lo: -110, hi: 130, vel: 380 }, build: P => {
        P(MAT.yel, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 0, 68], [0, 260, 56]]), -130, -66, 14));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Y, rprof(-142, -128, 44, 40, 4)));
        P(MAT.dark, m => lathe(m, [0, 0, 260], Y, rprof(-140, -128, 36, 32, 4)));
      } },
      { name: 'link3', mass: 2.5, joint: { name: 'J3', origin: [0, 0, 260], axis: [0, -1, 0], lo: -120, hi: 180, vel: 520 }, build: P => {
        P(MAT.yel, m => lathe(m, [0, 0, 0], Y, rprof(-68, 58, 60, 60, 12)));
        P(MAT.yel, m => lathe(m, [0, 0, 20], X, rprof(-62, 72, 50, 50, 12)));
        P(MAT.dark, m => lathe(m, [0, 0, 20], X, rprof(-138, -50, 39, 39, 7)));
        P(MAT.dark, m => lathe(m, [0, 0, 20], X, rprof(68, 76, 48, 48, 2)));
      } },
      { name: 'link4', mass: 1.2, joint: { name: 'J4', origin: [0, 0, 20], axis: X, lo: -190, hi: 190, vel: 560 }, build: P => {
        P(MAT.yel, m => lathe(m, [0, 0, 0], X, rprof(74, 238, 46, 37, 8)));
        for (const [a, b] of [[24, 44], [-44, -24]]) P(MAT.yel, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[222, 0, 39], [290, 0, 33]]), a, b, 7));
      } },
      { name: 'link5', mass: 0.6, joint: { name: 'J5', origin: [290, 0, 0], axis: [0, -1, 0], lo: -120, hi: 120, vel: 560 }, build: P => {
        P(MAT.yel, m => lathe(m, [0, 0, 0], Y, rprof(-25, 25, 30, 30, 4)));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Y, rprof(-48, -44, 22, 22, 1.5), 32));
        P(MAT.yel, m => lathe(m, [0, 0, 0], X, rprof(-6, 44, 29, 26, 6)));
      } },
      { name: 'link6', mass: 0.15, joint: { name: 'J6', origin: [0, 0, 0], axis: X, lo: -360, hi: 360, vel: 900 }, build: P => {
        P(MAT.steel, m => lathe(m, [0, 0, 0], X, rprof(43, 55, 25, 25, 2), 36));
        P(MAT.dark, m => lathe(m, [55, 4, 14], X, rprof(-1, 0.8, 3.2, 3.2, 0.6), 12));
      } },
    ],
  });

  SPECS['ur-ur5e'] = () => makeRobot({
    id: 'ur-ur5e', name: 'Universal Robots UR5e', maker: 'Universal Robots',
    description: 'Collaborative 6-axis, 850 mm reach, 5 kg payload (approximate model).',
    reach: 850, payloadMax: 5, home: [0, -90, 90, -90, 90, 0],
    tcp: { body: 6, point: [0, 0, 0] },
    markers: [{ dof: 0, body: 1, point: [0, 0, -30], R: 100 }, { dof: 1, R: 88 }, { dof: 2, R: 72 }, { dof: 3, R: 62 }, { dof: 4, R: 62 }, { dof: 5, R: 56 }],
    links: [
      { name: 'base', build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Z, rprof(6, 86, 74, 74, 4)));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Z, rprof(0, 7, 76, 76, 1.5)));
      } },
      { name: 'shoulder_link', mass: 3.761, joint: { name: 'shoulder_pan', origin: [0, 0, 162.5], axis: Z, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Z, rprof(-78, 28, 63, 63, 8)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(40, 200, 63, 63, 8)));
        P(MAT.urblue, m => lathe(m, [0, 0, 0], Y, rprof(198, 210, 55, 55, 3)));
      } },
      { name: 'upper_arm_link', mass: 8.058, joint: { name: 'shoulder_lift', origin: [0, 138, 0], axis: Y, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(-60, 58, 62, 62, 8)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], X, rprof(40, 385, 46, 46, 6)));
        P(MAT.urgrey, m => lathe(m, [425, 0, 0], Y, rprof(-80, 58, 57, 57, 8)));
        P(MAT.urblue, m => lathe(m, [425, 0, 0], Y, rprof(56, 64, 48, 48, 2)));
      } },
      { name: 'forearm_link', mass: 2.846, joint: { name: 'elbow', origin: [425, -131, 0], axis: Y, lo: -180, hi: 180, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(-62, 52, 50, 50, 8)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], X, rprof(35, 360, 38, 38, 6)));
        P(MAT.urgrey, m => lathe(m, [392.2, 0, 0], Y, rprof(-48, 80, 45, 45, 8)));
      } },
      { name: 'wrist_1_link', mass: 1.37, joint: { name: 'wrist_1', origin: [392.2, 126.3, 0], axis: Y, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(-48, 46, 45, 45, 8)));
        P(MAT.urblue, m => lathe(m, [0, 0, 0], Y, rprof(44, 52, 38, 38, 2)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Z, rprof(-58, 0, 44, 44, 6)));
      } },
      { name: 'wrist_2_link', mass: 1.3, joint: { name: 'wrist_2', origin: [0, 0, -99.7], axis: Z, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Z, rprof(-46, 46, 45, 45, 8)));
        P(MAT.urblue, m => lathe(m, [0, 0, 0], Z, rprof(-54, -44, 38, 38, 2)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(0, 56, 44, 44, 6)));
      } },
      { name: 'wrist_3_link', mass: 0.365, joint: { name: 'wrist_3', origin: [0, 99.6, 0], axis: Y, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(-46, -6, 45, 45, 6)));
        P(MAT.steel, m => lathe(m, [0, 0, 0], Y, rprof(-7, 0, 31.5, 31.5, 1.5), 36));
        P(MAT.dark, m => lathe(m, [0, 0, 14], Y, rprof(-1, 0.8, 3, 3, 0.5), 12));
      } },
    ],
  });

  SPECS['kuka-kr6-r900'] = () => makeRobot({
    id: 'kuka-kr6-r900', name: 'KUKA KR 6 R900', maker: 'KUKA',
    description: 'Industrial 6-axis, 901 mm reach, 6 kg payload (approximate model).',
    reach: 901, payloadMax: 6, home: [0, -90, 90, 0, 30, 0],
    tcp: { body: 6, point: [80, 0, 0] },
    markers: [{ dof: 0, body: 1, point: [0, 0, 200], R: 150 }, { dof: 1, R: 120 }, { dof: 2, R: 100 }, { dof: 3, body: 4, point: [230, 0, 0], R: 70 }, { dof: 4, R: 60 }, { dof: 5, body: 6, point: [80, 0, 0], R: 44 }],
    links: [
      { name: 'base', build: P => {
        P(MAT.dark, m => extrude(m, [0, 0, 0], X, Y, Z, circles([[-125, -125, 35], [125, -125, 35], [125, 125, 35], [-125, 125, 35]]), 0, 45, 6));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Z, rprof(40, 95, 140, 140, 8)));
      } },
      { name: 'link1', mass: 12, joint: { name: 'A1', origin: [0, 0, 0], axis: [0, 0, -1], lo: -170, hi: 170, vel: 360 }, build: P => {
        P(MAT.orange, m => lathe(m, [0, 0, 0], Z, rprof(90, 300, 125, 118, 14)));
        P(MAT.orange, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 290, 115], [25, 400, 95]]), -90, 90, 14));
        P(MAT.dark, m => lathe(m, [25, 0, 400], Y, rprof(90, 175, 52, 52, 8)));
        P(MAT.dark, m => lathe(m, [25, 0, 400], Y, rprof(173, 185, 40, 38, 3)));
        P(MAT.dark, m => lathe(m, [-95, 0, 0], Z, rprof(250, 380, 45, 45, 8)));
      } },
      { name: 'link2', mass: 10, joint: { name: 'A2', origin: [25, 0, 400], axis: Y, lo: -190, hi: 45, vel: 300 }, build: P => {
        P(MAT.orange, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 0, 88], [455, 0, 70]]), -160, -92, 16));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Y, rprof(-172, -160, 60, 56, 4)));
        P(MAT.dark, m => lathe(m, [455, 0, 0], Y, rprof(-170, -160, 48, 46, 4)));
      } },
      { name: 'link3', mass: 6, joint: { name: 'A3', origin: [455, 0, 0], axis: Y, lo: -120, hi: 156, vel: 360 }, build: P => {
        P(MAT.orange, m => lathe(m, [0, 0, 0], Y, rprof(-92, 75, 72, 72, 14)));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Y, rprof(75, 135, 42, 42, 6)));
        P(MAT.orange, m => lathe(m, [0, 0, 35], X, rprof(-150, 120, 60, 60, 14)));
        P(MAT.dark, m => lathe(m, [0, 0, 35], X, rprof(-215, -148, 44, 44, 7)));
      } },
      { name: 'link4', mass: 2.5, joint: { name: 'A4', origin: [0, 0, 35], axis: [-1, 0, 0], lo: -185, hi: 185, vel: 381 }, build: P => {
        P(MAT.dark, m => lathe(m, [0, 0, 0], X, rprof(116, 124, 56, 56, 2)));
        P(MAT.orange, m => lathe(m, [0, 0, 0], X, rprof(122, 340, 52, 44, 10)));
        for (const [a, b] of [[30, 48], [-48, -30]]) P(MAT.orange, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[330, 0, 46], [420, 0, 40]]), a, b, 6));
      } },
      { name: 'link5', mass: 1.5, joint: { name: 'A5', origin: [420, 0, 0], axis: Y, lo: -120, hi: 120, vel: 388 }, build: P => {
        P(MAT.orange, m => lathe(m, [0, 0, 0], Y, rprof(-30, 30, 36, 36, 5)));
        P(MAT.orange, m => lathe(m, [0, 0, 0], X, rprof(-4, 62, 34, 30, 6)));
      } },
      { name: 'link6', mass: 0.2, joint: { name: 'A6', origin: [0, 0, 0], axis: [-1, 0, 0], lo: -350, hi: 350, vel: 615 }, build: P => {
        P(MAT.steel, m => lathe(m, [0, 0, 0], X, rprof(62, 80, 31.5, 31.5, 2), 36));
        P(MAT.dark, m => lathe(m, [80, 5, 16], X, rprof(-1, 0.8, 3, 3, 0.5), 12));
      } },
    ],
  });

  SPECS['abb-irb120'] = () => makeRobot({
    id: 'abb-irb120', name: 'ABB IRB 120', maker: 'ABB',
    description: 'Compact 6-axis, 580 mm reach, 3 kg payload (approximate model).',
    reach: 580, payloadMax: 3, home: [0, 0, 0, 0, 30, 0],
    tcp: { body: 6, point: [72, 0, 0] },
    markers: [{ dof: 0, body: 1, point: [0, 0, 160], R: 110 }, { dof: 1, R: 85 }, { dof: 2, R: 75 }, { dof: 3, body: 4, point: [150, 0, 0], R: 55 }, { dof: 4, R: 45 }, { dof: 5, body: 6, point: [72, 0, 0], R: 34 }],
    links: [
      { name: 'base', build: P => {
        P(MAT.dkgrey, m => extrude(m, [0, 0, 0], X, Y, Z, circles([[-70, -70, 20], [70, -70, 20], [70, 70, 20], [-70, 70, 20]]), 0, 18, 4));
        P(MAT.white, m => lathe(m, [0, 0, 0], Z, rprof(16, 108, 78, 78, 8)));
      } },
      { name: 'link1', mass: 6, joint: { name: 'J1', origin: [0, 0, 0], axis: Z, lo: -165, hi: 165, vel: 250 }, build: P => {
        P(MAT.dkgrey, m => lathe(m, [0, 0, 0], Z, rprof(104, 114, 80, 80, 2)));
        P(MAT.white, m => lathe(m, [0, 0, 0], Z, rprof(112, 220, 72, 70, 12)));
        P(MAT.white, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 205, 70], [0, 290, 60]]), -58, 58, 10));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 290], Y, rprof(58, 70, 50, 50, 3)));
      } },
      { name: 'link2', mass: 4.5, joint: { name: 'J2', origin: [0, 0, 290], axis: Y, lo: -110, hi: 110, vel: 250 }, build: P => {
        P(MAT.white, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 0, 56], [0, 270, 48]]), -108, -60, 12));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 0], Y, rprof(-118, -108, 42, 40, 3)));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 270], Y, rprof(-116, -108, 36, 34, 3)));
      } },
      { name: 'link3', mass: 3, joint: { name: 'J3', origin: [0, 0, 270], axis: Y, lo: -110, hi: 70, vel: 250 }, build: P => {
        P(MAT.white, m => lathe(m, [0, 0, 0], Y, rprof(-60, 52, 52, 52, 10)));
        P(MAT.white, m => lathe(m, [0, 0, 70], X, rprof(-75, 85, 46, 46, 10)));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 70], X, rprof(-88, -73, 40, 40, 4)));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 70], X, rprof(82, 90, 47, 47, 2)));
      } },
      { name: 'link4', mass: 1.5, joint: { name: 'J4', origin: [0, 0, 70], axis: X, lo: -160, hi: 160, vel: 320 }, build: P => {
        P(MAT.white, m => lathe(m, [0, 0, 0], X, rprof(88, 245, 40, 33, 8)));
        for (const [a, b] of [[22, 36], [-36, -22]]) P(MAT.white, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[235, 0, 34], [302, 0, 29]]), a, b, 5));
      } },
      { name: 'link5', mass: 0.6, joint: { name: 'J5', origin: [302, 0, 0], axis: Y, lo: -120, hi: 120, vel: 320 }, build: P => {
        P(MAT.white, m => lathe(m, [0, 0, 0], Y, rprof(-22, 22, 27, 27, 4)));
        P(MAT.white, m => lathe(m, [0, 0, 0], X, rprof(-4, 56, 26, 22, 5)));
      } },
      { name: 'link6', mass: 0.1, joint: { name: 'J6', origin: [0, 0, 0], axis: X, lo: -400, hi: 400, vel: 420 }, build: P => {
        P(MAT.steel, m => lathe(m, [0, 0, 0], X, rprof(56, 72, 20, 20, 2), 36));
        P(MAT.dkgrey, m => lathe(m, [72, 4, 10], X, rprof(-1, 0.8, 2.5, 2.5, 0.5), 12));
      } },
    ],
  });

  const cache = {};
  App.Library = {
    MAT,
    builtins: () => Object.keys(SPECS).map(id => ({ id, name: SPECS[id]().name })),
    ids: () => Object.keys(SPECS),
    has: id => !!SPECS[id],
    get: id => { if (!SPECS[id]) return null; return cache[id] || (cache[id] = SPECS[id]()); },
  };
  // names without building geometry twice
  const NAMES = { 'fanuc-lrmate-200id-4s': 'FANUC LR Mate 200iD/4S', 'ur-ur5e': 'Universal Robots UR5e', 'kuka-kr6-r900': 'KUKA KR 6 R900', 'abb-irb120': 'ABB IRB 120' };
  App.Library.builtins = () => Object.keys(SPECS).map(id => ({ id, name: NAMES[id] }));
})();

}).call(window);
// ---- kin.js
(function () { const App = window.App;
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

}).call(window);
// ---- cell.js
(function () { const App = window.App;
// Workstation: data model, checks and shapes of the objects around the robot, and the ready-made workstations.
// Stored units: mm, degrees, kg. Shapes and transforms for the simulation: m, rad.
'use strict';
(function () {
  const { V, D, R2D, clamp } = App, G = App.Geom;
  const MAX_OBJECTS = 60, MAX_FRAMES = 9;
  const ID_RE = /^[A-Za-z0-9_-]{1,40}$/, COL_RE = /^#[0-9a-fA-F]{6}$/, CTRL_RE = /[\u0000-\u001f\u007f]/;
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
  const r3 = x => { const v = Math.round(x * 1000) / 1000; return v === 0 ? 0 : v; };

  // size: [x, y, z] of the whole object
  const TYPES = {
    box: { label: 'Box', size: [200, 200, 200], min: [5, 5, 5], max: [5000, 5000, 3000], part: true, color: '#8A949E' },
    cylinder: { label: 'Cylinder', size: [100, 100, 200], min: [5, 5, 5], max: [3000, 3000, 3000], part: true, color: '#8A949E' },
    table: { label: 'Table', size: [600, 400, 200], min: [100, 100, 50], max: [4000, 3000, 1500], part: false, color: '#9AA3AB' },
    pallet: { label: 'Pallet', size: [600, 400, 100], min: [100, 100, 30], max: [2000, 2000, 300], part: false, color: '#B08A5B' },
    bin: { label: 'Bin', size: [300, 200, 120], min: [60, 60, 30], max: [2000, 2000, 1500], part: false, color: '#3F6E9A' },
    fence: { label: 'Fence', size: [1200, 40, 1000], min: [100, 20, 100], max: [6000, 200, 3000], part: false, color: '#C9A227' },
    pedestal: { label: 'Pedestal', size: [300, 300, 300], min: [60, 60, 40], max: [2000, 2000, 2000], part: false, color: '#8A949E' },
    conveyor: { label: 'Conveyor', size: [900, 200, 200], min: [200, 60, 60], max: [6000, 1500, 1500], part: false, color: '#7D8790' },
    rack: { label: 'Rack', size: [600, 300, 600], min: [150, 100, 150], max: [3000, 1500, 3000], part: false, color: '#8A949E' },
    weldment: { label: 'Weldment', size: [240, 120, 80], min: [40, 40, 25], max: [3000, 1500, 1500], part: false, color: '#9BA2A8' },
    fixture: { label: 'Fixture', size: [400, 250, 80], min: [100, 60, 30], max: [3000, 2000, 1000], part: false, color: '#5C6670' },
    extrusion: { label: 'Extrusion', size: [200, 200, 100], min: [5, 5, 5], max: [5000, 5000, 3000], part: false, color: '#8A949E', sketch: true }, // made from an outline that was drawn
  };
  const MAX_POINTS = 24;
  Object.keys(TYPES).forEach(k => { TYPES[k].icon = k; });

  // ---------- data ----------
  const empty = () => ({ name: 'Empty floor', objects: [], frames: [] });
  const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !CTRL_RE.test(v);
  const poseError = o => {
    if (!Array.isArray(o.p) || o.p.length !== 3 || !o.p.every(x => num(x, -20000, 20000))) return 'the position is not valid (−20000 to 20000 mm)';
    if (o.r != null && (!Array.isArray(o.r) || o.r.length !== 3 || !o.r.every(x => num(x, -360, 360)))) return 'the rotation is not valid (−360° to 360°)';
    return null;
  };
  function objectError(o) {
    if (!isObj(o)) return 'it is damaged';
    if (typeof o.type !== 'string' || !Object.prototype.hasOwnProperty.call(TYPES, o.type)) return 'the type is not known';
    const T = TYPES[o.type];
    if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return 'the id is not valid';
    if (!text(o.name, 60)) return 'the name is not valid (1 to 60 characters)';
    if (!Array.isArray(o.size) || o.size.length !== 3) return 'the size is missing';
    for (let i = 0; i < 3; i++) if (!num(o.size[i], T.min[i], T.max[i])) return `the size in ${'XYZ'[i]} must be between ${T.min[i]} and ${T.max[i]} mm`;
    if (o.type === 'cylinder' && Math.abs(o.size[0] - o.size[1]) > 1e-6) return 'the diameters in X and Y must be equal';
    if (o.type === 'extrusion') {
      const P = o.pts;
      if (!Array.isArray(P) || P.length < 3 || P.length > MAX_POINTS) return `the outline must have 3 to ${MAX_POINTS} points`;
      if (!P.every(p => Array.isArray(p) && p.length === 2 && p.every(x => num(x, -10000, 10000)))) return 'the outline is not valid';
      const Q = G.tidy(P);
      if (Q.length < 3 || Math.abs(G.area(Q)) < 1) return 'the outline has no area';
      if (G.crosses(Q)) return 'the lines of the outline cross';
    }
    const e = poseError(o); if (e) return e;
    if (o.color != null && !(typeof o.color === 'string' && COL_RE.test(o.color))) return 'the colour is not valid';
    if (o.part != null && typeof o.part !== 'boolean') return 'the setting "movable" is not valid';
    if (o.part && !T.part) return 'only boxes and cylinders can be movable parts';
    if (o.mass != null && !num(o.mass, 0, 500)) return 'the weight must be between 0 and 500 kg';
    if (o.speed != null && !num(o.speed, 0, 1000)) return 'the belt speed must be between 0 and 1000 mm/s';
    return null;
  }
  // error text, or null when the workstation is valid (a missing one is the empty floor)
  function validate(cell) {
    if (cell == null) return null;
    if (!isObj(cell)) return 'The workstation is not valid.';
    if (cell.name != null && !text(cell.name, 80)) return 'The name of the workstation is not valid (1 to 80 characters).';
    const O = cell.objects == null ? [] : cell.objects, F = cell.frames == null ? [] : cell.frames;
    if (!Array.isArray(O) || !Array.isArray(F)) return 'The workstation is damaged.';
    if (O.length > MAX_OBJECTS) return `A workstation can have at most ${MAX_OBJECTS} objects.`;
    if (F.length > MAX_FRAMES) return `A workstation can have at most ${MAX_FRAMES} user frames.`;
    const ids = new Set(), ns = new Set();
    for (let i = 0; i < O.length; i++) {
      const nm = isObj(O[i]) && text(O[i].name, 60) ? `"${O[i].name}"` : i + 1, e = objectError(O[i]);
      if (e) return `Object ${nm}: ${e}.`;
      if (ids.has(O[i].id)) return `Object ${nm}: the id is used twice.`;
      ids.add(O[i].id);
    }
    for (let i = 0; i < F.length; i++) {
      const f = F[i];
      if (!isObj(f) || !Number.isInteger(f.n) || f.n < 1 || f.n > MAX_FRAMES) return `User frame ${i + 1}: the number must be between 1 and ${MAX_FRAMES}.`;
      if (ns.has(f.n)) return `User frame UF${f.n} exists twice.`;
      ns.add(f.n);
      if (f.name != null && f.name !== '' && !text(f.name, 60)) return `User frame UF${f.n}: the name is not valid (at most 60 characters).`;
      const e = poseError(f); if (e) return `User frame UF${f.n}: ${e}.`;
    }
    return null;
  }
  // copy with the known fields only; the workstation must be valid
  function clean(cell) {
    if (cell == null) return empty();
    return {
      name: (cell.name || 'Workstation').trim(),
      objects: (cell.objects || []).map(o => {
        const part = !!o.part, c = o.type === 'conveyor';
        return { id: o.id, type: o.type, name: o.name.trim(), size: o.size.slice(), p: o.p.slice(), r: (o.r || [0, 0, 0]).slice(), color: (o.color || TYPES[o.type].color).toUpperCase(),
          part, mass: part ? (o.mass == null ? 0.2 : o.mass) : 0, speed: c ? o.speed || 0 : 0, ...(o.type === 'extrusion' ? { pts: G.tidy(o.pts).map(p => p.map(r3)) } : null) };
      }),
      frames: (cell.frames || []).map(f => ({ n: f.n, name: (f.name || `User frame ${f.n}`).trim(), p: f.p.slice(), r: (f.r || [0, 0, 0]).slice() })).sort((a, b) => a.n - b.n),
    };
  }
  function newObject(type, cell) {
    const T = TYPES[type], O = (cell && cell.objects) || [], ids = new Set(O.map(o => o.id)), names = new Set(O.map(o => String(o.name).toLowerCase()));
    if (!T) return null;
    let i = 1; while (ids.has('o' + i)) i++;
    let name = T.label; for (let k = 2; names.has(name.toLowerCase()); k++) name = `${T.label} ${k}`;
    return { id: 'o' + i, type, name, size: T.size.slice(), p: [500, 0, 0], r: [0, 0, 0], color: T.color, part: false, mass: 0, speed: type === 'conveyor' ? 100 : 0, ...(T.sketch ? { pts: [[-100, -100], [100, -100], [100, 100], [-100, 100]] } : null) };
  }
  function newFrame(cell) { // next free number, or null
    const used = new Set(((cell && cell.frames) || []).map(f => f.n));
    for (let n = 1; n <= MAX_FRAMES; n++) if (!used.has(n)) return n;
    return null;
  }

  // ---------- transforms ----------
  const toT = (p, r) => ({ R: App.M.rpy((r ? r[0] : 0) * D, (r ? r[1] : 0) * D, (r ? r[2] : 0) * D), t: [p[0] / 1000, p[1] / 1000, p[2] / 1000] });
  function fromT(T) {
    const R = T.R, s = clamp(-R[6], -1, 1); let rx, ry = Math.asin(s), rz;
    if (Math.hypot(R[0], R[3]) > 1e-7) { rx = Math.atan2(R[7], R[8]); ry = Math.atan2(-R[6], Math.hypot(R[0], R[3])); rz = Math.atan2(R[3], R[0]); }
    else { rx = 0; rz = Math.atan2(-R[1], R[4]); }
    return { p: T.t.map(x => r3(x * 1000)), r: [rx, ry, rz].map(x => r3(x * R2D)) };
  }
  const pose = o => toT(o.p, o.r);

  // ---------- shapes ----------
  const hex = c => [1, 3, 5].map(i => { const v = parseInt(c.slice(i, i + 2), 16) / 255; return v * v; });
  const DARK = { a: [0.045, 0.05, 0.058], ks: 0.2, sh: 26 }, STEEL = { a: [0.36, 0.38, 0.41], ks: 0.6, sh: 70 }, BELT = { a: [0.02, 0.022, 0.025], ks: 0.08, sh: 10 };
  // the object as a list of simple shapes (see App.Geom.primVisuals), origin in the middle of the bottom face, mm
  const SHAPES = {
    box: ([x, y, z]) => [{ box: [0, 0, z / 2], size: [x, y, z], col: 'main', f: Math.min(3, Math.min(x, y, z) * 0.06) }],
    cylinder: ([d, , z]) => [{ cyl: [0, 0, 0], axis: [0, 0, 1], len: z, r: d / 2, col: 'main', f: Math.min(3, Math.min(d, z) * 0.06) }],
    table: ([x, y, z]) => {
      const t = clamp(z * 0.12, 10, 40), l = clamp(Math.min(x, y) * 0.1, 15, 60), out = [{ box: [0, 0, z - t / 2], size: [x, y, t], col: 'main', f: 2 }];
      for (const i of [-1, 1]) for (const j of [-1, 1]) out.push({ box: [i * (x / 2 - l), j * (y / 2 - l), (z - t) / 2], size: [l, l, z - t], col: 'dark' });
      return out;
    },
    pallet: ([x, y, z]) => {
      const t = z * 0.18, n = 5, w = y / (n + (n - 1) * 0.22), out = [{ box: [0, 0, z / 2], size: [x, y, z], only: 'solid' }];
      for (let i = 0; i < n; i++) out.push({ box: [0, -y / 2 + w / 2 + i * w * 1.22, z - t / 2], size: [x, w, t], col: 'main', only: 'look' });
      for (const i of [-1, 0, 1]) {
        out.push({ box: [i * (x / 2 - x * 0.06), 0, z - t * 1.5], size: [x * 0.12, y, t], col: 'main', only: 'look' });
        for (const j of [-1, 0, 1]) out.push({ box: [i * (x / 2 - x * 0.06), j * (y / 2 - w / 2), z / 2 - t / 2], size: [x * 0.12, w * 0.9, z - 3 * t], col: 'main', only: 'look' });
        out.push({ box: [i * (x / 2 - x * 0.06), 0, t / 2], size: [x * 0.12, y, t], col: 'main', only: 'look' });
      }
      return out;
    },
    bin: ([x, y, z]) => {
      const t = clamp(Math.min(x, y) * 0.03, 3, 10);
      return [{ box: [0, 0, t / 2], size: [x, y, t], col: 'main' }].concat([-1, 1].flatMap(i => [
        { box: [i * (x - t) / 2, 0, z / 2 + t / 2], size: [t, y, z - t], col: 'main' }, { box: [0, i * (y - t) / 2, z / 2 + t / 2], size: [x - 2 * t, t, z - t], col: 'main' }]));
    },
    fence: ([x, y, z]) => {
      const w = Math.min(40, y, x * 0.1), out = [{ box: [0, 0, z / 2], size: [x, y, z], only: 'solid' }], b = z * 0.08;
      for (const i of [-1, 1]) out.push({ box: [i * (x - w) / 2, 0, z / 2], size: [w, y, z], col: 'main', only: 'look' });
      for (const h of [b, z - w / 2]) out.push({ box: [0, 0, h], size: [x - 2 * w, w * 0.6, w * 0.6], col: 'dark', only: 'look' });
      const n = clamp(Math.round(x / 60), 3, 40), m = clamp(Math.round(z / 150), 2, 12);
      for (let i = 1; i < n; i++) out.push({ box: [-x / 2 + w + (x - 2 * w) * i / n, 0, (b + z) / 2], size: [5, 5, z - b - w / 2], col: 'dark', only: 'look' });
      for (let i = 1; i < m; i++) out.push({ box: [0, 0, b + (z - b) * i / m], size: [x - 2 * w, 5, 5], col: 'dark', only: 'look' });
      return out;
    },
    pedestal: ([x, y, z]) => {
      const t = clamp(z * 0.1, 6, 30);
      return [{ box: [0, 0, t / 2], size: [x, y, t], col: 'dark' }, { box: [0, 0, z / 2], size: [x * 0.55, y * 0.55, z - 2 * t], col: 'main' }, { box: [0, 0, z - t / 2], size: [x, y, t], col: 'main', f: 2 }];
    },
    conveyor: ([x, y, z]) => {
      const h = clamp(z * 0.35, 24, 90), r = h / 2, l = clamp(y * 0.18, 15, 50), rail = Math.min(12, y * 0.08), out = [
        { box: [0, 0, z - r], size: [x, y, h], only: 'solid' },
        { box: [0, 0, z - r], size: [x - h, y - 2 * rail, h], col: 'belt', only: 'look' }];
      for (const i of [-1, 1]) {
        out.push({ cyl: [i * (x / 2 - r), -(y / 2 - rail), z - r], axis: [0, 1, 0], len: y - 2 * rail, r, col: 'belt', only: 'look' });
        out.push({ box: [0, i * (y - rail) / 2, z - r - 2], size: [x - h * 0.5, rail, h * 0.8], col: 'main', only: 'look' });
        if (z - h > 5) for (const j of [-1, 1]) out.push({ box: [i * (x / 2 - Math.max(l, x * 0.12)), j * (y / 2 - l / 2), (z - h) / 2], size: [l, l, z - h], col: 'dark' });
      }
      // arrows in the direction of the belt
      const n = clamp(Math.floor(x / 220), 1, 12), a = Math.min(y * 0.12, 26);
      for (let i = 0; i < n; i++) out.push({ box: [-x / 2 + (i + 0.5) * x / n, 0, z - 0.2], size: [a * 2, 3, 1], col: 'steel', only: 'look' }, { box: [-x / 2 + (i + 0.5) * x / n + a, 0, z - 0.2], size: [3, a, 1], col: 'steel', only: 'look' });
      return out;
    },
    rack: ([x, y, z]) => {
      const l = clamp(Math.min(x, y) * 0.08, 12, 50), t = clamp(z * 0.04, 8, 30), out = [];
      for (const i of [-1, 1]) for (const j of [-1, 1]) out.push({ box: [i * (x - l) / 2, j * (y - l) / 2, (z - t) / 2], size: [l, l, z - t], col: 'dark' });
      for (const h of [z * 0.5, z]) out.push({ box: [0, 0, h - t / 2], size: [x, y, t], col: 'main' });
      return out;
    },
    // T-joint: base plate and upright web; the seam runs along x at y = +t/2, z = t
    weldment: ([x, y, z]) => { const t = plate([x, y, z]); return [{ box: [0, 0, t / 2], size: [x, y, t], col: 'main', f: 0.8 }, { box: [0, 0, (z + t) / 2], size: [x, t, z - t], col: 'main', f: 0.8 }]; },
    fixture: ([x, y, z]) => {
      const t = clamp(z * 0.3, 8, 30), w = clamp(x * 0.08, 10, 60), d = clamp(y * 0.25, 15, 120), h = Math.min(14, (z - t) * 0.3), out = [{ box: [0, 0, t / 2], size: [x, y, t], col: 'main', f: 1.5 }];
      for (const i of [-1, 1]) out.push({ box: [i * (x / 2 - w / 2), 0, (z + t) / 2], size: [w, d, z - t], col: 'dark' }, { box: [i * (x / 2 - w * 1.4), 0, z - h / 2], size: [w * 1.2, d * 0.5, h], col: 'steel' });
      return out;
    },
  };
  // outline in the size of the object, origin in the middle
  function outline(o) {
    const P = G.tidy(o.pts), b = [0, 1].map(i => { const x = P.map(p => p[i]), a = Math.min(...x), c = Math.max(...x); return { m: (a + c) / 2, k: o.size[i] / (c - a) }; });
    return P.map(p => [(p[0] - b[0].m) * b[0].k, (p[1] - b[1].m) * b[1].k]);
  }
  SHAPES.extrusion = ([, , z], o) => { const P = outline(o); return [{ poly: P, z0: 0, z1: z, col: 'main', only: 'look' }].concat(G.convexParts(P).map(q => ({ poly: q, z0: 0, z1: z, only: 'solid' }))); };
  const prims = o => SHAPES[o.type](o.size, o);
  const plate = ([, y, z]) => clamp(Math.min(y, z) * 0.08, 3, 25); // sheet thickness of the weldment
  const visuals = o => G.primVisuals(prims(o), { main: { a: hex(o.color || TYPES[o.type].color), ks: 0.18, sh: 24 }, dark: DARK, steel: STEEL, belt: BELT }).map(({ move, ...v }) => v);
  const solids = o => G.primSolids(prims(o)).map(s => s.pts);
  function bounds(o) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    solids(o).forEach(s => s.forEach(p => { for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], p[i]); mx[i] = Math.max(mx[i], p[i]); } }));
    return { mn, mx };
  }

  // ---------- description ----------
  const list = a => a.map(x => r3(x)).join(', ');
  function describe(cell) {
    const c = clean(cell), out = [`Workstation: ${c.name}. Units: mm and degrees, origin in the middle of the robot base, z up. The position of an object is the centre of its bottom face.`];
    if (!c.objects.length) out.push('No objects, only the floor at z = 0.');
    c.objects.forEach(o => {
      const what = o.part ? `movable part (${o.type}, ${r3(o.mass)} kg)` : `fixed ${o.type}`;
      out.push(`- ${o.name}: ${what}, size ${list(o.size)}${o.pts ? `, outline seen from above ${outline(o).map(p => `(${list(p)})`).join(' ')}` : ''}, position ${list(o.p)}${o.r.some(x => x) ? `, rotation ${list(o.r)}` : ''}, top at z = ${r3(topOf(o))}${o.speed ? `, belt moves along its local +x with ${r3(o.speed)} mm/s and stops the first part at its end` : ''}`);
    });
    c.frames.forEach(f => out.push(`- User frame UF${f.n} "${f.name}": origin ${list(f.p)}${f.r.some(x => x) ? `, rotation ${list(f.r)}` : ''}`));
    return out.join('\n');
  }
  const topOf = o => { const T = pose(o); return Math.max(...solids(o).flat().map(p => App.Tf.apply(T, p)[2])) * 1000; };

  // ---------- ready-made workstations ----------
  const TEMPLATES = [
    { id: 'empty', name: 'Empty floor', description: 'Only the robot. Objects can be added later.' },
    { id: 'pick', name: 'Pick and place', description: 'Table with three parts and a bin at the side.' },
    { id: 'pallet', name: 'Palletizing', description: 'Conveyor that brings four boxes, and a pallet.' },
    { id: 'weld', name: 'Welding', description: 'Welding table with a T-joint, fence at the side.' },
  ];
  const obj = (id, type, name, size, p, more) => Object.assign({ id, type, name, size, p, r: [0, 0, 0], color: TYPES[type].color, part: false, mass: 0, speed: 0 }, more);
  const PART = '#D9822B';
  // f: distance factor, h: height of the work surface [mm], L: reach [mm]
  const BUILD = {
    pick(L, f, h) {
      const x = Math.round(L * f), k = clamp(L / 900, 0.6, 1.4), y = Math.round(L * f * 0.95), tw = Math.round(260 * k), tl = Math.round(420 * k), g = Math.max(90, 110 * k);
      const parts = [-1, 0, 1].map(i => [x, Math.round(i * g), h]);
      return { objects: [obj('table', 'table', 'Table', [tw, tl, h], [x, 0, 0]),
        ...parts.map((p, i) => obj('part' + (i + 1), 'box', 'Part ' + (i + 1), [40, 40, 40], p, { color: PART, part: true, mass: 0.3 })),
        obj('bin', 'bin', 'Bin', [180, 240, 80], [Math.round(x * 0.25), y, 0])],
      frames: [{ n: 1, name: 'Table corner', p: [x - tw / 2, -tl / 2, h], r: [0, 0, 0] }] };
    },
    pallet(L, f, h) {
      const x = Math.round(L * f), w = 140, len = 560, end = 40, ph = 60;
      return { objects: [obj('conveyor', 'conveyor', 'Conveyor', [len, w, h], [x, end + len / 2, 0], { r: [0, 0, -90], speed: 100 }),
        ...[0, 1, 2, 3].map(i => obj('box' + (i + 1), 'box', 'Box ' + (i + 1), [50, 50, 50], [x, end + 150 + i * 105, h], { color: PART, part: true, mass: 0.4 })),
        obj('pallet', 'pallet', 'Pallet', [240, 240, ph], [Math.round(x * 0.55), -Math.round(L * f * 0.75), 0])],
      frames: [{ n: 1, name: 'Pallet corner', p: [Math.round(x * 0.55) - 120, -Math.round(L * f * 0.75) - 120, ph], r: [0, 0, 0] }] };
    },
    weld(L, f, h) {
      // The T-joint is tilted by 45°, so that the seam lies in a trough and the torch can point straight down.
      // Its lower edge stands on the table, the other side rests on a support. UF1: x along the seam, z up.
      const x = Math.round(L * f), S = [160, 110, 60], t = plate(S), low = Math.round(S[1] / 2 * Math.SQRT1_2 * 10) / 10, work = obj('work', 'weldment', 'Workpiece', S, [x, 0, h + low], { r: [45, 0, 90] });
      const seam = App.Tf.apply(pose(work), [(15 - S[0] / 2) / 1000, t / 2000, t / 1000]).map(v => r3(v * 1000));
      return { objects: [obj('table', 'table', 'Welding table', [240, 320, h], [x, 0, 0]), work,
        obj('support', 'box', 'Support', [16, 120, low + 20], [x - 28, 0, h], { color: '#5C6670' }),
        obj('fence', 'fence', 'Fence', [Math.round(L * 1.4), 40, Math.round(L * 0.9)], [Math.round(L * 0.35), Math.round(L * 0.9), 0])], // at the side away from the default view
      frames: [{ n: 1, name: 'Seam start', p: seam, r: [0, 0, 90] }] };
    },
  };
  function template(id, rb) {
    if (!BUILD[id]) return empty();
    const L = ((rb && rb.reach) || 0.9) * 1000, t = TEMPLATES.find(x => x.id === id);
    return clean(Object.assign({ name: t.name }, BUILD[id](L, 0.55, Math.round(clamp(L * 0.18, 80, 200)))));
  }

  App.Cell = { TYPES, TEMPLATES, empty, validate, clean, template, newObject, newFrame, toT, fromT, pose, prims, visuals, solids, bounds, text: describe, MAX_OBJECTS, MAX_FRAMES, MAX_POINTS };
})();

}).call(window);
// ---- tools.js
(function () { const App = window.App;
// Tools at the flange: gripper and welding torch. Shapes, true tool centre point, mounting.
// Flange frame: origin in the middle of the flange face, z away from the robot. Stored units mm and degrees, shapes in m.
'use strict';
(function () {
  const { V, M, D } = App, G = App.Geom, r3 = x => Math.round(x * 1000) / 1000;
  const MAX = 7, CTRL_RE = /[\u0000-\u001f\u007f]/;
  const TYPES = { gripper: { label: 'Gripper', mass: 0.5, stroke: 60 }, torch: { label: 'Welding torch', mass: 0.9 } };
  const COL = {
    dark: { a: [0.028, 0.030, 0.036], ks: 0.28, sh: 48 }, steel: { a: [0.40, 0.42, 0.45], ks: 0.85, sh: 90 }, grey: { a: [0.17, 0.18, 0.20], ks: 0.30, sh: 40 },
    pad: { a: [0.02, 0.02, 0.022], ks: 0.05, sh: 8 }, brass: { a: [0.55, 0.36, 0.13], ks: 0.7, sh: 70 },
  };

  // ---------- shapes (mm; opening 0, the fingers move by opening/2 along ±x) ----------
  const TIP_Z = 102, FINGER_END = 112; // the tool centre point lies in the middle of the finger pads
  const gripper = () => {
    const out = [
      { cyl: [0, 0, 0], axis: [0, 0, 1], len: 8, r: 25, col: 'steel', f: 1.5 },
      { box: [0, 0, 28], size: [54, 40, 40], col: 'grey', f: 4 },
      { box: [0, 0, 52.5], size: [84, 24, 9], col: 'steel', f: 1.2 },
    ];
    for (const s of [1, -1]) out.push(
      { box: [s * 6, 0, 62], size: [12, 21, 10], col: 'dark', f: 1.2, move: s },
      { box: [s * 5, 0, (67 + FINGER_END) / 2], size: [6, 14, FINGER_END - 67], col: 'steel', f: 1, move: s, only: 'look' },
      { box: [s * 1, 0, TIP_Z], size: [2, 13, 20], col: 'pad', move: s, only: 'look' },
      { box: [s * 4, 0, (67 + FINGER_END) / 2], size: [8, 14, FINGER_END - 67], move: s, only: 'solid' });
    return out;
  };
  // torch: straight body, neck bent by 35° in the x-z plane, gas nozzle, wire
  const BEND = 35, NECK = { z: 95, r: 40 }, FREE = { neck: 18, nozzle: 47, wire: 14 };
  const dir = a => [Math.sin(a * D), 0, Math.cos(a * D)];
  const bend = a => [NECK.r * (1 - Math.cos(a * D)), 0, NECK.z + NECK.r * Math.sin(a * D)];
  const along = d => V.add(bend(BEND), V.mul(dir(BEND), d));
  const WIRE = along(FREE.neck + FREE.nozzle + FREE.wire);
  const torch = () => {
    const out = [
      { cyl: [0, 0, 0], axis: [0, 0, 1], len: 10, r: 30, col: 'steel', f: 1.5 },
      { box: [0, 0, 28], size: [44, 50, 36], col: 'grey', f: 3 },
      { cyl: [0, 0, 10], axis: [0, 0, 1], len: NECK.z - 10, r: 17, col: 'dark', f: 3 },
    ], N = 4;
    for (let i = 0; i < N; i++) { const a = bend(BEND * i / N), b = bend(BEND * (i + 1) / N), d = V.sub(b, a); out.push({ cyl: V.sub(a, V.mul(V.nrm(d), 0.6)), axis: V.nrm(d), len: V.len(d) + 1.2, r: 9, col: 'steel' }); }
    out.push({ cyl: along(-0.5), axis: dir(BEND), len: FREE.neck + 1, r: 9, col: 'steel' },
      { cyl: along(FREE.neck), axis: dir(BEND), len: FREE.nozzle, r: 11, r1: 8, col: 'brass', f: 1 },
      { cyl: along(FREE.neck + FREE.nozzle), axis: dir(BEND), len: FREE.wire, r: 0.9, col: 'brass', only: 'look' }); // the wire may touch the workpiece
    return out;
  };
  const SHAPES = { gripper, torch }, COM = { gripper: [0, 0, 0.040], torch: [0.006, 0, 0.07] };

  const tip = tool => (tool.type === 'torch' ? [r3(WIRE[0]), 0, r3(WIRE[2]), 0, BEND, 0] : [0, 0, TIP_Z, 0, 0, 0]);
  const create = type => ({ type, name: TYPES[type].label, tcp: [0, 0, 0, 0, 0, 0], set: false });

  // ---------- checks ----------
  function validate(list) {
    if (list == null) return null;
    if (!Array.isArray(list)) return 'The tool list is not valid.';
    if (list.length > MAX) return `At most ${MAX} tools are possible.`;
    for (let i = 0; i < list.length; i++) {
      const t = list[i], at = `Tool ${i + 1}: `;
      if (!t || typeof t !== 'object' || typeof t.type !== 'string' || !Object.prototype.hasOwnProperty.call(TYPES, t.type)) return at + 'the type is not known.';
      if (typeof t.name !== 'string' || !t.name.trim() || t.name.length > 40 || CTRL_RE.test(t.name)) return at + 'the name is not valid (1 to 40 characters).';
      if (t.set != null && typeof t.set !== 'boolean') return at + 'the TCP setting is not valid.';
      if (t.tcp == null && !t.set) continue;
      if (!Array.isArray(t.tcp) || t.tcp.length !== 6 || !t.tcp.every(x => typeof x === 'number' && Number.isFinite(x))) return at + 'the TCP needs six numbers.';
      if (t.tcp.slice(0, 3).some(x => Math.abs(x) > 2000)) return at + 'X, Y and Z of the TCP must be between −2000 and 2000 mm.';
      if (t.tcp.slice(3).some(x => Math.abs(x) > 360)) return at + 'the angles of the TCP must be between −360° and 360°.';
    }
    return null;
  }
  const clean = list => (list || []).map(t => ({ type: t.type, name: t.name.trim(), tcp: t.set ? t.tcp.slice() : [0, 0, 0, 0, 0, 0], set: !!t.set }));

  const cache = {}; // shapes depend on the type only
  const visuals = tool => { const c = cache[tool.type] || (cache[tool.type] = {}); return c.v || (c.v = G.primVisuals(SHAPES[tool.type](), COL)); };
  const solids = tool => { const c = cache[tool.type] || (cache[tool.type] = {}); return c.s || (c.s = G.primSolids(SHAPES[tool.type]())); };
  const com = tool => COM[tool.type].slice();

  // rb.flange: where tools are mounted; rb.tcp0: tool centre point without a tool (see App.Robot.create)
  function mount(rb, tool) {
    rb.tool = tool || null;
    if (tool && tool.set) {
      const T = App.Tf.compose({ R: rb.flange.R, t: rb.flange.point }, App.Cell.toT(tool.tcp.slice(0, 3), tool.tcp.slice(3)));
      rb.tcp = { body: rb.flange.body, point: T.t, R: T.R };
    } else rb.tcp = { body: rb.tcp0.body, point: rb.tcp0.point.slice(), R: rb.tcp0.R.slice() };
    return rb;
  }

  App.Tools = { TYPES, MAX, create, tip, validate, clean, visuals, solids, com, mount };
})();

}).call(window);
// ---- collide.js
(function () { const App = window.App;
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

}).call(window);
// ---- world.js
(function () { const App = window.App;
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

}).call(window);
// ---- tune.js
(function () { const App = window.App;
// Controller gains from the load inertia and a stiffness level, as in the auto-tuning of servo drives.
'use strict';
(function () {
  const { D } = App;
  const MIN = 1, MAX = 10, DEFAULT = 7;
  const sig = (x, s = 3) => (x > 0 ? Number(x.toPrecision(s)) : 0);
  const geo = (a, b, level) => a * Math.pow(b / a, (level - MIN) / (MAX - MIN));

  // J: inertia at the joint [kg·m²] including the motor
  function gains(J, level) {
    const l = App.clamp(level, MIN, MAX), Jd = J * D; // N·m per °/s²
    // single loop: triple-pole style placement  kp = J w², kd = 2 J w, ki = J w³ / 12
    const w = geo(20, 85, l);
    // cascade: speed loop bandwidth wv, position loop a quarter of it, integral time 5 / wv
    const wv = geo(40, 200, l);
    return {
      kp: sig(Jd * w * w), ki: sig(Jd * w * w * w / 12), kd: sig(2 * Jd * w),
      kv: sig(wv / 4), kvp: sig(Jd * wv), tn: sig(5000 / wv), vff: 100, tff: 100, tf: sig(App.clamp(100 / wv, 0.5, 2)),
    };
  }
  // stiffness level that belongs to the gains of an axis, or null when they were set by hand.
  // Only the ratios count, they don't depend on the inertia the gains were calculated for.
  function level(c, J, control) {
    const near = (a, b) => Math.abs(a - b) <= 0.02 * Math.abs(b) + 1e-9;
    for (let l = MIN; l <= MAX; l++) {
      const g = gains(1, l);
      if (control === 'cascade' ? ['kv', 'tn', 'vff', 'tff', 'tf'].every(k => near(c[k], g[k])) && c.kvp > 0
        : c.kd > 0 && near(c.kp / c.kd, g.kp / g.kd) && near(c.ki / c.kd, g.ki / g.kd)) return l;
    }
    return null;
  }
  // inertia of axis k in the present position from the model
  function inertia(sim, k) { return App.Robot.massMatrix(sim.rb, Array.from(sim.q))[k * sim.n + k] + sim.cfg[k].motorJ; }

  App.Tune = { gains, level, inertia, MIN, MAX, DEFAULT };
})();

}).call(window);
// ---- sim.js
(function () { const App = window.App;
// Simulation: joint controllers (single-loop PID or industrial cascade), motion profiles, rigid-body dynamics,
// collision protection, alarms, recorder, controller tests and load identification.
'use strict';
(function () {
  const { D, R2D, clamp, V } = App, RB = App.Robot;
  const DT = 0.001, SUB = 2, REC_EVERY = 10, CAP = 60000, NF = 5;
  const round = (x, d) => { const p = 10 ** d; return Math.round(x * p) / p; };
  const sig = (x, s) => (x === 0 ? 0 : Number(x.toPrecision(s)));
  const ceil2 = x => { if (!(x > 0)) return 1; const p = 10 ** (Math.floor(Math.log10(x)) - 1); return Math.ceil(x / p) * p; };

  // default per-axis configuration (UI units: degrees, N·m, kg)
  // gains are tuned for the rated payload (point mass at the TCP), like a real controller
  function defaults(rb) {
    RB.setDynamics(rb, null, rb.payloadMax);
    const q = rb.home, n = rb.n, M0 = RB.massMatrix(rb, q), T = RB.fk(rb, q);
    RB.setDynamics(rb, null, 0);
    return rb.dofs.map((bi, k) => {
      const J = rb.bodies[bi].joint, o = T[bi].t;
      // worst-case static torque: masses at their current distance from the axis line
      const ax = App.M.mv(T[bi].R, J.axis), arm = p => V.len(V.cross(ax, V.sub(p, o)));
      let tg = 0;
      RB.subtree(rb, bi).forEach(b => { tg += rb.dyn.m[b] * RB.G * arm(App.Tf.apply(T[b], rb.dyn.com[b])); });
      if (rb.payloadMax > 0 && RB.subtree(rb, bi).includes(rb.tcp.body)) tg += rb.payloadMax * RB.G * arm(App.Tf.apply(T[rb.tcp.body], rb.tcp.point));
      // (rb.dyn is the payload-free model here, so the payload is added explicitly above)
      const Mkk = Math.max(M0[k * n + k], 1e-6);
      const motorJ = Math.max(0.002, round(0.3 * Mkk, 4));
      // w (for torque and friction) is at least 20 rad/s and is raised (up to 60 rad/s) until the full static load gives
      // less than 2° of P-error. The controller gains come from the same formulas as the tuning (js/tune.js).
      const Jeff = Mkk + motorJ, z = 1;
      const w = clamp(Math.sqrt(tg / (Jeff * 2 * D)), 20, 60);
      const maxTorque = J.effort > 0 ? J.effort : ceil2(2.5 * tg + Jeff * w * w * 0.35 + 0.5);
      const velDeg = (J.velocity > 0 ? J.velocity : 180 * D) * R2D;
      // soft limits rounded inwards to 0.1° so that they always lie inside the hard limits
      const lo = Math.ceil(J.lo * R2D * 10 - 1e-6) / 10, hi = Math.floor(J.hi * R2D * 10 + 1e-6) / 10;
      return Object.assign(App.Tune.gains(Jeff, App.Tune.DEFAULT), {
        sp: round(q[k] * R2D, 1), mode: 'AUTO',
        // acceleration limited so that the inertial lag a / w^2 of the PID loop stays below about 1°
        maxSpeed: round(velDeg * 0.5, 1), maxAccel: round(Math.min(velDeg * 1.5, 400), 0),
        mass: round(rb.bodies[bi].mass || 0, 3), motorJ,
        viscous: J.damping > 0 ? J.damping : sig(0.1 * 2 * z * w * Jeff, 3),
        coulomb: J.friction > 0 ? J.friction : sig(0.01 * maxTorque, 3),
        dist: 0, minDeg: lo, maxDeg: hi, maxTorque, errAlarm: 3, speedWarn: 80,
      });
    });
  }

  class Sim {
    // opt: { cell, tools, tool } workstation, list of tools and active tool number (all optional)
    constructor(rb, cfg, payload = 0, opt = {}) {
      this.rb = rb; this.n = rb.n;
      this.cfg = cfg.map(c => Object.assign({}, c));
      this.payload = payload;
      this.hw = rb.joints.map(j => ({ lo: j.lo * R2D, hi: j.hi * R2D, vel: (j.velocity > 0 ? j.velocity : Math.PI) * R2D }));
      this.q = new Float64Array(this.n); this.qPrev = new Float64Array(this.n); this.qd = new Float64Array(this.n); this.tau = new Float64Array(this.n);
      this.alarms = []; this.events = []; this.alarmSeq = 0;
      this.rec = { t: new Float64Array(CAP), d: new Float32Array(CAP * this.n * NF), head: 0, count: 0 };
      this.stepResult = null; this.control = 'pid'; this.lastLimit = null; this.tune = null;
      this.world = new App.World(rb, opt.cell, opt.tools, opt.tool); this.world.sim = this;
      this.jog = null; // motion by hand, see js/jog.js
      this.col = new App.Collide.Model(rb); this.col.setWorld(this.world);
      this.hit = null; this.limitHit = []; // last collision and soft limits that ended a motion, see refused() and atLimit()
      this.col.onHit = (p, q) => { if (!this.quiet) this.refused(p, q); };
      this.applyDynamics();
      this.reset(true);
    }
    applyDynamics() { this.loadRev = this.world.loadRev; RB.setDynamics(this.rb, this.cfg.map(c => c.mass), this.payload, this.world.loads()); }
    // the weight at the flange changed (tool, held part): the controllers take the new weight over at once
    reload() {
      const q = Array.from(this.q), g0 = RB.gravity(this.rb, q);
      this.applyDynamics();
      RB.gravity(this.rb, q).forEach((g, k) => {
        const s = this.ax[k], c = this.cfg[k], d = g - g0[k];
        if (c.ki > 0) s.I = clamp(s.I + d / c.ki, -c.maxTorque / c.ki, c.maxTorque / c.ki);
        s.Iv = clamp(s.Iv + d * (1 - c.tff / 100), -c.maxTorque, c.maxTorque); s.uf += d;
      });
    }

    // ---------- workstation and tool ----------
    // error text while the tool or the workstation may not be changed, or null
    locked() {
      if (this.jog) return 'The arm is being moved by hand.';
      if (this.ext) return 'A program is running.';
      if (this.tune) return 'Auto-tune is running.';
      if (this.ax.some(a => a.step)) return 'A test is running.';
      if (this.running && (this.ax.some(a => a.refv !== 0) || this.qd.some(v => Math.abs(v) * R2D > 0.2))) return 'Wait until the arm stands still.';
      return null;
    }
    changed(what) { this.reload(); this.lim = null; if (what) this.log('EVENT', -1, what); App.emit('tool'); }
    toolText() { const w = this.world; return `Tool ${w.toolNo}${w.tool ? ` (${w.tool.name})` : ' (flange)'} is active`; }
    // tool change of a running program: no question whether the arm is busy
    changeTool(n) {
      const old = this.world.toolNo, e = this.world.changeAt(this.col, n, Array.from(this.q)); if (e) return e;
      if (n !== old) this.changed(this.toolText());
      return null;
    }
    // tool change by hand; reset() returns to this tool
    setTool(n) {
      const e = (n !== this.world.toolNo && this.locked()) || this.changeTool(n); if (e) return e;
      this.world.startTool = n;
      return null;
    }
    setTools(list) {
      const e = App.Tools.validate(list) || this.locked() || this.world.setTools(list); if (e) return e;
      this.changed('Tools changed');
      return null;
    }
    setCell(cell) {
      const e = App.Cell.validate(cell) || this.locked(); if (e) return e;
      const c = App.Cell.clean(cell);
      if (JSON.stringify(c.objects) === JSON.stringify(this.world.cell.objects)) { this.world.cell = c; this.world.touch(); this.changed(); return null; } // only the name or frames: parts, seams and the gripper stay as they are
      const n = this.world.toolNo, start = this.world.startTool;
      this.world.startTool = n; this.world.setCell(cell); this.world.startTool = start;
      this.changed();
      return null;
    }
    // Independent copy for calculating motions beforehand: first argument of App.Program.plan. q: joint angles [deg], default: present setpoints
    planner(q) {
      const rb = Object.assign({}, this.rb, { scratch: null, _chain: null }), world = this.world.fork(rb), col = this.col.fork(rb, world), rad = a => a.map(x => x * D);
      let now = Array.from(q || this.ax.map(a => a.ref));
      const p = { rb, n: this.n, cfg: this.cfg.map(c => Object.assign({}, c)), col, world, lower: this.lower, 
        // a new pose of the arm lets waiting parts of a conveyor go on
        get q() { return now; }, set q(v) { now = v; world.settle(rad(v)); },
        // setTool: only for calculating with another tool; change: like TOOL in a program, with the room for it
        setTool: n => world.setTool(n), change: n => world.changeAt(col, n, rad(p.q)),
        hand: open => (open && !world.ready('gripper') && world.openHits(col, rad(p.q))) || world.handNow(open, rad(p.q)), setArc: on => world.setArc(on), frame: ref => world.frame(ref, rad(p.q)) };
      if (world.holding) world.holding.T = App.Tf.compose(world.flange(rad(p.q)).body, world.rel);
      world.settle(rad(now));
      return p;
    }

    // ---------- events & alarms ----------
    log(sev, axis, msg) {
      const e = { wall: new Date(), t: this.t || 0, sev, axis: axis < 0 ? '—' : 'J' + (axis + 1), msg };
      this.events.unshift(e);
      if (this.events.length > 500) this.events.length = 500;
      App.emit('log', e);
    }
    raise(type, axis, sev, msg) {
      const key = type + ':' + axis;
      let a = this.alarms.find(x => x.key === key);
      if (a && a.active) return;
      if (a) { a.active = true; a.acked = false; a.msg = msg; a.wall = new Date(); a.t = this.t; }
      else { a = { id: ++this.alarmSeq, key, type, axis, sev, msg, active: true, acked: false, wall: new Date(), t: this.t }; this.alarms.unshift(a); }
      if (type === 'PROG') this.limitText(msg);
      if (type === 'SOFTLIM') this.atLimit(axis, this.q[axis] * R2D < this.cfg[axis].minDeg ? 'lo' : 'hi');
      this.log(sev, axis, msg);
      App.emit('alarms');
    }
    clear(type, axis) {
      const a = this.alarms.find(x => x.key === type + ':' + axis);
      if (!a || !a.active) return;
      a.active = false;
      this.log('EVENT', axis, `Returned to normal: ${a.msg}`);
      if (a.acked) this.alarms.splice(this.alarms.indexOf(a), 1);
      App.emit('alarms');
    }
    ack(id) {
      const a = this.alarms.find(x => x.id === id);
      if (!a || a.acked) return;
      a.acked = true;
      if (!a.active) this.alarms.splice(this.alarms.indexOf(a), 1);
      this.log('EVENT', a.axis, `Acknowledged: ${a.msg}`);
      App.emit('alarms');
    }
    ackAll() { this.alarms.slice().forEach(a => this.ack(a.id)); }
    activeAlarms() { return this.alarms.filter(a => a.active).length; }
    axisAlarm(k) { return this.alarms.some(a => a.axis === k && a.active && a.sev === 'ALARM'); }

    // ---------- where motions end ----------
    // A collision stopped or refused a motion. hit = { pair, kind, t, wall, q }: q [rad] is the pose in which the pair is too close (for App.Collide where()).
    // Collisions that a program or a motion by hand finds while planning with sim.col come here by themselves (col.onHit); questions
    // that aren't motions use sim.planner(), whose collision model doesn't report.
    refused(pair, q, kind = 'refused') {
      this.hit = { pair, kind, t: this.t, wall: performance.now(), q: Array.from(q) };
      if (this.hitDue) return;
      this.hitDue = true; Promise.resolve().then(() => { this.hitDue = false; App.emit('hit'); }); // once for several findings
    }
    // axis k was stopped, cut off or refused at its soft limit; side 'lo' | 'hi'
    atLimit(k, side) { this.limitHit[k] = { side, wall: performance.now() }; }
    // the same from the message of a program or of a motion by hand
    limitText(msg) {
      const m = /J(\d+) is at its soft limit \(|outside the soft limits of J(\d+) \(([-−]?[\d.]+)/.exec(msg || ''); if (!m) return;
      const k = +(m[1] || m[2]) - 1, c = this.cfg[k]; if (!c) return;
      const v = m[3] != null ? Number(m[3].replace('−', '-')) : this.ax[k].ref;
      this.atLimit(k, v - c.minDeg < c.maxDeg - v ? 'lo' : 'hi');
    }

    // ---------- state control ----------
    bumplessIntegrators() {
      const g = RB.gravity(this.rb, Array.from(this.q));
      this.ax.forEach((s, k) => this.seedIntegral(k, g[k] - this.cfg[k].dist, g[k]));
    }
    // integral action that gives the torque u at standstill; ff: torque of the model feedforward
    seedIntegral(k, u, ff) {
      const c = this.cfg[k], s = this.ax[k];
      s.I = c.ki > 0 ? clamp(u / c.ki, -c.maxTorque / c.ki, c.maxTorque / c.ki) : 0;
      s.Iv = clamp(u - ff * c.tff / 100, -c.maxTorque, c.maxTorque); s.uf = u; s.refa = 0; s.rv = s.refv || 0;
    }
    setControl(kind) {
      if (kind === this.control) return;
      this.control = kind;
      const g = RB.gravity(this.rb, Array.from(this.q));
      this.ax.forEach((s, k) => this.seedIntegral(k, this.running ? this.tau[k] : g[k] - this.cfg[k].dist, g[k]));
      this.log('EVENT', -1, `Control type: ${kind === 'cascade' ? 'industrial cascade' : 'single-loop PID'}`);
    }
    reset(silent) {
      const home = this.rb.home, tool = this.world.toolNo;
      if (this.onAbort) this.onAbort('reset');
      if (this.jog) this.jog.abort('reset');
      this.endTune('reset');
      this.ext = false; this.guard = false; this.lim = null;
      if (this.hit) { this.hit = null; App.emit('hit'); }
      this.limitHit = [];
      this.t = 0; this.acc = 0; this.ticks = 0;
      this.running = false;
      this.ax = this.cfg.map((c, k) => {
        const h = clamp(home[k] * R2D, c.minDeg, c.maxDeg);
        this.q[k] = h * D; this.qd[k] = 0; this.tau[k] = 0;
        return { target: h, ref: h, refv: 0, I: 0, out: 0, err: 0, mode: c.mode || 'AUTO', manOut: 0, step: null, timers: {} };
      });
      this.cfg.forEach((c, k) => { c.sp = this.ax[k].target; });
      this.qPrev.set(this.q);
      this.world.reset(); this.applyDynamics();
      this.bumplessIntegrators();
      this.rec.head = 0; this.rec.count = 0;
      this.alarms.filter(a => a.active && a.type !== 'ESTOP').forEach(a => { a.active = false; });
      this.alarms = this.alarms.filter(a => a.active || !a.acked);
      if (!silent) this.log('EVENT', -1, 'Simulation reset to home position');
      App.emit('alarms');
      if (this.world.toolNo !== tool) App.emit('tool');
    }
    start() {
      if (this.estop) return 'Release the E-STOP first.';
      if (this.running) return null;
      this.alarms.filter(a => a.type === 'DYN' && a.active).forEach(a => this.clear('DYN', a.axis));
      this.running = true; this.acc = 0; this.lim = null; this.guard = false;
      this.log('EVENT', -1, 'Simulation started');
      return null;
    }
    stop() {
      if (!this.running) return;
      this.abortStep('simulation stopped'); this.endTune('simulation stopped');
      if (this.jog) this.jog.abort('simulation stopped');
      this.world.setArc(false);
      this.running = false;
      this.log('EVENT', -1, 'Simulation stopped');
    }
    setEstop(on) {
      if (on === !!this.estop) return;
      if (on) {
        this.abortStep('E-STOP'); this.endTune('E-STOP');
        if (this.onAbort) this.onAbort('E-STOP');
        if (this.jog) this.jog.abort('E-STOP');
        this.world.setArc(false);
        this.ext = false;
        this.estop = true; this.running = false;
        this.qd.fill(0); this.tau.fill(0);
        this.ax.forEach(s => { s.out = 0; s.refv = 0; });
        this.raise('ESTOP', -1, 'ALARM', 'E-STOP activated — brakes engaged, drives off');
      } else {
        this.estop = false;
        this.ax.forEach((s, k) => { const pv = this.q[k] * R2D; s.target = pv; s.ref = pv; s.refv = 0; this.cfg[k].sp = pv; });
        this.bumplessIntegrators();
        this.clear('ESTOP', -1);
        this.log('EVENT', -1, 'E-STOP released');
      }
    }
    setTarget(k, deg) {
      const c = this.cfg[k];
      if (this.ext) return this.ax[k].target; // a running program owns the setpoints
      if (this.tune || !Number.isFinite(deg)) return this.ax[k].target;
      let v = clamp(deg, c.minDeg, c.maxDeg);
      this.lastLimit = v !== deg ? 'soft limit' : null;
      if (deg <= c.minDeg) this.atLimit(k, 'lo'); else if (deg >= c.maxDeg) this.atLimit(k, 'hi');
      const r = this.sweep(k, v);
      if (r) { v = r.deg; this.lastLimit = r.why; }
      this.ax[k].target = v; c.sp = v;
      return v;
    }

    // ---------- collisions ----------
    fine(k) { return Math.min(2, 1 / this.col.steps()[k]); } // greatest step for checking a move of axis k [deg]
    // moves axis k in thought from its present position to `to` [deg]; returns { deg: last free position, why } or null when free
    sweep(k, to, step = this.fine(k)) {
      const q = Array.from(this.q), q0 = q[k], q1 = to * D, lim = this.col.limits(q, App.Collide.PLAN), n = Math.ceil(Math.abs(q1 - q0) / (step * D));
      const at = f => { q[k] = q0 + (q1 - q0) * f; return this.col.hit(q, lim); };
      for (let i = 1; i <= n; i++) {
        let p = at(i / n);
        if (!p) continue;
        let a = (i - 1) / n, b = i / n;
        while ((b - a) * Math.abs(q1 - q0) > 0.1 * D) { const m = (a + b) / 2, h = at(m); if (h) { b = m; p = h; } else a = m; }
        const d = (q0 + (q1 - q0) * a) * R2D;
        return { deg: q1 > q0 ? Math.floor(d * 10) / 10 < q0 * R2D ? d : Math.floor(d * 10) / 10 : Math.ceil(d * 10) / 10 > q0 * R2D ? d : Math.ceil(d * 10) / 10, why: this.col.text(p) };
      }
      return null;
    }
    // range of axis k that is free from the present position, all other axes standing still [deg]
    safeRange(k, step = 2) {
      this.quiet = true; // a question, not a motion
      const c = this.cfg[k], a = this.sweep(k, c.minDeg, step), b = this.sweep(k, c.maxDeg, step);
      this.quiet = false;
      return { lo: a ? a.deg : c.minDeg, hi: b ? b.deg : c.maxDeg, loWhy: a ? a.why : 'soft limit', hiWhy: b ? b.why : 'soft limit' };
    }
    busy() {
      if (this.estop) return 'Release the E-STOP first.';
      if (!this.running) return 'Start the simulation first.';
      if (this.jog) return 'The arm is being moved by hand.';
      if (this.ext) return 'A program is running.';
      if (this.tune) return 'Auto-tune is running.';
      if (this.ax.some(a => a.step)) return 'A test is already running.';
      const m = this.ax.findIndex(a => a.mode !== 'AUTO');
      return m >= 0 ? `J${m + 1} is in MANUAL mode. Switch it to AUTO first.` : null;
    }
    // Checks a move of all axes [deg] that starts at from with the speeds v (null = at rest), without starting it: { pair, q [rad] } where
    // links would touch, or null. Looks at every 1.5° and at where the axes would come to rest if they braked there, because the
    // protection does the same.
    wayTo(from, v, to) {
      const col = this.col, q0 = from.map(x => x * D), PLAN = App.Collide.PLAN, was = this.quiet, per = col.steps(), S = from.map((x, k) => ({ ref: x, refv: v ? v[k] : 0, target: to[k] }));
      this.quiet = true; // the caller reports
      try {
        const lim = col.limits(q0, PLAN), end = col.limits(q0, PLAN / 3), T = col.pose(q0);
        // links that are close to each other by design have no planning clearance of their own
        col.pairs.forEach((p, i) => { if (p.e == null && p.m < App.Collide.MARGIN && lim[i] >= p.m) { const m = p.m * 1.6; if (col.pairDist(p, T, m) > m) { lim[i] = m; end[i] = p.m * 1.25; } } });
        let last = from;
        for (let i = 0; i < 60000; i++) {
          S.forEach((x, k) => this.profile(x, this.cfg[k], 0.002));
          const done = S.every(x => x.ref === x.target);
          if (!done && S.reduce((a, x, k) => a + per[k] * Math.abs(x.ref - last[k]), 0) < 0.8 && !S.some((x, k) => Math.abs(x.ref - last[k]) > 1.2)) continue;
          last = S.map(x => x.ref);
          for (const [f, l] of done ? [[0, lim]] : [[0, lim], [0.5, end], [1, end]]) {
            const q = S.map((x, k) => (x.ref + f * x.refv * Math.abs(x.refv) / (2 * this.cfg[k].maxAccel)) * D), pair = col.hit(q, l);
            if (pair) return { pair, q };
          }
          if (done) return null;
        }
        return { pair: null, q: null };
      } finally { this.quiet = was; }
    }
    // point-to-point move of all axes; the move is calculated beforehand and refused when links would touch
    moveTo(deg) {
      const e = this.busy(); if (e) return e;
      for (let k = 0; k < this.n; k++) {
        const c = this.cfg[k];
        if (!(deg[k] >= c.minDeg - 1e-6 && deg[k] <= c.maxDeg + 1e-6)) { this.atLimit(k, deg[k] < c.minDeg ? 'lo' : 'hi'); return `J${k + 1}: ${Number(deg[k]).toFixed(1)}° is outside the soft limits (${c.minDeg}° to ${c.maxDeg}°).`; }
      }
      const w = this.wayTo(this.ax.map(s => s.ref), this.ax.map(s => s.refv), deg);
      if (w) { if (w.pair) this.refused(w.pair, w.q); return w.pair ? `${this.col.text(w.pair)} on the way. Move the axes one by one or over another position.` : 'The move takes too long.'; }
      deg.forEach((v, k) => { this.ax[k].target = v; this.cfg[k].sp = v; });
      return null;
    }
    // speed and acceleration limited reference of one axis
    profile(s, c, dt) {
      const tgt = clamp(s.target, c.minDeg, c.maxDeg), e0 = tgt - s.ref;
      const vdes = Math.sign(e0) * Math.min(c.maxSpeed, Math.sqrt(2 * c.maxAccel * Math.abs(e0)));
      s.refv += clamp(vdes - s.refv, -c.maxAccel * dt, c.maxAccel * dt);
      const nr = s.ref + s.refv * dt;
      if ((tgt - s.ref) * (tgt - nr) <= 0) { s.ref = tgt; s.refv = 0; } else s.ref = nr;
    }
    // every 4 ms while moving: stops the arm in time when the braking distance would end in a collision
    protect() {
      const n = this.n, q = this.q, qd = this.qd;
      let vmax = 0; for (let k = 0; k < n; k++) vmax = Math.max(vmax, Math.abs(qd[k]) * R2D, Math.abs(this.ax[k].refv));
      if (vmax < 0.2) { this.lim = null; this.guard = false; return; }
      if (this.col.sync() || !this.lim) this.lim = this.col.limits(Array.from(this.qPrev)); // also after a part was gripped or put down
      // last barrier: brakes on while there is still a gap (links never touch)
      const soon = Array.from(q, (x, k) => x + qd[k] * 0.006), now = this.col.hit(soon, this.lim, 0.35);
      if (now) { this.refused(now, soon, 'stopped'); this.brake(now); return; }
      if (this.guard) return;
      // braking path of the setpoints and of the arm itself
      const ends = [[], []];
      for (let k = 0; k < n; k++) {
        const s = this.ax[k], a = this.cfg[k].maxAccel, checked = this.ext || s.step && s.step.kind === 'step'; // these paths were checked beforehand
        // an axis that follows its setpoint closely stops with it
        const follows = s.mode === 'AUTO' && Math.abs(s.ref - q[k] * R2D) < this.cfg[k].errAlarm;
        const own = q[k] + qd[k] * (0.012 + (checked || follows ? 0 : Math.abs(qd[k]) * R2D / (2 * a)));
        ends[0].push(own); ends[1].push(checked || s.mode === 'MAN' ? own : (s.ref + s.refv * Math.abs(s.refv) / (2 * a)) * D);
      }
      let near = null, at = null;
      for (const e of this.ext ? [ends[0]] : ends) for (const f of [1, 0.5]) if (!near) { at = e.map((x, k) => q[k] + (x - q[k]) * f); near = this.col.hit(at, this.lim); }
      if (!near) return;
      this.refused(near, at, 'stopped');
      this.guard = true;
      this.halt('collision protection');
      this.raise('COLL', -1, 'ALARM', `Motion stopped: ${this.col.text(near)}`); this.clear('COLL', -1);
    }
    // controlled stop of all axes on their acceleration limit
    halt(reason) {
      this.abortStep(reason); this.endTune(reason);
      if (this.onAbort) this.onAbort(reason);
      if (this.jog) this.jog.abort(reason);
      this.world.setArc(false);
      this.ext = false;
      this.ax.forEach((s, k) => {
        if (s.mode === 'MAN') { this.setMode(k, 'AUTO'); s.refv = clamp(this.qd[k] * R2D, -this.hw[k].vel, this.hw[k].vel); }
        s.target = clamp(s.ref + s.refv * Math.abs(s.refv) / (2 * this.cfg[k].maxAccel), this.cfg[k].minDeg, this.cfg[k].maxDeg);
        this.cfg[k].sp = s.target;
      });
    }
    brake(p) {
      const text = this.col.text(p).replace('would hit', 'came too close to');
      this.halt('collision');
      this.qd.fill(0); this.running = false;
      this.ax.forEach((s, k) => { const pv = this.q[k] * R2D; s.ref = pv; s.refv = 0; s.target = clamp(pv, this.cfg[k].minDeg, this.cfg[k].maxDeg); this.cfg[k].sp = s.target; });
      this.bumplessIntegrators();
      this.raise('COLL', -1, 'ALARM', `${text}. Brakes on, simulation stopped`); this.clear('COLL', -1);
    }
    setMode(k, mode) {
      const s = this.ax[k], c = this.cfg[k];
      if (s.mode === mode) return;
      this.abortStep('mode change', k); this.endTune('mode change');
      if (mode === 'MAN') {
        // bumpless: start from the output the PID would give now (also valid before the first tick)
        const u = this.control === 'cascade' ? (this.running ? this.tau[k] : s.uf) : c.kp * (s.ref - this.q[k] * R2D) + c.ki * s.I + c.kd * (s.refv - this.qd[k] * R2D);
        s.manOut = clamp(clamp(u, -c.maxTorque, c.maxTorque) / c.maxTorque * 100, -100, 100);
      }
      else {
        const pv = this.q[k] * R2D;
        s.target = clamp(pv, c.minDeg, c.maxDeg); s.ref = pv; s.refv = 0; c.sp = s.target;
        this.seedIntegral(k, this.tau[k], RB.gravity(this.rb, Array.from(this.q))[k]);
      }
      s.mode = mode; c.mode = mode;
      this.log('EVENT', k, `Mode changed to ${mode === 'MAN' ? 'MANUAL' : 'AUTO'}`);
    }
    setManual(k, pct) { this.ax[k].manOut = clamp(pct, -100, 100); }
    setPayload(kg) { this.endTune('payload changed'); this.payload = Math.max(0, kg); this.applyDynamics(); }
    // replace configuration (after Apply); keeps the integral action continuous
    setConfig(cfg) {
      this.endTune('parameters changed');
      cfg.forEach((c, k) => {
        const old = this.cfg[k], s = this.ax[k];
        if (old.ki > 0 && c.ki > 0) s.I = s.I * old.ki / c.ki;
        else if (c.ki > 0 && !(old.ki > 0)) s.I = this.tau[k] / c.ki;
        else s.I = 0;
        if (c.ki > 0) s.I = clamp(s.I, -c.maxTorque / c.ki, c.maxTorque / c.ki);
        const next = Object.assign({}, c, { mode: s.mode });
        this.cfg[k] = next;
        s.target = clamp(s.target, next.minDeg, next.maxDeg); next.sp = s.target;
      });
      this.applyDynamics();
    }

    // ---------- step test ----------
    startStepTest(k, step, dur) { return this.startTest(k, { kind: 'step', size: step, dur }); }
    // kind 'step': the setpoint jumps; 'move': normal speed and acceleration limited motion
    startTest(k, { kind, size: step, dur }) {
      const s = this.ax[k], c = this.cfg[k], e = this.busy();
      if (e) return e;
      if (!(Math.abs(step) > 0)) return 'The size must not be zero.';
      if (!(dur >= 0.2 && dur <= 30)) return 'Duration must be between 0.2 s and 30 s.';
      const p0 = this.q[k] * R2D;
      if (p0 + step < c.minDeg || p0 + step > c.maxDeg) this.atLimit(k, step < 0 ? 'lo' : 'hi');
      if (p0 + step < c.minDeg || p0 + step > c.maxDeg) return `Target ${(p0 + step).toFixed(1)}° is outside the soft limits of J${k + 1}.`;
      // a raw step overshoots: keep 15 % more room (at most 10°)
      const over = kind === 'step' ? Math.sign(step) * Math.min(10, Math.abs(step) * 0.15) : 0, hit = this.sweep(k, clamp(p0 + step + over, c.minDeg, c.maxDeg));
      if (hit) {
        const room = Math.max(0, Math.abs(hit.deg - p0)), max = Math.floor((kind === 'step' ? Math.max(room / 1.15, room - 10) : room) * 10) / 10;
        return `Not allowed: ${this.lower(hit.why)}. ${max > 0.5 ? `The largest ${kind === 'step' ? 'step' : 'move'} in this direction is ${step > 0 ? '+' : '−'}${max}°.` : 'There is no room in this direction.'}`;
      }
      if (kind === 'move') { // long enough for the motion plus 0.5 s
        const A = Math.abs(step), v = c.maxSpeed, a = c.maxAccel;
        dur = Math.min(60, Math.max(dur, (A > v * v / a ? A / v + v / a : 2 * Math.sqrt(A / a)) + 0.5));
      }
      s.step = { k, kind, p0, step, dur, t0: this.t, ts: [], ys: [], rs: [], us: [] };
      if (kind === 'step') { s.ref = p0 + step; s.refv = 0; s.rv = 0; } else { s.target = p0 + step; c.sp = s.target; }
      this.log('EVENT', k, `${kind === 'step' ? 'Step' : 'Move'} test started: ${step > 0 ? '+' : ''}${step}° for ${dur.toFixed(1)} s`);
      return null;
    }
    lower(t) { return t[0].toLowerCase() + t.slice(1); }
    abortStep(reason, only) {
      this.ax && this.ax.forEach((s, k) => {
        if (!s.step || (only != null && only !== k)) return;
        const pv = this.q[k] * R2D;
        s.step = null; s.target = clamp(pv, this.cfg[k].minDeg, this.cfg[k].maxDeg); s.ref = pv; s.refv = 0; this.cfg[k].sp = s.target;
        this.log('EVENT', k, `Test aborted (${reason})`);
        App.emit('step', null);
      });
    }
    finishStep(k) {
      const s = this.ax[k], st = s.step, A = Math.abs(st.step), sg = Math.sign(st.step);
      const ys = st.ys.map(v => v * sg), ts = st.ts, N = ys.length;
      let peak = -Infinity; ys.forEach(v => { if (v > peak) peak = v; });
      const t10 = ts[ys.findIndex(v => v >= 0.1 * A)], t90 = ts[ys.findIndex(v => v >= 0.9 * A)];
      const move = st.kind === 'move', band = move ? 0.05 : 0.02 * A;
      // a move is settled from the moment the setpoint has arrived
      const arrive = move ? Math.max(0, st.rs.findIndex(v => Math.abs(v - st.step) < 1e-6)) : 0;
      let follow = 0; for (let i = 0; i < N; i++) follow = Math.max(follow, Math.abs(st.rs[i] - st.ys[i]));
      let last = -1;
      for (let i = 0; i < N; i++) if (Math.abs(ys[i] - A) > band) last = i;
      const settle = last === N - 1 ? null : (last < 0 ? 0 : Math.max(0, ts[last + 1] - ts[arrive]));
      const tail = ys.slice(Math.floor(N * 0.9));
      const fin = tail.reduce((a, b) => a + b, 0) / Math.max(1, tail.length);
      this.stepResult = {
        kind: st.kind, control: this.control, follow, rs: st.rs,
        axis: k, step: st.step, dur: st.dur, ts: st.ts, ys: st.ys, us: st.us,
        overshoot: Math.max(0, (peak - A) / A * 100),
        rise: !move && t10 != null && t90 != null ? t90 - t10 : null,
        settle, sse: Math.abs(A - fin),
      };
      s.step = null; s.target = st.p0 + st.step; s.ref = s.target; s.refv = 0; this.cfg[k].sp = s.target;
      this.log('EVENT', k, `${move ? 'Move' : 'Step'} test finished: overshoot ${this.stepResult.overshoot.toFixed(1)} %, settling ${settle == null ? 'not reached' : settle.toFixed(2) + ' s'}`);
      App.emit('step', this.stepResult);
    }

    // ---------- load identification (auto-tune) ----------
    // The axis swings a few degrees with two frequencies; torque = J a + B w + C sign(w) + g0 + g1 (q - q0) is fitted.
    startTune(k) {
      const e = this.busy(); if (e) return e;
      const c = this.cfg[k], p0 = this.q[k] * R2D, r = this.safeRange(k, this.fine(k));
      const room = Math.min(p0 - r.lo, r.hi - p0) - 1;
      const A = Math.min(6, room, 6 * c.maxAccel / 380, 6 * c.maxSpeed / 45);
      if (!(A >= 1)) return `J${k + 1} needs at least 2° of free travel in both directions. Move it away from ${p0 - r.lo < r.hi - p0 ? r.loWhy === 'soft limit' ? 'the soft limit' : 'the obstacle' : r.hiWhy === 'soft limit' ? 'the soft limit' : 'the obstacle'} first.`;
      this.tune = { k, A, p0: this.ax[k].ref, t: 0, T: 4, N: new Float64Array(25), y: new Float64Array(5), n: 0, s: 0, ss: 0, w: 0 };
      this.log('EVENT', k, 'Auto-tune started');
      return null;
    }
    get tuning() { return this.tune ? this.tune.k : -1; }
    stopTune() { this.endTune('cancelled'); }
    endTune(reason) {
      const u = this.tune; if (!u) return;
      this.tune = null;
      const s = this.ax[u.k];
      s.target = clamp(s.ref, this.cfg[u.k].minDeg, this.cfg[u.k].maxDeg); this.cfg[u.k].sp = s.target;
      if (reason) { this.log('EVENT', u.k, `Auto-tune aborted (${reason})`); App.emit('tune', { axis: u.k, error: reason }); return; }
      const x = App.solve(u.N, u.y, 5);
      const res = x ? u.yy - x.reduce((a, v, i) => a + v * u.y[i], 0) : NaN, fit = x ? 1 - res / Math.max(1e-12, u.yy - u.s * u.s / u.n) : 0;
      if (!x || !(x[0] > 0) || !(fit > 0.5)) { this.log('EVENT', u.k, 'Auto-tune failed'); App.emit('tune', { axis: u.k, error: 'The load could not be identified. Increase the torque limit or the acceleration and try again.' }); return; }
      const out = { axis: u.k, J: x[0], viscous: Math.max(0, x[1]), coulomb: Math.max(0, x[2]), gravity: Math.abs(x[3]), fit: clamp(fit, 0, 1) };
      this.log('EVENT', u.k, `Auto-tune finished: inertia ${out.J.toPrecision(3)} kg·m²`);
      App.emit('tune', out);
    }
    tuneRef() {
      const u = this.tune, s = this.ax[u.k], T = u.T;
      const f = t => { const env = Math.min(1, t / 0.5, (T - t) / 0.5), e = env * env * (3 - 2 * env); return e * u.A * (0.6 * Math.sin(2 * Math.PI * 0.8 * t) + 0.4 * Math.sin(2 * Math.PI * 1.7 * t)); };
      u.t += DT;
      if (u.t >= T) { s.ref = u.p0; s.refv = 0; this.endTune(null); return; }
      s.ref = u.p0 + f(u.t); s.refv = (f(Math.min(T, u.t + 5e-4)) - f(u.t - 5e-4)) / 1e-3;
    }
    tuneSample(w0) {
      const u = this.tune, k = u.k; if (u.t < 0.3 || u.t > u.T - 0.2) return;
      const w = this.qd[k], a = (w - w0) / DT, wm = (w + w0) / 2, y = this.tau[k], r = [a, wm, Math.tanh(wm / 0.02), 1, this.q[k] - u.p0 * D];
      for (let i = 0; i < 5; i++) { u.y[i] += r[i] * y; for (let j = 0; j < 5; j++) u.N[i * 5 + j] += r[i] * r[j]; }
      u.n++; u.s += y; u.yy = (u.yy || 0) + y * y;
    }

    // ---------- integration ----------
    // realDt: elapsed wall time [s]; the simulation time advances by realDt * timeScale
    advance(realDt) {
      if (!this.running || this.estop) return 0;
      this.acc += Math.min(realDt, 0.1) * (this.timeScale || 1);
      let k = 0;
      while (this.acc >= DT && k < 600) { this.tick(); this.acc -= DT; k++; }
      if (k >= 600) this.acc = 0;
      return k;
    }
    tick() {
      const n = this.n, q = this.q, qd = this.qd, tau = this.tau, rb = this.rb;
      // program runner (sets ref / refv of all axes while it owns them: this.ext)
      if (this.hook) this.hook(this);
      const jog = this.jog;
      if (jog) { jog.update(this); if (jog !== this.jog) this.limitText(jog.why); }
      if (!this.running) return;
      if (this.world.loadRev !== this.loadRev) this.reload();
      if (this.tune) this.tuneRef();
      if (this.ticks % 4 === 0) { this.protect(); if (!this.running) return; }
      const L = RB.massMatrix(rb, q), b0 = RB.bias(rb, q, qd), cas = this.control === 'cascade';
      for (let k = 0; k < n; k++) L[k * n + k] += this.cfg[k].motorJ + 1e-9;
      // references (1 kHz)
      for (let k = 0; k < n; k++) {
        const s = this.ax[k];
        if (s.mode === 'MAN') { s.refa = 0; s.rv = 0; continue; }
        if ((!s.step || s.step.kind === 'move') && !this.ext && !(this.tune && this.tune.k === k)) this.profile(s, this.cfg[k], DT);
        const lim = 3 * this.cfg[k].maxAccel;
        s.refa += (clamp((s.refv - s.rv) / DT, -lim, lim) - s.refa) * 0.25; s.rv = s.refv;
      }
      // controllers (1 kHz)
      for (let k = 0; k < n; k++) {
        const c = this.cfg[k], s = this.ax[k], pv = q[k] * R2D, pvd = qd[k] * R2D;
        // drives limit the speed: the accelerating torque fades out just above the rated speed
        const fade = u => (Math.sign(u) === Math.sign(pvd) ? u * clamp((1.1 - Math.abs(pvd) / this.hw[k].vel) / 0.1, 0, 1) : u);
        if (s.mode === 'MAN') {
          tau[k] = fade(s.manOut / 100 * c.maxTorque); s.out = tau[k] / c.maxTorque * 100;
          s.ref = pv; s.refv = 0; s.target = clamp(pv, c.minDeg, c.maxDeg); c.sp = s.target; s.err = 0;
          continue;
        }
        const e = s.ref - pv, ed = s.refv - pvd;
        if (cas) {
          // industrial cascade: position P loop -> speed PI loop -> torque, with speed and model feedforward
          const vmax = 1.2 * this.hw[k].vel, ev = clamp(c.kv * e + c.vff / 100 * s.refv, -vmax, vmax) - pvd;
          let ff = 0;
          if (c.tff > 0) {
            ff = b0[k] + c.viscous * s.refv * D + c.coulomb * Math.tanh(s.refv * D / 0.02);
            for (let j = 0; j < n; j++) ff += L[k * n + j] * this.ax[j].refa * D;
            ff *= c.tff / 100;
          }
          const u = c.kvp * ev + s.Iv + ff, tq = clamp(u, -c.maxTorque, c.maxTorque);
          if (!(tq !== u && Math.sign(u) === Math.sign(ev))) s.Iv = clamp(s.Iv + c.kvp * ev * DT * 1000 / c.tn, -c.maxTorque, c.maxTorque);
          s.uf += (tq - s.uf) * DT / (DT + c.tf / 1000);
          tau[k] = fade(s.uf); s.out = tau[k] / c.maxTorque * 100; s.err = e;
          continue;
        }
        const u = c.kp * e + c.ki * s.I + c.kd * ed;
        const tq = clamp(u, -c.maxTorque, c.maxTorque);
        if (!(tq !== u && Math.sign(u) === Math.sign(e))) s.I += e * DT;
        if (c.ki > 0) s.I = clamp(s.I, -c.maxTorque / c.ki, c.maxTorque / c.ki);
        tau[k] = fade(tq); s.uf = tq; s.out = tau[k] / c.maxTorque * 100; s.err = e;
      }
      // dynamics: M(q) qdd = tau + tau_ext - friction - bias, semi-implicit Euler with SUB sub-steps
      if (!RB.cholesky(L, n)) { this.running = false; this.raise('DYN', -1, 'ALARM', 'Dynamics error: mass matrix is not positive definite'); return; }
      const h = DT / SUB, b = b0, w0 = this.tune ? qd[this.tune.k] : 0, net = new Array(n), qdd = new Array(n);
      for (let sub = 0; sub < SUB; sub++) {
        if (sub) RB.bias(rb, q, qd, b);
        for (let k = 0; k < n; k++) {
          const c = this.cfg[k];
          net[k] = tau[k] + c.dist - c.viscous * qd[k] - c.coulomb * Math.tanh(qd[k] / 0.02) - b[k];
        }
        RB.cholSolve(L, n, net, qdd);
        for (let k = 0; k < n; k++) {
          qd[k] += qdd[k] * h; q[k] += qd[k] * h;
          const lo = this.hw[k].lo * D, hi = this.hw[k].hi * D;
          if (q[k] < lo) { q[k] = lo; if (qd[k] < 0) qd[k] = 0; }
          if (q[k] > hi) { q[k] = hi; if (qd[k] > 0) qd[k] = 0; }
        }
      }
      for (let k = 0; k < n; k++) if (!Number.isFinite(q[k]) || !Number.isFinite(qd[k]) || Math.abs(qd[k]) * R2D > 10 * this.hw[k].vel) {
        // numerical instability (e.g. extreme gains): restore the last good state and stop
        q.set(this.qPrev); qd.fill(0); tau.fill(0);
        this.running = false;
        this.raise('DYN', k, 'ALARM', `Simulation unstable on J${k + 1} — check the gains, friction and motor inertia; simulation stopped`);
        this.abortStep('instability'); this.endTune('instability');
        if (this.onAbort) this.onAbort('instability');
        if (this.jog) this.jog.abort('instability');
        this.world.setArc(false);
        this.ext = false;
        this.ax.forEach((s, i) => { const pv = q[i] * R2D; s.ref = pv; s.refv = 0; s.target = clamp(pv, this.cfg[i].minDeg, this.cfg[i].maxDeg); this.cfg[i].sp = s.target; });
        this.bumplessIntegrators();
        return;
      }
      if (this.tune) this.tuneSample(w0);
      this.qPrev.set(q);
      this.t += DT; this.ticks++;
      this.world.update(this);
      // step test sampling
      this.ax.forEach((s, k) => {
        if (!s.step) return;
        const st = s.step;
        st.ts.push(this.t - st.t0); st.ys.push(q[k] * R2D - st.p0); st.us.push(s.out); st.rs.push(s.ref - st.p0);
        if (this.t - st.t0 >= st.dur - 1e-9) this.finishStep(k);
      });
      this.checkAlarms();
      if (this.ticks % REC_EVERY === 0) this.record();
    }
    checkAlarms() {
      const n = this.n;
      for (let k = 0; k < n; k++) {
        const c = this.cfg[k], s = this.ax[k], pv = this.q[k] * R2D, v = Math.abs(this.qd[k] * R2D), vl = this.hw[k].vel;
        this.cond(k, 'POSERR', s.mode === 'AUTO' && !(s.step && s.step.kind === 'step') && Math.abs(s.err) > c.errAlarm, Math.abs(s.err) < 0.9 * c.errAlarm, 0.2, 'ALARM',
          () => `Position error ${Math.abs(s.err).toFixed(2)}° exceeds limit ${c.errAlarm}°`);
        this.cond(k, 'SAT', Math.abs(s.out) >= 99.9, Math.abs(s.out) < 95, 0.5, 'ALARM', () => `Output saturated at 100 % — torque limit ${c.maxTorque} N·m reached`);
        this.cond(k, 'SPEED', v > c.speedWarn / 100 * vl, v < 0.95 * c.speedWarn / 100 * vl, 0.1, 'WARNING',
          () => `Speed ${v.toFixed(1)} °/s above ${c.speedWarn} % of joint limit ${vl.toFixed(0)} °/s`);
        this.cond(k, 'SOFTLIM', pv < c.minDeg - 0.5 || pv > c.maxDeg + 0.5, pv >= c.minDeg - 0.2 && pv <= c.maxDeg + 0.2, 0.05, 'ALARM',
          () => `Position ${pv.toFixed(1)}° is outside the soft limits (${App.fmt(c.minDeg, 1)}° to ${App.fmt(c.maxDeg, 1)}°)`);
      }
    }
    cond(k, type, on, off, delay, sev, msg) {
      const s = this.ax[k];
      const active = this.alarms.some(a => a.key === type + ':' + k && a.active);
      if (on) {
        s.timers[type] = (s.timers[type] || 0) + DT;
        if (!active && s.timers[type] >= delay) this.raise(type, k, sev, msg());
      } else {
        s.timers[type] = 0;
        if (active && off) this.clear(type, k);
      }
    }
    record() {
      const r = this.rec, n = this.n, i = r.head;
      r.t[i] = this.t;
      const o = i * n * NF;
      for (let k = 0; k < n; k++) {
        const s = this.ax[k];
        r.d[o + k * NF] = s.ref; r.d[o + k * NF + 1] = this.q[k] * R2D; r.d[o + k * NF + 2] = s.out;
        r.d[o + k * NF + 3] = this.qd[k] * R2D; r.d[o + k * NF + 4] = this.tau[k];
      }
      r.head = (i + 1) % CAP; r.count = Math.min(CAP, r.count + 1);
    }
    // iterate recorded samples (oldest first) with t >= tFrom
    // recorded joint positions [deg] at time t (nearest sample), or null
    sampleAt(t) {
      const r = this.rec, n = this.n;
      if (!r.count) return null;
      const start = (r.head - r.count + CAP) % CAP, at = j => r.t[(start + j) % CAP];
      let lo = 0, hi = r.count - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (at(mid) < t) lo = mid + 1; else hi = mid; }
      const i = (start + lo) % CAP, out = [];
      for (let k = 0; k < n; k++) out.push(r.d[i * n * NF + k * NF + 1]);
      return { t: r.t[i], q: out };
    }
    recRange() {
      const r = this.rec;
      if (!r.count) return null;
      const start = (r.head - r.count + CAP) % CAP;
      return [r.t[start], r.t[(start + r.count - 1) % CAP]];
    }
    forEachSample(tFrom, fn) {
      const r = this.rec, n = this.n;
      const start = (r.head - r.count + CAP) % CAP;
      for (let j = 0; j < r.count; j++) {
        const i = (start + j) % CAP;
        if (r.t[i] < tFrom) continue;
        fn(r.t[i], r.d, i * n * NF);
      }
    }
    csv() {
      const n = this.n, names = this.rb.joints.map((j, k) => 'J' + (k + 1));
      const head = ['time_s'].concat(...names.map(a => [`${a}_sp_deg`, `${a}_pv_deg`, `${a}_out_pct`, `${a}_vel_degps`, `${a}_torque_Nm`]));
      const lines = [head.join(',')];
      this.forEachSample(-Infinity, (t, d, o) => {
        const row = [t.toFixed(3)];
        for (let k = 0; k < n * NF; k++) row.push(d[o + k].toFixed(4));
        lines.push(row.join(','));
      });
      return lines.join('\n') + '\n';
    }
    snapshot(k) {
      const s = this.ax[k];
      return { target: s.target, ref: s.ref, pv: this.q[k] * R2D, pvd: this.qd[k] * R2D, out: s.out, tau: this.tau[k], err: s.ref - this.q[k] * R2D, mode: s.mode, manOut: s.manOut, step: !!s.step };
    }
  }

  App.Sim = { Sim, defaults, DT, NF };
})();

}).call(window);
// ---- program.js
(function () { const App = window.App;
// Robot programs in an INFORM-like job language (as in MotoSim / Yaskawa teach pendants):
//   MOVJ P001 VJ=25.00     joint interpolation, VJ in % of the axis max speeds
//   MOVL P002 V=200.0      linear TCP motion, V in mm/s
//   MOVC P003 V=150.0      circular motion: three or more consecutive MOVC lines (start, middle, end, [middle, end] ...)
//   IMOV X=0.0 Y=0.0 Z=50.0 V=100.0   relative straight motion in the selected frame (X Y Z in mm, RX RY RZ in degrees)
//   TOOL 1 / FRAME BASE|TOOL|UF1 / SHIFT X=60.0 Y=0.0 Z=0.0 / SHIFT OFF
//   HAND OPEN|CLOSE / ARCON / ARCOF / TIMER T=0.50 / MSG text
//   SET B001 0 / INC B001 / DEC B001 / *LABEL / JUMP *LABEL [IF B001<4]
//   CALL NAME / RET / NOP / END / ' comment
// Positions (P###) are stored as joint angles in degrees, like taught pendant positions.
'use strict';
(function () {
  const { D, R2D, clamp, V, M } = App, K = App.Kin;
  const DT = App.Sim.DT;
  const A_LIN = 2000, W_ROT = 180, A_ROT = 720; // mm/s², °/s, °/s² for Cartesian moves
  const QU = u => u * u * u * (10 - 15 * u + 6 * u * u), DQU = u => 30 * u * u * (1 - u) * (1 - u);
  const PNAME = /^P\d{3}$/;
  const COUNTERS = 100, VMIN = -32768, VMAX = 32767, DEPTH = 10, GUARD = 100000; // GUARD: instructions without motion in a row
  const NO_MOTION = 'Endless loop without any motion or TIMER';

  // ---------- parser ----------
  const EXAMPLE = {
    MOVJ: 'MOVJ P001 VJ=25.00', MOVL: 'MOVL P001 V=100.0', MOVC: 'MOVC P001 V=100.0', TIMER: 'TIMER T=1.00', JUMP: 'JUMP *LABEL',
    IMOV: 'IMOV X=0.0 Y=0.0 Z=50.0 V=100.0', TOOL: 'TOOL 1', FRAME: 'FRAME UF1', SHIFT: 'SHIFT X=60.0 Y=0.0 Z=0.0', HAND: 'HAND CLOSE',
    ARCON: 'ARCON', ARCOF: 'ARCOF', SET: 'SET B001 0', INC: 'INC B001', DEC: 'DEC B001', CALL: 'CALL HOME', RET: 'RET', MSG: 'MSG Part finished',
    NOP: 'NOP', END: 'END',
  };
  const HINT = { // more than the example where it helps
    IMOV: 'IMOV X=0.0 Y=0.0 Z=50.0 V=100.0 (any of X Y Z in mm, RX RY RZ in degrees; V at the end)',
    FRAME: 'FRAME UF1 (or BASE, TOOL)', SHIFT: 'SHIFT X=60.0 Y=0.0 Z=0.0 or SHIFT OFF', HAND: 'HAND OPEN or HAND CLOSE', TOOL: 'TOOL 1 (0 = flange, at most 7)',
    JUMP: 'JUMP *LABEL or JUMP *LABEL IF B001<4',
  };
  const WORD = new RegExp(`^(${Object.keys(EXAMPLE).join('|')})\\b`);
  const callKey = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); // program names are not case-sensitive

  // "X=1.0 RZ=-5" → { X:1, RZ:-5 } or null
  function axisWords(t, allowed) {
    const out = {};
    for (const w of t.split(' ')) {
      const m = /^([A-Z]{1,2})=([+-]?\d+(?:\.\d+)?)$/.exec(w);
      if (!m || !allowed.includes(m[1]) || m[1] in out) return null;
      out[m[1]] = +m[2];
    }
    return out;
  }
  const AX3 = ['X', 'Y', 'Z'], AX6 = AX3.concat('RX', 'RY', 'RZ');

  function parse(src, pos) {
    const ins = [], labels = {}, errors = [];
    const lines = String(src).replace(/\r/g, '').split('\n');
    lines.forEach((raw, li) => {
      const t = raw.replace(/\s+/g, ' ').trim(), U = t.toUpperCase();
      if (!t || t.startsWith("'")) return;
      const err = m => errors.push({ line: li, msg: m });
      const wrong = op => err(`Wrong syntax. Use e.g. ${HINT[op] || EXAMPLE[op]}`);
      const counter = b => { if (+b.slice(1) >= COUNTERS) err(`Counter ${b} does not exist. Use B000 to B099`); return +b.slice(1); };
      const whole = x => { const v = +x; if (!(v >= VMIN && v <= VMAX)) err(`The number must be between ${VMIN} and ${VMAX}`); return v; };
      let m;
      if ((m = /^\*([A-Z0-9_]{1,12})$/.exec(U))) {
        if (labels[m[1]] != null) err(`Label *${m[1]} is defined twice`);
        labels[m[1]] = ins.length; ins.push({ line: li, op: 'LABEL', label: m[1] });
        return;
      }
      if (U[0] === '*') { err('Wrong label. Use * and 1 to 12 letters, digits or _, e.g. *LOOP'); return; }
      const w = WORD.exec(U), op = w && w[1], rest = op ? U.slice(op.length).trim() : '';
      switch (op) {
        case 'MOVJ':
          if (!(m = /^(P\d{3}) VJ=(\d+(?:\.\d+)?)$/.exec(rest))) { wrong(op); break; }
          if (!(+m[2] >= 0.01 && +m[2] <= 100)) err('VJ must be between 0.01 and 100 %');
          ins.push({ line: li, op, p: m[1], v: +m[2] }); break;
        case 'MOVL': case 'MOVC':
          if (!(m = /^(P\d{3}) V=(\d+(?:\.\d+)?)$/.exec(rest))) { wrong(op); break; }
          if (!(+m[2] >= 0.1 && +m[2] <= 2000)) err('V must be between 0.1 and 2000 mm/s');
          ins.push({ line: li, op, p: m[1], v: +m[2] }); break;
        case 'IMOV': {
          m = /^(.+) V=(\d+(?:\.\d+)?)$/.exec(rest);
          const a = m && axisWords(m[1], AX6);
          if (!a) { wrong(op); break; }
          if (!(+m[2] >= 0.1 && +m[2] <= 2000)) err('V must be between 0.1 and 2000 mm/s');
          const d = AX6.map(k => a[k] || 0);
          if (d.slice(0, 3).some(x => Math.abs(x) > 10000)) err('X, Y and Z must be between -10000 and 10000 mm');
          if (d.slice(3).some(x => Math.abs(x) > 360)) err('RX, RY and RZ must be between -360 and 360°');
          ins.push({ line: li, op, d, v: +m[2] }); break;
        }
        case 'TIMER':
          if (!(m = /^T=(\d+(?:\.\d+)?)$/.exec(rest))) { wrong(op); break; }
          if (!(+m[1] >= 0.01 && +m[1] <= 600)) err('T must be between 0.01 and 600 s');
          ins.push({ line: li, op, t: +m[1] }); break;
        case 'TOOL':
          if (!/^[0-7]$/.test(rest)) { wrong(op); break; }
          ins.push({ line: li, op, n: +rest }); break;
        case 'FRAME':
          if (!/^(BASE|TOOL|UF[1-9])$/.test(rest)) { wrong(op); break; }
          ins.push({ line: li, op, ref: rest }); break;
        case 'SHIFT': {
          if (rest === 'OFF') { ins.push({ line: li, op, off: true }); break; }
          const a = axisWords(rest, AX3);
          if (!a) { wrong(op); break; }
          const d = AX3.map(k => a[k] || 0);
          if (d.some(x => Math.abs(x) > 10000)) err('X, Y and Z must be between -10000 and 10000 mm');
          ins.push({ line: li, op, d }); break;
        }
        case 'HAND':
          if (rest !== 'OPEN' && rest !== 'CLOSE') { wrong(op); break; }
          ins.push({ line: li, op, open: rest === 'OPEN' }); break;
        case 'SET':
          if (!(m = /^(B\d{3}) ([+-]?\d+)$/.exec(rest))) { wrong(op); break; }
          ins.push({ line: li, op, b: counter(m[1]), v: whole(m[2]) }); break;
        case 'INC': case 'DEC':
          if (!/^B\d{3}$/.test(rest)) { wrong(op); break; }
          ins.push({ line: li, op, b: counter(rest) }); break;
        case 'JUMP':
          if ((m = /^\*([A-Z0-9_]{1,12})$/.exec(rest))) ins.push({ line: li, op, label: m[1] });
          else if ((m = /^\*([A-Z0-9_]{1,12}) IF (B\d{3}) ?(<>|<=|>=|=|<|>) ?(?:(B\d{3})|([+-]?\d+))$/.exec(rest))) {
            ins.push({ line: li, op, label: m[1], cond: { a: counter(m[2]), cmp: m[3], b: m[4] ? counter(m[4]) : null, v: m[4] ? 0 : whole(m[5]) } });
          } else wrong(op);
          break;
        case 'CALL': {
          const name = t.slice(4).trim();
          if (!name || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/.test(name)) { wrong(op); break; }
          ins.push({ line: li, op, name }); break;
        }
        case 'MSG': {
          const text = raw.trim().slice(3).trim();
          if (!text) { wrong(op); break; }
          if (text.length > 120) err('The text can have at most 120 characters');
          ins.push({ line: li, op, text: text.slice(0, 120) }); break;
        }
        case 'ARCON': case 'ARCOF': case 'RET': case 'NOP': case 'END':
          if (rest) { wrong(op); break; }
          ins.push({ line: li, op }); break;
        default: err(`Unknown instruction "${t.split(' ')[0]}"`);
      }
    });
    ins.forEach(i => {
      if (i.op === 'JUMP' && labels[i.label] == null) errors.push({ line: i.line, msg: `Label *${i.label} is not defined` });
      if (i.p && !(pos && pos[i.p])) errors.push({ line: i.line, msg: `Position ${i.p} is not defined (teach it first)` });
    });
    // MOVC runs: start, then (middle, end) pairs
    for (let i = 0; i < ins.length;) {
      if (ins[i].op !== 'MOVC') { i++; continue; }
      let j = i; while (j < ins.length && ins[j].op === 'MOVC') j++;
      const len = j - i;
      if (len < 3 || len % 2 === 0) errors.push({ line: ins[i].line, msg: `MOVC needs 3, 5, 7 … consecutive MOVC lines (start, middle, end); found ${len}` });
      else for (let k = i; k < j; k++) ins[k].role = k === i ? 'start' : (k - i) % 2 === 1 ? 'mid' : 'end';
      i = j;
    }
    errors.sort((a, b) => a.line - b.line);
    return { ins, labels, errors };
  }

  // ---------- trajectories ----------
  // qs: joint samples [deg] along a geometric path parameter s in [0,1] (uniform); T: duration [s]
  function makeTraj(qs, T, info) {
    const M = qs.length - 1, n = qs[0].length;
    return Object.assign({
      T, M, qs, tau: 0,
      eval(tau) {
        const u = T > 0 ? clamp(tau / T, 0, 1) : 1, s = QU(u), x = s * M, i = Math.min(Math.floor(x), M - 1), f = x - i;
        const q = new Array(n), v = new Array(n), sd = T > 0 ? DQU(u) / T : 0;
        for (let k = 0; k < n; k++) { const a = qs[i][k], b = qs[i + 1][k]; q[k] = a + f * (b - a); v[k] = (b - a) * M * sd; }
        return { q, v };
      },
    }, info);
  }
  // minimal duration so that every axis stays within its speed and acceleration limits
  function jointTime(qs, vmax, amax) {
    const M = qs.length - 1, n = qs[0].length; let T = 0;
    for (let k = 0; k < n; k++) {
      let S = 0; for (let i = 0; i < M; i++) S = Math.max(S, Math.abs(qs[i + 1][k] - qs[i][k]) * M);
      if (S > 0) T = Math.max(T, 1.875 * S / vmax[k], Math.sqrt(5.7735 * S / amax[k]));
    }
    return T;
  }

  // plan one motion. start, target, via: joint angles [deg]; returns { traj } or { error }
  // kind IMOV: target = { p, R, turn? } is a tool pose; turn(s) gives the orientation on the way, angle its length [deg]
  function plan(sim, kind, start, target, speed, via) {
    const rb = sim.rb, n = sim.n, cfg = sim.cfg;
    const lim = (q, what) => { for (let k = 0; k < n; k++) if (q[k] < cfg[k].minDeg - 1e-6 || q[k] > cfg[k].maxDeg + 1e-6) return `${what} is outside the soft limits of J${k + 1} (${q[k].toFixed(1)}°)`; return null; };
    const inc = kind === 'IMOV';
    let e = inc ? null : lim(target, 'The target position'); if (e) return { error: e };
    if (via) { e = lim(via, 'The middle position'); if (e) return { error: e }; }
    const vmax100 = cfg.map(c => c.maxSpeed), amax = cfg.map(c => c.maxAccel);
    // the whole path is checked for collisions
    const free = qs => {
      const lim = sim.col.limits(qs[0].map(x => x * D), App.Collide.PLAN), M = qs.length - 1;
      const per = sim.col.steps(); let S = 0; for (let i = 0; i < M; i++) S += Math.max(qs[i].reduce((a, x, k) => a + per[k] * Math.abs(qs[i + 1][k] - x), 0), ...qs[i].map((x, k) => Math.abs(qs[i + 1][k] - x) / 2));
      const N = Math.max(2, Math.ceil(S), Math.min(M, 40)), way = sim.col.way(per);
      for (let i = 1; i <= N; i++) {
        const x = i / N * M, j = Math.min(M - 1, Math.floor(x)), f = x - j, p = sim.col.hit(qs[j].map((a, k) => (a + f * (qs[j + 1][k] - a)) * D), lim, 1, way);
        if (p) return `Collision: ${sim.lower(sim.col.text(p))} at ${Math.round(i / N * 100)} % of the path. Go around with another position`;
      }
      return null;
    };
    if (kind === 'MOVJ') {
      const qs = [start.slice(), target.slice()];
      e = free(qs); if (e) return { error: e };
      const T = jointTime(qs, vmax100.map(v => v * speed / 100), amax);
      return { traj: makeTraj(qs, T, { kind }) };
    }
    // Cartesian path: p(s), R(s)
    const P0 = K.tcp(rb, rad(start)), P1 = inc ? target : K.tcp(rb, rad(target));
    const q0 = K.quatFromMat(P0.R), q1 = K.quatFromMat(P1.R), theta = inc && target.turn ? target.angle : K.rotAngle(P0.R, P1.R) * R2D;
    const turnAt = inc && target.turn ? target.turn : s => K.matFromQuat(K.slerp(q0, q1, s));
    let pathAt, L;
    if (kind === 'MOVL' || inc) {
      L = App.V.len(App.V.sub(P1.p, P0.p)) * 1000;
      pathAt = s => App.V.add(P0.p, App.V.mul(App.V.sub(P1.p, P0.p), s));
    } else {
      const Pv = K.tcp(rb, rad(via)), C = K.circle3(P0.p, Pv.p, P1.p);
      if (!C) return { error: 'The three MOVC points lie on a straight line (or two of them coincide)' };
      L = C.r * C.angle * 1000;
      pathAt = s => { const a = s * C.angle; return App.V.add(C.c, App.V.add(App.V.mul(C.e1, C.r * Math.cos(a)), App.V.mul(C.e2, C.r * Math.sin(a)))); };
    }
    const posOnly = n < 6;
    const rot = posOnly ? 0 : theta;
    if (L < 1e-3 && rot < 1e-3) {
      const to = inc ? start : target;
      return { traj: makeTraj([start.slice(), to.slice()], jointTime([start, to], vmax100, amax), { kind }) };
    }
    const Mn = clamp(Math.ceil(L / 0.5 + rot / 0.5), 2, 6000);
    const lo = cfg.map(c => c.minDeg * D), hi = cfg.map(c => c.maxDeg * D);
    const qs = [start.slice()];
    let qr = rad(start);
    for (let i = 1; i <= Mn; i++) {
      const s = i / Mn, R = turnAt(s);
      const r = K.ik(rb, { p: pathAt(s), R }, qr, { lo, hi, posOnly });
      if (!r.ok) return { error: `The path is not reachable at ${Math.round(s * 100)} % (out of reach, soft limit or singularity)` };
      const qd = r.q.map(x => x * R2D), prev = qs[qs.length - 1];
      for (let k = 0; k < n; k++) if (Math.abs(qd[k] - prev[k]) > 4) return { error: `The path passes close to a singularity at ${Math.round(s * 100)} % (J${k + 1} would jump ${Math.abs(qd[k] - prev[k]).toFixed(1)}°). Use MOVJ or change the points.` };
      qs.push(qd); qr = r.q;
    }
    const end = qs[qs.length - 1];
    if (!inc) for (let k = 0; k < n; k++) if (Math.abs(end[k] - target[k]) > 0.5) return { error: `The target is reached in a different arm configuration than the taught position (J${k + 1} differs by ${Math.abs(end[k] - target[k]).toFixed(1)}°). Use MOVJ.` };
    if (!inc) qs[qs.length - 1] = target.slice();
    e = free(qs); if (e) return { error: e };
    // a pure turn of IMOV has no path length: V then counts in °/s
    const wr = inc && L < 1e-3 ? Math.min(W_ROT, speed) : W_ROT;
    const Tc = Math.max(1.875 * L / speed, Math.sqrt(5.7735 * L / A_LIN), 1.875 * rot / wr, Math.sqrt(5.7735 * rot / A_ROT));
    const Tj = jointTime(qs, vmax100, amax);
    return { traj: makeTraj(qs, Math.max(Tc, Tj), { kind, limited: Tj > Tc * 1.001, length: L }) };
  }

  // ---------- tool poses ----------
  const rad = a => a.map(x => x * D);
  const limits = env => ({ lo: env.cfg.map(c => c.minDeg * D), hi: env.cfg.map(c => c.maxDeg * D), posOnly: env.n < 6 });
  // orientation of a frame in base coordinates, or null when it doesn't exist
  function frameR(env, ref, q) {
    if (ref === 'BASE') return M.I();
    if (ref === 'TOOL') return K.tcp(env.rb, rad(q)).R;
    const f = env.world && env.world.frame ? env.world.frame(ref, rad(q)) : null;
    return f ? f.R : null;
  }
  // joint angles [deg] of the pose q moved by d [m, base axes] with the same orientation, or null
  function moved(env, q, d, near) {
    const P = K.tcp(env.rb, rad(q)), o = limits(env), N = Math.max(1, Math.ceil(V.len(d) / 0.05));
    let x = rad(q), ok = true;
    for (let i = 1; i <= N && ok; i++) { // in small steps, so that the arm configuration stays the same
      const r = K.ik(env.rb, { p: V.add(P.p, V.mul(d, i / N)), R: P.R }, x, o);
      ok = r.ok; x = r.q;
    }
    if (ok) return x.map(a => a * R2D);
    for (const s of [q, near]) { const r = s && K.ik(env.rb, { p: V.add(P.p, d), R: P.R }, rad(s), o); if (r && r.ok) return r.q.map(a => a * R2D); }
    return null;
  }
  // Joint angles [deg] for a tool pose { p [m], R } or null. R = null: the tool points down in base z.
  // near: angles [deg] that the result should be close to. opt.turns: allowed turns about z [rad] when R is null;
  // opt.free: only positions without collision; opt.seeds: more starting positions [deg]
  function solve(env, goal, near, opt = {}) {
    const o = limits(env), rb = env.rb, home = rb.home.map(x => x * R2D), n = env.n;
    const lim = q => q.map((x, k) => clamp(x, env.cfg[k].minDeg, env.cfg[k].maxDeg));
    // first axis turned towards the goal
    const facing = s => {
      const p = K.tcp(rb, rad(s)).p, b = rb.bodies[rb.dofs[0]].joint, z = b ? M.mv(b.R, b.axis)[2] : 0;
      if (Math.abs(z) < 0.9 || Math.hypot(p[0], p[1]) < 1e-3) return null;
      let a = (Math.atan2(goal.p[1], goal.p[0]) - Math.atan2(p[1], p[0])) * R2D * Math.sign(z);
      a = a > 180 ? a - 360 : a < -180 ? a + 360 : a;
      const q = s.slice(); q[0] += a; return lim(q);
    };
    const seeds = [near, near && facing(near), home, facing(home)].concat(opt.seeds || []).filter(Boolean).map(lim);
    if (n === 6) [facing(home) || home].forEach(h => [[0, 20, 20, 0, 0, 0], [0, 20, -20, 0, 40, 0], [0, -20, 30, 0, -40, 0], [0, 0, 0, 180, 0, 0], [0, 0, 0, 0, 0, 180]].forEach(d => seeds.push(lim(h.map((x, k) => x + d[k])))));
    const turns = goal.R ? [null] : opt.turns || Array.from({ length: 12 }, (_, i) => i * Math.PI / 6);
    const ref = near || home;
    let best = null, cost = Infinity;
    for (const t of turns) {
      const R = goal.R || M.rpy(Math.PI, 0, t);
      for (const s of seeds) {
        const r = K.ik(rb, { p: goal.p, R }, rad(s), Object.assign({ maxIter: 60 }, o));
        if (!r.ok) continue;
        const q = r.q.map((x, k) => { // the turn of each axis that is closest to `near`
          let d = x * R2D; const c = env.cfg[k];
          while (d - ref[k] > 180 && d - 360 >= c.minDeg) d -= 360;
          while (d - ref[k] < -180 && d + 360 <= c.maxDeg) d += 360;
          return d;
        });
        const c = q.reduce((a, x, k) => a + Math.abs(x - ref[k]) * (k < 3 ? 2 : 1), 0);
        if (c >= cost - 1e-6 || (opt.free && env.col && env.col.hit(rad(q)))) continue;
        best = q; cost = c;
        if (near && c < 30) return best;
      }
    }
    return best;
  }

  // ---------- program flow: jumps, calls, counters, frame and shift (the same for running and checking) ----------
  const MOVES = { MOVJ: 1, MOVL: 1, MOVC: 1, IMOV: 1 }, SILENT = { LABEL: 1, NOP: 1 };
  class Machine {
    constructor(prog, subs) {
      const unit = p => ({ prog: p, code: parse(p.src, p.pos), key: callKey(p.name) });
      this.main = unit(prog); this.subs = new Map();
      (subs || []).forEach(p => { const u = unit(p); if (u.key !== this.main.key && !this.subs.has(u.key)) this.subs.set(u.key, u); });
      this.reset();
    }
    // start of the main program; the mounted tool stays
    reset() { this.unit = this.main; this.pc = 0; this.stack = []; this.vars = new Int32Array(COUNTERS); this.frame = 'BASE'; this.shift = [0, 0, 0]; this.goal = null; this.arc = false; }
    find(name) { const k = callKey(name); return k === this.main.key ? this.main : this.subs.get(k) || null; }
    // all errors that can be found before the start: [{ prog, line, msg }]
    check() {
      const out = [], state = new Map(), deep = new Map();
      const visit = (u, path) => { // → number of nested calls below u
        if (deep.has(u)) return deep.get(u);
        state.set(u, 1);
        u.code.errors.forEach(e => out.push({ prog: u.prog, line: e.line, msg: e.msg }));
        let d = 0;
        for (const i of u.code.ins) {
          if (i.op !== 'CALL') continue;
          const c = this.find(i.name), way = path.concat(u), err = msg => { if (!out.some(e => e.prog === u.prog && e.line === i.line && e.msg === msg)) out.push({ prog: u.prog, line: i.line, msg }); };
          if (!c) err(`There is no program "${i.name}" for this robot`);
          else if (state.get(c) === 1) err(`Programs must not call each other in a circle: ${way.slice(way.indexOf(c)).concat(c).map(x => x.prog.name).join(' → ')}`);
          else d = Math.max(d, 1 + visit(c, way));
        }
        state.set(u, 2); deep.set(u, d);
        return d;
      };
      if (visit(this.main, []) > DEPTH) { const i = this.main.code.ins.find(x => x.op === 'CALL'); out.push({ prog: this.main.prog, line: i.line, msg: `Calls may be nested ${DEPTH} deep at most` }); }
      return out;
    }
    at() { return this.unit.code.ins[this.pc] || null; }
    // goes back from finished programs; true at the end of the main program
    settle() {
      while (this.pc >= this.unit.code.ins.length) { if (!this.stack.length) return true; const c = this.stack.pop(); this.unit = c.unit; this.pc = c.pc; }
      return false;
    }
    test(c) { const a = this.vars[c.a], b = c.b == null ? c.v : this.vars[c.b]; return { '=': a === b, '<>': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b }[c.cmp]; }
    // executes an instruction that needs neither time nor a device; returns an error text or null.
    // now() gives the present joint angles [deg]
    flow(env, i, now) {
      const count = v => { if (v < VMIN || v > VMAX) return `Counter B${String(i.b).padStart(3, '0')} would leave the range ${VMIN} to ${VMAX}`; this.vars[i.b] = v; this.pc++; return null; };
      switch (i.op) {
        case 'JUMP': this.pc = !i.cond || this.test(i.cond) ? this.unit.code.labels[i.label] : this.pc + 1; return null;
        case 'END': case 'RET': this.pc = this.unit.code.ins.length; return null;
        case 'SET': return count(i.v);
        case 'INC': return count(this.vars[i.b] + 1);
        case 'DEC': return count(this.vars[i.b] - 1);
        case 'CALL': {
          const u = this.find(i.name);
          if (!u) return `There is no program "${i.name}" for this robot`;
          if (this.stack.length >= DEPTH) return `Calls may be nested ${DEPTH} deep at most`;
          this.stack.push({ unit: this.unit, pc: this.pc + 1 }); this.unit = u; this.pc = 0; return null;
        }
        case 'FRAME': if (!frameR(env, i.ref, now())) return `The user frame ${i.ref} does not exist in this workstation`; this.frame = i.ref; this.pc++; return null;
        case 'SHIFT': {
          if (i.off) { this.shift = [0, 0, 0]; this.pc++; return null; }
          const R = frameR(env, this.frame, now()); // kept in base axes, so that a later FRAME doesn't change it
          if (!R) return `The user frame ${this.frame} does not exist in this workstation`;
          this.shift = V.add(this.shift, M.mv(R, V.mul(i.d, 0.001))); this.pc++; return null;
        }
        default: this.pc++; return null; // LABEL, NOP
      }
    }
    // taught position with the present shift: { q } or { error }
    place(env, name, start) {
      const q = this.unit.prog.pos[name];
      if (V.len(this.shift) < 1e-7) return { q };
      const r = moved(env, q, this.shift, start);
      return r ? { q: r } : { error: `${name} can't be reached with the shift X=${this.shift.map(x => (x * 1000).toFixed(1)).join(' Y=').replace(/ Y=([^ ]*)$/, ' Z=$1')} mm in base axes (out of reach, soft limit or singularity)` };
    }
    // plans the motion of instruction i from the joint angles start [deg]: { traj, span, end } or { error, end }
    motion(env, i, start) {
      const n = this.unit.code.ins[this.pc + 1];
      if (i.op === 'IMOV') {
        const no = env.world ? env.world.toolNo : 0;
        let g = this.goal; // an interrupted motion goes to its old target
        if (g && g.tool === no && g.turn) { // the rest of the turn, in the same direction
          const d = g.done, f = g.turn, R0 = K.tcp(env.rb, rad(start)).R;
          g = K.rotAngle(R0, f(d)) < 0.01 ? { p: g.p, R: g.R, tool: no, turn: s => M.mul(M.mul(f(d + (1 - d) * s), M.T(f(d))), R0), angle: g.angle * (1 - d) } : { p: g.p, R: g.R, tool: no };
        }
        if (!g || g.tool !== no) {
          const P = K.tcp(env.rb, rad(start)), F = frameR(env, this.frame, start);
          if (!F) return { error: `The user frame ${this.frame} does not exist in this workstation` };
          const a = rad(i.d.slice(3)), B = M.mul(M.T(F), P.R), turn = s => M.mul(F, M.mul(M.rpy(a[0] * s, a[1] * s, a[2] * s), B));
          g = { p: V.add(P.p, M.mv(F, V.mul(i.d, 0.001))), R: turn(1), turn, angle: Math.abs(i.d[3]) + Math.abs(i.d[4]) + Math.abs(i.d[5]) };
          this.goal = { p: g.p, R: g.R, tool: no, turn, angle: g.angle, done: 0 };
        }
        const r = plan(env, 'IMOV', start, g, i.v);
        if (r.error) { if (!this.goal || !this.goal.done) this.goal = null; return { error: r.error }; }
        return { traj: r.traj, span: 1, end: r.traj.qs[r.traj.M] };
      }
      if (i.role === 'end' || (i.role === 'mid' && !n)) return { error: 'MOVC sequence entered in the middle (check JUMP targets)' };
      const a = this.place(env, i.p, start); if (a.error) return a;
      let r, end = a.q, span = 1;
      if (i.op === 'MOVJ') r = plan(env, 'MOVJ', start, a.q, i.v);
      else if (i.role === 'mid') {
        const b = this.place(env, n.p, a.q); if (b.error) return b;
        end = b.q; span = 2; r = plan(env, 'MOVC', start, b.q, n.v, a.q);
      } else r = plan(env, 'MOVL', start, a.q, i.v);
      return r.error ? { error: r.error, end, span } : { traj: r.traj, span, end };
    }
  }

  // ---------- runner ----------
  class Runner {
    constructor() {
      this.state = 'idle'; this.override = 100; this.rate = 0; this.cycle = 'once'; this.motion = null; this.timer = null; this.wait = null;
      this.msg = ''; this.note = ''; this.prog = null; this.subs = []; this.m = null; this.lit = false; this.first = null; this.plain = null;
    }
    attach(sim) {
      this.sim = sim; this.state = 'idle'; if (this.m) this.m.reset(); this.motion = null; this.timer = null; this.wait = null; this.rate = 0; this.msg = ''; this.note = ''; this.lit = false;
      sim.hook = s => this.update(s);
      sim.onAbort = r => this.abort(r);
    }
    // subs: the programs that are called, see App.Programs.closure
    setProgram(prog, subs) {
      if (this.active()) return false;
      this.arcOff();
      this.prog = prog; this.subs = subs || []; this.m = null; this.state = 'idle'; this.msg = ''; this.note = '';
      return true;
    }
    // new versions of the called programs; a program that was stopped or stepped goes on where it is
    setSubs(subs) {
      if (this.active()) return false;
      const old = this.m, same = (a, b) => !!b && (a === b || (a.prog.id === b.prog.id && a.prog.src === b.prog.src && JSON.stringify(a.prog.pos) === JSON.stringify(b.prog.pos)));
      this.subs = subs || []; this.m = null;
      if (!old || !this.prog) return true;
      const m = this.m = new Machine(this.prog, this.subs), now = u => (u === old.main ? m.main : m.subs.get(u.key));
      const at = old.stack.concat({ unit: old.unit, pc: old.pc }), bad = at.findIndex(x => x.unit !== old.main && !same(x.unit, now(x.unit)));
      m.vars = old.vars; m.frame = old.frame; m.shift = old.shift; m.goal = old.goal; m.arc = old.arc;
      if (bad > 0) { at.length = bad; at[bad - 1].pc--; m.goal = null; } // a changed program is called again
      const cur = at.pop();
      m.stack = at.map(x => ({ unit: now(x.unit), pc: x.pc })); m.unit = now(cur.unit); m.pc = cur.pc;
      return true;
    }
    active() { return this.state === 'run' || this.state === 'hold' || !!this.stopReq || !!this.motion || !!this.timer || !!this.wait; }
    get pc() { return this.m ? this.m.pc : 0; }
    set pc(v) { if (this.m) this.m.pc = v; }
    get code() { return this.m ? this.m.unit.code : null; }
    get vars() { return this.m ? this.m.vars : new Int32Array(COUNTERS); }
    // programs that wait for the end of a call: [{ prog, line }]
    get stack() { return this.m ? this.m.stack.map(x => ({ prog: x.unit.prog, line: (x.unit.code.ins[x.pc - 1] || { line: 0 }).line })) : []; }
    // the program that is being executed now; curLine() is a line of it
    cur() { return this.m ? this.m.unit.prog : this.prog; }
    curLine() { const c = this.code; if (!c) return -1; const i = c.ins[Math.min(this.pc, c.ins.length - 1)]; return i ? i.line : -1; }
    // all programs in use
    programs() { return this.m ? [this.prog].concat(Array.from(this.m.subs.values(), u => u.prog)) : this.prog ? [this.prog].concat(this.subs) : []; }
    where(line = this.curLine(), prog = this.cur()) { return prog && prog !== this.prog ? `${prog.name}, line ${line + 1}` : `line ${line + 1}`; }
    // next instruction after the present one that does something: { prog, line } or null at the end
    ahead() {
      if (!this.m && this.prog && this.first !== this.prog) { this.first = this.prog; this.plain = new Machine(this.prog, this.subs); }
      const m = this.m || (this.prog && this.plain); if (!m) return null;
      let unit = m.unit, pc = m.pc + (this.motion ? this.motion.span || 1 : this.timer || this.wait ? 1 : 0), top = m.stack.length, again = false;
      for (let g = 0; g < 500; g++) {
        const i = unit.code.ins[pc];
        if (!i || i.op === 'END' || (i.op === 'RET' && !top)) {
          if (top) { top--; unit = m.stack[top].unit; pc = m.stack[top].pc; continue; }
          if (again || this.cycle !== 'continuous' || !this.active()) return null;
          again = true; pc = 0; continue;
        }
        if (i.op === 'JUMP' && !i.cond) { pc = unit.code.labels[i.label]; if (pc == null) return null; continue; }
        if (SILENT[i.op]) { pc++; continue; }
        return { prog: unit.prog, line: i.line };
      }
      return null;
    }
    compile() { if (!this.m) this.m = new Machine(this.prog, this.subs); return this.m.main.code; }
    precheck() {
      const s = this.sim;
      if (!this.prog) return 'No program loaded.';
      if (s.estop) return 'Release the E-STOP first.';
      if (!s.running) return 'Start the simulation first (START).';
      const man = s.ax.findIndex(a => a.mode !== 'AUTO'); if (man >= 0) return `J${man + 1} is in MANUAL mode. Switch all axes to AUTO.`;
      if (s.ax.some(a => a.step)) return 'A test is running.';
      if (s.tune) return 'Auto-tune is running.';
      if (s.jog) return 'The arm is being moved by hand. Wait until it stands still.';
      const c = this.compile(), e = this.m.check()[0];
      if (e) return e.prog === this.prog ? `Line ${e.line + 1}: ${e.msg}` : `Program ${e.prog.name}, line ${e.line + 1}: ${e.msg}`;
      if (!c.ins.some(i => !SILENT[i.op] && i.op !== 'JUMP' && i.op !== 'END' && i.op !== 'RET')) return 'The program has no instructions.';
      if (this.programs().some(p => p.robotId && p.robotId !== s.rb.id)) return 'This program was taught on another robot.';
      return null;
    }
    run(step) {
      if (this.state === 'run') return null;
      if (this.state !== 'hold') { const e = this.precheck(); if (e) return e; }
      else if (this.sim.estop || !this.sim.running) return this.sim.estop ? 'Release the E-STOP first.' : 'Start the simulation first (START).';
      if (this.state === 'end' || (this.pc >= this.code.ins.length && !this.m.stack.length)) { this.m.reset(); this.note = ''; }
      this.stepMode = !!step; this.worked = true; this.state = 'run'; this.msg = step ? 'Step' : 'Running';
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: ${step ? 'step' : 'run'} from ${this.where()}`);
      App.emit('prog'); return null;
    }
    hold() { if (this.state !== 'run') return; this.state = 'hold'; this.msg = 'Hold'; this.sim.log('EVENT', -1, `Program ${this.prog.name}: hold at ${this.where()}`); App.emit('prog'); }
    stop() {
      if (!this.active()) { this.arcOff(); if (this.state !== 'idle') { this.state = 'idle'; App.emit('prog'); } return; }
      this.stopReq = true; if (this.state === 'run') this.state = 'hold';
      this.msg = 'Stopping';
      if (!this.sim.running) this.finishStop();
      App.emit('prog');
    }
    // next start line of the main program (0-based source line)
    setLine(line) {
      if (this.active() || !this.prog) return false;
      const c = this.compile(), i = c.ins.findIndex(x => x.line >= line);
      if (i < 0) return false;
      this.arcOff(); this.m.reset(); // what earlier lines have set is not known
      this.pc = i; while (this.pc > 0 && (c.ins[this.pc].role === 'mid' || c.ins[this.pc].role === 'end')) this.pc--;
      this.state = 'idle'; this.msg = ''; this.note = ''; App.emit('prog'); return true;
    }
    rewind() { this.arcOff(); if (this.m) this.m.reset(); this.state = 'idle'; this.msg = ''; this.note = ''; }
    resetPc() { if (this.active()) return false; this.rewind(); App.emit('prog'); return true; }
    clearWork() {
      const g = this.m && this.m.goal, t = this.motion;
      if (g && t && g.turn) g.done += (1 - g.done) * QU(t.T > 0 ? clamp(t.tau / t.T, 0, 1) : 1); // how far an IMOV has come
      this.motion = null; this.timer = null; this.wait = null; this.rate = 0; this.stopReq = false;
    }
    finishStop() {
      this.clearWork(); this.arcOff();
      this.release(); this.state = 'idle'; this.msg = 'Stopped';
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: stopped at ${this.where()}`);
      App.emit('prog');
    }
    // the profile generator takes the axes over again, holding the present reference
    release() {
      const s = this.sim; s.ext = false;
      s.ax.forEach((a, k) => { a.refv = 0; a.target = clamp(a.ref, s.cfg[k].minDeg, s.cfg[k].maxDeg); s.cfg[k].sp = a.target; });
    }
    abort(reason) {
      if (!this.sim) return;
      this.arcOff();
      if (reason === 'reset' && !this.active()) { this.rewind(); App.emit('prog'); return; }
      if (!this.active()) return;
      this.clearWork();
      this.state = 'idle'; this.msg = `Aborted (${reason})`; this.sim.log('EVENT', -1, `Program aborted at ${this.where()} (${reason})`);
      if (reason === 'reset') this.rewind();
      App.emit('prog');
    }
    fail(msg) {
      const s = this.sim, line = this.curLine() + 1, p = this.cur(), sub = p !== this.prog;
      this.clearWork(); this.arcOff();
      this.release(); this.state = 'error'; this.msg = sub ? `Program ${p.name}, line ${line}: ${msg}` : `Line ${line}: ${msg}`;
      s.raise('PROG', -1, 'ALARM', `Program ${p.name}, line ${line}: ${msg}`); s.clear('PROG', -1);
      App.emit('prog');
    }

    // ---------- welding arc: burns only while the program runs ----------
    light(on) {
      const w = this.sim && this.sim.world;
      if (this.lit === on && (!on || !w || w.arc)) return null; // the simulation switches the arc off too
      const e = w && w.setArc ? w.setArc(on) : on ? 'There is no welding torch' : null;
      if (!e || !on) this.lit = on;
      return on ? e : null;
    }
    arcOff() { if (this.m) this.m.arc = false; this.light(false); }
    rest() { this.light(false); } // the simulation was stopped; the arc comes back with the next tick

    // the program takes the axes over
    own(s) { this.worked = true; if (!s.ext) { s.ext = true; s.ax.forEach((a, k) => { a.refv = 0; a.target = a.ref; s.cfg[k].sp = a.ref; }); } }
    // called by the simulation every control tick (1 ms of simulation time)
    update(s) {
      const want = this.state === 'run' ? this.override / 100 : 0;
      this.rate += clamp(want - this.rate, -5 * DT, 5 * DT);
      if (this.rate < 1e-9) this.rate = 0;
      if (this.motion || this.timer || this.wait) {
        const man = s.ax.findIndex(a => a.mode !== 'AUTO');
        if (man >= 0) { this.fail(`J${man + 1} was switched to MANUAL`); return; }
      }
      if (this.m && (this.lit || this.m.arc)) {
        const e = this.light(this.m.arc && (this.state === 'run' || (!!this.motion && this.rate > 0)));
        if (e) { this.fail(e); return; }
      }
      if (this.stopReq && this.rate === 0) { this.finishStop(); return; }
      if (this.motion) {
        const m = this.motion;
        m.tau = Math.min(m.T, m.tau + this.rate * DT);
        const r = m.eval(m.tau), done = m.tau >= m.T - 1e-12;
        for (let k = 0; k < s.n; k++) { const a = s.ax[k]; a.ref = r.q[k]; a.refv = done ? 0 : r.v[k] * this.rate; a.target = r.q[k]; s.cfg[k].sp = r.q[k]; }
        if (done) { this.motion = null; this.next(m.span || 1); }
        return;
      }
      if (this.timer) {
        if (this.state === 'run') this.timer.left -= DT;
        if (this.timer.left <= 1e-9) { this.timer = null; this.next(1); }
        return;
      }
      if (this.wait) { if (this.state === 'run') this.device(s); return; }
      if (this.state === 'run') this.exec(s);
    }
    // tool change and gripper: first the arm has to stand still, then the device needs its time
    device(s) {
      const w = this.wait, i = w.i, world = s.world;
      w.t += DT;
      if (!w.done) {
        const still = s.ax.every((a, k) => Math.abs(s.qd[k]) * R2D < 0.05 && Math.abs(a.err) < 0.05);
        if (!still && w.t < 2) return;
        if (i.op === 'HAND' && world && world.busy && w.t < 4) return;
        const e = i.op === 'TOOL' ? (s.changeTool ? s.changeTool(i.n) : 'The tool can\'t be changed') : world && world.hand ? world.hand(i.open) : 'There is no gripper';
        if (e) { this.fail(this.sentence(e)); return; }
        w.done = true; w.t = 0;
        if (i.op === 'HAND') return;
      }
      if (i.op === 'HAND' && world.busy && w.t < 5) return;
      this.wait = null; this.next(1);
    }
    sentence(t) { return String(t).replace(/\.$/, ''); }
    next(n) {
      const m = this.m;
      if (m) { m.pc += n; m.goal = null; }
      if (this.stepMode && this.state === 'run') { this.state = 'idle'; this.msg = 'Step done'; this.release(); }
      if (!m || m.settle()) this.endOfProgram();
      App.emit('prog');
    }
    endOfProgram() {
      this.arcOff();
      if (this.m) this.m.reset();
      if (this.cycle === 'continuous' && this.state === 'run') { if (!this.worked) this.fail(NO_MOTION); this.worked = false; return; }
      this.release(); this.state = 'end'; this.msg = 'Program end';
      this.sim.log('EVENT', -1, `Program ${this.prog.name}: end`);
    }
    exec(s) {
      const m = this.m;
      for (let guard = 0; guard < GUARD; guard++) {
        if (m.settle()) { this.endOfProgram(); App.emit('prog'); return; }
        const i = m.at();
        if (i.op === 'TIMER') { this.own(s); this.timer = { left: i.t }; App.emit('prog'); return; }
        if (MOVES[i.op]) {
          const r = m.motion(s, i, s.ax.map(a => a.ref));
          if (r.error) { this.fail(r.error); return; }
          this.motion = r.traj; this.motion.span = r.span;
          s.ext = true; this.worked = true;
          App.emit('prog');
          return;
        }
        if (i.op === 'HAND' || (i.op === 'TOOL' && !(s.world && s.world.toolNo === i.n))) { if (i.op === 'TOOL') this.arcOff(); this.own(s); this.wait = { i, t: 0, done: false }; App.emit('prog'); return; }
        // a step ends after every instruction except labels, NOP, plain jumps and the end of the main program
        const quiet = SILENT[i.op] || (i.op === 'JUMP' && !i.cond) || ((i.op === 'END' || i.op === 'RET') && !m.stack.length);
        let e = null;
        if (i.op === 'ARCON' || i.op === 'ARCOF') { e = this.light(i.op === 'ARCON'); if (!e) { m.arc = i.op === 'ARCON'; m.pc++; } }
        else if (i.op === 'MSG') { this.note = i.text; s.log('EVENT', -1, `Message of program ${m.unit.prog.name}: ${i.text}`); guard += 200; m.pc++; App.emit('prog'); }
        else e = m.flow(s, i, () => s.ax.map(a => a.ref));
        if (e) { this.fail(this.sentence(e)); return; }
        if (this.stepMode && !quiet) { this.next(0); return; }
      }
      this.fail(NO_MOTION);
    }
  }

  // ---------- execution without time ----------
  // lets the page draw and react; a message, because timers of a hidden window are slowed down to one per second
  const breathe = () => new Promise(res => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); res(); }; c.port2.postMessage(0); });
  // Follows jumps, calls, tools and the gripper like the runner. planner: sim.planner() (it is changed).
  // opt: limit = greatest number of motions and waits, ms = greatest calculation time, max = greatest number of problems,
  // alive() → false stops with an error. end: 'end' | 'loop' (repeats itself for ever) | 'limit' | 'error'
  async function simulate(pl, prog, subs, opt = {}) {
    const limit = opt.limit || 3000, ms = opt.ms || 20000, max = opt.max || 5, m = new Machine(prog, subs), out = { problems: [], steps: 0, moves: 0, motions: 0, used: new Set(), time: 0, end: 'end', q: null };   // motions: the arm really moved; used: instructions that were executed
    const add = (msg, line, p) => {
      if (!out.problems.some(e => e.line === line && e.msg === msg && e.progId === p.id)) out.problems.push({ progId: p.id, prog: p.name, line, msg });
      return out.problems.length >= max;
    };
    const bad = m.check();
    if (bad.length) { bad.slice(0, max).forEach(e => add(e.msg, e.line, e.prog)); out.end = 'error'; return out; }
    const w = pl.world, seen = new Map(), t0 = performance.now();
    let q = Array.from(pl.q), last = t0, idle = 0;
    const stop = end => { out.end = end; out.q = q; return out; };
    for (;;) {
      if (m.settle()) return stop(out.problems.length ? 'error' : 'end');
      const now = performance.now();
      if (now - last > 30) { // long programs must not freeze the picture
        if (now - t0 > ms) return stop(out.problems.length ? 'error' : 'limit');
        await breathe();
        if (opt.alive && !opt.alive()) throw new Error('The simulation was closed in the meantime.');
        last = performance.now();
      }
      const i = m.at(), p = m.unit.prog, from = m.pc, unit = m.unit;
      out.steps++;
      if (++idle > GUARD) { add(NO_MOTION, i.line, p); return stop('error'); }
      let e = null;
      if (!MOVES[i.op]) out.used.add(i);
      if (MOVES[i.op]) {
        const r = m.motion(pl, i, q);
        m.goal = null;
        if (r.error && (add(r.error, i.line, p) || !r.end)) return stop('error'); // goes on from the taught position
        if (r.traj && r.traj.T > 1e-3) { out.motions++; for (let k = 0; k < r.span; k++) out.used.add(unit.code.ins[from + k]); }
        q = r.end.slice(); pl.q = q; m.pc += r.span; out.moves++; idle = 0;
        if (r.traj) out.time += r.traj.T;
      } else if (i.op === 'TIMER') { out.time += i.t; out.moves++; idle = 0; m.pc++; }
      else if (i.op === 'TOOL') { if (w && w.toolNo !== i.n) { e = (pl.change || pl.setTool)(i.n); if (e) { add(e.replace(/\.$/, ''), i.line, p); return stop('error'); } } m.pc++; }
      else if (i.op === 'HAND') { e = pl.hand(i.open); out.time += 0.4; idle = 0; m.pc++; }
      else if (i.op === 'ARCON' || i.op === 'ARCOF') { m.arc = i.op === 'ARCON'; e = pl.setArc(m.arc); m.pc++; }
      else if (i.op === 'MSG') m.pc++;
      else {
        e = m.flow(pl, i, () => q);
        if (e) { add(e, i.line, p); return stop('error'); }
        if (i.op === 'JUMP' && m.unit === unit && m.pc <= from) {
          // the same state at the same jump again: the program repeats itself for ever
          const h = w && w.holding, key = [unit.key, from, m.stack.map(x => x.unit.key + x.pc).join(), m.vars.join(), m.frame, m.shift.map(x => x.toFixed(6)).join(), q.map(x => x.toFixed(2)).join(), w ? w.toolNo : 0, w ? w.handTarget : 0, h ? h.id : '', m.arc].join('|');
          if (seen.has(key)) {
            if (seen.get(key) === out.moves) { add(NO_MOTION, i.line, p); return stop('error'); }
            return stop(out.problems.length ? 'error' : 'loop');
          }
          seen.set(key, out.moves);
        }
      }
      if (e && add(e.replace(/\.$/, ''), i.line, p)) return stop('error');
      if (out.moves >= limit) return stop(out.problems.length ? 'error' : 'limit');
    }
  }

  App.Program = { parse, plan, Runner, simulate, breathe, solve, moved, callKey, PNAME, COUNTERS, EXAMPLE };
})();

}).call(window);
// ---- lines.js
(function () { const App = window.App;
// Line library: the one description of every instruction of the robot language. Used by the library panel, the help line,
// the suggestions and the assistant. Pure data and text functions, no page elements.
//   entry  { id, op, group, syntax, parts, title, text, limits, example, common, find }
//   parts  text and placeholders { p: default text, k: kind }; the kind says what fill() puts in from the open program
'use strict';
(function () {
  const GROUPS = ['Motion', 'Tool and frame', 'Gripper and welding', 'Flow', 'Counters', 'Other', 'Building blocks'];
  const pos = { p: 'P001', k: 'pos' }, vj = { p: '25.00', k: 'MOVJ' }, vl = { p: '100.0', k: 'MOVL' }, vc = { p: '100.0', k: 'MOVC' };
  const n = p => ({ p, k: 'num' }), cnt = { p: 'B001', k: 'var' }, lab = { p: 'LABEL1', k: 'label' };

  const LIST = [
    // ---------- motion ----------
    { id: 'movj', op: 'MOVJ', group: 'Motion', common: true, title: 'Joint motion', syntax: 'MOVJ P001 VJ=25.00', parts: ['MOVJ ', pos, ' VJ=', vj],
      text: 'Moves all axes together to a taught position. This is the fastest way, but the tool does not move on a straight line. Use it for long moves in free space.',
      limits: 'VJ: 0.01–100 % of the axis speed.', example: 'MOVJ P001 VJ=25.00', find: 'move fast go to position home axis' },
    { id: 'movl', op: 'MOVL', group: 'Motion', common: true, title: 'Straight line', syntax: 'MOVL P001 V=100.0', parts: ['MOVL ', pos, ' V=', vl],
      text: 'Moves the tool point on a straight line to a taught position. Use it to approach a part, to leave it and for work along an edge.',
      limits: 'V: 0.1–2000 mm/s.', example: 'MOVL P001 V=100.0', find: 'move linear approach' },
    { id: 'movc', op: 'MOVC', group: 'Motion', title: 'Arc point', syntax: 'MOVC P001 V=100.0', parts: ['MOVC ', pos, ' V=', vc],
      text: 'One point of a circular arc. An arc needs at least three MOVC lines in a row: start, middle and end. Every two more lines add another arc.',
      limits: '3, 5, 7 … MOVC lines in a row. V: 0.1–2000 mm/s.', example: 'MOVC P001 V=100.0\nMOVC P002 V=100.0\nMOVC P003 V=100.0', find: 'move circle circular curve round' },
    { id: 'arc', op: 'MOVC', group: 'Motion', title: 'Complete arc', syntax: 'MOVC ×3', parts: ['MOVC ', pos, ' V=', vc, '\nMOVC ', pos, ' V=', vc, '\nMOVC ', pos, ' V=', vc],
      text: 'The three lines of one arc. The robot moves straight to the first position, then on the arc through the second to the third.',
      limits: 'The three positions must not lie on one line.', example: 'MOVC P001 V=100.0\nMOVC P002 V=100.0\nMOVC P003 V=100.0', find: 'arc circle circular start middle end curve' },
    { id: 'imov', op: 'IMOV', group: 'Motion', common: true, title: 'Relative motion', syntax: 'IMOV X=0.0 Y=0.0 Z=50.0 V=100.0', parts: ['IMOV X=', n('0.0'), ' Y=', n('0.0'), ' Z=', n('50.0'), ' V=', vl],
      text: 'Moves the tool on a straight line by a distance, starting where the robot is now. The directions belong to the frame chosen with FRAME. RX, RY and RZ turn the tool [°].',
      limits: 'Any of X Y Z (±10000 mm) and RX RY RZ (±360°), at least one. V at the end: 0.1–2000 mm/s.', example: 'IMOV X=0.0 Y=0.0 Z=50.0 V=100.0', find: 'move relative increment offset lift up down distance rotate turn' },
    // ---------- tool and frame ----------
    { id: 'tool', op: 'TOOL', group: 'Tool and frame', title: 'Select the tool', syntax: 'TOOL 1', parts: ['TOOL ', { p: '1', k: 'tool' }],
      text: 'Selects the tool and its tool point (TCP). 0 is the bare flange. The robot stands still while the tool changes, and it must not hold a part.',
      limits: '0–7. The tool must be mounted in the simulation.', example: 'TOOL 1', find: 'gripper torch tcp change mount flange' },
    { id: 'frame', op: 'FRAME', group: 'Tool and frame', title: 'Select the frame', syntax: 'FRAME BASE | TOOL | UF1', parts: ['FRAME ', { p: 'BASE', k: 'frame' }],
      text: 'Chooses the directions for IMOV and SHIFT: the robot base, the tool, or a user frame of the workstation. It does not change the taught positions. Every program run starts with BASE.',
      limits: 'BASE, TOOL or UF1–UF9.', example: 'FRAME BASE', find: 'coordinate system user axes directions' },
    { id: 'shift', op: 'SHIFT', group: 'Tool and frame', title: 'Shift the positions', syntax: 'SHIFT X=0.0 Y=0.0 Z=0.0', parts: ['SHIFT X=', n('0.0'), ' Y=', n('0.0'), ' Z=', n('50.0')],
      text: 'Moves all following positions by a distance in the present frame. Several SHIFT lines add up, for example to place parts in rows. SHIFT OFF ends it.',
      limits: 'Any of X, Y, Z: ±10000 mm.', example: 'SHIFT X=0.0 Y=0.0 Z=50.0\nMOVJ P001 VJ=25.00\nSHIFT OFF', find: 'offset pallet row above' },
    { id: 'shiftoff', op: 'SHIFT', group: 'Tool and frame', title: 'End the shift', syntax: 'SHIFT OFF', parts: ['SHIFT OFF'],
      text: 'The following positions are used as they were taught.', example: 'SHIFT OFF', find: 'offset reset clear' },
    // ---------- gripper and welding ----------
    { id: 'handclose', op: 'HAND', group: 'Gripper and welding', common: true, title: 'Close the gripper', syntax: 'HAND CLOSE', parts: ['HAND CLOSE'],
      text: 'Closes the gripper and holds the part between the fingers. The program goes on when the fingers have stopped.',
      limits: 'Needs a gripper with a set TCP (TOOL n).', example: 'HAND CLOSE', find: 'grip gripper grasp pick hold take' },
    { id: 'handopen', op: 'HAND', group: 'Gripper and welding', common: true, title: 'Open the gripper', syntax: 'HAND OPEN', parts: ['HAND OPEN'],
      text: 'Opens the gripper and lets the part go. The program goes on when the fingers have stopped.',
      limits: 'Needs a gripper with a set TCP (TOOL n).', example: 'HAND OPEN', find: 'grip gripper release place drop' },
    { id: 'arcon', op: 'ARCON', group: 'Gripper and welding', title: 'Welding arc on', syntax: 'ARCON', parts: ['ARCON'],
      text: 'Switches the welding arc on. The following motions leave a seam until ARCOF.', limits: 'Needs a welding torch with a set TCP (TOOL n).', example: 'ARCON\nMOVL P001 V=10.0\nARCOF', find: 'weld welding torch seam start' },
    { id: 'arcof', op: 'ARCOF', group: 'Gripper and welding', title: 'Welding arc off', syntax: 'ARCOF', parts: ['ARCOF'],
      text: 'Switches the welding arc off. Always use it before the torch leaves the part.', example: 'ARCOF', find: 'weld welding torch seam end stop' },
    // ---------- flow ----------
    { id: 'timer', op: 'TIMER', group: 'Flow', common: true, title: 'Wait', syntax: 'TIMER T=0.50', parts: ['TIMER T=', n('0.50')],
      text: 'The robot waits for this time.', limits: 'T: 0.01–600 s.', example: 'TIMER T=0.50', find: 'pause delay seconds time' },
    { id: 'label', op: 'LABEL', group: 'Flow', title: 'Label', syntax: '*LABEL', parts: ['*', { p: 'LABEL1', k: 'newlabel' }],
      text: 'A mark that JUMP goes to. Each label may appear once in a program.', limits: 'Up to 12 characters: A–Z, 0–9 and _.', example: '*LABEL1', find: 'mark jump target' },
    { id: 'jump', op: 'JUMP', group: 'Flow', title: 'Jump', syntax: 'JUMP *LABEL', parts: ['JUMP *', lab],
      text: 'Continues at the label. A loop without a motion or a TIMER in it is stopped with an error.', example: '*LABEL1\nTIMER T=0.50\nJUMP *LABEL1', find: 'goto go to loop repeat' },
    { id: 'jumpif', op: 'JUMP', group: 'Flow', title: 'Jump with a condition', syntax: 'JUMP *LABEL IF B001<4', parts: ['JUMP *', lab, ' IF ', cnt, '<', n('4')],
      text: 'Continues at the label only when the condition is true, otherwise with the next line. The right side is a number or another counter.',
      limits: '=  <>  <  >  <=  >=', example: '*LABEL1\nTIMER T=0.50\nINC B001\nJUMP *LABEL1 IF B001<4', find: 'if when condition compare branch loop' },
    { id: 'call', op: 'CALL', group: 'Flow', common: true, title: 'Call a program', syntax: 'CALL PROGRAM', parts: ['CALL ', { p: 'PROGRAM', k: 'prog' }],
      text: 'Runs another program of the same robot, then goes on with the next line. Tool, frame, shift and counters stay as the called program leaves them.',
      limits: 'Up to 10 calls deep. A program can\'t call itself.', example: 'CALL HOME', find: 'subprogram subroutine job run other' },
    { id: 'ret', op: 'RET', group: 'Flow', title: 'Return', syntax: 'RET', parts: ['RET'],
      text: 'Goes back to the program that made the CALL. In the main program it ends the program.', example: 'RET', find: 'back end subprogram' },
    { id: 'end', op: 'END', group: 'Flow', title: 'End of the program', syntax: 'END', parts: ['END'],
      text: 'The program ends here. In a called program it goes back to the calling program.', example: 'END', find: 'stop finish' },
    // ---------- counters ----------
    { id: 'set', op: 'SET', group: 'Counters', title: 'Set a counter', syntax: 'SET B001 0', parts: ['SET ', cnt, ' ', n('0')],
      text: 'Gives a counter a value. All counters are 0 when a program is started.', limits: 'B000–B099, whole numbers −32768…32767.', example: 'SET B001 0', find: 'variable number value' },
    { id: 'inc', op: 'INC', group: 'Counters', title: 'Counter plus 1', syntax: 'INC B001', parts: ['INC ', cnt],
      text: 'Adds 1 to a counter.', limits: 'B000–B099.', example: 'INC B001', find: 'increase add count up variable' },
    { id: 'dec', op: 'DEC', group: 'Counters', title: 'Counter minus 1', syntax: 'DEC B001', parts: ['DEC ', cnt],
      text: 'Takes 1 from a counter.', limits: 'B000–B099.', example: 'DEC B001', find: 'decrease subtract count down variable' },
    // ---------- other ----------
    { id: 'msg', op: 'MSG', group: 'Other', title: 'Show a message', syntax: 'MSG Text', parts: ['MSG ', { p: 'Text', k: 'text' }],
      text: 'Shows a text in the program panel and in the event log. The robot does not wait.', limits: 'Up to 120 characters.', example: 'MSG Part placed', find: 'message log display print text' },
    { id: 'nop', op: 'NOP', group: 'Other', title: 'No operation', syntax: 'NOP', parts: ['NOP'], text: 'Does nothing. Often used as the first line.', example: 'NOP', find: 'empty nothing' },
    { id: 'comment', op: 'COMMENT', group: 'Other', title: 'Comment', syntax: "' text", parts: ["' ", { p: 'Comment', k: 'text' }],
      text: 'A note for people. The robot ignores this line.', example: "' Pick the part from the table", find: 'comment note remark' },
    // ---------- building blocks ----------
    { id: 'b-pick', op: 'BLOCK', group: 'Building blocks', title: 'Pick a part', syntax: 'Pick block',
      parts: ['HAND OPEN\nSHIFT X=0.0 Y=0.0 Z=', n('80.0'), '\nMOVJ ', { p: 'P001', k: 'pos', id: 1 }, ' VJ=', vj, '\nSHIFT OFF\nMOVL ', { k: 'same', id: 1 }, ' V=', vl, '\nHAND CLOSE\nIMOV X=0.0 Y=0.0 Z=80.0 V=', vl],
      text: 'Moves above the part, down, closes the gripper and lifts the part. Only the gripping position has to be taught; the way above it comes from SHIFT. Use it with FRAME BASE.',
      limits: 'Needs a gripper (TOOL n). SHIFT OFF also ends a shift that was set before.',
      example: 'HAND OPEN\nSHIFT X=0.0 Y=0.0 Z=80.0\nMOVJ P001 VJ=25.00\nSHIFT OFF\nMOVL P001 V=100.0\nHAND CLOSE\nIMOV X=0.0 Y=0.0 Z=80.0 V=100.0', find: 'pick grip take part gripper' },
    { id: 'b-place', op: 'BLOCK', group: 'Building blocks', title: 'Place a part', syntax: 'Place block',
      parts: ['SHIFT X=0.0 Y=0.0 Z=', n('80.0'), '\nMOVJ ', { p: 'P002', k: 'pos', id: 1 }, ' VJ=', vj, '\nSHIFT OFF\nMOVL ', { k: 'same', id: 1 }, ' V=', vl, '\nHAND OPEN\nIMOV X=0.0 Y=0.0 Z=80.0 V=', vl],
      text: 'Moves above the target, down, opens the gripper and moves up again. Only the placing position has to be taught. Use it with FRAME BASE.',
      limits: 'Needs a gripper (TOOL n). SHIFT OFF also ends a shift that was set before.',
      example: 'SHIFT X=0.0 Y=0.0 Z=80.0\nMOVJ P002 VJ=25.00\nSHIFT OFF\nMOVL P002 V=100.0\nHAND OPEN\nIMOV X=0.0 Y=0.0 Z=80.0 V=100.0', find: 'place put release drop part gripper' },
    { id: 'b-loop', op: 'BLOCK', group: 'Building blocks', title: 'Loop with a counter', syntax: 'Loop block',
      parts: ['SET ', { p: 'B001', k: 'newvar', id: 1 }, ' 0\n*', { p: 'LOOP', k: 'newlabel', id: 2 }, '\nTIMER T=', n('0.50'), '\nINC ', { k: 'same', id: 1 }, '\nJUMP *', { k: 'same', id: 2 }, ' IF ', { k: 'same', id: 1 }, '<', n('4')],
      text: 'Repeats the lines between the label and INC. Replace the TIMER line with your own lines.', limits: 'Use another counter for a loop inside a loop.',
      example: 'SET B001 0\n*LOOP\nTIMER T=0.50\nINC B001\nJUMP *LOOP IF B001<4', find: 'loop repeat times count cycle for' },
    { id: 'b-row', op: 'BLOCK', group: 'Building blocks', title: 'Positions in a row', syntax: 'Row block',
      parts: ['SET ', { p: 'B001', k: 'newvar', id: 1 }, ' 0\n*', { p: 'ROW', k: 'newlabel', id: 2 }, '\nMOVL ', { p: 'P001', k: 'pos' }, ' V=', vl, '\nIMOV X=0.0 Y=0.0 Z=80.0 V=', vl, '\nSHIFT X=', n('60.0'), ' Y=', n('0.0'), ' Z=0.0\nINC ', { k: 'same', id: 1 }, '\nJUMP *', { k: 'same', id: 2 }, ' IF ', { k: 'same', id: 1 }, '<', n('4'), '\nSHIFT OFF'],
      text: 'Goes to one taught position several times, each time shifted by the same distance, for example to fill a row on a pallet.', limits: 'The distance belongs to the frame chosen with FRAME.',
      example: 'SET B001 0\n*ROW\nMOVL P001 V=100.0\nIMOV X=0.0 Y=0.0 Z=80.0 V=100.0\nSHIFT X=60.0 Y=0.0 Z=0.0\nINC B001\nJUMP *ROW IF B001<4\nSHIFT OFF', find: 'pallet row pattern shift stack' },
    { id: 'b-weld', op: 'BLOCK', group: 'Building blocks', title: 'Weld a seam', syntax: 'Weld block',
      parts: ['MOVL ', { p: 'P001', k: 'pos' }, ' V=', vl, '\nARCON\nTIMER T=0.30\nMOVL ', { p: 'P002', k: 'pos' }, ' V=', n('10.0'), '\nARCOF\nFRAME TOOL\nIMOV X=0.0 Y=0.0 Z=', n('-80.0'), ' V=', vl, '\nFRAME BASE'],
      text: 'Moves to the start of the seam, welds a straight seam to the second position and moves the torch back along its own axis.', limits: 'Needs a welding torch (TOOL n).',
      example: 'MOVL P001 V=100.0\nARCON\nTIMER T=0.30\nMOVL P002 V=10.0\nARCOF\nFRAME TOOL\nIMOV X=0.0 Y=0.0 Z=-80.0 V=100.0\nFRAME BASE', find: 'weld welding seam torch arc' },
    { id: 'b-start', op: 'BLOCK', group: 'Building blocks', title: 'Start of a program', syntax: 'Start block',
      parts: ['NOP\nTOOL ', { p: '1', k: 'tool' }, '\nFRAME BASE\nSHIFT OFF\nMOVJ ', { p: 'P001', k: 'pos' }, ' VJ=', vj],
      text: 'Selects tool and frame, switches off an old shift and moves to a safe first position.', example: 'NOP\nTOOL 1\nFRAME BASE\nSHIFT OFF\nMOVJ P001 VJ=25.00', find: 'start begin header home safe' },
  ];
  const BY = new Map(LIST.map(e => [e.id, e]));
  const OPS = [...new Set(LIST.map(e => e.op))].filter(o => !['LABEL', 'COMMENT', 'BLOCK'].includes(o));
  const COMMENT = /^\s*'/;

  // ---------- what a line is ----------
  const opOf = t => (COMMENT.test(t) ? 'COMMENT' : /^\s*\*/.test(t) ? 'LABEL' : ((/^\s*([A-Za-z]+)/.exec(t) || ['', ''])[1]).toUpperCase());
  // entry that describes a program line, or null
  function help(t) {
    const op = opOf(t);
    if (op === 'HAND') return BY.get(/\bOPEN\b/i.test(t) ? 'handopen' : 'handclose');
    if (op === 'SHIFT') return BY.get(/\bOFF\b/i.test(t) ? 'shiftoff' : 'shift');
    if (op === 'JUMP') return BY.get(/\bIF\b/i.test(t) ? 'jumpif' : 'jump');
    return LIST.find(e => e.op === op && e.op !== 'BLOCK') || null;
  }
  // instruction words in capitals; names after CALL, texts and comments stay as they are
  function upper(t) {
    const op = opOf(t);
    if (op === 'COMMENT' || !(op === 'LABEL' || OPS.includes(op))) return t;
    if (op === 'CALL' || op === 'MSG') return t.replace(/[A-Za-z]+/, x => x.toUpperCase());
    return t.replace(/[a-z]+/g, x => x.toUpperCase());
  }
  // 0 = the instruction starts with the text, 1 = words of the title, 2 = search words, 3 = the text is somewhere, -1 = no match
  function rank(e, query) {
    const q = String(query).trim().toLowerCase();
    if (!q) return 0;
    const line = e.op === 'BLOCK' ? '' : plain(e).toLowerCase();
    if (line.startsWith(q) || e.op.toLowerCase() === q) return 0;
    const W = q.split(/\s+/), has = t => { const words = t.toLowerCase().split(/[^a-z0-9]+/); return W.every(w => words.some(x => x.startsWith(w))); };
    if (has(e.title)) return 1;
    if (has(`${e.title} ${e.find || ''} ${e.op === 'BLOCK' ? e.syntax : e.op}`)) return 2;
    const all = `${e.title} ${e.syntax} ${e.text} ${e.limits || ''} ${e.find || ''}`.toLowerCase();
    return W.every(w => w.length > 2 && all.includes(w)) ? 3 : -1;
  }
  const plain = e => e.parts.map(x => (typeof x === 'string' ? x : x.p || '')).join('');

  // ---------- context ----------
  // ctx { lines, li, pos, progs:[names], tools:[{n,name,type}], tool, frames:[{ref,name}], speed:{MOVJ,MOVL,MOVC} }; everything is optional
  const get = (c, k, d) => (c && c[k] != null ? c[k] : d);
  // what one line contains; kept by text, because the same lines are asked for with every key
  const INFO = new Map();
  function info(t) {
    let x = INFO.get(t), m;
    if (x) return x;
    const op = opOf(t); x = { op, pos: null, speed: null, label: null, jump: null, vars: null, call: null };
    if (op === 'LABEL') { if ((m = /^\s*\*([A-Z0-9_]{1,12})\s*$/i.exec(t))) x.label = m[1].toUpperCase(); }
    else if (op === 'CALL') x.call = t.trim().slice(4).trim().toLowerCase();
    else if (op && op !== 'COMMENT' && op !== 'MSG') {
      if ((m = /\bP\d{3}\b/i.exec(t))) x.pos = m[0].toUpperCase();
      if (/^MOV/.test(op) && (m = /\bV?J?=\s*(\d+(?:\.\d+)?)\s*$/i.exec(t))) x.speed = m[1];
      if (op === 'JUMP' && (m = /\*([A-Z0-9_]{1,12})/i.exec(t))) x.jump = m[1].toUpperCase();
      if (/^(JUMP|SET|INC|DEC)$/.test(op) && (m = t.match(/\bB\d{3}\b/gi))) x.vars = m.map(v => v.toUpperCase());
    }
    if (INFO.size > 20000) INFO.clear();
    INFO.set(t, x);
    return x;
  }
  function scan(c) {
    if (c && c._s) return c._s;
    const L = get(c, 'lines', []), used = new Set(), labels = new Set(), jumps = [], vars = new Set(), calls = new Set(), speed = {}; let hasTool = false, hasEnd = false;
    for (let i = 0; i < L.length; i++) {
      const x = info(L[i]);
      if (x.pos) used.add(x.pos);
      if (x.speed) speed[x.op] = x.speed;
      if (x.label) labels.add(x.label);
      if (x.jump) jumps.push(x.jump);
      if (x.vars) x.vars.forEach(v => vars.add(v));
      if (x.call) calls.add(x.call);
      if (x.op === 'TOOL') hasTool = true; else if (x.op === 'END') hasEnd = true;
    }
    const names = Object.keys(get(c, 'pos', {})).sort();
    const s = { used, labels: [...labels], jumps, vars: [...vars], calls, speed, hasTool, hasEnd, names, free: names.filter(x => !used.has(x)) };
    if (c) c._s = s;
    return s;
  }
  // positions for new motions: taught ones that no line uses, then free names
  function nextPos(c, count) {
    const P = get(c, 'pos', {}), s = scan(c), out = s.free.slice(0, count);
    if (!out.length && count === 1) { if (s.names.length) return [s.names[0]]; }
    for (let i = 1; out.length < count && i < 1000; i++) { const x = 'P' + String(i).padStart(3, '0'); if (!P[x] && !s.used.has(x)) out.push(x); }
    while (out.length < count) out.push('P001');
    return out;
  }
  const speedOf = (c, op, d) => scan(c).speed[op] || get(get(c, 'speed', null), op, d);
  function freeLabel(c, base) { const L = scan(c).labels, b = base.replace(/\d+$/, ''); if (!L.includes(base)) return base; for (let i = 2; ; i++) if (!L.includes(b + i)) return b + i; }
  function freeVar(c) { const V = scan(c).vars; for (let i = 1; i < 100; i++) { const v = 'B' + String(i).padStart(3, '0'); if (!V.includes(v)) return v; } return 'B001'; }
  // parts of an entry with values that fit the open program; equal ids get the same value
  function fill(entry, c) {
    const s = scan(c), P = nextPos(c, Math.max(1, entry.parts.filter(x => x.k === 'pos').length)), ids = {}; let k = 0;
    return entry.parts.map(x => {
      if (typeof x === 'string') return x;
      if (x.k === 'same') return { p: ids[x.id], k: 'same', id: x.id }; // follows the first placeholder with this id
      let p = x.p;
      if (x.k === 'pos') p = P[k++];
      else if (x.k === 'MOVJ' || x.k === 'MOVL' || x.k === 'MOVC') p = speedOf(c, x.k, x.p);
      else if (x.k === 'label') p = s.labels[0] || x.p;
      else if (x.k === 'newlabel') p = freeLabel(c, x.p);
      else if (x.k === 'var') p = s.vars[s.vars.length - 1] || x.p;
      else if (x.k === 'newvar') p = freeVar(c);
      else if (x.k === 'prog') p = get(c, 'progs', []).find(y => !s.calls.has(y.toLowerCase())) || get(c, 'progs', [])[0] || x.p;
      else if (x.k === 'tool') { const T = get(c, 'tools', []).filter(t => t.n > 0); if (T.length) p = String(T[0].n); }
      if (x.id) ids[x.id] = p;
      return x.id ? { p, k: x.k, id: x.id } : { p, k: x.k };
    }).reduce((a, x) => { if (typeof x === 'string' && typeof a[a.length - 1] === 'string') a[a.length - 1] += x; else a.push(x); return a; }, []);
  }
  const textOf = parts => parts.map(x => (typeof x === 'string' ? x : x.p)).join('');

  // ---------- prediction of the next line ----------
  // suggestions for the line c.li, best first: [{ label, det, text, why, sure }]; sure = nothing else makes sense
  function predict(c) {
    const L = get(c, 'lines', []), li = Math.min(get(c, 'li', L.length), L.length), s = scan(c), out = [];
    const add = (text, why, sure) => { if (!out.some(x => x.text === text)) out.push({ label: text, det: why, text, why, sure: !!sure }); };
    // instructions before this line, nearest first
    const back = []; for (let i = li - 1; i >= 0 && back.length < 400; i--) { const op = opOf(L[i]); if (op && op !== 'COMMENT') back.push({ op, t: L[i].trim() }); }
    const prev = back[0] || null, find = f => back.find(f), free = s.free;
    const move = (op, p) => `${op} ${p} ${op === 'MOVJ' ? 'VJ' : 'V'}=${speedOf(c, op, op === 'MOVJ' ? '25.00' : '100.0')}`;
    const tools = get(c, 'tools', []).filter(t => t.n > 0);

    let run = 0; while (run < back.length && back[run].op === 'MOVC') run++;
    let after = 0; for (let i = li + 1; i < L.length; i++) { const op = opOf(L[i]); if (!op || op === 'COMMENT') continue; if (op !== 'MOVC') break; after++; }
    const total = run + after, need = total < 3 ? 3 - total : total % 2 ? 0 : 1;
    if (run && need) add(move('MOVC', nextPos(c, 1)[0]), `The arc needs ${need} more ${need === 1 ? 'point' : 'points'}`, true);
    if (out.length) return out;                          // any other line would cut the arc
    // a jump to a label that doesn't exist
    const miss = s.jumps.find(j => !s.labels.includes(j));
    if (miss) add('*' + miss, 'JUMP needs this label');

    const lastTool = find(x => x.op === 'TOOL'), tn = lastTool ? +(/\d+/.exec(lastTool.t) || [NaN])[0] : NaN, tool = tools.find(t => t.n === tn) || (!lastTool ? tools.find(t => t.n === get(c, 'tool', 0)) : null);
    const hand = find(x => x.op === 'HAND'), closed = !!hand && /CLOSE/i.test(hand.t), arc = find(x => x.op === 'ARCON' || x.op === 'ARCOF'), shift = find(x => x.op === 'SHIFT');
    if (tools.length && !s.hasTool && back.every(x => x.op === 'NOP' || x.op === 'MSG')) add(`TOOL ${tools[0].n}`, `Selects ${tools[0].name}`);
    if (prev) {
      if (prev.op === 'HAND') add(`IMOV X=0.0 Y=0.0 Z=80.0 V=${speedOf(c, 'MOVL', '100.0')}`, 'Moves up from the part');
      if (prev.op === 'SET') add('*' + freeLabel(c, 'LOOP'), 'Start of a loop');
      if (prev.op === 'INC' || prev.op === 'DEC') {
        const v = (/B\d{3}/i.exec(prev.t) || ['B001'])[0].toUpperCase(), lb = find(x => x.op === 'LABEL');
        if (lb) add(`JUMP *${lb.t.slice(1).toUpperCase()} IF ${v}${prev.op === 'INC' ? '<4' : '>0'}`, 'Repeats the loop', true);
      }
      if (prev.op === 'ARCON') { const p = nextPos(c, 1)[0]; add(`MOVL ${p} V=10.0`, 'Welds to this position'); }
      if (prev.op === 'MOVL') {
        if (arc && arc.op === 'ARCON') add('ARCOF', 'Ends the seam');
        else if (tool && tool.type === 'gripper') add(closed ? 'HAND OPEN' : 'HAND CLOSE', closed ? 'Puts the part down' : 'Takes the part');
        else if (tool && tool.type === 'torch') add('ARCON', 'Starts the seam');
      }
    }
    const lastMove = find(x => /^MOV[JL]$/.test(x.op)), kind = lastMove ? lastMove.op : 'MOVJ';
    free.filter(p => !out.some(x => x.text.includes(p))).slice(0, 2).forEach(p => add(move(kind, p), `${p} is not used yet`));
    if (shift && !/OFF/i.test(shift.t) && prev.op !== 'SHIFT') add('SHIFT OFF', 'A shift is still on');
    const open = s.labels.find(l => !s.jumps.includes(l) && back.some(x => x.op === 'LABEL' && x.t.slice(1).toUpperCase() === l));
    if (open && prev && !['LABEL', 'SET', 'INC', 'DEC'].includes(prev.op)) add('JUMP *' + open, 'No line jumps to this label yet');
    const sub = get(c, 'progs', []).find(x => !s.calls.has(x.toLowerCase()));
    if (!free.length && lastMove && prev !== lastMove) { const first = back.slice().reverse().find(x => x.op === 'MOVJ'), p = first && /\bP\d{3}\b/i.exec(first.t); if (p && !lastMove.t.toUpperCase().includes(p[0].toUpperCase())) add(move('MOVJ', p[0].toUpperCase()), 'Back to the first position'); }
    if (sub && out.length < 4) add('CALL ' + sub, 'Runs this program');
    if (!s.hasEnd && back.length > 1 && !L.slice(li + 1).some(t => opOf(t))) add('END', 'The program has no END yet');
    return out.slice(0, 4);
  }

  // ---------- description for the assistant ----------
  function prompt() {
    return GROUPS.map(g => `## ${g}\n` + LIST.filter(e => e.group === g).map(e =>
      `- ${e.op === 'BLOCK' ? e.title : `${e.syntax} – ${e.title}`}. ${e.text}${e.limits ? ` Limits: ${e.limits}` : ''}` + (e.example !== e.syntax ? `\n  Example:\n${e.example.split('\n').map(x => '    ' + x).join('\n')}` : '')).join('\n')).join('\n\n');
  }

  App.Lines = { GROUPS, LIST, OPS, get: id => BY.get(id) || null, opOf, help, upper, rank, fill, textOf, scan, predict, prompt };
})();

}).call(window);
// ---- params.js
(function () { const App = window.App;
// Axis parameters: groups, labels, units and validation (shared by the model tree and project files).
'use strict';
(function () {
  const { fmt } = App;
  // l: label, u: unit, d: decimals for display; hint(hw) optional
  const GROUPS = [
    { id: 'dynamics', title: 'Weight & friction', fields: [
      { k: 'mass', l: 'Weight (mass)', u: 'kg', d: 3 },
      { k: 'motorJ', l: 'Motor inertia', u: 'kg·m²', d: 4, hint: () => 'reflected to the joint' },
      { k: 'viscous', l: 'Viscous friction', u: 'N·m·s/rad', d: 4 },
      { k: 'coulomb', l: 'Coulomb friction', u: 'N·m', d: 4 },
      { k: 'dist', l: 'Disturbance', u: 'N·m', d: 3, hint: () => 'constant external torque' } ] },
    { id: 'motion', title: 'Motion', fields: [
      { k: 'maxSpeed', l: 'Max speed', u: '°/s', d: 1, hint: hw => `joint limit ${fmt(hw.vel, 0)} °/s` },
      { k: 'maxAccel', l: 'Max acceleration', u: '°/s²', d: 0 },
      { k: 'minDeg', l: 'Soft limit min', u: '°', d: 1, hint: hw => `hard ${+hw.lo.toFixed(3)}°` },
      { k: 'maxDeg', l: 'Soft limit max', u: '°', d: 1, hint: hw => `hard ${+hw.hi.toFixed(3)}°` } ] },
    { id: 'alarms', title: 'Torque & alarms', fields: [
      { k: 'maxTorque', l: 'Torque limit', u: 'N·m', d: 2, hint: () => '= 100 % output' },
      { k: 'errAlarm', l: 'Position error alarm', u: '°', d: 2 },
      { k: 'speedWarn', l: 'Speed warning', u: '%', d: 0, hint: () => 'of the joint speed limit' } ] },
  ];
  // controller gains (Tuning window)
  const GAINS = {
    pid: [
      { k: 'kp', l: 'Kp', u: 'N·m/°', d: 4, hint: () => 'proportional: stiffness' },
      { k: 'ki', l: 'Ki', u: 'N·m/(°·s)', d: 4, hint: () => 'integral: removes the remaining error' },
      { k: 'kd', l: 'Kd', u: 'N·m·s/°', d: 4, hint: () => 'derivative: damping' } ],
    cascade: [
      { k: 'kv', l: 'Position gain Kv', u: '1/s', d: 2, hint: () => 'position error to speed' },
      { k: 'kvp', l: 'Speed gain Kp', u: 'N·m·s/°', d: 4, hint: () => 'speed error to torque' },
      { k: 'tn', l: 'Integral time Tn', u: 'ms', d: 1, hint: () => 'smaller is stronger' },
      { k: 'vff', l: 'Speed feedforward', u: '%', d: 0, hint: () => '100 % removes the lag' },
      { k: 'tff', l: 'Model feedforward', u: '%', d: 0, hint: () => 'torque from the robot model' },
      { k: 'tf', l: 'Torque filter', u: 'ms', d: 2, hint: () => 'smooths the torque' } ],
  };
  const FIELDS = GROUPS.flatMap(g => g.fields).concat(GAINS.pid, GAINS.cascade), KEYS = FIELDS.map(f => f.k);

  // returns an error string or null; c: the whole axis configuration, hw: { lo, hi, vel } in degrees
  function validate(key, v, c, hw) {
    if (!Number.isFinite(v)) return 'Enter a number';
    switch (key) {
      case 'maxSpeed': return v > 0 && v <= hw.vel + 1e-9 ? null : `0 < value ≤ ${fmt(hw.vel, 1)}`;
      case 'maxAccel': return v > 0 && v <= 1e5 ? null : '0 < value ≤ 100000';
      case 'kp': case 'kd': return v >= 0 && v <= 1e6 ? null : '0 … 1e6';
      case 'ki': return v >= 0 && v <= 1e7 ? null : '0 … 1e7';
      case 'kv': return v > 0 && v <= 1000 ? null : '0 < value ≤ 1000';
      case 'kvp': return v >= 0 && v <= 1e6 ? null : '0 … 1e6';
      case 'tn': return v >= 1 && v <= 1e5 ? null : '1 … 100000 ms';
      case 'vff': case 'tff': return v >= 0 && v <= 120 ? null : '0 … 120 %';
      case 'tf': return v >= 0 && v <= 50 ? null : '0 … 50 ms';
      case 'mass': return v >= 0 && v <= 2000 ? null : '0 … 2000 kg';
      case 'motorJ': return v >= 1e-5 && v <= 1000 ? null : '0.00001 … 1000';
      case 'viscous': case 'coulomb': return v >= 0 && v <= 1e5 ? null : '0 … 100000';
      case 'dist': return Math.abs(v) <= 1e5 ? null : '|value| ≤ 100000';
      case 'minDeg': return v < hw.lo - 1e-6 ? `≥ hard limit ${fmt(hw.lo, 3)}` : v >= c.maxDeg ? '< soft limit max' : null;
      case 'maxDeg': return v > hw.hi + 1e-6 ? `≤ hard limit ${fmt(hw.hi, 3)}` : v <= c.minDeg ? '> soft limit min' : null;
      case 'maxTorque': return v > 0 && v <= 1e6 ? null : '0 < value ≤ 1e6';
      case 'errAlarm': return v > 0 && v <= 360 ? null : '0 < value ≤ 360';
      case 'speedWarn': return v >= 1 && v <= 100 ? null : '1 … 100';
    }
    return null;
  }
  App.Params = { GROUPS, GAINS, FIELDS, KEYS, validate };
})();

}).call(window);
// ---- design.js
(function () { const App = window.App;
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

}).call(window);
// ---- check.js
(function () { const module = undefined;
// Reference: automatic checks for a school task. Runs in the browser and in Node with the same engine files.
// evaluate(App, task, work) → { points, max, checks: [{ id, type, ok, points, max, info }], end, time, problems }
// The result of the student's browser is only a preview. The points that count come from the server (see ARCHITECTURE.md).
'use strict';
(function (root) {
  const ENGINE = ['core', 'geom', 'robot', 'library', 'kin', 'cell', 'tools', 'collide', 'world', 'tune', 'sim', 'program', 'lines', 'params', 'design'];
  const N = 6, MAX_SRC = 100000, MAX_SUBS = 50, MAX_LINES = 5000;
  const NAME = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/, POS = /^P\d{3}$/;
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);

  // program from outside: copies the known fields, throws a readable error
  function readProgram(p) {
    if (!isObj(p) || typeof p.name !== 'string' || !NAME.test(p.name)) throw new Error('A program has a wrong name.');
    if (typeof p.src !== 'string' || p.src.length > MAX_SRC) throw new Error(`The text of program ${p.name} is not valid.`);
    if (!isObj(p.pos)) throw new Error(`The positions of program ${p.name} are missing.`);
    const pos = {};
    for (const k of Object.keys(p.pos)) {
      const q = p.pos[k];
      if (!POS.test(k) || !Array.isArray(q) || q.length !== N || !q.every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 36000)) throw new Error(`Position ${k.slice(0, 8)} of program ${p.name} is not valid.`);
      pos[k] = q.slice();
    }
    return { name: p.name, src: p.src.replace(/\r\n?/g, '\n'), pos };
  }
  function readWork(w) {
    if (!isObj(w) || w.format !== 'armctrl-work' || w.version !== 1) throw new Error('This is not a handed-in program.');
    if (!Array.isArray(w.subs) || w.subs.length > MAX_SUBS) throw new Error('The called programs are not valid.');
    return { main: readProgram(w.main), subs: w.subs.map(readProgram) };
  }

  // the same start as App.Session.open: joint speeds limited to speedPct
  function makeSim(App, r) {
    const def = App.Library.get(r.robotId);
    if (!def) throw new Error('The robot of the task is not in the library.');
    const e = App.Cell.validate(r.cell) || App.Tools.validate(r.tools); if (e) throw new Error(e);
    const rb = App.Robot.create(App.Design.apply(def, r.lengths || null));
    const axes = App.Sim.defaults(rb).map((c, k) => {
      const v = (rb.joints[k].velocity > 0 ? rb.joints[k].velocity : Math.PI) * App.R2D;
      return Object.assign(c, { maxSpeed: Math.floor(v * (r.speedPct || 50) / 10 + 1e-6) / 10 });
    });
    const sim = new App.Sim.Sim(rb, axes, r.payload || 0, { cell: r.cell, tools: r.tools, tool: r.tool || 0 });
    sim.setControl(r.control || 'pid');
    return sim;
  }

  // middle of a part, seen from an object: inside its box?
  function inside(App, box, part) {
    const c = App.Tf.apply(part.T, part.centre), l = App.M.mv(App.M.T(box.T.R), App.V.sub(c, box.T.t)).map(x => x * 1000), s = box.o.size;
    return Math.abs(l[0]) <= s[0] / 2 && Math.abs(l[1]) <= s[1] / 2 && l[2] >= 0 && l[2] <= s[2];
  }
  const lines = src => src.split('\n').map(t => t.trim()).filter(t => t && !t.startsWith("'")).length;

  const CHECKS = {
    program_ends: (c, x) => ({ ok: x.run.end === 'end' && !x.run.problems.length, info: x.first || (x.run.end === 'end' ? 'No error' : 'The program does not come to its end') }),
    no_collision: (c, x) => { const p = x.run.problems.find(e => /^Collision:/.test(e.msg)); return { ok: x.run.motions > 0 && x.run.end !== 'limit' && !p && !(x.run.problems.length), info: p ? p.msg : x.first || (x.run.motions ? 'Checked along the whole path' : 'The arm did not move') }; },
    parts_in: (c, x) => {
      const box = x.items.find(i => i.id === c.object); if (!box) throw new Error(`The object "${c.object}" of the task does not exist.`);
      const n = x.items.filter(i => i.part && !i.held && inside(x.App, box, i)).length;
      return { ok: n >= c.count, info: `${n} of ${c.count} in ${box.name}` };
    },
    part_at: (c, x) => {
      const it = x.items.find(i => i.id === c.part && i.part); if (!it) throw new Error(`The part "${c.part}" of the task does not exist.`);
      const d = Math.hypot(...it.T.t.map((v, i) => v * 1000 - c.p[i]));
      return { ok: !it.held && d <= c.tol, info: `${it.name} is ${d.toFixed(1)} mm away` };
    },
    time_max: (c, x) => ({ ok: x.run.end === 'end' && x.run.time <= c.seconds, info: x.run.end === 'end' ? `${x.run.time.toFixed(1)} s` : 'The program does not come to its end' }),
    // only instructions that were executed, and motions only when the arm moved: lines behind END bring no points
    uses: (c, x) => { const n = [...x.run.used].filter(i => i.op === c.op).length; return { ok: n >= (c.min || 1), info: `${c.op} is used ${n} times` }; },
    not_used: (c, x) => { const n = x.ops.filter(o => o === c.op).length; return { ok: n === 0, info: n ? `${c.op} is used ${n} times` : 'Not used' }; },
    lines_max: (c, x) => { const n = [x.work.main, ...x.work.subs].reduce((a, p) => a + lines(p.src), 0); return { ok: n <= c.lines, info: `${n} lines` }; },
  };

  // opt.ms: longest calculation time; the server allows less than the browser
  async function evaluate(App, task, work, opt = {}) {
    if (!isObj(task) || task.format !== 'armctrl-task' || task.version !== 1) throw new Error('This is not a task.');
    const w = readWork(work), id = task.record.robotId;
    const main = Object.assign({ id: 'main', robotId: id }, w.main), subs = w.subs.map((p, i) => Object.assign({ id: 'sub' + i, robotId: id }, p));
    const pl = makeSim(App, task.record).planner();
    if ([main, ...subs].reduce((a, p) => a + p.src.split('\n').length, 0) > MAX_LINES) throw new Error(`The program has more than ${MAX_LINES} lines.`);
    const run = await App.Program.simulate(pl, main, subs, { limit: 3000, ms: opt.ms || 10000, max: 3 });
    const p0 = run.problems[0], x = { App, work: w, run, items: pl.world.items, first: p0 ? `${p0.prog}, line ${p0.line + 1}: ${p0.msg}` : '',
      ops: [main, ...subs].flatMap(p => App.Program.parse(p.src, p.pos).ins.map(i => i.op)) };
    const checks = task.checks.map(c => {
      if (!Object.prototype.hasOwnProperty.call(CHECKS, c.type)) throw new Error(`The check "${c.type}" is not known.`);
      const r = CHECKS[c.type](c, x);
      return { id: c.id, type: c.type, ok: r.ok, points: r.ok ? c.points : 0, max: c.points, info: r.info };
    });
    // "needs": the points only count when another check is passed too (an empty program is fast and hits nothing)
    task.checks.forEach((c, i) => { if (c.needs && !checks.some(o => o.id === c.needs && o.ok)) checks[i].points = 0; });
    return { points: checks.reduce((a, c) => a + c.points, 0), max: checks.reduce((a, c) => a + c.max, 0), checks, end: run.end, time: run.time, problems: run.problems.map(e => ({ prog: e.prog, line: e.line + 1, msg: e.msg })) };
  }

  // Node only: loads the engine files of the repository into their own context
  function loadEngine(jsDir) {
    const fs = require('fs'), path = require('path'), vm = require('vm');
    const c = { console, performance, setTimeout, clearTimeout, MessageChannel, TextEncoder, crypto: globalThis.crypto, addEventListener() {} };
    c.window = c; c.document = { querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
    vm.createContext(c);
    for (const f of ENGINE) vm.runInContext(fs.readFileSync(path.join(jsDir, f + '.js'), 'utf8'), c, { filename: f + '.js' });
    return vm.runInContext('App', c);
  }

  const api = { evaluate, readWork, CHECKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = Object.assign({ loadEngine }, api);
  else root.App.Check = api;
})(typeof window !== 'undefined' ? window : globalThis);

}).call(window);
export const App = window.App, VERSION = '1.3.0+deb7171e43';
