// npm run backup      Saves all tables of the cloud database as JSON into backups/<date>/ (ignored by git: it holds personal data).
// npm run backup -- --local      the same with the test database
import { createClient } from '@supabase/supabase-js'; import { mkdirSync, writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url'; import { localStatus, cloudStatus } from './local.mjs';
const TABLES = { schools: 'id', licences: 'id', school_domains: 'domain', school_teachers: 'email', school_blocked: 'email', licence_files: 'id', mails: 'id', requests: 'id', profiles: 'id', admin_emails: 'email', teacher_codes: null, admin_log: 'id', classes: 'id', class_members: 'class_id,user_id', class_emails: 'class_id,email', photos: 'user_id', tasks: 'id', assignments: 'id', test_starts: 'assignment_id,student_id', test_used: 'assignment_id,mail', drafts: 'assignment_id,student_id', submissions: 'id', results: 'submission_id', grades: 'submission_id' };
const env = process.argv.includes('--local') ? localStatus() : await cloudStatus(), db = createClient(env.API_URL, env.SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const dir = fileURLToPath(new URL('../backups/', import.meta.url)) + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '/', PAGE = 500; mkdirSync(dir, { recursive: true });
const need = r => { if (r.error) throw new Error(r.error.message); return r.data; }; let bad = 0;
for (const [t, keys] of Object.entries(TABLES)) {
  try { const all = []; for (let i = 0; ; i += PAGE) { let q = db.from(t).select('*'); for (const k of (keys || '').split(',').filter(Boolean)) q = q.order(k); const d = need(await q.range(i, i + PAGE - 1)); all.push(...d); if (d.length < PAGE) break; } writeFileSync(`${dir}${t}.json`, JSON.stringify(all, null, 1)); console.log(`ok   ${t}: ${all.length}`); }
  catch (e) { bad++; console.log(`FAIL ${t}: ${e.message}`); }
}
// the addresses for signing in live outside the tables
try { const all = []; for (let page = 1; ; page++) { const u = need(await db.auth.admin.listUsers({ page, perPage: 1000 })).users; all.push(...u); if (u.length < 1000) break; } writeFileSync(dir + 'accounts.json', JSON.stringify(all, null, 1)); console.log(`ok   accounts: ${all.length}`); } catch (e) { bad++; console.log('FAIL accounts: ' + e.message); }
console.log(bad ? 'BACKUP NOT COMPLETE' : 'Saved in ' + dir); process.exitCode = bad ? 1 : 0;
