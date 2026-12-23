// Start-up test of the packaged desktop program (used by .github/workflows/desktop.yml, Node 22+).
// Starts the .exe, creates a simulation, runs it for a moment, saves it and reads it back.
'use strict';
const { spawn } = require('child_process');
const PORT = 9333, exe = process.argv[2], sleep = ms => new Promise(r => setTimeout(r, ms));

const TEST = `(async () => {
  const W = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 60 && !document.querySelector('.st-newcard'); i++) await W(250);
  document.querySelector('.st-newcard').click(); await W(1500);
  document.querySelector('#stCreate').click(); await W(3000);
  const s = App.state.sim; if (!s) throw new Error('no simulation was created');
  App.Control.run(); await W(3000);
  const t = s.t, state = App.Control.runner.state; s.stop();
  const saved = await App.Session.save(), rec = await App.Projects.get(App.state.project.id);
  return { origin: location.origin, version: App.VERSION, robot: App.state.rb.name, simTime: t, state, saved: saved && !!rec, alarms: s.alarms.map(a => a.msg) };
})()`;

async function main() {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    await sleep(500);
    try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(p => p.type === 'page' && p.url.startsWith('app://')); } catch (e) { /* not started yet */ }
  }
  if (!page) throw new Error('the program window did not open');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('no connection to the window')); });
  const msg = await new Promise(res => {
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) res(m); };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: TEST, awaitPromise: true, returnByValue: true } }));
  });
  ws.close();
  if (!msg.result || msg.result.exceptionDetails) throw new Error(JSON.stringify(msg));
  const r = msg.result.result.value;
  console.log(r);
  if (!(r.simTime > 0) || !['run', 'end'].includes(r.state) || !r.saved || r.alarms.length) throw new Error('the simulation did not run correctly');
}

const app = spawn(exe, [`--remote-debugging-port=${PORT}`, '--enable-unsafe-swiftshader'], { stdio: 'inherit' });
const timer = setTimeout(() => { console.error('Time limit reached'); app.kill(); process.exit(1); }, 60000);
main().then(() => 0, e => { console.error(e); return 1; }).then(code => { clearTimeout(timer); app.kill(); process.exit(code); });
