// npm run serve            http://127.0.0.1:8765/school.html with the cloud database (js/school/config.js from "npm run setup")
// npm run serve:local      the same with the test database on this computer (needs "npm run db" first)
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, normalize, join } from 'node:path'; import { fileURLToPath } from 'node:url'; import { localStatus } from './local.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)), port = Number(process.env.PORT || 8765), local = process.argv.includes('--local') ? localStatus() : null;
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'video/webm' };
const cfg = local && `'use strict';\nwindow.App = window.App || {};\nApp.SchoolConfig = ${JSON.stringify({ url: local.API_URL, key: local.PUBLISHABLE_KEY, signIn: ['email'] })};\n`;
http.createServer(async (q, r) => {
  try {
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname), f = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!f.startsWith(normalize(root)) || /[\\/]\.|node_modules/.test(f.slice(root.length - 1))) throw 0;
    let b = cfg && path === '/js/school/config.js' ? cfg : await readFile(f);
    if (f.endsWith('.html')) { const url = local ? local.API_URL : (/https:\/\/[a-z0-9.-]+/.exec(await readFile(root + 'js/school/config.js', 'utf8').catch(() => '')) || [''])[0]; if (url) b = b.toString().replace(/(http-equiv="Content-Security-Policy" content="[^"]*?connect-src [^";]*)/, `$1 ${url}`); }
    r.writeHead(200, { 'content-type': T[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); r.end(b);
  } catch { r.writeHead(404); r.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/school.html${local ? '  (test database)' : ''}`));
