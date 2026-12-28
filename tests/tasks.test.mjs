// node tests/tasks.test.mjs     Every ready-made task: the solution gets all points, the start gets fewer than half.
import { readdirSync, readFileSync, existsSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), C = createRequire(import.meta.url)(root + 'js/check.js'), App = C.loadEngine(root + 'js'), json = f => JSON.parse(readFileSync(root + f)); let bad = 0, n = 0;
for (const f of readdirSync(root + 'tasks').filter(f => f.endsWith('.json'))) { const t = json('tasks/' + f); if (t.format !== 'armctrl-task') continue; n++;
  const sol = 'tests/solutions/' + f; if (!existsSync(root + sol)) { console.log(`FAIL ${f}: no solution in ${sol}`); bad++; continue; }
  const time = Date.now(), a = await C.evaluate(App, t, json(sol), { ms: 1200 }), ms = Date.now() - time, b = await C.evaluate(App, t, { format: 'armctrl-work', version: 1, main: t.start.main, subs: t.start.subs }, { ms: 1200 });
  const ok = a.points === a.max && a.max > 0 && b.points < a.max / 2 && t.title && t.text && t.checks.every(c => t.labels[c.id]) && ms < 1500; if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${f}: solution ${a.points}/${a.max}, start ${b.points}/${a.max}, ${ms} ms`); }
const need = Number(process.env.TASKS || 6); if (n < need) { console.log(`FAIL only ${n} of ${need} tasks`); bad++; } process.exit(bad ? 1 : 0);
