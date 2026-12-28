// 3D viewer: WebGL renderer (robot, workstation, tool), Fusion-style navigation (ViewCube, nav bar, mouse), picking, overlays.
'use strict';
(function () {
  const { V, M, D, clamp } = App;
  const FOVY = 28 * D;

  // ---------- 4x4 column-major ----------
  const mul4 = (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  };
  const fromTf = T => { const R = T.R, t = T.t; return new Float32Array([R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, t[0], t[1], t[2], 1]); };
  const nrm3 = R => new Float32Array([R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]);
  const I3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

  const VS = `attribute vec3 aPos; attribute vec3 aNrm; uniform mat4 uM; uniform mat4 uVP; uniform mat3 uN;
varying vec3 vN; varying vec3 vW;
void main(){ vec4 w = uM * vec4(aPos, 1.0); vW = w.xyz; vN = uN * aNrm; gl_Position = uVP * w; }`;
  // fragment shader; warn = text of the function that adds the warning colours (js/warn.js)
  const PASS = 'vec4 warn(vec4 c, vec3 p) { return c; }';
  const FS = warn => `precision highp float;
varying vec3 vN; varying vec3 vW;
uniform vec3 uAlb; uniform float uKs; uniform float uSh; uniform vec3 uL1; uniform vec3 uL2;
uniform vec3 uEye; uniform vec3 uFwd; uniform float uOrtho; uniform vec4 uTint; uniform vec4 uFlat; uniform float uMode; uniform float uAlpha;
${warn}
void main(){
  if (uMode > 0.5) { gl_FragColor = uFlat; return; }
  vec3 N = normalize(vN);
  vec3 Vv = uOrtho > 0.5 ? -uFwd : normalize(uEye - vW);
  if (dot(N, Vv) < 0.0) N = -N;
  vec3 alb = mix(uAlb, uTint.rgb, uTint.a);
  float d1 = max(dot(N, uL1), 0.0), d2 = max(dot(N, uL2), 0.0);
  float hemi = 0.14 * (0.6 + 0.4 * N.z);
  vec3 H = normalize(uL1 + Vv);
  float sp = d1 > 0.0 ? uKs * pow(max(dot(N, H), 0.0), uSh) : 0.0;
  float nv = max(dot(N, Vv), 0.0);
  float rim = 0.10 * (1.0 - nv) * (1.0 - nv);
  vec3 c = alb * (hemi + 0.9 * d1 + 0.28 * d2) + sp + rim * vec3(0.85, 0.92, 1.0);
  gl_FragColor = warn(vec4(sqrt(clamp(c, 0.0, 1.0)), uAlpha), vW);
}`;
  const LVS = `attribute vec3 aPos; attribute vec4 aCol; uniform mat4 uVP; varying vec4 vC; void main(){ vC = aCol; gl_Position = uVP * vec4(aPos, 1.0); }`;
  const LFS = `precision mediump float; varying vec4 vC; void main(){ gl_FragColor = vC; }`;

  function compile(gl, vs, fs) {
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos'); gl.bindAttribLocation(p, 1, 'aNrm'); gl.bindAttribLocation(p, 1, 'aCol');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  const FACES = [
    { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1], t: 'FRONT' },
    { n: [-1, 0, 0], u: [0, -1, 0], v: [0, 0, 1], t: 'BACK' },
    { n: [0, 1, 0], u: [-1, 0, 0], v: [0, 0, 1], t: 'RIGHT' },
    { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1], t: 'LEFT' },
    { n: [0, 0, 1], u: [0, 1, 0], v: [-1, 0, 0], t: 'TOP' },
    { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0], t: 'BOTTOM' },
  ];
  const ICO = {
    select: '<path d="M6 3.5L18 11L12.6 12.4L10 18.5Z"/>',
    orbit: '<ellipse cx="12" cy="12" rx="8.5" ry="4"/><path d="M12 3.5V20.5"/><path d="M17.5 6.5L20.5 8.5L17.2 10"/>',
    pan: '<path d="M12 3V21M3 12H21M12 3L9.5 5.5M12 3L14.5 5.5M12 21L9.5 18.5M12 21L14.5 18.5M3 12L5.5 9.5M3 12L5.5 14.5M21 12L18.5 9.5M21 12L18.5 14.5"/>',
    zoom: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15L20.5 20.5M8 10.5H13M10.5 8V13"/>',
    fit: '<path d="M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15"/><rect x="8.5" y="8.5" width="7" height="7"/>',
    home: '<path d="M4 11.5L12 4.5L20 11.5M6.5 10V19.5H17.5V10"/>',
    disp: '<rect x="3" y="4.5" width="18" height="12" rx="1"/><path d="M9 20H15M12 16.5V20"/>',
  };
  const SEL_TINT = [0.02, 0.30, 0.72, 0.5], HOV_TINT = [0.10, 0.48, 0.88, 0.32], NO_TINT = [0, 0, 0, 0];
  const HOME = { az: -40, el: 20 };
  const GHOST = [0.02, 0.30, 0.38];                                  // preview robot
  const REF_TINT = [0.62, 0.67, 0.72, 0.8];                         // robot as reference (workstation window)
  const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], AXC = ['#C62828', '#2E7D32', '#1565C0'];
  const ITEM0 = 1 << 14;                                              // pick numbers of workstation objects start here
  const BEAD = { step: 0.002, r: 0.005, seg: 10, color: [0.36, 0.25, 0.18], ks: 0.6, sh: 26 };   // weld seam [m]

  // weld bead along world points: a tube with the ripples of a real seam, resampled to equal steps
  function beadMesh(pts) {
    const P = [pts[0]];
    let need = BEAD.step;
    for (let i = 1; i < pts.length; i++) {
      let a = pts[i - 1], l = V.len(V.sub(pts[i], a));
      while (l >= need) { a = V.add(a, V.mul(V.sub(pts[i], a), need / l)); P.push(a); l = V.len(V.sub(pts[i], a)); need = BEAD.step; }
      need -= l;
    }
    const m = App.Geom.newMesh(), n = P.length;
    if (n < 2) { App.Geom.sphere(m, P[0], BEAD.r); return App.Geom.finalize(m); }
    P.forEach((p, i) => {
      const d = V.nrm(V.sub(P[Math.min(i + 1, n - 1)], P[Math.max(i - 1, 0)]));
      const u = V.nrm(Math.abs(d[2]) < 0.9 ? V.cross(d, [0, 0, 1]) : V.cross(d, [1, 0, 0])), w = V.cross(d, u);
      const r = BEAD.r * (i === 0 || i === n - 1 ? 0.55 : i % 2 ? 0.86 : 1.08);
      for (let k = 0; k < BEAD.seg; k++) {
        const a = k / BEAD.seg * 2 * Math.PI, e = V.add(V.mul(u, Math.cos(a)), V.mul(w, Math.sin(a)));
        m.v.push(V.add(p, V.mul(e, r))); m.n.push(e);
      }
    });
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < BEAD.seg; k++) {
      const a = i * BEAD.seg + k, b = i * BEAD.seg + (k + 1) % BEAD.seg;
      m.f.push(a, b, a + BEAD.seg, b, b + BEAD.seg, a + BEAD.seg);
    }
    for (const [i, s] of [[0, 1], [n - 1, -1]]) {
      const c = m.v.length, q = V.nrm(V.sub(P[Math.max(i - 1, 0)], P[Math.min(i + 1, n - 1)]));
      m.v.push(P[i]); m.n.push(V.mul(q, s));
      for (let k = 0; k < BEAD.seg; k++) m.f.push(c, i * BEAD.seg + k, i * BEAD.seg + (k + 1) % BEAD.seg);
    }
    return App.Geom.finalize(m);
  }

  class Viewer {
    constructor(host) {
      this.host = host;
      this.cv = document.createElement('canvas'); this.cv.className = 'gl';
      this.ov = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); this.ov.setAttribute('class', 'overlay');
      host.appendChild(this.cv); host.appendChild(this.ov);
      this.cam = { az: HOME.az, el: HOME.el, dist: 2, tgt: [0, 0, 0.3], persp: true };
      this.disp = { grid: true, shadow: true, reach: true, labels: true, frames: true, marks: true }; // marks: warning colours and preview pose; not in pictures
      this.tool = 'select'; this.sel = 0; this.hover = -1; this.dirty = true;
      this.onSelect = () => {};
      this.world = null; this.worldV = -1; this.items = []; this.toolParts = []; this.seams = []; this.item = null; this.hoverItem = null;
      this.warnings = []; this.ghost = null;        // see setWarnings, setGhost
      this.meshes = new Map();                      // workstation meshes on the graphics card, by type, size and colour
      this.ref = false;                             // true: the robot is only shown as a reference and can't be picked
      this.edit = null;                             // workstation window: { down(e, x, y), hover(x, y, e), overlay(k) }, see workstation.js
      this.initGL();
      this.buildNav();
      this.bindInput();
      new ResizeObserver(() => { this.resize(); this.dirty = true; }).observe(host);
      this.resize();
    }

    // ---------- GL setup ----------
    initGL() {
      const opts = { antialias: true, alpha: true, stencil: true, premultipliedAlpha: true };
      const gl = this.cv.getContext('webgl2', opts) || this.cv.getContext('webgl', opts);
      if (!gl) throw new Error('WebGL is not available on this computer.');
      this.gl = gl;
      try { this.prog = compile(gl, VS, FS(App.Warn && App.Warn.GLSL || PASS)); }
      catch (e) { console.error('Warning colours are not available:', e); this.prog = compile(gl, VS, FS(PASS)); this.noWarn = true; }
      this.lprog = compile(gl, LVS, LFS);
      this.cv.addEventListener('webglcontextlost', e => { e.preventDefault(); App.toast('3D view lost its graphics context. Reload the program.', 'error', 8000); });
      this.parts = []; this.gridBuf = null;
    }
    resize() {
      const r = this.host.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      this.W = Math.max(1, Math.round(r.width)); this.H = Math.max(1, Math.round(r.height)); this.dpr = dpr;
      this.cv.width = Math.round(this.W * dpr); this.cv.height = Math.round(this.H * dpr);
      this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px';
      this.ov.setAttribute('width', this.W); this.ov.setAttribute('height', this.H);
    }

    upload(pos, nrm, more) {
      const gl = this.gl, vb = gl.createBuffer(), nb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.STATIC_DRAW);
      return Object.assign({ vb, nb, count: pos.length / 3 }, more);
    }
    free(list) { list.forEach(p => { this.gl.deleteBuffer(p.vb); this.gl.deleteBuffer(p.nb); }); }

    setRobot(rb) {
      this.free(this.parts);
      this.world = null; this.syncWorld(); // setWorld follows
      this.warnings = []; this.ghost = null;
      this.parts = [];
      this.rb = rb;
      this.localBox = rb.bodies.map(() => null);
      rb.bodies.forEach((b, i) => (b.visuals || []).forEach(v => {
        if (!v.pos || !v.pos.length) return;
        this.parts.push(this.upload(v.pos, v.nrm, { body: i, color: v.color, ks: v.ks, sh: v.sh }));
        const bx = App.Geom.bounds(v.pos), cur = this.localBox[i];
        this.localBox[i] = cur ? { mn: cur.mn.map((x, k) => Math.min(x, bx.mn[k])), mx: cur.mx.map((x, k) => Math.max(x, bx.mx[k])) } : bx;
      }));
      this.size = Math.max(rb.reach, 0.2);
      this.buildGrid();
      this.sel = 0; this.hover = -1;
      this.setPose(rb.home);
      this.home(false);
      this.fresh = true;
    }

    // ---------- workstation, tool and weld seams ----------
    // world: App.World or null; the first workstation after setRobot also sets the camera
    setWorld(world) {
      this.world = world || null; this.worldV = -1; this.item = null; this.hoverItem = null;
      this.syncWorld();
      if (this.fresh && this.rb) { this.fresh = false; if (this.items.length) this.home(false); }
      this.dirty = true;
    }
    mesh(key, make) {
      let m = this.meshes.get(key);
      if (!m) {
        const vis = (make() || []).filter(v => v.pos && v.pos.length);
        let box = null;
        vis.forEach(v => { const b = App.Geom.bounds(v.pos); box = box ? { mn: box.mn.map((x, k) => Math.min(x, b.mn[k])), mx: box.mx.map((x, k) => Math.max(x, b.mx[k])) } : b; });
        m = { box, parts: vis.map(v => this.upload(v.pos, v.nrm, { color: v.color, ks: v.ks == null ? 0.1 : v.ks, sh: v.sh || 20, move: v.move || 0 })) };
        this.meshes.set(key, m);
      }
      m.used = true;
      return m;
    }
    // brings the buffers in line with the present world; unchanged shapes stay on the graphics card
    syncWorld() {
      const w = this.world;
      this.worldV = w ? w.version : -1;
      this.meshes.forEach(m => { m.used = false; });
      this.items = (w && w.items || []).map(it => {
        const o = it.o || it;
        return { it, id: it.id, name: o.name, mesh: this.mesh([o.type, o.size, o.color, o.pts || ''].join('|'), () => it.visuals || App.Cell.visuals(o)) };
      });
      const t = w && w.tool;
      this.toolMesh = t && App.Tools && App.Tools.visuals ? this.mesh('tool|' + t.type, () => App.Tools.visuals(t)) : null;
      this.meshes.forEach((m, k) => { if (!m.used) { this.free(m.parts); this.meshes.delete(k); } });
      // seams grow at their end only
      const W = (w && w.welds || []).filter(p => p && p.length);
      while (this.seams.length > W.length) this.free([this.seams.pop()]);
      W.forEach((pts, i) => {
        const old = this.seams[i], len = this.seamSteps(pts, old);
        if (old && old.first === pts[0] && old.steps === len.steps && old.n <= pts.length) { old.n = pts.length; old.len = len.len; return; }
        if (old) this.free([old]);
        const m = beadMesh(pts);
        this.seams[i] = this.upload(m.pos, m.nrm, { color: BEAD.color, ks: BEAD.ks, sh: BEAD.sh, move: 0, first: pts[0], n: pts.length, len: len.len, steps: len.steps });
      });
      if (this.item != null && !this.items.some(x => x.id === this.item)) this.item = null;
      if (this.hoverItem != null && !this.items.some(x => x.id === this.hoverItem)) this.hoverItem = null;
    }
    seamSteps(pts, old) {
      let i = 1, len = 0;
      if (old && old.first === pts[0] && old.n <= pts.length) { i = old.n; len = old.len; }
      for (; i < pts.length; i++) len += V.len(V.sub(pts[i], pts[i - 1]));
      return { len, steps: Math.floor(len / BEAD.step) };
    }
    toolT(T = this.T) { const f = this.rb && this.rb.flange; return f && this.toolMesh ? App.Tf.compose(T[f.body], { R: f.R || M.I(), t: f.point }) : null; }
    tcpT() { const c = this.rb.tcp; return App.Tf.compose(this.T[c.body], { R: c.R || M.I(), t: c.point }); }
    setItem(id) { if (this.item !== id) { this.item = id == null ? null : id; this.dirty = true; } }
    setPose(q) { this.q = Array.from(q); this.T = App.Robot.fk(this.rb, this.q); this.dirty = true; }
    // TCP trail: array of world points [m] (oldest first) or null
    setTrail(pts) {
      const gl = this.gl;
      if (!pts || pts.length < 2) { this.trailN = 0; this.dirty = true; return; }
      const n = pts.length, d = new Float32Array(n * 7);
      pts.forEach((p, i) => { const a = 0.15 + 0.85 * i / (n - 1); d.set([p[0], p[1], p[2], 0.85, 0.33, 0.12, a], i * 7); });
      if (!this.trailBuf) this.trailBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW);
      this.trailN = n; this.dirty = true;
    }
    // places that are shown in red: [{ p (world, m), r (m), a (0..1), bodies: [index] | null, items: [id] | null }]
    setWarnings(list) {
      const L = Array.isArray(list) ? list : [];
      if (!L.length && !this.warnings.length) return;
      this.warnings = L; this.dirty = true;
    }
    // preview: second, transparent robot in the pose q [rad], or null
    setGhost(q) {
      const ok = this.rb && q && q.length === this.rb.n && Array.from(q).every(Number.isFinite);
      if (!ok && !this.ghost) return;
      this.ghost = ok ? App.Robot.fk(this.rb, Array.from(q)) : null; this.dirty = true;
    }
    setSelected(k) { if (this.sel !== k) { this.sel = k; this.dirty = true; } }

    buildGrid() {
      const gl = this.gl, reach = this.size, step = reach > 1.2 ? 0.2 : 0.1;
      const N = Math.ceil(reach * 1.25 / step), E = N * step, v = [];
      const line = (a, b, c) => { v.push(...a, ...c, ...b, ...c); };
      for (let i = -N; i <= N; i++) {
        const f = 1 - Math.abs(i) / (N + 1), a = i === 0 ? 0.55 : 0.12 + 0.3 * f, col = i === 0 ? [0.35, 0.41, 0.47, a] : [0.47, 0.52, 0.57, a];
        line([i * step, -E, 0], [i * step, E, 0], col); line([-E, i * step, 0], [E, i * step, 0], col);
      }
      const R = reach, segs = 96;
      for (let i = 0; i < segs; i += 2) {
        const a0 = i / segs * 2 * Math.PI, a1 = (i + 1) / segs * 2 * Math.PI;
        line([R * Math.cos(a0), R * Math.sin(a0), 0.0005], [R * Math.cos(a1), R * Math.sin(a1), 0.0005], [0.15, 0.15, 0.15, this.disp.reach ? 0.75 : 0]);
      }
      this.gridCount = { grid: (2 * N + 1) * 4, total: v.length / 7 };
      const data = new Float32Array(v);
      if (!this.gridBuf) this.gridBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.gridBuf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    }

    // ---------- camera ----------
    camera(W, H) {
      const c = this.cam, az = c.az * D, el = c.el * D;
      const dir = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
      const eye = V.add(c.tgt, V.mul(dir, c.dist)), fwd = V.mul(dir, -1);
      let right = V.cross(fwd, [0, 0, 1]);
      right = V.len(right) < 1e-6 ? [-Math.sin(az), Math.cos(az), 0] : V.nrm(right);
      const up = V.cross(right, fwd), asp = W / H, far = c.dist + 30 * this.size;
      const view = new Float32Array([right[0], up[0], -fwd[0], 0, right[1], up[1], -fwd[1], 0, right[2], up[2], -fwd[2], 0,
        -V.dot(right, eye), -V.dot(up, eye), V.dot(fwd, eye), 1]);
      let proj;
      if (c.persp) {
        const near = Math.max(c.dist * 0.01, 0.0005), f = 1 / Math.tan(FOVY / 2);
        proj = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0]);
      } else {
        const h = c.dist * Math.tan(FOVY / 2), w = h * asp, n = -far, fr = far;
        proj = new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, -2 / (fr - n), 0, 0, 0, -(fr + n) / (fr - n), 1]);
      }
      const vp = mul4(proj, view);
      return {
        eye, fwd, right, up, vp, W, H, wpp: 2 * c.dist * Math.tan(FOVY / 2) / H,
        project(p) {
          const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
          if (w <= 1e-6) return null;
          return [(x / w * 0.5 + 0.5) * W, (0.5 - y / w * 0.5) * H];
        },
      };
    }
    worldBox() {
      let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      this.localBox.forEach((b, i) => {
        if (!b) return;
        for (let k = 0; k < 8; k++) {
          const p = App.Tf.apply(this.T[i], [k & 1 ? b.mx[0] : b.mn[0], k & 2 ? b.mx[1] : b.mn[1], k & 4 ? b.mx[2] : b.mn[2]]);
          for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], p[j]); mx[j] = Math.max(mx[j], p[j]); }
        }
      });
      const R = 1.6 * this.size;
      this.items.forEach(x => {
        const T = x.it.T, b = x.mesh.box;
        if (!b || Math.hypot(T.t[0], T.t[1]) > R) return;
        for (let k = 0; k < 8; k++) {
          const p = App.Tf.apply(T, [k & 1 ? b.mx[0] : b.mn[0], k & 2 ? b.mx[1] : b.mn[1], k & 4 ? b.mx[2] : b.mn[2]]);
          for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], App.clamp(p[j], -R, R)); mx[j] = Math.max(mx[j], App.clamp(p[j], -R, R)); }
        }
      });
      if (!Number.isFinite(mn[0])) { mn = [-0.3, -0.3, 0]; mx = [0.3, 0.3, 0.6]; }
      return { mn, mx };
    }
    fitParams(az, el) {
      const b = this.worldBox(), c = V.mul(V.add(b.mn, b.mx), 0.5), r = V.len(V.sub(b.mx, b.mn)) / 2;
      if (this.items.length) {
        // with a workstation: the smallest distance that shows all corners of the box from this direction
        const a = az * D, e = el * D, dir = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)], right = [-Math.sin(a), Math.cos(a), 0], up = V.cross(dir, right);
        const ty = Math.tan(FOVY / 2) * 0.86, tx = ty * this.W / this.H;
        let d = 0;
        for (let k = 0; k < 8; k++) {
          const p = V.sub([k & 1 ? b.mx[0] : b.mn[0], k & 2 ? b.mx[1] : b.mn[1], k & 4 ? b.mx[2] : b.mn[2]], c);
          d = Math.max(d, V.dot(p, dir) + Math.max(Math.abs(V.dot(p, right)) / tx, Math.abs(V.dot(p, up)) / ty));
        }
        return { tgt: c, dist: clamp(d, 0.05 * this.size, 30 * this.size) };
      }
      return { tgt: c, dist: clamp(r / Math.sin(FOVY / 2) * 1.05, 0.05 * this.size, 30 * this.size) };
    }
    animTo(az, el, doFit) {
      const c = this.cam, a0 = c.az, e0 = c.el, t0 = c.tgt.slice(), d0 = c.dist;
      const da = ((az - a0) % 360 + 540) % 360 - 180;
      const fz = doFit ? this.fitParams(az, el) : null, st = performance.now(), dur = 380;
      cancelAnimationFrame(this.animId);
      const step = now => {
        const t = Math.min(1, (now - st) / dur), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        c.az = a0 + da * e; c.el = e0 + (el - e0) * e;
        if (fz) { c.dist = d0 + (fz.dist - d0) * e; c.tgt = V.add(t0, V.mul(V.sub(fz.tgt, t0), e)); }
        this.dirty = true;
        if (t < 1) this.animId = requestAnimationFrame(step); else c.az = ((c.az % 360) + 540) % 360 - 180;
      };
      this.animId = requestAnimationFrame(step);
    }
    home(animate = true) {
      if (animate) { this.animTo(HOME.az, HOME.el, true); return; }
      const h = this.host.getBoundingClientRect();
      if (h.width > 1 && (Math.round(h.width) !== this.W || Math.round(h.height) !== this.H)) this.resize(); // shown a moment ago
      const f = this.fitParams(HOME.az, HOME.el);
      Object.assign(this.cam, { az: HOME.az, el: HOME.el, tgt: f.tgt, dist: f.dist });
      this.dirty = true;
    }
    fit() { this.animTo(this.cam.az, this.cam.el, true); }
    view(name) {
      const V_ = { iso: [HOME.az, HOME.el, true], front: [0, 0], back: [180, 0], left: [-90, 0], right: [90, 0], top: [0, 90] }[name];
      if (V_) this.animTo(V_[0], V_[1], !!V_[2]);
    }
    dirToView(d) {
      d = V.nrm(d);
      const el = Math.asin(clamp(d[2], -1, 1)) / D, az = Math.abs(d[2]) > 0.999 ? 0 : Math.atan2(d[1], d[0]) / D;
      this.animTo(az, el, false);
    }

    // ---------- rendering ----------
    render() {
      if (this.world && this.world.version !== this.worldV) { this.syncWorld(); this.dirty = true; }
      if (!this.rb || !this.dirty) return;
      this.dirty = false;
      const gl = this.gl, k = this.camera(this.cv.width, this.cv.height);
      gl.viewport(0, 0, this.cv.width, this.cv.height);
      gl.clearColor(0, 0, 0, 0); gl.clearStencil(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      // grid and reach circle
      if (this.disp.grid || this.disp.reach) {
        const L = this.lprog; gl.useProgram(L.p); gl.uniformMatrix4fv(L.u.uVP, false, k.vp);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.gridBuf);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
        gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
        if (this.disp.grid) gl.drawArrays(gl.LINES, 0, this.gridCount.grid);
        if (this.disp.reach) gl.drawArrays(gl.LINES, this.gridCount.grid, this.gridCount.total - this.gridCount.grid);
      }
      const P = this.prog; gl.useProgram(P.p);
      gl.uniformMatrix4fv(P.u.uVP, false, k.vp);
      // planar ground shadow (stencil keeps it single-layered)
      if (this.disp.shadow && this.cam.el > 1) {
        const Ld = V.nrm([0.22, 0.12, -1]);
        const S = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, -Ld[0] / Ld[2], -Ld[1] / Ld[2], 0, 0, 0, 0, 0.0002 * this.size, 1]);
        gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        gl.uniform1f(P.u.uMode, 1); gl.uniform4f(P.u.uFlat, 0.05, 0.07, 0.09, 0.2); gl.uniformMatrix3fv(P.u.uN, false, I3);
        this.drawParts(i => mul4(S, fromTf(this.T[i])), null);
        this.drawWorld(T => mul4(S, fromTf(T)), null);
        gl.disable(gl.STENCIL_TEST);
      }
      // robot
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.uniform1f(P.u.uMode, 0);
      const L1 = V.nrm(V.add(V.add(V.mul(k.right, -0.45), V.mul(k.up, 0.75)), V.mul(k.fwd, -0.45)));
      const L2 = V.nrm(V.add(V.add(V.mul(k.right, 0.7), V.mul(k.up, -0.05)), V.mul(k.fwd, -0.35)));
      gl.uniform3fv(P.u.uL1, L1); gl.uniform3fv(P.u.uL2, L2); gl.uniform3fv(P.u.uEye, k.eye); gl.uniform3fv(P.u.uFwd, k.fwd);
      gl.uniform1f(P.u.uOrtho, this.cam.persp ? 0 : 1);
      gl.uniform1f(P.u.uAlpha, 1);
      const bodyPart = (p, i) => {
        const own = this.rb.bodies[i].owner;
        gl.uniform3fv(P.u.uAlb, p.color); gl.uniform1f(P.u.uKs, p.ks); gl.uniform1f(P.u.uSh, p.sh);
        gl.uniform4fv(P.u.uTint, this.ref ? REF_TINT : own === this.sel ? SEL_TINT : own >= 0 && own === this.hover ? HOV_TINT : NO_TINT);
        gl.uniformMatrix3fv(P.u.uN, false, nrm3(this.T[i].R));
      };
      const worldPart = (p, T, x) => {
        gl.uniform3fv(P.u.uAlb, p.color); gl.uniform1f(P.u.uKs, p.ks); gl.uniform1f(P.u.uSh, p.sh);
        const tool = x === 'tool', on = tool ? this.sel === this.rb.n : x && this.item != null && x.id === this.item, hov = tool ? this.hover === this.rb.n : x && this.hoverItem != null && x.id === this.hoverItem;
        gl.uniform4fv(P.u.uTint, tool && this.ref ? REF_TINT : on ? SEL_TINT : hov ? HOV_TINT : NO_TINT);
        gl.uniformMatrix3fv(P.u.uN, false, nrm3(T.R));
      };
      const warned = this.warnedParts();
      if (App.Warn && !this.noWarn) App.Warn.uniforms(gl, P.u, []);
      this.drawParts(i => fromTf(this.T[i]), bodyPart, warned && (i => !warned.some(w => w.body === i)));
      this.drawWorld(fromTf, worldPart, warned && (x => !warned.some(w => w.x && w.x === x)));
      if (warned) warned.forEach(w => { // far ones first; the depth pass hides the back faces of the part itself
        App.Warn.uniforms(gl, P.u, w.list);
        this.seeThrough(per => { if (w.x) this.drawWorld(fromTf, per && worldPart, x => x === w.x); else this.drawParts(i => fromTf(this.T[i]), per && bodyPart, i => i === w.body); });
      });
      if (warned) App.Warn.uniforms(gl, P.u, []);
      if (this.ghost && this.disp.marks) this.drawGhost();
      if (this.world && this.world.arc) this.drawArc(k);
      if (this.trailN > 1) {
        const L = this.lprog; gl.useProgram(L.p); gl.uniformMatrix4fv(L.u.uVP, false, k.vp);
        gl.enable(gl.BLEND); gl.depthMask(false);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuf);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
        gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
        gl.drawArrays(gl.LINE_STRIP, 0, this.trailN);
        gl.depthMask(true);
      }
      this.drawOverlay();
    }
    // bodies, objects and the tool that have warnings: [{ body | x, list, d }], far ones first; null without warnings
    warnedParts() {
      if (!this.warnings.length || !this.disp.marks || !App.Warn || this.noWarn || App.Warn.enabled === false) return null;
      const out = [], eye = this.camera(this.W, this.H), flange = this.rb.flange && this.rb.flange.body;
      const add = (k, t, test) => { const list = this.warnings.filter(test); if (list.length) out.push(Object.assign(k, { list, d: V.dot(V.sub(t, eye.eye), eye.fwd) })); };
      const all = w => !w.bodies && !w.items;
      this.rb.bodies.forEach((_, i) => { if (this.localBox[i]) add({ body: i }, this.T[i].t, w => all(w) || (w.bodies && w.bodies.includes(i))); });
      this.items.forEach(x => add({ x }, x.it.T.t, w => all(w) || (w.items && w.items.includes(x.id))));
      if (this.toolMesh) add({ x: 'tool' }, this.tcpT().t, w => all(w) || (w.bodies && w.bodies.includes(flange)));
      return out.length ? out.sort((a, b) => b.d - a.d) : null;
    }
    // draw(shaded) twice: depth only, then blended, so that only the front faces are seen
    seeThrough(draw) {
      const gl = this.gl, u = this.prog.u;
      gl.colorMask(false, false, false, false); gl.uniform1f(u.uMode, 1);
      draw(false);
      gl.colorMask(true, true, true, true); gl.uniform1f(u.uMode, 0);
      gl.enable(gl.BLEND); gl.depthFunc(gl.LEQUAL);
      draw(true);
      gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
    }
    drawGhost() {
      const gl = this.gl, u = this.prog.u, G = this.ghost;
      const same = i => V.len(V.sub(G[i].t, this.T[i].t)) < 1e-5 && G[i].R.every((x, k) => Math.abs(x - this.T[i].R[k]) < 1e-5);
      const F = this.toolT(G), moved = this.rb.bodies.map((_, i) => !same(i));
      const part = (p, R) => { gl.uniform3fv(u.uAlb, GHOST); gl.uniform1f(u.uKs, 0.15); gl.uniform1f(u.uSh, 20); gl.uniform4fv(u.uTint, NO_TINT); gl.uniformMatrix3fv(u.uN, false, nrm3(R)); };
      gl.uniform1f(u.uAlpha, 0.42);
      this.seeThrough(per => {
        this.drawParts(i => fromTf(G[i]), per && ((p, i) => part(p, G[i].R)), i => moved[i]);
        if (F && moved[this.rb.flange.body]) this.drawTool(F, fromTf, per && ((p, T) => part(p, T.R)));
      });
      gl.uniform1f(u.uAlpha, 1);
    }
    drawTool(F, modelOf, perPart) {
      const half = (this.world.opening || 0) / 2000; // fingers move along x of the flange frame
      this.toolMesh.parts.forEach(p => {
        const T = p.move ? { R: F.R, t: V.add(F.t, M.mv(F.R, [p.move * half, 0, 0])) } : F;
        this.gl.uniformMatrix4fv(this.prog.u.uM, false, modelOf(T));
        if (perPart) perPart(p, T, 'tool', -1);
        this.drawMesh(p);
      });
    }
    drawMesh(p) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, p.vb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, p.nb); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, p.count);
    }
    // workstation objects, mounted tool and weld seams; perPart(part, T, item | 'tool' | null, index); only(item | 'tool' | null) selects
    drawWorld(modelOf, perPart, only) {
      const gl = this.gl, u = this.prog.u.uM;
      this.items.forEach((x, n) => {
        if (only && !only(x)) return;
        const T = x.it.T;
        gl.uniformMatrix4fv(u, false, modelOf(T));
        x.mesh.parts.forEach(p => { if (perPart) perPart(p, T, x, n); this.drawMesh(p); });
      });
      const F = !only || only('tool') ? this.toolT() : null;
      if (F) this.drawTool(F, modelOf, perPart);
      if (this.seams.length && (!only || only(null))) {
        const T = App.Tf.I();
        gl.uniformMatrix4fv(u, false, modelOf(T));
        this.seams.forEach(p => { if (perPart) perPart(p, T, null, -1); this.drawMesh(p); });
      }
    }
    // light of the welding arc at the wire tip: two soft discs that face the camera
    drawArc(k) {
      const gl = this.gl, L = this.lprog, c0 = this.tcpT().t, N = 32, v = [];
      const toEye = this.cam.persp ? V.nrm(V.sub(k.eye, c0)) : V.mul(k.fwd, -1), c = V.add(c0, V.mul(toEye, 0.03));
      const disc = (r, a, b) => {
        for (let i = 0; i < N; i++) {
          const p = j => V.add(c, V.add(V.mul(k.right, r * Math.cos(j / N * 2 * Math.PI)), V.mul(k.up, r * Math.sin(j / N * 2 * Math.PI))));
          v.push(...c, ...a, ...p(i), ...b, ...p(i + 1), ...b);
        }
      };
      disc(0.055, [0.30, 0.62, 1, 0.55], [0.30, 0.62, 1, 0]); disc(0.013, [1, 1, 1, 1], [0.75, 0.90, 1, 0]);
      gl.useProgram(L.p); gl.uniformMatrix4fv(L.u.uVP, false, k.vp);
      gl.enable(gl.BLEND); gl.depthMask(false);
      if (!this.arcBuf) this.arcBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.arcBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
      gl.drawArrays(gl.TRIANGLES, 0, v.length / 7);
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    drawParts(modelOf, perPart, only) {
      const gl = this.gl, P = this.prog, cache = {};
      for (const p of this.parts) {
        const i = p.body; if (only && !only(i)) continue;
        gl.uniformMatrix4fv(P.u.uM, false, cache[i] || (cache[i] = modelOf(i)));
        if (perPart) perPart(p, i);
        this.drawMesh(p);
      }
    }
    // body index under a CSS pixel, or -1 (objects hide the robot behind them)
    pick(x, y) { const h = this.pickItem(x, y); return h && h.kind === 'body' ? h.i : -1; }
    // { kind: 'body', i, tool? } | { kind: 'item', id } | null; the mounted tool counts as the body it is fixed to
    pickItem(x, y) {
      if (!this.rb) return null;
      if (this.world && this.world.version !== this.worldV) this.syncWorld();
      const gl = this.gl, W = this.W, H = this.H;
      if (!this.fbo || this.fboW !== W || this.fboH !== H) {
        if (this.fbo) { gl.deleteFramebuffer(this.fbo); gl.deleteTexture(this.fboTex); gl.deleteRenderbuffer(this.fboDepth); }
        this.fbo = gl.createFramebuffer(); this.fboTex = gl.createTexture(); this.fboDepth = gl.createRenderbuffer();
        gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.bindRenderbuffer(gl.RENDERBUFFER, this.fboDepth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, W, H);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fboTex, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.fboDepth);
        this.fboW = W; this.fboH = H;
      }
      const k = this.camera(W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST);
      const P = this.prog; gl.useProgram(P.p);
      gl.uniformMatrix4fv(P.u.uVP, false, k.vp); gl.uniform1f(P.u.uMode, 1); gl.uniformMatrix3fv(P.u.uN, false, I3);
      const px = new Uint8Array(4), X = Math.floor(x), Y = H - 1 - Math.floor(y);
      gl.enable(gl.SCISSOR_TEST); gl.scissor(X, Y, 1, 1);
      const code = n => gl.uniform4f(P.u.uFlat, (n & 255) / 255, (n >> 8) / 255, 0, 1), TOOL = ITEM0 - 1;
      if (!this.ref) this.drawParts(i => fromTf(this.T[i]), (p, i) => code(i + 1));
      this.drawWorld(fromTf, (p, T, it, n) => code(it === 'tool' ? (this.ref ? 0 : TOOL) : it ? ITEM0 + n : 0));
      gl.disable(gl.SCISSOR_TEST);
      if (X >= 0 && Y >= 0 && X < W && Y < H) gl.readPixels(X, Y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.dirty = true;
      const id = px[0] + px[1] * 256;
      if (id >= ITEM0) { const it = this.items[id - ITEM0]; return it ? { kind: 'item', id: it.id } : null; }
      if (id === TOOL) return { kind: 'body', i: this.rb.flange.body, tool: true };
      return id > 0 ? { kind: 'body', i: id - 1 } : null;
    }

    // selection number of a pick: axis 0..n-1, n = tool, -1 = base or nothing
    ownerOf(h) { return !h || h.kind !== 'body' ? -1 : h.tool ? this.rb.n : this.rb.bodies[h.i].owner; }
    // line from the camera through a CSS pixel: { o, d } in world coordinates
    ray(x, y) {
      const k = this.camera(this.W, this.H);
      const p = V.add(this.cam.tgt, V.add(V.mul(k.right, (x - this.W / 2) * k.wpp), V.mul(k.up, (this.H / 2 - y) * k.wpp)));
      return this.cam.persp ? { o: k.eye, d: V.nrm(V.sub(p, k.eye)) } : { o: V.sub(p, V.mul(k.fwd, 20 * this.size)), d: k.fwd };
    }
    // metres per CSS pixel at a world point
    pxAt(k, p) { return this.cam.persp ? 2 * Math.max(1e-4, V.dot(V.sub(p, k.eye), k.fwd)) * Math.tan(FOVY / 2) / k.H : k.wpp; }

    // ---------- overlay: ViewCube, joint tags, rotation ring, triad, coordinate frames ----------
    // small axes of constant size with a name; placed = label boxes that are already in use
    frameSvg(k, T, name, px, placed) {
      const o = k.project(T.t); if (!o) return '';
      const L = px * this.pxAt(k, T.t);
      let s = '';
      AX.map((a, i) => ({ i, e: M.mv(T.R, a) })).sort((a, b) => V.dot(b.e, k.fwd) - V.dot(a.e, k.fwd)).forEach(({ i, e }) => {
        const p = k.project(V.add(T.t, V.mul(e, L)));
        if (p) s += `<line x1="${o[0].toFixed(1)}" y1="${o[1].toFixed(1)}" x2="${p[0].toFixed(1)}" y2="${p[1].toFixed(1)}" stroke="${AXC[i]}" stroke-width="2.4" stroke-linecap="round"/>`;
      });
      const w = name.length * 6.6 + 4;
      let tx = o[0] - w / 2, ty = o[1] + 17;
      for (let g = 0; g < 8 && placed.some(r => tx < r[0] + r[2] && r[0] < tx + w && Math.abs(r[1] - ty) < 14); g++) ty += 14;
      placed.push([tx, ty, w]);
      return s + `<circle cx="${o[0].toFixed(1)}" cy="${o[1].toFixed(1)}" r="2.6" fill="#272727"/><text x="${o[0].toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" font-size="12" font-weight="600" font-family="Segoe UI,sans-serif" fill="#272727" stroke="#fff" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${App.esc(name)}</text>`;
    }
    framesSvg(k) {
      const w = this.world, used = [];
      let s = '';
      if (!w || !this.disp.frames) return s;
      s += this.frameSvg(k, App.Tf.I(), 'Base', 34, used);
      (w.cell && w.cell.frames || []).forEach(f => { s += this.frameSvg(k, App.Cell.toT(f.p, f.r), 'UF' + f.n, 34, used); });
      if (!this.ref) s += this.frameSvg(k, this.tcpT(), 'TCP', 28, used);
      return `<g pointer-events="none">${s}</g>`;
    }
    markerOf(k) {
      const rb = this.rb, mk = rb.markers.find(m => m.dof === k) || {};
      const body = mk.body != null ? mk.body : rb.dofs[k];
      return { body, point: mk.point || [0, 0, 0], R: mk.R || this.size * 0.14 };
    }
    drawOverlay() {
      const k = this.camera(this.W, this.H), rb = this.rb;
      let s = this.framesSvg(k);
      // rotation ring of the selected joint
      const bi = this.ref ? null : rb.dofs[this.sel];
      if (bi != null) {
        const mk = this.markerOf(this.sel), T = this.T, J = rb.bodies[bi].joint;
        const c = App.Tf.apply(T[mk.body], mk.point), ax = M.mv(T[bi].R, J.axis);
        const u = V.nrm(Math.abs(ax[2]) < 0.9 ? V.cross(ax, [0, 0, 1]) : V.cross(ax, [1, 0, 0])), w = V.cross(ax, u);
        let d = '', ok = true;
        for (let i = 0; i <= 60; i++) {
          const a = (i / 60) * 300 * D, p = k.project(V.add(c, V.add(V.mul(u, mk.R * Math.cos(a)), V.mul(w, mk.R * Math.sin(a)))));
          if (!p) { ok = false; break; }
          d += (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
        }
        if (ok) s += `<path d="${d}" fill="none" stroke="#272727" stroke-width="2.2" marker-end="url(#arw)" pointer-events="none"/>`;
      }
      // tool point (selected as "tool" in the model tree)
      if (this.sel === rb.n) {
        const p = k.project(App.Tf.apply(this.T[rb.tcp.body], rb.tcp.point));
        if (p) s += `<g pointer-events="none" stroke="#272727" stroke-width="2" fill="none"><circle cx="${p[0]}" cy="${p[1]}" r="9"/><path d="M${p[0] - 15} ${p[1]}h30M${p[0]} ${p[1] - 15}v30"/></g>`;
      }
      if (this.disp.labels) {
        const placed = [];
        rb.dofs.forEach((_, i) => {
          const mk = this.markerOf(i), p = k.project(App.Tf.apply(this.T[mk.body], mk.point));
          if (!p) return;
          let tx = p[0] + 24, ty = p[1] - 34;
          for (let guard = 0; guard < 8 && placed.some(r => Math.abs(r[0] - tx) < 32 && Math.abs(r[1] - ty) < 20); guard++) ty -= 21;
          placed.push([tx, ty]);
          const on = i === this.sel, label = 'J' + (i + 1);
          s += `<g class="jt" data-j="${i}"><title>${App.esc(rb.joints[i].name)}</title>
            <line x1="${p[0]}" y1="${p[1]}" x2="${tx}" y2="${ty + 9}" stroke="#676564" stroke-width="1"/>
            <circle cx="${p[0]}" cy="${p[1]}" r="2.5" fill="#676564"/>
            <rect x="${tx}" y="${ty}" width="30" height="18" fill="${on ? '#272727' : '#fff'}" stroke="#272727" stroke-width="1.5"/>
            <text x="${tx + 15}" y="${ty + 13}" text-anchor="middle" font-size="12" font-weight="700" font-family="Consolas,monospace" fill="${on ? '#fff' : '#272727'}">${label}</text></g>`;
        });
      }
      // name of the object under the pointer
      const hv = this.hoverItem != null && this.items.find(x => x.id === this.hoverItem);
      if (hv && hv.mesh.box && !this.edit) {
        const b = hv.mesh.box, p = k.project(App.Tf.apply(hv.it.T, [(b.mn[0] + b.mx[0]) / 2, (b.mn[1] + b.mx[1]) / 2, b.mx[2]]));
        if (p) { const w = hv.name.length * 7 + 14; s += `<g pointer-events="none"><rect x="${p[0] - w / 2}" y="${p[1] - 30}" width="${w}" height="20" rx="2" fill="#fff" stroke="#8A8886"/><text x="${p[0]}" y="${p[1] - 16}" text-anchor="middle" font-size="12" font-family="Segoe UI,sans-serif" fill="#272727">${App.esc(hv.name)}</text></g>`; }
      }
      if (this.edit) s += this.edit.overlay(k);
      const o = [46, k.H - 62];
      const tri = [['X', [1, 0, 0], '#C62828'], ['Y', [0, 1, 0], '#2E7D32'], ['Z', [0, 0, 1], '#1565C0']].map(([n, v, col]) => {
        const sx = V.dot(v, k.right) * 30, sy = -V.dot(v, k.up) * 30;
        return `<line x1="${o[0]}" y1="${o[1]}" x2="${o[0] + sx}" y2="${o[1] + sy}" stroke="${col}" stroke-width="2"/><text x="${o[0] + sx * 1.3 - 3}" y="${o[1] + sy * 1.3 + 4}" fill="${col}" font-size="11" font-family="Consolas,monospace">${n}</text>`;
      }).join('');
      this.ov.innerHTML = `<defs><marker id="arw" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#272727"/></marker></defs>`
        + `<g pointer-events="none">${tri}</g>` + s + this.viewCube(k);
    }
    viewCube(k) {
      const cx = k.W - 72, cy = 80, s = 29, Vw = V.mul(k.fwd, -1);
      const sp = p => [cx + V.dot(p, k.right) * s, cy - V.dot(p, k.up) * s];
      const sv = w => [V.dot(w, k.right) * s, -V.dot(w, k.up) * s];
      const B = [-1, -0.62, 0.62, 1];
      let out = '', ring = '';
      for (let i = 0; i <= 64; i++) { const a = i / 64 * 2 * Math.PI, p = sp([1.75 * Math.cos(a), 1.75 * Math.sin(a), -1]); ring += (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }
      out += `<path d="${ring}" fill="rgba(255,255,255,.55)" stroke="#B4B2B1" stroke-width="1" pointer-events="none"/>`;
      for (const F of FACES.slice().sort((a, b) => V.dot(a.n, Vw) - V.dot(b.n, Vw))) {
        const vis = V.dot(F.n, Vw); if (vis <= 0.02) continue;
        const L = Math.min(255, Math.round(226 + 28 * vis));
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
          const pts = [[B[i], B[j]], [B[i + 1], B[j]], [B[i + 1], B[j + 1]], [B[i], B[j + 1]]].map(([a, b]) => sp(V.add(F.n, V.add(V.mul(F.u, a), V.mul(F.v, b)))));
          const dir = V.add(F.n, V.add(V.mul(F.u, i - 1), V.mul(F.v, j - 1)));
          out += `<polygon class="vc" data-d="${dir.join(',')}" points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" fill="rgb(${L},${L},${Math.min(255, L + 3)})"/>`;
        }
        const c = sp(F.n), U = sv(F.u), Vv = sv(V.mul(F.v, -1)), K = 44;
        out += `<text transform="matrix(${U[0] / K},${U[1] / K},${Vv[0] / K},${Vv[1] / K},${c[0]},${c[1]})" text-anchor="middle" dominant-baseline="central" font-family="Segoe UI,sans-serif" font-size="${F.t.length > 5 ? 13 : 15}" font-weight="600" fill="#464443" pointer-events="none">${F.t}</text>`;
      }
      out += `<g class="vc-home" transform="translate(${cx - 64} ${cy - 62})"><title>Home view (Home)</title><rect width="24" height="22" rx="2" fill="rgba(255,255,255,.9)" stroke="#B4B2B1"/><path d="M5 11.5L12 5.5L19 11.5M7.5 10V17H16.5V10" fill="none" stroke="#464443" stroke-width="1.6" stroke-linejoin="round"/></g>`;
      return out;
    }

    // ---------- navigation bar ----------
    buildNav() {
      const ic = n => `<svg viewBox="0 0 24 24">${ICO[n]}</svg>`;
      const nav = document.createElement('div'); nav.className = 'navbar';
      nav.innerHTML = `
        <button data-tool="select" class="on" title="Select — click a robot link to select its axis">${ic('select')}</button>
        <button data-tool="orbit" title="Orbit — left drag (or Shift + middle mouse)">${ic('orbit')}</button>
        <button data-tool="pan" title="Pan — left drag (or middle mouse)">${ic('pan')}</button>
        <button data-tool="zoom" title="Zoom — left drag (or mouse wheel)">${ic('zoom')}</button>
        <button data-act="fit" title="Fit (F6, double-click middle mouse)">${ic('fit')}</button>
        <span class="nsep"></span>
        <button data-act="home" title="Home view (Home)">${ic('home')}</button>
        <span class="nsep"></span>
        <div class="ddwrap"><button data-act="disp" title="Display settings">${ic('disp')}<span class="car">▾</span></button>
          <div class="dd">
            <div class="ddh">Camera</div>
            <label><input type="radio" name="vproj" value="p" checked> Perspective</label>
            <label><input type="radio" name="vproj" value="o"> Orthographic</label>
            <hr><div class="ddh">Show</div>
            <label><input type="checkbox" data-k="grid" checked> Grid</label>
            <label><input type="checkbox" data-k="shadow" checked> Ground shadow</label>
            <label><input type="checkbox" data-k="reach" checked> Reach envelope</label>
            <label><input type="checkbox" data-k="labels" checked> Joint labels</label>
            <label><input type="checkbox" data-k="frames" checked> Frames</label>
            ${App.Warn ? `<label title="Shows in red where a joint has reached its limit or a collision was met"><input type="checkbox" data-w${App.Warn.enabled === false ? '' : ' checked'}> Warning colours</label>` : ''}
          </div></div>`;
      this.host.appendChild(nav);
      this.nav = nav;
      const dd = nav.querySelector('.dd');
      this.CURSOR = { select: 'default', orbit: 'grab', pan: 'move', zoom: 'ns-resize' };
      nav.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => {
        this.tool = b.dataset.tool;
        nav.querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('on', x === b));
        this.ov.style.cursor = this.CURSOR[this.tool];
        if (this.tool !== 'select') this.setHover(-1, null);
      }));
      nav.querySelector('[data-act=fit]').addEventListener('click', () => this.fit());
      nav.querySelector('[data-act=home]').addEventListener('click', () => this.home());
      nav.querySelector('[data-act=disp]').addEventListener('click', e => { e.stopPropagation(); dd.classList.toggle('open'); });
      dd.addEventListener('click', e => e.stopPropagation());
      nav.addEventListener('keydown', e => { if (e.key === 'Escape' && dd.classList.contains('open')) { e.stopPropagation(); dd.classList.remove('open'); nav.querySelector('[data-act=disp]').focus(); } });
      document.addEventListener('click', () => dd.classList.remove('open'));
      dd.querySelectorAll('input[name=vproj]').forEach(r => r.addEventListener('change', () => { this.cam.persp = r.value === 'p'; this.dirty = true; }));
      dd.querySelectorAll('input[data-k]').forEach(c => c.addEventListener('change', () => {
        this.disp[c.dataset.k] = c.checked;
        if (c.dataset.k === 'reach') this.buildGrid();
        this.dirty = true;
      }));
      const wc = dd.querySelector('[data-w]');
      if (wc) wc.addEventListener('change', () => { App.Warn.enabled = wc.checked; this.dirty = true; });
      this.dd = dd;
    }

    setHover(own, id) { if (own !== this.hover || id !== this.hoverItem) { this.hover = own; this.hoverItem = id; this.dirty = true; } }

    // ---------- mouse & keyboard ----------
    bindInput() {
      const ov = this.ov;
      let op = null, lastMid = 0, hoverQueued = false, lastMove = null;
      const local = e => { const r = ov.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      ov.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
      ov.addEventListener('pointerdown', e => {
        if (e.button === 1) e.preventDefault();
        this.dd.classList.remove('open');
        const t = e.target;
        if (t.closest('.vc-home')) { this.home(); return; }
        const start = (kind, extra) => {
          op = { kind, x: e.clientX, y: e.clientY, az: this.cam.az, el: this.cam.el, tgt: this.cam.tgt.slice(), dist: this.cam.dist, moved: false, ...extra };
          try { ov.setPointerCapture(e.pointerId); } catch (_) { /* synthetic events */ }
        };
        if (t.classList.contains('vc')) { start('orbit', { cube: t.dataset.d }); return; }
        if (t.closest('.jt')) { this.onSelect(+t.closest('.jt').dataset.j); return; }
        if (e.button === 1) {
          const now = performance.now();
          if (now - lastMid < 350) { lastMid = 0; this.fit(); return; }
          lastMid = now; start(e.shiftKey ? 'orbit' : 'pan'); return;
        }
        if (e.button !== 0) return;
        const [x, y] = local(e), h = this.edit && this.tool === 'select' ? this.edit.down(e, x, y) : null;
        if (h) start(h.orbit ? 'orbit' : 'edit', { h }); else start(this.tool === 'select' ? 'pick' : this.tool);
      });
      ov.addEventListener('pointermove', e => {
        if (op) {
          const dx = e.clientX - op.x, dy = e.clientY - op.y;
          if (!op.moved && Math.hypot(dx, dy) > 3) { op.moved = true; cancelAnimationFrame(this.animId); }
          if (!op.moved || op.kind === 'pick') return;
          if (op.kind === 'edit') { const [x, y] = local(e); op.h.move(x, y, e); this.dirty = true; return; }
          const c = this.cam;
          if (op.kind === 'orbit') { c.az = op.az - dx * 0.4; c.el = clamp(op.el + dy * 0.35, -89.9, 89.9); }
          else if (op.kind === 'pan') { const k = this.camera(this.W, this.H); c.tgt = V.add(op.tgt, V.add(V.mul(k.right, -dx * k.wpp), V.mul(k.up, dy * k.wpp))); }
          else if (op.kind === 'zoom') c.dist = clamp(op.dist * Math.exp(dy * 0.006), 0.05 * this.size, 30 * this.size);
          this.dirty = true;
          return;
        }
        const t = e.target;
        if (t.classList.contains('vc') || t.closest('.vc-home') || t.closest('.jt')) { ov.style.cursor = 'pointer'; return; }
        if (t.closest('[data-h]')) { ov.style.cursor = 'grab'; return; }
        if (this.edit && this.edit.hover && this.tool === 'select') { const c = this.edit.hover(...local(e), e); if (c) { lastMove = null; this.setHover(-1, null); ov.style.cursor = c; return; } }
        if (this.tool !== 'select') { ov.style.cursor = this.CURSOR[this.tool]; return; }
        lastMove = local(e);
        if (!hoverQueued) {
          hoverQueued = true;
          requestAnimationFrame(() => {
            hoverQueued = false;
            if (!lastMove || op || !this.rb) return;
            const h = this.pickItem(lastMove[0], lastMove[1]), own = this.ownerOf(h), id = h && h.kind === 'item' ? h.id : null;
            ov.style.cursor = own >= 0 || (id != null && this.edit) ? 'pointer' : 'default';
            this.setHover(own, id);
          });
        }
      });
      const endOp = e => {
        if (!op) return;
        const o = op; op = null;
        if (o.h) { o.h.up(o.moved, e.type === 'pointercancel'); this.dirty = true; return; }
        if (!o.moved) {
          if (o.cube) this.dirToView(o.cube.split(',').map(Number));
          else if (o.kind === 'pick') { const [x, y] = local(e), h = this.pickItem(x, y); if (h && h.kind === 'body') this.onSelect(this.ownerOf(h)); }
        }
      };
      ov.addEventListener('pointerup', endOp);
      ov.addEventListener('pointercancel', endOp);
      ov.addEventListener('pointerleave', () => { lastMove = null; if (!op && this.edit && this.edit.hover) this.edit.hover(null); if (!op) this.setHover(-1, null); });
      ov.addEventListener('wheel', e => {
        e.preventDefault();
        const k = this.camera(this.W, this.H), [mx, my] = local(e), c = this.cam;
        const P = V.add(c.tgt, V.add(V.mul(k.right, (mx - this.W / 2) * k.wpp), V.mul(k.up, -(my - this.H / 2) * k.wpp)));
        const nd = clamp(c.dist * (e.deltaY > 0 ? 1.12 : 1 / 1.12), 0.05 * this.size, 30 * this.size);
        c.tgt = V.add(P, V.mul(V.sub(c.tgt, P), nd / c.dist)); c.dist = nd; this.dirty = true;
      }, { passive: false });
      ov.addEventListener('contextmenu', e => e.preventDefault());
      document.addEventListener('keydown', e => {
        if (e.target.matches('input, select, textarea') || document.querySelector('.modal.open')) return;
        if (e.key === 'F6') { e.preventDefault(); this.fit(); }
        else if (e.key === 'Home') { e.preventDefault(); this.home(); }
      });
    }
  }

  App.Viewer = Viewer;
})();
