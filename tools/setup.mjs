// npm run setup         Creates or updates everything in the cloud. Safe to run again at any time.
// Reads .env.setup (never committed). Prints no secrets. Exit code 0 = ready, 2 = a key is missing (says which), 1 = error.
import { readFileSync, writeFileSync, existsSync, readdirSync, appendFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), ENV = root + '.env.setup', req = createRequire(import.meta.url);
const SB = process.env.TEST_SUPABASE_API || 'https://api.supabase.com', CF = process.env.TEST_CLOUDFLARE_API || 'https://api.cloudflare.com/client/v4';
const env = {}; if (existsSync(ENV)) for (const l of readFileSync(ENV, 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l); if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2'); }
const say = t => console.log(t), stop = (t, code = 1) => { console.error('\n' + t); process.exit(code); }, wait = ms => new Promise(r => setTimeout(r, process.env.TEST_FAST ? 5 : ms));
const keep = (k, v) => { env[k] = v; const old = existsSync(ENV) ? readFileSync(ENV, 'utf8') : ''; if (!new RegExp(`^${k}=.+`, 'm').test(old)) { if (new RegExp(`^${k}=`, 'm').test(old)) writeFileSync(ENV, old.replace(new RegExp(`^${k}=.*$`, 'm'), () => `${k}=${v}`)); else appendFileSync(ENV, `${old && !old.endsWith('\n') ? '\n' : ''}${k}=${v}\n`); } };
const missing = ['SUPABASE_ACCESS_TOKEN', 'CLOUDFLARE_API_TOKEN', 'ADMIN_EMAIL'].filter(k => !env[k]);
if (missing.length) stop(`Missing in .env.setup: ${missing.join(', ')}. START-HERE.md says where to get them.`, 2);
const more = [], hide = t => [...Object.entries(env).filter(([k]) => /TOKEN|SECRET|PASS|KEY/.test(k)).flatMap(([, v]) => [v, v.replace(/ /g, '')]), ...more].filter(v => v && v.length > 5).reduce((s, v) => s.split(v).join('***'), String(t));

async function api(base, token, path, method = 'GET', body) {
  for (let i = 0; ; i++) {
    const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }), t = await r.text();
    if ((r.status === 429 || r.status >= 500) && i < 5) { await wait(3000 * (i + 1)); continue; }
    let j; try { j = JSON.parse(t); } catch { j = t; }
    if (!r.ok) { const e = new Error(hide(`${method} ${path}: ${r.status} ${t}`).slice(0, 500)); e.status = r.status; throw e; }
    return j;
  }
}
const sb = (p, m, b) => api(SB, env.SUPABASE_ACCESS_TOKEN, p, m, b), cf = async (p, m, b) => (await api(CF, env.CLOUDFLARE_API_TOKEN, p, m, b)).result;
function cli(pkg, args, extra = {}) {
  let bin = process.env['TEST_' + pkg.toUpperCase() + '_BIN'];
  if (!bin) { const p = req.resolve(pkg + '/package.json'), b = req(pkg + '/package.json').bin; bin = p.replace(/package\.json$/, '') + (typeof b === 'string' ? b : b[pkg]); }
  const js = /\.(c|m)?js$/.test(bin) || /^#!.*node/.test(readFileSync(bin, 'latin1').slice(0, 60));
  const r = spawnSync(js ? process.execPath : bin, js ? [bin, ...args] : args, { cwd: root, encoding: 'utf8', maxBuffer: 5e7, env: { ...process.env, SUPABASE_ACCESS_TOKEN: env.SUPABASE_ACCESS_TOKEN, CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID || '', SUPABASE_YES: 'true', CI: '1', ...extra } });
  if (r.status !== 0) stop(hide(`${pkg} ${args.slice(0, 3).join(' ')} failed:\n${(r.stderr || '') + (r.stdout || '') + (r.error || '')}`).slice(0, 3000));
  return r.stdout;
}

