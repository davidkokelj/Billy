// Address and keys of the test database on this computer. Throws when it does not run.
import { spawnSync } from 'node:child_process'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
export function localStatus() {
  const req = createRequire(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url)), p = req.resolve('supabase/package.json');
  const r = spawnSync(process.execPath, [p.replace(/package\.json$/, '') + req(p).bin.supabase, 'status', '-o', 'json'], { cwd: root, encoding: 'utf8' }), m = /\{[\s\S]*\}/.exec(r.stdout || '');
  if (!m || !/API_URL/.test(m[0])) throw new Error('The test database does not run. Start Docker, then "npm run db".');
  return JSON.parse(m[0]);
}
// The same for the cloud project made by "npm run setup". The secret key stays in memory and is never printed.
export async function cloudStatus() {
  const { readFileSync } = await import('node:fs'), root = fileURLToPath(new URL('..', import.meta.url)), env = Object.fromEntries([...readFileSync(root + '.env.setup', 'utf8').matchAll(/^\s*([A-Z0-9_]+)\s*=\s*["']?(.*?)["']?\s*$/gm)].map(m => [m[1], m[2]]));
  if (!env.SUPABASE_PROJECT_REF) throw new Error('Run "npm run setup" first.');
  const r = await fetch(`https://api.supabase.com/v1/projects/${env.SUPABASE_PROJECT_REF}/api-keys?reveal=true`, { headers: { authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` } }); if (!r.ok) throw new Error('Supabase: ' + r.status);
  const k = await r.json(), key = (t, n) => (k.find(x => x.type === t && x.api_key) || k.find(x => x.name === n) || {}).api_key;
  return { API_URL: `https://${env.SUPABASE_PROJECT_REF}.supabase.co`, PUBLISHABLE_KEY: key('publishable', 'anon'), SECRET_KEY: key('secret', 'service_role') };
}
