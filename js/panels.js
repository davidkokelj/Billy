// Panel manager: panels live docked (as tabs) in the right or bottom dock of the control area,
// or in floating windows that can be dragged, resized, docked again (pin) or closed.
'use strict';
(function () {
  const { $, esc } = App;
  const ZONES = ['right', 'bottom'];
  const P = {}; // id -> { id, title, el, state: 'right'|'bottom'|'float'|'closed', zone, x, y, w, h, win }
  const order = { right: [], bottom: [] }, active = { right: null, bottom: null };
  let zones = {}, layer, zTop = 20, defaults = null;
  const ICON = {
    pin: '<svg viewBox="0 0 16 16"><path d="M10 1.5L14.5 6L12 7L9 10L9.5 13L3 6.5L6 7L9 4Z"/><path d="M5.5 10.5L1.5 14.5"/></svg>',
    float: '<svg viewBox="0 0 16 16"><rect x="5" y="2" width="9" height="8"/><path d="M2 6V14H10"/></svg>',
    close: '<svg viewBox="0 0 16 16"><path d="M4 4L12 12M12 4L4 12"/></svg>',
  };

  function init(opts) {
    zones = { right: opts.right, bottom: opts.bottom };
    layer = opts.layer;
    ZONES.forEach(z => {
      const el = zones[z];
      el.innerHTML = '<div class="dtabs"></div><div class="dbody"></div>';
      el.dataset.zone = z;
    });
    initSplitters(opts);
    window.addEventListener('resize', () => Object.values(P).forEach(p => { if (p.state === 'float') placeWin(p); }));
  }

  function register(id, title, el, zone, state) {
    el.classList.add('pbody');
    P[id] = { id, title, el, state: 'closed', zone, x: 0, y: 0, w: el.dataset.w ? +el.dataset.w : 460, h: el.dataset.h ? +el.dataset.h : 420, def: { zone, state } };
  }

  // ---------- state changes ----------
  function detach(p) {
    if (p.state === 'right' || p.state === 'bottom') {
      const z = p.state, o = order[z], i = o.indexOf(p.id);
      if (i >= 0) o.splice(i, 1);
      if (active[z] === p.id) active[z] = o[Math.min(i, o.length - 1)] || null;
    }
    if (p.win) { p.win.remove(); p.win = null; }
    p.state = 'closed';
  }
  function dock(id, zone, index) {
    const p = P[id]; if (!p) return;
    if (p.state === zone) { activate(id); return; }
    detach(p);
    p.state = zone; p.zone = zone;
    const o = order[zone];
    o.splice(index == null ? o.length : Math.max(0, Math.min(index, o.length)), 0, id);
    active[zone] = id;
    render(); changed();
  }
  function float(id, x, y) {
    const p = P[id]; if (!p) return;
    if (p.state !== 'float') {
      detach(p);
      p.state = 'float';
      if (x == null) { // cascade near the top left of the 3D view
        const r = zones.right.parentElement.getBoundingClientRect(), n = Object.values(P).filter(q => q.state === 'float').length;
        x = r.left + 40 + 26 * (n % 8); y = r.top + 30 + 26 * (n % 8);
      }
    }
    if (x != null) { p.x = x; p.y = y; }
    render(); front(p); changed();
  }
  function close(id) { const p = P[id]; if (!p || p.state === 'closed') return; detach(p); render(); changed(); }
  function activate(id) { const p = P[id]; if (p && (p.state === 'right' || p.state === 'bottom')) { active[p.state] = id; render(); changed(); } else if (p && p.win) front(p); }
  // open from a menu: docked panels are brought to the front, closed ones open floating
  function open(id) {
    const p = P[id]; if (!p) return;
    if (p.state === 'closed') float(id); else activate(id);
  }
  function pin(id) { const p = P[id]; if (p) dock(id, p.zone || p.def.zone); }
  const stateOf = id => (P[id] ? P[id].state : 'closed');
  const isVisible = id => { const p = P[id]; if (!p) return false; return p.state === 'float' || ((p.state === 'right' || p.state === 'bottom') && active[p.state] === id); };
  const isOpen = id => stateOf(id) !== 'closed';

  // ---------- rendering ----------
  function render() {
    ZONES.forEach(z => {
      const el = zones[z], tabs = el.querySelector('.dtabs'), body = el.querySelector('.dbody');
      if (active[z] && !order[z].includes(active[z])) active[z] = order[z][0] || null;
      if (!active[z] && order[z].length) active[z] = order[z][0];
      tabs.innerHTML = order[z].map(id => `<div class="dtab ${id === active[z] ? 'on' : ''}" data-id="${id}" title="${esc(P[id].title)} — drag out to float">
        <span>${esc(P[id].title)}</span><button class="ib" data-act="float" title="Float (undock)">${ICON.float}</button><button class="ib" data-act="close" title="Close">${ICON.close}</button></div>`).join('');
      order[z].forEach(id => { if (P[id].el.parentElement !== body) body.appendChild(P[id].el); P[id].el.hidden = id !== active[z]; });
      el.classList.toggle('empty', !order[z].length);
      tabs.querySelectorAll('.dtab').forEach(t => bindTab(t, z));
    });
    Object.values(P).forEach(p => {
      if (p.state === 'float') {
        if (!p.win) makeWin(p);
        p.el.hidden = false;
        placeWin(p);
      } else if (p.state === 'closed') { p.el.hidden = true; if (p.el.parentElement !== store()) store().appendChild(p.el); }
    });
    document.body.classList.toggle('no-right', !order.right.length);
    document.body.classList.toggle('no-bottom', !order.bottom.length);
    App.emit('panels');
  }
  let storeEl = null;
  const store = () => storeEl || (storeEl = Object.assign(document.createElement('div'), { hidden: true, id: 'panelStore' }), document.body.appendChild(storeEl), storeEl);

  function makeWin(p) {
    const w = document.createElement('div');
    w.className = 'fwin';
    w.innerHTML = `<div class="ftitle"><span>${esc(p.title)}</span><button class="ib" data-act="pin" title="Pin to the control panel (${p.zone === 'bottom' ? 'bottom' : 'right'} dock)">${ICON.pin}</button><button class="ib" data-act="close" title="Close">${ICON.close}</button></div><div class="fbody"></div>`;
    w.querySelector('.fbody').appendChild(p.el);
    layer.appendChild(w);
    p.win = w;
    w.addEventListener('pointerdown', () => front(p), true);
    w.querySelector('[data-act=pin]').addEventListener('click', () => pin(p.id));
    w.querySelector('[data-act=close]').addEventListener('click', () => close(p.id));
    const bar = w.querySelector('.ftitle');
    bar.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      e.preventDefault();
      dragWindow(p, e.clientX - p.x, e.clientY - p.y, e.pointerId, bar);
    });
    bar.addEventListener('dblclick', e => { if (!e.target.closest('button')) pin(p.id); });
    new ResizeObserver(() => {
      if (!p.win || p.state !== 'float') return;
      const r = p.win.getBoundingClientRect();
      if (r.width > 0 && (Math.abs(r.width - p.w) > 1 || Math.abs(r.height - p.h) > 1)) { p.w = r.width; p.h = r.height; saveSoon(); App.emit('panels'); }
    }).observe(w);
  }
  function placeWin(p) {
    const W = innerWidth, H = innerHeight;
    p.w = Math.min(Math.max(p.w, 260), W - 20); p.h = Math.min(Math.max(p.h, 140), H - 20);
    p.x = Math.min(Math.max(p.x, 0), W - 120); p.y = Math.min(Math.max(p.y, 0), H - 40);
    Object.assign(p.win.style, { left: p.x + 'px', top: p.y + 'px', width: p.w + 'px', height: p.h + 'px' });
  }
  function front(p) { if (p.win) p.win.style.zIndex = ++zTop; }

  // drag a floating window; dropping it on a dock docks it there
  function dragWindow(p, offX, offY, pid, capEl) {
    try { capEl.setPointerCapture(pid); } catch (_) { /* synthetic */ }
    p.win.classList.add('drag');
    let target = null;
    const move = e => {
      p.x = e.clientX - offX; p.y = e.clientY - offY; placeWin(p);
      target = zoneAt(e.clientX, e.clientY);
      ZONES.forEach(z => zones[z].classList.toggle('drop', z === target));
      document.body.classList.toggle('dragging-panel', true);
    };
    const up = () => {
      capEl.removeEventListener('pointermove', move); capEl.removeEventListener('pointerup', up); capEl.removeEventListener('pointercancel', up);
      ZONES.forEach(z => zones[z].classList.remove('drop'));
      document.body.classList.remove('dragging-panel');
      if (p.win) p.win.classList.remove('drag');
      if (target) dock(p.id, target); else saveSoon();
    };
    capEl.addEventListener('pointermove', move); capEl.addEventListener('pointerup', up); capEl.addEventListener('pointercancel', up);
  }
  // dock zones accept drops; an empty (hidden) zone shows a drop strip while dragging
  function zoneAt(x, y) {
    for (const z of ZONES) {
      const r = (zones[z].classList.contains('empty') ? document.querySelector(`.dropstrip.${z}`) : zones[z]).getBoundingClientRect();
      if (r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return z;
    }
    return null;
  }
  function bindTab(t, z) {
    const id = t.dataset.id;
    t.querySelector('[data-act=float]').addEventListener('click', e => { e.stopPropagation(); const r = zones[z].getBoundingClientRect(); float(id, r.left - 60, r.top + 40); });
    t.querySelector('[data-act=close]').addEventListener('click', e => { e.stopPropagation(); close(id); });
    t.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      const sx = e.clientX, sy = e.clientY, pidp = e.pointerId;
      activate(id);
      const tabsEl = zones[z].querySelector('.dtabs');
      const move = ev => {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 24) return;
        cleanup();
        // tear the tab off into a floating window that follows the pointer
        const p = P[id];
        float(id, ev.clientX - 80, ev.clientY - 14);
        dragWindow(p, 80, 14, pidp, p.win.querySelector('.ftitle'));
      };
      const cleanup = () => { tabsEl.removeEventListener('pointermove', move); tabsEl.removeEventListener('pointerup', cleanup); };
      try { tabsEl.setPointerCapture(pidp); } catch (_) { /* synthetic */ }
      tabsEl.addEventListener('pointermove', move); tabsEl.addEventListener('pointerup', cleanup);
    });
  }

  // ---------- splitters ----------
  function initSplitters(opts) {
    const root = document.documentElement;
    const drag = (el, fn) => el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault(); el.setPointerCapture(e.pointerId); document.body.classList.add('resizing');
      const mv = ev => { fn(ev); App.emit('panels'); };
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); saveSoon(); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    drag(opts.splitRight, e => { const w = Math.round(Math.min(Math.max(innerWidth - e.clientX - 8, 320), innerWidth * 0.6)); root.style.setProperty('--rightW', w + 'px'); });
    drag(opts.splitBottom, e => {
      const r = opts.bottom.parentElement.getBoundingClientRect();
      const h = Math.round(Math.min(Math.max(r.bottom - e.clientY - 4, 150), r.height - 160)); root.style.setProperty('--bottomH', h + 'px');
    });
  }

  // ---------- persistence ----------
  let saveT = 0;
  function changed() { saveSoon(); }
  function saveSoon() { clearTimeout(saveT); saveT = setTimeout(save, 300); }
  function save() {
    const cs = document.documentElement.style;
    App.Store.ls.set('layout', {
      v: 1, order, active,
      rightW: cs.getPropertyValue('--rightW') || null, bottomH: cs.getPropertyValue('--bottomH') || null,
      panels: Object.fromEntries(Object.values(P).map(p => [p.id, { state: p.state, zone: p.zone, x: p.x, y: p.y, w: p.w, h: p.h }])),
    });
  }
  function restore() {
    const L = App.Store.ls.get('layout', null);
    if (!L || L.v !== 1 || !L.panels) { reset(false); return; }
    order.right = []; order.bottom = [];
    Object.values(P).forEach(p => {
      const s = L.panels[p.id];
      if (!s) { applyDefault(p); return; }
      p.zone = ZONES.includes(s.zone) ? s.zone : p.def.zone;
      ['x', 'y', 'w', 'h'].forEach(k => { if (Number.isFinite(s[k])) p[k] = s[k]; });
      p.state = ['right', 'bottom', 'float', 'closed'].includes(s.state) ? s.state : 'closed';
    });
    ZONES.forEach(z => {
      const saved = Array.isArray(L.order && L.order[z]) ? L.order[z].filter(id => P[id] && P[id].state === z) : [];
      Object.values(P).forEach(p => { if (p.state === z && !saved.includes(p.id)) saved.push(p.id); });
      order[z] = saved;
      active[z] = L.active && saved.includes(L.active[z]) ? L.active[z] : saved[0] || null;
    });
    const root = document.documentElement.style;
    if (L.rightW) root.setProperty('--rightW', L.rightW);
    if (L.bottomH) root.setProperty('--bottomH', L.bottomH);
    render();
  }
  function applyDefault(p) {
    p.zone = p.def.zone; p.state = p.def.state;
    if (p.state === 'right' || p.state === 'bottom') order[p.state].push(p.id);
  }
  function reset(persist = true) {
    Object.values(P).forEach(p => { if (p.win) { p.win.remove(); p.win = null; } });
    order.right = []; order.bottom = []; active.right = null; active.bottom = null;
    Object.values(P).forEach(applyDefault);
    document.documentElement.style.removeProperty('--rightW'); document.documentElement.style.removeProperty('--bottomH');
    render();
    if (persist) save();
  }

  App.Panels = { init, register, open, dock, float, close, activate, pin, isVisible, isOpen, stateOf, restore, reset, list: () => Object.values(P).map(p => ({ id: p.id, title: p.title, state: p.state })) };
})();