// ---------- 1 Supabase project ----------
const NAME = env.PROJECT_NAME || 'robodisce';
if (!env.SUPABASE_PROJECT_REF) {
  const all = await sb('/v1/projects').catch(e => stop(e.status === 401 ? 'The SUPABASE_ACCESS_TOKEN is not valid. Make a new one (START-HERE.md).' : e.message, e.status === 401 ? 2 : 1));
  let p = all.find(x => x.name === NAME);
  if (!p) {
    let [org] = await sb('/v1/organizations'); if (!org) org = await sb('/v1/organizations', 'POST', { name: NAME });
    if (!env.SUPABASE_DB_PASSWORD) keep('SUPABASE_DB_PASSWORD', randomBytes(24).toString('hex'));
    say('Creating the Supabase project in Frankfurt …');
    p = await sb('/v1/projects', 'POST', { name: NAME, organization_id: org.id, organization_slug: org.slug || org.id, region: 'eu-central-1', db_pass: env.SUPABASE_DB_PASSWORD })
      .catch(e => stop(/limit|maximum/i.test(e.message) ? 'Supabase allows 2 active free projects. Pause one at https://supabase.com/dashboard and run "npm run setup" again.' : e.message, /limit|maximum/i.test(e.message) ? 2 : 1));
  } else if (!env.SUPABASE_DB_PASSWORD) stop(`The Supabase project "${NAME}" exists, but its password is not in .env.setup. Add SUPABASE_DB_PASSWORD (Dashboard > Database > Reset password), or PROJECT_NAME with another name.`, 2);
  keep('SUPABASE_PROJECT_REF', p.ref || p.id);
}
const ref = env.SUPABASE_PROJECT_REF, url = process.env.TEST_PROJECT_URL || `https://${ref}.supabase.co`;
for (let i = 0; ; i++) {
  const s = (await sb(`/v1/projects/${ref}`)).status;
  if (s === 'ACTIVE_HEALTHY') break;
  if (s === 'INACTIVE' && i === 0) { say('The project is paused. Starting it again …'); await sb(`/v1/projects/${ref}/restore`, 'POST', {}); }
  if (i > 80) stop(`The Supabase project does not start (state ${s}). Look at https://supabase.com/dashboard/project/${ref}`);
  if (i % 6 === 0) say(`Waiting for the database (${s}) …`); await wait(10000);
}
say('Supabase project: ready');

// ---------- 2 database and checking function ----------
cli('supabase', ['link', '--project-ref', ref], { SUPABASE_DB_PASSWORD: env.SUPABASE_DB_PASSWORD });
cli('supabase', ['db', 'push', '--remote', '--yes'], { SUPABASE_DB_PASSWORD: env.SUPABASE_DB_PASSWORD }); say('Database: up to date');
const eng = spawnSync(process.execPath, [root + 'tools/build-engine.mjs'], { encoding: 'utf8' }); if (eng.status) stop(eng.stderr);
cli('supabase', ['functions', 'deploy', 'check', '--no-verify-jwt', '--use-api', '--remote', '--yes']); cli('supabase', ['functions', 'deploy', 'mail', '--no-verify-jwt', '--use-api', '--remote', '--yes']); say('Functions: up to date');
const keys = await sb(`/v1/projects/${ref}/api-keys?reveal=true`), key = (t, old) => (keys.find(k => k.type === t && k.api_key) || keys.find(k => k.name === old) || {}).api_key;
const pub = key('publishable', 'anon'), secret = key('secret', 'service_role'); if (!pub || !secret) stop('Supabase did not return the keys of the project.'); more.push(secret);

// ---------- 3 Cloudflare address ----------
if (!env.CLOUDFLARE_ACCOUNT_ID) { const a = await cf('/accounts').catch(e => stop('The CLOUDFLARE_API_TOKEN does not work: ' + e.message, 2)); if (!a.length) stop('The CLOUDFLARE_API_TOKEN sees no account. Use the template "Edit Cloudflare Workers".', 2); keep('CLOUDFLARE_ACCOUNT_ID', a[0].id); }
const acc = env.CLOUDFLARE_ACCOUNT_ID; let sub = null;
try { sub = (await cf(`/accounts/${acc}/workers/subdomain`)).subdomain; } catch (e) { if (e.status !== 404) stop('Cloudflare: ' + e.message); }
for (const n of sub ? [] : ['armctrl', 'armctrl-' + randomBytes(2).toString('hex'), 'armctrl-' + randomBytes(4).toString('hex')]) { try { sub = (await cf(`/accounts/${acc}/workers/subdomain`, 'PUT', { subdomain: n })).subdomain; break; } catch (e) { if (n.length > 14) stop('Cloudflare: ' + e.message); } }
const site = env.SITE_URL || `https://${NAME}.${sub}.workers.dev`;

