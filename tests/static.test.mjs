// node tests/static.test.mjs      Rules that can be read from the files. Fast, needs no server.
import { execSync } from 'node:child_process'; import { existsSync, readFileSync, readdirSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const bad = [], must = (ok, t) => { if (!ok) bad.push(t); }, read = f => readFileSync(f, 'utf8'), files = execSync('git ls-files -co --exclude-standard', { encoding: 'utf8', maxBuffer: 5e7 }).split('\n').filter(f => f && existsSync(f));
// ---- secrets
must(!files.some(f => /(^|\/)\.env(?!\.setup\.example)/.test(f)), 'An .env file is not ignored by git.');
const SECRET = /sb_secret_(?!N7UND0UgjKTVK)[A-Za-z0-9_-]{10,}|sbp_[a-f0-9]{40}|GOCSPX-[\w-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY|"?role"?\s*:\s*"service_role"/;
for (const f of files) if (/\.(m?js|ts|json|jsonc|html|md|ya?ml|sql|toml|txt|css)$/.test(f) && !/^vendor\//.test(f)) { const m = SECRET.exec(read(f)); must(!m, `${f}: looks like a secret (${m && m[0].slice(0, 12)}…)`); }
// ---- the classroom exists
const views = existsSync('js/school') ? readdirSync('js/school').filter(f => f.endsWith('.js')).map(f => 'js/school/' + f) : [];
must(existsSync('school.html') && existsSync('css/school.css') && views.length > 5, 'school.html, css/school.css or js/school/ is missing.');
if (existsSync('school.html')) {
  const h = read('school.html'), csp = (/http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(h) || [])[1] || '';
  must(/script-src 'self'(;|$)/.test(csp) && /connect-src 'self'/.test(csp), "school.html: the Content-Security-Policy needs script-src 'self' and connect-src 'self'.");
  must(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(h) && !/\son\w+="/i.test(h), 'school.html: inline script.');
}
// ---- roles never mix. student files: view-s-*.js, teacher files: view-t-*.js, administrator: view-a-*.js
for (const [k, other] of [['s', /#\/[ta]\/|[?&]review=/], ['t', /#\/[sa]\//], ['a', /#\/[st]\//]]) {
  const mine = views.filter(f => f.includes(`/view-${k}-`)); must(mine.length > 0, `No file js/school/view-${k}-*.js.`);
  for (const f of mine) read(f).split('\n').forEach((l, i) => must(!other.test(l.replace(/^\s*\/\/.*/, '')), `${f}:${i + 1}: link into the area of another role.`));
}
// ---- code rules
for (const f of [...views, 'css/school.css'].filter(existsSync)) { const t = read(f);
  must(!/\beval\(|new Function\(|document\.write\(/.test(t), `${f}: eval or document.write.`);
  must(!/https?:\/\/(?!www\.w3\.org|127\.0\.0\.1|localhost)[\w.-]+/.test(f.endsWith('config.js') ? '' : t), `${f}: address of another server.`);
  must(!/linear-gradient|radial-gradient|box-shadow:(?!\s*none)/.test(f.endsWith('.css') ? t : ''), `${f}: gradients and shadows are not part of the design.`); }
must(!files.some(f => /^(js|css)\/|\.html$/.test(f) && !f.startsWith('docs/') && /fonts\.googleapis|cdn\.|unpkg/.test(read(f))), 'Something is loaded from another server.');
// ---- both languages have the same texts
if (existsSync('js/school/i18n.js')) { const w = { App: {} }; try { new Function('window', 'App', read('js/school/i18n.js'))(w, w.App); } catch (e) { must(false, 'js/school/i18n.js must not touch the browser while loading: ' + e.message); } const L = w.App.SchoolTexts || {}, en = Object.keys(L.en || {}), sl = Object.keys(L.sl || {});
  must(en.length > 40, 'js/school/i18n.js must fill App.SchoolTexts = { en: {…}, sl: {…} }.'); for (const k of en) must(sl.includes(k) && L.sl[k], `Slovenian text is missing: ${k}`); for (const k of sl) must(en.includes(k), `English text is missing: ${k}`); } else must(false, 'js/school/i18n.js is missing.');
console.log(bad.length ? 'FAIL static\n  ' + bad.join('\n  ') : 'ok   static rules'); process.exit(bad.length ? 1 : 0);
