// Own workstations: storage (IndexedDB) shared by all windows, unique names, and the separate workstation window.
// The simulator window also tells the workstation window which simulation is open.
'use strict';
(function () {
  const DB = 'armctrl-cells', STORE = 'cells', CHANNEL = 'armctrl-cells', MAX_NAME = 60;
  const ID_RE = /^[A-Za-z0-9_.-]{1,100}$/, CTRL_RE = /[\u0000-\u001f\u007f]/;

  // ---------- database ----------
  let dbp = null;
  function db() {
    if (!dbp) {
      dbp = new Promise((res, rej) => {
        if (!window.indexedDB) { rej(new Error('This browser does not allow the program to store data.')); return; }
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error || new Error('The own workstations could not be opened.'));
      });
      dbp.catch(() => { dbp = null; }); // try again next time
    }
    return dbp;
  }
  const tx = async (mode, fn) => {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(STORE, mode), req = fn(t.objectStore(STORE));
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error || new Error('The storage reported an error.'));
      t.onabort = () => rej(t.error || new Error('The storage is full or not available.'));
    });
  };

  // ---------- messages between the windows ----------
  const chan = window.BroadcastChannel ? new BroadcastChannel(CHANNEL) : null;
  const me = Math.random().toString(36).slice(2);
  let focus = Date.now();
  const post = m => { if (chan) chan.postMessage(m); };
  function sayOpen() {
    const st = App.state;
    if (!st || !App.Session) return; // only the simulator window has a simulation
    post({ kind: 'sim', from: me, focus, id: st.project ? st.project.id : null, name: st.project ? st.project.name : '' });
  }
  const sims = new Map(); // simulator windows, seen from the workstation window
  if (chan) {
    chan.onmessage = e => {
      const m = e.data;
      if (!m || typeof m !== 'object') return;
      if ((m.kind === 'put' || m.kind === 'remove') && typeof m.id === 'string') App.emit('cells', { id: m.id, kind: m.kind, remote: true });
      else if (m.kind === 'ask') sayOpen();
      else if (m.kind === 'sim' && typeof m.from === 'string') sims.set(m.from, { at: Date.now(), focus: Number(m.focus) || 0, id: ID_RE.test(m.id) ? m.id : null, name: String(m.name || '').slice(0, 80) });
      else if (m.kind === 'bye') sims.delete(m.from);
    };
    window.addEventListener('focus', () => { focus = Date.now(); sayOpen(); });
    window.addEventListener('pagehide', () => { if (App.state) post({ kind: 'bye', from: me }); });
    App.on('project', sayOpen);
  }
  // the simulation that is open in the simulator window used last: { id, name } or null
  function openSim() {
    let b = null; const now = Date.now();
    sims.forEach((s, k) => {
      if (now - s.at > 4000) { sims.delete(k); return; }
      if (s.id && (!b || s.focus > b.focus)) b = s;
    });
    return b ? { id: b.id, name: b.name } : null;
  }
  function notify(id, kind) { post({ id, kind }); App.emit('cells', { id, kind, remote: false }); }

  // ---------- helpers ----------
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const isDate = v => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));
  const isId = v => typeof v === 'string' && ID_RE.test(v) && !(v in {});
  const time = r => Date.parse(r.modifiedAt) || 0;
  function newId() {
    const r = new Uint32Array(2); crypto.getRandomValues(r);
    return 'cell-' + Date.now().toString(36) + '-' + r[0].toString(36) + r[1].toString(36);
  }
  function nameError(s) {
    if (typeof s !== 'string' || !s.trim()) return 'Enter a name.';
    if (s.trim().length > MAX_NAME) return `The name can have at most ${MAX_NAME} characters.`;
    if (CTRL_RE.test(s)) return 'The name contains characters that are not allowed.';
    if (App.Cell.TEMPLATES.some(t => t.name.toLowerCase() === s.trim().toLowerCase())) return 'This is the name of a ready-made workstation. Choose another name.';
    return null;
  }
  function validate(o) {
    if (!isObj(o)) return 'This is not a workstation.';
    if (!isId(o.id)) return 'The workstation id is not valid.';
    const e = nameError(o.name); if (e) return e;
    if (!isDate(o.modifiedAt)) return 'The date of the workstation is not valid.';
    return App.Cell.validate(o.cell);
  }

  // ---------- library ----------
  const list = async () => (await tx('readonly', s => s.getAll())).filter(r => !validate(r)).sort((a, b) => time(b) - time(a));
  async function get(id) { const r = await tx('readonly', s => s.get(String(id))); return r && !validate(r) ? r : null; }
  // stores { id?, name, cell }; returns the stored record
  async function put(rec) {
    if (!isObj(rec)) throw new Error('This is not a workstation.');
    const name = String(rec.name == null ? '' : rec.name).trim(), bad = App.Cell.validate(rec.cell);
    if (bad) throw new Error(bad);
    const r = { id: rec.id || newId(), name, cell: Object.assign(App.Cell.clean(rec.cell), { name }), modifiedAt: new Date().toISOString() };
    const e = validate(r); if (e) throw new Error(e);
    const d = await db(), low = name.toLowerCase();
    // name check and write in one transaction, so that two windows can't store the same name
    await new Promise((res, rej) => {
      const t = d.transaction(STORE, 'readwrite'), s = t.objectStore(STORE), q = s.getAll();
      let dup = false;
      q.onsuccess = () => {
        dup = q.result.some(x => x.id !== r.id && String(x.name).toLowerCase() === low);
        if (dup) t.abort(); else s.put(r);
      };
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error || new Error('The workstation could not be stored.'));
      t.onabort = () => rej(dup ? new Error(`A workstation named "${name}" already exists.`) : t.error || new Error('The storage is full or not available.'));
    });
    notify(r.id, 'put');
    return r;
  }
  async function remove(id) { await tx('readwrite', s => s.delete(String(id))); notify(String(id), 'remove'); }
  async function uniqueName(base) {
    const used = new Set((await list().catch(() => [])).map(r => r.name.toLowerCase()).concat(App.Cell.TEMPLATES.map(t => t.name.toLowerCase())));
    const b = String(base || '').replace(new RegExp(CTRL_RE.source, 'g'), ' ').trim().slice(0, MAX_NAME) || 'My workstation';
    if (!used.has(b.toLowerCase())) return b;
    const stem = b.replace(/ \d+$/, '').slice(0, MAX_NAME - 5).trim();
    for (let i = 2; ; i++) if (!used.has(`${stem} ${i}`.toLowerCase())) return `${stem} ${i}`;
  }
  async function duplicate(id) {
    const r = await get(id);
    if (!r) throw new Error('The workstation no longer exists.');
    return put({ name: await uniqueName(r.name), cell: r.cell });
  }

  // ---------- drawing without a simulation ----------
  // the part of App.World that the viewer reads; for pictures and for the workstation window
  function view(cell, tool = null) {
    return { cell, tool, opening: 80, arc: false, welds: [], version: 0, items: cell.objects.map(o => ({ id: o.id, name: o.name, o, T: App.Cell.pose(o) })) };
  }

  // ---------- workstation window ----------
  // opt: { mode: 'new' | 'own' | 'sim', id?, robotId? }; returns true when the window was opened
  let win = null;
  async function edit(opt = {}) {
    if (!(await App.Auth.requireEng())) return false;
    const p = App.state && App.state.project, q = new URLSearchParams({ mode: ['new', 'own', 'sim'].includes(opt.mode) ? opt.mode : 'new' });
    const id = opt.id || (opt.mode === 'sim' && p ? p.id : null), robot = opt.robotId || (p && p.robotId);
    if (opt.mode === 'sim' && !p) { App.toast('Open a simulation first.', 'warn'); return false; }
    if (id) q.set('id', id);
    if (robot) q.set('robot', robot);
    if (win && !win.closed && !/Electron/.test(navigator.userAgent)) { let same = false; try { same = win.location.search === '?' + q; } catch (e) { /* another page */ } if (same) { win.focus(); return true; } } // nothing is loaded again
    const w = window.open('workstation.html?' + q, 'armctrl-workstation', `popup,width=${Math.min(1360, screen.availWidth)},height=${Math.min(860, screen.availHeight)}`);
    if (!w && !/Electron/.test(navigator.userAgent)) { App.toast('The browser blocked the new window. Allow pop-up windows for this page and try again.', 'warn', 7000); return false; }
    if (w) { win = w; w.focus(); } // the desktop program answers null when it brings a window to the front that was open already
    return true;
  }

  App.Cells = { list, get, put, remove, duplicate, uniqueName, nameError, validate, view, edit, openSim, ask: () => post({ kind: 'ask' }) };
})();
