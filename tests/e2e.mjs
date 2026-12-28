// node tests/e2e.mjs --local | --cloud      The whole way through the classroom in a real browser, E01 to E16 (docs/school/PLAN.md, step 10), E17 free trial and order, E18 shared computers, E19 passwords, E20 the page of the administrator.
// Accounts end with .e2e.robodisce.test, no mail is sent: only refused addresses ask the server for a code. Everything this run makes is deleted at the end, also after an error. SHOTS=<folder> saves pictures.
import { createClient } from '@supabase/supabase-js'; import { chromium } from 'playwright'; import { spawn } from 'node:child_process'; import { readFileSync } from 'node:fs'; import { createServer } from 'node:net'; import { fileURLToPath } from 'node:url'; import assert from 'node:assert/strict';
import { localStatus, cloudStatus } from '../tools/local.mjs'; import { totp } from './totp.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)), cloud = process.argv.includes('--cloud'), env = cloud ? await cloudStatus() : localStatus(), run = Date.now().toString(36), SHOTS = process.env.SHOTS;
const admin = createClient(env.API_URL, env.SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } }), DOMAIN = run + '.e2e.robodisce.test', mail = n => `${n}@${n === 'boss' ? 'trial-' : ''}${DOMAIN}`, ok = async p => { const r = await p; if (r.error) throw new Error(r.error.message); return r.data; };
const ids = {}, solution = JSON.parse(readFileSync(root + 'tests/solutions/three-parts.json', 'utf8'));