// ---------- 4 sign-in ----------
const google = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), ms = !!(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET), mail = !!(env.SMTP_USER && env.SMTP_PASS);
const adminSite = env.ADMIN_SITE_URL || `https://${NAME}-admin.${sub}.workers.dev`;
if (mail) { const port = env.SMTP_PORT || '465'; if (port !== '465') say('E-mails of the server need port 465.');      // the same mailbox as for the codes
  await sb(`/v1/projects/${ref}/secrets`, 'POST', Object.entries({ MAIL_HOST: env.SMTP_HOST || 'smtp.gmail.com', MAIL_PORT: port, MAIL_USER: env.SMTP_USER, MAIL_PASS: env.SMTP_PASS.replace(/ /g, ''), MAIL_FROM: env.SMTP_FROM || env.SMTP_USER, MAIL_SITE: site + '/', MAIL_ADMIN: adminSite + '/' }).map(([name, value]) => ({ name, value }))); }
const html = readFileSync(root + 'supabase/templates/code.html', 'utf8'), auth = {
  site_url: site + '/school.html', uri_allow_list: [site + '/', site + '/school.html', 'http://127.0.0.1:8765/school.html', 'http://localhost:8765/school.html'].join(','),
  disable_signup: false, external_anonymous_users_enabled: false, security_manual_linking_enabled: true, external_email_enabled: true, mailer_autoconfirm: false,
  mfa_totp_enroll_enabled: true, mfa_totp_verify_enabled: true,   // the second step of the administrator
  password_min_length: 10, security_update_password_require_reauthentication: true, mailer_notifications_password_changed_enabled: true,   // sign-in with a password (js/school/view-sign-in.js)
  mailer_otp_length: 6, mailer_otp_exp: 900, mailer_subjects_magic_link: 'RoboDisce: {{ .Token }}', mailer_subjects_confirmation: 'RoboDisce: {{ .Token }}', mailer_templates_magic_link_content: html, mailer_templates_confirmation_content: html,
  rate_limit_otp: 200, rate_limit_verify: 200, rate_limit_token_refresh: 500, external_google_enabled: google, external_azure_enabled: ms,
  hook_before_user_created_enabled: true, hook_before_user_created_uri: 'pg-functions://postgres/public/before_user_created',   // no account without a place in the licence of a school
};
if (mail) Object.assign(auth, { smtp_host: env.SMTP_HOST || 'smtp.gmail.com', smtp_port: env.SMTP_PORT || '465', smtp_user: env.SMTP_USER, smtp_pass: env.SMTP_PASS.replace(/ /g, ''), smtp_admin_email: env.SMTP_FROM || env.SMTP_USER, smtp_sender_name: 'RoboDisce', smtp_max_frequency: 20 });
if (google) Object.assign(auth, { external_google_client_id: env.GOOGLE_CLIENT_ID, external_google_secret: env.GOOGLE_CLIENT_SECRET });
if (ms) Object.assign(auth, { external_azure_client_id: env.MICROSOFT_CLIENT_ID, external_azure_secret: env.MICROSOFT_CLIENT_SECRET, external_azure_url: 'https://login.microsoftonline.com/organizations' });
await sb(`/v1/projects/${ref}/config/auth`, 'PATCH', auth);
if (mail) await sb(`/v1/projects/${ref}/config/auth`, 'PATCH', { rate_limit_email_sent: 200 });   // only accepted after an own mail server is set
const ways = [ms && 'microsoft', google && 'google', 'email'].filter(Boolean); say('Sign-in: ' + ways.join(', '));
if (!(await sb(`/v1/projects/${ref}/config/auth`)).hook_before_user_created_enabled) stop('Supabase did not turn on the check of new accounts (Authentication > Hooks > Before User Created). Run "npm run setup" again.');

