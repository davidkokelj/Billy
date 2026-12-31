// npm run build:web     Copies only the files of the website to dist-web and adds the security headers.
import { cpSync, readdirSync, rmSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), out = root + 'dist-web/', adm = root + 'dist-admin/';
const FILES = ['app.html', 'programming.html', 'workstation.html', 'school.html', 'admin.html', 'privacy.html', 'css', 'js', 'tasks', 'testdata', 'vendor', 'fonts', 'img'];
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
for (const f of FILES) if (existsSync(root + f)) cpSync(root + f, out + f, { recursive: true });
const cfg = existsSync(root + 'js/school/config.js') ? readFileSync(root + 'js/school/config.js', 'utf8') : '', url = (/https:\/\/[a-z0-9.-]+/.exec(cfg) || [''])[0], site = (/"site": "(https:[^"]+)"/.exec(cfg) || [])[1];
for (const f of existsSync(out + 'tasks') ? readdirSync(out + 'tasks') : []) if (f.startsWith('sample-')) rmSync(out + 'tasks/' + f);   // solutions
// the address of the website opens the classroom; the simulator opens only for a task (js/school/only-tasks.js). The page of ArmCtrl itself stays on GitHub Pages.
for (const f of ['app.html', 'programming.html', 'workstation.html']) { const h = readFileSync(out + f, 'utf8'), n = h.replace(/<script /, '<script src="js/school/only-tasks.js"></script>\n<script '); if (n === h) throw new Error(`${f}: no script found.`); writeFileSync(out + f, n); }
// RoboDisce has no AI (David, 2026-12-31): the assistant of ArmCtrl and its two servers are left out. ArmCtrl on GitHub Pages and for Windows keeps it.
for (const f of ['js/assistant.js', 'css/assistant.css']) rmSync(out + f);
for (const f of ['app.html', 'programming.html']) writeFileSync(out + f, readFileSync(out + f, 'utf8').replace(/^.*(js|css)\/assistant\.(js|css).*\r?\n/gm, '').replace(/ https:\/\/(api\.anthropic|generativelanguage\.googleapis)\.com/g, ''));
for (const f of readdirSync(out, { recursive: true })) if (/\.(html|js|css)$/.test(f) && /api\.anthropic\.com|generativelanguage\.googleapis\.com|assistant\.(js|css)/.test(readFileSync(out + f, 'utf8'))) throw new Error(`${f}: the assistant is still in it.`);
// the strict rules in the pages stay; only the address of our own server is added, and only in this copy
if (url) for (const f of ['app.html', 'school.html', 'admin.html', 'programming.html']) if (existsSync(out + f)) {
  const h = readFileSync(out + f, 'utf8'), n = h.replace(/(http-equiv="Content-Security-Policy" content="[^"]*?connect-src [^";]*)/, `$1 ${url}`);
  if (n === h) throw new Error(`${f}: the Content-Security-Policy has no connect-src.`);
  writeFileSync(out + f, n);
}
// the page of the administrator has its own address, so that Cloudflare Access can lock all of it. The public website does not contain it.
rmSync(adm, { recursive: true, force: true }); mkdirSync(adm); for (const f of ['css', 'fonts', 'img/school', 'js/school', 'vendor']) cpSync(out + f, adm + f, { recursive: true }); cpSync(out + 'admin.html', adm + 'index.html');
rmSync(out + 'admin.html'); for (const f of readdirSync(out + 'js/school')) if (f.startsWith('view-a-')) rmSync(out + 'js/school/' + f);
// for search machines: one address, the start page
if (site) { writeFileSync(out + 'school.html', readFileSync(out + 'school.html', 'utf8').replace('</title>', `</title>\n<link rel="canonical" href="${site}">\n<meta name="google-site-verification" content="_nj5-Lh4XztTT0ljhEJqif_v70yUty0gLUPe2lTeJZE">`)); writeFileSync(out + 'robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site}sitemap.xml\n`); writeFileSync(out + 'sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}</loc></url></urlset>\n`); }
cpSync(out + 'school.html', out + 'index.html');
const HEAD = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000
  Content-Security-Policy: frame-ancestors 'none'
  Cross-Origin-Opener-Policy: same-origin
`;
writeFileSync(out + '_headers', HEAD + ['app', 'programming', 'workstation'].map(p => `/${p}*\n  X-Robots-Tag: noindex\n`).join('')); writeFileSync(adm + '_headers', HEAD + '  X-Robots-Tag: noindex, nofollow\n  Cache-Control: no-store\n');
console.log('dist-web is ready' + (url ? ' for ' + url : ' (no server configured)'));
