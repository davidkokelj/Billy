// node docs/school/reference/check.test.js      (run in the repository root)
'use strict';
const path = require('path'), assert = require('assert'), C = require('./check.js');
const App = C.loadEngine(process.argv[2] || path.join(process.cwd(), 'js'));
const task = require('./task-example.json'), good = require('./work-example.json'), copy = o => JSON.parse(JSON.stringify(o));
(async () => {
  const show = (n, r) => console.log(`${n}: ${r.points}/${r.max}`, r.checks.map(c => `${c.id} ${c.ok ? 'ok' : 'no'} (${c.info})`).join('; '));
  let t = Date.now(), r = await C.evaluate(App, task, good); show('solution', r); console.log(`took ${Date.now() - t} ms`); assert.equal(r.points, 10);
  assert.deepEqual(copy(await C.evaluate(App, task, good)), copy(r)); // the same program always gives the same result
  let w = copy(good); w.main = Object.assign({}, w.main, { src: task.start.main.src }); w.subs = []; r = await C.evaluate(App, task, w); show('nothing done', r); assert.equal(r.points, 0);
  w = copy(good); w.main.src = 'TOOL 1\nMOVJ P001 VJ=50.00\nIMOV Z=-400.0 V=100.0\nEND\n'; r = await C.evaluate(App, task, w); show('hits the table', r); assert(!r.checks[0].ok && !r.checks[1].ok);
  w = copy(good); w.main.src = w.main.src.replace(/MOVJ P003[\s\S]*?CALL PLACE PART\n/, ''); r = await C.evaluate(App, task, w); show('one part missing', r); assert(r.checks[0].ok && r.checks[1].ok && !r.checks[2].ok); assert.equal(r.points, 0); // in this task the other points count only when all parts are in the bin
  w = copy(good); w.main.src = '*A\nMOVJ P001 VJ=50.00\nMOVJ P011 VJ=50.00\nJUMP *A\n'; r = await C.evaluate(App, task, w); show('endless loop', r); assert(!r.checks[0].ok && !r.checks[3].ok);
  const t2 = copy(task); t2.checks = [{ id: 'u', type: 'uses', op: 'CALL', points: 1 }, { id: 'n', type: 'not_used', op: 'JUMP', points: 1 }, { id: 'l', type: 'lines_max', lines: 5, points: 1 }, { id: 'p', type: 'part_at', part: 'part2', p: [76, 287, 5.4], tol: 5, points: 1 }];
  r = await C.evaluate(App, t2, good); show('other checks', r); assert.deepEqual(copy(r.checks.map(c => c.ok)), [true, true, false, true]);
  for (const bad of [null, {}, Object.assign(copy(good), { subs: 5 }), Object.assign(copy(good), { main: { name: '<b>', src: '', pos: {} } }), Object.assign(copy(good), { main: { name: 'A', src: 'END', pos: { P001: [1, 2, 3] } } })]) await assert.rejects(C.evaluate(App, task, bad));
  console.log('All tests passed.');
})().catch(e => { console.error(e); process.exit(1); });
