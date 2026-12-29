// npm run build:web     Copies only the files of the website to dist-web and adds the security headers.
import { cpSync, readdirSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), out = root + 'dist-web/';
const FILES = ['app.html', 'programming.html', 'workstation.html', 'school.html', 'admin.html', 'privacy.html', 'css', 'js', 'tasks', 'testdata', 'vendor', 'fonts', 'img'];
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
for (const f of FILES) if (existsSync(root + f)) cpSync(root + f, out + f, { recursive: true });
const cfg = existsSync(root + 'js/school/config.js') ? readFileSync(root + 'js/school/config.js', 'utf8') : '', url = (/https:\/\/[a-z0-9.-]+/.exec(cfg) || [''])[0];
for (const f of existsSync(out + 'tasks') ? readdirSync(out + 'tasks') : []) if (f.startsWith('sample-')) rmSync(out + 'tasks/' + f);   // solutions
// the address of the website opens the classroom; the simulator opens only for a task (js/school/only-tasks.js). The page of ArmCtrl itself stays on GitHub Pages.
for (const f of ['app.html', 'programming.html', 'workstation.html']) { const h = readFileSync(out + f, 'utf8'), n = h.replace(/<script /, '<script src="js/school/only-tasks.js"></script>\n<script '); if (n === h) throw new Error(`${f}: no script found.`); writeFileSync(out + f, n); }
// the strict rules in the pages stay; only the address of our own server is added, and only in this copy
if (url) for (const f of ['app.html', 'school.html', 'admin.html', 'programming.html']) if (existsSync(out + f)) {
  const h = readFileSync(out + f, 'utf8'), n = h.replace(/(http-equiv="Content-Security-Policy" content="[^"]*?connect-src [^";]*)/, `$1 ${url}`);
  if (n === h) throw new Error(`${f}: the Content-Security-Policy has no connect-src.`);
  writeFileSync(out + f, n);
}
cpSync(out + 'school.html', out + 'index.html');
writeFileSync(out + '_headers', `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: frame-ancestors 'none'
  Cross-Origin-Opener-Policy: same-origin
/admin*
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store
`);
console.log('dist-web is ready' + (url ? ' for ' + url : ' (no server configured)'));
