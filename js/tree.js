// Left window: model tree with part properties, and the "Simulation run" panel (replay, tool path).
'use strict';
(function () {
  const { fmt, esc, D, R2D, clamp } = App;
  const st = () => App.state;
  const isEng = () => !!(App.Shell && App.Shell.isEng());
  const setText = (el, s) => { if (el && el.textContent !== s) el.textContent = s; };
  const setTitle = (el, s) => { if (el && el.title !== s) el.title = s; };
  const setOff = (el, off) => { if (el.disabled !== off) el.disabled = off; };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // number <-> text of the input fields (a decimal comma is accepted)
  const show = v => (Number.isFinite(v) ? String(+v.toPrecision(7)) : '');
  const num = s => {
    const t = String(s).trim().replace(',', '.').replace('−', '-');
    return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN;
  };
  const deg = v => String(+v.toFixed(1)).replace('-', '−') + '°';
  const mm = v => fmt(v, v < 100 ? 1 : 0) + ' mm';

  // ==================== model tree ====================
  const N = 6, TOOL = 6;
  const T = { el: null, tree: null, body: null, cur: 'root', open: new Set(['root']), links: null, treeHtml: '', bodyHtml: '', hints: {}, building: false, adv: false };
  const drafts = new Map(); // 'part:field' -> text as typed; part -1 = base, 0..5 = links, 6 = tool
  let note = '', noteErr = false, busy = false, applying = false;

  const ready = () => !!(st().rb && st().sim && T.links);
  const jointName = k => {
    const j = st().rb.joints[k], n = j && j.name ? String(j.name) : '';
    return n && n.toUpperCase() !== 'J' + (k + 1) ? n : '';
  };

  function readLinks() {
    T.links = null;
    const { rb, project } = st();
    if (!rb || !st().sim || rb.n !== N) return;
    try {
      const def = App.Session.getDef(rb.id), len = (project && project.lengths) || null;
      const l = def ? App.Design.links(def, len) : App.Design.links(rb.def, null).map(x => Object.assign({}, x, { editable: false }));
      if (l && l.length === N + 1) T.links = l;
    } catch (e) { console.error(e); }
  }

  // ---------- drafts ----------
  const split = key => { const i = key.indexOf(':'); return [+key.slice(0, i), key.slice(i + 1)]; };
  function current(key) {
    const [p, f] = split(key);
    if (f === 'length') return T.links[p + 1].length;
    if (f === 'payload') return st().sim.payload;
    return st().sim.cfg[p][f];
  }
  function isPending(key) {
    if (!drafts.has(key)) return false;
    const v = num(drafts.get(key));
    return Number.isNaN(v) || show(v) !== show(current(key));
  }
  const pendingKeys = () => (ready() ? Array.from(drafts.keys()).filter(isPending) : []);
  function purge() { if (ready()) Array.from(drafts.keys()).forEach(k => { if (!isPending(k)) drafts.delete(k); }); }

  function validateDrafts(keys) {
    const E = {}, cfg = {}, sim = st().sim;
    keys.forEach(key => {
      const [p, f] = split(key);
      if (f === 'length' || f === 'payload') return;
      (cfg[p] = cfg[p] || Object.assign({}, sim.cfg[p]))[f] = num(drafts.get(key));
    });
    keys.forEach(key => {
      const [p, f] = split(key), v = num(drafts.get(key));
      let e = null;
      if (!Number.isFinite(v)) e = 'Enter a number';
      else if (f === 'length') {
        const l = T.links[p + 1];
        if (!l.editable) e = 'This distance is fixed';
        else if (v < l.min - 0.005 || v > l.max + 0.005) e = `${+l.min.toFixed(2)} … ${+l.max.toFixed(2)} mm`;
      } else if (f === 'payload') { if (v < 0 || v > 1000) e = '0 … 1000 kg'; }
      else e = App.Params.validate(f, v, cfg[p], sim.hw[p]);
      if (e) E[key] = e;
    });
    return E;
  }

  // ---------- tree items ----------
  const partOf = id => (id === 'root' ? null : id === 'base' ? -1 : id === 'tool' ? TOOL : +id[1]);
  const idOf = sel => (sel === -1 ? 'base' : sel === TOOL ? 'tool' : Number.isInteger(sel) && sel >= 0 && sel < N ? 'l' + sel : 'root');
  const parentOf = id => (id === 'root' ? null : id.length === 3 ? id.slice(0, 2) : 'root');
  const partName = p => {
    if (p === null) return st().rb.name;
    if (p === -1) return 'Base';
    if (p === TOOL) return 'Tool (TCP)';
    const n = jointName(p);
    return `Link ${p + 1} (J${p + 1}${n ? ', ' + n : ''})`;
  };

  function items() {
    const { rb, sim } = st(), L = T.links;
    const out = [{ id: 'root', lv: 1, icon: 'robot', name: rb.name, sum: '', kids: true }];
    if (!T.open.has('root')) return out;
    out.push({ id: 'base', lv: 2, icon: 'base', name: 'Base', sum: mm(L[0].length) });
    for (let k = 0; k < N; k++) {
      const c = sim.cfg[k], id = 'l' + k, w = `${+c.mass.toFixed(2)} kg`;
      out.push({ id, lv: 2, icon: 'link', name: partName(k), sum: `${mm(L[k + 1].length)} · ${w}`, kids: true });
      if (T.open.has(id)) {
        out.push({ id: id + 'j', lv: 3, icon: 'reset', name: `Joint J${k + 1}, ${deg(c.minDeg)} … ${deg(c.maxDeg)}`, sum: '' });
        out.push({ id: id + 'w', lv: 3, icon: 'cube', name: `Weight ${w}`, sum: '' });
      }
    }
    out.push({ id: 'tool', lv: 2, icon: 'tool', name: 'Tool (TCP)', sum: `payload ${+sim.payload.toFixed(2)} kg` });
    return out;
  }

  function renderTree() {
    if (!T.el) return;
    if (!ready()) return;
    const edited = new Set(pendingKeys().map(k => split(k)[0])), alarms = st().sim.alarms.filter(a => a.active);
    const h = items().map(i => {
      const p = partOf(i.id), child = i.lv === 3, on = i.id === T.cur, open = T.open.has(i.id);
      const al = child || p === -1 || p === TOOL ? [] : alarms.filter(a => a.axis === (p === null ? -1 : p));
      const hard = al.some(a => a.sev === 'ALARM');
      const marks = (al.length ? `<span class="tr-mk ${hard ? 'tr-al' : 'tr-wa'}" title="${esc(al.map(a => a.msg).join('\n'))}">${App.icon('alarm')}</span>` : '')
        + (!child && p !== null && edited.has(p) ? '<span class="tr-mk tr-pe" title="Unapplied edits">●</span>' : '');
      return `<div class="tr-n tr-l${i.lv}${on ? ' on' : ''}" id="tr-n-${i.id}" data-id="${i.id}" role="treeitem" aria-level="${i.lv}" aria-selected="${on}"${i.kids ? ` aria-expanded="${open}"` : ''}>`
        + `<span class="tr-ar">${i.kids ? (open ? '▾' : '▸') : ''}</span>${App.icon(i.icon)}<span class="tr-nm" title="${esc(i.name)}">${esc(i.name)}</span>${marks}<span class="tr-sm">${esc(i.sum)}</span></div>`;
    }).join('');
    if (h === T.treeHtml) return;
    T.treeHtml = h;
    T.tree.innerHTML = h;
    T.tree.setAttribute('aria-activedescendant', 'tr-n-' + T.cur);
  }
  function revealRow() {
    const row = T.tree.querySelector('.tr-n.on'); if (!row) return;
    const a = row.getBoundingClientRect(), b = T.tree.getBoundingClientRect();
    if (a.top < b.top) T.tree.scrollTop -= b.top - a.top;
    else if (a.bottom > b.bottom) T.tree.scrollTop += a.bottom - b.bottom;
  }
  function toggle(id, open) {
    const want = open === undefined ? !T.open.has(id) : open;
    if (want) T.open.add(id); else T.open.delete(id);
    // a hidden selection moves up to the item that was closed
    if (!want) for (let p = parentOf(T.cur); p; p = parentOf(p)) if (p === id) { pick(id); return; }
    renderTree();
  }
  function pick(id) {
    T.cur = id;
    const p = partOf(id);
    if (p !== null && App.Shell) App.Shell.select(p); // answers with 'select', which keeps T.cur when it belongs to the part
    renderTree(); renderProps(); revealRow();
    if (id.length === 3) scrollToGroup(id[2] === 'w' ? 'dynamics' : 'motion');
    else T.body.scrollTop = 0;
  }
  function scrollToGroup(g) {
    const s = T.body.querySelector(`[data-g="${g}"]`); if (!s) return;
    s.classList.remove('cl');
    T.body.scrollTop += s.getBoundingClientRect().top - T.body.getBoundingClientRect().top;
  }
  function onTreeKey(e) {
    if (!ready() || e.ctrlKey || e.altKey || e.metaKey) return;
    const list = items(), i = Math.max(0, list.findIndex(x => x.id === T.cur)), it = list[i], open = T.open.has(it.id);
    const go = n => { const t = list[clamp(n, 0, list.length - 1)]; if (t.id !== T.cur) pick(t.id); };
    switch (e.key) {
      case 'ArrowDown': go(i + 1); break;
      case 'ArrowUp': go(i - 1); break;
      case 'Home': go(0); break;
      case 'End': go(list.length - 1); break;
      case 'ArrowRight': if (it.kids) { if (!open) toggle(it.id, true); else go(i + 1); } break;
      case 'ArrowLeft': if (it.kids && open) toggle(it.id, false); else if (parentOf(it.id)) pick(parentOf(it.id)); break;
      case 'Enter': { const f = T.body.querySelector('input:not([readonly])'); if (f) { f.focus(); f.select(); } break; }
      default: return;
    }
    e.preventDefault(); e.stopPropagation();
  }

  // ---------- properties ----------
  function propsHtml() {
    const { rb, sim, project } = st(), p = partOf(T.cur), eng = isEng();
    T.hints = {};
    const field = (key, label, unit, hint) => {
      T.hints[key] = hint || '';
      const id = 'tr-i-' + key.replace(':', '-');
      return `<div class="tr-f" data-f="${key}"><label for="${id}">${esc(label)}</label><div class="in${eng ? '' : ' dis'}"><input id="${id}" data-k="${key}" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" aria-describedby="${id}-h"${eng ? '' : ' readonly'}><span class="u">${esc(unit)}</span></div><div class="hint" id="${id}-h"></div></div>`;
    };
    const ro = (label, value, id) => `<div class="tr-ro"><span>${esc(label)}</span><b${id ? ` id="${id}"` : ''}>${esc(value)}</b></div>`;
    const group = (id, title, inner) => `<section class="g" data-g="${id}"><h4 title="Click to collapse or expand">${esc(title)}</h4>${inner}</section>`;
    const payload = () => field('6:payload', 'Payload at the tool', 'kg', rb.payloadMax ? `rated ${rb.payloadMax} kg, point mass at the TCP` : 'point mass at the TCP');
    const geometry = i => {
      const l = T.links[i];
      const label = i === 0 ? 'Height to J1' : `Distance to ${l.toward || 'the next axis'}`;
      if (l.editable) return group('geometry', 'Geometry', field(`${i - 1}:length`, label, 'mm', `original ${+l.original.toFixed(2)} mm, range ${+l.min.toFixed(2)} … ${+l.max.toFixed(2)} mm`));
      const why = l.original >= 1 ? 'fixed part of the model' : i === 0 ? 'J1 starts at the base origin – fixed' : 'axes intersect – fixed';
      return group('geometry', 'Geometry', ro(label, fmt(l.length, 1) + ' mm') + `<div class="hint tr-pad">${why}</div>`);
    };
    const lock = eng ? '' : `<div class="tr-lock">${App.icon('lock')}<span>Locked – log in as engineer to edit</span><button class="sm" data-act="login">Log in</button></div>`;
    if (p === null) {
      const d = rb.def.description || '', env = project && project.env ? String(project.env) : '';
      const mass = rb.bodies.reduce((a, b, i) => a + (b.owner >= 0 ? rb.dyn.m[i] : 0), 0) - rb.dyn.payload;
      return lock + group('robot', 'Robot', ro('Name', rb.name) + (d ? `<div class="hint tr-pad">${esc(d)}</div>` : '')
        + ro('Reach', fmt(rb.reach * 1000, 0) + ' mm') + ro('Moving mass', fmt(mass, 2) + ' kg') + (env ? ro('Environment', env[0].toUpperCase() + env.slice(1)) : ''))
        + group('payload', 'Payload', payload());
    }
    if (p === -1) return lock + geometry(0);
    if (p === TOOL) return lock + group('payload', 'Payload', payload())
      + group('tcp', 'Tool point position', ro('X', '—', 'tr-tcp0') + ro('Y', '—', 'tr-tcp1') + ro('Z', '—', 'tr-tcp2') + '<div class="hint tr-pad">measured from the base origin</div>');
    return lock + geometry(p + 1) + App.Params.GROUPS.map(g => {
      const F = g.fields.map(f => field(`${p}:${f.k}`, f.l, f.u, f.hint ? f.hint(sim.hw[p]) : ''));
      if (g.id === 'dynamics') return group(g.id, g.title, `${F[0]}<details class="tr-adv"${T.adv ? ' open' : ''}><summary>Advanced</summary>${F.slice(1).join('')}</details>`);
      return group(g.id, g.title, F.join('') + (g.id === 'motion' ? ro('Free range now', '—', 'tr-safe') + '<div class="hint tr-pad" id="tr-safeH"></div>' : ''));
    }).join('');
  }

  function renderProps() {
    if (!T.el) return;
    const ok = ready();
    T.el.classList.toggle('tr-none', !ok);
    if (!ok) return;
    const p = partOf(T.cur);
    const ic = p === null ? 'robot' : p === -1 ? 'base' : p === TOOL ? 'tool' : 'link';
    if (T.icon !== ic) { T.icon = ic; T.head.icon.innerHTML = App.icon(ic); }
    setText(T.head.name, partName(p)); setTitle(T.head.name, partName(p));
    const h = propsHtml();
    if (h !== T.bodyHtml) {
      const a = document.activeElement, inside = a && a.dataset && a.dataset.k && T.body.contains(a);
      const keep = inside ? { k: a.dataset.k, s: a.selectionStart, e: a.selectionEnd } : null;
      T.body.querySelectorAll('section.g').forEach(s => { T.closed[s.dataset.g] = s.classList.contains('cl'); });
      T.building = true;
      T.bodyHtml = h; T.body.innerHTML = h;
      T.body.querySelectorAll('section.g').forEach(s => { if (T.closed[s.dataset.g]) s.classList.add('cl'); });
      T.building = false;
      sync(true);
      const n = keep && T.body.querySelector(`input[data-k="${keep.k}"]`);
      if (n) { n.focus({ preventScroll: true }); n.setSelectionRange(keep.s, keep.e); }
    } else sync(false);
    liveTcp(); liveRange();
  }

  // writes values, errors and marks into the existing inputs; force: also into the focused one
  function sync(force) {
    if (!ready()) return;
    const eng = isEng(), pend = pendingKeys(), E = validateDrafts(pend), p = partOf(T.cur);
    T.body.querySelectorAll('input[data-k]').forEach(inp => {
      const key = inp.dataset.k, row = inp.closest('.tr-f'), v = eng && drafts.has(key) ? drafts.get(key) : show(key.endsWith(':length') ? +current(key).toFixed(2) : current(key));
      if ((force || inp !== document.activeElement) && inp.value !== v) inp.value = v;
      const err = eng ? E[key] : null;
      inp.parentElement.classList.toggle('bad', !!err);
      inp.setAttribute('aria-invalid', String(!!err));
      row.classList.toggle('tr-ed', eng && pend.includes(key));
      row.classList.toggle('tr-er', !!err);
      setText(row.querySelector('.hint'), err || T.hints[key] || '');
    });
    const adv = T.body.querySelector('.tr-adv'); if (adv) adv.classList.toggle('tr-ed', !!adv.querySelector('.tr-f.tr-ed'));
    const here = pend.filter(k => inPart(k, p)).length, other = pend.length - here, bad = Object.keys(E).length;
    setOff(T.head.ok, !eng || !pend.length);
    setOff(T.head.no, !here);
    setOff(T.head.def, !eng);
    setTitle(T.head.ok, eng ? 'Apply all edits (Enter)' : 'Engineer access required');
    setTitle(T.head.no, p === null ? 'Discard all edits (Esc)' : 'Discard the edits of this part (Esc)');
    setTitle(T.head.def, !eng ? 'Engineer access required' : p === null ? 'Fill in the default values of the whole robot; Apply confirms them' : 'Fill in the default values of this part; Apply confirms them');
    const m = note || (pend.length ? plural(pend.length, 'unapplied edit') + (other ? `, ${other} in other parts` : '') + (bad ? `, ${bad} invalid` : '') : '');
    setText(T.head.msg, m);
    T.head.msg.classList.toggle('err', !!m && (noteErr || (!note && bad > 0)));
  }
  const inPart = (key, p) => p === null || split(key)[0] === p;

  function onInput(e) {
    const k = e.target.dataset.k; if (!k || !isEng()) return;
    drafts.set(k, e.target.value);
    note = ''; noteErr = false;
    sync(false); renderTree();
  }
  function discard() {
    const p = partOf(T.cur);
    Array.from(drafts.keys()).forEach(k => { if (inPart(k, p)) drafts.delete(k); });
    note = ''; noteErr = false;
    sync(true); renderTree();
  }
  function wantedLengths() {
    const pr = st().project, out = pr && pr.lengths ? pr.lengths.slice() : new Array(N + 1).fill(null);
    T.links.forEach((l, i) => {
      const key = (i - 1) + ':length'; if (!l.editable || !isPending(key)) return;
      const v = num(drafts.get(key)); if (!Number.isFinite(v)) return;
      out[i] = Math.abs(v - l.original) < 1e-3 ? null : clamp(v, l.min, l.max);
    });
    return out;
  }
  function restoreDefaults() {
    if (!ready() || !isEng()) return;
    const { rb } = st(), sel = partOf(T.cur), parts = sel === null ? [-1, 0, 1, 2, 3, 4, 5, TOOL] : [sel];
    parts.forEach(p => {
      if (p === TOOL) drafts.set('6:payload', '0');
      else if (T.links[p + 1].editable) drafts.set(p + ':length', show(T.links[p + 1].original));
    });
    const axes = parts.filter(p => p >= 0 && p < N);
    if (axes.length) {
      try {
        const def = App.Session.getDef(rb.id) || rb.def;
        const d = App.Sim.defaults(App.Robot.create(App.Design.apply(def, wantedLengths())));
        axes.forEach(k => App.Params.GROUPS.forEach(g => g.fields.forEach(f => drafts.set(`${k}:${f.k}`, show(d[k][f.k])))));
      } catch (e) { console.error(e); App.toast('The default values could not be calculated: ' + e.message, 'error'); }
    }
    purge();
    note = drafts.size ? '' : 'The default values are already set.'; noteErr = false;
    sync(true); renderTree();
  }

  function showBad(keys) {
    const key = keys.find(k => split(k)[0] === partOf(T.cur)) || keys[0];
    if (!T.body.querySelector(`input[data-k="${key}"]`)) pick(idOf(split(key)[0]));
    const i = T.body.querySelector(`input[data-k="${key}"]`); if (!i) return;
    i.closest('section.g').classList.remove('cl');
    const adv = i.closest('details'); if (adv) adv.open = true;
    i.focus(); i.select();
  }
  async function apply() {
    if (busy || !ready() || !pendingKeys().length) return;
    busy = true;
    try {
      const sim = st().sim;
      if (!isEng() && !(await App.Shell.requireEng())) return;
      if (st().sim !== sim || !ready()) return;
      let keys = pendingKeys();
      const bad = Object.keys(validateDrafts(keys));
      if (bad.length) { note = 'Correct the marked values first.'; noteErr = true; showBad(bad); sync(false); return; }
      const geo = keys.some(k => k.endsWith(':length'));
      if (geo && sim.running) {
        const ok = await App.Shell.confirm('Change the arm geometry', '<p>The simulation is running. Changing a length rebuilds the robot and stops the simulation.</p>', 'Stop and apply');
        if (!ok || st().sim !== sim || !ready()) return;
        keys = pendingKeys();
      }
      const req = {}, vals = keys.map(k => [split(k), num(drafts.get(k))]);
      if (geo) req.lengths = wantedLengths();
      vals.forEach(([[p, f], v]) => {
        if (f === 'length') return;
        if (f === 'payload') { req.payload = v; return; }
        if (!req.axes) req.axes = sim.cfg.map(c => Object.assign({}, c));
        req.axes[p][f] = v;
      });
      let err;
      applying = true;
      try { err = App.Session.apply(req); } catch (e) { console.error(e); err = e.message || 'The changes could not be applied.'; }
      finally { applying = false; }
      if (err) { note = err; noteErr = true; App.toast(err, 'error'); }
      else {
        keys.forEach(k => drafts.delete(k));
        note = 'Applied.'; noteErr = false;
        const max = st().rb ? st().rb.payloadMax : 0;
        if (req.payload > max && max > 0) App.toast(`Payload ${req.payload} kg exceeds the rated ${max} kg.`, 'warn');
      }
      readLinks(); renderTree(); renderProps(); sync(true);
    } finally { busy = false; }
  }

  function liveTcp() {
    if (partOf(T.cur) !== TOOL || !ready()) return;
    const { rb, viewer: v } = st(), ok = v && v.rb === rb && v.T;
    const p = ok ? App.Tf.apply(v.T[rb.tcp.body], rb.tcp.point) : null;
    for (let i = 0; i < 3; i++) setText(document.getElementById('tr-tcp' + i), p ? fmt(p[i] * 1000, 1) + ' mm' : '—');
  }

  // collision-free range of the selected axis; calculated once per position, see App.Control.range
  function liveRange(now) {
    const p = partOf(T.cur), n = document.getElementById('tr-safe');
    if (!n || !ready() || !(p >= 0 && p < N) || !T.el.clientWidth || !(now || App.Control.atRest())) return;
    const r = App.Control.range(p); if (!r) return;
    setText(n, `${deg(r.lo)} … ${deg(r.hi)}`);
    setText(document.getElementById('tr-safeH'), r.loWhy === r.hiWhy ? `both ends: ${r.loWhy}` : `minimum: ${r.loWhy}; maximum: ${r.hiWhy}`);
  }

  function buildTree(el) {
    T.el = el; T.closed = {};
    el.classList.add('tr-box');
    el.innerHTML = `
      <div class="tr-empty hint">No simulation is open.</div>
      <div class="tr-tree" role="tree" tabindex="0" aria-label="Model tree"></div>
      <div class="tr-split" role="separator" aria-orientation="horizontal" aria-label="Resize the properties" tabindex="0" title="Drag to resize"></div>
      <div class="tr-props">
        <div class="tr-head"><span class="tr-hi"></span><b class="tr-hn"></b>
          <button class="tr-ib tr-ok" data-act="ok" aria-label="Apply">${App.icon('check')}</button>
          <button class="tr-ib tr-no" data-act="no" aria-label="Discard">${App.icon('close')}</button></div>
        <div class="tr-sub"><span class="msg" role="status"></span><button class="sm" data-act="def">Restore defaults</button></div>
        <div class="tr-body"></div>
      </div>`;
    const q = s => el.querySelector(s);
    T.tree = q('.tr-tree'); T.body = q('.tr-body');
    T.head = { icon: q('.tr-hi'), name: q('.tr-hn'), ok: q('[data-act=ok]'), no: q('[data-act=no]'), def: q('[data-act=def]'), msg: q('.tr-sub .msg') };
    T.tree.addEventListener('click', e => {
      const n = e.target.closest('.tr-n'); if (!n || !ready()) return;
      const id = n.dataset.id;
      if (e.target.closest('.tr-ar') && n.hasAttribute('aria-expanded')) toggle(id); else pick(id);
    });
    T.tree.addEventListener('keydown', onTreeKey);
    T.head.ok.addEventListener('click', apply);
    T.head.no.addEventListener('click', discard);
    T.head.def.addEventListener('click', restoreDefaults);
    T.body.addEventListener('click', e => { if (e.target.closest('[data-act=login]')) App.Shell.requireEng(); });
    T.body.addEventListener('input', onInput);
    T.body.addEventListener('toggle', e => { if (!T.building && e.target.isConnected && e.target.classList.contains('tr-adv')) T.adv = e.target.open; }, true); // toggle does not bubble
    T.body.addEventListener('focusout', () => { if (T.building || busy) return; purge(); sync(true); renderTree(); });
    T.body.addEventListener('keydown', e => {
      if (!e.target.dataset.k) return;
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); apply(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); discard(); }
    });
    // divider between tree and properties, stored as a share of the height
    const sp = q('.tr-split'), KEY = 'armctrl.treeSplit';
    let share = 0.42;
    try { const v = parseFloat(localStorage.getItem(KEY)); if (v >= 0.1 && v <= 0.9) share = v; } catch (e) { /* storage unavailable */ }
    const setShare = v => { share = clamp(v, 0.12, 0.85); T.tree.style.flexBasis = (share * 100).toFixed(1) + '%'; };
    const store = () => { try { localStorage.setItem(KEY, share.toFixed(3)); } catch (e) { /* storage unavailable */ } };
    setShare(share);
    let drag = false;
    sp.addEventListener('pointerdown', e => { if (e.button) return; drag = true; sp.setPointerCapture(e.pointerId); e.preventDefault(); });
    sp.addEventListener('pointermove', e => { if (!drag) return; const r = el.getBoundingClientRect(); if (r.height > 0) setShare((e.clientY - r.top) / r.height); });
    const end = () => { if (drag) { drag = false; store(); } };
    sp.addEventListener('pointerup', end); sp.addEventListener('pointercancel', end);
    sp.addEventListener('keydown', e => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      setShare(share + (e.key === 'ArrowUp' ? -0.03 : 0.03)); store(); e.preventDefault(); e.stopPropagation();
    });
  }
  const refreshTree = () => { renderTree(); renderProps(); };

  // ==================== simulation run ====================
  const R = { el: null, $: {} };
  const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5];

  function buildRun(el) {
    R.el = el;
    el.classList.add('tr-box');
    el.innerHTML = `
      <div class="tr-empty hint">No simulation is open.</div>
      <div class="tr-run">
        <section class="g"><h4>Replay</h4><div class="tr-ctl">
          <button class="tr-big" id="tr-rpB"></button>
          <div class="tr-time"><b id="tr-rpT">0.00 s</b><span id="tr-rpE"></span></div>
          <input type="range" id="tr-rpS" min="0" max="1" step="0.01" value="0" aria-label="Replay time">
          <div class="tr-cr"><button class="tr-play" id="tr-rpP"></button>
            <label class="tr-sel">Speed <select id="tr-rpV">${SPEEDS.map(v => `<option value="${v}"${v === 1 ? ' selected' : ''}>${v}×</option>`).join('')}</select></label></div>
          <div class="hint" id="tr-rpH"></div></div></section>
        <section class="g"><h4>Tool path</h4><div class="tr-ctl">
          <label class="tr-chk"><input type="checkbox" id="tr-tlC" checked> Show the path of the tool</label>
          <div class="tr-cr"><label class="tr-sel">Length <select id="tr-tlL"><option value="5">5 s</option><option value="10" selected>10 s</option><option value="30">30 s</option><option value="120">120 s</option></select></label>
            <button id="tr-tlX">Clear</button></div></div></section>
      </div>`;
    el.querySelectorAll('[id]').forEach(n => { R.$[n.id.slice(3)] = n; });
    const $ = R.$;
    $.rpB.addEventListener('click', () => (replay ? exitReplay() : enterReplay()));
    $.rpP.addEventListener('click', () => {
      if (!replay) return;
      if (!replay.playing && replay.t >= replay.t1) replay.t = replay.t0;
      replay.playing = !replay.playing; showReplay(); renderReplay();
    });
    $.rpS.addEventListener('input', () => { if (!replay) return; replay.t = +$.rpS.value; replay.playing = false; showReplay(); renderReplay(); });

    $.tlC.addEventListener('change', () => { trail.on = $.tlC.checked; clearTrail(); });
    $.tlL.addEventListener('change', () => { trail.secs = +$.tlL.value; trimTrail(); pushTrail(); });
    $.tlX.addEventListener('click', clearTrail);
  }
  function renderRun() {
    if (!R.el) return;
    const s = st().sim;
    R.el.classList.toggle('tr-none', !s);
    if (s) renderReplay();
  }

  // ---------- replay ----------
  let replay = null; // { sim, t0, t1, t, playing, q }
  function enterReplay() {
    const s = st().sim; if (!s || !st().viewer) return;
    if (s.running) { App.toast('Stop the simulation to replay the recording.', 'warn'); return; }
    const r = s.recRange();
    if (!r) { App.toast('Nothing is recorded yet. Run the simulation first.', 'warn'); return; }
    replay = { sim: s, t0: r[0], t1: r[1], t: r[0], playing: true, q: null };
    showReplay(); renderRun();
  }
  function exitReplay() {
    if (!replay) return;
    replay = null;
    const { sim: s, viewer: v, rb } = st();
    if (s && v && v.rb === rb) v.setPose(s.q);
    renderRun();
  }
  function showReplay() {
    const v = st().viewer, smp = replay.sim.sampleAt(replay.t);
    if (!smp || !v) return;
    replay.q = smp.q;
    v.setPose(smp.q.map(x => x * D));
  }
  function renderReplay() {
    if (!R.el) return;
    const $ = R.$, s = st().sim, r = replay, rng = s ? s.recRange() : null, can = !!s && !s.running && !!rng;
    const big = r ? 'close' : 'replay';
    if (R.bigIcon !== big) { R.bigIcon = big; $.rpB.innerHTML = `${App.icon(big)}<span>${r ? 'Exit replay' : 'Start replay'}</span>`; $.rpB.classList.toggle('pri', !r); }
    setOff($.rpB, !r && !can);
    const ic = r && r.playing ? 'pause' : 'play';
    if (R.playIcon !== ic) { R.playIcon = ic; $.rpP.innerHTML = `${App.icon(ic)}<span>${ic === 'pause' ? 'Pause' : 'Play'}</span>`; }
    setOff($.rpP, !r); setOff($.rpS, !r);
    if (r) {
      if (+$.rpS.max !== r.t1) $.rpS.max = r.t1;
      if (+$.rpS.min !== r.t0) $.rpS.min = r.t0;
      $.rpS.value = r.t;
    }
    // the readout counts from the beginning of the recording
    const len = r ? r.t1 - r.t0 : rng ? rng[1] - rng[0] : 0;
    setText($.rpT, fmt(r ? r.t - r.t0 : 0, 2) + ' s'); setText($.rpE, `of ${fmt(len, 2)} s`);
    setText($.rpH, r ? '' : !rng ? 'Nothing is recorded yet. Run the simulation first.' : s.running ? 'Stop the simulation to replay the recording.' : '');
  }
  function frameReplay(dt) {
    if (!replay) return;
    const s = st().sim;
    if (s !== replay.sim || s.running || !s.rec.count) { exitReplay(); return; }
    if (!replay.playing) return;
    replay.t += Math.min(dt || 0, 0.1) * (R.el ? +R.$.rpV.value : 1);
    if (replay.t >= replay.t1) { replay.t = replay.t1; replay.playing = false; }
    showReplay(); renderReplay();
  }

  // ---------- tool path ----------
  // points and their times in two arrays; `head` skips expired points so that trimming costs O(1) on average
  const trail = { on: true, secs: 10, pts: [], ts: [], head: 0, last: -1, pushed: 0 };
  function clearTrail() { trail.pts = []; trail.ts = []; trail.head = 0; trail.last = -1; pushTrail(); }
  function trimTrail() {
    const tr = trail, min = tr.last - tr.secs;
    while (tr.head < tr.ts.length && tr.ts[tr.head] < min) tr.head++;
    if (tr.head > 512 && tr.head > tr.ts.length / 2) { tr.pts.splice(0, tr.head); tr.ts.splice(0, tr.head); tr.head = 0; }
  }
  function pushTrail() {
    const v = st().viewer; if (!v) return;
    trail.pushed = performance.now();
    v.setTrail(trail.on && trail.pts.length - trail.head > 1 ? trail.pts.slice(trail.head) : null);
  }
  function frameTrail() {
    const { sim: s, viewer: v, rb } = st(), tr = trail;
    if (!s || !v || !tr.on) return;
    if (tr.last >= 0 && s.t < tr.last) clearTrail();
    if (!s.running || !v.T || v.rb !== rb) return;
    if (tr.last >= 0 && s.t - tr.last < 0.02 - 1e-9) return;
    tr.last = s.t;
    tr.pts.push(App.Tf.apply(v.T[rb.tcp.body], rb.tcp.point)); tr.ts.push(s.t);
    trimTrail();
    // a long path is uploaded less often: the whole buffer is rewritten each time
    if (tr.pts.length - tr.head < 1000 || performance.now() - tr.pushed > 100) pushTrail();
  }

  // ==================== events ====================
  function onRobot() {
    exitReplay(); clearTrail();
    if (!applying) {
      drafts.clear(); note = ''; noteErr = false;
      T.cur = st().rb ? idOf(st().sel) : 'root';
    }
    readLinks(); refreshTree(); renderRun();
  }
  App.on('robot', onRobot);
  App.on('project', () => {
    if (!st().sim) { exitReplay(); drafts.clear(); note = ''; noteErr = false; T.links = null; T.cur = 'root'; clearTrail(); renderRun(); }
    else if (!applying) readLinks();
    refreshTree();
  });
  App.on('config', () => { if (!applying) readLinks(); refreshTree(); renderRun(); });
  App.on('user', () => { note = ''; noteErr = false; refreshTree(); });
  App.on('alarms', renderTree);
  App.on('select', () => {
    if (ready()) {
      const sel = st().sel;
      if (partOf(T.cur) !== sel) { T.cur = idOf(sel); note = ''; noteErr = false; }
      if (T.el) { if (T.cur !== 'root') T.open.add('root'); refreshTree(); revealRow(); liveRange(true); }
    }
  });
  App.on('live', () => { if (st().sim) { liveTcp(); liveRange(); renderRun(); } });
  App.on('frame', dt => { if (st().sim) { frameReplay(dt); frameTrail(); } });

  App.Tree = {
    build(treeEl, runEl) { buildTree(treeEl); buildRun(runEl); readLinks(); refreshTree(); renderRun(); },
  };
  App.Replay = { get active() { return !!replay; }, exit: exitReplay };
})();
