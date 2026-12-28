// Makes supabase/functions/check/engine.js from the same files the website uses. Run it after every change of js/ (npm run engine).
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), src = f => readFileSync(root + 'js/' + f + '.js', 'utf8');
const check = src('check'), m = /const ENGINE = (\[[^\]]+\])/.exec(check); if (!m) throw new Error('js/check.js: the list ENGINE is missing.');
const files = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]), code = files.map(src), hash = createHash('sha256').update(code.join('\n') + check).digest('hex').slice(0, 10);
const version = /App\.VERSION = '([^']+)'/.exec(code.join('\n'))[1];
const doc = '{ querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }';
const out = `// Made by tools/build-engine.mjs. Do not edit.
/* eslint-disable */
const window = { document: ${doc}, addEventListener() {} }, document = window.document, location = undefined;
${code.map((c, i) => `// ---- ${files[i]}.js\n(function () { const App = window.App;\n${c}\n}).call(window);`).join('\n')}
// ---- check.js
(function () { const module = undefined;\n${check}\n}).call(window);
export const App = window.App, VERSION = '${version}+${hash}';
`;
writeFileSync(root + 'supabase/functions/check/engine.js', out); console.log(`engine.js: ${files.length} files, ${(out.length / 1024).toFixed(0)} KB, ${version}+${hash}`);
