// ArmCtrl desktop shell (Electron). The web app is served from the app:// scheme so that the
// Content-Security-Policy ('self'), localStorage and IndexedDB behave as on a web server.
'use strict';
const { app, BrowserWindow, dialog, Menu, net, protocol, shell } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'app://armctrl';

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

const firstInstance = app.requestSingleInstanceLock();
if (!firstInstance) app.quit();

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700,
    title: 'ArmCtrl', backgroundColor: '#E4E7EB', show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // links to web pages open in the default browser; the app never navigates away
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN + '/')) e.preventDefault(); });
  // unsaved changes: the page asks to stay, so show a native question
  win.webContents.on('will-prevent-unload', e => {
    const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Close without saving', 'Cancel'], defaultId: 1, cancelId: 1,
      title: 'ArmCtrl', message: 'The open simulation has unsaved changes.', detail: 'Close ArmCtrl without saving them?' });
    if (r === 0) e.preventDefault();
  });
  win.loadURL(ORIGIN + '/index.html');
  return win;
}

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
  createWindow();
});

app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0];
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});
app.on('window-all-closed', () => app.quit());
