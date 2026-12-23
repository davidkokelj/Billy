// Demo programs: made for the present robot and workstation. Positions are calculated from the objects and frames,
// then the complete program is tried without time; sizes and turns are changed until it runs without a problem.
'use strict';
(function () {
  const { V, M, R2D, D, clamp } = App, Tf = App.Tf;
  const LIST = [
    { id: 'pick', name: 'Pick and place', text: 'Takes the parts from the table and puts them into the bin. Shows CALL, TOOL, HAND and IMOV.', cell: 'pick', tools: ['gripper'] },
    { id: 'pallet', name: 'Palletizing', text: 'Stacks the boxes of the conveyor in rows on the pallet. Shows counters, JUMP IF and SHIFT in a user frame.', cell: 'pallet', tools: ['gripper'] },
    { id: 'weld', name: 'Welding', text: 'Welds a straight seam and a weaving seam along the user frame. Shows ARCON, ARCOF and loops.', cell: 'weld', tools: ['torch'] },
    { id: 'shapes', name: 'Shapes', text: 'Draws turned squares and a coil of circles in the air. Shows loops with IMOV, and MOVC with SHIFT.', cell: 'empty', tools: [] },
    { id: 'tools', name: 'Tool change', text: 'Turns the arm about the tool centre point of every tool. Shows TOOL and FRAME TOOL.', cell: 'empty', tools: ['gripper', 'torch'] },
  ];
  const r3 = x => { const v = Math.round(x * 1000) / 1000; return v === 0 ? 0 : v; };
  const mm = x => (Math.round(x * 10) / 10).toFixed(1).replace(/^-0\.0$/, '0.0');
  const text = lines => lines.join('\n') + '\n';

  // ---------- working copy of the simulation: start pose, all parts at their start, all tools with their centre point ----------
  function bench(sim) {
    const home = Array.from(sim.rb.home, (x, k) => r3(clamp(x * R2D, sim.cfg[k].minDeg, sim.cfg[k].maxDeg)));
    const make = real => { // real: every tool with its true tip; else only the tools that have no centre point yet
      const pl = sim.planner(home.slice()), w = pl.world;
      w.reset(); w.setTools(w.tools.map(t => (real || !t.set ? Object.assign({}, t, { tcp: App.Tools.tip(t), set: true }) : t)));
      if (real) w.setTool(0);
      w.settle();
      return pl;
    };
    const robot = String(sim.rb.name).replace(/[\r\n]+/g, ' ');
    return { sim, home, make, robot, pl: make(true), round: q => q.map(r3) };
  }
  // number of the first tool of a type
  function toolNo(b, type) {
    const i = b.pl.world.tools.findIndex(t => t.type === type);
    if (i < 0) throw new Error(`This demo needs a ${type === 'torch' ? 'welding torch' : 'gripper'}. Add one to the tools first.`);
    return i + 1;
  }
  const HOME = b => ({ name: 'HOME', src: text(["' HOME: moves all axes to the home position", 'MOVJ P001 VJ=30.00', 'END']), pos: { P001: b.home.slice() } });

  // Tries the variants one after the other until the program runs to its end without a problem.
  // variant() → { main, subs } or null when a position can't be reached
  async function first(b, list, variant) {
    let why = 'the robot can\'t reach the positions';
    const alive = () => App.state == null || App.state.sim == null || App.state.sim === b.sim;
    for (const v of list) {
      const d = variant(v);
      if (!d) continue;
      const add = (p, i) => Object.assign({ id: 'demo' + i, robotId: b.sim.rb.id }, p), r = await App.Program.simulate(b.make(false), add(d.main, 0), d.subs.map((p, i) => add(p, i + 1)), { max: 1, alive });
      if (!r.problems.length && r.end === 'end') return d;
      if (r.problems[0]) why = `${r.problems[0].prog}, line ${r.problems[0].line + 1}: ${r.problems[0].msg}`;
    }
    throw new Error(`This demo doesn't fit this robot and workstation (${why}).`);
  }
  const product = (...a) => a.reduce((o, l) => o.flatMap(x => l.map(y => x.concat([y]))), [[]]);

  // ---------- positions ----------
  // gripper above a point [m], pointing down, fingers along the sides of a box; q or null
  function above(b, p, turns, near) { return App.Program.solve(b.pl, { p, R: null }, near || b.home, { turns, free: true }); }
  // the same tool orientation, moved by d [m]
  function by(b, q, d) { return q && App.Program.moved(b.pl, q, d, q); }
  const DROP = 40; // the gripper goes down by this to open just above the bin [mm]
  const QUARTER = [0, 1, 2, 3].map(i => i * Math.PI / 2);
  const yaw = T => Math.atan2(T.R[3], T.R[0]);
  const centre = it => Tf.apply(it.T, it.centre);
  // approach heights above the middle of a part [mm], the best one first: the fingers must pass over the neighbours
  const heights = z => [1.8, 1.4, 2.4, 1].map(f => Math.round((z * f + 10) / 5) * 5);
  const wide = (b, it) => { const s = App.Tools.TYPES.gripper.stroke; if (Math.min(it.o.size[0], it.o.size[1]) > s - 4) throw new Error(`${it.name} is too wide for the gripper (opening ${s} mm).`); };
  const TURNS = [[0, 1, 2, 3], [0], [1], [2], [3]]; // which quarter turns of the gripper may be used

  // ---------- pick and place ----------
  async function pick(b) {
    const n = toolNo(b, 'gripper'), w = b.pl.world, parts = w.items.filter(i => i.part), bin = w.items.find(i => i.type === 'bin');
    if (!parts.length || !bin) throw new Error('This demo needs movable parts and a bin in the workstation.');
    parts.forEach(it => wide(b, it)); b.pl.setTool(n);
    const B = bin.o.size, side = B[1] >= B[0] ? 1 : 0, step = Math.min(60, (B[side] - 50) / Math.max(1, parts.length)); // the parts lie side by side in the bin
    const list = product(heights(Math.max(...parts.map(i => i.o.size[2]))), TURNS, TURNS);
    return first(b, list, ([up, tp, tb]) => {
      const pos = {}, q = [];
      const P = i => 'P' + String(i).padStart(3, '0');
      for (let i = 0; i < parts.length; i++) {
        const it = parts[i], c = centre(it), a = above(b, V.add(c, [0, 0, up / 1000]), tp.map(k => QUARTER[k] + yaw(it.T)), q[0]);
        if (!a) return null;
        const o = [0, 0, (B[2] + it.o.size[2] / 2 + 15 + DROP) / 1000]; o[side] = (i - (parts.length - 1) / 2) * step / 1000;
        const z = above(b, Tf.apply(bin.T, o), tb.map(k => QUARTER[k] + yaw(bin.T)), q[1] || a);
        if (!z) return null;
        if (!i) q.push(a, z);
        pos[P(i + 1)] = b.round(a); pos[P(i + 11)] = b.round(z);
      }
      const src = ["' Pick and place: puts the parts from the table into the bin", `' Robot: ${b.robot}`, "' Called programs: HOME, PICK PART, PLACE PART", 'CALL HOME', "' gripper", `TOOL ${n}`, 'HAND OPEN'];
      parts.forEach((it, i) => src.push(`' --- ${it.name.replace(/\s+/g, ' ')}: above the part, take it, above the bin, drop it`, `MOVJ ${P(i + 1)} VJ=50.00`, 'CALL PICK PART', `MOVJ ${P(i + 11)} VJ=50.00`, 'CALL PLACE PART'));
      src.push('CALL HOME', 'MSG All parts are in the bin', 'END');
      return { main: { name: 'PICK AND PLACE', src: text(src), pos }, subs: [HOME(b),
        { name: 'PICK PART', src: text(["' PICK PART: takes the part below the gripper", `' Start: the tool centre point is ${up} mm above the middle of the part`, 'FRAME BASE',
          `IMOV Z=${mm(-up)} V=150.0`, 'HAND CLOSE', `IMOV Z=${mm(up)} V=250.0`, 'END']), pos: {} },
        { name: 'PLACE PART', src: text(["' PLACE PART: lets the part fall into the bin", 'FRAME BASE', `IMOV Z=${mm(-DROP)} V=200.0`, 'HAND OPEN', `IMOV Z=${mm(DROP)} V=300.0`, 'END']), pos: {} }] };
    });
  }

  // ---------- palletizing ----------
  async function pallet(b) {
    const n = toolNo(b, 'gripper'), w = b.pl.world, belt = w.items.find(i => i.type === 'conveyor'), goal = w.items.find(i => i.type === 'pallet'), F = w.frame('UF1');
    if (!belt || !goal) throw new Error('This demo needs a conveyor and a pallet in the workstation.');
    if (!F) throw new Error('This demo needs the user frame UF1 at a corner of the pallet.');
    const u = [belt.T.R[0], belt.T.R[3], belt.T.R[6]], boxes = w.items.filter(i => i.part && i.on === belt).sort((x, y) => V.dot(y.T.t, u) - V.dot(x.T.t, u)).slice(0, 4);
    if (!boxes.length) throw new Error('This demo needs boxes on the conveyor.');
    wide(b, boxes[0]); b.pl.setTool(n);
    const S = boxes[0].o.size, side = Math.max(S[0], S[1]), open = (App.Tools.TYPES.gripper.stroke - side) / 2 + 20, gap = clamp(Math.min(goal.o.size[0], goal.o.size[1]) / 2 - side, 2, open), pitch = Math.round(side + gap);
    // places in UF1: the pattern lies in the middle of the pallet
    const mid = Tf.apply(goal.T, [0, 0, goal.o.size[2] / 1000]), x = [F.R[0], F.R[3], F.R[6]], y = [F.R[1], F.R[4], F.R[7]], half = pitch / 2000;
    const place = V.add(V.add(V.add(mid, V.mul(x, -half)), V.mul(y, -half)), [0, 0, S[2] / 2000 + 0.001]); // 1 mm above the pallet
    const across = Math.atan2(u[0], -u[1]); // the fingers open across the belt, so that the next box doesn't touch them
    return first(b, product(heights(S[2]), [[0, 2], [0], [2]], TURNS), ([up, tp, tb]) => {
      const lift = [0, 0, up / 1000], a = above(b, V.add(centre(boxes[0]), lift), tp.map(k => QUARTER[k] + across));
      const c = a && above(b, V.add(place, lift), tb.map(k => QUARTER[k] + Math.atan2(x[1], x[0])), a), low = c && by(b, c, V.mul(lift, -1));
      if (!low) return null;
      const few = boxes.length < 4;
      return { main: { name: 'PALLETIZING', src: text(["' Palletizing: stacks the boxes of the conveyor on the pallet, two rows of two", `' Robot: ${b.robot}`, "' Called programs: HOME, PICK BOX, PLACE BOX",
        "' B001 = place in the row (0, 1), B002 = row (0, 1)", ...(few ? ["' B003 = number of boxes"] : []), 'CALL HOME', "' gripper", `TOOL ${n}`, 'HAND OPEN', 'SET B001 0', 'SET B002 0', ...(few ? ['SET B003 0'] : []),
        '*NEXT', 'CALL PICK BOX', 'CALL PLACE BOX', ...(few ? ['INC B003', `JUMP *READY IF B003=${boxes.length}`] : []), "' next place in the row", 'INC B001', 'JUMP *NEXT IF B001<2', "' next row", 'SET B001 0', 'INC B002', 'JUMP *NEXT IF B002<2',
        ...(few ? ['*READY'] : []), 'CALL HOME', 'MSG The pallet is ready', 'END']), pos: {} }, subs: [HOME(b),
        { name: 'PICK BOX', src: text(["' PICK BOX: takes the first box from the end of the conveyor", "' P001 = above the first box", 'SHIFT OFF', 'FRAME BASE', 'MOVJ P001 VJ=50.00', "' the next box may still be on its way", 'TIMER T=1.00',
          `IMOV Z=${mm(-up)} V=150.0`, 'HAND CLOSE', `IMOV Z=${mm(up)} V=250.0`, 'END']), pos: { P001: b.round(a) } },
        { name: 'PLACE BOX', src: text(["' PLACE BOX: puts the box on its place on the pallet", "' P001 = above the first place, P002 = first place", `' The other places are ${pitch} mm further in X and Y of the user frame UF1`, 'FRAME UF1', 'SHIFT OFF',
          'JUMP *ROW IF B001=0', `SHIFT X=${mm(pitch)}`, '*ROW', 'JUMP *GO IF B002=0', `SHIFT Y=${mm(pitch)}`, '*GO', 'MOVJ P001 VJ=50.00', 'MOVL P002 V=120.0', 'HAND OPEN', 'MOVL P001 V=250.0', 'SHIFT OFF', 'END']), pos: { P001: b.round(c), P002: b.round(low) } }] };
    });
  }

  // ---------- welding ----------
  async function weld(b) {
    const n = toolNo(b, 'torch'), w = b.pl.world, it = w.items.find(i => i.type === 'weldment'), F = w.frame('UF1');
    if (!it) throw new Error('This demo needs a weldment in the workstation.');
    if (!F) throw new Error('This demo needs the user frame UF1 at the start of the seam, X along the seam.');
    b.pl.setTool(n);
    const x = [F.R[0], F.R[3], F.R[6]], along = V.dot([it.T.R[0], it.T.R[3], it.T.R[6]], x);
    if (Math.abs(along) < 0.99) throw new Error('The X axis of the user frame UF1 must run along the seam.');
    // the seam starts at the frame and stays 10 mm away from both ends of the plates
    const mid = V.dot(V.sub(it.T.t, F.t), x) * 1000, margin = Math.max(0, mid - it.o.size[0] / 2 + 10), L = Math.floor((mid + it.o.size[0] / 2 - 10 - margin) / 10) * 10;
    if (L < 20) throw new Error('The seam is too short for this demo.');
    // the torch points along the middle between both plates
    const back = V.nrm(V.add([it.T.R[1], it.T.R[4], it.T.R[7]], [it.T.R[2], it.T.R[5], it.T.R[8]])), z = V.mul(back, -1), y0 = V.nrm(V.cross(z, x)), x0 = V.cross(y0, z);
    const at = (d, h) => V.add(V.add(F.t, V.mul(x, d / 1000)), V.mul(back, h / 1000));
    const N = 24, turns = [];
    for (let i = 0; i < N; i++) { // orientations that reach both ends without collision, the nearest first
      const a = i / N * 2 * Math.PI, cx = V.add(V.mul(x0, Math.cos(a)), V.mul(y0, Math.sin(a))), cy = V.cross(z, cx), R = [cx[0], cy[0], z[0], cx[1], cy[1], z[1], cx[2], cy[2], z[2]];
      const q = App.Program.solve(b.pl, { p: at(margin, 60), R }, b.home, { free: true }), e = q && by(b, q, V.mul(x, L / 1000));
      if (e) turns.push({ q, cost: q.reduce((s, v, k) => s + Math.abs(v - b.home[k]) * (k < 3 ? 2 : 1), 0) });
      if (i % 4 === 3) await App.Program.breathe();
    }
    turns.sort((p, q) => p.cost - q.cost);
    const W = 4, pitch = 10, loops = L / pitch; // weaving: 4 mm wide, 10 mm per wave
    return first(b, product([2, 4], turns), ([gap, t]) => {
      const down = by(b, t.q, V.mul(back, (gap - 60) / 1000));
      if (!down) return null;
      const up = V.mul([V.dot(back, x), V.dot(back, [F.R[1], F.R[4], F.R[7]]), V.dot(back, [F.R[2], F.R[5], F.R[8]])], 1), words = (d, s) => ['X', 'Y', 'Z'].map((k, i) => [k, d[i] * s]).filter(([, v]) => Math.abs(v) >= 0.05).map(([k, v]) => `${k}=${mm(v)}`).join(' ');
      return { main: { name: 'WELDING', src: text(["' Welding: a straight seam and a weaving seam on top of it", `' Robot: ${b.robot}`, "' Called programs: HOME, WEAVE", "' P001 = above the start of the seam, P002 = start of the seam",
        'CALL HOME', "' welding torch", `TOOL ${n}`, "' the X axis of the user frame UF1 runs along the seam", 'FRAME UF1', 'MOVJ P001 VJ=40.00', 'MOVL P002 V=80.0',
        "' --- first layer: straight along the seam", 'ARCON', 'TIMER T=0.30', `IMOV X=${mm(L)} V=20.0`, 'TIMER T=0.20', 'ARCOF', 'MSG The first layer is finished',
        "' --- second layer: a little higher and back in waves", `IMOV ${words(up, 4)} V=20.0`, `SET B001 ${loops}`, 'CALL WEAVE', 'MSG The second layer is finished',
        `IMOV ${words(up, 56)} V=150.0`, 'CALL HOME', 'END']), pos: { P001: b.round(t.q), P002: b.round(down) } }, subs: [HOME(b),
        { name: 'WEAVE', src: text(["' WEAVE: welds backwards along X of the selected frame in waves", "' B001 = number of waves that are left", `' one wave is ${pitch} mm long and ${W} mm wide`, 'ARCON', '*WAVE',
          `IMOV X=${mm(-pitch / 4)} Y=${mm(W / 2)} V=25.0`, `IMOV X=${mm(-pitch / 2)} Y=${mm(-W)} V=25.0`, `IMOV X=${mm(-pitch / 4)} Y=${mm(W / 2)} V=25.0`, 'DEC B001', 'JUMP *WAVE IF B001>0', 'ARCOF', 'END']), pos: {} }] };
    });
  }

  // ---------- shapes ----------
  // a good place in front of the robot for free motions: the tool points down
  function spots(b, f, z) { return f.flatMap(a => z.map(h => [b.sim.rb.reach * a, 0, b.sim.rb.reach * h])); }
  async function shapes(b) {
    const L = b.sim.rb.reach * 1000;
    return first(b, product([0.12, 0.09, 0.06], spots(b, [0.6, 0.5, 0.7], [0.45, 0.35, 0.55, 0.25])), ([f, p]) => {
      const a = Math.round(L * f / 10) * 10, r = a / 1000, q = above(b, p);
      const ring = q && [[r, 0], [0, r], [-r, 0], [0, -r]].map(([x, y]) => by(b, q, [x, y, 0]));
      if (!ring || ring.some(x => !x)) return null;
      const dz = Math.max(5, Math.round(a / 8));
      return { main: { name: 'SHAPES', src: text(["' Shapes: draws in the air with the bare flange", `' Robot: ${b.robot}`, "' Called programs: HOME, SQUARE, COIL", "' Switch on the path in the view to see the drawing",
        'CALL HOME', "' no tool", 'TOOL 0', "' --- star: eight squares, each one turned by 45 degrees", 'MOVJ P001 VJ=40.00', 'SET B001 0', 'FRAME TOOL', '*STAR', 'CALL SQUARE', 'IMOV RZ=45.0 V=90.0', 'INC B001', 'JUMP *STAR IF B001<4',
        "' turn back, then the other four", 'IMOV RZ=-360.0 V=150.0', '*STAR2', 'CALL SQUARE', 'IMOV RZ=45.0 V=90.0', 'INC B001', 'JUMP *STAR2 IF B001<8', "' --- coil of circles", 'CALL COIL', 'CALL HOME', 'MSG The drawing is finished', 'END']), pos: { P001: b.round(q) } }, subs: [HOME(b),
        { name: 'SQUARE', src: text([`' SQUARE: a square with sides of ${a} mm in the selected frame`, `IMOV X=${mm(a)} V=200.0`, `IMOV Y=${mm(a)} V=200.0`, `IMOV X=${mm(-a)} V=200.0`, `IMOV Y=${mm(-a)} V=200.0`, 'END']), pos: {} },
        { name: 'COIL', src: text([`' COIL: four circles, each one ${dz} mm higher`, "' P001 to P004 = points of the circle", 'FRAME BASE', 'SHIFT OFF', 'SET B002 0', '*CIRCLE',
          "' full circle: start, middle, end, middle, end", 'MOVC P001 V=200.0', 'MOVC P002 V=200.0', 'MOVC P003 V=200.0', 'MOVC P004 V=200.0', 'MOVC P001 V=200.0', `SHIFT Z=${mm(dz)}`, 'INC B002', 'JUMP *CIRCLE IF B002<4', 'SHIFT OFF', 'END']),
        pos: { P001: b.round(ring[0]), P002: b.round(ring[1]), P003: b.round(ring[2]), P004: b.round(ring[3]) } }] };
    });
  }

  // ---------- tool change ----------
  async function tools(b) {
    const T = b.pl.world.tools;
    if (!T.length) throw new Error('This demo needs at least one tool.');
    const use = [0].concat(T.map((_, i) => i + 1).slice(0, 3)), name = i => (i ? T[i - 1].name.replace(/\s+/g, ' ') : 'bare flange');
    return first(b, product([20, 15, 10], spots(b, [0.55, 0.65, 0.45], [0.65, 0.55, 0.75])), ([a, p]) => {
      const q = above(b, p); // with the bare flange
      if (!q) return null;
      const src = ["' Tool change: the same motion with different tool centre points (TCP)", `' Robot: ${b.robot}`, "' Called programs: HOME, TURN TCP", "' Watch the point about which the arm turns", 'TOOL 0', 'CALL HOME', 'MOVJ P001 VJ=40.00'];
      use.forEach(i => src.push(i ? `' --- tool ${i}: the tip stays in place, the flange swings around it` : "' --- tool 0: the middle of the flange stays in place", `TOOL ${i}`, `MSG Turning about the TCP of tool ${i} (${name(i)})`, 'CALL TURN TCP'));
      src.push('TOOL 0', 'CALL HOME', 'END');
      return { main: { name: 'TOOL CHANGE', src: text(src), pos: { P001: b.round(q) } }, subs: [HOME(b),
        { name: 'TURN TCP', src: text(["' TURN TCP: turns about the axes of the tool, the TCP doesn't move", "' V is the speed in degrees per second, because the path has no length", 'FRAME TOOL',
          ...['RX', 'RY'].flatMap(k => [`IMOV ${k}=${mm(a)} V=30.0`, `IMOV ${k}=${mm(-2 * a)} V=30.0`, `IMOV ${k}=${mm(a)} V=30.0`]), 'IMOV RZ=45.0 V=60.0', 'IMOV RZ=-45.0 V=60.0', 'END']), pos: {} }] };
    });
  }

  const BUILD = { pick, pallet, weld, shapes, tools };
  // → Promise of { main: { name, src, pos }, subs: [{ name, src, pos }] }, called programs first; an Error says why it isn't possible
  async function build(id, sim) {
    if (!Object.prototype.hasOwnProperty.call(BUILD, id)) throw new Error('This demo program is not known.');
    if (!sim || sim.n !== 6) throw new Error('The demo programs need a robot with six axes.');
    return BUILD[id](bench(sim));
  }
  App.Demos = { LIST, build };
})();
