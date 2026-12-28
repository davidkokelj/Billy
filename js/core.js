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
