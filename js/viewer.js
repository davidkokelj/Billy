// 3D viewer: WebGL renderer, Fusion-style navigation (ViewCube, nav bar, mouse), picking, overlays.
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
  const FS = `precision highp float;
varying vec3 vN; varying vec3 vW;
uniform vec3 uAlb; uniform float uKs; uniform float uSh; uniform vec3 uL1; uniform vec3 uL2;
uniform vec3 uEye; uniform vec3 uFwd; uniform float uOrtho; uniform vec4 uTint; uniform vec4 uFlat; uniform float uMode;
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
  gl_FragColor = vec4(sqrt(clamp(c, 0.0, 1.0)), 1.0);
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

  class Viewer {
    constructor(host) {
      this.host = host;
      this.cv = document.createElement('canvas'); this.cv.className = 'gl';
      this.ov = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); this.ov.setAttribute('class', 'overlay');
      host.appendChild(this.cv); host.appendChild(this.ov);
      this.cam = { az: HOME.az, el: HOME.el, dist: 2, tgt: [0, 0, 0.3], persp: true };
      this.disp = { grid: true, shadow: true, reach: true, labels: true };
      this.tool = 'select'; this.sel = 0; this.hover = -1; this.dirty = true;
      this.onSelect = () => {};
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
      this.prog = compile(gl, VS, FS);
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

    setRobot(rb) {
      const gl = this.gl;
      this.parts.forEach(p => { gl.deleteBuffer(p.vb); gl.deleteBuffer(p.nb); });
      this.parts = [];
      this.rb = rb;
      this.localBox = rb.bodies.map(() => null);
      rb.bodies.forEach((b, i) => (b.visuals || []).forEach(v => {
        if (!v.pos || !v.pos.length) return;
        const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v.pos, gl.STATIC_DRAW);
        const nb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, v.nrm, gl.STATIC_DRAW);
        this.parts.push({ body: i, vb, nb, count: v.pos.length / 3, color: v.color, ks: v.ks, sh: v.sh });
        const bx = App.Geom.bounds(v.pos), cur = this.localBox[i];
        this.localBox[i] = cur ? { mn: cur.mn.map((x, k) => Math.min(x, bx.mn[k])), mx: cur.mx.map((x, k) => Math.max(x, bx.mx[k])) } : bx;
      }));
      this.size = Math.max(rb.reach, 0.2);
      this.buildGrid();
      this.sel = 0; this.hover = -1;
      this.setPose(rb.home);
      this.home(false);
    }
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
        line([R * Math.cos(a0), R * Math.sin(a0), 0.0005], [R * Math.cos(a1), R * Math.sin(a1), 0.0005], [0, 0.47, 0.54, this.disp.reach ? 0.75 : 0]);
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
      if (!Number.isFinite(mn[0])) { mn = [-0.3, -0.3, 0]; mx = [0.3, 0.3, 0.6]; }
      return { mn, mx };
    }
    fitParams() {
      const b = this.worldBox(), c = V.mul(V.add(b.mn, b.mx), 0.5), r = V.len(V.sub(b.mx, b.mn)) / 2;
      return { tgt: c, dist: clamp(r / Math.sin(FOVY / 2) * 1.05, 0.05 * this.size, 30 * this.size) };
    }
    animTo(az, el, doFit) {
      const c = this.cam, a0 = c.az, e0 = c.el, t0 = c.tgt.slice(), d0 = c.dist;
      const da = ((az - a0) % 360 + 540) % 360 - 180;
      const fz = doFit ? this.fitParams() : null, st = performance.now(), dur = 380;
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
      const f = this.fitParams();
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
        gl.disable(gl.STENCIL_TEST);
      }
      // robot
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.uniform1f(P.u.uMode, 0);
      const L1 = V.nrm(V.add(V.add(V.mul(k.right, -0.45), V.mul(k.up, 0.75)), V.mul(k.fwd, -0.45)));
      const L2 = V.nrm(V.add(V.add(V.mul(k.right, 0.7), V.mul(k.up, -0.05)), V.mul(k.fwd, -0.35)));
      gl.uniform3fv(P.u.uL1, L1); gl.uniform3fv(P.u.uL2, L2); gl.uniform3fv(P.u.uEye, k.eye); gl.uniform3fv(P.u.uFwd, k.fwd);
      gl.uniform1f(P.u.uOrtho, this.cam.persp ? 0 : 1);
      this.drawParts(i => fromTf(this.T[i]), (p, i) => {
        const own = this.rb.bodies[i].owner;
        gl.uniform3fv(P.u.uAlb, p.color); gl.uniform1f(P.u.uKs, p.ks); gl.uniform1f(P.u.uSh, p.sh);
        gl.uniform4fv(P.u.uTint, own === this.sel ? SEL_TINT : own >= 0 && own === this.hover ? HOV_TINT : NO_TINT);
        gl.uniformMatrix3fv(P.u.uN, false, nrm3(this.T[i].R));
      });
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
    drawParts(modelOf, perPart) {
      const gl = this.gl, P = this.prog, cache = {};
      for (const p of this.parts) {
        const i = p.body;
        gl.uniformMatrix4fv(P.u.uM, false, cache[i] || (cache[i] = modelOf(i)));
        if (perPart) perPart(p, i);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.vb); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, p.nb); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, p.count);
      }
    }
    // body index under a CSS pixel, or -1
    pick(x, y) {
      if (!this.rb) return -1;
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
      this.drawParts(i => fromTf(this.T[i]), (p, i) => gl.uniform4f(P.u.uFlat, ((i + 1) & 255) / 255, ((i + 1) >> 8) / 255, 0, 1));
      const px = new Uint8Array(4), X = Math.floor(x), Y = H - 1 - Math.floor(y);
      if (X >= 0 && Y >= 0 && X < W && Y < H) gl.readPixels(X, Y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.dirty = true;
      const id = px[0] + px[1] * 256;
      return id > 0 ? id - 1 : -1;
    }

    // ---------- overlay: ViewCube, joint tags, rotation ring, triad ----------
    markerOf(k) {
      const rb = this.rb, mk = rb.markers.find(m => m.dof === k) || {};
      const body = mk.body != null ? mk.body : rb.dofs[k];
      return { body, point: mk.point || [0, 0, 0], R: mk.R || this.size * 0.14 };
    }
    drawOverlay() {
      const k = this.camera(this.W, this.H), rb = this.rb;
      let s = '';
      // rotation ring of the selected joint
      const bi = rb.dofs[this.sel];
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
        if (ok) s += `<path d="${d}" fill="none" stroke="#00788A" stroke-width="2.2" marker-end="url(#arw)" pointer-events="none"/>`;
      }
      // tool point (selected as "tool" in the model tree)
      if (this.sel === rb.n) {
        const p = k.project(App.Tf.apply(this.T[rb.tcp.body], rb.tcp.point));
        if (p) s += `<g pointer-events="none" stroke="#00788A" stroke-width="2" fill="none"><circle cx="${p[0]}" cy="${p[1]}" r="9"/><path d="M${p[0] - 15} ${p[1]}h30M${p[0]} ${p[1] - 15}v30"/></g>`;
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
            <line x1="${p[0]}" y1="${p[1]}" x2="${tx}" y2="${ty + 9}" stroke="#5B6776" stroke-width="1"/>
            <circle cx="${p[0]}" cy="${p[1]}" r="2.5" fill="#5B6776"/>
            <rect x="${tx}" y="${ty}" width="30" height="18" fill="${on ? '#00788A' : '#fff'}" stroke="#00788A" stroke-width="1.5"/>
            <text x="${tx + 15}" y="${ty + 13}" text-anchor="middle" font-size="12" font-weight="700" font-family="Consolas,monospace" fill="${on ? '#fff' : '#00788A'}">${label}</text></g>`;
        });
      }
      const o = [46, k.H - 62];
      const tri = [['X', [1, 0, 0], '#C62828'], ['Y', [0, 1, 0], '#2E7D32'], ['Z', [0, 0, 1], '#1565C0']].map(([n, v, col]) => {
        const sx = V.dot(v, k.right) * 30, sy = -V.dot(v, k.up) * 30;
        return `<line x1="${o[0]}" y1="${o[1]}" x2="${o[0] + sx}" y2="${o[1] + sy}" stroke="${col}" stroke-width="2"/><text x="${o[0] + sx * 1.3 - 3}" y="${o[1] + sy * 1.3 + 4}" fill="${col}" font-size="11" font-family="Consolas,monospace">${n}</text>`;
      }).join('');
      this.ov.innerHTML = `<defs><marker id="arw" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#00788A"/></marker></defs>`
        + `<g pointer-events="none">${tri}</g>` + s + this.viewCube(k);
    }
    viewCube(k) {
      const cx = k.W - 72, cy = 80, s = 29, Vw = V.mul(k.fwd, -1);
      const sp = p => [cx + V.dot(p, k.right) * s, cy - V.dot(p, k.up) * s];
      const sv = w => [V.dot(w, k.right) * s, -V.dot(w, k.up) * s];
      const B = [-1, -0.62, 0.62, 1];
      let out = '', ring = '';
      for (let i = 0; i <= 64; i++) { const a = i / 64 * 2 * Math.PI, p = sp([1.75 * Math.cos(a), 1.75 * Math.sin(a), -1]); ring += (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }
      out += `<path d="${ring}" fill="rgba(255,255,255,.55)" stroke="#AAB4BF" stroke-width="1" pointer-events="none"/>`;
      for (const F of FACES.slice().sort((a, b) => V.dot(a.n, Vw) - V.dot(b.n, Vw))) {
        const vis = V.dot(F.n, Vw); if (vis <= 0.02) continue;
        const L = Math.min(255, Math.round(226 + 28 * vis));
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
          const pts = [[B[i], B[j]], [B[i + 1], B[j]], [B[i + 1], B[j + 1]], [B[i], B[j + 1]]].map(([a, b]) => sp(V.add(F.n, V.add(V.mul(F.u, a), V.mul(F.v, b)))));
          const dir = V.add(F.n, V.add(V.mul(F.u, i - 1), V.mul(F.v, j - 1)));
          out += `<polygon class="vc" data-d="${dir.join(',')}" points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" fill="rgb(${L},${L},${Math.min(255, L + 3)})"/>`;
        }
        const c = sp(F.n), U = sv(F.u), Vv = sv(V.mul(F.v, -1)), K = 44;
        out += `<text transform="matrix(${U[0] / K},${U[1] / K},${Vv[0] / K},${Vv[1] / K},${c[0]},${c[1]})" text-anchor="middle" dominant-baseline="central" font-family="Segoe UI,sans-serif" font-size="${F.t.length > 5 ? 13 : 15}" font-weight="600" fill="#3B4654" pointer-events="none">${F.t}</text>`;
      }
      out += `<g class="vc-home" transform="translate(${cx - 64} ${cy - 62})"><title>Home view (Home)</title><rect width="24" height="22" rx="2" fill="rgba(255,255,255,.9)" stroke="#AAB4BF"/><path d="M5 11.5L12 5.5L19 11.5M7.5 10V17H16.5V10" fill="none" stroke="#3B4654" stroke-width="1.6" stroke-linejoin="round"/></g>`;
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
          </div></div>`;
      this.host.appendChild(nav);
      this.nav = nav;
      const dd = nav.querySelector('.dd');
      this.CURSOR = { select: 'default', orbit: 'grab', pan: 'move', zoom: 'ns-resize' };
      nav.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => {
        this.tool = b.dataset.tool;
        nav.querySelectorAll('[data-tool]').forEach(x => x.classList.toggle('on', x === b));
        this.ov.style.cursor = this.CURSOR[this.tool];
        if (this.tool !== 'select' && this.hover !== -1) { this.hover = -1; this.dirty = true; }
      }));
      nav.querySelector('[data-act=fit]').addEventListener('click', () => this.fit());
      nav.querySelector('[data-act=home]').addEventListener('click', () => this.home());
      nav.querySelector('[data-act=disp]').addEventListener('click', e => { e.stopPropagation(); dd.classList.toggle('open'); });
      dd.addEventListener('click', e => e.stopPropagation());
      document.addEventListener('click', () => dd.classList.remove('open'));
      dd.querySelectorAll('input[name=vproj]').forEach(r => r.addEventListener('change', () => { this.cam.persp = r.value === 'p'; this.dirty = true; }));
      dd.querySelectorAll('input[data-k]').forEach(c => c.addEventListener('change', () => {
        this.disp[c.dataset.k] = c.checked;
        if (c.dataset.k === 'reach') this.buildGrid();
        this.dirty = true;
      }));
      this.dd = dd;
    }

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
        if (e.button === 0) start(this.tool === 'select' ? 'pick' : this.tool);
      });
      ov.addEventListener('pointermove', e => {
        if (op) {
          const dx = e.clientX - op.x, dy = e.clientY - op.y;
          if (!op.moved && Math.hypot(dx, dy) > 3) { op.moved = true; cancelAnimationFrame(this.animId); }
          if (!op.moved || op.kind === 'pick') return;
          const c = this.cam;
          if (op.kind === 'orbit') { c.az = op.az - dx * 0.4; c.el = clamp(op.el + dy * 0.35, -89.9, 89.9); }
          else if (op.kind === 'pan') { const k = this.camera(this.W, this.H); c.tgt = V.add(op.tgt, V.add(V.mul(k.right, -dx * k.wpp), V.mul(k.up, dy * k.wpp))); }
          else if (op.kind === 'zoom') c.dist = clamp(op.dist * Math.exp(dy * 0.006), 0.05 * this.size, 30 * this.size);
          this.dirty = true;
          return;
        }
        const t = e.target;
        if (t.classList.contains('vc') || t.closest('.vc-home') || t.closest('.jt')) { ov.style.cursor = 'pointer'; return; }
        if (this.tool !== 'select') { ov.style.cursor = this.CURSOR[this.tool]; return; }
        lastMove = local(e);
        if (!hoverQueued) {
          hoverQueued = true;
          requestAnimationFrame(() => {
            hoverQueued = false;
            if (!lastMove || op) return;
            const b = this.pick(lastMove[0], lastMove[1]), own = b >= 0 ? this.rb.bodies[b].owner : -1;
            ov.style.cursor = own >= 0 ? 'pointer' : 'default';
            if (own !== this.hover) { this.hover = own; this.dirty = true; }
          });
        }
      });
      const endOp = e => {
        if (!op) return;
        const o = op; op = null;
        if (!o.moved) {
          if (o.cube) this.dirToView(o.cube.split(',').map(Number));
          else if (o.kind === 'pick') { const [x, y] = local(e), b = this.pick(x, y); if (b >= 0) this.onSelect(this.rb.bodies[b].owner); }
        }
      };
      ov.addEventListener('pointerup', endOp);
      ov.addEventListener('pointercancel', endOp);
      ov.addEventListener('pointerleave', () => { lastMove = null; if (!op && this.hover !== -1) { this.hover = -1; this.dirty = true; } });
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
