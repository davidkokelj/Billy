// Puts the ready-made tasks (tasks/*.json) and the administrator admin@robodisce.test into the test database. Part of "npm run db"; run it again after changing tasks.
import { readFileSync, readdirSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; import { localStatus } from './local.mjs';
const s = localStatus(), dir = fileURLToPath(new URL('../tasks/', import.meta.url)), put = async (path, body) => { const r = await fetch(`${s.API_URL}/rest/v1/${path}`, { method: 'POST', headers: { apikey: s.SECRET_KEY, 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error(await r.text()); };
const t = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => ({ slug: f.slice(0, -5), d: JSON.parse(readFileSync(dir + f, 'utf8')) })).filter(x => x.d.format === 'armctrl-task').sort((a, b) => (a.d.position || 99) - (b.d.position || 99));
if (t.length) await put('tasks?on_conflict=slug', t.map((x, i) => ({ slug: x.slug, position: i + 1, owner: null, title: x.d.title, definition: x.d }))); await put('admin_emails?on_conflict=email', { email: 'admin@robodisce.test' });
// the addresses of the tests: a school with enough places, otherwise nobody could sign in
const school = '00000000-0000-4000-8000-000000000001'; await put('schools?on_conflict=id', { id: school, name: 'Test accounts' }); await put('school_domains?on_conflict=domain', ['school.test', 'robodisce.test'].map(domain => ({ domain, school_id: school }))); await put('licences?on_conflict=id', { id: school, school_id: school, seats: 5000, starts_on: '2026-01-01', ends_on: '2099-12-31', active: true, note: 'only on this computer' });
console.log(`Test database: ${t.length} ready-made tasks, administrator admin@robodisce.test. Mails: ${s.MAILPIT_URL || 'http://127.0.0.1:54324'}`);
// Right after the start Supabase still sends its own default mail without a code, until our template is loaded. Wait for the first mail with a code.
const box = s.MAILPIT_URL || 'http://127.0.0.1:54324'; let ready = false;
for (let i = 0; i < 40 && !ready; i++) {
  const to = `warm-up-${Date.now()}@robodisce.test`; await fetch(`${s.API_URL}/auth/v1/otp`, { method: 'POST', headers: { apikey: s.PUBLISHABLE_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ email: to }) }).catch(() => {});
  await new Promise(r => setTimeout(r, 1000)); const l = await fetch(`${box}/api/v1/search?query=${encodeURIComponent('to:' + to)}`).then(r => r.json(), () => ({})); ready = /\d{6}/.test(l.messages?.[0]?.Subject || '');
}
const users = await fetch(`${s.API_URL}/auth/v1/admin/users?per_page=1000`, { headers: { apikey: s.SECRET_KEY } }).then(r => r.json(), () => ({}));
for (const u of users.users || []) if (/^warm-up-/.test(u.email || '')) await fetch(`${s.API_URL}/auth/v1/admin/users/${u.id}`, { method: 'DELETE', headers: { apikey: s.SECRET_KEY } });
if (!ready) { console.error('The test mailbox does not get our mail with the code. Look at supabase/templates/code.html and "docker logs supabase_auth_robodisce".'); process.exit(1); }
console.log('Sign-in mails work.');
