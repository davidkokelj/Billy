// Start-up test of the packaged desktop program (used by .github/workflows/desktop.yml, Node 22+).
// Starts the .exe, creates a simulation, runs it for a moment, saves it and reads it back; then opens the programming window.
'use strict';
const { spawn } = require('child_process');
const PORT = 9333, exe = process.argv[2], sleep = ms => new Promise(r => setTimeout(r, ms));

const TEST = `(async () => {
  const W = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 60 && !document.querySelector('.st-newcard'); i++) await W(250);
  document.querySelector('.st-newcard').click(); await W(1500);
  document.querySelector('#stCreate').click(); await W(3000);
  for (let i = 0; i < 120 && !(App.Control.getProgram && App.Control.getProgram()); i++) await W(250); // the demo program is calculated first
  const s = App.state.sim; if (!s) throw new Error('no simulation was created');
  App.Control.run(); await W(3000);
  const t = s.t, state = App.Control.runner.state; s.stop();
  const saved = await App.Session.save(), rec = await App.Projects.get(App.state.project.id);
  return { origin: location.origin, version: App.VERSION, robot: App.state.rb.name, simTime: t, state, saved: saved && !!rec, alarms: s.alarms.map(a => a.msg) };
})()`;

// the programming window: opened from the simulator, connected to it, shows the library
const TEST2 = `(async () => {
  const W = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 40 && !(window.App && App.Editor); i++) await W(250);
  const link = App.Link.connect(); let s = null;
  for (let i = 0; i < 40 && !(s && s.online); i++) { await W(250); s = link.status(); }
  const pose = await link.call('pose', {}), list = await App.Programs.list();
  return { online: s.online, robot: s.robotName, pose: pose.ok, programs: list.length };
})()`;

// the workstation window: opened from the simulator, shows the workstation of the open simulation
const TEST3 = `(async () => {
  const W = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 40 && !(window.App && App.Link && App.Cell); i++) await W(250);
  const link = App.Link.connect(); let r = null;
  for (let i = 0; i < 40 && !(r && r.ok); i++) { await W(250); r = await link.call('cell', {}); }
  await W(1000);
  return { ok: r.ok, name: r.cell && r.cell.name, objects: r.cell ? r.cell.objects.length : 0, canvas: !!document.querySelector('canvas') };
})()`;

async function find(part) {
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    try { const p = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => x.type === 'page' && x.url.startsWith('app://armctrl/' + part)); if (p) return p; } catch (e) { /* not started yet */ }
  }
  throw new Error(`the window ${part} did not open`);
}
async function evaluate(page, expression) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('no connection to the window')); });
  const msg = await new Promise(res => {
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) res(m); };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
  });
  ws.close();
  if (!msg.result || msg.result.exceptionDetails) throw new Error(JSON.stringify(msg));
  return msg.result.result.value;
}

async function main() {
  const page = await find('index.html');
  const r = await evaluate(page, TEST);
  console.log(r);
  if (!(r.simTime > 0) || !['run', 'end'].includes(r.state) || !r.saved || r.alarms.length) throw new Error('the simulation did not run correctly: ' + JSON.stringify(r));
  await evaluate(page, "document.querySelector('#bProg').click()");
  const e = await evaluate(await find('programming.html'), TEST2);
  console.log(e);
  if (!e.online || !e.pose || !e.programs) throw new Error('the programming window is not connected to the simulator');
  const docked = await evaluate(await find('programming.html'), "document.querySelector('#pgDock').click(); 1").then(() => sleep(3000)).then(() => evaluate(page, "!document.querySelector('#w-code').hidden && document.querySelector('#w-code').offsetWidth > 100"));
  const left = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter(x => x.type === 'page' && x.url.includes('programming.html')).length;
  console.log({ docked, left });
  if (!docked || left) throw new Error('the editor did not move into the main window');
  await evaluate(page, "window.open('workstation.html?mode=sim', 'armctrl-workstation', 'popup'); 1");
  const w = await evaluate(await find('workstation.html'), TEST3);
  console.log(w);
  if (!w.ok || !w.objects || !w.canvas) throw new Error('the workstation window does not show the workstation');
}

const app = spawn(exe, [`--remote-debugging-port=${PORT}`, '--enable-unsafe-swiftshader'], { stdio: 'inherit' });
const timer = setTimeout(() => { console.error('Time limit reached'); console.log('::error::Start-up test: time limit reached'); app.kill(); process.exit(1); }, 180000);
main().then(() => 0, e => { console.error(e); console.log('::error::Start-up test: ' + String(e && e.message).replace(/\s+/g, ' ').slice(0, 600)); return 1; }).then(code => { clearTimeout(timer); app.kill(); process.exit(code); });
