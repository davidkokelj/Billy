// Start screen (backstage): recent simulations, new simulation dialog, own workstations, files and imported models.
// App.Thumb: pictures of robots and workstations.
'use strict';
(function () {
  const { $, $$, esc, fmt } = App;
  const ic = n => App.icon(n);
  const tick = () => new Promise(r => setTimeout(r, 0));
  const errText = e => String((e && e.message) || e);

  // ---------- robot pictures ----------
  const thumbs = new Map();
  let tv = null, tvDead = false;
  function thumbViewer() {
    if (tv || tvDead) return tv;
    const host = document.createElement('div');
    host.className = 'st-thumbhost';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:320px;height:240px;overflow:hidden;pointer-events:none';
    try {
      // built while detached: the radio buttons of its display menu must not join the group of the main viewer
      const v = new App.Viewer(host);
      v.nav.remove();
      Object.assign(v.disp, { grid: false, reach: false, labels: false, frames: false });
      document.body.appendChild(host);
      v.resize();
      tv = v;
    } catch (e) { tvDead = true; host.remove(); console.warn('No robot pictures:', e); }
    return tv;
  }
  function picture(key, def, world) {
    if (!def) return '';
    if (thumbs.has(key)) return thumbs.get(key);
    const v = thumbViewer();
    if (!v || v.gl.isContextLost()) return '';
    try {
      v.setRobot(App.Robot.create(def));
      v.setWorld(world);
      v.sel = -9; v.hover = -1; // no highlighted link
      v.home(false);
      v.dirty = true;
      v.render();
      const url = v.cv.toDataURL('image/png');
      if (!/^data:image\/png;base64,/.test(url)) return '';
      if (thumbs.size > 200) thumbs.clear();
      thumbs.set(key, url);
      return url;
    } catch (e) { console.warn('Picture failed:', e); return ''; }
  }
  App.Thumb = {
    robot: def => (def ? picture(def.id, def, null) : ''),
    // robot in its workstation; key: name of the picture in the cache
    station: (def, cell, tool, key) => (def ? picture(`${def.id}|${key}`, def, App.Cells.view(cell, tool || null)) : ''),
  };
  // fills the placeholders [data-rid] one after the other so that the screen stays responsive
  async function fillThumbs(root) {
    for (const e of $$('[data-rid]', root)) {
      await tick();
      if (!e.isConnected) continue;
      const def = App.Session.getDef(e.dataset.rid), url = def ? App.Thumb.robot(def) : '';
      e.removeAttribute('data-rid');
      if (url) e.innerHTML = `<img alt="" src="${url}">`;
    }
  }
  const thumbBox = (cls, robotId, url) => (url ? `<span class="${cls}"><img alt="" src="${esc(url)}"></span>` : `<span class="${cls}" data-rid="${esc(robotId)}">${ic('robot')}</span>`);

  // ---------- state ----------
  let root = null, page = 'home', query = '', renderNo = 0, busy = false;
  let dlg = null, dlgToken = 0;
  const visible = () => !!root && !root.hidden;
  const project = () => App.state.project;
  const modalOpen = () => !!document.querySelector('.modal.open');
  const close1 = [{ label: 'Close', value: true, pri: true }];
  const explain = (title, html) => App.Shell.modal(title, html, close1);

  // runs one action at a time and shows unexpected errors
  async function guard(fn) {
    if (busy) return;
    busy = true;
    try { await fn(); }
    catch (e) { console.error(e); App.toast(errText(e), 'error', 8000); }
    finally { busy = false; }
  }

  // ---------- navigation ----------
  const NAV = [
    { id: 'back', icon: 'back', label: 'Back', open: true, act: () => App.Shell.showWorkspace() },
    { id: 'home', icon: 'home', label: 'Home', act: () => setPage('home') },
    { id: 'new', icon: 'new', label: 'New simulation', act: () => openDialog(false) },
    { id: 'open', icon: 'open', label: 'Open file', act: openFile },
    { sep: true },
    { id: 'save', icon: 'save', label: 'Save', open: true, act: () => guard(async () => { if (await App.Session.save()) App.Shell.showWorkspace(); }) },
    { id: 'saveas', icon: 'saveas', label: 'Save as', open: true, act: () => guard(async () => { if (await App.Session.saveAs()) App.Shell.showWorkspace(); }) },
    { id: 'export', icon: 'export', label: 'Export', open: true, act: () => guard(exportProject) },
    { sep: true },
    { id: 'stations', icon: 'cube', label: 'Workstations', act: () => setPage('stations') },
    { id: 'models', icon: 'import', label: 'Import model', act: () => setPage('models') },
    { sep: true },
    { id: 'close', icon: 'close', label: 'Close', open: true, act: () => guard(async () => { if (await App.Session.close()) show('home'); }) },
  ];
  function renderNav() {
    const p = project(), nav = $('.st-nav', root), a = document.activeElement, focused = nav.contains(a) && a.dataset.nav;
    nav.innerHTML = `<div class="st-brand">${ic('robot')}<b>ArmCtrl</b></div>`
      + NAV.map(n => (n.sep ? '<hr>' : `<button type="button" class="st-nb${n.id === page ? ' on' : ''}" data-nav="${n.id}"${n.id === page ? ' aria-current="page"' : ''}${n.open && !p ? ' disabled title="No simulation is open"' : ''}>${ic(n.icon)}<span>${n.label}</span></button>`)).join('')
      + `<div class="st-foot">${p ? `<span class="st-cur" title="${esc(p.name)}">Open: ${esc(p.name)}${App.Session.dirty ? ' *' : ''}</span>` : ''}<span>Version ${esc(App.VERSION)}</span></div>`;
    if (focused) { const b = $(`[data-nav="${focused}"]`, nav); if (b) b.focus(); } // the buttons were rebuilt
  }
  function setPage(p) { page = p; render(); $('.st-main', root).scrollTop = 0; }

  // ---------- pages ----------
  function render() {
    if (!visible()) return;
    renderNav();
    if (page === 'models') renderModels(); else if (page === 'stations') renderStations(); else renderHome();
  }
  function greeting() { const h = new Date().getHours(); return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
  function when(iso) {
    const d = new Date(iso), now = new Date(), days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return days === 0 ? `Today ${t}` : days === 1 ? `Yesterday ${t}` : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  async function renderHome() {
    const no = ++renderNo, list = await App.Projects.list();
    if (no !== renderNo || !visible() || page !== 'home') return;
    const main = $('.st-main', root), hadFocus = document.activeElement && document.activeElement.id === 'stSearch';
    if (list.length <= 6) query = '';
    main.innerHTML = `<div class="st-page">
      <h1>${greeting()}</h1>
      <button type="button" class="st-newcard" id="stNew"><span class="st-newic">${ic('new')}</span><span><b>New simulation</b><span class="st-sub">Choose a robot, a workstation and a program</span></span></button>
      <div class="st-lhead"><h2>Recent simulations</h2>${list.length > 6 ? `<input type="search" id="stSearch" class="st-text" placeholder="Search" aria-label="Search simulations" value="${esc(query)}">` : ''}</div>
      <div class="st-list" id="stList"></div></div>`;
    $('#stNew', main).addEventListener('click', () => openDialog(false));
    const s = $('#stSearch', main);
    if (s) {
      s.addEventListener('input', () => { query = s.value; renderList(list); });
      if (hadFocus) { s.focus(); s.setSelectionRange(query.length, query.length); }
    }
    renderList(list);
  }
  const stationName = r => (r.cell && r.cell.name) || 'Empty floor';
  function renderList(list) {
    const box = $('#stList', root), p = project();
    if (!box) return;
    if (App.Projects.storageError) { box.innerHTML = `<p class="st-empty">Saved simulations cannot be read on this computer: ${esc(App.Projects.storageError)}</p>`; return; }
    if (!list.length) { box.innerHTML = '<p class="st-empty">No simulations yet. Create a new simulation or open a file.</p>'; return; }
    const q = query.trim().toLowerCase(), rows = q ? list.filter(r => (r.name + ' ' + r.robotName + ' ' + stationName(r)).toLowerCase().includes(q)) : list;
    if (!rows.length) { box.innerHTML = `<p class="st-empty">No simulation matches "${esc(query.trim())}".</p>`; return; }
    box.innerHTML = `<div class="st-rhead"><span></span><span>Name</span><span>Robot</span><span class="st-cell">Workstation</span><span>Modified</span><span></span></div>` + rows.map(r => {
      const has = !!App.Session.getDef(r.robotId);
      return `<div class="st-rec" data-id="${esc(r.id)}">
        <button type="button" class="st-open" title="Open ${esc(r.name)}">${thumbBox('st-th', r.robotId, r.thumb)}
          <span class="st-name">${esc(r.name)}${p && p.id === r.id ? '<i class="st-tag">Open</i>' : ''}</span>
          <span class="st-robot">${esc(r.robotName)}${has ? '' : '<i class="st-tag st-miss">Model not installed</i>'}</span>
          <span class="st-cell">${esc(stationName(r))}</span>
          <span class="st-date">${esc(when(r.modifiedAt))}</span></button>
        <span class="st-acts">
          <button type="button" data-a="rename" title="Rename" aria-label="Rename ${esc(r.name)}">${ic('edit')}</button>
          <button type="button" data-a="duplicate" title="Duplicate" aria-label="Duplicate ${esc(r.name)}">${ic('copy')}</button>
          <button type="button" data-a="delete" title="Delete" aria-label="Delete ${esc(r.name)}">${ic('trash')}</button></span></div>`;
    }).join('');
    $$('.st-rec', box).forEach(el => {
      const r = list.find(x => x.id === el.dataset.id);
      $('.st-open', el).addEventListener('click', () => guard(() => openRecord(r.id)));
      $$('[data-a]', el).forEach(b => b.addEventListener('click', () => guard(() => ({ rename, duplicate, delete: removeRecord })[b.dataset.a](r))));
    });
    fillThumbs(box);
  }

  // ---------- recent simulations ----------
  const modelMissing = r => explain('Model not available', `<p>The simulation <b>${esc(r.name)}</b> uses the robot model <b>${esc(r.robotName)}</b>, which is not installed on this computer.</p>
    <p>Ask for a file made with <b>Export</b> on the computer where the model is installed. An exported file contains the model.</p>`);
  async function openRecord(id) {
    const p = project();
    if (p && p.id === id) { App.Shell.showWorkspace(); return; }
    const r = await App.Projects.get(id);
    if (!r) { App.toast('The simulation no longer exists.', 'error'); render(); return; }
    const bad = App.Projects.validate(r);
    if (bad) { await explain('Simulation cannot be opened', `<p>${esc(bad)}</p>`); return; }
    if (!App.Session.getDef(r.robotId)) { await modelMissing(r); return; }
    if (!(await App.Session.confirmLeave())) return;
    if (!(await App.Session.open(r))) App.toast(`"${r.name}" could not be opened.`, 'error', 8000);
  }
  // asks for a new name; use(name) may store it and throws when that is refused. Returns the new name or null
  async function askName(title, old, max, nameError, use = async () => {}) {
    let name = old;
    const check = async () => {
      const v = $('#stRen').value;
      let e = v.trim() === old ? null : nameError(v);
      if (!e && v.trim() !== old) try { await use(v.trim()); } catch (x) { e = errText(x); }
      if (e) { $('#stRenE').textContent = e; $('#stRen').focus(); return false; }
      name = v.trim();
      return true;
    };
    const done = App.Shell.modal(title, `<input type="text" id="stRen" maxlength="${max}" aria-label="Name" value="${esc(old)}"><div class="msg err" id="stRenE" role="alert"></div>`,
      [{ label: 'Cancel', value: false }, { label: 'Rename', value: true, pri: true, check }]);
    const inp = $('#stRen');
    if (inp) { inp.focus(); inp.select(); }
    return (await done) && name !== old ? name : null;
  }
  async function rename(r) {
    const name = await askName('Rename simulation', r.name, 80, App.Projects.nameError);
    if (!name) return;
    const cur = await App.Projects.get(r.id);
    if (!cur) { App.toast('The simulation no longer exists.', 'error'); render(); return; }
    cur.name = name;
    await App.Projects.put(cur);
    const p = project();
    if (p && p.id === r.id) { p.name = name; App.emit('project'); } else render();
  }
  async function duplicate(r) {
    const c = await App.Projects.duplicate(r.id);
    App.toast(`"${c.name}" created.`, 'ok');
    render();
  }
  async function removeRecord(r) {
    const p = project();
    if (p && p.id === r.id) { await explain('Simulation is open', '<p>Close this simulation before you delete it.</p>'); return; }
    if (!(await App.Shell.confirm('Delete simulation', `Delete <b>${esc(r.name)}</b> from this computer? This cannot be undone.`, 'Delete'))) return;
    await App.Projects.remove(r.id);
    render();
  }

  // ---------- files ----------
  async function openFile() {
    // not inside guard(): a file dialog that never reports back must not block the other buttons
    const f = (await App.pickFiles({ accept: '.json,.armctrl' }))[0];
    if (f) await guard(() => openFromFile(f));
  }
  async function openFromFile(f) {
    let res;
    try { res = App.Projects.fromFile(await f.text()); }
    catch (e) { await explain('File cannot be opened', `<p><b>${esc(f.name)}</b></p><p>${esc(errText(e))}</p>`); return; }
    const { record, def, subs } = res;
    const local = App.Session.getDef(record.robotId);
    if (!local && !def) { await modelMissing(record); return; }
    if (!(await App.Session.confirmLeave())) return;
    if (!local) {
      try { await App.Store.putRobot(def); }
      catch (e) { App.toast('The robot model in the file could not be stored: ' + errText(e), 'error', 8000); return; }
      await App.Session.refreshRobots();
    }
    if (subs.length) {
      const src = record.program ? record.program.src : '';
      try { await App.Programs.addSubs(subs, record.program, record.robotId, record.robotName); }
      catch (e) { App.toast('The called programs in the file could not be stored: ' + errText(e), 'warn', 8000); }
      if (record.program && record.program.src !== src) record.program.id = null; // no longer the text of the library
    }
    await storeRecord(record);
    if (!(await App.Session.open(record))) App.toast(`"${record.name}" could not be opened.`, 'error', 8000);
  }
  // a new simulation can still be used when the browser refuses to store it
  async function storeRecord(rec) {
    try { await App.Projects.put(rec); return true; }
    catch (e) { App.toast('The simulation could not be saved on this computer: ' + errText(e), 'warn', 8000); return false; }
  }
  async function exportProject() {
    if (!project()) return;
    if (App.Session.dirty) {
      if (!(await App.Shell.confirm('Save changes', 'The simulation has unsaved changes. Save it and export?', 'Save and export'))) return;
      if (!(await App.Session.save())) return;
    }
    const p = project(), rec = (await App.Projects.get(p.id).catch(() => null)) || p;
    const file = rec.name.replace(/[\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '') || 'simulation';
    let subs = [];
    if (rec.program) try { subs = (await App.Programs.closure(Object.assign({ robotId: rec.robotId }, rec.program))).list; } catch (e) { App.toast('The called programs could not be added to the file: ' + errText(e), 'warn', 8000); }
    const saved = await App.saveText(file + '.armctrl', App.Projects.toFile(rec, App.Session.getDef(rec.robotId), subs), 'application/json', 'armctrl');
    if (saved) App.toast(`Exported as ${saved}.`, 'ok');
  }

  // ---------- own workstations ----------
  const countText = c => (c.objects.length ? `${c.objects.length} object${c.objects.length > 1 ? 's' : ''}` : 'No objects') + (c.frames.length ? `, ${c.frames.length} user frame${c.frames.length > 1 ? 's' : ''}` : '');
  const thumbDef = () => { const L = App.Session.robots(); return (L.find(x => x.id === App.Store.ls.get('start.robot')) || L[0] || {}).def; };
  async function renderStations() {
    const no = ++renderNo;
    let list = [], bad = '';
    try { list = await App.Cells.list(); } catch (e) { bad = errText(e); }
    if (no !== renderNo || !visible() || page !== 'stations') return;
    const main = $('.st-main', root);
    main.innerHTML = `<div class="st-page">
      <h1>Workstations</h1>
      <p class="st-p">A workstation contains the objects around the robot, for example tables, fixtures, workpieces and user frames. Your own workstations can be chosen for every new simulation.</p>
      <div class="st-btns"><button type="button" class="pri" id="stCellNew">New workstation…</button></div>
      <h2>Own workstations</h2>
      <div class="st-list">${bad ? `<p class="st-empty">Own workstations cannot be read on this computer: ${esc(bad)}</p>` : !list.length ? '<p class="st-empty">No own workstations yet.</p>'
    : '<div class="st-rhead st-ownh"><span></span><span>Name</span><span>Contents</span><span>Modified</span><span></span></div>' + list.map(r => `<div class="st-rec st-own" data-id="${esc(r.id)}">
        <button type="button" class="st-open" title="Edit ${esc(r.name)}"><span class="st-th">${ic('cube')}</span><span class="st-name">${esc(r.name)}</span><span class="st-robot">${esc(countText(r.cell))}</span><span class="st-date">${esc(when(r.modifiedAt))}</span></button>
        <span class="st-acts"><button type="button" data-a="rename" title="Rename" aria-label="Rename ${esc(r.name)}">${ic('edit')}</button>
          <button type="button" data-a="duplicate" title="Duplicate" aria-label="Duplicate ${esc(r.name)}">${ic('copy')}</button>
          <button type="button" data-a="delete" title="Delete" aria-label="Delete ${esc(r.name)}">${ic('trash')}</button></span></div>`).join('')}</div></div>`;
    $('#stCellNew', main).addEventListener('click', () => guard(() => App.Cells.edit({ mode: 'new' })));
    $$('.st-own', main).forEach(el => {
      const r = list.find(x => x.id === el.dataset.id), acts = {
        rename: () => askName('Rename workstation', r.name, 60, App.Cells.nameError, async name => { const c = await App.Cells.get(r.id); if (!c) throw new Error('The workstation no longer exists.'); await App.Cells.put({ id: c.id, name, cell: c.cell }); }),
        duplicate: async () => { const c = await App.Cells.duplicate(r.id); App.toast(`"${c.name}" created.`, 'ok'); },
        delete: async () => { if (await App.Shell.confirm('Delete workstation', `Delete <b>${esc(r.name)}</b> from this computer? This cannot be undone. Simulations that use it keep their own copy.`, 'Delete')) await App.Cells.remove(r.id); },
      };
      $('.st-open', el).addEventListener('click', () => guard(() => App.Cells.edit({ mode: 'own', id: r.id })));
      $$('[data-a]', el).forEach(b => b.addEventListener('click', () => guard(async () => { if (await App.Shell.requireEng()) await acts[b.dataset.a](); })));
    });
    for (const r of list) {
      await tick();
      const e = no === renderNo && $$('.st-own', main).find(x => x.dataset.id === r.id); if (!e) return;
      const url = App.Thumb.station(thumbDef(), r.cell, null, r.id + r.modifiedAt);
      if (url) $('.st-th', e).innerHTML = `<img alt="" src="${url}">`;
    }
  }

  // ---------- imported models ----------
  const reachText = def => `${fmt(def.reach * 1000, 0)} mm reach`;
  function renderModels() {
    ++renderNo; // cancels a home page that is still loading
    const main = $('.st-main', root), imp = App.Session.robots().filter(r => r.source === 'urdf'), p = project();
    main.innerHTML = `<div class="st-page">
      <h1>Import model</h1>
      <p class="st-p">Add your own robot arm from a URDF description. Select the folder that contains the <b>.urdf</b> file and its <b>STL</b> or <b>OBJ</b> meshes (sub-folders are included), or select all these files together.</p>
      <p class="st-p hint">Only 6-axis arms are supported for now. Xacro and COLLADA (.dae) files are not supported.</p>
      <div class="st-btns"><button type="button" class="pri" id="stDir">Select folder…</button><button type="button" id="stFiles">Select files…</button></div>
      <h2>Imported models</h2>
      <div class="st-list">${imp.length ? imp.map(r => `<div class="st-mod" data-id="${esc(r.id)}">${thumbBox('st-th', r.id, '')}
        <span class="st-name">${esc(r.name)}${p && p.robotId === r.id ? '<i class="st-tag">In use</i>' : ''}</span><span class="st-robot">${reachText(r.def)}</span>
        <span class="st-date">${r.def.importedAt ? 'Imported ' + esc(when(r.def.importedAt)) : ''}</span>
        <button type="button" class="sm" data-rm>Remove</button></div>`).join('') : '<p class="st-empty">No imported models.</p>'}</div></div>`;
    const imported = async dir => { if (await importModel(dir)) render(); };
    $('#stDir', main).addEventListener('click', () => imported(true));
    $('#stFiles', main).addEventListener('click', () => imported(false));
    $$('.st-mod', main).forEach(el => $('[data-rm]', el).addEventListener('click', () => guard(() => removeModel(imp.find(r => r.id === el.dataset.id)))));
    fillThumbs(main);
  }

  // returns the id of the new model or null
  async function importModel(dir) {
    if (busy || !(await App.Shell.requireEng())) return null;
    const files = await App.pickFiles(dir ? { directory: true, multiple: true } : { multiple: true, accept: '.urdf,.stl,.obj' });
    let id = null;
    if (files.length) await guard(async () => { id = await importFiles(files); });
    return id;
  }
  async function importFiles(files) {
    const only6 = n => `Only 6-axis arms are supported for now. This model has ${n}.`;
    let res = null, error = null;
    App.Shell.modal('Importing model', '<div class="prog" id="stImp" role="status">Reading files…</div>', []);
    try {
      res = await App.Urdf.importFiles(files, m => { const e = $('#stImp'); if (e) e.textContent = m; });
      const n = App.Robot.create(res.def).n;
      error = n !== 6 ? only6(n) : App.Projects.checkDef(res.def);
    } catch (e) {
      const m = /has (\d+) movable joints/.exec(errText(e));
      error = m ? only6(m[1]) : errText(e);
    }
    App.Shell.closeModal(null);
    if (error) { await explain('Import failed', `<div class="report"><span class="err">${esc(error)}</span></div>`); return null; }
    const r = res.report, def = res.def;
    const ok = await App.Shell.modal('Import report', `<div class="report"><div><b>${esc(r.name)}</b></div>
      <div>${r.links} links, ${r.dofs.length} axes: ${r.dofs.map(esc).join(', ')}</div>
      <div>${r.meshes} mesh file(s), ${Math.round(r.triangles).toLocaleString('en')} triangles, estimated ${reachText(def)}</div>
      ${r.warnings.length ? `<div><b>Warnings</b><ul>${r.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : '<div>No warnings.</div>'}</div>
      <p>Add this model?</p>`, [{ label: 'Cancel', value: false }, { label: 'Add model', value: true, pri: true }]);
    if (!ok) return null;
    try { await App.Store.putRobot(def); }
    catch (e) { App.toast('The model could not be stored: ' + errText(e), 'error', 8000); return null; }
    await App.Session.refreshRobots();
    App.toast(`Model "${def.name}" imported.`, 'ok');
    return def.id;
  }
  async function removeModel(r) {
    if (!(await App.Shell.requireEng())) return;
    const p = project();
    if (p && p.robotId === r.id) { await explain('Model is in use', '<p>The open simulation uses this model. Close the simulation before you remove the model.</p>'); return; }
    const users = (await App.Projects.list()).filter(x => x.robotId === r.id);
    const warn = users.length ? `<br><br><b>${users.length} saved simulation${users.length > 1 ? 's use' : ' uses'} this model</b> and cannot be opened without it: ${users.slice(0, 5).map(x => esc(x.name)).join(', ')}${users.length > 5 ? '…' : ''}.` : '';
    if (!(await App.Shell.confirm('Remove model', `Remove the imported model <b>${esc(r.name)}</b> from this computer? This cannot be undone.${warn}`, 'Remove'))) return;
    await App.Store.deleteRobot(r.id);
    [...thumbs.keys()].filter(k => k === r.id || String(k).startsWith(r.id + '|')).forEach(k => thumbs.delete(k));
    await App.Session.refreshRobots();
    App.toast(`Model "${r.name}" removed.`, 'ok');
    render();
  }

  // ---------- new simulation dialog ----------
  const seg = (key, label, items, val) => `<div class="st-opt"><span class="st-ol" id="stL-${key}">${label}</span><div class="seg" role="group" aria-labelledby="stL-${key}" data-seg="${key}">${items.map(([v, l]) => `<button type="button" data-v="${v}" class="${v === val ? 'on' : ''}" aria-pressed="${v === val}">${l}</button>`).join('')}</div></div>`;

  // fromWorkspace: the start screen was opened only for this dialog, so Cancel returns to the workspace
  async function openDialog(fromWorkspace) {
    if (dlg) return;
    const token = ++dlgToken, names = new Set((await App.Projects.list()).map(r => r.name.toLowerCase()));
    if (dlg || token !== dlgToken || !visible()) return;
    let i = 1;
    while (names.has(`simulation ${i}`)) i++;
    const last = App.Store.ls.get('start.robot'), robots = App.Session.robots();
    const o = { fromWorkspace, opener: document.activeElement, robotId: (robots.find(r => r.id === last) || robots[0] || {}).id, speed: '50', st: 't:pick', own: [], start: 'demo', demo: null, tool: 'none' };
    o.own = await App.Cells.list().catch(() => []);
    if (dlg || token !== dlgToken || !visible()) return;
    const w = document.createElement('div');
    w.className = 'st-dlgwrap'; w.tabIndex = -1;
    w.innerHTML = `<div class="st-dlg" role="dialog" aria-modal="true" aria-labelledby="stDlgT">
      <header><h2 id="stDlgT">New simulation</h2><button type="button" class="st-x" data-x aria-label="Cancel" title="Cancel">${ic('close')}</button></header>
      <div class="st-dbody"><div class="st-col">
        <div class="st-opt"><label class="st-ol" for="stName">Name</label><div><input type="text" class="st-text" id="stName" maxlength="80" autocomplete="off" spellcheck="false" value="Simulation ${i}"><div class="msg err" id="stNameE" role="alert"></div></div></div>
        <h3>Robot</h3>
        <div class="st-models" id="stModels" role="group" aria-label="Robot model"></div>
        <div class="st-detail" id="stDetail" aria-live="polite"></div>
        <div class="st-opt"><label class="st-ol" for="stPay">Payload</label><div><div class="st-pay"><div class="in" id="stPayW"><input type="text" inputmode="decimal" id="stPay" autocomplete="off" value="0"><span class="u">kg</span></div><span class="hint" id="stPayH"></span></div><div class="msg err" id="stPayE" role="alert"></div></div></div>
        ${seg('speed', 'Speed limit', [['25', '25 %'], ['50', '50 %'], ['100', '100 %']], o.speed)}
        <p class="st-on hint">Percentage of the joint speed limits of the robot.</p>
      </div><div class="st-col">
        <h3>Workstation</h3>
        <div class="st-models" id="stCells" role="group" aria-label="Workstation"></div>
        <div class="st-detail st-one" id="stCellD" aria-live="polite"></div>
        <h3>Program</h3>
        ${seg('start', 'Start with', [['demo', 'Demo program'], ['empty', 'Empty program']], o.start)}
        <div id="stProg"></div>
      </div></div>
      <footer><button type="button" data-x>Cancel</button><button type="button" class="pri" id="stCreate">Create</button></footer></div>`;
    root.appendChild(w);
    dlg = { w, o };
    renderCards(); renderCells(); renderProg();
    $$('[data-x]', w).forEach(b => b.addEventListener('click', cancelDialog));
    $$('[data-seg]', w).forEach(g => g.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.disabled) return;
      o[g.dataset.seg] = b.dataset.v;
      setSeg(g, b.dataset.v);
      if (g.dataset.seg === 'start') renderProg();
    }));
    $('#stProg', w).addEventListener('click', e => {
      const d = e.target.closest('[data-demo]'), t = e.target.closest('[data-tool]');
      if (d) { o.demo = d.dataset.demo; renderProg(); $('.st-demo.on', w).focus(); } else if (t) { o.tool = t.dataset.tool; renderProg(); $(`[data-tool="${o.tool}"]`, w).focus(); }
    });
    const create = () => guard(createSimulation);
    $('#stCreate', w).addEventListener('click', create);
    $('#stName', w).addEventListener('input', () => { $('#stNameE', w).textContent = ''; });
    $('#stPay', w).addEventListener('input', () => readPayload());
    w.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); create(); }
      else if (e.key === 'Tab') {
        const f = $$('button:not(:disabled), input', w), a = document.activeElement;
        if (e.shiftKey && (a === f[0] || a === w)) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });
    const n = $('#stName', w); n.focus(); n.select();
  }
  function renderCards() {
    const { w, o } = dlg, box = $('#stModels', w), robots = App.Session.robots();
    if (!robots.some(r => r.id === o.robotId)) o.robotId = robots.length ? robots[0].id : null;
    box.innerHTML = robots.map(r => `<button type="button" class="st-card" data-id="${esc(r.id)}">${thumbBox('st-cth', r.id, '')}<b>${esc(r.name)}</b><span class="st-sub">${r.source === 'urdf' ? 'Imported' : 'Library'}</span></button>`).join('')
      + `<button type="button" class="st-card st-cimp" id="stCardImp"><span class="st-cth">${ic('import')}</span><b>Import model…</b><span class="st-sub">URDF folder</span></button>`;
    $$('[data-id]', box).forEach(b => b.addEventListener('click', () => { o.robotId = b.dataset.id; selectCard(); }));
    $('#stCardImp', box).addEventListener('click', async () => {
      const d = dlg, id = await importModel(true);
      if (id && page === 'models') render();
      if (!dlg || dlg !== d) return;
      if (id) { o.robotId = id; renderCards(); }
      ($('.st-card.on', box) || w).focus(); // the message window took the focus
    });
    selectCard();
    fillThumbs(box);
  }
  const setSeg = (g, v) => $$('button', g).forEach(x => { const on = x.dataset.v === v; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });

  // ready-made and own workstations; st = 't:<template>' or 'o:<id>'
  function renderCells() {
    const { w, o } = dlg, box = $('#stCells', w), card = (st, name, sub) => `<button type="button" class="st-card" data-st="${esc(st)}"><span class="st-cth">${ic('cube')}</span><b>${esc(name)}</b><span class="st-sub">${esc(sub)}</span></button>`;
    if (o.st[0] === 'o' && !o.own.some(r => 'o:' + r.id === o.st)) o.st = 't:pick';
    box.innerHTML = App.Cell.TEMPLATES.map(t => card('t:' + t.id, t.name, 'Ready-made')).join('')
      + `<button type="button" class="st-card st-cimp" id="stCellOwn" title="Opens the workstation window (engineer level)"><span class="st-cth">${ic('new')}</span><b>Create own…</b><span class="st-sub">In a separate window</span></button>`
      + o.own.map(r => card('o:' + r.id, r.name, 'Own')).join('');
    $$('[data-st]', box).forEach(b => b.addEventListener('click', () => { o.st = b.dataset.st; selectCell(); renderProg(); }));
    $('#stCellOwn', box).addEventListener('click', async () => {
      const d = dlg, ok = await App.Cells.edit({ mode: 'new', robotId: o.robotId });
      if (dlg !== d) return;
      if (ok) $('#stCellD', w).textContent = 'Save the workstation in the other window. It is then selected here.'; else ($('#stCellOwn', w) || w).focus();
    });
    selectCell(); cellThumbs();
  }
  function selectCell() {
    const { w, o } = dlg, t = App.Cell.TEMPLATES.find(x => 't:' + x.id === o.st), r = o.own.find(x => 'o:' + x.id === o.st);
    $$('[data-st]', w).forEach(b => { const on = b.dataset.st === o.st; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    $('#stCellD', w).textContent = t ? t.description : r ? `Own workstation: ${countText(r.cell)}.` : '';
  }
  // the ready-made workstations are placed for the reach of the robot, so the pictures follow the robot
  let picNo = 0;
  async function cellThumbs() {
    const no = ++picNo, d = dlg, def = App.Session.getDef(d.o.robotId); if (!def) return;
    let rb = null;
    for (const b of $$('[data-st]', d.w)) {
      await tick();
      if (no !== picNo || dlg !== d) return;
      const [k, id] = [b.dataset.st[0], b.dataset.st.slice(2)], own = k === 'o' && d.o.own.find(r => r.id === id);
      const cell = own ? own.cell : App.Cell.template(id, rb || (rb = App.Robot.create(def))), url = App.Thumb.station(def, cell, null, own ? id + own.modifiedAt : id);
      if (url) $('.st-cth', b).innerHTML = `<img alt="" src="${url}">`;
    }
  }
  // a workstation was saved, renamed or deleted, possibly in the workstation window
  async function cellsChanged() {
    if (page === 'stations') render();
    const d = dlg; if (!d) return;
    const old = new Set(d.o.own.map(r => r.id)), own = await App.Cells.list().catch(() => null);
    if (dlg !== d || !own) return;
    const fresh = own.find(r => !old.has(r.id));
    d.o.own = own;
    if (fresh) d.o.st = 'o:' + fresh.id;
    renderCells(); renderProg();
    if (fresh) { const c = $('#stCells .st-card.on', d.w); if (c) c.scrollIntoView({ block: 'nearest' }); }
  }

  // demo programs that fit the chosen workstation; a demo without a workstation fits all
  function demosFor(st) {
    const L = App.Demos && Array.isArray(App.Demos.LIST) ? App.Demos.LIST : [{ id: '', name: 'Demo program', text: 'Short motions around the home position.', cell: null }];
    return L.filter(d => !d.cell || d.cell === 'any' || 't:' + d.cell === st || (Array.isArray(d.cell) && d.cell.some(c => 't:' + c === st)));
  }
  const TOOLS = [['none', 'None'], ['gripper', 'Gripper'], ['torch', 'Welding torch']];
  function renderProg() {
    const { w, o } = dlg, box = $('#stProg', w), L = demosFor(o.st), g = $('[data-seg=start]', w), demoB = $('[data-v=demo]', g);
    demoB.disabled = !L.length; demoB.title = L.length ? '' : 'No demo program fits this workstation';
    const start = L.length ? o.start : 'empty';
    setSeg(g, start);
    if (start === 'demo') {
      const cur = L.find(d => d.id === o.demo) || L[0];
      o.demo = cur.id;
      box.innerHTML = `<div class="st-demos" role="group" aria-label="Demo program">${L.map(d => `<button type="button" class="st-demo${d === cur ? ' on' : ''}" data-demo="${esc(d.id)}" aria-pressed="${d === cur}"><b>${esc(d.name)}</b><span>${esc(d.text || '')}</span></button>`).join('')}</div>`;
    } else {
      box.innerHTML = `${L.length ? '' : '<p class="st-on hint">No demo program fits this workstation.</p>'}<div class="st-opt"><span class="st-ol" id="stL-tool">Tool</span><div class="seg" role="group" aria-labelledby="stL-tool">${TOOLS.map(([k, l]) => `<button type="button" data-tool="${k}" class="${k === o.tool ? 'on' : ''}" aria-pressed="${k === o.tool}">${l}</button>`).join('')}</div></div>
        <p class="st-on hint">${o.tool === 'none' ? 'A tool can also be added later in the model tree.' : 'The tool centre point (TCP) is not set. Set it in the model tree before you program.'}</p>`;
    }
  }
  function selectCard() {
    const { w, o } = dlg, def = App.Session.getDef(o.robotId);
    $$('.st-card[data-id]', w).forEach(b => { const on = b.dataset.id === o.robotId; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    if ($('[data-st]', w)) cellThumbs();
    if (!def) { $('#stDetail', w).textContent = ''; return; }
    const deg = x => fmt(x * App.R2D, 0).replace('-', '−');
    const joints = def.bodies.filter(b => b.joint && b.joint.type !== 'fixed').map((b, k) => `<span title="${esc(b.joint.name)}">J${k + 1} ${deg(b.joint.lo)}…${deg(b.joint.hi)}°</span>`).join('');
    $('#stDetail', w).innerHTML = `<div><b>${esc(def.name)}</b>: ${reachText(def)}, ${def.payloadMax ? `${def.payloadMax} kg rated payload` : 'rated payload not specified'}</div><div class="st-joints">${joints}</div>`;
    $('#stPayH', w).textContent = def.payloadMax ? `0 to ${def.payloadMax} kg (rated)` : '0 to 1000 kg';
    readPayload();
  }
  // payload in kg, or null when it is not valid (the message is shown next to the field)
  function readPayload() {
    const { w, o } = dlg, def = App.Session.getDef(o.robotId), max = (def && def.payloadMax) || 1000;
    const s = $('#stPay', w).value.trim().replace(',', '.'), v = s === '' ? NaN : Number(s);
    const e = !Number.isFinite(v) ? 'Enter a number.' : v < 0 || v > max ? `The payload must be between 0 and ${max} kg.` : '';
    $('#stPayE', w).textContent = e;
    $('#stPayW', w).classList.toggle('bad', !!e);
    return e ? null : v;
  }
  async function createSimulation() {
    if (!dlg) return;
    const { w, o } = dlg, nameEl = $('#stName', w), ne = App.Projects.nameError(nameEl.value), payload = readPayload();
    $('#stNameE', w).textContent = ne || '';
    if (ne) { nameEl.focus(); return; }
    if (payload === null) { $('#stPay', w).focus(); return; }
    const def = App.Session.getDef(o.robotId);
    if (!def) { App.toast('Select a robot model.', 'warn'); return; }
    // the present state of the workstation; it may have been changed or deleted in the workstation window
    let cell, demo = null;
    if (o.st[0] === 'o') {
      const r = await App.Cells.get(o.st.slice(2)).catch(() => null);
      if (!r) { App.toast('This workstation no longer exists. Choose another one.', 'warn', 6000); await cellsChanged(); return; }
      cell = r.cell;
    } else cell = App.Cell.template(o.st.slice(2), App.Robot.create(def));
    if (o.start === 'demo') { const L = demosFor(o.st); demo = L.find(d => d.id === o.demo) || L[0] || null; }
    const tools = [];
    if (demo) (demo.tools || []).forEach(t => { const x = App.Tools.create(typeof t === 'string' ? t : t.type); x.tcp = App.Tools.tip(x); x.set = true; tools.push(x); });
    else if (o.tool !== 'none') tools.push(App.Tools.create(o.tool));
    const rec = App.Projects.create({ name: nameEl.value, robotId: def.id, robotName: def.name, payload, speedPct: +o.speed, demo: !!demo, demoId: demo ? demo.id : null, cell, tools, tool: tools.length ? 1 : 0 });
    if (!(await App.Session.confirmLeave())) { if (dlg) $('#stCreate', w).focus(); return; }
    rec.thumb = App.Thumb.station(def, cell, tools[0], `new-${rec.id}`) || null;
    const stored = await storeRecord(rec);
    if (!(await App.Session.open(rec))) {
      if (stored) await App.Projects.remove(rec.id);
      App.toast('The simulation could not be created.', 'error', 8000);
      return;
    }
    App.Store.ls.set('start.robot', def.id);
    closeDialog();
  }
  function closeDialog() { dlgToken++; picNo++; if (dlg) { dlg.w.remove(); dlg = null; } }
  function cancelDialog() {
    if (!dlg || busy) return;
    const { fromWorkspace, opener } = dlg.o;
    closeDialog();
    if (fromWorkspace && project()) App.Shell.showWorkspace();
    else if (opener && opener.isConnected) opener.focus();
  }

  // ---------- public ----------
  function build(el) {
    root = el;
    el.classList.add('st-layer');
    el.hidden = true; el.tabIndex = -1;
    el.innerHTML = '<nav class="st-nav" aria-label="File"></nav><main class="st-main"></main>';
    $('.st-nav', el).addEventListener('click', e => {
      const b = e.target.closest('[data-nav]');
      if (b && !b.disabled) NAV.find(n => n.id === b.dataset.nav).act();
    });
    App.on('project', render);
    App.on('cells', cellsChanged);
    window.addEventListener('keydown', e => {
      if (!visible() || modalOpen()) return;
      // the 3D view behind the start screen listens on document for these keys and may have no robot yet
      if (e.key === 'Home' || e.key === 'F6') { if (!e.target.matches || !e.target.matches('input, select, textarea')) e.stopPropagation(); }
      else if (e.key === 'Escape' && dlg) { e.preventDefault(); e.stopPropagation(); cancelDialog(); }
      else if (e.key === 'Escape' && project() && !busy) { e.preventDefault(); e.stopPropagation(); App.Shell.showWorkspace(); }
    }, true);
  }
  function show(p) {
    if (!root) return;
    const wasHidden = root.hidden;
    root.hidden = false;
    if (wasHidden || p === 'home') page = 'home';
    render();
    if (wasHidden) root.focus();
    if (p === 'new') openDialog(wasHidden && !!project());
  }
  function hide() { if (root) { closeDialog(); root.hidden = true; } }

  App.Start = { build, show, hide };
})();
