// URDF import with STL (binary/ASCII) and OBJ meshes.
'use strict';
(function () {
  const { V, M, D } = App, G = App.Geom;

  // ---------- mesh parsers ----------
  function parseSTL(buf) {
    const dv = new DataView(buf);
    if (buf.byteLength >= 84) {
      const n = dv.getUint32(80, true);
      if (84 + n * 50 === buf.byteLength) {
        const pos = new Float32Array(n * 9);
        for (let i = 0; i < n; i++) {
          const o = 84 + i * 50 + 12;
          for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + k * 4, true);
        }
        return pos;
      }
    }
    const text = new TextDecoder().decode(buf);
    if (!/facet/i.test(text)) throw new Error('not a valid STL file');
    const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g, out = [];
    let m;
    while ((m = re.exec(text))) out.push(+m[1], +m[2], +m[3]);
    if (out.length % 9) out.length -= out.length % 9;
    if (!out.length) throw new Error('STL contains no triangles');
    return new Float32Array(out);
  }
  function parseOBJ(text) {
    const v = [], out = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith('v ')) { const p = line.split(/\s+/); v.push([+p[1], +p[2], +p[3]]); }
      else if (line.startsWith('f ')) {
        const idx = line.split(/\s+/).slice(1).map(tok => { const i = parseInt(tok.split('/')[0], 10); return i < 0 ? v.length + i : i - 1; });
        for (let k = 1; k + 1 < idx.length; k++) for (const i of [idx[0], idx[k], idx[k + 1]]) {
          const p = v[i];
          if (!p) throw new Error('OBJ face refers to a missing vertex');
          out.push(p[0], p[1], p[2]);
        }
      }
    }
    if (!out.length) throw new Error('OBJ contains no faces');
    return new Float32Array(out);
  }

  // ---------- XML helpers ----------
  const nums = (s, n, def) => {
    if (s == null || s === '') return def.slice();
    const a = s.trim().split(/\s+/).map(Number);
    if (a.length !== n || a.some(x => !Number.isFinite(x))) throw new Error(`invalid numbers "${s}"`);
    return a;
  };
  const child = (el, tag) => Array.from(el.children).find(c => c.tagName === tag) || null;
  const children = (el, tag) => Array.from(el.children).filter(c => c.tagName === tag);
  function origin(el) {
    const o = el && child(el, 'origin');
    const xyz = nums(o && o.getAttribute('xyz'), 3, [0, 0, 0]);
    const rpy = nums(o && o.getAttribute('rpy'), 3, [0, 0, 0]);
    return { R: M.rpy(rpy[0], rpy[1], rpy[2]), t: xyz };
  }
  const baseName = p => decodeURIComponent(String(p).replace(/\\/g, '/').split('/').pop()).toLowerCase();
  const srgbToLinear = c => c.map(x => Math.max(0, Math.min(1, x)) ** 2);

  // ---------- import ----------
  // files: File[] (a .urdf and its mesh files). Returns { def, report }.
  async function importFiles(files, onProgress = () => {}) {
    const report = { warnings: [], meshes: 0, triangles: 0, missing: [] };
    const urdfs = files.filter(f => /\.urdf$/i.test(f.name));
    if (/\.xacro$/i.test(files.map(f => f.name).join(' ')) && !urdfs.length) throw new Error('Xacro files are not supported. Export a plain .urdf file first.');
    if (!urdfs.length) throw new Error('No .urdf file was selected.');
    if (urdfs.length > 1) report.warnings.push(`${urdfs.length} URDF files selected; using "${urdfs[0].name}".`);
    const byName = new Map();
    files.forEach(f => { const k = f.name.toLowerCase(); if (!byName.has(k)) byName.set(k, f); });

    const xml = new DOMParser().parseFromString(await urdfs[0].text(), 'application/xml');
    if (xml.getElementsByTagName('parsererror').length) throw new Error('The URDF file is not valid XML.');
    const robotEl = xml.documentElement;
    if (robotEl.tagName !== 'robot') throw new Error('The URDF root element must be <robot>.');
    const robotName = robotEl.getAttribute('name') || urdfs[0].name.replace(/\.urdf$/i, '');

    // robot-level materials
    const materials = {};
    children(robotEl, 'material').forEach(m => {
      const c = child(m, 'color');
      if (c) materials[m.getAttribute('name')] = nums(c.getAttribute('rgba'), 4, [0.7, 0.7, 0.7, 1]);
    });
    const materialColor = vis => {
      const m = child(vis, 'material');
      if (!m) return null;
      const c = child(m, 'color');
      if (c) return nums(c.getAttribute('rgba'), 4, [0.7, 0.7, 0.7, 1]);
      return materials[m.getAttribute('name')] || null;
    };

    const linkEls = children(robotEl, 'link'), jointEls = children(robotEl, 'joint');
    if (!linkEls.length) throw new Error('The URDF has no links.');
    const links = new Map();
    linkEls.forEach(el => {
      const name = el.getAttribute('name');
      if (links.has(name)) throw new Error(`Duplicate link name "${name}".`);
      links.set(name, el);
    });
    const joints = [], childJoint = new Map();
    jointEls.forEach(el => {
      const name = el.getAttribute('name'), type = el.getAttribute('type');
      const parent = child(el, 'parent')?.getAttribute('link'), ch = child(el, 'child')?.getAttribute('link');
      if (!links.has(parent) || !links.has(ch)) throw new Error(`Joint "${name}" refers to a missing link.`);
      if (childJoint.has(ch)) throw new Error(`Link "${ch}" has more than one parent joint (closed loops are not supported).`);
      if (!['revolute', 'continuous', 'fixed'].includes(type)) {
        if (type === 'prismatic') throw new Error(`Joint "${name}" is prismatic. Only revolute, continuous and fixed joints are supported.`);
        throw new Error(`Joint "${name}" has unsupported type "${type}".`);
      }
      const lim = child(el, 'limit'), dyn = child(el, 'dynamics');
      if (child(el, 'mimic')) report.warnings.push(`Joint "${name}" is a mimic joint; it is simulated as an independent axis.`);
      let lo = -2 * Math.PI, hi = 2 * Math.PI;
      if (type === 'revolute') {
        if (!lim) throw new Error(`Revolute joint "${name}" has no <limit>.`);
        lo = +lim.getAttribute('lower'); hi = +lim.getAttribute('upper');
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo >= hi) throw new Error(`Joint "${name}" has invalid limits.`);
      }
      const axis = V.nrm(nums(child(el, 'axis')?.getAttribute('xyz'), 3, [1, 0, 0]));
      const j = {
        name, type, parent, child: ch, ...origin(el), axis, lo, hi,
        effort: lim ? +lim.getAttribute('effort') || 0 : 0,
        velocity: lim ? +lim.getAttribute('velocity') || 0 : 0,
        damping: dyn ? +dyn.getAttribute('damping') || 0 : 0,
        friction: dyn ? +dyn.getAttribute('friction') || 0 : 0,
      };
      joints.push(j); childJoint.set(ch, j);
    });
    const roots = [...links.keys()].filter(n => !childJoint.has(n));
    if (roots.length !== 1) throw new Error(roots.length ? `The URDF has ${roots.length} root links; exactly one is required.` : 'The URDF has no root link (cycle).');

    // topological order (breadth-first from root)
    const order = [roots[0]], index = new Map([[roots[0], 0]]);
    for (let k = 0; k < order.length; k++) joints.filter(j => j.parent === order[k]).forEach(j => { index.set(j.child, order.length); order.push(j.child); });
    if (order.length !== links.size) report.warnings.push(`${links.size - order.length} link(s) are not connected to the root and were ignored.`);
    const nDof = joints.filter(j => j.type !== 'fixed' && index.has(j.child)).length;
    if (nDof < 1) throw new Error('The URDF has no revolute or continuous joints.');
    if (nDof > 8) throw new Error(`The URDF has ${nDof} movable joints; at most 8 are supported.`);

    // geometry of one <visual> or <collision>
    async function loadGeometry(el, linkName) {
      const g = child(el, 'geometry');
      if (!g) return null;
      const T = origin(el);
      const mesh = child(g, 'mesh'), boxEl = child(g, 'box'), cyl = child(g, 'cylinder'), sph = child(g, 'sphere');
      let pos = null, nrm = null;
      if (mesh) {
        const fn = mesh.getAttribute('filename') || '';
        const key = baseName(fn), file = byName.get(key);
        const ext = key.split('.').pop();
        if (!file) return { missing: fn };
        if (ext !== 'stl' && ext !== 'obj') return { unsupported: fn };
        try { pos = ext === 'stl' ? parseSTL(await file.arrayBuffer()) : parseOBJ(await file.text()); }
        catch (e) { throw new Error(`Mesh "${file.name}" of link "${linkName}": ${e.message}.`); }
        const s = nums(mesh.getAttribute('scale'), 3, [1, 1, 1]);
        if (s[0] * s[1] * s[2] < 0) for (let i = 0; i < pos.length; i += 9) for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; }
        pos = G.transform(pos, null, T, s).pos;
        nrm = G.computeNormals(pos);
        report.meshes++;
      } else {
        const m = G.newMesh();
        if (boxEl) G.box(m, [0, 0, 0], nums(boxEl.getAttribute('size'), 3, [0.1, 0.1, 0.1]));
        else if (cyl) { const r = +cyl.getAttribute('radius'), l = +cyl.getAttribute('length'); G.lathe(m, [0, 0, -l / 2], [0, 0, 1], [[0, 0], [0, r], [l, r], [l, 0]], 40); }
        else if (sph) G.sphere(m, [0, 0, 0], +sph.getAttribute('radius'));
        else return null;
        const f = G.finalize(m, 1), t = G.transform(f.pos, f.nrm, T);
        pos = t.pos; nrm = t.nrm;
        if (cyl) nrm = G.computeNormals(pos, 40);
      }
      report.triangles += pos.length / 9;
      return { pos, nrm };
    }

    const bodies = [];
    for (let i = 0; i < order.length; i++) {
      const name = order[i], el = links.get(name), j = childJoint.get(name);
      onProgress(`Loading link ${i + 1}/${order.length}: ${name}`);
      // visuals (fall back to collision geometry when a visual mesh is missing or unsupported)
      const visuals = [];
      const visEls = children(el, 'visual');
      let usedCollision = false;
      for (const ve of visEls) {
        const res = await loadGeometry(ve, name);
        if (res && res.pos) {
          const rgba = materialColor(ve) || [0.72, 0.74, 0.77, 1];
          visuals.push({ color: srgbToLinear(rgba.slice(0, 3)), ks: 0.35, sh: 40, pos: res.pos, nrm: res.nrm });
        } else if (res && (res.missing || res.unsupported)) {
          const fallback = [];
          for (const ce of children(el, 'collision')) { const r2 = await loadGeometry(ce, name); if (r2 && r2.pos) fallback.push(r2); }
          if (fallback.length) {
            usedCollision = true;
            fallback.forEach(r2 => visuals.push({ color: srgbToLinear([0.72, 0.74, 0.77]), ks: 0.35, sh: 40, pos: r2.pos, nrm: r2.nrm }));
          } else if (res.missing) report.missing.push(res.missing);
          else report.warnings.push(`Mesh "${res.unsupported}" has an unsupported format (use STL or OBJ).`);
        }
      }
      if (usedCollision) report.warnings.push(`Link "${name}": visual mesh unavailable, collision geometry is shown instead.`);

      // inertial
      let mass = 0, com = [0, 0, 0], inertia = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      const inEl = child(el, 'inertial');
      if (inEl) {
        const o = origin(inEl), mEl = child(inEl, 'mass'), iEl = child(inEl, 'inertia');
        mass = mEl ? +mEl.getAttribute('value') || 0 : 0;
        com = o.t;
        if (iEl) {
          const g = a => +iEl.getAttribute(a) || 0;
          const Ii = [g('ixx'), g('ixy'), g('ixz'), g('ixy'), g('iyy'), g('iyz'), g('ixz'), g('iyz'), g('izz')];
          inertia = M.rotateTensor(o.R, Ii);
        }
      }
      if (j && j.type !== 'fixed' && !(mass > 0) && visuals.length) {
        const mp = G.massProps(visuals.map(v => v.pos));
        if (mp.V < 0) { mp.V = -mp.V; mp.C = mp.C.map(x => -x); }
        if (mp.V > 1e-9) {
          mass = mp.V * 1200; com = mp.c; inertia = G.inertiaFrom(mp, mass);
          report.warnings.push(`Link "${name}" has no mass; estimated ${mass.toFixed(3)} kg from its mesh volume.`);
        } else report.warnings.push(`Link "${name}" has no mass and its mesh is not closed; it is treated as massless.`);
      }
      bodies.push({
        name, parent: j ? index.get(j.parent) : -1, mass, com, inertia, visuals,
        joint: j ? { name: j.name, type: j.type, R: j.R, t: j.t, axis: j.axis, lo: j.lo, hi: j.hi, effort: j.effort, velocity: j.velocity, damping: j.damping, friction: j.friction } : null,
      });
    }
    if (report.missing.length) report.warnings.push(`${report.missing.length} mesh file(s) not found: ${report.missing.slice(0, 4).map(baseName).join(', ')}${report.missing.length > 4 ? '…' : ''}`);

    // home pose: zero, moved inside the limits where needed
    const dofBodies = bodies.filter(b => b.joint && b.joint.type !== 'fixed');
    const home = dofBodies.map(b => App.clamp(0, b.joint.lo, b.joint.hi));
    // TCP: deepest leaf below the last movable joint
    const lastDof = bodies.indexOf(dofBodies[dofBodies.length - 1]);
    let tcpBody = lastDof;
    const depth = i => { let d = 0; while (bodies[i].parent >= 0) { i = bodies[i].parent; d++; } return d; };
    bodies.forEach((b, i) => { let p = i; while (p > lastDof) p = bodies[p].parent; if (p === lastDof && depth(i) > depth(tcpBody)) tcpBody = i; });

    const def = {
      id: 'urdf-' + Date.now().toString(36), name: robotName, maker: 'Imported', source: 'urdf',
      description: `Imported from ${urdfs[0].name}`, bodies, home, tcp: { body: tcpBody, point: [0, 0, 0] }, reach: 1, payloadMax: 0, markers: [],
      importedAt: new Date().toISOString(),
    };
    def.reach = estimateReach(def);
    report.name = robotName; report.links = bodies.length; report.dofs = dofBodies.map(b => b.joint.name);
    return { def, report };
  }

  // maximal horizontal distance of the TCP from the first axis over random poses
  function estimateReach(def) {
    const rb = App.Robot.create(def);
    let best = 0, seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const o0 = App.Robot.fk(rb, rb.home)[rb.dofs[0]].t;
    for (let s = 0; s < 600; s++) {
      const q = rb.joints.map(j => j.lo + (j.hi - j.lo) * rnd());
      const T = App.Robot.fk(rb, q), p = App.Tf.apply(T[rb.tcp.body], rb.tcp.point);
      best = Math.max(best, Math.hypot(p[0] - o0[0], p[1] - o0[1]));
    }
    return best || 1;
  }

  App.Urdf = { importFiles, parseSTL, parseOBJ, estimateReach };
})();