// ---------- 5 administrator and ready-made tasks ----------
const db = async (path, body, method = 'POST') => { const r = await fetch(`${url}/rest/v1/${path}`, { method, headers: { apikey: secret, ...(secret.startsWith('sb_') ? {} : { authorization: `Bearer ${secret}` }), 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' }, body: body && JSON.stringify(body) }); if (!r.ok) stop(hide(`Database ${path.split('?')[0]}: ${r.status} ${await r.text()}`)); };
const admin = env.ADMIN_EMAIL.toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(admin)) stop('ADMIN_EMAIL is not an e-mail address.', 2);
await db('admin_emails?on_conflict=email', { email: admin }); await db(`admin_emails?email=neq.${encodeURIComponent(admin)}`, undefined, 'DELETE');   // exactly one administrator
const ready = readdirSync(root + 'tasks').filter(f => f.endsWith('.json')).map(f => ({ slug: f.slice(0, -5), d: JSON.parse(readFileSync(root + 'tasks/' + f, 'utf8')) })).filter(x => x.d.format === 'armctrl-task').sort((a, b) => (a.d.position || 99) - (b.d.position || 99));
if (ready.length) await db('tasks?on_conflict=slug', ready.map((x, i) => ({ slug: x.slug, position: i + 1, owner: null, title: x.d.title, definition: x.d }))); say(`Ready-made tasks: ${ready.length}`);

// ---------- 6 website ----------
mkdirSync(root + 'js/school', { recursive: true });
writeFileSync(root + 'js/school/config.js', `// Made by tools/setup.mjs. Both values are public by design; the database rules protect the data.\n'use strict';\nwindow.App = window.App || {};\nApp.SchoolConfig = ${JSON.stringify({ url, key: pub, signIn: ways, site: site + '/', mail }, null, 2)};\n`);
const bw = spawnSync(process.execPath, [root + 'tools/build-web.mjs'], { encoding: 'utf8' }); if (bw.status) stop(bw.stderr);
writeFileSync(root + 'wrangler.jsonc', JSON.stringify({ $schema: 'node_modules/wrangler/config-schema.json', name: NAME, main: 'server/worker.mjs', compatibility_date: '2026-12-01', workers_dev: true, assets: { directory: './dist-web' }, triggers: { crons: ['17 4 * * *'] }, vars: { SUPABASE_URL: url, SUPABASE_KEY: pub } }, null, 2) + '\n');
writeFileSync(root + 'wrangler.admin.jsonc', JSON.stringify({ $schema: 'node_modules/wrangler/config-schema.json', name: NAME + '-admin', compatibility_date: '2026-12-01', workers_dev: true, assets: { directory: './dist-admin' } }, null, 2) + '\n');
cli('wrangler', ['deploy', '--config', 'wrangler.admin.jsonc']); cli('wrangler', ['deploy', '--config', 'wrangler.jsonc']); say('Website: ' + site);

// ---------- 7 does it really work? ----------
const probe = process.env.TEST_PROBE_URL || site; let up = false;
for (let i = 0; i < 24 && !up; i++) { up = await fetch(probe + '/app.html').then(r => r.ok && /nosniff/.test(r.headers.get('x-content-type-options') || ''), () => false); if (!up) await wait(5000); }
const ping = await fetch(`${url}/rest/v1/rpc/ping`, { method: 'POST', headers: { apikey: pub, 'content-type': 'application/json' }, body: '{}' }).then(r => r.ok, () => false);
const closed = await fetch(`${url}/rest/v1/licences?select=id`, { headers: { apikey: pub } }).then(r => !r.ok, () => false);
const fn = await fetch(`${url}/functions/v1/check`, { method: 'POST', headers: { apikey: pub, 'content-type': 'application/json' }, body: '{}' }).then(r => r.status === 400, () => false);
for (const [t, v] of [['website answers', up], ['database answers', ping], ['licences are closed for strangers', closed], ['checking function answers', fn]]) say(`${v ? 'ok  ' : 'FAIL'} ${t}`);
if (!mail) say('\nNo SMTP_USER / SMTP_PASS: Supabase now sends codes only to members of your Supabase team, 2 per hour. Students need the mail account (START-HERE.md).');
if (!google) say(`\nTo add Google later: redirect address ${url}/auth/v1/callback, then put GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET into .env.setup and run this again.`);
if (!ms) say(`To add Microsoft later: the same redirect address, then MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET.`);
if (![up, ping, closed, fn].every(Boolean)) stop('Something does not answer yet. Run "npm run setup" again in a minute.');
say(`\nReady: ${site}/   Administrator: ${adminSite}/, ${env.ADMIN_EMAIL}`);
