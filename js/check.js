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
