// ArmCtrl desktop shell (Electron). The web app is served from the app:// scheme so that the
// Content-Security-Policy ('self'), localStorage and IndexedDB behave as on a web server.
// "ArmCtrl.exe --programming" opens the programming window only (second shortcut of the installer).
'use strict';
const { app, BrowserWindow, dialog, Menu, net, protocol, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'app://armctrl', MAIN = ORIGIN + '/index.html', PROG = ORIGIN + '/programming.html';
const isProg = url => url === PROG || url.startsWith(PROG + '?');
// the simulation goes on while its window is covered or minimised (two monitors, programming window in front)
const webPreferences = { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false };
const wins = { main: null, prog: null };

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) app.quit();

// rules for every window: no navigation away, web links open in the browser, question for unsaved changes
function setUp(win, kind) {
  wins[kind] = win;
  win.on('closed', () => { if (wins[kind] === win) wins[kind] = null; });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isProg(url)) {
      if (wins.prog) { wins.prog.loadURL(url); show(wins.prog); return { action: 'deny' }; }
      return { action: 'allow', overrideBrowserWindowOptions: { width: 1280, height: 860, minWidth: 800, minHeight: 560, title: 'ArmCtrl Programming', backgroundColor: '#E4E7EB', webPreferences } };
    }
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', child => setUp(child, 'prog'));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) e.preventDefault(); });
  win.webContents.on('will-prevent-unload', e => {
    const what = kind === 'prog' ? 'program' : 'simulation';
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Close without saving', 'Cancel'], defaultId: 1, cancelId: 1,
      title: 'ArmCtrl', message: `The open ${what} has unsaved changes.`, detail: 'Close the window without saving them?' });
    if (r === 0) e.preventDefault();
  });
}
function show(w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
function open(kind) {
  if (wins[kind]) { show(wins[kind]); return; }
  const prog = kind === 'prog';
  const win = new BrowserWindow({
    width: prog ? 1280 : 1440, height: prog ? 860 : 900, minWidth: prog ? 800 : 1100, minHeight: prog ? 560 : 700,
    title: prog ? 'ArmCtrl Programming' : 'ArmCtrl', backgroundColor: '#E4E7EB', show: false, webPreferences,
  });
  win.once('ready-to-show', () => { if (!prog) win.maximize(); win.show(); });
  setUp(win, kind);
  win.loadURL(prog ? PROG : MAIN);
}
const wanted = argv => (argv.includes('--programming') ? 'prog' : 'main');

if (firstInstance) app.whenReady().then(() => {
  protocol.handle('app', req => {
    const url = new URL(req.url);
    if (url.host !== 'armctrl') return new Response('Not found', { status: 404 });
    const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const file = path.resolve(ROOT, '.' + rel);
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('Forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });
  Menu.setApplicationMenu(null); // the app has its own menu bar
  open(wanted(process.argv));
});

app.on('second-instance', (e, argv) => { if (app.isReady()) open(wanted(argv)); });
app.on('window-all-closed', () => app.quit());
