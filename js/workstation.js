// Separate workstation window (workstation.html): simple modelling of the objects around the robot.
// Modes: ?mode=new | own&id= | sim&id=   and &robot= for the robot that is shown as a reference.
'use strict';
(function () {
  const { $, $$, esc, fmt, V, M, D, clamp } = App, ls = App.Store.ls, Cell = App.Cell, Auth = App.Auth;
  const NAME = 'ArmCtrl Workstation', r3 = x => { const v = Math.round(x * 1000) / 1000; return v === 0 ? 0 : v; };
  const AXC = ['#C62828', '#2E7D32', '#1565C0'], AXN = ['X', 'Y', 'Z'];
  const clone = o => JSON.parse(JSON.stringify(o)), eng = () => Auth.isEng();
  const link = App.Link.connect();
  const url = new URLSearchParams(location.search);
  const S = {
    mode: ['own', 'sim'].includes(url.get('mode')) ? url.get('mode') : 'new', id: url.get('id'), robotId: url.get('robot'),
    robots: [], rb: null, hulls: [], tool: null, lengths: null,
    cell: Cell.empty(), base: '', sel: null, undo: [], redo: [], lastKey: null, lastAt: 0, clip: null, dragNo: 0,
    snap: [1, 10, 50].includes(ls.get('cell.snap')) ? ls.get('cell.snap') : 10,
    giz: 'move', axes: ls.get('cell.axes') === 'base' ? 'base' : 'own', op: null, ghost: null, live: null, by: null,
    loaded: false, simName: '', simState: 'wait', misses: 0, draftAt: null, warn: new Map(),
  };
  let viewer = null;

  // ---------- icons of this window ----------
  const svg = p => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const ICON = {
    undo: '<path d="M8 5L4 9L8 13M4 9H14A5.5 5.5 0 0 1 14 20H9"/>', redo: '<path d="M16 5L20 9L16 13M20 9H10A5.5 5.5 0 0 0 10 20H15"/>',
    drop: '<path d="M8 3.5H16V10H8ZM12 11.5V17M9.5 14.8L12 17.3L14.5 14.8M4 20.5H20"/>',
    box: '<path d="M12 3.5L19.5 7.7V16.3L12 20.5L4.5 16.3V7.7ZM4.5 7.7L12 12L19.5 7.7M12 12V20.5"/>',
    cylinder: '<ellipse cx="12" cy="6" rx="6.5" ry="2.6"/><path d="M5.5 6V18C5.5 19.5 8.4 20.6 12 20.6S18.5 19.5 18.5 18V6"/>',
    table: '<path d="M3 7H21V10H3ZM5 10V20M19 10V20"/>', pallet: '<path d="M3 9H21V11.5H3ZM3 17H21V19H3ZM4 11.5V17M12 11.5V17M20 11.5V17"/>',
    bin: '<path d="M3.5 7H20.5L18.5 19H5.5ZM3.5 7L7 10H17L20.5 7"/>', fence: '<path d="M4 4V20M20 4V20M4 6H20M4 17H20M9.3 6V17M14.7 6V17"/>',
    pedestal: '<path d="M6 4.5H18V7.5H6ZM9 7.5V17.5M15 7.5V17.5M5 17.5H19V20H5Z"/>', conveyor: '<path d="M5.5 8H18.5A2.5 2.5 0 0 1 18.5 13H5.5A2.5 2.5 0 0 1 5.5 8ZM6 13V20M18 13V20M9 10.5H15M13 9L15 10.5L13 12"/>',
    rack: '<path d="M5 4V20M19 4V20M5 8.5H19M5 15H19"/>', weldment: '<path d="M3 16H21V19.5H3ZM10.5 16V5H13.5V16"/>',
    fixture: '<path d="M3 16H21V19.5H3ZM5.5 16V10H10M18.5 16V10H14"/>', part: '<path d="M7 9H17V19H7ZM12 6V2.5M12 2.5L10 4.5M12 2.5L14 4.5"/>',
    frame: '<path d="M7 17V5M7 5L5 7.5M7 5L9 7.5M7 17H19M19 17L16.5 15M19 17L16.5 19M7 17L12 12"/>', sketch: '<path d="M4 20H20M4 20V8M7 17V9.5H15V17ZM15.5 7L18.5 4L20.5 6L17.5 9"/>', extrusion: '<path d="M4 9L9 5.5H20L15 9V12H10V19H4ZM15 9H4M15 12L20 8.5V5.5M10 19L14.5 15.5V12"/>',
    move: '<path d="M12 3V21M3 12H21M12 3L9.5 5.5M12 3L14.5 5.5M12 21L9.5 18.5M12 21L14.5 18.5M3 12L5.5 9.5M3 12L5.5 14.5M21 12L18.5 9.5M21 12L18.5 14.5"/>', rotate: '<path d="M19.5 12A7.5 7.5 0 1 1 16.5 6M17 2.5V6.5H13"/>',
    warn: '<path d="M12 4L21 19.5H3ZM12 10V14.5M12 17V17.3"/>',
  };
  const ic = n => (ICON[n] ? svg(ICON[n]) : App.icon(n));

  // ---------- selection and model ----------
  const obj = (id, c = S.cell) => c.objects.find(o => o.id === id);
  const frm = (n, c = S.cell) => c.frames.find(f => f.n === n);
  const cur = (c = S.cell) => (!S.sel ? null : S.sel.k === 'o' ? obj(S.sel.id, c) : frm(S.sel.id, c)) || null;
  const isObj = () => !!S.sel && S.sel.k === 'o';
  const dirty = () => JSON.stringify(S.cell) !== S.base;
  function select(k, id) { endOp(true); if (k === 'o') S.lastObj = id; S.sel = k ? { k, id } : null; S.lastKey = null; paint(); }

  // one undo step; fn changes a copy and may return an error text. Steps with the same key are joined.
  function change(fn, key) {
    if (!eng()) return 'Log in as engineer to change the workstation.';
    if (S.mode === 'sim' && !S.loaded) return 'The workstation of the simulation is not loaded yet.';
    let next = clone(S.cell);
    const r = fn(next); if (typeof r === 'string') return r;
    const e = Cell.validate(next); if (e) return e;
    next = Cell.clean(next);
    const before = JSON.stringify(S.cell), now = Date.now();
    if (before === JSON.stringify(next)) return null;
    if (!(key && key === S.lastKey && (key.startsWith('drag') || now - S.lastAt < 1200))) { S.undo.push({ c: before, sel: S.sel }); if (S.undo.length > 200) S.undo.shift(); }
    S.redo = []; S.lastKey = key || null; S.lastAt = now;
    S.cell = next;
    changed();
    return null;
  }
  function say(e) { if (e) App.toast(e, 'warn', 6000); return !e; }
  function step(from, to) {
    if (!eng() || !from.length) return;
    endOp(true);
    const s = from.pop();
    to.push({ c: JSON.stringify(S.cell), sel: S.sel });
    S.cell = JSON.parse(s.c); S.sel = s.sel; S.lastKey = null;
    if (!cur()) S.sel = null;
    changed();
  }
  const undo = () => step(S.undo, S.redo), redo = () => step(S.redo, S.undo);
  let checkT = 0, draftT = 0;
  function changed() {
    showWorld(); paint();
    clearTimeout(checkT); checkT = setTimeout(check, 120);
    clearTimeout(draftT); draftT = setTimeout(saveDraft, 500);
  }
  function reset(cell) { S.cell = Cell.clean(cell); S.base = JSON.stringify(S.cell); S.undo = []; S.redo = []; S.sel = null; S.lastKey = null; }

  // ---------- drafts: unsaved work survives closing the window ----------
  const draftKey = () => (S.mode === 'new' ? 'new' : S.mode + ':' + (S.id || ''));
  function saveDraft() {
    clearTimeout(draftT);
    const d = ls.get('cell.drafts', {}) || {}, k = draftKey();
    if (dirty()) d[k] = { cell: S.cell, at: Date.now(), robotId: S.robotId, simName: S.simName }; else if (d[k]) delete d[k]; else return;
    Object.keys(d).sort((a, b) => d[b].at - d[a].at).slice(12).forEach(x => delete d[x]);
    ls.set('cell.drafts', d);
  }
  function takeDraft() {
    const d = (ls.get('cell.drafts', {}) || {})[draftKey()];
    if (!d || !d.cell || Cell.validate(d.cell)) return null;
    const c = Cell.clean(d.cell);
    return JSON.stringify(c) === S.base ? null : Object.assign({}, d, { cell: c });
  }
  // continues with the draft; the stored state stays one undo step away
  function restoreDraft() {
    const d = takeDraft(); if (!d) return false;
    S.undo.push({ c: JSON.stringify(S.cell), sel: null });
    S.cell = d.cell; S.draftAt = d.at;
    return true;
  }

  // ---------- geometry helpers (world, mm) ----------
  const solidsW = o => {
    const T = Cell.pose(o);
    return Cell.solids(o).map(s => {
      const P = s.map(p => V.mul(App.Tf.apply(T, p), 1000)), z = P.map(p => p[2]);
      return { xy: App.Geom.hull(P.map(p => [p[0], p[1]])), z0: Math.min(...z), z1: Math.max(...z) };
    });
  };
  function apart(A, B) { // separating axis for two convex outlines; touching counts as apart
    for (const [P, Q] of [[A, B], [B, A]]) for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], n = [b[1] - a[1], a[0] - b[0]], l = Math.hypot(n[0], n[1]) || 1;
      const f = p => ((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1]) / l;
      if (Math.min(...Q.map(f)) > Math.max(...P.map(f)) - 0.5) return true;
    }
    return false;
  }
  // height change that puts the object on what is below it; top: also on things that are higher now
  function dropBy(o, others, top) {
    const own = solidsW(o);
    let dz = -Math.min(...own.map(s => s.z0));
    others.forEach(t => solidsW(t).forEach(b => own.forEach(s => {
      if ((top || b.z1 <= (s.z0 + s.z1) / 2) && b.z1 - s.z0 > dz && !apart(s.xy, b.xy)) dz = b.z1 - s.z0;
    })));
    return dz;
  }
  function boxW(o) {
    const s = solidsW(o), mn = [Infinity, Infinity], mx = [-Infinity, -Infinity];
    s.forEach(x => x.xy.forEach(p => { for (let i = 0; i < 2; i++) { mn[i] = Math.min(mn[i], p[i]); mx[i] = Math.max(mx[i], p[i]); } }));
    return { mn, mx, z0: Math.min(...s.map(x => x.z0)), z1: Math.max(...s.map(x => x.z1)) };
  }
  const meet = (a, b, g) => a.mn[0] < b.mx[0] + g && b.mn[0] < a.mx[0] + g && a.mn[1] < b.mx[1] + g && b.mn[1] < a.mx[1] + g;
  const snap = (x, s = S.snap) => Math.round(x / s) * s;
  const normDeg = a => { const x = ((a + 180) % 360 + 360) % 360 - 180; return x === -180 ? 180 : x; };
  function freeName(base, c) {
    const stem = base.replace(/\s*\d+$/, '').slice(0, 50) || 'Object', used = new Set(c.objects.map(o => o.name.toLowerCase()));
    for (let i = 1; ; i++) if (!used.has(`${stem} ${i}`.toLowerCase())) return `${stem} ${i}`;
  }

  // puts a new object at a free place in front of the robot, a part on the selected (or first) table
  function place(o, c) {
    const reach = S.rb.reach * 1000, boxes = c.objects.filter(x => x.id !== o.id).map(boxW), others = c.objects.filter(x => x.id !== o.id);
    if (o.part) {
      const s = isObj() ? obj(S.sel.id, c) : null, host = (s && !s.part && s.type !== 'fence' && s.type !== 'weldment' ? s : null) || others.find(x => x.type === 'table') || others.find(x => !x.part && ['conveyor', 'pallet', 'pedestal'].includes(x.type));
      if (host) {
        const T = Cell.pose(host), b = Cell.bounds(host);
        for (const u of [0.5, 0.3, 0.7, 0.15, 0.85]) for (const v of [0.5, 0.3, 0.7, 0.15, 0.85]) {
          const p = App.Tf.apply(T, [b.mn[0] + u * (b.mx[0] - b.mn[0]), b.mn[1] + v * (b.mx[1] - b.mn[1]), b.mx[2]]);
          o.p = [snap(p[0] * 1000, 10), snap(p[1] * 1000, 10), 0]; o.r = [0, 0, host.r[2]];
          const B = boxW(o);
          if (others.some(x => x !== host && meet(B, boxW(x), 5) && x.part)) continue;
          o.p[2] = Math.round((o.p[2] + dropBy(o, others, true)) * 100) / 100;
          return;
        }
      }
    }
    for (const f of [0.55, 0.7, 0.85, 1.05, 1.3]) for (const a of [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150]) {
      o.p = [snap(f * reach * Math.cos(a * D), 10), snap(f * reach * Math.sin(a * D), 10), 0];
      if (!boxes.some(b => meet(boxW(o), b, 20)) && !robotHit(o)) return;
    }
    o.p = [snap(1.3 * reach, 10), 0, 0];
  }

  // ---------- commands ----------
  const NO_FRAME = `All ${Cell.MAX_FRAMES} user frames are in use.`;
  function frameNew(c) {
    const n = Cell.newFrame(c); if (!n) return null;
    const f = { n, name: `User frame ${n}`, p: [0, 0, 0], r: [0, 0, 0] };
    c.frames.push(f);
    return f;
  }
  function add(type) {
    let sel = null;
    const e = change(c => {
      const o = Cell.newObject(type === 'part' ? 'box' : type, c);
      if (type === 'part') Object.assign(o, { part: true, mass: 0.2, size: [50, 50, 50], name: freeName('Part', c), color: '#D98E04' });
      c.objects.push(o);
      place(o, c);
      sel = { k: 'o', id: o.id };
      return null;
    });
    if (say(e) && sel) select(sel.k, sel.id);
  }
  function remove() {
    if (!S.sel) return;
    const s = S.sel;
    if (say(change(c => { if (s.k === 'o') c.objects = c.objects.filter(o => o.id !== s.id); else c.frames = c.frames.filter(f => f.n !== s.id); }))) select(null);
  }
  function paste(src, kind) {
    let sel = null;
    const e = change(c => {
      if (kind === 'f') {
        const f = frameNew(c); if (!f) return NO_FRAME;
        Object.assign(f, { p: [src.p[0], src.p[1] + 50, src.p[2]], r: src.r.slice() }); sel = { k: 'f', id: f.n };
        return null;
      }
      const o = Object.assign(clone(src), { id: Cell.newObject(src.type, c).id, name: freeName(src.name, c) });
      c.objects.push(o);
      const b = boxW(src), w = Math.ceil((b.mx[1] - b.mn[1] + 10) / S.snap) * S.snap, boxes = c.objects.filter(x => x !== o).map(boxW);
      // next free place beside the original
      for (const k of [1, -1, 2, -2, 3, -3, 4, -4]) {
        o.p = [src.p[0], src.p[1] + k * w, src.p[2]];
        const B = boxW(o);
        if (!boxes.some(x => meet(B, x, 0) && B.z0 < x.z1 - 1 && x.z0 < B.z1 - 1)) break;
      }
      sel = { k: 'o', id: o.id };
      return null;
    });
    if (say(e) && sel) select(sel.k, sel.id);
  }
  const duplicate = () => { const o = cur(); if (o) paste(clone(o), S.sel.k); };
  const copy = () => { const o = cur(); if (o) { S.clip = { k: S.sel.k, o: clone(o) }; paintBar(); } };
  function drop() {
    if (!isObj()) return;
    say(change(c => { const o = cur(c); o.p[2] = Math.round((o.p[2] + dropBy(o, c.objects.filter(x => x !== o), false)) * 1000) / 1000; }));
  }
  // d: steps along the screen directions [right, up, height]
  function nudge(d, big) {
    if (!cur() || !viewer) return;
    const az = viewer.cam.az * D, s = S.snap * (big ? 10 : 1);
    // the axis of the base that is closest to the arrow direction on the screen
    const near = (x, y) => (Math.abs(x) > Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)]);
    const u = near(-Math.sin(az), Math.cos(az)), w = Math.abs(u[0]) ? [0, Math.sign(-Math.sin(az)) || 1] : [Math.sign(-Math.cos(az)) || -1, 0];
    say(change(c => {
      const o = cur(c), m = [d[0] * u[0] + d[1] * w[0], d[0] * u[1] + d[1] * w[1], d[2]];
      m.forEach((x, i) => { if (x) o.p[i] = snap(o.p[i] + x * s); });
    }, 'nudge' + S.sel.k + S.sel.id));
  }

  // ---------- checks ----------
  // objects that overlap the robot in its home position: a warning, not a refusal
  function robotHulls() {
    const T = App.Robot.fk(S.rb, S.rb.home);
    S.hulls = [];
    S.rb.bodies.forEach((b, i) => App.Collide.hullsOf(b.visuals).forEach(h => S.hulls.push({ h, T: T[i], owner: b.owner })));
  }
  const toHull = pts => {
    const c = V.mul(pts.reduce((a, p) => V.add(a, p), [0, 0, 0]), 1 / pts.length), f = new Float64Array(pts.length * 3);
    let r = 0;
    // 2 mm smaller: the robot may stand on a pedestal
    pts.forEach((p, i) => { const d = V.sub(p, c), l = V.len(d), q = V.add(c, V.mul(d, l > 0.004 ? (l - 0.002) / l : 1)); f.set(q, i * 3); r = Math.max(r, V.len(V.sub(q, c))); });
    return { pts: f, n: pts.length, c, r };
  };
  function robotHit(o) {
    const T = Cell.pose(o), hs = Cell.solids(o).map(toHull);
    return S.hulls.find(x => hs.some(h => App.Collide.distance(x.h, x.T, h, T, 1e-4) < 1e-4)) || null;
  }
  function check() {
    S.warn = new Map();
    S.cell.objects.forEach(o => {
      const hit = robotHit(o);
      if (hit) S.warn.set(o.id, hit.owner < 0 ? 'Overlaps the robot base.' : `Overlaps link ${hit.owner + 1} of the robot in the home position.`);
    });
    paintList(); paintProps();
  }

  // ---------- 3D view ----------
  function showWorld() {
    if (!viewer || !S.rb) return;
    const g = S.op && S.op.kind === 'extrude' ? S.ghost : null; // the object that is being made
    viewer.setWorld(App.Cells.view(g ? Object.assign({}, S.cell, { objects: S.cell.objects.concat(g) }) : S.cell, S.tool));
    viewer.setItem(isObj() ? S.sel.id : null);
  }
  function setRobot(def, lengths) {
    let d = def;
    try { d = App.Design.apply(def, lengths); S.rb = App.Robot.create(d); } catch (e) { console.warn(e); S.rb = App.Robot.create(def); }
    S.robotId = def.id; S.lengths = lengths || null;
    robotHulls();
    if (viewer) { viewer.setRobot(S.rb); viewer.sel = -9; showWorld(); }
    check();
  }
  const centre = o => { if (!isObj()) return Cell.toT(o.p, o.r).t; const b = Cell.bounds(o); return App.Tf.apply(Cell.pose(o), V.mul(V.add(b.mn, b.mx), 0.5)); };
  const onPlane = (r, z) => { if (Math.abs(r.d[2]) < 0.04) return null; const t = (z - r.o[2]) / r.d[2]; return t > 0 ? V.add(r.o, V.mul(r.d, t)) : null; };
  function onAxis(r, O, a) { // position of the pointer along a line through O
    const w = V.sub(O, r.o), b = V.dot(a, r.d), den = 1 - b * b;
    return den < 1e-3 ? null : (b * V.dot(r.d, w) - V.dot(a, w)) / den;
  }
  const unit = i => [0, 1, 2].map(k => (k === i ? 1 : 0));
  // directions of the arrows and rings: own axes of the selected item, or the axes of the robot base
  const axesOf = o => { const R = S.axes === 'own' ? Cell.toT(o.p, o.r).R : App.M.I(); return [0, 1, 2].map(i => [R[i], R[3 + i], R[6 + i]]); };
  // the pose of o turned by deg about the direction a; an object turns about its middle, a frame about its origin
  function turned(o, a, deg) {
    const T = Cell.toT(o.p, o.r), O = centre(o), Q = App.M.axisAngle(a, deg * D), F = Cell.fromT({ R: App.M.mul(Q, T.R), t: V.add(O, App.M.mv(Q, V.sub(T.t, O))) });
    return { p: F.p.map((x, i) => (Math.abs(x - o.p[i]) < 0.002 ? o.p[i] : x)), r: F.r };
  }
  const live = (text, x, y) => { S.live = text ? { text, x, y } : null; viewer.dirty = true; };

  // drag: kind 'x' | 'y' | 'z' (arrows), 'rx' | 'ry' | 'rz' (rings), 'move'
  function dragger(kind, x, y) {
    const o0 = clone(cur()), O = centre(o0), key = 'drag' + (++S.dragNo), r0 = viewer.ray(x, y), ring = kind[0] === 'r', i = 'xyz'.indexOf(kind[kind.length - 1]), a = kind === 'move' ? null : axesOf(o0)[i];
    const lim = 20 * viewer.size, set = f => change(c => { const o = cur(c); if (o) f(o); }, key), k = viewer.camera(viewer.W, viewer.H);
    // seen from the side the floor plane is a line: move sideways only
    const flat = kind === 'move' && Math.abs(r0.d[2]) < 0.12, right = k.right, s0 = flat ? onAxis(r0, O, right) : 0;
    let h0 = null, angle = null;
    if (ring) {
      if (Math.abs(V.dot(a, r0.d)) > 0.2) {
        const u = V.nrm(Math.abs(a[2]) < 0.9 ? V.cross(a, [0, 0, 1]) : V.cross(a, [1, 0, 0])), v = V.cross(a, u), f = { o: O, n: a };
        angle = r => { const p = App.Pick.onPlane(f, r); if (!p) return null; const d = V.sub(p, O); return Math.atan2(V.dot(d, v), V.dot(d, u)) / D; };
      } else { const t = V.nrm(V.cross(k.fwd, a)), R = RING * viewer.pxAt(k, O); angle = r => { const s = onAxis(r, O, t); return s == null ? null : s / R / D; }; } // ring seen from the side
      h0 = angle(r0);
    } else h0 = a ? onAxis(r0, O, a) : onPlane(r0, O[2]);
    const base = a && !ring && Math.max(...a.map(Math.abs)) > 1 - 1e-9 ? a.findIndex(q => Math.abs(q) > 0.5) : -1;
    return {
      move(px, py, e) {
        const r = viewer.ray(px, py), st = e && e.shiftKey ? 1 : S.snap;
        if (ring) {
          const h = angle(r); if (h == null || h0 == null) return;
          const g = normDeg(snap(normDeg(h - h0), e && e.shiftKey ? 1 : TURN)), t = turned(o0, a, g);
          set(o => { o.p = g ? t.p : o0.p.slice(); o.r = g ? t.r : o0.r.slice(); }); live(`${show(g)}°`, px, py);
        } else if (a) {
          const s = onAxis(r, O, a); if (s == null || h0 == null || Math.abs(s) > lim) return;
          let d = snap((s - h0) * 1000, st);
          if (base >= 0) d = (snap(o0.p[base] + a[base] * (s - h0) * 1000, st) - o0.p[base]) * a[base]; // along the base the position itself lies on the grid
          set(o => { o.p = o0.p.map((q, j) => r3(q + a[j] * d)); }); live(`${show(d)} mm`, px, py);
        } else {
          let d = null;
          if (flat) { const s = onAxis(r, O, right); d = s == null || s0 == null ? null : V.mul(right, s - s0); }
          else { const h = onPlane(r, O[2]); d = h && h0 ? V.sub(h, h0) : null; }
          if (d && V.len(d) < lim) set(o => { for (let j = 0; j < 2; j++) o.p[j] = snap(o0.p[j] + d[j] * 1000, st); });
        }
      },
      up() { S.lastKey = null; live(null); },
    };
  }

  // ---------- tools: sketch and extrude, user frame on the model ----------
  // S.op: { kind: 'sketch', shape, face, a, b, pts, hov } | { kind: 'extrude', shape, face, a, b | pts, h, err } | { kind: 'frame', n, hov, at, deg }
  const view3 = () => viewer.camera(viewer.W, viewer.H), Pick = App.Pick, round1 = x => Math.round(x * 10) / 10;
  function startOp(op) {
    if (!viewer) { App.toast('This tool needs the 3D view.', 'warn'); return; }
    if (!eng() || (S.mode === 'sim' && !S.loaded)) return;
    endOp(true);
    if (op.kind !== 'frame' || !op.n) S.sel = null;
    viewer.pick && viewer.nav.querySelector('[data-tool=select]').click();
    S.op = op; S.lastKey = null; opKey = '';
    paint();
  }
  function endOp(quiet) { if (!S.op) return; S.op = null; S.live = null; opKey = ''; showWorld(); if (!quiet) paint(); }
  const sketch = shape => { ls.set('cell.shape', shape); startOp({ kind: 'sketch', shape, face: null, a: null, b: null, pts: [], hov: null }); };
  function pickFrame(n) {
    if (!n && !Cell.newFrame(S.cell)) { say(NO_FRAME); return; }
    startOp({ kind: 'frame', n: n || null, hov: null, at: null, deg: 0 });
  }

  // corner points of the drawn shape in the face [mm]
  function outlineOf(op) {
    if (op.shape === 'lines') return op.pts;
    if (!op.a || !op.b) return [];
    const [a, b] = [op.a, op.b];
    if (op.shape === 'rect') return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
    const r = diaOf(op) / 2; return Array.from({ length: 48 }, (_, i) => [a[0] + r * Math.cos(i * Math.PI / 24), a[1] + r * Math.sin(i * Math.PI / 24)]);
  }
  const diaOf = op => (op.dia != null ? op.dia : Math.max(0, snap(2 * Math.hypot(op.b[0] - op.a[0], op.b[1] - op.a[1]))));
  // the object that the sketch and the height give
  function solidOf(op, c = S.cell) {
    const f = op.face, o = Cell.newObject({ rect: 'box', circle: 'cylinder', lines: 'extrusion' }[op.shape], c), h = Math.abs(op.h);
    let q, w, d;
    if (op.shape === 'circle') { q = op.a; w = d = diaOf(op); }
    else {
      const P = outlineOf(op), mn = [0, 1].map(i => Math.min(...P.map(p => p[i]))), mx = [0, 1].map(i => Math.max(...P.map(p => p[i])));
      q = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2]; w = mx[0] - mn[0]; d = mx[1] - mn[1];
      if (op.shape === 'lines') o.pts = App.Geom.tidy(P.map(p => [r3(p[0] - q[0]), r3(p[1] - q[1])]));
    }
    o.size = [r3(w), r3(d), r3(h)];
    const T = Cell.fromT({ R: [f.u[0], f.v[0], f.n[0], f.u[1], f.v[1], f.n[1], f.u[2], f.v[2], f.n[2]], t: V.add(Pick.toP(f, q), V.mul(f.n, Math.min(op.h, 0) / 1000)) });
    o.p = T.p; o.r = T.r;
    return o;
  }
  function preview() { // shows the new object before it exists
    const op = S.op; if (!op || op.kind !== 'extrude') return;
    const o = solidOf(op); op.err = Cell.validate({ name: 'x', objects: [o], frames: [] });
    if (op.err) op.err = op.err.replace(/^Object ".*?": t/, 'T');
    S.ghost = op.err ? null : Object.assign(o, { id: 'new-sketch', color: '#4FA3B1' });
    showWorld(); paintOp();
  }
  function toExtrude() {
    const op = S.op, P = outlineOf(op);
    const small = op.shape === 'circle' ? diaOf(op) < 5 : op.shape === 'rect' && (Math.abs(op.a[0] - op.b[0]) < 5 || Math.abs(op.a[1] - op.b[1]) < 5);
    if (small) { Object.assign(op, { a: null, b: null, face: null }); App.toast('The shape is smaller than 5 mm. Draw it again.', 'warn', 4000); paint(); return; }
    if (op.shape === 'lines') {
      const Q = App.Geom.tidy(P);
      if (Q.length < 3) { App.toast('Draw at least three points that are not on one line.', 'warn', 4000); return; }
      if (App.Geom.crosses(Q)) { App.toast('The lines cross. Remove points with Backspace and draw them again.', 'warn', 6000); return; }
      op.pts = Q;
    }
    if (op.shape === 'circle') op.dia = diaOf(op);
    S.op = { kind: 'extrude', shape: op.shape, face: op.face, a: op.a, b: op.b, dia: op.dia, pts: op.pts, h: 100 }; opKey = '';
    preview(); paint();
    const i = $('#wsOp [data-o=h]'); if (i) { i.focus(); i.select(); }
  }
  function extrudeOk() {
    const op = S.op; let id = null;
    const e = op.err || change(c => { const o = solidOf(op, c); id = o.id; c.objects.push(o); });
    if (e) { op.err = e; paintOp(); return; }
    S.giz = 'move'; endOp(true); select('o', id);
  }
  // dimensions in the panel; the first corner of a rectangle stays where it was drawn
  const DIM = {
    w: { get: op => Math.abs(op.b[0] - op.a[0]), set: (op, v) => { op.b = [op.a[0] + (op.b[0] < op.a[0] ? -v : v), op.b[1]]; } },
    d: { get: op => Math.abs(op.b[1] - op.a[1]), set: (op, v) => { op.b = [op.b[0], op.a[1] + (op.b[1] < op.a[1] ? -v : v)]; } },
    dia: { get: op => op.dia, set: (op, v) => { op.dia = v; } },
    h: { get: op => op.h, set: (op, v) => { op.h = v; } },
  };
  // pointer on the plane of the sketch, with snapping
  function sketchAt(x, y) {
    const op = S.op, k = view3(), ray = viewer.ray(x, y); let f = op.face, p;
    if (f) p = Pick.onPlane(f, ray); else { const h = Pick.hit(S.cell, ray); if (!h) return null; if (h.face.side) return { curved: true }; f = h.face; p = h.p; }
    if (!p || V.len(V.sub(p, f.o)) > 15) return null;
    return Object.assign(Pick.snapOn(f, p, k, x, y, S.snap, 10), {});
  }
  const near = (q, x, y) => { const s = view3().project(Pick.toP(S.op.face, q)); return !!s && Math.hypot(s[0] - x, s[1] - y) < 11; };
  function sketchDown(x, y) {
    const op = S.op, h = sketchAt(x, y);
    if (!h || h.curved) { if (h) App.toast('This surface is curved. Choose a flat face or the floor.', 'warn', 4000); return op.face || h ? { move() {}, up() {} } : { orbit: true, move() {}, up() {} }; }
    if (!op.face) op.face = h.face;
    const q = Pick.toQ(op.face, h.p).map(round1);
    if (op.shape === 'lines') {
      const n = op.pts.length, last = n && op.pts[n - 1];
      if (n >= 3 && (near(op.pts[0], x, y) || near(last, x, y))) return { move() {}, up() { toExtrude(); } };
      if (!last || Math.hypot(last[0] - q[0], last[1] - q[1]) > 0.5) { if (n >= Cell.MAX_POINTS) say(`An outline can have at most ${Cell.MAX_POINTS} points.`); else op.pts.push(q); }
      op.b = q; paint();
      return { move() {}, up() {} };
    }
    const second = !!op.a; if (!second) op.a = q;
    op.b = q;
    const follow = (px, py) => { const s = sketchAt(px, py); if (s && !s.curved) { op.hov = s; op.b = Pick.toQ(op.face, s.p).map(round1); } };
    paint();
    return { move: follow, up(moved, off) { if (off) { op.a = op.b = op.face = null; paint(); } else if (moved || second) toExtrude(); } };
  }
  // height arrow
  function heightDrag(x, y) {
    const op = S.op, f = op.face, O = V.add(Pick.toP(f, midOf(op)), V.mul(f.n, op.h / 1000)), h0 = op.h, s0 = onAxis(viewer.ray(x, y), O, f.n);
    return { move(px, py, e) { const s = onAxis(viewer.ray(px, py), O, f.n); if (s == null || s0 == null) return; const st = e.shiftKey ? 1 : S.snap, h = snap(h0 + (s - s0) * 1000, st); op.h = clamp(Math.abs(h) < 5 ? (h < 0 ? -5 : 5) : h, -3000, 3000); preview(); }, up() {} };
  }
  const midOf = op => { if (op.shape === 'circle') return op.a; const P = outlineOf(op); return [0, 1].map(i => (Math.min(...P.map(p => p[i])) + Math.max(...P.map(p => p[i]))) / 2); };

  // user frame: press on a point of the model, keep the button down and turn X in steps of 15°
  const frameTf = (at, deg) => { const f = at.face, c = Math.cos(deg * D), s = Math.sin(deg * D), X = V.add(V.mul(f.u, c), V.mul(f.v, s)), Y = V.cross(f.n, X); return { R: [X[0], Y[0], f.n[0], X[1], Y[1], f.n[1], X[2], Y[2], f.n[2]], t: at.p }; };
  // the steps count from the edge of the model at this point
  const stepDeg = (deg, a, st) => normDeg(Math.round((deg - a) / st) * st + a);
  function frameDown(x, y) {
    const op = S.op, at = Pick.frameAt(S.cell, viewer, view3(), x, y, S.snap); if (!at) return { orbit: true, move() {}, up() {} };
    const key = 'drag' + (++S.dragNo), before = { c: S.cell, u: S.undo.length }; let n = op.n;
    const put = () => change(c => {
      let f = n && frm(n, c); if (!f) { f = frameNew(c); if (!f) return NO_FRAME; n = f.n; }
      const F = Cell.fromT(frameTf(at, op.deg)); f.p = F.p; f.r = F.r;
    }, key);
    op.at = at; op.deg = stepDeg(0, at.a, TURN);
    const e = put(); if (e) { endOp(); say(e); return { move() {}, up() {} }; }
    S.sel = { k: 'f', id: n }; paint();
    return {
      move(px, py, ev) {
        const s = view3().project(at.p), h = Pick.onPlane({ o: at.p, n: at.face.n }, viewer.ray(px, py)); if (!h || !s || Math.hypot(px - s[0], py - s[1]) < 10) return;
        const d = V.sub(h, at.p); op.deg = stepDeg(Math.atan2(V.dot(d, at.face.v), V.dot(d, at.face.u)) / D, at.a, ev && ev.shiftKey ? 1 : TURN);
        put(); live(`${show(round1(op.deg))}°`, px, py);
      },
      up(moved, off) {
        S.lastKey = null; S.giz = 'rotate';
        if (off) { S.cell = before.c; S.undo.length = before.u; if (!cur()) S.sel = null; endOp(true); changed(); return; }
        endOp();
      },
    };
  }

  // ---------- drawing over the 3D view ----------
  const RING = 84, TURN = 15, q2 = p => p[0].toFixed(1) + ' ' + p[1].toFixed(1);
  function pathOf(k, P, close) { let d = ''; for (const p of P) { const s = k.project(p); if (!s) return ''; d += (d ? 'L' : 'M') + q2(s); } return d + (close && d ? 'Z' : ''); }
  const label = (x, y, t) => { const w = t.length * 7.4 + 12; return `<g pointer-events="none"><rect x="${(x - w / 2).toFixed(1)}" y="${(y - 11).toFixed(1)}" width="${w}" height="21" rx="2" fill="#1D2733"/><text x="${x.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="middle" font-size="12.5" font-family="Consolas,monospace" fill="#fff">${esc(t)}</text></g>`; };
  function arrow(k, O, dir, col, name, h, l0, l1) { // l0, l1: start and length in pixels
    const u = viewer.pxAt(k, O), a = k.project(V.add(O, V.mul(dir, l0 * u))), b = k.project(V.add(O, V.mul(dir, l1 * u))); if (!a || !b) return '';
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 12) return ''; // points at the viewer
    const n = [dx / l, dy / l], tip = [b[0] + n[0] * 12, b[1] + n[1] * 12];
    return `<g data-h="${h}"><title>${name.length > 1 ? name : 'Move along ' + name}</title><path class="hit" d="M${q2(a)}L${q2(tip)}"/><path class="ln" d="M${q2(a)}L${q2(b)}" stroke="${col}" stroke-width="3" pointer-events="none"/>
      <path d="M${q2(tip)}L${q2([b[0] - n[1] * 6, b[1] + n[0] * 6])}L${q2([b[0] + n[1] * 6, b[1] - n[0] * 6])}Z" fill="${col}" pointer-events="none"/>
      ${name.length > 1 ? '' : `<text x="${tip[0] + n[0] * 9}" y="${tip[1] + n[1] * 9 + 4}" text-anchor="middle" font-size="12" font-weight="700" font-family="Consolas,monospace" fill="${col}" stroke="#fff" stroke-width="3" paint-order="stroke" pointer-events="none">${name}</text>`}</g>`;
  }
  const circleP = (O, u, v, r, n = 60) => Array.from({ length: n + 1 }, (_, i) => { const a = i / n * 2 * Math.PI; return V.add(O, V.add(V.mul(u, r * Math.cos(a)), V.mul(v, r * Math.sin(a)))); });
  function faceSvg(k, f) {
    if (!f || f.floor || f.curved) return '';
    const d = pathOf(k, f.pts || circleP(f.o, f.u, f.v, f.r), true);
    return d ? `<path d="${d}" fill="#00788A" fill-opacity=".16" stroke="#00788A" stroke-width="1.6" pointer-events="none"/>` : '';
  }
  function markSvg(k, at) { // the snap point under the pointer
    const s = k.project(at.p); if (!s) return '';
    const free = at.kind === 'Face' || at.kind === 'Floor' || at.kind === 'Round side';
    return `<g pointer-events="none"><circle cx="${s[0]}" cy="${s[1]}" r="${free ? 3.5 : 6}" fill="${free ? '#00788A' : '#fff'}" stroke="#00788A" stroke-width="2.4"/></g>` + (free ? '' : label(s[0], s[1] - 26, at.kind));
  }
  function opSvg(k) {
    const op = S.op; let s = '';
    if (op.kind === 'frame') {
      const at = op.at || op.hov; if (!at) return '';
      s = faceSvg(k, at.face);
      if (op.at) { // dial in steps of 15°
        const f = at.face, r = 70 * viewer.pxAt(k, at.p), P = a => V.add(at.p, V.add(V.mul(f.u, Math.cos(a * D)), V.mul(f.v, Math.sin(a * D)))), on = (a, q) => V.add(at.p, V.mul(V.sub(P(a), at.p), q * r));
        let d = pathOf(k, circleP(at.p, f.u, f.v, r)); for (let i = 0; i < 24; i++) d += pathOf(k, [on(at.a + i * TURN, i % 6 ? 0.92 : 0.8), on(at.a + i * TURN, 1)]);
        s += `<path d="${d}" fill="none" stroke="#1D2733" stroke-width="1.2" pointer-events="none"/>` + (S.live ? '' : markSvg(k, at));
        return s;
      }
      const T = frameTf(at, stepDeg(0, at.a, TURN)), nm = op.n || Cell.newFrame(S.cell);
      return s + `<g pointer-events="none">${viewer.frameSvg(k, T, 'UF' + nm, 44, [])}</g>` + markSvg(k, at);
    }
    const f = op.face || (op.hov && op.hov.face); if (!f) return '';
    s = faceSvg(k, f);
    const Q = outlineOf(op), P = Q.map(q => Pick.toP(f, q)), sk = op.kind === 'sketch', col = '#00606E';
    if (sk && op.shape === 'lines' && op.hov && Q.length) P.push(op.hov.p);
    if (P.length) s += `<path d="${pathOf(k, P, op.shape !== 'lines' || !sk)}" fill="${op.shape !== 'lines' || !sk ? '#00788A' : 'none'}" fill-opacity=".2" stroke="${col}" stroke-width="2.4" stroke-linejoin="round" pointer-events="none"/>`;
    if (sk && op.shape === 'lines') Q.forEach((q, i) => { const p = k.project(Pick.toP(f, q)); if (p) s += `<circle cx="${p[0]}" cy="${p[1]}" r="${i ? 3 : 6}" fill="${i ? col : '#fff'}" stroke="${col}" stroke-width="2" pointer-events="none"/>`; });
    if (sk && op.hov) s += markSvg(k, op.hov);
    if (sk && op.hov) { // measures at the pointer
      const p = k.project(op.hov.p), n = Q.length, L = op.shape === 'lines' ? n && op.pts[n - 1] : null, h = Pick.toQ(f, op.hov.p);
      const t = op.shape === 'rect' && op.a ? `${show(round1(Math.abs(op.a[0] - op.b[0])))} × ${show(round1(Math.abs(op.a[1] - op.b[1])))}` : op.shape === 'circle' && op.a ? `Ø ${show(round1(diaOf(op)))}` : L ? show(round1(Math.hypot(h[0] - L[0], h[1] - L[1]))) : '';
      if (p && t && t !== '0') s += label(p[0], p[1] + 28, t);
    }
    if (!sk) { const O = V.add(Pick.toP(f, midOf(op)), V.mul(f.n, op.h / 1000)); s += arrow(k, O, V.mul(f.n, op.h < 0 ? -1 : 1), '#1565C0', 'Drag: height', 'height', 6, 62); const p = k.project(O); if (p) s += label(p[0] + 62, p[1], `${show(op.h)} mm`); }
    return s;
  }
  const tools3d = {
    down(e, x, y) {
      const h = e.target.closest && e.target.closest('[data-h]'), f = e.target.closest && e.target.closest('[data-f]'), op = S.op;
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // takes over a value that is being typed
      if (op) {
        if (op.kind === 'frame') return frameDown(x, y);
        if (op.kind === 'sketch') return sketchDown(x, y);
        return h ? heightDrag(x, y) : { orbit: true, move() {}, up() {} };
      }
      if (h && cur()) return dragger(h.dataset.h, x, y);
      const hit = f ? null : viewer.pickItem(x, y), none = { move() {}, up() {} };
      if (f) select('f', +f.dataset.f); else if (hit && hit.kind === 'item') { if (!isObj() || S.sel.id !== hit.id) select('o', hit.id); }
      else return { orbit: true, move() {}, up(moved) { if (!moved) select(null); } };
      return eng() ? dragger('move', x, y) : none;
    },
    hover(x, y) { // returns the pointer shape while a tool needs the pointer
      const op = S.op; if (!op || op.kind === 'extrude') return '';
      if (x == null) { op.hov = null; viewer.dirty = true; return ''; }
      op.hov = op.kind === 'frame' ? Pick.frameAt(S.cell, viewer, view3(), x, y, S.snap) : sketchAt(x, y);
      if (op.hov && op.hov.curved) op.hov = null;
      if (op.kind === 'sketch' && op.a && op.hov) op.b = Pick.toQ(op.face, op.hov.p).map(round1);
      viewer.dirty = true;
      return op.hov ? 'crosshair' : 'default';
    },
    overlay(k) {
      let s = S.op ? opSvg(k) : '';
      const tip = S.live ? label(S.live.x + 34, S.live.y - 22, S.live.text) : '';
      if (S.op) return s + tip;
      if (viewer.disp.frames) S.cell.frames.forEach(f => { const p = k.project(Cell.toT(f.p, f.r).t); if (p) s += `<circle data-f="${f.n}" cx="${p[0]}" cy="${p[1]}" r="9" fill="transparent" style="cursor:pointer"><title>${esc(`UF${f.n} ${f.name}`)}</title></circle>`; });
      const o = cur(); if (!o || !eng()) return s;
      const O = centre(o); if (!k.project(O)) return s;
      const A = axesOf(o), r = RING * viewer.pxAt(k, O);
      if (S.giz === 'rotate') A.forEach((a, i) => {
        const d = pathOf(k, circleP(O, A[(i + 1) % 3], A[(i + 2) % 3], r)); if (!d) return;
        const t = k.project(V.add(O, V.mul(V.add(A[(i + 1) % 3], A[(i + 2) % 3]), r * Math.SQRT1_2)));
        s += `<g data-h="r${'xyz'[i]}"><title>Turn about ${AXN[i]}</title><path class="hit" d="${d}"/><path class="ln" d="${d}" fill="none" stroke="${AXC[i]}" stroke-width="2.6" pointer-events="none"/><text x="${t[0]}" y="${t[1] + 4}" text-anchor="middle" font-size="12" font-weight="700" font-family="Consolas,monospace" fill="${AXC[i]}" stroke="#fff" stroke-width="4" paint-order="stroke" pointer-events="none">R${AXN[i]}</text></g>`;
      });
      else A.forEach((a, i) => { s += arrow(k, O, a, AXC[i], AXN[i], 'xyz'[i], 12, 72); });
      return s + tip;
    },
  };

  // ---------- panel of the tools (left side) ----------
  let opKey = '';
  const SHAPE = { rect: 'Rectangle', circle: 'Circle', lines: 'Lines' };
  // typed moves and turns of the selected item, counted from the pose where it was selected; turns are applied in the order they were typed
  function byState() {
    const o = cur(), id = S.sel.k + S.sel.id + S.giz + S.axes, pose = JSON.stringify([o.p, o.r]);
    if (!S.by || S.by.id !== id || (S.by.out !== pose && !S.by.busy)) S.by = { id, o: clone(o), v: [0, 0, 0], ops: [], out: pose, key: 'dragby' + (++S.dragNo) };
    return S.by;
  }
  function setBy(i, v) {
    const b = byState(), old = clone(b), A = axesOf(b.o); b.v[i] = v;
    let o = clone(b.o);
    if (S.giz === 'rotate') {
      const x = b.ops.find(q => q.i === i); if (x) x.a = v; else b.ops.push({ i, a: v });
      b.ops.forEach(q => { Object.assign(o, turned(o, axesOf(o)[q.i], q.a)); });
    } else o.p = o.p.map((p, j) => r3(p + A.reduce((s, a, n) => s + a[j] * b.v[n], 0)));
    if (!b.v.some(x => x)) { o.p = b.o.p; o.r = b.o.r; }
    b.busy = true;
    const e = change(c => { const t = cur(c); t.p = o.p.slice(); t.r = o.r.map(normDeg); }, b.key);
    b.busy = false;
    if (e) { S.by = old; return e; }
    b.out = JSON.stringify([cur().p, cur().r]); paintOp();
    return null;
  }
  function paintOp() {
    const box = $('#wsOp'), op = S.op, o = cur(), key = op ? op.kind + (op.shape || '') + !!op.face : o ? S.sel.k + S.sel.id + S.giz + S.axes : '-', ready = eng() && (S.mode !== 'sim' || S.loaded);
    $$('[data-tool2]').forEach(b => {
      const t = b.dataset.tool2, on = op ? (t === 'sketch' ? op.kind !== 'frame' : t === 'frame' && op.kind === 'frame') : !!o && t === S.giz;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.disabled = !ready || ((t === 'move' || t === 'rotate') && !o);
      b.title = !ready ? LOCK : b.disabled ? 'Select an object or a user frame first' : { sketch: 'Draw a shape on the floor or on a flat face and give it a height (S)', frame: 'Click a face, corner or circle; keep the button down to turn the frame (F)', move: 'Move with arrows or typed values (M)', rotate: 'Turn with rings or typed angles (R)' }[t];
    });
    const f = (id, l, u, cls = '') => `<label>${l}<span class="in ${cls}"><input type="text" inputmode="decimal" autocomplete="off" data-o="${id}" aria-label="${l} [${u}]"><span class="u">${u}</span></span></label>`;
    const ok = (t, no) => `<div class="ws-ok"><button type="button" class="pri" data-ok>${t}</button><button type="button" data-no>${no || 'Cancel'}</button></div>`;
    if (key !== opKey) {
      opKey = key; let h = '';
      if (op && op.kind === 'sketch') h = `<div class="seg" role="group" aria-label="Shape">${Object.keys(SHAPE).map(k => `<button type="button" data-shape="${k}" class="${k === op.shape ? 'on' : ''}" aria-pressed="${k === op.shape}">${SHAPE[k]}</button>`).join('')}</div>
        <p>${{ rect: 'Press on the floor or a flat face and drag to the opposite corner.', circle: 'Press at the centre and drag outwards.', lines: 'Click point after point. Click the first point again to close the shape. Backspace removes the last point.' }[op.shape]}</p>${op.shape === 'lines' ? ok('Close shape') : '<div class="ws-ok"><button type="button" data-no>Cancel</button></div>'}`;
      else if (op && op.kind === 'extrude') h = `<div class="ws-xyz">${{ rect: f('w', 'Length', 'mm') + f('d', 'Width', 'mm'), circle: f('dia', 'Diameter', 'mm'), lines: '' }[op.shape]}${f('h', 'Height', 'mm')}</div><div class="ws-err" id="wsOpErr" role="alert"></div><p>Type the height or drag the blue arrow. A negative height goes the other way.</p>${ok('Create')}`;
      else if (op) h = `<p>Point at the model and press the left button. A circle gives its centre; corners and edge middles snap.</p><p>Keep the button down and move to turn X in steps of ${TURN}°. Shift: 1°.</p><div class="ws-ok"><button type="button" data-no>Cancel</button></div>`;
      else if (o) h = `<div class="ws-by"><b>${S.giz === 'rotate' ? 'Turn by' : 'Move by'}</b><div class="seg" role="group" aria-label="Axes">${[['own', isObj() ? 'Object axes' : 'Frame axes'], ['base', 'Base axes']].map(([k, l]) => `<button type="button" data-axes="${k}" class="${S.axes === k ? 'on' : ''}" aria-pressed="${S.axes === k}">${l}</button>`).join('')}</div></div>
        <div class="ws-xyz">${AXN.map((a, i) => f(i, (S.giz === 'rotate' ? 'R' : '') + a, S.giz === 'rotate' ? '°' : 'mm', 'ws-' + 'xyz'[i])).join('')}</div><div class="ws-err" id="wsOpErr" role="alert"></div>`;
      else h = '<p>Draw a shape or select something in the view.</p>';
      box.innerHTML = `<fieldset>${h}</fieldset>`;
    }
    $('fieldset', box).disabled = !ready;
    const b = !op && o ? byState() : null;
    $$('[data-o]', box).forEach(i => { if (!(document.activeElement === i && i.dataset.typed) && !i.closest('.in').classList.contains('bad')) i.value = show(b ? b.v[+i.dataset.o] : DIM[i.dataset.o].get(op)); });
    if (op && op.kind === 'extrude') { $('#wsOpErr').textContent = op.err || ''; $('[data-ok]', box).disabled = !!op.err; }
    const hint = $('#wsHint'); if (!hint.dataset.t) hint.dataset.t = hint.textContent;
    hint.textContent = op ? (op.kind === 'extrude' ? 'Enter: create, Esc: cancel. Drag the view to look around.' : 'Esc: cancel. Turn the view with Shift + middle button or the cube.') : hint.dataset.t;
  }
  function setOp(i, v) { // value of a field of the panel
    const id = i.dataset.o, w = i.closest('.in'); let e = Number.isFinite(v) ? null : 'Enter a number.';
    delete i.dataset.typed;
    if (!e && S.op) { if (id === 'h' ? !v : v <= 0) e = id === 'h' ? 'The height can not be 0.' : 'Enter a size above 0.'; else { w.classList.remove('bad'); DIM[id].set(S.op, r3(v)); preview(); return; } }
    else if (!e) e = setBy(+id, r3(v));
    w.classList.toggle('bad', !!e); $('#wsOpErr').textContent = e || ''; if (!e) i.value = show(v);
  }
  function bindOp() {
    $('#wsTools').innerHTML = [['sketch', 'Sketch'], ['frame', 'User frame'], ['move', 'Move'], ['rotate', 'Rotate']].map(([k, l]) => `<button type="button" data-tool2="${k}">${ic(k)}<span>${l}</span></button>`).join('');
    $('#wsTools').addEventListener('click', e => { const b = e.target.closest('[data-tool2]'); if (b && !b.disabled) useTool(b.dataset.tool2); });
    const box = $('#wsOp');
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      if (b.dataset.shape) sketch(b.dataset.shape);
      else if (b.dataset.axes) { S.axes = b.dataset.axes; ls.set('cell.axes', S.axes); S.by = null; paint(); }
      else if ('ok' in b.dataset) { if (S.op.kind === 'extrude') extrudeOk(); else toExtrude(); }
      else if ('no' in b.dataset) endOp();
    });
    box.addEventListener('input', e => { if (e.target.dataset.o) e.target.dataset.typed = '1'; });
    box.addEventListener('change', e => { if (e.target.dataset.o) setOp(e.target, parse(e.target.value)); });
    box.addEventListener('focusin', e => { if (e.target.dataset.o) e.target.select(); });
    box.addEventListener('keydown', e => {
      const t = e.target; if (!t.dataset.o) return;
      if (e.key === 'Enter') { e.preventDefault(); if (t.dataset.typed) setOp(t, parse(t.value)); if (S.op && S.op.kind === 'extrude') { if (!$('.in.bad', box)) extrudeOk(); } else t.select(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (S.op) endOp(); else { t.closest('.in').classList.remove('bad'); delete t.dataset.typed; $('#wsOpErr').textContent = ''; paintOp(); t.blur(); } }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = parse(t.value), st = (S.op || S.giz === 'move' ? S.snap : 1) * (e.shiftKey ? 10 : 1); if (Number.isFinite(v)) { setOp(t, v + (e.key === 'ArrowUp' ? st : -st)); t.select(); } }
    });
  }
  function useTool(t) {
    if (t === 'sketch') { if (S.op && S.op.kind !== 'frame') endOp(); else sketch(SHAPE[ls.get('cell.shape')] ? ls.get('cell.shape') : 'rect'); }
    else if (t === 'frame') { if (S.op && S.op.kind === 'frame') endOp(); else pickFrame(null); }
    else if (cur() && eng()) { endOp(true); S.giz = t; S.by = null; paint(); }
  }

  // ---------- toolbar ----------
  const LOCK = 'Log in as engineer to change the workstation';
  const BAR = {
    start: { t: 'Start from…', tip: 'Start from an empty floor, a ready-made or an own workstation', act: startFrom },
    undo: { i: 'undo', tip: 'Undo (Ctrl+Z)', on: () => S.undo.length, no: 'Nothing to undo', act: undo },
    redo: { i: 'redo', tip: 'Redo (Ctrl+Y)', on: () => S.redo.length, no: 'Nothing to redo', act: redo },
    copy: { i: 'copy', tip: 'Duplicate (Ctrl+D)', on: () => cur(), no: 'Select an object first', act: duplicate },
    del: { i: 'trash', tip: 'Delete (Del)', on: () => cur(), no: 'Select an object first', act: remove },
    drop: { i: 'drop', t: 'Drop to surface', x: true, tip: 'Put the object on the table, object or floor below it (Ctrl+B)', on: isObj, no: 'Select an object first', act: drop },
  };
  function buildBar() {
    const b = k => `<button type="button" class="${BAR[k].t ? '' : 'ib'}" data-b="${k}" aria-label="${esc(BAR[k].t || BAR[k].tip)}">${BAR[k].i ? ic(BAR[k].i) : ''}${BAR[k].t ? `<span class="${BAR[k].x ? 'tx' : ''}">${BAR[k].t}</span>` : ''}</button>`;
    $('#wsBar').innerHTML = b('start') + '<span class="sep"></span>' + b('undo') + b('redo') + b('copy') + b('del') + '<span class="sep"></span>' + b('drop')
      + `<span class="sep"></span><span class="lbl">Grid [mm]</span><div class="seg" role="group" aria-label="Snap to grid">${[1, 10, 50].map(n => `<button type="button" data-snap="${n}" title="Snap to a ${n} mm grid">${n}</button>`).join('')}</div>
      <span class="sep"></span><span class="lbl tx">View</span><div class="seg" role="group" aria-label="View">${[['iso', '3D'], ['top', 'Top'], ['front', 'Front'], ['right', 'Right']].map(([k, l]) => `<button type="button" data-view="${k}" title="${k === 'iso' ? 'Home view' : l + ' view'}">${l}</button>`).join('')}</div>
      <span class="spacer"></span><button type="button" id="wsSave"></button><button type="button" id="wsApply" hidden>Apply to simulation</button>`;
    $('#wsBar').addEventListener('click', e => {
      const t = e.target.closest('button'); if (!t || t.disabled) return;
      if (t.dataset.b) { const op = !!S.op; endOp(); if (!op || t.dataset.b === 'start') BAR[t.dataset.b].act(); }
      else if (t.dataset.snap) { S.snap = +t.dataset.snap; ls.set('cell.snap', S.snap); paintBar(); }
      else if (t.dataset.view && viewer) viewer.view(t.dataset.view);
    });
    $('#wsSave').addEventListener('click', () => run(save));
    $('#wsApply').addEventListener('click', () => run(applySim));
  }
  function paintBar() {
    const e = eng(), ready = S.mode !== 'sim' || S.loaded;
    $$('[data-b]').forEach(b => { const x = BAR[b.dataset.b], ok = !x.on || !!x.on(); b.disabled = !e || !ready || (!ok && !S.op) || (!!S.op && b.dataset.b !== 'start' && b.dataset.b !== 'undo'); b.title = !e ? LOCK : !ready ? 'The workstation is not loaded yet' : ok ? x.tip : x.no; });
    $$('[data-snap]').forEach(b => { const on = +b.dataset.snap === S.snap; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    const sv = $('#wsSave'), ap = $('#wsApply'), d = dirty(), live = S.simState === 'ok';
    sv.textContent = S.mode === 'own' ? 'Save' : 'Save as own workstation';
    sv.classList.toggle('pri', S.mode !== 'sim' || !live);
    sv.disabled = !e || !ready || (S.mode === 'own' && !d);
    sv.title = !e ? LOCK : !ready ? 'The workstation is not loaded yet' : sv.disabled ? 'No unsaved changes' : 'Keep it on this computer for new simulations (Ctrl+S)';
    ap.hidden = S.mode !== 'sim'; ap.classList.toggle('pri', live);
    ap.disabled = !e || !ready || !live || !d;
    ap.title = !e ? LOCK : !live ? 'The simulation is not open in ArmCtrl' : !d ? 'No changes to apply' : 'Use this workstation in the open simulation';
    $('#wsName').textContent = (S.cell.name || 'Workstation') + (d ? ' •' : '');
    $('#wsName').title = d ? 'Unsaved changes' : '';
    $('#wsWhere').textContent = S.mode === 'own' ? 'Own workstation' : S.mode === 'sim' ? (S.simName ? `Simulation "${S.simName}"` : 'Simulation') : 'New workstation';
    document.title = `${d ? '• ' : ''}${S.cell.name || 'Workstation'} – ${NAME}`;
  }

  // ---------- left side ----------
  function buildAdd() {
    const T = Cell.TYPES, items = Object.keys(T).filter(k => !T[k].sketch).map(k => [k, T[k].label]).concat([['part', 'Movable part']]);
    $('#wsAdd').innerHTML = items.map(([k, l]) => `<button type="button" data-add="${k}">${ic(k)}<span>${esc(l)}</span></button>`).join('');
    $('#wsAdd').addEventListener('click', e => { const b = e.target.closest('[data-add]'); if (b && !b.disabled) { endOp(true); add(b.dataset.add); } });
    const list = $('#wsList');
    list.addEventListener('click', e => { const r = e.target.closest('[data-k]'); if (r) select(r.dataset.k, r.dataset.k === 'f' ? +r.dataset.id : r.dataset.id); });
    list.addEventListener('dblclick', e => { if (e.target.closest('[data-k]')) { const n = $('#wsProps [data-f=name]'); if (n) { n.focus(); n.select(); } } });
    list.addEventListener('keydown', e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault(); e.stopPropagation();
      const all = S.cell.objects.map(o => ({ k: 'o', id: o.id })).concat(S.cell.frames.map(f => ({ k: 'f', id: f.n }))); if (!all.length) return;
      const i = all.findIndex(x => S.sel && x.k === S.sel.k && x.id === S.sel.id), n = all[i < 0 ? 0 : clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, all.length - 1)];
      select(n.k, n.id);
    });
  }
  function paintList() {
    const c = S.cell, box = $('#wsList'), row = (k, id, icon, name, info, w) => `<div class="ws-it${S.sel && S.sel.k === k && S.sel.id === id ? ' on' : ''}" role="option" aria-selected="${!!(S.sel && S.sel.k === k && S.sel.id === id)}" data-k="${k}" data-id="${esc(id)}" title="${esc(name)}">${ic(icon)}<b>${esc(name)}</b>${w ? `<span class="wn" title="${esc(w)}">${ic('warn')}</span>` : ''}${info ? `<i>${esc(info)}</i>` : ''}</div>`;
    box.innerHTML = c.objects.map(o => row('o', o.id, o.part ? 'part' : o.type, o.name, o.part ? `${fmt(o.mass, 2)} kg` : '', S.warn.get(o.id))).join('')
      + c.frames.map(f => row('f', f.n, 'frame', f.name || `UF${f.n}`, `UF${f.n}`)).join('') || '<div class="ws-none">Empty floor. Add an object above.</div>';
    const on = $('.ws-it.on', box); if (on) on.scrollIntoView({ block: 'nearest' });
    $('#wsCount').textContent = `${c.objects.length} / ${Cell.MAX_OBJECTS}`;
    const e = eng(), ready = S.mode !== 'sim' || S.loaded;
    $$('[data-add]').forEach(b => { b.disabled = !e || !ready; b.title = !e ? LOCK : b.dataset.add === 'part' ? 'Workpiece that the gripper can carry' : `Add: ${b.textContent}`; });
  }

  // ---------- properties ----------
  // number fields: get/set on the object; step: arrow keys in the field
  function fields(o) {
    const F = {}, num = (id, get, set, stp) => { F[id] = { get, set, stp }; };
    [0, 1, 2].forEach(i => { num('p' + i, x => x.p[i], (x, v) => { x.p[i] = v; }, () => S.snap); num('r' + i, x => x.r[i], (x, v) => { x.r[i] = v; }, () => 1); });
    if (isObj()) {
      if (o.type === 'cylinder') { num('s0', x => x.size[0], (x, v) => { x.size[0] = x.size[1] = v; }, () => S.snap); num('s2', x => x.size[2], (x, v) => { x.size[2] = v; }, () => S.snap); }
      else [0, 1, 2].forEach(i => num('s' + i, x => x.size[i], (x, v) => { x.size[i] = v; }, () => S.snap));
      num('mass', x => x.mass, (x, v) => { x.mass = v; }, () => 0.1);
      num('speed', x => x.speed, (x, v) => { x.speed = v; }, () => 10);
    }
    return F;
  }
  let propKey = '', F = {};
  const show = v => String(Math.round(v * 1000) / 1000).replace('-', '−');
  const inp = (id, label, unit, cls = '') => `<label>${label}<span class="in ${cls}"><input type="text" inputmode="decimal" autocomplete="off" data-n="${id}" aria-label="${esc(label)} [${unit}]"><span class="u">${unit}</span></span></label>`;
  const xyz = (p, unit, pre = '') => `<div class="ws-xyz">${AXN.map((a, i) => inp(p + i, pre + a, unit, 'ws-' + 'xyz'[i])).join('')}</div>`;
  function buildProps(o) {
    const T = o && isObj() ? Cell.TYPES[o.type] : null, lim = T ? `${T.label}: ${['length', 'width', 'height'].map((w, i) => `${w} ${T.min[i]}–${T.max[i]}`).join(', ')} mm` : '';
    let h = '<div class="ws-warn" id="wsWarn" hidden></div><div class="ws-err" id="wsErr" role="alert"></div><fieldset id="wsFs">';
    if (!o) {
      h = `<h4>Workstation</h4><div class="ws-err" id="wsErr" role="alert"></div><fieldset id="wsFs"><div class="ws-grp"><div class="ws-row"><label for="wsCName">Name</label><input class="ws-text" id="wsCName" data-f="cname" maxlength="60" autocomplete="off" spellcheck="false"></div></div></fieldset>
        <div class="ws-grp"><div class="ws-row"><label for="wsRobot">Robot</label>${S.mode === 'sim' ? `<span id="wsRobotN"></span>` : '<select id="wsRobot"></select>'}</div><p class="hint">Shown as a reference with its reach. The circle is the largest distance that the tool point reaches.</p></div>
        <div class="ws-help">Sketch: draw a shape on the floor or on a face, then give it a height. Or add a ready-made object. Select an object to change its size, position and colour.
        <table><tbody>${[['Drag object', 'Move on its height'], ['Coloured arrows', 'Move along X, Y or Z'], ['Rotate', 'Rings turn in steps of 15°, Shift: 1°'], ['Drag empty space', 'Turn the view'], ['Middle drag, wheel', 'Pan, zoom'], ['Arrow keys', 'Move one grid step, Shift: ten steps'], ['Page Up / Down', 'Move up or down'], ['Ctrl+C, V, D', 'Copy, paste, duplicate'], ['Ctrl+Z, Y', 'Undo, redo']].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody></table></div>`;
      return h;
    }
    h = `<h4>${esc(isObj() ? T.label : 'User frame UF' + o.n)}</h4>` + h + `<div class="ws-grp"><div class="ws-row"><label for="wsN">Name</label><input class="ws-text" id="wsN" data-f="name" maxlength="60" autocomplete="off" spellcheck="false"></div></div>`;
    if (isObj()) h += `<div class="ws-grp" title="${esc(lim)}"><b>Size</b>${o.type === 'cylinder' ? `<div class="ws-xyz">${inp('s0', 'Diameter', 'mm')}${inp('s2', 'Height', 'mm')}</div>` : `<div class="ws-xyz">${inp('s0', 'Length X', 'mm')}${inp('s1', 'Width Y', 'mm')}${inp('s2', 'Height Z', 'mm')}</div>`}</div>`;
    h += `<div class="ws-grp"><b>${isObj() ? 'Position (centre of the bottom face)' : 'Position'}</b>${xyz('p', 'mm')}</div><div class="ws-grp"><b>Rotation</b>${xyz('r', '°', 'R')}</div>`;
    if (isObj()) {
      h += `<div class="ws-grp"><div class="ws-row"><label for="wsCol">Colour</label><input type="color" id="wsCol" data-f="color"></div>`;
      if (T.part) h += `<label class="ws-chk" title="The gripper can carry it"><input type="checkbox" data-f="part"> Movable part</label><div class="ws-row" id="wsMassR"><label>Weight</label><span class="in"><input type="text" inputmode="decimal" autocomplete="off" data-n="mass" aria-label="Weight [kg]"><span class="u">kg</span></span></div>`;
      if (o.type === 'conveyor') h += `<div class="ws-row" title="The belt moves along the X axis of the conveyor; 0 = belt stands still"><label>Belt speed</label><span class="in"><input type="text" inputmode="decimal" autocomplete="off" data-n="speed" aria-label="Belt speed [mm/s]"><span class="u">mm/s</span></span></div>`;
      h += '</div>';
    } else {
      h += '<div class="ws-grp"><button type="button" class="ws-pick" data-pick>Pick a place on the model</button><p class="hint">Click a face, a corner or a circle. Keep the button down to turn the frame.</p></div>';
    }
    return h + '</fieldset>';
  }
  function paintProps(force) {
    const o = cur(), box = $('#wsProps'), key = o ? S.sel.k + S.sel.id + (o.type || '') : 'none' + S.mode;
    if (key !== propKey || force) {
      propKey = key; F = o ? fields(o) : {};
      box.innerHTML = buildProps(o); box.scrollTop = 0;
      const rs = $('#wsRobot'); if (rs) { rs.innerHTML = S.robots.map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join(''); rs.addEventListener('change', () => { const d = S.robots.find(r => r.id === rs.value); if (d) { setRobot(d, null); ls.set('cell.robot', d.id); } }); }
      propErr('');
    }
    $('#wsFs').disabled = !eng() || (S.mode === 'sim' && !S.loaded);
    if (!o) {
      if (document.activeElement !== $('#wsCName')) $('#wsCName').value = S.cell.name;
      if ($('#wsRobot')) $('#wsRobot').value = S.robotId; else if (S.rb) $('#wsRobotN').textContent = S.rb.name;
      return;
    }
    Object.keys(F).forEach(id => { const i = $(`[data-n="${id}"]`, box); if (i && !i.closest('.in').classList.contains('bad') && !(document.activeElement === i && i.dataset.typed)) i.value = show(F[id].get(o)); });
    const nm = $('[data-f=name]', box); if (document.activeElement !== nm) nm.value = o.name;
    if (isObj()) {
      $('[data-f=color]', box).value = o.color;
      const pt = $('[data-f=part]', box); if (pt) { pt.checked = !!o.part; $('#wsMassR').hidden = !o.part; }
      const w = S.warn.get(o.id), e = $('#wsWarn'); e.hidden = !w; e.innerHTML = w ? ic('warn') + `<span>${esc(w)}</span>` : '';
    }
  }
  function propErr(t) { const e = $('#wsErr'); if (e) e.textContent = t || ''; }
  function setNum(i, v, key) {
    const f = F[i.dataset.n], w = i.closest('.in'); if (!f || !cur()) return;
    const e = Number.isFinite(v) ? change(c => f.set(cur(c), Math.round(v * 1000) / 1000), key) : 'Enter a number.';
    $$('#wsProps .in.bad').forEach(x => { // only the field of the shown message stays red
      const n = $('[data-n]', x);
      if (n !== i) { x.classList.remove('bad'); n.value = show(F[n.dataset.n].get(cur())); }
    });
    w.classList.toggle('bad', !!e); propErr(e); delete i.dataset.typed;
    if (!e) i.value = show(f.get(cur()));
  }
  const parse = s => { const t = s.trim().replace(',', '.').replace('−', '-'); return t === '' ? NaN : Number(t); };
  function bindProps() {
    const box = $('#wsProps');
    box.addEventListener('input', e => { if (e.target.dataset.n) e.target.dataset.typed = '1'; else if (e.target.dataset.f === 'color') { const v = e.target.value; propErr(change(c => { cur(c).color = v; }, 'color' + S.sel.id)); } });
    box.addEventListener('change', e => {
      const t = e.target, f = t.dataset.f;
      if (t.dataset.n) setNum(t, parse(t.value));
      else if (f === 'name' || f === 'cname') {
        const v = t.value.trim(), dup = f === 'name' && isObj() && S.cell.objects.some(o => o.id !== S.sel.id && o.name.toLowerCase() === v.toLowerCase());
        const er = !v ? 'Enter a name.' : dup ? 'Another object has this name.' : change(c => { if (f === 'cname') c.name = v; else cur(c).name = v; });
        propErr(er); if (er) t.value = f === 'cname' ? S.cell.name : cur().name;
      } else if (f === 'part') {
        const on = t.checked, er = change(c => { const o = cur(c); o.part = on; o.mass = on ? o.mass || 0.2 : 0; });
        propErr(er); if (er) t.checked = !on;
      }
    });
    box.addEventListener('keydown', e => {
      const t = e.target;
      if (e.key === 'Enter' && t.tagName === 'INPUT' && t.type === 'text') { e.preventDefault(); t.blur(); t.focus(); if (t.select) t.select(); }
      else if (e.key === 'Escape' && t.dataset.n) { e.stopPropagation(); t.closest('.in').classList.remove('bad'); delete t.dataset.typed; t.value = show(F[t.dataset.n].get(cur())); propErr(''); }
      else if (t.dataset.n && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const v = parse(t.value), st = F[t.dataset.n].stp() * (e.shiftKey ? 10 : 1);
        if (Number.isFinite(v)) setNum(t, v + (e.key === 'ArrowUp' ? st : -st), 'fld' + t.dataset.n + S.sel.id);
      }
    });
    box.addEventListener('focusin', e => { if (e.target.dataset.n && !e.target.dataset.typed) e.target.select(); });
    box.addEventListener('click', e => {
      if (e.target.closest('[data-pick]') && !isObj() && cur()) pickFrame(S.sel.id);
    });
  }

  // ---------- notes under the toolbar ----------
  function paintNotes() {
    const N = [], when = t => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    if (!eng()) N.push({ t: 'You are logged in as operator. Only an engineer can change the workstation.', b: 'Log in', act: () => Auth.requireEng() });
    if (S.mode === 'sim') {
      if (!S.loaded) N.push({ t: S.simState === 'other' ? 'Another simulation is open in ArmCtrl. Open the right one, or close this window and use "Edit workstation" again.' : 'Waiting for ArmCtrl. Open the simulation in the simulator window.' });
      else if (S.simState === 'none') N.push({ t: `The simulation${S.simName ? ` "${S.simName}"` : ''} is no longer open in ArmCtrl. Your work is kept here. Open the simulation again to apply it, or save it as an own workstation.` });
      else if (S.simState === 'other') N.push({ t: `Another simulation is open in ArmCtrl now. This workstation belongs to "${S.simName}". Open that simulation again to apply it, or save it as an own workstation.` });
    }
    if (S.draftAt) N.push({ info: true, t: `Unsaved changes from ${when(S.draftAt)} were restored.`, b: 'Discard them', act: discardDraft, b2: 'Keep', act2: () => { S.draftAt = null; paintNotes(); } });
    const key = JSON.stringify(N.map(n => [n.t, n.b]));
    if (key === paintNotes.key) return;
    paintNotes.key = key;
    $('#wsNotes').innerHTML = N.map((n, i) => `<div class="ws-note${n.info ? ' info' : ''}"><span>${esc(n.t)}</span>${n.b ? `<button type="button" class="sm" data-nb="${i}">${esc(n.b)}</button>` : ''}${n.b2 ? `<button type="button" class="sm" data-nk="${i}">${esc(n.b2)}</button>` : ''}</div>`).join('');
    $$('[data-nb]').forEach(b => b.addEventListener('click', () => N[b.dataset.nb].act()));
    $$('[data-nk]').forEach(b => b.addEventListener('click', () => N[b.dataset.nk].act2()));
  }
  function discardDraft() {
    S.draftAt = null;
    if (dirty()) { S.undo.push({ c: JSON.stringify(S.cell), sel: S.sel }); S.redo = []; S.cell = JSON.parse(S.base); S.sel = null; changed(); }
    paintNotes();
  }
  function paintStat() {
    const o = cur();
    $('#wsStat').textContent = o ? `${o.name}   ${AXN.map((a, i) => `${a} ${fmt(o.p[i], 1)}`).join('  ')} mm   RZ ${fmt(o.r[2], 1)}°` : `${S.cell.objects.length} object${S.cell.objects.length === 1 ? '' : 's'}, ${S.cell.frames.length} user frame${S.cell.frames.length === 1 ? '' : 's'}`;
  }
  function paint() {
    if (viewer) { viewer.setItem(isObj() ? S.sel.id : null); viewer.dirty = true; }
    paintBar(); paintList(); paintOp(); paintProps(); paintStat(); paintNotes();
  }

  // ---------- start from ----------
  async function startFrom() {
    if (!eng() && !(await Auth.requireEng())) return;
    const own = await App.Cells.list().catch(() => []), n = c => `${c.objects.length} object${c.objects.length === 1 ? '' : 's'}`;
    const row = (k, id, name, text) => `<button type="button" data-from="${k}" data-id="${esc(id)}"><b>${esc(name)}</b><span>${esc(text)}</span></button>`;
    const ask = Auth.modal('Start from', `<div class="ws-start">${Cell.TEMPLATES.map(t => row('t', t.id, t.name, t.description)).join('')}${own.length ? '<h5>Own workstations</h5>' + own.map(r => row('o', r.id, r.name, n(r.cell))).join('') : ''}</div>`, [{ label: 'Cancel', value: null }]);
    $$('#mBody [data-from]').forEach(b => b.addEventListener('click', () => Auth.closeModal({ k: b.dataset.from, id: b.dataset.id })));
    const v = await ask; if (!v) return;
    const src = v.k === 't' ? Cell.template(v.id, S.rb) : (own.find(r => r.id === v.id) || {}).cell; if (!src) return;
    if (S.cell.objects.length + S.cell.frames.length && dirty() && !(await Auth.confirm('Replace the workstation', 'The present objects and frames are replaced. You can undo this.', 'Replace'))) return;
    const auto = S.mode === 'new' && S.cell.name === S.autoName; // a name that was typed stays
    const name = auto ? await App.Cells.uniqueName(v.k === 't' ? `My ${v.id === 'empty' ? 'workstation' : src.name.toLowerCase()}` : src.name) : S.cell.name;
    if (auto) S.autoName = name;
    S.sel = null;
    say(change(c => { Object.assign(c, clone(src), { name }); }));
    if (viewer) viewer.home();
  }

  // ---------- saving ----------
  let busy = false;
  async function run(fn) { if (busy) return; busy = true; try { await fn(); } catch (e) { console.error(e); App.toast(String((e && e.message) || e), 'error', 8000); } finally { busy = false; paint(); } }
  const flush = () => { const a = document.activeElement; if (a && a.closest && a.closest('#wsProps')) a.blur(); }; // take over a typed value
  async function save() {
    flush();
    if (!(await Auth.requireEng())) return;
    if (S.mode === 'own') {
      if (!dirty()) return;
      const r = await App.Cells.put({ id: S.id, name: S.cell.name, cell: S.cell });
      S.base = JSON.stringify(S.cell); S.draftAt = null; saveDraft();
      App.toast(`"${r.name}" saved.`, 'ok', 2500);
      return;
    }
    let rec = null;
    const ask = Auth.modal('Save as own workstation', '<div class="frow"><span>Name</span><input type="text" id="wsNm" maxlength="60"></div><div class="msg err" id="wsNmE" role="alert"></div><p class="hint">Own workstations can be chosen for every new simulation on this computer.</p>',
      [{ label: 'Cancel', value: false }, { label: 'Save', value: true, pri: true, check: async () => {
        const v = $('#wsNm').value, e = App.Cells.nameError(v);
        if (!e) { try { rec = await App.Cells.put({ name: v, cell: S.cell }); return true; } catch (x) { $('#wsNmE').textContent = x.message; return false; } }
        $('#wsNmE').textContent = e; return false;
      } }]);
    $('#wsNm').value = await App.Cells.uniqueName(S.cell.name);
    $('#wsNm').select();
    if (!(await ask) || !rec) return;
    App.toast(`"${rec.name}" saved as an own workstation.`, 'ok');
    if (S.mode === 'new' || S.simState !== 'ok') {
      // from now on the window works on the stored workstation
      const old = draftKey(), d = ls.get('cell.drafts', {}) || {}; delete d[old]; ls.set('cell.drafts', d);
      S.mode = 'own'; S.id = rec.id; S.cell = Cell.clean(rec.cell); S.base = JSON.stringify(S.cell); S.draftAt = null; propKey = '';
      history.replaceState(null, '', `workstation.html?mode=own&id=${encodeURIComponent(rec.id)}&robot=${encodeURIComponent(S.robotId)}`);
    }
  }
  async function applySim() {
    flush();
    if (!(await Auth.requireEng())) return;
    const no = t => Auth.modal('Workstation not applied', `<p>${esc(t)}</p><p class="hint">Your changes are kept in this window.</p>`, [{ label: 'Close', value: true, pri: true }]);
    watch();
    if (S.simState !== 'ok') { await no('The simulation is not open in ArmCtrl.'); return; }
    const cell = clone(S.cell), r = await link.call('setCell', { cell });
    if (!r || !r.ok) { await no((r && r.error) || 'The simulator gave no answer.'); return; }
    S.base = JSON.stringify(cell); S.draftAt = null; saveDraft();
    App.toast('Applied. Save the simulation to keep the workstation.', 'ok', 5000);
  }

  // ---------- simulation of the simulator window ----------
  // simState: wait (not loaded yet), ok, none (closed), other (another simulation is open)
  function watch() {
    const s = App.Cells.openSim(), old = S.simState;
    if (s && (!S.id || s.id === S.id)) { S.simState = 'ok'; S.misses = 0; if (!S.id) S.id = s.id; S.simName = s.name; }
    else if (s) { S.simState = 'other'; S.misses = 0; }
    else if (++S.misses > 2) S.simState = S.loaded ? 'none' : 'wait'; // a single lost answer doesn't matter
    if (old !== S.simState) paint();
  }
  let loading = false;
  async function loadSim() {
    if (loading || S.loaded || S.simState !== 'ok') return;
    loading = true;
    try {
      const id = S.id, r = await link.call('cell', {});
      if (!r || !r.ok || id !== S.id) return;
      const cell = r.cell && !Cell.validate(r.cell) ? r.cell : Cell.empty(), def = S.robots.find(d => d.id === r.robotId);
      const t = Array.isArray(r.tools) && !App.Tools.validate(r.tools) ? r.tools[r.tool - 1] : null;
      S.tool = t || null;
      reset(cell); S.loaded = true; restoreDraft();
      if (def) setRobot(def, Array.isArray(r.lengths) ? r.lengths : null); else showWorld();
      if (viewer) viewer.home(false);
      propKey = ''; paint(); check();
    } finally { loading = false; }
  }
  // a closed simulation: unsaved work of an earlier session can still be used
  function draftOnly() {
    if (S.loaded || S.mode !== 'sim' || !S.id) return;
    const d = takeDraft(); if (!d) return;
    S.simName = d.simName || ''; S.loaded = true; restoreDraft();
    const def = S.robots.find(x => x.id === d.robotId); if (def) setRobot(def, null);
    changed();
  }

  // ---------- keyboard ----------
  function keys(e) {
    if ($('#modal').classList.contains('open')) return;
    const typing = e.target.matches && e.target.matches('input:not([type=checkbox]):not([type=color]), select, textarea'), ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (ctrl && k === 's') { e.preventDefault(); const b = S.mode === 'sim' && S.simState === 'ok' ? $('#wsApply') : $('#wsSave'); if (!b.disabled) b.click(); return; }
    if (typing) return;
    if (S.op) {
      const op = S.op, last = op.kind === 'sketch' && op.pts.length;
      if (k === 'escape') endOp();
      else if (k === 'enter') { if (op.kind === 'extrude') extrudeOk(); else if (last) toExtrude(); }
      else if (last && (k === 'backspace' || (ctrl && k === 'z'))) { op.pts.pop(); if (!op.pts.length) op.face = null; paint(); }
      else if (!ctrl && k === 's' && op.kind === 'frame') sketch('rect');
      else return;
      e.preventDefault(); return;
    }
    const act = ctrl ? { z: e.shiftKey ? redo : undo, y: redo, c: copy, v: () => { if (S.clip) paste(S.clip.o, S.clip.k); }, d: duplicate, b: drop }[k]
      : { s: () => useTool('sketch'), f: () => useTool('frame'), m: () => useTool('move'), r: () => useTool('rotate'), delete: remove, backspace: remove, escape: () => select(null), arrowleft: () => nudge([-1, 0, 0], e.shiftKey), arrowright: () => nudge([1, 0, 0], e.shiftKey), arrowup: () => nudge([0, 1, 0], e.shiftKey), arrowdown: () => nudge([0, -1, 0], e.shiftKey), pageup: () => nudge([0, 0, 1], e.shiftKey), pagedown: () => nudge([0, 0, -1], e.shiftKey) }[k];
    if (act) { e.preventDefault(); act(); }
  }

  // ---------- start ----------
  async function start() {
    buildBar(); buildAdd(); bindOp(); bindProps();
    $('#wsUser').addEventListener('click', () => { if (eng()) Auth.logout(); else Auth.requireEng(); });
    const user = () => { $('#wsUser').textContent = eng() ? 'Engineer – log out' : 'Operator – log in'; $('#wsUser').title = eng() ? 'Log out to the operator level' : 'Log in as engineer to edit the workstation'; };
    user(); App.on('user', () => { user(); if (!eng()) endOp(true); paint(); });
    document.addEventListener('keydown', keys);
    S.robots = App.Library.ids().map(id => App.Library.get(id)).concat((await App.Store.listRobots()).filter(d => { try { return App.Robot.create(d).n === 6; } catch (e) { return false; } }));
    const def = S.robots.find(d => d.id === S.robotId) || S.robots.find(d => d.id === ls.get('cell.robot')) || S.robots[0];
    try {
      viewer = new App.Viewer($('#wsView'));
      viewer.ref = true; viewer.disp.labels = false; viewer.edit = tools3d;
      const lb = viewer.dd.querySelector('[data-k=labels]'); if (lb) lb.closest('label').remove();
      viewer.nav.querySelector('[data-tool=select]').title = 'Select and move objects';
    } catch (e) { $('#wsView').innerHTML = `<p style="padding:30px">The 3D view cannot start: ${esc(e.message)} Turn on hardware acceleration. The numbers on the right still work.</p>`; }
    S.base = JSON.stringify(S.cell);
    setRobot(def, null);

    if (S.mode === 'own') {
      const r = S.id ? await App.Cells.get(S.id).catch(() => null) : null;
      if (r) reset(r.cell);
      else { S.mode = 'new'; App.toast('This workstation no longer exists. A new one was started.', 'warn', 7000); }
    }
    if (S.mode === 'new') { S.id = null; S.autoName = await App.Cells.uniqueName('My workstation'); reset(Object.assign(Cell.empty(), { name: S.autoName })); }
    if (S.mode !== 'sim') { S.loaded = true; restoreDraft(); }
    changed(); if (viewer) viewer.home(false);
    if (S.mode === 'new' && !S.draftAt && eng()) startFrom();

    if (S.mode === 'sim') {
      App.Cells.ask();
      const tickSim = () => { if (S.mode !== 'sim') return; App.Cells.ask(); watch(); loadSim(); };
      setTimeout(tickSim, 300); setInterval(tickSim, 1000); setTimeout(() => { if (!S.loaded && S.simState !== 'ok') draftOnly(); }, 5000);
      window.addEventListener('focus', () => { S.misses = 0; App.Cells.ask(); });
    }
    App.on('cells', async m => {
      if (S.mode !== 'own' || !m.remote || m.id !== S.id) return;
      if (m.kind === 'remove') { S.mode = 'new'; S.id = null; S.base = ''; propKey = ''; App.toast('This workstation was deleted in another window. Your work is kept here and can be saved again.', 'warn', 8000); paint(); return; }
      const r = await App.Cells.get(S.id).catch(() => null);
      if (!r) return;
      if (!dirty()) { reset(r.cell); changed(); } else if (r.name !== S.cell.name) { const b = JSON.parse(S.base); b.name = r.name; S.base = JSON.stringify(b); S.cell.name = r.name; changed(); }
    });
    window.addEventListener('pagehide', saveDraft);
    window.addEventListener('beforeunload', e => { flush(); saveDraft(); if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
    const frame = () => { requestAnimationFrame(frame); if (viewer) viewer.render(); };
    requestAnimationFrame(frame);
  }
  App.Workstation = { state: S, get viewer() { return viewer; } };
  start().catch(e => { console.error(e); App.toast('Start-up error: ' + e.message, 'error', 10000); });
})();
