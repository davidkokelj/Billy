// Alarms tab: active alarms with cause and remedy, and the history of events.
'use strict';
(function () {
  const { $, $$, esc, icon } = App;
  const INFO = {
    POSERR: { title: 'Axis does not follow its setpoint', cause: 'The motion is too fast, the load is too heavy, or the controller is tuned too softly.', fix: 'Lower the speed or acceleration, check the payload, or raise the stiffness in Tuning.' },
    SAT: { title: 'Motor at its torque limit', cause: 'The axis needs more torque than the limit allows, because of a heavy load or fast acceleration.', fix: 'Reduce the payload or the acceleration, or raise the torque limit in the model tree.' },
    SPEED: { title: 'Axis is moving very fast', cause: 'The speed is above the warning level set for this joint.', fix: 'Lower the maximum speed of the axis or the speed in the program.' },
    SOFTLIM: { title: 'Axis is outside its motion limits', cause: 'The joint went past the allowed angle, for example in manual mode or by overshooting.', fix: 'Move the axis back inside its limits. Check the motion limits in the model tree.' },
    ESTOP: { title: 'Emergency stop is active', cause: 'The E-STOP button was pressed. The drives are off and the brakes hold the arm.', fix: 'Press RELEASE in the top bar, then start the simulation again.' },
    DYN: { title: 'Simulation became unstable', cause: 'The controller gains, friction or masses do not fit together, so the calculation was stopped.', fix: 'Choose a lower stiffness in Tuning, check weight and motor inertia, then start again.' },
    PROG: { title: 'Program stopped with an error', cause: 'The robot program contains a step that cannot be carried out.', fix: 'Open Programming, correct the line named above and run the program again.' },
    COLL: { title: 'Stopped before a collision', cause: 'The motion would have made the arm hit itself or the floor.', fix: 'Move the axis the other way, or choose another path or target position.' },
  };
  const OTHER = { title: 'Unknown alarm', cause: 'No description is available for this alarm.', fix: 'Stop the simulation and check the details above.' };
  const info = type => Object.assign({}, Object.prototype.hasOwnProperty.call(INFO, type) ? INFO[type] : OTHER);

  const FILTERS = [['all', 'All'], ['ALARM', 'Alarms'], ['WARNING', 'Warnings'], ['EVENT', 'Events']], MAX = 300;
  const sim = () => App.state.sim, visible = () => App.Shell.tabVisible('bottom', 'alarms');
  const clock = d => d.toLocaleTimeString('en-GB');
  let root, filter = 'all', query = '', almDirty = true, logDirty = true;
  let almRows = new Map(), logRows = new Map();
  const el = s => $(s, root);

  function build(host) {
    host.innerHTML = `<div class="an-root an-alarms">
      <section class="an-col" aria-label="Current alarms">
        <div class="an-bar"><b id="anAlmHead">Alarms</b><button class="an-end" data-a="ackall">Acknowledge all</button></div>
        <div class="an-list" id="anAlmList" tabindex="-1"></div>
        <div class="an-empty" id="anAlmNone">${icon('check')}<span>No alarms. Everything is normal.</span></div>
      </section>
      <section class="an-col" aria-label="History">
        <div class="an-bar"><b>History</b>
          <span class="seg">${FILTERS.map(([id, l]) => `<button data-f="${id}">${l}</button>`).join('')}</span>
          <input type="search" id="anFind" placeholder="Search" aria-label="Search the history" spellcheck="false">
          <button class="an-end" data-a="export">Export…</button><button data-a="clear">Clear</button></div>
        <div class="an-list" id="anLogList" tabindex="0" aria-label="Event list"></div>
        <div class="an-empty" id="anLogNone" hidden></div>
      </section>
    </div>`;
    root = host.firstElementChild;
    root.addEventListener('click', e => {
      const b = e.target.closest('button'), s = sim();
      if (!b || !s) return;
      if (b.dataset.ack) { s.ack(+b.dataset.ack); paint(); focusNext(); }
      else if (b.dataset.f) { filter = b.dataset.f; logDirty = true; paint(); }
      else if (b.dataset.a === 'ackall') { s.ackAll(); paint(); focusNext(); }
      else if (b.dataset.a === 'export') App.Export.dialog({ kind: 'log' });
      else if (b.dataset.a === 'clear') clearLog();
    });
    el('#anFind').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); logDirty = true; paint(); });
    App.on('alarms', () => { almDirty = true; });
    App.on('log', () => { logDirty = true; });
    App.on('robot', () => { almDirty = logDirty = true; if (!sim()) { almRows.clear(); logRows.clear(); el('#anAlmList').textContent = ''; el('#anLogList').textContent = ''; } });
    App.on('live', paint);
    App.on('resize', paint);
  }
  // after an acknowledged row lost its button, keep the keyboard focus in the list
  function focusNext() {
    if (document.activeElement && document.activeElement !== document.body && document.activeElement.isConnected && !document.activeElement.disabled) return;
    (el('[data-ack]') || el('#anAlmList')).focus({ preventScroll: true });
  }
  async function clearLog() {
    if (!(await App.Shell.requireEng()) || !(await App.Shell.confirm('Clear history', 'Delete all entries of the history? This cannot be undone.', 'Clear'))) return;
    const s = sim(); if (!s) return;
    s.events.length = 0; s.log('EVENT', -1, 'History cleared by engineer');
    paint();
  }

  function paint() {
    const s = sim();
    if (!s || !visible()) return;
    if (almDirty) { almDirty = false; paintAlarms(s); }
    if (logDirty) { logDirty = false; paintLog(s); }
  }
  // Show items [{ key, sig, html, cls }] in the list. Rows that did not change are not touched, so scroll position and focus stay.
  function sync(list, rows, items) {
    const next = new Map();
    items.forEach(it => {
      let r = rows.get(it.key);
      if (!r) r = { node: document.createElement('div'), sig: null };
      if (r.sig !== it.sig) { r.sig = it.sig; r.node.className = it.cls; r.node.innerHTML = it.html; }
      next.set(it.key, r);
    });
    rows.forEach((r, key) => { if (!next.has(key)) r.node.remove(); });
    let at = list.firstChild;
    next.forEach(r => { if (r.node === at) at = at.nextSibling; else list.insertBefore(r.node, at); });
    return next;
  }

  function paintAlarms(s) {
    const list = s.alarms.slice().sort((a, b) => (a.sev === 'ALARM' ? 0 : 1) - (b.sev === 'ALARM' ? 0 : 1) || b.id - a.id), open = list.filter(a => !a.acked).length;
    almRows = sync(el('#anAlmList'), almRows, list.map(a => {
      const i = info(a.type), alarm = a.sev === 'ALARM', d = a.wall;
      return { key: a.id, sig: `${a.active}|${a.acked}|${d.getTime()}|${a.msg}`, cls: `an-alm ${alarm ? 'a' : 'w'}${a.active ? '' : ' off'}`,
        html: `<span class="an-ic" title="${alarm ? 'Alarm' : 'Warning'}">${icon(a.type === 'ESTOP' ? 'estop' : 'alarm')}</span>
          <div class="an-body"><h5>${a.axis >= 0 ? `<b>J${a.axis + 1}</b> ` : ''}${esc(i.title)}</h5>
            <p class="an-meta">${alarm ? 'Alarm' : 'Warning'} · <time>${clock(d)}</time> · ${a.active ? 'still active' : 'back to normal'}</p>
            <p>${esc(a.msg)}</p>
            <dl><dt>Cause</dt><dd>${esc(i.cause)}</dd><dt>What to do</dt><dd>${esc(i.fix)}</dd></dl></div>
          ${a.acked ? '<span class="an-acked">Acknowledged</span>' : `<button data-ack="${a.id}">Acknowledge</button>`}` };
    }));
    el('#anAlmNone').hidden = list.length > 0; el('#anAlmList').hidden = !list.length;
    el('#anAlmHead').textContent = list.length ? `Alarms (${list.length})` : 'Alarms';
    el('[data-a=ackall]').disabled = !open;
  }

  const keys = new WeakMap(); let keySeq = 0;
  const keyOf = e => { if (!keys.has(e)) keys.set(e, ++keySeq); return keys.get(e); };
  const sevOf = e => (e.sev === 'ALARM' || e.sev === 'WARNING' ? e.sev : 'EVENT');
  function dayName(d) {
    const t = new Date(), y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
    return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
  function paintLog(s) {
    $$('[data-f]', root).forEach(b => { const on = b.dataset.f === filter; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    // newest first; identical neighbours become one group, identified by its oldest entry
    const groups = []; let more = false;
    for (const e of s.events) {
      if (filter !== 'all' && sevOf(e) !== filter) continue;
      if (query && !`${e.axis} ${e.msg}`.toLowerCase().includes(query)) continue;
      const g = groups[groups.length - 1], day = e.wall.toDateString();
      if (g && g.e.msg === e.msg && g.e.axis === e.axis && g.e.sev === e.sev && g.day === day) { g.n++; g.old = e; continue; }
      if (groups.length >= MAX) { more = true; break; }
      groups.push({ e, old: e, n: 1, day });
    }
    const items = []; let day = '';
    groups.forEach(g => {
      if (g.day !== day) { day = g.day; const n = dayName(g.e.wall); items.push({ key: 'd' + day, sig: n, cls: 'an-day', html: esc(n) }); }
      const sev = sevOf(g.e), c = sev === 'ALARM' ? 'a' : sev === 'WARNING' ? 'w' : 'i';
      items.push({ key: keyOf(g.old), sig: `${g.n}|${g.e.wall.getTime()}`, cls: 'an-ev ' + c,
        html: `<time title="Simulation time ${App.fmt(g.e.t, 2)} s">${clock(g.e.wall)}</time><span class="an-tag">${c === 'a' ? 'Alarm' : c === 'w' ? 'Warning' : 'Event'}</span><b>${/^J\d/.test(g.e.axis) ? esc(g.e.axis) : ''}</b><span class="an-msg">${esc(g.e.msg)}${g.n > 1 ? ` <span class="an-n" title="Repeated ${g.n} times">${g.n}×</span>` : ''}</span>` });
    });
    if (more) items.push({ key: 'more', sig: 'more', cls: 'an-day', html: `Only the newest ${MAX} rows are shown. Export the log to see all.` });
    logRows = sync(el('#anLogList'), logRows, items);
    const none = el('#anLogNone');
    none.hidden = items.length > 0; el('#anLogList').hidden = !items.length;
    none.textContent = s.events.length ? 'No entries match the filter.' : 'No entries yet.';
    el('[data-a=export]').disabled = !s.events.length;
  }

  App.Alarms = { build, info };
})();
