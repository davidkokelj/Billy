// Separate workstation window (workstation.html): simple modelling of the objects around the robot.
// Modes: ?mode=new | own&id= | sim&id=   and &robot= for the robot that is shown as a reference.
'use strict';
(function () {
  const { $, $$, esc, fmt, V, M, D, clamp } = App, ls = App.Store.ls, Cell = App.Cell, Auth = App.Auth;
  const NAME = 'ArmCtrl Workstation', ANGLE = { 1: 1, 10: 5, 50: 15 }; // turning step for each grid step
  const AXC = ['#C62828', '#2E7D32', '#1565C0'], AXN = ['X', 'Y', 'Z'];
  const clone = o => JSON.parse(JSON.stringify(o)), eng = () => Auth.isEng();
  const link = App.Link.connect();
  const url = new URLSearchParams(location.search);
  const S = {
    mode: ['own', 'sim'].includes(url.get('mode')) ? url.get('mode') : 'new', id: url.get('id'), robotId: url.get('robot'),
    robots: [], rb: null, hulls: [], tool: null, lengths: null,
    cell: Cell.empty(), base: '', sel: null, undo: [], redo: [], lastKey: null, lastAt: 0, clip: null, dragNo: 0,
    snap: [1, 10, 50].includes(ls.get('cell.snap')) ? ls.get('cell.snap') : 10,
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
    frame: '<path d="M7 17V5M7 5L5 7.5M7 5L9 7.5M7 17H19M19 17L16.5 15M19 17L16.5 19M7 17L12 12"/>', warn: '<path d="M12 4L21 19.5H3ZM12 10V14.5M12 17V17.3"/>',
  };
  const ic = n => (ICON[n] ? svg(ICON[n]) : App.icon(n));

  // ---------- selection and model ----------
  const obj = (id, c = S.cell) => c.objects.find(o => o.id === id);
  const frm = (n, c = S.cell) => c.frames.find(f => f.n === n);
  const cur = (c = S.cell) => (!S.sel ? null : S.sel.k === 'o' ? obj(S.sel.id, c) : frm(S.sel.id, c)) || null;
  const isObj = () => !!S.sel && S.sel.k === 'o';
  const dirty = () => JSON.stringify(S.cell) !== S.base;
  function select(k, id) { if (k === 'o') S.lastObj = id; S.sel = k ? { k, id } : null; S.lastKey = null; paint(); }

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
      if (type === 'frame') {
        const f = frameNew(c); if (!f) return NO_FRAME;
        const o = isObj() && obj(S.sel.id, c);
        if (o) placeFrame(f, o, 0, 0, 'top'); else { f.p = [snap(S.rb.reach * 600, 10), 0, 0]; f.r = [0, 0, 0]; }
        sel = { k: 'f', id: f.n };
        return null;
      }
      const o = Cell.newObject(type === 'part' ? 'box' : type, c);
      if (type === 'part') Object.assign(o, { part: true, mass: 0.2, size: [50, 50, 50], name: freeName('Part', c), color: '#D98E04' });
      c.objects.push(o);
      place(o, c);
      sel = { k: 'o', id: o.id };
      return null;
    });
    if (say(e) && sel) select(sel.k, sel.id);
  }
  // point of the object box: i, j = 0 (−), 1 (middle), 2 (+) along its own X and Y
  function placeFrame(f, o, i, j, level) {
    const b = Cell.bounds(o), at = (k, n) => b.mn[k] + (b.mx[k] - b.mn[k]) * n / 2;
    const T = Cell.pose(o), F = Cell.fromT({ R: T.R, t: App.Tf.apply(T, [at(0, i), at(1, j), level === 'bottom' ? b.mn[2] : b.mx[2]]) });
    f.p = F.p; f.r = F.r;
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
    viewer.setWorld(App.Cells.view(S.cell, S.tool));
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
  // drag: kind 'x' | 'y' | 'z' | 'rz' | 'move'
  function dragger(kind, x, y) {
    const o0 = clone(cur()), O = centre(o0), key = 'drag' + (++S.dragNo), r0 = viewer.ray(x, y), ax = { x: 0, y: 1, z: 2 }[kind];
    const lim = 20 * viewer.size, set = f => change(c => { const o = cur(c); if (o) f(o); }, key);
    const h0 = kind === 'rz' ? onPlane(r0, O[2]) : ax != null ? onAxis(r0, O, [0, 1, 2].map(i => (i === ax ? 1 : 0))) : onPlane(r0, O[2]);
    // seen from the side the floor plane is a line: move sideways only
    const flat = kind === 'move' && Math.abs(r0.d[2]) < 0.12, right = viewer.camera(viewer.W, viewer.H).right, s0 = flat ? onAxis(r0, O, right) : 0;
    return {
      move(px, py, e) {
        const r = viewer.ray(px, py), st = e && e.shiftKey ? 1 : S.snap;
        if (ax != null) {
          const a = [0, 1, 2].map(i => (i === ax ? 1 : 0)), s = onAxis(r, O, a);
          if (s != null && h0 != null && Math.abs(s) < lim) set(o => { o.p[ax] = snap(o0.p[ax] + (s - h0) * 1000, st); });
        } else if (kind === 'rz') {
          const h = onPlane(r, O[2]); if (!h || !h0) return;
          const d = (Math.atan2(h[1] - O[1], h[0] - O[0]) - Math.atan2(h0[1] - O[1], h0[0] - O[0])) / D;
          set(o => { o.r[2] = normDeg(snap(o0.r[2] + d, e && e.shiftKey ? 1 : ANGLE[S.snap])); });
        } else {
          let d = null;
          if (flat) { const s = onAxis(r, O, right); d = s == null || s0 == null ? null : V.mul(right, s - s0); }
          else { const h = onPlane(r, O[2]); d = h && h0 ? V.sub(h, h0) : null; }
          if (d && V.len(d) < lim) set(o => { for (let i = 0; i < 2; i++) o.p[i] = snap(o0.p[i] + d[i] * 1000, st); });
        }
      },
      up() { S.lastKey = null; },
    };
  }
  const tools3d = {
    down(e, x, y) {
      const h = e.target.closest && e.target.closest('[data-h]'), f = e.target.closest && e.target.closest('[data-f]');
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // takes over a value that is being typed
      if (h && cur()) return dragger(h.dataset.h, x, y);
      const hit = f ? null : viewer.pickItem(x, y), none = { move() {}, up() {} };
      if (f) select('f', +f.dataset.f); else if (hit && hit.kind === 'item') { if (!isObj() || S.sel.id !== hit.id) select('o', hit.id); }
      else return { orbit: true, move() {}, up(moved) { if (!moved) select(null); } };
      return eng() ? dragger('move', x, y) : none;
    },
    overlay(k) {
      let s = '';
      if (viewer.disp.frames) S.cell.frames.forEach(f => { const p = k.project(Cell.toT(f.p, f.r).t); if (p) s += `<circle data-f="${f.n}" cx="${p[0]}" cy="${p[1]}" r="9" fill="transparent" style="cursor:pointer"><title>${esc(`UF${f.n} ${f.name}`)}</title></circle>`; });
      const o = cur(); if (!o || !eng()) return s;
      const O = centre(o), c = k.project(O); if (!c) return s;
      const u = viewer.pxAt(k, O), q = p => p[0].toFixed(1) + ' ' + p[1].toFixed(1);
      let d = '';
      for (let i = 0; i <= 60; i++) { const a = i / 60 * 2 * Math.PI, p = k.project(V.add(O, [96 * u * Math.cos(a), 96 * u * Math.sin(a), 0])); if (!p) { d = ''; break; } d += (i ? 'L' : 'M') + q(p); }
      if (d) s += `<g data-h="rz"><title>Turn about Z</title><path class="hit" d="${d}"/><path class="ln" d="${d}" fill="none" stroke="#1565C0" stroke-width="2" stroke-dasharray="7 4" pointer-events="none"/></g>`;
      [0, 1, 2].forEach(i => {
        const e = [0, 0, 0]; e[i] = 1;
        const a = k.project(V.add(O, V.mul(e, 12 * u))), b = k.project(V.add(O, V.mul(e, 72 * u))); if (!a || !b) return;
        const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 12) return; // points at the viewer
        const n = [dx / l, dy / l], tip = [b[0] + n[0] * 12, b[1] + n[1] * 12];
        s += `<g data-h="${'xyz'[i]}"><title>Move along ${AXN[i]}</title><path class="hit" d="M${q(a)}L${q(tip)}"/><path class="ln" d="M${q(a)}L${q(b)}" stroke="${AXC[i]}" stroke-width="3" pointer-events="none"/>
          <path d="M${q(tip)}L${q([b[0] - n[1] * 6, b[1] + n[0] * 6])}L${q([b[0] + n[1] * 6, b[1] - n[0] * 6])}Z" fill="${AXC[i]}" pointer-events="none"/>
          <text x="${tip[0] + n[0] * 9}" y="${tip[1] + n[1] * 9 + 4}" text-anchor="middle" font-size="12" font-weight="700" font-family="Consolas,monospace" fill="${AXC[i]}" stroke="#fff" stroke-width="3" paint-order="stroke" pointer-events="none">${AXN[i]}</text></g>`;
      });
      return s;
    },
  };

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
      + `<span class="sep"></span><span class="lbl">Grid [mm]</span><div class="seg" role="group" aria-label="Snap to grid">${[1, 10, 50].map(n => `<button type="button" data-snap="${n}" title="Snap to a ${n} mm grid, turn in steps of ${ANGLE[n]}°">${n}</button>`).join('')}</div>
      <span class="sep"></span><span class="lbl tx">View</span><div class="seg" role="group" aria-label="View">${[['iso', '3D'], ['top', 'Top'], ['front', 'Front'], ['right', 'Right']].map(([k, l]) => `<button type="button" data-view="${k}" title="${k === 'iso' ? 'Home view' : l + ' view'}">${l}</button>`).join('')}</div>
      <span class="spacer"></span><button type="button" id="wsSave"></button><button type="button" id="wsApply" hidden>Apply to simulation</button>`;
    $('#wsBar').addEventListener('click', e => {
      const t = e.target.closest('button'); if (!t || t.disabled) return;
      if (t.dataset.b) BAR[t.dataset.b].act();
      else if (t.dataset.snap) { S.snap = +t.dataset.snap; ls.set('cell.snap', S.snap); paintBar(); }
      else if (t.dataset.view && viewer) viewer.view(t.dataset.view);
    });
    $('#wsSave').addEventListener('click', () => run(save));
    $('#wsApply').addEventListener('click', () => run(applySim));
  }
  function paintBar() {
    const e = eng(), ready = S.mode !== 'sim' || S.loaded;
    $$('[data-b]').forEach(b => { const x = BAR[b.dataset.b], ok = !x.on || !!x.on(); b.disabled = !e || !ready || !ok; b.title = !e ? LOCK : !ready ? 'The workstation is not loaded yet' : ok ? x.tip : x.no; });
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
    const T = Cell.TYPES, items = Object.keys(T).map(k => [k, T[k].label]).concat([['part', 'Movable part'], ['frame', 'User frame']]);
    $('#wsAdd').innerHTML = items.map(([k, l]) => `<button type="button" data-add="${k}">${ic(k)}<span>${esc(l)}</span></button>`).join('');
    $('#wsAdd').addEventListener('click', e => { const b = e.target.closest('[data-add]'); if (b && !b.disabled) add(b.dataset.add); });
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
    $$('[data-add]').forEach(b => { b.disabled = !e || !ready; b.title = !e ? LOCK : b.dataset.add === 'part' ? 'Workpiece that the gripper can carry' : b.dataset.add === 'frame' ? 'Coordinate frame for programs and moving' : `Add: ${b.textContent}`; });
  }

  // ---------- properties ----------
  // number fields: get/set on the object; step: arrow keys in the field
  function fields(o) {
    const F = {}, num = (id, get, set, stp) => { F[id] = { get, set, stp }; };
    [0, 1, 2].forEach(i => { num('p' + i, x => x.p[i], (x, v) => { x.p[i] = v; }, () => S.snap); num('r' + i, x => x.r[i], (x, v) => { x.r[i] = v; }, () => ANGLE[S.snap]); });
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
        <div class="ws-help">Add an object, then drag it. Select it to change its size, position and colour.
        <table><tbody>${[['Drag object', 'Move on its height'], ['Coloured arrows', 'Move along X, Y or Z'], ['Dashed circle', 'Turn about Z'], ['Drag empty space', 'Turn the view'], ['Middle drag, wheel', 'Pan, zoom'], ['Arrow keys', 'Move one grid step, Shift: ten steps'], ['Page Up / Down', 'Move up or down'], ['Ctrl+C, V, D', 'Copy, paste, duplicate'], ['Ctrl+Z, Y', 'Undo, redo']].map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody></table></div>`;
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
      h += `<div class="ws-grp"><b>Place at an object</b><div class="ws-row"><label for="wsPO">Object</label><select id="wsPO"></select></div>
        <div class="ws-row"><label for="wsPL">Height</label><select id="wsPL"><option value="top">Top</option><option value="bottom">Bottom</option></select></div>
        <div class="ws-place"><div class="ws-pts" id="wsPts" role="group" aria-label="Point of the object, seen from above">${[2, 1, 0].map(i => [2, 1, 0].map(j => { const nm = i === 1 && j === 1 ? 'Centre' : i !== 1 && j !== 1 ? `Corner ${'− +'[i]}X ${'− +'[j]}Y` : `Edge middle ${i !== 1 ? '− +'[i] + 'X' : '− +'[j] + 'Y'}`; return `<button type="button" data-pt="${i},${j}" title="${nm}" aria-label="${nm}"></button>`; }).join('')).join('')}</div>
        <span class="hint">Corner, edge or centre seen from above. X of the object points up in this picture, Y to the left.</span></div></div>`;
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
    } else {
      const s = $('#wsPO'), v = s.value; s.innerHTML = S.cell.objects.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('') || '<option value="">No objects</option>';
      if (obj(v || S.lastObj)) s.value = v || S.lastObj;
      $$('#wsPts button').forEach(b => { b.disabled = !S.cell.objects.length; });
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
      const b = e.target.closest('[data-pt]'); if (!b || b.disabled) return;
      const [i, j] = b.dataset.pt.split(',').map(Number), id = $('#wsPO').value, lv = $('#wsPL').value;
      propErr(change(c => { const o = obj(id, c); if (!o) return 'Select an object.'; placeFrame(cur(c), o, i, j, lv); return null; }));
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
    paintBar(); paintList(); paintProps(); paintStat(); paintNotes();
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
    const act = ctrl ? { z: e.shiftKey ? redo : undo, y: redo, c: copy, v: () => { if (S.clip) paste(S.clip.o, S.clip.k); }, d: duplicate, b: drop }[k]
      : { delete: remove, backspace: remove, escape: () => select(null), arrowleft: () => nudge([-1, 0, 0], e.shiftKey), arrowright: () => nudge([1, 0, 0], e.shiftKey), arrowup: () => nudge([0, 1, 0], e.shiftKey), arrowdown: () => nudge([0, -1, 0], e.shiftKey), pageup: () => nudge([0, 0, 1], e.shiftKey), pagedown: () => nudge([0, 0, -1], e.shiftKey) }[k];
    if (act) { e.preventDefault(); act(); }
  }

  // ---------- start ----------
  async function start() {
    buildBar(); buildAdd(); bindProps();
    $('#wsUser').addEventListener('click', () => { if (eng()) Auth.logout(); else Auth.requireEng(); });
    const user = () => { $('#wsUser').textContent = eng() ? 'Engineer – log out' : 'Operator – log in'; $('#wsUser').title = eng() ? 'Log out to the operator level' : 'Log in as engineer to edit the workstation'; };
    user(); App.on('user', () => { user(); paint(); });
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
