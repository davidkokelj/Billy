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
