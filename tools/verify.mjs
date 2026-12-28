// npm run verify     The definition of "done". Do not change this file, tests/static.test.mjs, tests/tasks.test.mjs or tests/db.test.mjs to make it pass.
import { spawnSync } from 'node:child_process'; import { existsSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), out = []; const E2E = Array.from({ length: 16 }, (_, i) => 'E' + String(i + 1).padStart(2, '0'));
const run = (name, args, more) => { const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 5e7, timeout: 9e5 }), t = (r.stdout || '') + (r.stderr || ''); let ok = r.status === 0, note = ''; if (ok && more) { note = more(t); ok = !note; } out.push([ok, name, note]); console.log(`\n===== ${name}: ${ok ? 'ok' : 'FAIL ' + note}`); if (!ok) console.log(t.slice(-4000)); return ok; };
run('static rules', ['tests/static.test.mjs']);
run('engine', ['docs/school/reference/check.test.js']);
run('ready-made tasks', ['tests/tasks.test.mjs']);
let db = false; try { (await import('./local.mjs')).localStatus(); db = true; } catch { /* no Docker */ }
if (db) run('database (real Supabase, local)', ['tests/db.test.mjs']); else { out.push([null, 'database', 'no Docker here: look at the result of the GitHub Action "School"']); }
if (existsSync(root + 'tests/e2e.mjs')) run('browser round ' + (db ? '(local)' : '(cloud)'), ['tests/e2e.mjs', db ? '--local' : '--cloud'], t => { const miss = E2E.filter(id => !new RegExp(`^ok\\s+${id}\\b`, 'm').test(t)); return miss.length ? 'not passed: ' + miss.join(', ') : ''; }); else out.push([false, 'browser round', 'tests/e2e.mjs is missing']);
console.log('\n' + out.map(([ok, n, x]) => `${ok === null ? '??  ' : ok ? 'ok  ' : 'FAIL'} ${n}${x ? ' - ' + x : ''}`).join('\n')); const all = out.every(x => x[0] !== false); console.log(all ? '\nVERIFY PASSED' : '\nVERIFY FAILED'); process.exit(all ? 0 : 1);