let server = null, base = process.env.SITE_URL;
if (!base) {      // cloud without SITE_URL: this computer serves the pages, the data is in the cloud
  const port = await new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  server = spawn(process.execPath, [root + 'tools/serve.mjs', ...(cloud ? [] : ['--local'])], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r, no) => { server.stdout.once('data', r); server.once('exit', () => no(new Error('The website did not start.'))); }); base = `http://127.0.0.1:${port}`;
}
base = base.replace(/\/(school\.html)?$/, '') + '/'; const S = base + 'school.html', ADM = base + 'admin.html', hosts = [new URL(base).origin, new URL(env.API_URL).origin];
const browser = await chromium.launch(), problems = []; let expected = 0;     // while a refused request is part of the check, the console may name it
// one person at one computer
async function person(name, ctx, askServer) {
  ctx = ctx || await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-GB', permissions: [] }); const p = await ctx.newPage(); p.setDefaultTimeout(20000);
  p.on('pageerror', e => problems.push(`${name}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error' && !expected) problems.push(`${name}: ${m.text()}`); });
  p.on('request', r => { const u = r.url(); if (!/^(data|blob|about):/.test(u) && !hosts.includes(new URL(u).origin)) problems.push(`${name}: request to ${new URL(u).origin}`); });
  if (!askServer) await p.route('**/auth/v1/otp*', r => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, x-supabase-api-version' }, json: {} }));
  return p;
}
// the first time with a code and a new password, later with the password
let phone = '';      // the key in the "phone" of the administrator
const phoneStep = async p => { await h1(p, 'Second step'); const s = p.locator('.secret'); if (await s.count()) phone = (await s.innerText()).trim(); await p.getByLabel('Code from the phone').fill(totp(phone)); await btn(p, 'Next').click(); };
const PASS = 'Robot-' + run + '-arm', hasPass = new Set();
async function signIn(p, name, url = S) {
  if (hasPass.has(name)) { await p.goto(url); await p.getByLabel('E-mail').fill(mail(name)); await p.getByLabel('Password').fill(PASS); await btn(p, 'Sign in').click(); await p.getByLabel('Password').waitFor({ state: 'detached' }); return; }
  await p.goto(url); await btn(p, 'First time here').click(); await p.getByLabel('E-mail').fill(mail(name)); await p.getByRole('button', { name: 'Send code' }).click(); const f = p.getByLabel('Code from the e-mail'); await f.waitFor();
  const d = await ok(admin.auth.admin.generateLink({ type: 'magiclink', email: mail(name) })); ids[name] = d.user.id; await f.fill(d.properties.email_otp); await btn(p, 'Next').click(); if (url === ADM) { await h1(p, 'Second step'); await look(p, 'admin-phone'); await phoneStep(p); } await h1(p, 'Choose a password'); await p.getByLabel('New password').fill(PASS); await btn(p, 'Save').click(); await p.getByLabel('New password').waitFor({ state: 'detached' }); hasPass.add(name);
}
const h1 = (p, t) => p.getByRole('heading', { level: 1, name: t }).waitFor(), text = (p, t) => p.getByText(t).filter({ visible: true }).first().waitFor(), block = (p, n) => p.getByRole('region', { name: n, exact: true });
const go = async (p, hash) => { await p.goto((p === A ? ADM : S) + hash); await p.reload(); await p.locator('.shell').waitFor(); }, btn = (p, n) => p.getByRole('button', { name: n, exact: true });
const arm = p => p.waitForFunction(() => typeof App !== 'undefined' && App.state && App.state.sim && document.querySelector('.tk'), null, { timeout: 40000 }), saved = p => p.waitForFunction(() => /^Saved/.test(document.querySelector('#tkSaved').textContent), null, { timeout: 20000 });
// the program of the task in the simulator: read it, or change it like the editor does
const src = p => p.evaluate(async () => (await App.Programs.list()).find(x => x.name === App.Control.getProgram().name).src);
const write = (p, w) => p.evaluate(async w => { const g = App.Control.getProgram(), r = (await App.Programs.list()).find(x => x.id === g.id); await App.Programs.put(Object.assign({}, r, { src: w.src, pos: w.pos || r.pos })); }, w);
const out = async p => { await p.goto(S + '#/s/profile'); await p.reload(); await btn(p, 'Sign out').click(); await btn(p, 'First time here').waitFor(); };
async function handIn(p) { await p.locator('#tkHand').click(); await p.locator('#modal').getByRole('button', { name: 'Hand in', exact: true }).click(); await text(p, 'Handed in.'); }
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };

let failed = 0; const only = process.argv.filter(a => /^E\d\d$/.test(a));
async function step(id, what, fn) { const n = problems.length, t = Date.now(); try { await fn(); if (problems.length > n) throw new Error(problems.slice(n, n + 4).join(' | ')); console.log(`ok  ${id} ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { failed++; if (process.env.GITHUB_ACTIONS) console.log(`::error::${id} ${String(e.message).slice(0, 700).replace(/\n/g, '%0A')}`); console.log(`FAIL ${id} ${what}: ${String(e.message).slice(0, 700)}`); if (SHOTS) for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${SHOTS}/${id}-${i}.png` }).catch(() => {}); throw e; } }

// four widths: nothing may stick out sideways
const wide = p => p.evaluate(() => { const w = document.documentElement.clientWidth; return document.documentElement.scrollWidth > w + 1 ? [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > w + 1 && !e.closest('.box')).slice(0, 3).map(e => e.tagName + '.' + e.className).join(' ') || 'page' : ''; });
const wideBad = []; const look = async (p, name) => { for (const w of [390, 768, 1440, 1920]) { await p.setViewportSize({ width: w, height: w === 390 ? 844 : w === 768 ? 1024 : w === 1440 ? 900 : 1080 }); await p.waitForTimeout(120); const x = await wide(p); if (x) wideBad.push(`${name} ${w}: ${x}`); await shot(p, `${name}-${w}`); } };
// Supabase itself asks our database here; the address gets no code and no account
const refused = async t => { await X.goto(S); await X.reload(); await btn(X, 'First time here').click(); await X.getByLabel('E-mail').fill(mail('third')); await btn(X, 'Send code').click(); await X.locator('.err').filter({ hasText: t }).waitFor(); assert.equal(await X.getByLabel('Code from the e-mail').count(), 0); };
let A, T, N, L, X, code, link, task, cls, sub;
try {
  await ok(admin.from('admin_emails').insert({ email: mail('admin') }));
  await step('E01', 'the administrator adds a school with 2 seats and makes a teacher code', async () => {
    A = await person('admin'); await signIn(A, 'admin', ADM); await h1(A, 'Licences'); await A.getByLabel('Name').fill('Šola ' + run); await A.getByLabel('E-mail addresses of the school').fill('@' + DOMAIN); await A.getByLabel('Students').fill('2'); await A.getByLabel('Until').fill(new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10)); await btn(A, 'Save').click();
    const row = A.getByRole('row', { name: new RegExp('^Šola ' + run) }); await row.waitFor(); assert.match(await row.innerText(), /0 of 2[\s\S]*Active/); await row.getByRole('button', { name: /^Teacher code/ }).click(); code = (await A.locator('dialog .kc b').innerText()).trim(); assert.match(code, /^T-/); await shot(A, 'admin'); await btn(A, 'Done').click();
  });
  await step('E02', 'the teacher uses the code and creates a class', async () => {
    T = await person('teacher'); await signIn(T, 'teacher'); await h1(T, 'Join your class'); await look(T, 'join'); assert.deepEqual(wideBad, []); await T.setViewportSize({ width: 1440, height: 900 }); await T.getByLabel('Class code').fill(code); await btn(T, 'Join').click(); await h1(T, 'Create a class'); await T.getByLabel('Name of the class').fill('Robotika 3.A'); await btn(T, 'Create').click(); await h1(T, 'Robotika 3.A');
    await go(T, '#/t/settings'); const c = (await T.locator('.kc b').first().innerText()).trim(); link = `${S}?join=${c}`; cls = (await ok(admin.from('classes').select('id').eq('join_code', c)))[0].id;
  });
  await step('E03', 'a student opens the invite link, signs in and is in the class', async () => { N = await person('nika'); await signIn(N, 'nika', link); await h1(N, /^Hi, / ); assert(!N.url().includes('join=')); assert.equal((await ok(admin.from('class_members').select('user_id').eq('class_id', cls).eq('role', 'student'))).length, 1); });
  await step('E04', 'the second student accepts the invitation, the third one is refused', async () => {
    await T.getByLabel('Or add school e-mails').fill(mail('luka')); await btn(T, 'Add').click(); await text(T, 'Added: 1'); L = await person('luka'); await signIn(L, 'luka'); await h1(L, 'Robotika 3.A'); await btn(L, 'Join').click(); await h1(L, /^Hi, /);
    X = await person('third', null, true); expected++; await refused('All places of your school are taken.'); await X.waitForTimeout(300); expected--;
  });
  await step('E05', 'the teacher gives a task, the student sees it as the next one', async () => {
    await go(T, '#/t/new'); await T.locator('label.pc', { hasText: 'Three parts into the bin' }).click(); await shot(T, 'new'); await btn(T, 'Give to class').click(); await h1(T, 'Robotika 3.A'); await T.getByText('Three parts into the bin').first().waitFor();
    await go(N, '#/s/home'); await block(N, 'Next task').getByText('Three parts into the bin').waitFor(); await shot(N, 'home-first'); task = (await ok(admin.from('assignments').select('id').eq('class_id', cls)))[0].id;
  });
  await step('E06', 'the student changes the program in ArmCtrl, "Saved" appears', async () => { await N.getByRole('link', { name: 'Open task' }).click(); await arm(N); assert(N.url().replace('/app?', '/app.html?').includes('app.html?task=' + task)); await write(N, { src: (await src(N)).replace(/END\s*$/, "' marker nika\nEND\n") }); await saved(N); await shot(N, 'task'); });
  let N2;
  await step('E07', 'the same student goes on in a second browser', async () => { N2 = await person('nika 2'); await signIn(N2, 'nika'); await h1(N2, /^Hi, /); await N2.getByRole('link', { name: 'Open task' }).click(); await arm(N2); assert.match(await src(N2), /marker nika/); await N2.context().close(); });
  await step('E08', 'another student at the same computer does not see the program; after signing in again it is there', async () => {
    const url = N.url(); await out(N); await signIn(N, 'luka'); await h1(N, /^Hi, /); expected++; await N.goto(url); await text(N, 'opened by another person'); expected--; await go(N, '#/s/home'); await N.getByRole('link', { name: 'Open task' }).click(); await arm(N); assert.doesNotMatch(await src(N), /marker nika/);
    await out(N); await signIn(N, 'nika'); await h1(N, /^Hi, /); await N.getByRole('link', { name: 'Open task' }).click(); await arm(N); assert.match(await src(N), /marker nika/);
  });
  await step('E09', 'handed in: the server gives the points, Home shows "Waiting"', async () => {
    await write(N, solution.main); await saved(N); await handIn(N); let r = null; for (let i = 0; i < 40 && !r; i++) { sub = (await ok(admin.from('submissions').select('id').eq('assignment_id', task)))[0].id; r = (await ok(admin.from('results').select('points, max').eq('submission_id', sub)))[0]; if (!r) await N.waitForTimeout(500); }
    assert(r, 'no result of the check'); assert.deepEqual([Number(r.points), Number(r.max)], [10, 10]); await go(N, '#/s/home'); await block(N, 'Done').getByText('Waiting').waitFor();
  });
  const review = async () => { await go(T, '#/t/home'); await shot(T, 'teacher-home'); await T.getByRole('link', { name: /^Review / }).first().click(); await arm(T); await T.locator('#tkP').waitFor(); await T.waitForFunction(() => !document.querySelector('#tkRet').disabled); };
  await step('E10', 'the teacher gives 9 points and grade 5, the student sees both', async () => {
    await review(); assert.equal(await T.locator('#tkP').inputValue(), '10'); await T.locator('#tkP').fill('9'); await T.locator('#tkG').selectOption('5'); await T.locator('#tkM').fill('Very good.'); await shot(T, 'review'); await T.locator('#tkRet').click(); await text(T, 'Returned with 9 points');
    await go(N, '#/s/home'); await block(N, 'Done').getByText('9/10').waitFor(); await block(N, 'Grades').getByText('5', { exact: true }).waitFor(); await block(N, 'Points').getByText('of 10').waitFor(); await go(N, '#/s/profile'); await text(N, 'Very good.'); await shot(N, 'profile');
  });
  await step('E11', '"Ask for changes" puts the task back into To do with the message', async () => {
    await go(L, '#/s/home'); await L.getByRole('link', { name: 'Open task' }).click(); await arm(L); await write(L, { src: "' nothing\nEND\n" }); await saved(L); await handIn(L); await review(); await T.locator('#tkP').waitFor(); await T.locator('#tkM').fill('Close the gripper <b>first</b>.'); await T.locator('#tkAgain').click(); await text(T, 'Sent back');
    await go(L, '#/s/tasks'); await block(L, 'To do').getByText('Change needed').waitFor(); await block(L, 'To do').getByText('Close the gripper <b>first</b>.').waitFor(); await shot(L, 'tasks');
  });
  await step('E12', 'a student who types an address of the teacher lands on the own home and gets no data', async () => {
    for (const a of ['#/t/home', '#/t/students', '#/a/licences', '#/t/new']) { const calls = [], f = r => calls.push(r.url()); N.on('request', f); await N.goto('about:blank'); await N.goto(S + a); await h1(N, /^Hi, /); assert(N.url().endsWith('#/s/home'), a); assert(!calls.some(u => /admin_|\/submissions|\/tasks\?|class_emails|rpc\/class_/.test(u)), a + ' asked for data'); N.off('request', f); }
    const u = ids.nika.slice(0, 8); const other = (await ok(admin.from('submissions').select('id, student_id').eq('assignment_id', task))).find(x => x.id !== sub).id; const got = [], f = async r => { if (/rest\/v1\/submissions/.test(r.url())) got.push(await r.text()); }; N.on('response', f);
    for (const s of [sub, other, 'x']) { await N.goto(`${base}app.html?task=${task}&review=${s}&u=${u}`); await h1(N, /^Hi, /).catch(async e => { throw new Error(s + ' ' + N.url() + ' ' + (await N.locator('body').innerText()).slice(0, 200)); }); assert(N.url().endsWith('#/s/home')); } N.off('response', f); assert(got.every(x => !/program|"work"/.test(x)));
  });
  await step('E13', 'grades turned off disappear, a hidden block stays hidden', async () => {
    await go(T, '#/t/settings'); await shot(T, 'settings'); await T.getByRole('switch', { name: 'Grades' }).click(); await T.waitForTimeout(700); await go(N, '#/s/home'); await block(N, 'Points').waitFor(); assert.equal(await block(N, 'Grades').count(), 0); await go(N, '#/s/profile'); await h1(N, 'Profile'); assert.doesNotMatch(await N.locator('main').innerText(), /grade/i);
    await go(N, '#/s/home'); await btn(N, 'Edit').click(); await shot(N, 'home-edit'); await N.getByRole('switch', { name: 'Show Points' }).click(); await N.waitForTimeout(700); await btn(N, 'Done').click(); await block(N, 'Points').waitFor({ state: 'detached' }); await N.reload(); await h1(N, /^Hi, /); assert.equal(await block(N, 'Points').count(), 0); await go(T, '#/t/settings'); await T.getByRole('switch', { name: 'Grades' }).click(); await T.waitForTimeout(500);
  });
  await step('E14', 'a test: hidden before the start, the time runs, one attempt, no points before it is returned', async () => {
    await go(T, '#/t/new'); await T.locator('label.pc', { hasText: 'Three parts into the bin' }).click(); await T.getByLabel('Type').selectOption('test'); await T.getByLabel('Name', { exact: true }).fill('Test 1'); await T.getByLabel('Minutes').fill('5'); await btn(T, 'Give to class').click(); await h1(T, 'Robotika 3.A');
    const id = (await ok(admin.from('assignments').select('id').eq('class_id', cls).eq('kind', 'test')))[0].id, seen = []; const f = async r => { if (/rest\/v1/.test(r.url())) seen.push(await r.text().catch(() => '')); }; N.on('response', f); await go(N, '#/s/home'); await block(N, 'Tests').getByText('Test 1').waitFor(); N.off('response', f); assert(!seen.some(x => /armctrl-task/.test(x)), 'the test was visible before the start');
    await block(N, 'Tests').getByRole('button').click(); await shot(N, 'test-dialog'); await btn(N, 'Start').click(); await arm(N); await N.locator('#tkTime').waitFor(); const t1 = await N.locator('#tkTime').innerText(); assert.match(t1, /^[45]:\d\d$/); await N.waitForTimeout(2200); assert.notEqual(await N.locator('#tkTime').innerText(), t1); assert.equal(await N.locator('#tkCheck').count(), 0); await shot(N, 'test');
    await write(N, solution.main); await saved(N); await handIn(N); await N.waitForFunction(() => document.querySelector('#tkHand').disabled); await go(N, '#/s/tasks'); await block(N, 'Done').getByText('Waiting').waitFor(); assert.doesNotMatch(await block(N, 'Done').innerText(), /10\/10/);
    expected++; const again = await N.evaluate(async id => (await App.schoolClient().rpc('hand_in', { assignment: id, program: { format: 'armctrl-work', version: 1, main: { name: 'A', src: 'END', pos: {} }, subs: [] } })).error, id).catch(() => null); await N.waitForTimeout(300); expected--; assert(again, 'a second attempt was possible');
    assert.equal((await N.evaluate(async id => (await App.schoolClient().from('results').select('*')).data, id)).length, 0);
    // the time is over: the program is handed in once by itself
    const l = ids.luka; await go(L, '#/s/home'); await block(L, 'Tests').getByRole('button').click(); await btn(L, 'Start').click(); await arm(L); await write(L, solution.main); await saved(L); await ok(admin.from('test_starts').update({ started_at: new Date(Date.now() - 5 * 6e4 + 9000).toISOString() }).eq('assignment_id', id).eq('student_id', l)); await L.reload(); await arm(L); await text(L, 'Time is over. Your program was handed in.'); assert.equal((await ok(admin.from('submissions').select('id').eq('assignment_id', id).eq('student_id', l))).length, 1);
    await go(L, '#/s/tasks'); await go(T, '#/t/students'); await T.getByRole('table').waitFor(); await shot(T, 'students');
  });
  expected = 0; problems.splice(0, problems.length, ...problems.filter(x => !/status of 40[03]/.test(x)));
  await step('E16', 'every screen in both languages and four widths: nothing sideways, no error, no other server', async () => {
    const pages = [[T, ['#/t/home', '#/t/students', '#/t/new', '#/t/settings', '#/t/profile']], [N, ['#/s/home', '#/s/tasks', '#/s/profile']], [A, ['#/a/licences', '#/a/profile']]];
    await Promise.all(pages.map(async ([p, list]) => { for (const lang of ['sl', 'en']) { await go(p, list.at(-1)); await p.getByLabel(/^(Language|Jezik)$/).selectOption(lang); await p.waitForFunction(l => document.documentElement.lang === l, lang); await p.waitForTimeout(500); for (const a of list) { await go(p, a); assert.equal(await p.evaluate(() => document.documentElement.lang), lang); await look(p, `${lang}${a.replace(/[#/]+/g, '-')}`); } } }));
    const Y = await person('new'); for (const lang of ['sl', 'en']) { await Y.goto(S); await Y.evaluate(l => App.setLang(l), lang); await Y.reload(); await Y.locator('.login').waitFor(); await look(Y, lang + '-sign-in'); await Y.goto(base + 'privacy.html'); await look(Y, lang + '-privacy'); } await X.reload(); await btn(X, 'For schools: trial and licences').click(); await look(X, 'request'); assert.deepEqual(wideBad, []);
  });
  await step('E15', 'the licence ends: no new student or class, old work stays readable, clear text for the teacher', async () => {
    for (const p of [A, T, N]) await p.setViewportSize({ width: 1440, height: 900 }); const add = async n => { await go(T, '#/t/settings'); await btn(T, 'New class').click(); await T.locator('dialog').getByLabel('Name of the class').fill(n); await T.locator('dialog').getByRole('button', { name: 'Create' }).click(); }; await add('Robotika 3.B'); await h1(T, /Robotika 3.B/); await T.locator('h1 select').selectOption({ label: 'Robotika 3.A' }); await go(A, '#/a/licences'); await A.getByRole('row', { name: new RegExp('^Šola ' + run) }).getByRole('button', { name: /^Edit/ }).click(); await A.getByLabel('From').fill('2026-01-01'); await A.getByLabel('Until').fill(new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10)); await btn(A, 'Save').click(); await A.getByRole('row', { name: /Ended/ }).waitFor();
    await go(T, '#/t/home'); await shot(T, 'ended'); await T.getByRole('status').getByText(/licence of this school has ended|Without a licence/).waitFor(); expected++; await add('C'); await T.locator('dialog .err').filter({ hasText: /\w/ }).waitFor(); await btn(T, 'Cancel').click();
    await refused('Your school has no valid licence.'); await X.waitForTimeout(300); expected--; await go(N, '#/s/home'); await block(N, 'Done').getByText('9/10').waitFor(); await go(T, '#/t/students'); await T.getByRole('link', { name: /9 of 10/ }).waitFor();
  });
  await step('E17', 'a teacher asks for a free trial, the administrator says yes, later the trial becomes a licence', async () => {
    const B = await person('boss'); await B.goto(S); await btn(B, 'For schools: trial and licences').click(); await B.getByLabel('Name', { exact: true }).fill('Boss'); await B.getByLabel('School', { exact: true }).fill('Trial ' + run); await B.getByLabel('School e-mail').fill('boss@gmail.com'); expected++; await btn(B, 'Send').click(); await text(B, 'Use your school e-mail address.'); await B.waitForTimeout(200); expected--;
    await B.getByLabel('School e-mail').fill(mail('boss')); await btn(B, 'Send').click(); await h1(B, 'Sent'); await shot(B, 'request-sent');
    const yes = async n => { await go(A, '#/a/licences'); await shot(A, 'requests'); await btn(A, 'Approve: Trial ' + run).click(); if (n) assert.equal(await A.locator('dialog').getByLabel('Students').inputValue(), n); await shot(A, 'approve'); await A.locator('dialog').getByRole('button', { name: 'Approve' }).click(); await A.getByRole('heading', { name: 'Approved' }).waitFor(); await btn(A, 'Done').click(); };
    await yes('15'); const row = A.getByRole('row', { name: new RegExp('^Trial ' + run) }); assert.match(await row.innerText(), /0 of 15[\s\S]*Active/); await signIn(B, 'boss'); await h1(B, 'Create a class'); await B.getByLabel('Name of the class').fill('T1'); await btn(B, 'Create').click(); await h1(B, 'T1');
    const add = async () => { await go(B, '#/t/settings'); await btn(B, 'New class').click(); await B.locator('dialog').getByLabel('Name of the class').fill('T2'); await B.locator('dialog').getByRole('button', { name: 'Create' }).click(); }; expected++; await add(); await B.locator('dialog').getByText('The free trial has 1 class.').waitFor(); await B.waitForTimeout(200); expected--;
    await go(B, '#/t/profile'); await block(B, 'Licence').getByText('Free trial, until').waitFor(); await shot(B, 'trial-profile'); await btn(B, 'Order licences').click(); assert.equal(await B.getByLabel('School e-mail').inputValue(), mail('boss')); await B.getByLabel('Students').fill('40'); await btn(B, 'Send').click(); await h1(B, 'Sent'); await btn(B, 'Back').click(); await h1(B, 'Profile'); await yes('40'); assert.match(await row.innerText(), /0 of 40/); await add(); await h1(B, 'T2');
    for (const l of ['sl', 'en']) { await A.evaluate(l => App.setLang(l), l); await A.evaluate(() => App.go()); await look(A, l + '-a-schools'); await B.evaluate(l => App.setLang(l), l); await B.goto(S + '#/t/profile'); await B.evaluate(() => App.go()); await look(B, l + '-t-licence'); } assert.deepEqual(wideBad, []);
  });
  await step('E18', 'shared computers: signing out ends every tab and "Stay signed in"; a link asks before it acts', async () => {
    await go(N, '#/s/home'); const [tab] = await Promise.all([N.context().waitForEvent('page'), N.evaluate(() => { window.open(location.href); })]); await h1(tab, /^Hi, /); await N.goto(`${S}?join=ZZZ-999`); await h1(N, 'Join your class'); await N.getByText('ZZZ-999').waitFor(); await btn(N, 'No').click(); await h1(N, /^Hi, /);
    await go(N, '#/s/profile'); await N.getByRole('switch', { name: 'Stay signed in' }).click(); await out(N); await btn(tab, 'First time here').waitFor(); await tab.reload(); await btn(tab, 'First time here').waitFor(); assert.equal(await N.evaluate(() => localStorage.getItem('robodisce.stay')), null);
    assert.equal(await tab.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(k => k === 'robodisce.session').length), 0);
  });
  await step('E19', 'passwords: a wrong one, a forgotten one, a new one on the profile', async () => {
    const P = await person('password'), tell = t => P.locator('.err').filter({ hasText: t }).waitFor(), tryIt = async pw => { await P.getByLabel('Password').fill(pw); await btn(P, 'Sign in').click(); }, code = async () => (await ok(admin.auth.admin.generateLink({ type: 'magiclink', email: mail('nika') }))).properties.email_otp, NEXT = PASS + '-2', LAST = PASS + '-3';
    await P.goto(S); await look(P, 'password-in'); await P.getByLabel('E-mail').fill(mail('nika')); expected++; await tryIt('not-my-password'); await tell('E-mail or password is wrong.'); await P.waitForTimeout(200); expected--;
    await btn(P, 'Forgotten password').click(); await h1(P, 'Forgotten password'); assert.equal(await P.getByLabel('E-mail').inputValue(), mail('nika')); await btn(P, 'Send code').click(); await P.getByLabel('Code from the e-mail').fill(await code()); await btn(P, 'Next').click(); await h1(P, 'Choose a password'); await look(P, 'password-new');
    await P.reload(); await h1(P, 'Choose a password'); const n = P.getByLabel('New password'); await n.fill('short'); await btn(P, 'Save').click(); await tell('The password needs at least 10 characters.'); await n.fill('1234567890'); await btn(P, 'Save').click(); await tell('This password is too easy to guess.'); await n.fill(NEXT); await btn(P, 'Save').click(); await h1(P, /^Hi, /);
    await go(P, '#/s/profile'); await btn(P, 'Change password').click(); const d = P.locator('dialog'); await d.waitFor(); await shot(P, 'password-change'); await d.getByLabel('Code from the e-mail').fill(await code()); await d.getByLabel('New password').fill(LAST); await btn(d, 'Save').click(); await text(P, 'Saved.');
    await out(P); await P.getByLabel('E-mail').fill(mail('nika')); expected++; await tryIt(NEXT); await tell('E-mail or password is wrong.'); await P.waitForTimeout(200); expected--; await tryIt(LAST); await h1(P, /^Hi, /); assert.deepEqual(wideBad, []); await P.context().close();
  });
  await step('E20', 'the page of the administrator: not linked, only with the phone, every change is in the history', async () => {
    for (const p of [T, N]) assert.equal(await p.evaluate(() => document.documentElement.outerHTML.includes('admin.html')), false);
    const past = block(A, 'History'); await go(A, '#/a/licences'); await past.getByText('New: School Šola ' + run).waitFor(); const row = A.getByRole('row', { name: new RegExp('^Šola ' + run) }); await past.getByText(mail('admin')).first().waitFor();
    for (const l of ['sl', 'en']) { await A.evaluate(l => App.setLang(l), l); await A.evaluate(() => App.go()); await look(A, l + '-a-history'); } assert(await row.count() > 0);
    const P = await person('stranger'); await signIn(P, 'teacher', ADM); await P.getByText('This page is only for the administrator.').waitFor(); await P.context().close();
    // the right password alone opens nothing, also not past the page
    const Q = await person('second admin'); await signIn(Q, 'admin', ADM); await h1(Q, 'Second step'); assert.equal(await Q.locator('.secret').count(), 0); await look(Q, 'admin-code');
    expected++; for (const f of ['admin_overview', 'admin_requests', 'admin_history', 'delete_me']) assert.match(await Q.evaluate(async f => ((await App.schoolClient().rpc(f)).error || {}).message || 'open', f), /administrator|phone/);
    await Q.getByLabel('Code from the phone').fill(totp(phone) === '000000' ? '111111' : '000000'); await btn(Q, 'Next').click(); await Q.locator('.err').filter({ hasText: 'This code is wrong.' }).waitFor(); await Q.waitForTimeout(200); expected--;
    await phoneStep(Q); await h1(Q, 'Licences'); await Q.goto('about:blank'); await Q.goto(ADM + '#/t/home'); await h1(Q, 'Licences'); await Q.context().close(); assert.deepEqual(wideBad, []);
  });
} catch (e) { if (!failed) { failed++; console.log('FAIL', e.stack); } } finally {
  const left = []; const tidy = async (what, f) => { try { await f(); } catch (e) { left.push(`${what}: ${e.message}`); } };
  await tidy('browser', () => browser.close()); if (server) server.kill();
  for (const id of Object.values(ids)) { await tidy('class', async () => { const c = (await ok(admin.from('class_members').select('class_id').eq('user_id', id).eq('role', 'teacher'))).map(m => m.class_id); if (c.length) await ok(admin.from('classes').delete().in('id', c)); }); }
  for (const id of Object.values(ids)) await tidy('account', () => ok(admin.auth.admin.deleteUser(id)));
  await tidy('school', async () => { const s = (await ok(admin.from('schools').select('id').in('name', ['Šola ' + run, 'Trial ' + run]))).map(x => x.id); if (s.length) { await ok(admin.from('licences').delete().in('school_id', s)); await ok(admin.from('schools').delete().in('id', s)); } });
  await tidy('request', () => ok(admin.from('requests').delete().eq('email', mail('boss')))); await tidy('administrator', () => ok(admin.from('admin_emails').delete().eq('email', mail('admin')))); if (left.length) { failed++; console.log('FAIL clean-up: ' + left.join(' | ')); }
}
process.exit(failed ? 1 : 0);
