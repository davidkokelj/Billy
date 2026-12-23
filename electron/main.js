// ArmCtrl desktop shell (Electron). The web app is served from the app:// scheme so that the
// Content-Security-Policy ('self'), localStorage and IndexedDB behave as on a web server.
// "ArmCtrl.exe --programming" opens the programming window only (second shortcut of the installer).
'use strict';
const { app, BrowserWindow, dialog, Menu, net, protocol, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'app://armctrl';
const PAGES = {
  main: { url: ORIGIN + '/index.html', title: 'ArmCtrl', width: 1440, height: 900, minWidth: 1100, minHeight: 700, what: 'simulation' },
  prog: { url: ORIGIN + '/programming.html', title: 'ArmCtrl Programming', width: 1280, height: 860, minWidth: 800, minHeight: 560, what: 'program' },
  cell: { url: ORIGIN + '/workstation.html', title: 'ArmCtrl Workstation', width: 1360, height: 860, minWidth: 900, minHeight: 600, what: 'workstation' },
};
// windows that the pages may open themselves
const childKind = url => ['prog', 'cell'].find(k => url === PAGES[k].url || url.startsWith(PAGES[k].url + '?'));
// the simulation goes on while its window is covered or minimised (two monitors, programming window in front)
const webPreferences = { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false };
const wins = { main: null, prog: null, cell: null };
const options = kind => { const { width, height, minWidth, minHeight, title } = PAGES[kind]; return { width, height, minWidth, minHeight, title, backgroundColor: '#E4E7EB', webPreferences }; };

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
    const child = childKind(url);
    if (child) {
      if (wins[child]) { if (child === 'cell' && wins[child].webContents.getURL() !== url) wins[child].loadURL(url); show(wins[child]); return { action: 'deny' }; }
      return { action: 'allow', overrideBrowserWindowOptions: options(child) };
    }
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (child, { url }) => setUp(child, childKind(url) || 'prog'));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) e.preventDefault(); });
  win.webContents.on('will-prevent-unload', e => {
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Close without saving', 'Cancel'], defaultId: 1, cancelId: 1,
      title: 'ArmCtrl', message: `The open ${PAGES[kind].what} has unsaved changes.`, detail: 'Close the window without saving them?' });
    if (r === 0) e.preventDefault();
  });
}
function show(w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
function open(kind) {
  if (wins[kind]) { show(wins[kind]); return; }
  const win = new BrowserWindow({ ...options(kind), show: false });
  win.once('ready-to-show', () => { if (kind === 'main') win.maximize(); win.show(); });
  setUp(win, kind);
  win.loadURL(PAGES[kind].url);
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
