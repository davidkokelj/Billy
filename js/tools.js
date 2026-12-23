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
