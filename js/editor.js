// Programming environment: program library, text editor for the robot language, search, positions, teaching, running.
// Runs docked in the simulator (host = App.ProgHost) and in its own window (host = App.Link.connect()).
'use strict';
(function () {
  const { esc } = App, PR = App.Program, LN = App.Lines, ls = App.Store.ls;
  const LH = 20, PAD = 6, PADX = 8, OVER = 25;          // line height, paddings [px] (same values in editor.css), lines drawn beyond the view
  const SAVE_MS = 800, NARROW = 560, MAX_UNDO = 1000;
  const OFF = { online: false, robotId: null, robotName: '', programId: null, state: 'idle', active: false, line: -1, msg: '', simRunning: false, estop: false, replay: false };
  const NOT_CONNECTED = 'Simulator not connected. Open a simulation in ArmCtrl.';
  const COMMENT = /^\s*'/, NOPOS = /^\s*(?:'|(?:CALL|MSG)\b)/i;  // NOPOS: free text, no position names in it
  const SIDES = ['explorer', 'search', 'positions', 'lines', 'assistant'];

  const svg = p => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const IC = {
    files: svg('<path d="M8 3.5H15L19 7.5V17H8ZM15 3.5V7.5H19M8 7H5V20.5H16V17"/>'),
    search: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15L20.5 20.5"/>'),
    undo: svg('<path d="M8.5 5L4.5 9L8.5 13M4.5 9H14A5 5 0 0 1 14 19H9"/>'),
    redo: svg('<path d="M15.5 5L19.5 9L15.5 13M19.5 9H10A5 5 0 0 0 10 19H15"/>'),
    runfrom: svg('<path d="M4 5H11M4 10H8M4 15H8M4 20H11"/><path d="M12 7.5L20.5 12.5L12 17.5Z" fill="currentColor"/>'),
    up: svg('<path d="M6 14.5L12 8.5L18 14.5"/>'), down: svg('<path d="M6 9.5L12 15.5L18 9.5"/>'), right: svg('<path d="M9.5 6L15.5 12L9.5 18"/>'),
    lines: svg('<path d="M5 4H19V20H5ZM8.5 8.5H15.5M8.5 12H15.5M8.5 15.5H12.5"/>'),
    chat: svg('<path d="M4 5H20V16.5H11L6.5 20.5V16.5H4ZM8 9H16M8 12.5H13"/>'),
    hint: svg('<path d="M4 6.5H20M4 11H9"/><path d="M12.5 11H20V19.5H12.5ZM15 14H17.5M15 16.8H17.5"/>'),
  };

  const ui = {
    root: null, host: null, standalone: false, docs: new Map(), id: null, list: [], defs: new Map(), listErr: '', triedDefs: false,
    side: 'explorer', sideW: 230, narrow: false, open: new Set(), shut: new Set(), posOpen: null, prob: false, robotKey: '',
    s: OFF, skey: '', rows: new Map(), cw: 0, before: null, comp: null, userScroll: 0, shown: false,
    autoId: null, ready: Promise.resolve(), isReady: false, busy: false, opening: 0,
    speed: { MOVJ: '25.00', MOVL: '100.0', MOVC: '100.0' }, kind: 'MOVJ',
    auto: true, hush: null, ghost: null,                 // suggestions while typing; line where Escape hid them; predicted rest of the line
    ctx: null, follow: true, followAt: 0, follow1: null,         // follow into called programs; program to go back to
    asstW: 380, asst: false, lineOpen: null, lineShut: new Set(),
    f: { open: false, rep: false, cs: false, word: false, hits: [], by: new Map() },
    q: { cs: false, word: false, seq: 0 }, pop: null, pal: null, model: { key: '', bad: false, id: null, off: null, tool: null },
  };
  let ta, sheet, layer, gutter, scroll;
  const $e = id => ui.root.querySelector('#ed-' + id);
  const cur = () => (ui.id ? ui.docs.get(ui.id) || null : null);
  const st = () => (ui.host && ui.host.status()) || OFF;
  const eng = () => App.Auth.can('program');
  const norm = s => String(s).replace(/\r\n?/g, '\n');
  const round3 = x => +x.toFixed(3);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const setHtml = (n, h) => { if (n._h !== h) { n._h = h; n.innerHTML = h; } };
  const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
  const setTitle = (n, t) => { if (n.title !== t) n.title = t; };
  const timers = {};
  function later(k, fn, ms) { if (timers[k]) return; timers[k] = setTimeout(() => { timers[k] = 0; fn(); }, ms); }

  // ==================== document ====================
  function samePos(a, b) {
    if (a === b) return true;
    const k = Object.keys(a);
    return k.length === Object.keys(b).length && k.every(n => b[n] && a[n].length === b[n].length && a[n].every((x, i) => x === b[n][i]));
  }
  // d.pos objects are never changed in place: undo entries keep references to them
  function mkDoc(r) {
    const src = norm(r.src);
    const d = { id: r.id, name: r.name, robotId: r.robotId, robotName: r.robotName, createdAt: r.createdAt, src, pos: r.pos,
      base: { src, pos: r.pos, modifiedAt: r.modifiedAt }, undo: [], redo: [], sel: [0, 0], top: 0, left: 0, syntax: [], calls: [], callIns: [], motion: [], others: [], errs: new Map(),
      snip: null, timer: 0, ptimer: 0, chain: Promise.resolve(true), clash: null, gone: false, restore: false, closed: false, err: '' };
    derive(d); syntax(d);
    return d;
  }
  const dirty = d => d.src !== d.base.src || !samePos(d.pos, d.base.pos);
  const differs = (rec, b) => norm(rec.src) !== b.src || !samePos(rec.pos, b.pos);
  function derive(d) {
    d.lines = d.src.split('\n');
    const s = new Array(d.lines.length); let o = 0;
    for (let i = 0; i < s.length; i++) { s[i] = o; o += d.lines[i].length + 1; }
    d.starts = s; d.used = null;
  }
  function lineAt(d, off) {
    const s = d.starts; let a = 0, b = s.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (s[m] <= off) a = m; else b = m - 1; }
    return a;
  }
  const lineEnd = (d, li) => d.starts[li] + d.lines[li].length;
  // position name -> lines that use it
  function uses(d) {
    if (d.used) return d.used;
    const u = new Map();
    d.lines.forEach((t, i) => {
      if (NOPOS.test(t)) return;
      const m = /\bP\d{3}\b/i.exec(t);
      if (m) { const n = m[0].toUpperCase(); if (!u.has(n)) u.set(n, []); u.get(n).push(i); }
    });
    return (d.used = u);
  }
  function syntax(d) {
    clearTimeout(d.ptimer); d.ptimer = 0;
    const p = PR.parse(d.src, d.pos);
    d.syntax = p.errors; d.callIns = p.ins.filter(i => i.op === 'CALL');
    checkCalls(d); mapErrors(d);
  }
  const callKey = n => String(n).replace(/\s+/g, ' ').trim().toLowerCase();
  const called = (d, name) => ui.list.find(r => r.robotId === d.robotId && callKey(r.name) === callKey(name)) || null;
  // CALL lines whose program doesn't exist; returns true when the result changed
  function checkCalls(d) {
    const old = JSON.stringify(d.calls);
    d.calls = !ui.listOk ? [] : d.callIns.map(i => {
      const r = called(d, i.name);
      return r && r.id !== d.id ? null : r ? { line: i.line, msg: 'A program can\'t call itself' } : { line: i.line, msg: `Program "${i.name}" does not exist for this robot`, name: i.name };
    }).filter(Boolean);
    return JSON.stringify(d.calls) !== old;
  }
  function mapErrors(d) {
    d.errs = new Map();
    d.syntax.concat(d.calls, d.motion).forEach(p => { if (!d.errs.has(p.line)) d.errs.set(p.line, []); d.errs.get(p.line).push(p.msg); });
  }

  // ---------- editing: every change goes through apply() ----------
  function diff(a, b, hint = Infinity) {
    const n = Math.min(a.length, b.length), mx = Math.min(n, hint);
    let p = 0; while (p < mx && a.charCodeAt(p) === b.charCodeAt(p)) p++;
    let s = 0; while (s < n - p && a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)) s++;
    return { from: p, del: a.slice(p, a.length - s), ins: b.slice(p, b.length - s) };
  }
  // undo entry; continuous typing or deleting is joined into one
  function record(d, e) {
    const u = d.undo[d.undo.length - 1], now = Date.now();
    const join = u && e.kind && u.kind === e.kind && !d.redo.length && now - u.at < 1500 && !e.pos1 && !u.pos1;
    d.redo = [];
    if (join && e.kind === 'same' && e.from === u.from && e.del === u.ins) { u.ins = e.ins; u.after = e.after; u.at = now; return; }
    if (join && e.kind === 'ins' && !e.del && !e.ins.includes('\n') && e.from === u.from + u.ins.length) { u.ins += e.ins; u.after = e.after; u.at = now; return; }
    if (join && e.kind === 'del' && !e.ins && !u.ins && e.from + e.del.length === u.from) { u.del = e.del + u.del; u.from = e.from; u.after = e.after; u.at = now; return; }
    if (join && e.kind === 'del' && !e.ins && !u.ins && e.from === u.from) { u.del += e.del; u.after = e.after; u.at = now; return; }
    e.at = now; d.undo.push(e);
    if (d.undo.length > MAX_UNDO) d.undo.shift();
  }
  // A change of a placeholder that the block uses more than once: one change that covers all its places, or null.
  // The stop that is edited becomes the current one, also when it was reached with the mouse.
  function mirrored(d, x) {
    const s = d.snip, end = x.from + x.del.length, has = c => x.from >= c[0] && end <= c[1];
    if (!s) return null;
    if (!has(s.stops[s.i])) { const j = s.stops.findIndex(has); if (j < 0) return null; s.i = j; }
    const c = s.stops[s.i], M = c[3] == null ? [] : s.mirrors.filter(m => m[2] === c[3]);
    if (!M.length || x.ins.includes('\n')) return null;
    const word = d.src.slice(c[0], x.from) + x.ins + d.src.slice(end, c[1]), last = M[M.length - 1][1], grow = q => word.length - (q[1] - q[0]);
    let ins = word, at = c[1];
    M.forEach(m => { ins += d.src.slice(at, m[0]) + word; at = m[1]; });
    const move = q => (q <= c[0] ? q : q + grow(c) + M.reduce((n, m) => n + (m[1] <= q ? grow(m) : 0), 0));
    const range = q => { const a = move(q[0]); return [a, a + (q === c || M.includes(q) ? word.length : q[1] - q[0]), ...q.slice(2)]; };
    return { from: c[0], del: d.src.slice(c[0], last), ins, snip: { i: s.i, stops: s.stops.map(range), mirrors: s.mirrors.map(range) } };
  }
  function shiftSnip(d, from, del, ins) {
    const s = d.snip;
    if (!s) return;
    const end = from + del, dl = ins - del, c = s.stops[s.i];
    if (from < c[0] || end > c[1]) { d.snip = null; return; }
    s.stops.concat(s.mirrors).forEach(x => { if (x === c) x[1] += dl; else if (x[0] >= end) { x[0] += dl; x[1] += dl; } });
  }
  // Brings the text field to d.src. In a long program the browser is much faster with small edit commands inside one line than
  // with writing the field, but slower with edit commands over several lines. So: changed lines one by one, else write the field.
  function fillText(d, hint) {
    const x = diff(ta.value, d.src, hint), A = x.del.split('\n'), B = x.ins.split('\n'), n = A.length;
    if (!x.del && !x.ins) return;
    if (document.activeElement === ta && !ta.readOnly && !ui.comp && x.del.length + x.ins.length < 2000 && (n === B.length ? n < 40 : n + B.length === 3)) {
      const L = [], top = scroll.scrollTop, left = scroll.scrollLeft;
      if (n !== B.length) L.push(x);
      else { let at = x.from; A.forEach((t, i) => { if (t !== B[i]) { const y = diff(t, B[i]); y.from += at; L.push(y); } at += t.length + 1; }); }
      ui.self = true;
      try { for (const y of L.reverse()) { ta.setSelectionRange(y.from, y.from + y.del.length); document.execCommand(y.ins ? 'insertText' : 'delete', false, y.ins); } } finally { ui.self = false; }
      if (scroll.scrollTop !== top) scroll.scrollTop = top;
      if (scroll.scrollLeft !== left) scroll.scrollLeft = left;
    } else ta.setRangeText(x.ins, x.from, x.from + x.del.length);
    if (ta.value !== d.src) ta.value = d.src;
  }
  function apply(d, from, del, ins, sel, pos, native) {
    d.src = d.src.slice(0, from) + ins + d.src.slice(from + del);
    if (pos) d.pos = pos;
    d.sel = sel.slice();
    if (d.motion.length) { d.motion = []; mapErrors(d); }
    d.others = []; ui.docs.forEach(x => { if (x.others.length) x.others = x.others.filter(p => p.progId !== d.id); });
    ui.ghost = null;
    shiftSnip(d, from, del, ins.length);
    derive(d);
    if (d === cur()) {
      if (!native) {
        if (del || ins) fillText(d, from);
        ta.setSelectionRange(sel[0], sel[1]);
      }
      if (ui.f.open) computeHits();
      layout(); paint(); caretInfo();
      if (pos) renderPositions(); else later('pos', renderPositions, 300);
    }
    clearTimeout(d.ptimer);
    d.ptimer = setTimeout(() => { syntax(d); if (d === cur()) { paint(); renderProblems(); caretInfo(); } }, 120);
    schedule(d);
    refreshSoon();
  }
  // replaces the whole text (only the difference is stored and written)
  function change(d, text, o = {}) {
    text = norm(text);
    const x = diff(d.src, text, o.hint), pos = o.pos && o.pos !== d.pos ? o.pos : null;
    if (!x.del && !x.ins && !pos) return false;
    const after = o.sel || [x.from + x.ins.length, x.from + x.ins.length], m = ui.comp || pos ? null : mirrored(d, x);
    if (m) {
      if (o.record !== false) record(d, { from: m.from, del: m.del, ins: m.ins, before: o.before || d.sel.slice(), after: after.slice(), pos0: null, pos1: null, kind: 'same' });
      d.snip = null; apply(d, m.from, m.del.length, m.ins, after, null, false); d.snip = m.snip;
      return true;
    }
    if (o.record !== false) record(d, { from: x.from, del: x.del, ins: x.ins, before: o.before || d.sel.slice(), after: after.slice(), pos0: pos ? d.pos : null, pos1: pos, kind: o.kind || null });
    apply(d, x.from, x.del.length, x.ins, after, pos, o.native);
    return true;
  }
  function undo(back) {
    const d = cur();
    if (!d || !canEdit(d)) { refuse(); return; }
    if (ui.comp) return;
    const u = (back ? d.undo : d.redo).pop();
    if (!u) return;
    closePop(); d.snip = null;
    (back ? d.redo : d.undo).push(u); u.at = 0;
    if (back) apply(d, u.from, u.ins.length, u.del, u.before, u.pos0); else apply(d, u.from, u.del.length, u.ins, u.after, u.pos1);
    reveal(d, lineAt(d, d.sel[1]));
  }

  // ---------- rights ----------
  const inUse = (s, id) => !!(s.online && s.active && (Array.isArray(s.ids) && s.ids.length ? s.ids.includes(id) : s.programId === id));
  const running = id => inUse(st(), id);               // also true for the programs that the running one calls
  const canEdit = d => !!d && eng() && !running(d.id);
  async function mayEdit(id) {
    if (!(await App.Auth.requireEng('program'))) return false;
    if (id && running(id)) { App.toast('This program is running. Stop the program to edit it.', 'warn'); return false; }
    return true;
  }
  function refuse() {
    const b = $e('bar');
    if (b.hidden) return;
    b.classList.remove('ed-flash'); void b.offsetWidth; b.classList.add('ed-flash');
  }

  // ==================== saving ====================
  function schedule(d) {
    clearTimeout(d.timer);
    d.timer = d.closed || !dirty(d) ? 0 : setTimeout(() => save(d), SAVE_MS);
  }
  function save(d, explicit) {
    clearTimeout(d.timer); d.timer = 0;
    if (explicit && canEdit(d) && !ui.comp) {
      const t = d.lines.map(LN.upper).join('\n');
      if (t !== d.src) { change(d, t, { sel: d.sel.slice() }); clearTimeout(d.timer); d.timer = 0; }
    }
    d.chain = d.chain.then(() => doSave(d)).catch(e => { console.error(e); return false; });
    return d.chain;
  }
  async function doSave(d) {
    if (d.closed) return true;
    if (!dirty(d) && !d.restore) { if (d.gone) return false; d.err = ''; refreshSoon(); return true; }
    if (d.clash || (d.gone && !d.restore)) return false;
    const src = d.src, pos = d.pos;
    try {
      const now = await App.Programs.get(d.id);
      if (d.closed) return true;
      if (!now && !d.restore) { d.gone = true; refresh(); return false; }
      if (now && differs(now, d.base)) { d.clash = now; refresh(); return false; }
      if (now) d.name = now.name;
      const r = await App.Programs.put({ id: d.id, name: d.name, robotId: d.robotId, robotName: d.robotName, src, pos, createdAt: d.createdAt });
      d.base = { src, pos, modifiedAt: r.modifiedAt };
      d.gone = false; d.restore = false; d.err = '';
      if (dirty(d) && !d.timer) schedule(d);
      refresh();
      return true;
    } catch (e) {
      const m = String((e && e.message) || e);
      if (d.err !== m) App.toast(`${d.name} could not be saved: ${m}`, 'error', 7000);
      d.err = m; refresh();
      return false;
    }
  }
  const flush = () => Promise.all([...ui.docs.values()].map(d => save(d)));
  const unsaved = () => [...ui.docs.values()].some(d => dirty(d) || d.gone);
  // the program was changed or removed in another place
  async function sync(d) {
    const now = await App.Programs.get(d.id);
    if (d.closed) return;
    if (!now) {
      if (dirty(d)) { d.gone = true; refresh(); } else { drop(d); App.toast(`${d.name} was deleted.`, 'info'); }
      return;
    }
    d.gone = false; d.name = now.name; d.robotName = now.robotName;
    if (!differs(now, d.base)) { d.base.modifiedAt = now.modifiedAt; d.clash = null; if (!d.timer) schedule(d); } else if (!dirty(d) || !differs(now, d)) adopt(d, now); else d.clash = now;
    refresh();
  }
  function adopt(d, rec) {
    const src = norm(rec.src), n = src.length;
    d.clash = null; d.err = ''; d.base = { src, pos: rec.pos, modifiedAt: rec.modifiedAt };
    if (d === cur()) closePop();
    change(d, src, { pos: samePos(d.pos, rec.pos) ? null : rec.pos, sel: d.sel.map(x => Math.min(x, n)) });
    schedule(d); syntax(d);
    if (d === cur()) { paint(); renderPositions(); renderProblems(); }
  }
  function keepMine(d) {
    // the stored version becomes the base, so the next save replaces it
    const c = d.clash;
    d.clash = null; d.base = { src: norm(c.src), pos: c.pos, modifiedAt: c.modifiedAt };
    refresh();
    return save(d);
  }

  // buttons of the bar "changed / deleted in another window"
  async function settle(d, how) {
    if (!d || !(await mayEdit(d.id)) || d.closed) return;
    if (how === 'restore') { if (d.gone) { d.restore = true; await save(d); } return; }
    if (!d.clash) return;                                // solved in the meantime
    if (how === 'mine') await keepMine(d); else { adopt(d, d.clash); refresh(); }
  }

  // ==================== open documents ====================
  const tabKey = () => 'ed.tabs.' + (ui.standalone ? 'window' : 'dock');
  const saveTabs = () => { if (ui.isReady) ls.set(tabKey(), { ids: [...ui.docs.keys()], id: ui.id }); };
  async function restore() {
    const t = ls.get(tabKey(), null);
    if (!t || !Array.isArray(t.ids)) return;
    for (const id of t.ids.slice(0, 20)) {
      if (typeof id !== 'string' || ui.docs.has(id)) continue;
      const r = await App.Programs.get(id);
      if (r && !App.Programs.validate(r)) ui.docs.set(id, mkDoc(r));
    }
    if (!ui.id && ui.docs.size) activate(ui.docs.has(t.id) ? t.id : [...ui.docs.keys()][0]);
  }
  async function open(id, at, quiet) {
    ui.opening++;
    try {
      await ui.ready;
      if (!ui.docs.has(id)) {
        const r = await App.Programs.get(id);
        if (!r) { App.toast('This program does not exist any more.', 'error'); return false; }
        const e = App.Programs.validate(r);
        if (e) { App.toast(e, 'error', 6000); return false; }
        if (!ui.docs.has(id)) ui.docs.set(id, mkDoc(r));
      }
      if (ui.id !== id) activate(id);
      if (at) select(cur(), at.line, at.from || 0, at.to != null ? at.to : at.from || 0);
      if (ui.narrow && ui.side && ui.side !== 'positions' && ui.side !== 'assistant') setSide(null);
      if (!quiet) focus();
      return true;
    } catch (e) { console.error(e); App.toast('The program could not be opened: ' + ((e && e.message) || e), 'error', 6000); return false; } finally { ui.opening--; }
  }
  function activate(id) {
    const old = cur();
    if (old) old.snip = null;
    if (ui.comp) compositionEnd();
    closePop(); ui.ghost = null; ui.hush = null;
    ui.id = ui.docs.has(id) ? id : null;
    const d = cur();
    $e('area').hidden = !d; $e('help').hidden = !d; $e('empty').hidden = !!d;
    if (d) {
      const top = d.top, left = d.left;
      ta.value = d.src; ta.setSelectionRange(d.sel[0], d.sel[1]);
      if (ui.f.open) computeHits();
      layout(); scroll.scrollTop = top; scroll.scrollLeft = left;
    }
    saveTabs(); refresh(); paint(); caretInfo(); renderPositions(); renderProblems(); checkModel();
    const t = ui.root.querySelector('.ed-tab.on'); if (t) t.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (d) setTimeout(() => { const n = Object.keys(d.pos).sort().slice(0, 40); n.forEach(x => tcp(d.robotId, d.pos[x])); }, 150); // ready before the first list of positions
  }
  function drop(d) {
    const ids = [...ui.docs.keys()], i = ids.indexOf(d.id);
    d.closed = true; clearTimeout(d.timer); clearTimeout(d.ptimer);
    ui.autoId = st().programId;                         // a program that was closed is not opened again by itself
    if (ui.id === d.id) { ui.comp = null; ui.id = null; ui.docs.delete(d.id); activate(ids[i + 1] || ids[i - 1] || null); } else { ui.docs.delete(d.id); saveTabs(); refresh(); }
  }
  async function closeTab(id) {
    const d = ui.docs.get(id);
    if (!d) return;
    if ((dirty(d) || d.gone) && !(await save(d))) {
      if (!(await App.Auth.confirm('Close program', `The last changes in ${esc(d.name)} are not saved. Close it without saving?`, 'Close without saving'))) return;
    }
    if (ui.docs.get(id) === d) drop(d);
    focus();
  }
  function cycleTab(dir) {
    const ids = [...ui.docs.keys()];
    if (ids.length > 1) { activate(ids[(ids.indexOf(ui.id) + dir + ids.length) % ids.length]); focus(); }
  }

  // ==================== text view ====================
  function charW() {
    if (ui.cw) return ui.cw;
    const m = $e('meas'); m.textContent = '0'.repeat(100);
    const w = m.getBoundingClientRect().width / 100;
    if (w > 0) ui.cw = w;
    return w || 8.2;
  }
  function textW(t) {
    if (/^[\x20-\x7e]*$/.test(t)) return t.length * charW();
    const m = $e('meas'); m.textContent = t;
    return m.getBoundingClientRect().width;
  }
  const gutterW = d => Math.ceil(Math.max(3, String(d.lines.length).length) * charW()) + 30;
  // the text box is as large as its text: it never scrolls itself, so text and highlighting can't drift apart
  function layout() {
    const d = cur();
    if (!d) return;
    let mx = 0;
    for (const t of d.lines) { const n = /[^\x20-\x7e]/.test(t) ? t.length * 2 + (t.split('\t').length - 1) * 2 : t.length; if (n > mx) mx = n; }
    const G = gutterW(d), g = G + 'px', w = Math.ceil(G + PADX + mx * charW() + 60) + 'px', h = PAD + d.lines.length * LH + 100 + 'px';
    if (gutter.style.width !== g) gutter.style.width = g;
    if (sheet.style.width !== w) sheet.style.width = w;
    if (sheet.style.height !== h) sheet.style.height = h;
    if (ta.scrollTop) ta.scrollTop = 0;
    if (ta.scrollLeft) ta.scrollLeft = 0;
  }
  const TOK = /(\*\w*)|\b(MOVJ|MOVL|MOVC|IMOV)\b|\b(TIMER|JUMP|IF|NOP|END|RET|SET|INC|DEC|TOOL|FRAME|HAND|SHIFT|ARCON|ARCOF|OPEN|CLOSE|OFF|BASE|UF\d)\b|\b([PB]\d{3})\b|\b(VJ|V|T|R?[XYZ])(?==)|(-?\d+(?:\.\d+)?)/gi;
  const TCLS = ['', 'l', 'k', 'w', 'p', 'a', 'n'];
  function hl(t) {
    if (COMMENT.test(t)) return `<span class="ed-c">${esc(t)}</span>`;
    const f = /^(\s*)(CALL|MSG)\b(.*)$/i.exec(t);
    if (f) return `${f[1]}<span class="ed-w">${f[2]}</span><span class="ed-${/^c/i.test(f[2]) ? 'l' : 's'}">${esc(f[3])}</span>`;
    let out = '', at = 0;
    for (const m of t.matchAll(TOK)) {
      let g = 1; while (g < 6 && m[g] === undefined) g++;
      out += esc(t.slice(at, m.index)) + `<span class="ed-${TCLS[g]}">${esc(m[0])}</span>`;
      at = m.index + m[0].length;
    }
    return out + esc(t.slice(at));
  }
  function lineHtml(t, hits, bad, ghost) {
    let h = ''; const g = ghost ? `<span class="ed-gt">${esc(ghost)}</span>` : '';
    if (hits) {
      let x = 0; h = '<div class="ed-mk">';
      hits.forEach(k => { h += esc(t.slice(x, k.from)) + `<mark${k.cur ? ' class="cur"' : ''}>${esc(t.slice(k.from, k.to))}</mark>`; x = k.to; });
      h += '</div>';
    }
    if (!bad) return `${h}<div class="ed-tx">${hl(t)}${g}</div>`;
    const n = /^\s*/.exec(t)[0].length;
    return `${h}<div class="ed-tx">${esc(t.slice(0, n))}<span class="ed-sq">${hl(t.slice(n))}</span>${g}</div>`;
  }
  // kind 1 = the robot is at this line, 2 = next start line
  function markOf(d) {
    const s = ui.s;
    if (!s.online || (s.curId || s.programId) !== d.id || !(s.line >= 0) || (!s.active && s.state === 'end')) return { line: -1, kind: 0 };
    return { line: s.line, kind: s.active ? 1 : 2 };
  }
  const caretOff = () => (ta.selectionDirection === 'backward' ? ta.selectionStart : ta.selectionEnd);
  // only the visible lines exist in the page; a line is rewritten only when it changed
  function paint() {
    const d = cur();
    if (!d || !scroll.clientHeight) return;
    const n = d.lines.length, top = scroll.scrollTop, caret = lineAt(d, caretOff()), mk = markOf(d);
    const a = Math.max(0, Math.floor((top - PAD) / LH) - OVER), b = Math.min(n - 1, Math.ceil((top + scroll.clientHeight) / LH) + OVER);
    ui.rows.forEach((r, i) => { if (i < a || i > b) { r.ln.remove(); r.gn.remove(); ui.rows.delete(i); } });
    for (let i = a; i <= b; i++) {
      let r = ui.rows.get(i);
      if (!r) {
        r = { ln: document.createElement('div'), gn: document.createElement('div'), key: null, cls: null, gt: '' };
        r.ln.style.top = r.gn.style.top = PAD + i * LH + 'px'; r.gn.textContent = i + 1;
        layer.appendChild(r.ln); gutter.appendChild(r.gn); ui.rows.set(i, r);
      }
      const t = d.lines[i], errs = d.errs.get(i), hits = ui.f.open ? ui.f.by.get(i) : null, ghost = ui.ghost && ui.ghost.li === i ? ui.ghost.rest : '';
      const key = (errs ? '1' : '0') + (hits ? hits.map(h => `${h.from}-${h.to}${h.cur ? '!' : ''}`).join() : '') + '|' + ghost + '|' + t;
      if (r.key !== key) { r.key = key; r.ln.innerHTML = lineHtml(t, hits, !!errs, ghost); }
      const cls = (i === caret ? ' cur' : '') + (errs ? ' err' : '') + (mk.line === i ? (mk.kind === 1 ? ' run' : ' next') : '');
      if (r.cls !== cls) { r.cls = cls; r.ln.className = 'ed-ln' + cls; r.gn.className = 'ed-gn' + cls; }
      const gt = errs ? errs.join('\n') : mk.line === i ? (mk.kind === 1 ? 'The robot is here' : 'Next start line') : '';
      if (r.gt !== gt) { r.gt = gt; r.gn.title = gt; }
    }
  }
  function reveal(d, li, center) {
    const y = PAD + li * LH, h = scroll.clientHeight, t = scroll.scrollTop;
    if (!h) return;
    if (center) { if (y < t + LH || y > t + h - 3 * LH) scroll.scrollTop = Math.max(0, y - h / 3); }
    else if (y < t + PAD) scroll.scrollTop = Math.max(0, y - PAD);
    else if (y + LH > t + h - 16) scroll.scrollTop = y + LH - h + 20;
    const off = caretOff(), cl = lineAt(d, off), w = scroll.clientWidth - gutterW(d), x = PADX + textW(d.lines[cl].slice(0, off - d.starts[cl]));
    if (x < scroll.scrollLeft + PADX) scroll.scrollLeft = Math.max(0, x - 60);
    else if (x > scroll.scrollLeft + w - 30) scroll.scrollLeft = x - w + 60;
    d.top = scroll.scrollTop; d.left = scroll.scrollLeft;
  }
  function setSel(d, a, b, dir) { ta.setSelectionRange(a, b, dir || 'none'); d.sel = [a, b]; }
  function select(d, line, from, to) {
    if (!d) return;
    const li = App.clamp(line, 0, d.lines.length - 1), L = d.lines[li].length, s = d.starts[li];
    setSel(d, s + Math.min(from, L), s + Math.min(to, L));
    reveal(d, li, true); paint(); caretInfo();
  }
  function gotoLine(li) {
    const d = cur();
    if (!d) return;
    li = App.clamp(li, 0, d.lines.length - 1);
    const n = /^\s*/.exec(d.lines[li])[0].length;
    select(d, li, n, n); focus();
  }

  // ---------- caret: status bar and help line ----------
  function caretInfo() {
    const d = cur();
    if (!d) { setText($e('sPos'), ''); return; }
    const off = caretOff(), li = lineAt(d, off), n = ta.selectionEnd - ta.selectionStart;
    setText($e('sPos'), `Ln ${li + 1}, Col ${off - d.starts[li] + 1}` + (n ? ` (${n} selected)` : ''));
    const t = d.lines[li], errs = d.errs.get(li);
    let h;
    if (errs) h = `<span class="ed-herr">${esc(errs[0])}</span>`;
    else {
      const x = LN.help(t);
      h = x ? `<code>${esc(x.syntax)}</code><span title="${esc(x.text)}">${esc(x.title)}. ${esc(x.limits || x.text)}</span>` : '<span>Type an instruction. Ctrl+Space shows suggestions, Tab goes into the open list.</span>';
    }
    setHtml($e('help'), h);
  }
  function caretMoved() {
    const d = cur();
    if (!d || ui.comp || ta.value !== d.src) return;    // when the text differs, an input event follows
    const a = ta.selectionStart, b = ta.selectionEnd;
    d.sel = [a, b];
    if (d.snip) { const s = d.snip.stops, l = lineAt(d, a); if (l < lineAt(d, s[0][0]) || l > lineAt(d, s[s.length - 1][1])) d.snip = null; }
    if (ui.pop && ui.pop.at !== a) closePop();
    if (ui.ghost && ui.ghost.at !== a) ui.ghost = null;
    if (ui.hush && ui.hush.li !== lineAt(d, a)) ui.hush = null;
    paint(); caretInfo();
  }

  // ---------- input ----------
  function onInput(e) {
    const d = cur();
    if (!d || ui.self) return;
    const sel = [ta.selectionStart, ta.selectionEnd], before = ui.before || d.sel, type = e.inputType || '';
    ui.before = null;
    if (!canEdit(d) && !ui.comp) { ta.value = d.src; ta.setSelectionRange(d.sel[0], d.sel[1]); refuse(); return; }
    const typed = type === 'insertText', del = type.startsWith('delete') && type !== 'deleteByCut' && type !== 'deleteByDrag';
    change(d, ta.value, { native: true, hint: Math.min(before[0], sel[0]), before: before.slice(), sel, kind: typed ? 'ins' : del ? 'del' : null, record: !ui.comp });
    if (ui.comp) return;
    if (typed || (del && (ui.auto || (ui.pop && !ui.pop.soft)))) { suggest('type'); ghost(); } else closePop();
  }
  // an IME composition becomes one undo entry
  function compositionEnd() {
    const c = ui.comp, d = cur();
    ui.comp = null;
    if (!c || !d || c.id !== d.id) return;
    const sel = [ta.selectionStart, ta.selectionEnd];
    if (ta.value !== d.src) change(d, ta.value, { native: true, sel, record: false });
    const m = d.snip && mirrored(d, { from: d.snip.stops[d.snip.i][1], del: '', ins: '' });
    if (m && m.ins !== m.del) { d.snip = null; apply(d, m.from, m.del.length, m.ins, sel, null, false); d.snip = m.snip; }
    const x = diff(c.src, d.src, c.sel[0]);
    if (x.del || x.ins) record(d, { from: x.from, del: x.del, ins: x.ins, before: c.sel, after: sel, pos0: null, pos1: null, kind: null });
  }

  // ---------- line commands ----------
  function lineRange(d) {
    const [a, b] = d.sel, la = lineAt(d, a); let lb = lineAt(d, b);
    if (lb > la && b === d.starts[lb]) lb--;
    return [la, lb];
  }
  const joinLines = (d, la, lb, mid) => d.lines.slice(0, la).concat(mid, d.lines.slice(lb + 1)).join('\n');
  function lineCmd(cmd) {
    const d = cur();
    if (!d) return;
    if (!canEdit(d)) { refuse(); return; }
    closePop();
    const [la, lb] = lineRange(d), [a, b] = d.sel, L = d.lines.slice(la, lb + 1), size = L.join('\n').length + 1, n = d.lines.length;
    const put = (t, x, y) => change(d, t, { sel: [Math.min(x, t.length), Math.min(y, t.length)] });
    if (cmd === 'dupDown' || cmd === 'dupUp') {
      const k = cmd === 'dupDown' ? size : 0;
      put(joinLines(d, la, lb, L.concat(L)), a + k, b + k);
    } else if (cmd === 'up') {
      if (!la) return;
      const k = d.lines[la - 1].length + 1;
      put(joinLines(d, la - 1, lb, L.concat(d.lines[la - 1])), a - k, b - k);
    } else if (cmd === 'down') {
      if (lb >= n - 1) return;
      const k = d.lines[lb + 1].length + 1;
      put(joinLines(d, la, lb + 1, [d.lines[lb + 1]].concat(L)), a + k, b + k);
    } else if (cmd === 'del') {
      put(joinLines(d, la, lb, []), d.starts[la], d.starts[la]);
    } else {
      const full = L.filter(t => t.trim()), off = full.length > 0 && full.every(t => COMMENT.test(t));
      const f = cmd === 'comment' ? (off ? t => t.replace(/^(\s*)' ?/, '$1') : t => (t.trim() || L.length === 1 ? t.replace(/^\s*/, m => m + "' ") : t))
        : cmd === 'indent' ? t => (t.trim() ? '  ' + t : t) : t => t.replace(/^( {1,2}|\t)/, '');
      const M = L.map(f), s = d.starts[la], t = joinLines(d, la, lb, M);
      if (L.length === 1) {
        const k = M[0].length - L[0].length;
        put(t, Math.max(s, a + k), Math.max(s, b + k));
      } else put(t, s, s + M.join('\n').length);
    }
    reveal(d, lineAt(d, caretOff()));
  }
  function enter() {
    const d = cur(); let [a, b] = d.sel;
    if (d.snip) { const s = d.snip.stops; a = b = lineEnd(d, lineAt(d, s[s.length - 1][1])); d.snip = null; }
    closePop();
    const s = d.starts[lineAt(d, a)], left = d.src.slice(s, a), ind = /^[ \t]*/.exec(left)[0], at = a + 1 + ind.length;
    change(d, d.src.slice(0, s) + LN.upper(left) + '\n' + ind + d.src.slice(b), { sel: [at, at] });
    reveal(d, lineAt(d, at));
    ui.hush = null; atBlank();
  }
  // the text box shows all its lines, so the browser would jump to the end
  function page(dir, shift) {
    const d = cur(), f = caretOff(), an = f === ta.selectionStart ? ta.selectionEnd : ta.selectionStart, li = lineAt(d, f), step = Math.max(1, Math.floor(scroll.clientHeight / LH) - 1);
    const to = App.clamp(li + dir * step, 0, d.lines.length - 1), off = Math.min(d.starts[to] + f - d.starts[li], lineEnd(d, to));
    scroll.scrollTop += dir * step * LH;
    if (shift) setSel(d, Math.min(an, off), Math.max(an, off), off < an ? 'backward' : 'forward'); else setSel(d, off, off);
    reveal(d, to); paint(); caretInfo();
  }

  // ==================== completion and snippets ====================
  function firstFree(pos) { for (let i = 1; i <= 999; i++) { const n = 'P' + String(i).padStart(3, '0'); if (!pos[n]) return n; } return null; }
  // what js/lines.js needs to know about the line li
  // the last one is kept, because the list and the grey text ask for the same line one after the other
  function lineCtx(d, li) {
    const s = st(), on = s.online && s.robotId === d.robotId, k = ui.ctx;
    if (k && k.src === d.src && k.c.pos === d.pos && k.c.li === li && k.list === ui.list && k.sk === ui.skey && k.id === d.id) return k.c;
    ui.ctx = { src: d.src, list: ui.list, sk: ui.skey, id: d.id, c: { lines: d.lines, li, pos: d.pos, speed: ui.speed, tools: (on && s.tools) || [], tool: (on && s.tool) || 0, frames: (on && s.frames) || [],
      progs: ui.list.filter(r => r.robotId === d.robotId && r.id !== d.id).map(r => r.name).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })) } };
    return ui.ctx.c;
  }
  const predict = c => c.pred || (c.pred = LN.predict(c));
  // choices for the argument at the end of the text `left`: { part, items, opt, tok }; opt = the line can also be complete here,
  // tok = what an argument of this kind looks like, so that an existing one is replaced as a whole. rest = text behind the cursor
  function argItems(d, left, c, rest = '') {
    let m;
    const TOK = { pos: /^(?:P\d*|\d+)\b/i, speed: /^(?:VJ?)?(?:\s*=\s*[-+]?[\d.]*)?/i, axis: /^[A-Z]*(?:\s*=\s*[-+]?[\d.]*)?/i, time: /^T?(?:\s*=\s*[-+]?[\d.]*)?/i, num: /^\d*/, word: /^\w*/, val: /^-?\w*/, label: /^\*?\w*/, cond: /^(?:IF(?:\s+|$))?/i, all: /^.*/ };
    const low = s => s.toLowerCase(), pick = (part, L, opt, tok = 'word') => ({ part, opt: !!opt, tok: TOK[tok], items: L.filter(x => low(x.key || x.label).startsWith(low(part))) });
    const it = (label, det, text, o) => Object.assign({ label, det, text: text == null ? label : text }, o);
    if ((m = /^\s*MOV[JLC]\s+(P?\d*)$/i.exec(left))) {
      const num = /^\d/.test(m[1]), n = m[1].toUpperCase();
      return { part: m[1], tok: TOK.pos, items: Object.keys(d.pos).sort().filter(x => (num ? x.slice(1).includes(n) : x.startsWith(n))).slice(0, 40).map(x => it(x, xyzText(d, x))) };
    }
    if ((m = /^\s*(MOV[JLC])\s+P\d{3}\s+(V?J?=?)$/i.exec(left))) return pick(m[2], [speedItem(d, m[1].toUpperCase(), c)], false, 'speed');
    if ((m = /^\s*(IMOV|SHIFT)((?:\s+\S+=\S*)*)\s+([A-Z]*)$/i.exec(left))) {
      const im = /^i/i.test(m[1]), has = m[2].toUpperCase().split(/\s+/).map(x => x.split('=')[0]);
      const next = [...(m[3] + rest).toUpperCase().matchAll(/([A-Z]+)\s*(?==)/g)].map(x => x[1]), own = next.shift(); has.push(...next);
      const L = ['X', 'Y', 'Z'].concat(im ? ['RX', 'RY', 'RZ'] : []).filter(x => !has.includes(x)).map(x => it(x + '=', x.length > 1 ? 'turn [°]' : 'distance [mm]', x + '=', { axis: true }));
      if (im && !next.length && (!own || own === 'V' || m[3])) L.push(it('V=' + (LN.scan(c).speed.MOVL || ui.speed.MOVL), 'speed [mm/s], last word of the line'));
      if (!im && !m[2]) L.push(it('OFF', 'ends the shift', 'OFF', { line: true }));
      return im && /\sV=/i.test(m[2]) ? { part: '', items: [], tok: TOK.axis } : pick(m[3], L, true, 'axis');
    }
    if ((m = /^\s*CALL\s+(.*)$/i.exec(left))) {
      const p = low(m[1]), L = c.progs.map(x => it(x, 'program'));
      return { part: m[1], tok: TOK.all, items: L.filter(x => low(x.label).startsWith(p)).concat(L.filter(x => p && low(x.label).indexOf(p) > 0)).slice(0, 200) };
    }
    if ((m = /^\s*TOOL\s+(\d*)$/i.exec(left))) return pick(m[1], [it('0', 'flange, no tool')].concat(c.tools.filter(t => t.n > 0).map(t => it(String(t.n), t.name + (t.set === false ? ' (TCP not set)' : '')))), false, 'num');
    if ((m = /^\s*FRAME\s+(\w*)$/i.exec(left))) return pick(m[1], [it('BASE', 'robot base'), it('TOOL', 'tool point')].concat(c.frames.filter(f => /^UF\d$/.test(f.ref)).map(f => it(f.ref, f.name))));
    if ((m = /^\s*HAND\s+(\w*)$/i.exec(left))) return pick(m[1], [it('CLOSE', 'holds the part'), it('OPEN', 'lets the part go')]);
    if ((m = /^\s*TIMER\s+(T?=?)$/i.exec(left))) return pick(m[1], [it('T=0.50', 'time [s]')], false, 'time');
    const vars = free => { const V = LN.scan(c).vars.slice().sort(), n = V.length < 100 && free ? firstVar(V) : null; return V.map(x => it(x, 'counter')).concat(n ? [it(n, 'new counter')] : []); };
    if ((m = /^\s*(SET|INC|DEC)\s+(\w*)$/i.exec(left))) return pick(m[2], vars(true));
    if ((m = /^\s*JUMP\s+(\*?)(\w*)$/i.exec(left))) return pick(m[2], LN.scan(c).labels.map(x => it('*' + x, 'label', (m[1] ? '' : '*') + x, { key: x })), false, 'label');
    if ((m = /^\s*JUMP\s+\*\w+\s+(I?F?)$/i.exec(left))) return pick(m[1], [it('IF', 'only when the condition is true', 'IF ', { more: true })], true, 'cond');
    if ((m = /^\s*JUMP\s+\*\w+\s+IF\s+(\w*)$/i.exec(left))) return Object.assign(pick(m[1], vars(true), false, 'val'), { tight: true });
    if ((m = /^\s*JUMP\s+\*\w+\s+IF\s+B\d{3}\s*(?:<>|<=|>=|=|<|>)\s*(B\w*)$/i.exec(left))) return pick(m[1], vars(), false, 'val');
    return null;
  }
  const firstVar = V => { for (let i = 1; i < 100; i++) { const v = 'B' + String(i).padStart(3, '0'); if (!V.includes(v)) return v; } return null; };
  function speedItem(d, op, c) {
    const j = op === 'MOVJ', t = `${j ? 'VJ' : 'V'}=${LN.scan(c).speed[op] || ui.speed[op]}`;
    return { label: t, det: j ? 'speed [%]' : 'speed [mm/s]', text: t };
  }
  // one row for an entry of the line library
  function entryItem(e, c) {
    const parts = LN.fill(e, c), t = LN.textOf(parts), many = t.includes('\n');
    return { label: many ? e.title : t, det: many ? 'several lines' : e.title, parts, whole: many ? '' : t };
  }
  // where the chosen argument goes: { to, text, at }; an existing argument is replaced with its name, = and number.
  // Another axis name keeps the number when the unit is the same; in front of V= it becomes a new argument.
  function fit(d, p, it) {
    const cut = { to: p.to, text: it.text, at: it.text.length };
    if (!p.tok) return cut;
    const end = lineEnd(d, p.li), full = d.src.slice(p.from, end), lead = p.part ? 0 : /^\s*/.exec(full)[0].length, x = (p.tok.exec(full.slice(lead)) || [''])[0];
    cut.to = x ? Math.max(p.at, p.from + lead + x.length) : p.at;
    if (it.line) cut.to = end;
    if (it.axis) {
      const m = /^([A-Z]*)(?:\s*=\s*(.*))?$/i.exec(x);
      if (m && m[1].toUpperCase() === 'V' && !p.part) cut.to = p.at; else if (m && m[2] && /^R/i.test(m[1]) === /^R/.test(it.text)) { cut.text += m[2]; cut.at = cut.text.length; }
    }
    if (!p.tight && cut.to < end && /\S/.test(d.src[cut.to]) && !/\s$/.test(cut.text)) cut.text += ' ';
    return cut;
  }
  // how: 'type' while typing, 'force' on Ctrl+Space, 'soft' for a snippet placeholder (Tab goes on instead of accepting),
  // 'blank' on a new empty line. An entry is chosen at once only when it begins with the typed text, else i = -1 and Enter stays
  // a new line. Nothing opens by itself in front of existing text.
  function suggest(how) {
    const d = cur();
    if (!d || !canEdit(d) || ui.comp) { closePop(); return; }
    const a = ta.selectionStart, b = ta.selectionEnd, soft = how === 'soft', li = lineAt(d, a);
    if ((a !== b && !soft) || (how === 'type' && !ui.auto && !ui.pop) || (ui.hush && !soft && how !== 'force')) { closePop(); return; }
    if (how === 'force') ui.hush = null;
    const left = d.src.slice(d.starts[li], a), rest = d.src.slice(b, lineEnd(d, lineAt(d, b))), typed = left.trimStart(), c = lineCtx(d, li);
    const stop = d.snip && d.snip.stops[d.snip.i], force = how === 'force' || !!(ui.pop && ui.pop.force);
    if (!stop && !force && rest.trim()) { closePop(); return; }
    let items = [], part = '', opt = false, to = b, wide = false, label = false;
    const r = argItems(d, left, c, stop ? '' : rest);
    if (r) { items = r.items; part = r.part; opt = r.opt && !part && how !== 'force'; }
    else if (/^\s*MSG\s/i.test(left)) { closePop(); return; } // free text
    else if (!rest.trim() && /^(?:\*\w*|[A-Za-z][A-Za-z ]*)?$/.test(typed)) {
      const T = typed.toUpperCase(), P = predict(c).filter(x => x.text.toUpperCase().startsWith(T));
      part = typed; to = b + rest.length; label = T[0] === '*';
      const word = /^([A-Z]+)\s/.exec(T), args = word && LN.OPS.includes(word[1]); // behind an instruction only lines that go on like this
      items = P.map(x => ({ label: x.text, det: x.why, text: x.text, whole: x.text }));
      let L = LN.LIST.map(e => [LN.rank(e, T), e]);
      if (!T) { const com = L.filter(x => x[1].common); L = how === 'force' ? com.concat(L.filter(x => !x[1].common)) : com; opt = how !== 'force'; }
      else L = L.filter(x => x[0] >= 0 && x[0] <= (args ? 0 : T.length > 2 ? 2 : 1)).sort((x, y) => x[0] - y[0]);
      L.forEach(x => { const e = entryItem(x[1], c); if (!items.some(y => y.whole && y.whole === e.whole)) items.push(e); });
      wide = true;
    }
    if (soft) part = '';
    const full = part.trim().toUpperCase(), exact = !!full && items.some(x => (x.key || x.whole || x.label).toUpperCase() === full);
    if (!items.length || (exact && items.length === 1 && how !== 'force')) { closePop(); return; }
    const keep = soft ? items.findIndex(x => (x.key || x.label) === d.src.slice(a, b)) : 0;
    if (stop && a - part.length < stop[0]) { closePop(); return; }
    if (stop) to = Math.max(b, stop[1]);
    const P = ui.pop = { items, i: -1, from: a - part.length, to, at: a, soft, li, part, force, chosen: false, tok: r && !stop ? r.tok : null, tight: !!(r && r.tight) };
    const f = items[0], old = d.src.slice(P.from, f.parts ? to : fit(d, P, f).to).trim().toUpperCase();
    if (soft) P.i = Math.max(0, keep); else if (!opt && !exact && !label && (f.parts ? f.whole : f.key && !old.startsWith('*') ? f.key : f.text).toUpperCase().startsWith(old)) P.i = 0;
    const p = $e('pop');
    p.innerHTML = items.map((x, i) => `<div class="ed-pi" data-i="${i}" role="option"><b>${esc(x.label)}</b><span>${esc(x.det)}</span></div>`).join('');
    p.classList.toggle('ed-wide', wide);
    p.hidden = false; p.scrollTop = 0; paintPop(); placePop();
  }
  function paintPop() {
    App.$$('.ed-pi', $e('pop')).forEach((n, i) => { const on = i === ui.pop.i; n.classList.toggle('on', on); n.setAttribute('aria-selected', String(on)); if (on) n.scrollIntoView({ block: 'nearest' }); });
  }
  function placePop() {
    const d = cur(), p = ui.pop, el = $e('pop');
    if (!p || !d) return;
    const r = ta.getBoundingClientRect(), R = ui.root.getBoundingClientRect(), s = scroll.getBoundingClientRect();
    const y0 = r.top - R.top + PAD + p.li * LH;
    if (y0 + LH < s.top - R.top || y0 > s.bottom - R.top) { closePop(); return; }
    const x = r.left - R.left + PADX + textW(d.src.slice(d.starts[p.li], p.from)) - 8;
    const h = el.offsetHeight, y = y0 + LH + h > R.height - 4 && y0 - h > 0 ? y0 - h - 2 : y0 + LH + 2;
    el.style.left = Math.max(4, Math.min(x, R.width - el.offsetWidth - 6)) + 'px'; el.style.top = y + 'px';
  }
  function closePop() { if (ui.pop) { ui.pop = null; $e('pop').hidden = true; } }
  // the permanent list on an empty line; moving through the text with the arrow keys doesn't open it
  function atBlank() {
    const d = cur();
    if (!ui.auto || !d || ui.pop || !canEdit(d) || ta.selectionStart !== ta.selectionEnd) return;
    if (!d.lines[lineAt(d, ta.selectionStart)].trim()) { suggest('blank'); ghost(); }
  }
  // predicted rest of the line, only when there is one sensible answer
  function ghost() {
    const d = cur(), a = ta.selectionStart; let full = '';
    ui.ghost = null;
    if (ui.auto && d && !d.snip && !ui.comp && !ui.hush && canEdit(d) && a === ta.selectionEnd) {
      const li = lineAt(d, a), left = d.src.slice(d.starts[li], a), T = left.trimStart(), U = T.toUpperCase();
      if (a === lineEnd(d, li) && !COMMENT.test(T) && !/^MSG/.test(U)) {
        const c = lineCtx(d, li), P = predict(c).filter(x => x.text.toUpperCase().startsWith(U) && x.text.length > T.length), r = T ? argItems(d, left, c) : null;
        const mv = /^(MOV[JLC])\s/.exec(U);
        if (!T) full = P.length && P[0].sure ? P[0].text : '';
        else if (r) {
          const cut = T.slice(0, T.length - r.part.length), done = x => cut + x.text + (mv && /^P\d{3}$/.test(x.label) ? ' ' + speedItem(d, mv[1], c).text : '');
          const same = r.items.find(x => (x.key || x.label).toUpperCase() === r.part.toUpperCase());
          full = r.opt ? '' : same ? (mv ? done(same) : '') : r.items.length === 1 ? done(r.items[0]) : P.length && !/^CALL/.test(U) ? P[0].text : '';
          if (!full.toUpperCase().startsWith(U)) full = '';
        } else if (/^(\*\w*|[A-Z]+ ?)$/.test(U)) {
          const W = LN.LIST.filter(e => e.op !== 'BLOCK' && e.op !== 'MSG' && e.op !== 'COMMENT' && e.op !== 'LABEL' && !(e.op === 'CALL' && !c.progs.length)).map(e => LN.textOf(LN.fill(e, c))).filter(t => !t.includes('\n') && t.toUpperCase().startsWith(U));
          const words = new Set(P.map(x => x.text).concat(W).map(t => t.split(' ')[0]));
          if (words.size === 1) full = P.length ? P[0].text : W.every(t => t.startsWith(W[0])) ? W[0] : '';
        }
        if (full.length > T.length) ui.ghost = { li, at: a, from: a - T.length, full, rest: full.slice(T.length) };
      }
    }
    paint();
  }
  function acceptGhost() {
    const d = cur(), g = ui.ghost, at = g.from + g.full.length;
    ui.ghost = null; closePop();
    change(d, d.src.slice(0, g.from) + g.full + d.src.slice(g.at), { sel: [at, at], hint: g.from });
    reveal(d, g.li);
  }
  function setAuto(on) {
    ui.auto = on; ls.set('ed.suggest', on); ui.hush = null;
    if (!on) { closePop(); ui.ghost = null; paint(); } else if (document.activeElement === ta) atBlank();
    paintOptions();
  }
  function paintOptions() {
    const b = $e('sSug');
    b.classList.toggle('on', ui.auto); b.setAttribute('aria-pressed', String(ui.auto));
    setHtml(b, `${IC.hint}<span>Suggestions ${ui.auto ? 'on' : 'off'}</span>`);
    setTitle(b, `Suggest lines while typing: ${ui.auto ? 'on' : 'off'}. Ctrl+Space shows suggestions at any time.`);
  }
  // text of placeholders from js/lines.js at the offset `at`: stops [from, to, kind, id] and their repeated places [from, to, id]
  function layParts(parts, at) {
    let t = ''; const stops = [], mirrors = [];
    parts.forEach(x => {
      if (typeof x === 'string') { t += x; return; }
      const a = at + t.length, b = a + x.p.length; t += x.p;
      if (x.k === 'same') mirrors.push([a, b, x.id]); else stops.push([a, b, x.k, x.id]);
    });
    return { t, stops, mirrors };
  }
  function accept(i) {
    const d = cur(), p = ui.pop, it = p && p.items[i];
    closePop(); ui.ghost = null;
    if (!it || !d || !canEdit(d)) return;
    const head = d.src.slice(0, p.from), tail = d.src.slice(p.to);
    if (!it.parts) {
      const x = fit(d, p, it), at = p.from + x.at;
      change(d, head + x.text + d.src.slice(x.to), { sel: [at, at], hint: p.from });
      if (d.snip) nextStop(1); else { setSel(d, at, at); reveal(d, lineAt(d, at)); if (it.more) suggest(ui.auto ? 'type' : 'force'); ghost(); paint(); caretInfo(); }
      return;
    }
    const { t, stops, mirrors } = layParts(it.parts, p.from);
    const end = p.from + t.length;
    d.snip = null;
    change(d, head + t + tail, { sel: stops.length ? stops[0].slice(0, 2) : [end, end] });
    setSel(d, end, end); reveal(d, lineAt(d, end));
    if (stops.length) { d.snip = { stops, mirrors, i: 0 }; atStop(d); } else { paint(); caretInfo(); }
  }
  function atStop(d) {
    const c = d.snip.stops[d.snip.i];
    setSel(d, c[0], c[1]); reveal(d, lineAt(d, c[0])); paint(); caretInfo();
    if (['pos', 'label', 'prog', 'tool', 'frame', 'var'].includes(c[2])) suggest('soft'); else closePop();
  }
  function nextStop(dir) {
    const d = cur(), s = d.snip, i = s.i + dir;
    if (i < 0) return;
    if (i >= s.stops.length) {
      const at = lineEnd(d, lineAt(d, s.stops[s.stops.length - 1][1]));
      d.snip = null; closePop(); setSel(d, at, at); paint(); caretInfo(); return;
    }
    s.i = i; atStop(d);
  }

  // ==================== find in file ====================
  function computeHits() {
    const d = cur(), f = ui.f, q = $e('fq').value;
    f.hits = []; f.by = new Map();
    if (d && q) {
      const re = App.Programs.matcher(q, { caseSensitive: f.cs, word: f.word });
      d.lines.forEach((t, line) => {
        for (const m of t.matchAll(re)) {
          const from = m.index, to = from + m[0].length, h = { line, from, to, a: d.starts[line] + from, b: d.starts[line] + to, cur: false };
          f.hits.push(h); if (!f.by.has(line)) f.by.set(line, []); f.by.get(line).push(h);
        }
      });
    }
    markHit();
  }
  function markHit() {
    const d = cur(), f = ui.f; let i = -1;
    f.hits.forEach((h, k) => { h.cur = !!d && h.a === d.sel[0] && h.b === d.sel[1]; if (h.cur) i = k; });
    setText($e('fn'), !$e('fq').value ? '' : f.hits.length ? (i < 0 ? `${f.hits.length} found` : `${i + 1} of ${f.hits.length}`) : 'Not found');
  }
  function openFind(rep) {
    const d = cur();
    if (!d) return;
    const t = d.src.slice(d.sel[0], d.sel[1]);
    ui.f.open = true; if (rep != null) ui.f.rep = rep;
    $e('find').hidden = false; $e('frow').hidden = !ui.f.rep;
    if (t && !t.includes('\n') && document.activeElement === ta) $e('fq').value = t;
    computeHits(); paint();
    $e('fq').focus(); $e('fq').select();
  }
  function closeFind() { ui.f.open = false; ui.f.hits = []; ui.f.by = new Map(); $e('find').hidden = true; paint(); focus(); }
  function findNext(dir, stay) {
    const d = cur(), f = ui.f;
    if (!d) return;
    if (!f.open) { openFind(); if (!$e('fq').value) return; }
    const H = f.hits, [a, b] = d.sel;
    if (H.length) {
      let h = dir > 0 ? H.find(x => x.a >= (stay ? a : b)) : H.slice().reverse().find(x => x.b <= a);
      if (!h) h = dir > 0 ? H[0] : H[H.length - 1];
      setSel(d, h.a, h.b); reveal(d, h.line, true); caretInfo();
    }
    markHit(); paint();
  }
  function replaceOne() {
    const d = cur();
    if (!canEdit(d)) { refuse(); return; }
    const h = ui.f.hits.find(x => x.cur), rep = $e('fr').value;
    if (h) change(d, d.src.slice(0, h.a) + rep + d.src.slice(h.b), { sel: [h.a + rep.length, h.a + rep.length], hint: h.a });
    findNext(1);
  }
  function replaceAllHere() {
    const d = cur(), q = $e('fq').value, rep = $e('fr').value, n = ui.f.hits.length;
    if (!canEdit(d)) { refuse(); return; }
    if (!q || !n) return;
    const t = d.src.replace(App.Programs.matcher(q, { caseSensitive: ui.f.cs, word: ui.f.word }), () => rep), at = Math.min(d.sel[0], t.length);
    change(d, t, { sel: [at, at] });
    App.toast(`${plural(n, 'hit')} replaced.`, 'ok');
  }

  // ==================== quick open and command palette ====================
  function openPal(prefix) {
    closePop();
    ui.pal = { items: [], i: 0 };
    const q = $e('palq'); $e('pal').hidden = false; q.value = prefix; q.focus(); q.setSelectionRange(prefix.length, prefix.length);
    paintPal();
  }
  function closePal(back) { if (!ui.pal) return; ui.pal = null; $e('pal').hidden = true; if (back) focus(); }
  function paintPal() {
    const q = $e('palq').value, p = ui.pal; let L;
    if (!p) return;
    if (q[0] === '>') {
      const w = q.slice(1).toLowerCase().split(/\s+/).filter(Boolean);
      L = COMMANDS.filter(c => w.every(x => c[1].toLowerCase().includes(x))).map(c => { const no = why(c[0]); return { label: c[1], det: no || c[2], off: !!no, run: () => act(c[0]) }; });
      if (!L.length) L = [{ label: 'No command found', det: '', off: true }];
    } else if (q[0] === ':') {
      const d = cur(), n = parseInt(q.slice(1), 10);
      L = !d ? [{ label: 'No program is open', det: '', off: true }] : n > 0 ? [{ label: `Go to line ${Math.min(n, d.lines.length)}`, det: '', run: () => gotoLine(n - 1) }] : [{ label: `Type a line number from 1 to ${d.lines.length}`, det: '', off: true }];
    } else {
      const w = q.toLowerCase().split(/\s+/).filter(Boolean), rid = robotNow().id;
      L = ui.list.filter(r => w.every(x => (r.name + ' ' + r.robotName).toLowerCase().includes(x))).sort((a, b) => (b.robotId === rid) - (a.robotId === rid)).slice(0, 100)
        .map(r => ({ label: r.name, det: r.robotName, run: () => open(r.id) }));
      if (!L.length) L = [{ label: 'No program found', det: '', off: true }];
    }
    p.items = L; p.i = Math.max(0, L.findIndex(x => !x.off));
    $e('pall').innerHTML = L.map((x, i) => `<div class="ed-pi${x.off ? ' off' : ''}" data-i="${i}" role="option"><b>${esc(x.label)}</b><span>${esc(x.det)}</span></div>`).join('');
    movePal(0);
  }
  function movePal(dir) {
    const p = ui.pal, n = p.items.length;
    p.i = (p.i + dir + n) % n;
    App.$$('.ed-pi', $e('pall')).forEach((x, i) => { x.classList.toggle('on', i === p.i); if (i === p.i) x.scrollIntoView({ block: 'nearest' }); });
  }
  function runPal(i) {
    const it = ui.pal && ui.pal.items[i];
    if (!it || it.off) return;
    closePal(true); it.run();
  }

  // ==================== robots and positions ====================
  // X Y Z belong to the active tool: in the simulator window the robot model has it, a separate window asks for its offset
  const rbCache = new Map(); let xyzCache = new WeakMap();
  async function loadDefs() {
    const L = await App.Store.listRobots();
    ui.defs = new Map(L.map(x => [x.id, x])); rbCache.clear(); xyzCache = new WeakMap();
    renderPositions();
  }
  const isLib = id => App.Library.ids().includes(id);
  function robotModel(id) {
    const s = App.state;
    if (s && s.rb && s.rb.id === id) return s.rb;
    if (rbCache.has(id)) return rbCache.get(id);
    const def = isLib(id) ? App.Library.get(id) : ui.defs.get(id); let rb = null;
    if (def) try { rb = App.Robot.create(def); } catch (e) { console.error(e); }
    rbCache.set(id, rb);
    return rb;
  }
  // tool point [mm] for joint angles [deg]
  function tcp(id, q) {
    const rb = robotModel(id);
    if (!rb || rb.n !== q.length) return null;
    const c = xyzCache.get(q), off = ui.standalone && ui.model.id === id ? ui.model.off : null;
    if (c && c.rb === rb && c.off === off) return c.p;
    const k = App.Kin.tcp(rb, q.map(x => x * App.D)), p = (off ? App.V.add(k.p, App.M.mv(k.R, off)) : k.p).map(x => x * 1000);
    xyzCache.set(q, { rb, off, p });
    return p;
  }
  function xyzText(d, name) { const p = tcp(d.robotId, d.pos[name]); return p ? p.map(x => x.toFixed(0)).join(', ') + ' mm' : ''; }
  function robotNow() {
    const s = st(), d = cur();
    return s.online && s.robotId ? { id: s.robotId, name: s.robotName || s.robotId } : d ? { id: d.robotId, name: d.robotName } : { id: null, name: '' };
  }
  function robots() {
    const L = App.Library.builtins().map(b => ({ id: b.id, name: b.name }));
    ui.defs.forEach(x => { if (!L.some(r => r.id === x.id)) L.push({ id: x.id, name: x.name || x.id }); });
    return L;
  }
  const PROBE = [10, -20, 30, 40, 50, 60];               // any position far from a singularity
  // a separate window does not know changed link lengths and the tool: both are measured with one position of the simulator
  async function checkModel(force) {
    const s = st(), d = cur(), key = JSON.stringify([s.robotId, s.tool || 0, s.tools || 0]);
    if (!s.online) { if (ui.model.off || ui.model.bad) { ui.model = { key: '', bad: false, id: null, off: null, tool: null }; renderPositions(); } return; }
    if (!ui.standalone || !d || d.robotId !== s.robotId || (ui.side !== 'positions' && !force) || ui.model.key === key) return;
    const m = ui.model = { key, bad: false, id: s.robotId, off: null, tool: ui.model.tool }, rb = robotModel(s.robotId);
    if (!rb || rb.n !== 6) return;
    const at = tool => call('xyz', { q: PROBE, frame: 'BASE', tool }), a = await at(0), b = s.tool ? await at(s.tool) : a;
    if (ui.model !== m) return;
    if (![a, b].every(r => r.ok && Array.isArray(r.p) && r.p.length === 3 && r.p.every(Number.isFinite))) { m.key = ''; return; }
    const k = App.Kin.tcp(rb, PROBE.map(x => x * App.D)), g = k.p.map(x => x * 1000);
    m.bad = Math.hypot(g[0] - a.p[0], g[1] - a.p[1], g[2] - a.p[2]) > 5;
    if (s.tool) m.off = App.M.mv(App.M.T(k.R), b.p.map((x, i) => (x - a.p[i]) / 1000));
    renderPositions();
  }
  // which tool the shown X Y Z belong to
  function toolNote(d) {
    const s = st(), t = s.online && s.robotId === d.robotId && s.tool ? (s.tools || []).find(x => x.n === s.tool) : null;
    return !t ? 'X, Y, Z of the flange (no tool).' : ui.standalone && !ui.model.off ? 'X, Y, Z of the flange.' : `X, Y, Z of the tool point of tool ${t.n} (${t.name}).`;
  }
  // name of the arm posture, for example "Front, elbow up"; '' when it is not known
  function configName(robotId, q) {
    const rb = robotModel(robotId);
    try { return rb && App.Config && App.Config.name ? String(App.Config.name(rb, q.map(x => x * App.D)).text || '') : ''; } catch (e) { return ''; }
  }
  function renderPositions() {
    if (!ui.root || ui.side !== 'positions') return;
    const d = cur(), el = $e('posl');
    if (!d) { setHtml(el, '<div class="ed-none">Open a program to see its positions.</div>'); return; }
    const names = Object.keys(d.pos).sort(), used = uses(d);
    if (!names.length) { setHtml(el, '<div class="ed-none">No positions yet. Move the robot, then use "Teach position".</div>'); return; }
    const wGo = why('goto'), wT = why('touch'), wC = why('config'), cfg = n => configName(d.robotId, d.pos[n]), wE = running(d.id) ? 'Stop the program to edit' : null;
    const btn = (a, n, label, w) => `<button class="sm" data-act="${a}" data-p="${n}"${w ? ` disabled title="${esc(w)}"` : ''}>${label}</button>`;
    const rows = names.map(n => {
      const q = d.pos[n], p = tcp(d.robotId, q), on = ui.posOpen === n, u = used.get(n) || [];
      let h = `<tr class="ed-pr${on ? ' sel' : ''}" data-act="pos" data-p="${n}" tabindex="0"><td><b>${n}</b></td>${[0, 1, 2].map(i => `<td class="n">${p ? p[i].toFixed(1) : '–'}</td>`).join('')}</tr>`;
      if (on) {
        h += `<tr class="ed-pd"><td colspan="4"><div class="ed-jo">${q.map((x, i) => `<span><i>J${i + 1}</i>${x.toFixed(2)}°</span>`).join('')}</div>${cfg(n) ? `<div class="ed-us">${esc(cfg(n))}</div>` : ''}`
          + `<div class="ed-us">${u.length ? `Used in ${u.length === 1 ? 'line' : 'lines'} ${u.slice(0, 40).map(l => `<a role="button" tabindex="0" data-act="line" data-line="${l}">${l + 1}</a>`).join(', ')}${u.length > 40 ? ' …' : ''}` : 'Not used in the program'}</div>`
          + `<div class="ed-pb">${btn('goto', n, 'Go to', wGo)}${btn('touch', n, 'Touch up', wT)}${btn('config', n, 'Configuration…', wC)}${btn('posren', n, 'Rename', wE)}${btn('posdel', n, 'Delete', wE)}</div></td></tr>`;
      }
      return h;
    }).join('');
    const note = !robotModel(d.robotId) ? 'X, Y, Z are not shown: the robot model is not on this computer.'
      : ui.model.bad && st().robotId === d.robotId ? 'The link lengths were changed in the simulator. X, Y, Z here are for the original lengths.' : '';
    setHtml(el, `${note ? `<div class="ed-note">${note}</div>` : `<div class="ed-none">${esc(toolNote(d))}</div>`}<table><thead><tr><th>Name</th><th class="n">X mm</th><th class="n">Y mm</th><th class="n">Z mm</th></tr></thead><tbody>${rows}</tbody></table>`);
  }
  function withPos(d, name, q) { const p = Object.assign({}, d.pos); if (q) p[name] = q; else delete p[name]; return p; }

  // ==================== commands to the simulator ====================
  async function call(cmd, args) {
    try { return (await ui.host.call(cmd, args || {})) || { ok: false, error: 'The simulator gave no answer.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  // reason why an action is not possible now, or null
  function why(id) {
    const d = cur(), s = st(), none = 'No program is open';
    const robot = () => (!d ? none : !s.online ? NOT_CONNECTED : s.robotId !== d.robotId ? `This program is for ${d.robotName}. The simulator has ${s.robotName || 'another robot'}.` : null);
    const locked = () => (!d ? none : running(d.id) ? 'Stop the program to edit' : null);
    switch (id) {
      case 'save': return !d ? none : !eng() && !dirty(d) ? 'Log in as engineer to edit' : null;
      case 'undo': case 'redo': return !d ? none : !canEdit(d) ? 'The program is read-only now' : d[id].length ? null : `Nothing to ${id}`;
      case 'run': case 'step': case 'runfrom': {
        const w = robot(); if (w) return w;
        if (s.active && !inUse(s, d.id)) return 'Another program is running. Stop it first.';
        if (s.active && id === 'runfrom') return 'Stop the program first';
        if (s.active && s.state === 'run' && s.simRunning) return 'The program is already running';
        return s.estop ? 'Release the E-STOP first' : null;
      }
      case 'hold': return !s.online ? NOT_CONNECTED : s.state === 'run' ? null : 'No program is running';
      case 'stop': return !s.online ? NOT_CONNECTED : s.active ? null : 'No program is running';
      case 'teach': case 'touch': case 'touchcur': return locked() || robot() || (s.replay ? 'Close the replay in the simulator first' : null);
      case 'config': return robot() || (App.Config && App.Config.pick ? locked() : 'Configurations are not available');
      case 'goto': return robot() || (s.active ? 'A program is running. Stop it first.' : s.estop ? 'Release the E-STOP first' : null);
      case 'dup': case 'export': case 'check': case 'goline': case 'find': case 'replace': case 'close': return d ? null : none;
      case 'ren': case 'del': case 'comment': case 'suggest': return locked();
      case 'gocall': return d ? null : none;
      case 'nextprob': return !d ? none : d.errs.size ? null : 'There are no problems';
      default: return null;
    }
  }
  const progName = id => { const d = ui.docs.get(id), r = d || ui.list.find(x => x.id === id); return r ? r.name : 'another program'; };
  function showErrors(d) {
    setProblems(true);
    const e = d.syntax[0] || d.calls[0] || d.motion[0], o = d.others[0];
    if (e) { gotoLine(e.line); App.toast(`Line ${e.line + 1}: ${e.msg}`, 'error', 6000); }
    else if (o) App.toast(`${progName(o.progId)}, line ${o.line + 1}: ${o.msg}`, 'error', 6000);
  }
  // starts or continues the open program; answers { error, kind } or {}
  async function start(id) {
    const d = cur(), w = why(id);
    if (w) return { error: w, kind: 'warn' };
    if (ui.busy) return { error: 'The program is being started.', kind: 'info' };
    ui.busy = true;
    try {
      const s = st(), line = lineAt(d, caretOff());
      if (!s.active) {
        if (!(await save(d, true))) { refuse(); return { error: `${d.name} is not saved, so it was not started.`, kind: 'error' }; }
        await flush(); await refreshList();              // called programs run as they are in the library
        syntax(d);
        if (d === cur()) { paint(); renderProblems(); }
        const e = d.syntax[0] || d.calls[0];
        if (e) { if (d === cur()) showErrors(d); return { error: `Line ${e.line + 1}: ${e.msg}`, kind: d === cur() ? '' : 'error' }; }
      }
      ui.userScroll = 0; ui.follow1 = null;
      const r = await call('run', { id: s.active ? s.programId : d.id, step: id === 'step', line: id === 'runfrom' ? line : null });
      return r.ok ? {} : { error: r.error, kind: 'error' };
    } finally { ui.busy = false; tick(); }
  }
  async function run(id) {
    const r = await start(id);
    if (r.error && r.kind) App.toast(r.error, r.kind, r.kind === 'error' ? 6000 : 4000);
  }
  async function simple(cmd) {
    const w = why(cmd);
    if (w) { App.toast(w, 'warn'); return; }
    const r = await call(cmd);
    if (!r.ok) App.toast(r.error, 'error', 6000);
    tick();
  }
  async function check() {
    const d = cur();
    if (!d) return;
    d.motion = []; d.others = []; await refreshList(); syntax(d);
    if (d !== cur()) return;
    paint(); renderProblems(); caretInfo();
    if (d.syntax.length || d.calls.length) { showErrors(d); return; }
    const s = st(), w = !s.online ? 'Open a simulation to check the motions too.' : s.robotId !== d.robotId ? 'The motions were not checked: the simulator has another robot.' : null;
    if (w) { App.toast('The text has no errors. ' + w, 'info', 6000); return; }
    const e = await hostCheck(d);
    if (e) { App.toast(e.error, e.kind, 6000); return; }
    if (d !== cur()) return;
    if (d.motion.length || d.others.length) showErrors(d); else App.toast('No problems found. All positions can be reached without collision.', 'ok');
  }

  // dry run in the simulator, called programs included; the problems go to the program they belong to. Answers null or { error, kind }
  async function hostCheck(d) {
    await flush();
    const src = d.src, pos = d.pos, r = await call('check', { id: d.id, src, pos });
    if (!r.ok) return { error: r.error, kind: 'error' };
    if (d.closed) return { error: 'The program was closed.', kind: 'info' };
    if (d.src !== src || d.pos !== pos) return { error: 'The program was changed during the check. Check it again.', kind: 'info' };
    const L = (Array.isArray(r.problems) ? r.problems : []).filter(p => p && Number.isFinite(p.line)).map(p => ({ line: p.line, msg: String(p.msg), motion: true, progId: p.progId || d.id }));
    d.motion = L.filter(p => p.progId === d.id); d.others = L.filter(p => p.progId !== d.id);
    mapErrors(d);
    ui.docs.forEach(x => { const o = d.others.filter(p => p.progId === x.id); if (o.length) { x.motion = o; mapErrors(x); } });
    if (cur()) { paint(); renderProblems(); caretInfo(); }
    return null;
  }

  // ---------- teaching ----------
  // place for a new line at the cursor: { li, del }
  function insertAt(d) {
    const li = lineAt(d, caretOff());
    let e = d.lines.length - 1; while (e >= 0 && !d.lines[e].trim()) e--;
    if (e >= 0 && /^END$/i.test(d.lines[e].trim()) && li >= e) return { li: e, del: 0 }; // on or below the final END: insert before it
    return d.lines[li].trim() ? { li: li + 1, del: 0 } : { li, del: 1 };
  }
  // parts: text and placeholders as in js/lines.js; the placeholders become tab stops
  function insertParts(d, parts, pos) {
    const { li, del } = insertAt(d), L = d.lines.slice(); let at = 0;
    for (let i = 0; i < li; i++) at += L[i].length + 1;
    const { t, stops, mirrors } = layParts(parts, at);
    L.splice(li, del, t);
    const end = at + t.length;
    d.snip = null; closePop();
    change(d, L.join('\n'), { sel: stops.length ? stops[0].slice(0, 2) : [end, end], pos });
    reveal(d, lineAt(d, end));
    if (stops.length) { d.snip = { stops, mirrors, i: 0 }; atStop(d); }
  }
  const insertLine = (d, text, pos) => insertParts(d, [text], pos);
  async function getPose() {
    const r = await call('pose');
    if (!r.ok || !Array.isArray(r.q) || r.q.length !== 6 || !r.q.every(Number.isFinite)) { App.toast(r.error || 'The simulator gave no position.', 'error', 6000); return null; }
    return r.q.map(round3);
  }
  async function teach() {
    const d = cur(), w = why('teach');
    if (w) { App.toast(w, 'warn'); return; }
    if (!(await mayEdit(d.id))) return;
    const kind = ui.kind, raw = $e('spd').value.trim().replace(',', '.'), v = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : NaN;
    if (kind === 'MOVJ' ? !(v >= 0.01 && v <= 100) : !(v >= 0.1 && v <= 2000)) {
      $e('spdb').classList.add('bad');
      App.toast(kind === 'MOVJ' ? 'VJ must be between 0.01 and 100 %.' : 'V must be between 0.1 and 2000 mm/s.', 'error'); return;
    }
    const q = await getPose();
    if (!q || cur() !== d || !canEdit(d)) return;
    const n = firstFree(d.pos);
    if (!n) { App.toast('All 999 positions are used.', 'error'); return; }
    insertLine(d, kind === 'MOVJ' ? `MOVJ ${n} VJ=${v.toFixed(2)}` : `${kind} ${n} V=${v.toFixed(1)}`, withPos(d, n, q));
    App.toast(`${n} taught.`, 'ok', 2000);
  }
  // other joint angles for the same tool point, chosen from the arm postures that the simulator finds
  async function pickConfig(n) {
    const d = cur(), w = why('config');
    if (!d || !d.pos[n]) return;
    if (w) { App.toast(w, 'warn'); return; }
    if (!(await mayEdit(d.id)) || d !== cur()) return;
    const q = d.pos[n], r = await call('configs', { q: q.slice(), tool: st().tool || 0 });
    if (!r.ok) { App.toast(r.error, 'error', 6000); return; }
    const L = Array.isArray(r.list) ? r.list : [], ok = x => Array.isArray(x) && x.length === q.length && x.every(y => typeof y === 'number' && Number.isFinite(y));
    if (!L.some(x => x && !x.current && ok(x.q))) { App.toast(`${n} can be reached with this arm configuration only.`, 'info'); return; }
    const c = await App.Config.pick(L, `Configuration of ${n}`);
    if (c == null || d.closed) return;
    if (!ok(c)) { App.toast('The configuration is not valid.', 'error'); return; }
    if (!(await mayEdit(d.id)) || d !== cur()) return;
    if (d.pos[n] !== q) { App.toast('The position was changed in the meantime.', 'warn'); return; }
    if (c.every((x, i) => Math.abs(x - q[i]) < 0.001)) return;
    change(d, d.src, { sel: d.sel.slice(), pos: withPos(d, n, c.slice()) });
    App.toast(`${n} has another arm configuration now. Check the program again.`, 'ok');
  }
  async function touchUp(n) {
    const d = cur(), w = why('touch');
    if (w) { App.toast(w, 'warn'); return; }
    if (!n) {
      const t = d.lines[lineAt(d, caretOff())], m = NOPOS.test(t) ? null : /\bP\d{3}\b/i.exec(t);
      if (!m) { App.toast('Put the cursor on a line that uses a position.', 'warn'); return; }
      n = m[0].toUpperCase();
    }
    if (!(await mayEdit(d.id))) return;
    if (!(await App.Auth.confirm('Touch up', `Overwrite ${n} with the present robot position?`, 'Overwrite'))) return;
    const q = await getPose();
    if (!q || d.closed) return;
    if (!canEdit(d)) { App.toast('This program is running. Stop the program to edit it.', 'warn'); return; }
    change(d, d.src, { pos: withPos(d, n, q), sel: d.sel.slice() });
    App.toast(`${n} overwritten.`, 'ok', 2000);
  }
  async function goTo(n) {
    const d = cur(), w = why('goto');
    if (w) { App.toast(w, 'warn'); return; }
    if (!d.pos[n]) return;
    const r = await call('goto', { q: d.pos[n].slice() });
    if (!r.ok) App.toast(r.error, 'error', 6000);
  }
  async function renamePos(n) {
    const d = cur();
    if (!d || !(await mayEdit(d.id))) return;
    let to = null;
    const ok = await App.Auth.modal('Rename position', `<div class="frow"><label for="edPosName">New name</label><input type="text" id="edPosName" maxlength="4" value="${esc(n)}" autocomplete="off"></div><div class="msg err" id="edMsg"></div>`, [
      { label: 'Cancel', value: false },
      { label: 'Rename', value: true, pri: true, check: async () => {
        const v = App.$('#edPosName').value.trim().toUpperCase();
        const e = !PR.PNAME.test(v) ? 'Use P and three digits, for example P010.' : v !== n && d.pos[v] ? `${v} already exists.` : null;
        if (e) { App.$('#edMsg').textContent = e; return false; }
        to = v; return true;
      } }]);
    if (!ok || !to || to === n || d.closed) return;
    if (!canEdit(d) || !d.pos[n] || d.pos[to]) { App.toast('The position could not be renamed. Please try again.', 'warn'); return; }
    const re = new RegExp(`\\b${n}\\b`, 'gi'), p = withPos(d, n, null); p[to] = d.pos[n];
    if (ui.posOpen === n) ui.posOpen = to;
    change(d, d.lines.map(t => (NOPOS.test(t) ? t : t.replace(re, to))).join('\n'), { pos: p, sel: d.sel.slice() });
  }
  async function deletePos(n) {
    const d = cur();
    if (!d || !(await mayEdit(d.id))) return;
    const u = uses(d).get(n);
    if (u && !(await App.Auth.confirm('Delete position', `${n} is used in ${plural(u.length, 'line')} of the program. Delete it anyway?`, 'Delete'))) return;
    if (d.closed || !d.pos[n]) return;
    if (!canEdit(d)) { App.toast('This program is running. Stop the program to edit it.', 'warn'); return; }
    change(d, d.src, { pos: withPos(d, n, null), sel: d.sel.slice() });
  }

  // ==================== program library ====================
  async function askName(title, okLabel, init, robotId, exceptId, choose) {
    let out = null;
    const html = `<div class="frow"><label for="edName">Name</label><input type="text" id="edName" maxlength="40" value="${esc(init)}" autocomplete="off" spellcheck="false"></div>`
      + (choose ? `<div class="frow"><label for="edRobot">Robot</label><select id="edRobot">${choose.map(r => `<option value="${esc(r.id)}"${r.id === robotId ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>` : '')
      + '<div class="msg err" id="edMsg"></div>';
    const ok = await App.Auth.modal(title, html, [{ label: 'Cancel', value: false }, { label: okLabel, value: true, pri: true, check: async () => {
      const name = App.$('#edName').value.trim(), rid = choose ? App.$('#edRobot').value : robotId;
      let e = App.Programs.nameError(name);
      if (!e) {
        try { if ((await App.Programs.list()).some(r => r.id !== exceptId && r.robotId === rid && r.name.toLowerCase() === name.toLowerCase())) e = 'This robot already has a program with this name.'; } catch (x) { e = String((x && x.message) || x); }
      }
      if (e) { const m = App.$('#edMsg'); if (m) m.textContent = e; return false; }
      out = { name, robotId: rid }; return true;
    } }]);
    return ok ? out : null;
  }
  const blankSrc = (name, robot) => `' ${name}\n' Robot: ${robot}\nNOP\nEND\n`;
  async function newProgram() {
    if (!(await mayEdit())) return;
    const s = st(), online = s.online && s.robotId, now = robotNow(), L = online ? null : robots();
    const rid = online ? s.robotId : L.some(r => r.id === now.id) ? now.id : L[0].id;
    const a = await askName('New program', 'Create', await App.Programs.uniqueName('PROGRAM', rid), rid, null, L);
    if (!a) return;
    const name = online ? s.robotName || s.robotId : (L.find(r => r.id === a.robotId) || { name: a.robotId }).name;
    const clean = String(name).replace(/[\r\n]+/g, ' ');
    const r = App.Programs.create({ name: a.name, robotId: a.robotId, robotName: clean, src: blankSrc(a.name, clean), pos: {} });
    await App.Programs.put(r);
    if (await open(r.id)) gotoLine(2);
  }
  // library record with the latest edits
  async function fresh(id) {
    const d = ui.docs.get(id);
    if (d && dirty(d) && !(await save(d))) { App.toast('The last changes of this program are not saved yet.', 'warn'); refuse(); return null; }
    const r = await App.Programs.get(id);
    if (!r) App.toast('This program does not exist any more.', 'error');
    return r;
  }
  async function duplicate(id) {
    if (!(await mayEdit())) return;
    const r = await fresh(id);
    if (!r) return;
    const a = await askName('Duplicate program', 'Duplicate', await App.Programs.uniqueName(r.name, r.robotId), r.robotId, null);
    if (!a) return;
    const n = App.Programs.create({ name: a.name, robotId: r.robotId, robotName: r.robotName, src: r.src, pos: r.pos });
    await App.Programs.put(n); await open(n.id);
  }
  async function rename(id) {
    if (!(await mayEdit(id))) return;
    const r = await fresh(id);
    if (!r) return;
    const a = await askName('Rename program', 'Rename', r.name, r.robotId, id);
    if (!a || a.name === r.name) return;
    if (running(id)) { App.toast('This program is running. Stop the program to rename it.', 'warn'); return; }
    const d = ui.docs.get(id);
    const go = async () => { const now = await App.Programs.get(id); if (now) await App.Programs.put(Object.assign(now, { name: a.name })); };
    if (d) { const p = d.chain.then(go); d.chain = p.then(() => true, () => false); await p; } else await go();
    await renameCalls(r, a.name);
  }
  const callRe = name => new RegExp(`^(\\s*CALL\\s+)${callKey(name).split(' ').map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}(\\s*)$`, 'i');
  // offers to change the CALL lines of other programs after a new name
  async function renameCalls(r, name) {
    await flush();
    const re = callRe(r.name), L = (await App.Programs.callers(r.name, r.robotId)).filter(x => x.id !== r.id);
    if (!L.length) return;
    const ok = await App.Auth.confirm('Change the calls too', `<p>${L.length === 1 ? 'This program calls' : `${L.length} programs call`} <b>${esc(r.name)}</b>: ${L.slice(0, 8).map(x => esc(x.name)).join(', ')}${L.length > 8 ? ' …' : ''}.</p><p>Change ${L.length === 1 ? 'its CALL lines' : 'their CALL lines'} to <b>${esc(name)}</b>?</p>`, 'Change');
    if (!ok) return;
    let n = 0;
    for (const x of L) {
      if (running(x.id)) { App.toast(`${x.name} is running and was not changed.`, 'warn', 6000); continue; }
      const swap = t => t.split('\n').map(y => y.replace(re, (m, a, b) => a + name + b)).join('\n'), d = ui.docs.get(x.id);
      try {
        if (d) { const t = swap(d.src); change(d, t, { sel: d.sel.map(y => Math.min(y, t.length)) }); if (!(await save(d))) throw new Error('not saved'); }
        else { const now = await App.Programs.get(x.id); if (now) { now.src = swap(now.src); await App.Programs.put(now); } }
        n++;
      } catch (e) { App.toast(`${x.name}: ${(e && e.message) || e}`, 'error', 6000); }
    }
    if (n) App.toast(`CALL changed in ${plural(n, 'program')}.`, 'ok');
  }
  // ---------- called programs ----------
  function goCall() {
    const d = cur();
    if (!d) return null;
    const t = d.lines[lineAt(d, caretOff())], m = /^\s*CALL\s+(.+?)\s*$/i.exec(t);
    if (!m) { App.toast('Put the cursor on a CALL line.', 'info'); return null; }
    const r = called(d, m[1]);
    if (r) return open(r.id);
    setProblems(true); App.toast(`Program "${m[1]}" does not exist for this robot.`, 'warn');
    return null;
  }
  async function createCalled(name) {
    const d = cur(), e = App.Programs.nameError(name);
    if (!d) return;
    if (e) { App.toast(e, 'error', 6000); return; }
    if (!(await mayEdit())) return;
    const r = called(d, name) || await App.Programs.put(App.Programs.create({ name, robotId: d.robotId, robotName: d.robotName, src: blankSrc(name, d.robotName), pos: {} }));
    await refreshList();
    if (await open(r.id)) gotoLine(2);
  }
  async function remove(id) {
    const r = ui.list.find(x => x.id === id), d = ui.docs.get(id), name = d ? d.name : r ? r.name : '';
    if (!(await mayEdit(id))) return;
    if (!(await App.Auth.confirm('Delete program', `Delete ${esc(name)}? This can't be undone.`, 'Delete'))) return;
    if (running(id)) { App.toast('This program is running. Stop the program to delete it.', 'warn'); return; }
    const o = ui.docs.get(id);
    if (o) { drop(o); await o.chain; }
    await App.Programs.remove(id);
  }
  async function importFiles() {
    if (!(await mayEdit())) return;
    const files = await App.pickFiles({ accept: '.json', multiple: true }); let last = null, n = 0;
    for (const f of files) {
      try {
        const r = App.Programs.fromFile(await f.text());
        r.name = await App.Programs.uniqueName(r.name, r.robotId);
        last = await App.Programs.put(r); n++;
      } catch (e) { App.toast(`${f.name}: ${(e && e.message) || e}`, 'error', 7000); }
    }
    if (last) { App.toast(n === 1 ? `${last.name} imported.` : `${n} programs imported.`, 'ok'); await open(last.id); }
  }
  async function exportFile(id) {
    const r = await fresh(id);
    if (!r) return;
    const f = await App.saveText(`${r.name}.job.json`, App.Programs.toFile(r), 'application/json', 'json');
    if (f) App.toast(`Exported: ${f}`, 'ok');
  }

  async function refreshList() {
    try { ui.list = await App.Programs.list(); ui.listErr = ''; ui.listOk = true; } catch (e) { ui.listErr = String((e && e.message) || e); }
    if (!ui.triedDefs && ui.isReady && ui.list.some(r => !isLib(r.robotId) && !ui.defs.has(r.robotId))) { ui.triedDefs = true; loadDefs().catch(e => console.error(e)); }
    ui.docs.forEach(d => { if (checkCalls(d)) { mapErrors(d); if (d === cur()) { paint(); renderProblems(); caretInfo(); } } });
    renderExplorer(); renderEmpty();
  }
  function renderExplorer() {
    if (ui.side !== 'explorer') return;
    const el = $e('expl'), f = $e('filter').value.trim().toLowerCase(), now = robotNow(), s = st(), groups = new Map();
    if (ui.listErr) { setHtml(el, `<div class="ed-none">${esc(ui.listErr)}</div>`); return; }
    if (now.id) groups.set(now.id, { name: now.name, items: [] });
    ui.list.forEach(r => {
      if (!groups.has(r.robotId)) groups.set(r.robotId, { name: r.robotName, items: [] });
      if (!f || r.name.toLowerCase().includes(f)) groups.get(r.robotId).items.push(r);
    });
    const cmp = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
    const L = [...groups].sort((a, b) => (b[0] === now.id) - (a[0] === now.id) || cmp(a[1].name, b[1].name));
    const h = L.map(([id, g]) => {
      if (f && !g.items.length && id !== now.id) return '';
      const on = f ? true : id === now.id || !now.id ? !ui.shut.has(id) : ui.open.has(id);
      const rows = !on ? '' : g.items.sort((a, b) => cmp(a.name, b.name)).map(r => {
        const d = ui.docs.get(r.id), loaded = s.online && s.programId === r.id;
        return `<button class="ed-fi${r.id === ui.id ? ' on' : ''}" data-act="open" data-id="${esc(r.id)}" title="${esc(r.name)}">${App.icon('program')}<span>${esc(r.name)}</span>${d && dirty(d) ? '<i class="ed-dot" title="Not saved yet"></i>' : ''}${loaded ? `<i class="ed-ld" title="Loaded in the simulator">${App.icon('robot')}</i>` : ''}</button>`;
      }).join('') || `<div class="ed-none">${f ? 'No match' : 'No programs yet'}</div>`;
      return `<button class="ed-gh" data-act="group" data-id="${esc(id)}" aria-expanded="${on}">${on ? IC.down : IC.right}<b>${esc(g.name)}</b><span>${g.items.length}</span></button>${rows}`;
    }).join('');
    const a = document.activeElement, fid = a && el.contains(a) ? a.dataset.id : null, fact = fid && a.dataset.act;
    setHtml(el, h || '<div class="ed-none">No programs yet. Use the New button above.</div>');
    if (fid && !el.contains(document.activeElement)) { const b = App.$$(`button[data-act="${fact}"]`, el).find(x => x.dataset.id === fid); if (b) b.focus({ preventScroll: true }); }
  }
  function renderEmpty() {
    if (cur()) return;
    setHtml($e('empty'), `<h3>Robot programs</h3><button class="pri" data-act="new">New program</button>`
      + (ui.list.length ? `<h4>Recent</h4>${ui.list.slice(0, 8).map(r => `<button class="ed-rc" data-act="open" data-id="${esc(r.id)}"><b>${esc(r.name)}</b><span>${esc(r.robotName)}</span></button>`).join('')}` : `<p>${ui.listErr ? esc(ui.listErr) : 'There are no programs yet. Create one, or import a program file.'}</p>`));
  }

  // ==================== search in all programs ====================
  async function search() {
    const q = $e('sq').value, seq = ++ui.q.seq, el = $e('sres'); let res;
    if (!q) { setHtml(el, ''); return; }
    try {
      await flush();
      res = await App.Programs.search(q, { caseSensitive: ui.q.cs, word: ui.q.word });
    } catch (e) { setHtml(el, `<div class="ed-none">${esc((e && e.message) || e)}</div>`); return; }
    if (seq !== ui.q.seq) return;
    const total = res.reduce((n, r) => n + r.hits.length, 0); let left = 1000;
    setHtml(el, `<div class="ed-none">${total ? `${plural(total, 'hit')} in ${plural(res.length, 'program')}` : 'Nothing found'}</div>` + res.map(r => {
      const rec = ui.list.find(x => x.id === r.id), show = r.hits.slice(0, left); left -= show.length;
      if (!show.length) return '';
      return `<div class="ed-sg" title="${esc(rec ? rec.robotName : '')}"><b>${esc(r.name)}</b><span>${r.hits.length}</span></div>` + show.map(h => {
        const long = h.from > 24, c = long ? h.from - 12 : Math.min(h.from, /^\s*/.exec(h.text)[0].length);
        return `<button class="ed-sh" data-act="hit" data-id="${esc(r.id)}" data-line="${h.line}" data-from="${h.from}" data-to="${h.to}"><i>${h.line + 1}</i><span>${long ? '…' : ''}${esc(h.text.slice(c, h.from))}<mark>${esc(h.text.slice(h.from, h.to))}</mark>${esc(h.text.slice(h.to, h.to + 80))}</span></button>`;
      }).join('');
    }).join('') + (total > 1000 ? '<div class="ed-none">Only the first 1000 hits are shown.</div>' : ''));
  }
  async function replaceEverywhere() {
    const q = $e('sq').value, rep = $e('sr').value, opt = { caseSensitive: ui.q.cs, word: ui.q.word };
    if (!q) { App.toast('Enter a text to search for.', 'warn'); return; }
    if (!(await mayEdit())) return;
    await flush();
    const all = await App.Programs.search(q, opt), res = all.filter(r => !running(r.id)), n = res.reduce((s, r) => s + r.hits.length, 0);
    const skip = all.length > res.length ? ' The running program is left out.' : '';
    if (!n) { App.toast('Nothing to replace.' + skip, 'info'); return; }
    if (!(await App.Auth.confirm('Replace in all programs', `Replace ${plural(n, 'hit')} of <code>${esc(q)}</code> with ${rep ? `<code>${esc(rep)}</code>` : 'nothing'} in ${plural(res.length, 'program')}?${skip}`, `Replace ${n}`))) return;
    let done = 0, files = 0;
    for (const r of res) {
      if (running(r.id)) continue;
      let k = 0; const swap = t => t.replace(App.Programs.matcher(q, opt), () => { k++; return rep; });
      try {
        const d = ui.docs.get(r.id);
        if (d) {
          if (d.clash || d.gone) continue;
          const t = swap(d.src); change(d, t, { sel: d.sel.map(x => Math.min(x, t.length)) }); await save(d);
        } else {
          const rec = await App.Programs.get(r.id);
          if (rec) { rec.src = swap(rec.src); if (k) await App.Programs.put(rec); }
        }
        if (k) { done += k; files++; }
      } catch (e) { App.toast(`${r.name}: ${(e && e.message) || e}`, 'error', 6000); }
    }
    App.toast(`${plural(done, 'hit')} replaced in ${plural(files, 'program')}.`, 'ok');
    search();
  }

  // ==================== parts of the window ====================
  const sideW = v => (v === 'assistant' ? App.clamp(ui.asstW, 260, Math.max(260, (ui.root.clientWidth || 900) - (ui.narrow ? 64 : 300))) : ui.sideW);
  function setSide(v) {
    if (v === 'assistant' && App.taskId && !App.Auth.can('assistant')) { App.toast('The assistant is off in this task.', 'warn'); return; }
    ui.side = v;
    $e('side').hidden = !v; $e('split').hidden = !v || ui.narrow;
    $e('side').style.width = sideW(v) + 'px';
    SIDES.forEach(k => { $e('p-' + k).hidden = k !== v; });
    App.$$('.ed-act button', ui.root).forEach(b => { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-pressed', String(b.dataset.v === v)); });
    if (!ui.narrow) ls.set('ed.side', { v, w: ui.sideW, a: ui.asstW });
    if (v === 'explorer') renderExplorer(); else if (v === 'positions') { renderPositions(); checkModel(); } else if (v === 'search') search(); else if (v === 'lines') renderLines(); else if (v === 'assistant') openAssistant();
  }
  // ---------- line library ----------
  function renderLines() {
    if (ui.side !== 'lines') return;
    const q = $e('lq').value.trim(), L = LN.LIST.map(e => [LN.rank(e, q), e]).filter(x => x[0] >= 0);
    const row = e => {
      const on = ui.lineOpen === e.id;
      return `<div class="ed-li${on ? ' on' : ''}"><button class="ed-lh" data-act="lent" data-id="${e.id}" aria-expanded="${on}" title="${esc(e.text)}"><b>${esc(e.title)}</b>${e.op === 'BLOCK' ? '' : `<code>${esc(e.syntax)}</code>`}</button>`
        + (on ? `<div class="ed-ld2"><p>${esc(e.text)}</p>${e.limits ? `<p class="ed-lim">${esc(e.limits)}</p>` : ''}<pre>${e.example.split('\n').map(hl).join('\n')}</pre><button class="sm" data-act="lins" data-id="${e.id}" title="Insert at the cursor (double-click on the line does the same)">Insert</button></div>` : '') + '</div>';
    };
    const h = q ? L.sort((a, b) => a[0] - b[0]).map(x => row(x[1])).join('') : LN.GROUPS.map(g => {
      const open = !ui.lineShut.has(g);
      return `<button class="ed-gh" data-act="lgrp" data-id="${esc(g)}" aria-expanded="${open}">${open ? IC.down : IC.right}<b>${esc(g)}</b></button>${open ? L.filter(x => x[1].group === g).map(x => row(x[1])).join('') : ''}`;
    }).join('');
    const el = $e('linl'), a = document.activeElement, id = a && el.contains(a) ? a.dataset.id : null;
    setHtml(el, h || '<div class="ed-none">Nothing found. Try another word, for example "grip" or "wait".</div>');
    if (id && !el.contains(document.activeElement)) { const b = App.$$('button', el).find(x => x.dataset.id === id); if (b) b.focus({ preventScroll: true }); }
  }
  async function insertEntry(id) {
    const e = LN.get(id), d = cur();
    if (!e) return;
    if (!d) { App.toast('Open a program first.', 'info'); return; }
    if (!(await mayEdit(d.id)) || d !== cur()) return;
    if (ui.narrow) setSide(null);
    focus(); insertParts(d, LN.fill(e, lineCtx(d, insertAt(d).li)));
  }

  function setProblems(on) { ui.prob = on; renderProblems(); }
  function renderProblems() {
    const d = cur(), L = d ? d.syntax.concat(d.calls, d.motion).sort((a, b) => a.line - b.line) : [], O = d ? d.others : [], n = L.length + O.length, b = $e('sProb');
    setHtml(b, `${App.icon(n ? 'alarm' : 'check')}<span>${n ? plural(n, 'problem') : 'No problems'}</span>`);
    b.classList.toggle('bad', !!n); b.hidden = !d;
    $e('prob').hidden = !ui.prob || !d;
    if (!ui.prob || !d) return;
    const row = p => `<button data-act="line" data-line="${p.line}"><i>Line ${p.line + 1}</i><em>${p.motion ? 'Motion' : p.name ? 'Call' : 'Syntax'}</em><span>${esc(p.msg)}</span></button>`;
    setHtml($e('probl'), n ? L.slice(0, 200).map(p => (p.name ? `<div class="ed-prow">${row(p)}<button class="sm" data-act="mkcall" data-name="${esc(p.name)}" title="Create this program and open it">Create it</button></div>` : row(p))).join('')
      + O.slice(0, 200).map(p => `<button data-act="other" data-id="${esc(p.progId)}" data-line="${p.line}" title="Open this program"><i>Line ${p.line + 1}</i><em>Motion</em><span><b>${esc(progName(p.progId))}:</b> ${esc(p.msg)}</span></button>`).join('')
      : '<div class="ed-none">No problems. Use Check to test the motions too.</div>');
  }
  function renderTabs() {
    const tabs = $e('tabs'), left = tabs.scrollLeft;
    setHtml(tabs, [...ui.docs.values()].map(d => `<div class="ed-tab${d.id === ui.id ? ' on' : ''}" data-act="tab" data-id="${esc(d.id)}" role="tab" tabindex="0" aria-selected="${d.id === ui.id}" title="${esc(d.name)} – ${esc(d.robotName)}"><span>${esc(d.name)}</span>${dirty(d) || d.gone ? '<i class="ed-dot" title="Not saved yet"></i>' : ''}<button data-act="close" data-id="${esc(d.id)}" title="Close" aria-label="Close ${esc(d.name)}">${App.icon('close')}</button></div>`).join(''));
    tabs.hidden = !ui.docs.size;
    if (tabs.scrollLeft !== left) tabs.scrollLeft = left;
  }
  function renderBar() {
    const d = cur(), b = $e('bar'), s = st(); let h = '', c = '';
    if (d) {
      if (d.clash) { c = 'warn'; h = '<span>This program was also changed in another window. Which version do you want to keep?</span><button class="sm" data-act="mine">Keep this version</button><button class="sm" data-act="theirs">Load the other version</button>'; }
      else if (d.gone) { c = 'warn'; h = '<span>This program was deleted in another window.</span><button class="sm" data-act="restore">Save it again</button><button class="sm" data-act="dropgone">Close it</button>'; }
      else if (running(d.id)) { c = 'info'; h = s.programId && s.programId !== d.id ? `<span>${esc(progName(s.programId))} is running and calls this program. Stop it to edit.</span>` : '<span>The program is running. Stop the program to edit.</span>'; }
      else if (!eng()) { c = 'info'; h = '<span>Read-only – log in as engineer to edit.</span><button class="sm" data-act="login">Log in</button>'; }
      else if (s.online && s.robotId !== d.robotId) h = `<span>This program is for ${esc(d.robotName)}. The simulator has ${esc(s.robotName || 'another robot')}, so you can edit it but not run it.</span>`;
    }
    setHtml(b, h); b.hidden = !h;
    const cls = 'ed-bar ' + c; if (b._c !== cls) { b._c = cls; b.className = cls; }
    const ro = !canEdit(d); if (ta.readOnly !== ro) { ta.readOnly = ro; if (ro) closePop(); }
  }
  const STATE = { idle: 'Ready', run: 'Running', hold: 'Hold', end: 'Program end', error: 'Error' };
  function renderStatus() {
    const d = cur(), s = st(), dot = 'dot' + (s.online ? ' run' : '');
    setText($e('sRob'), d ? d.robotName : s.online ? s.robotName || '' : '');
    setText($e('sSim'), s.online ? 'Simulator connected' : NOT_CONNECTED); setTitle($e('sSim'), s.online ? `Robot in the simulator: ${s.robotName || ''}` : NOT_CONNECTED);
    if ($e('sDot').className !== dot) $e('sDot').className = dot;
    setText($e('sSav'), !d ? '' : d.clash || d.gone || d.err ? 'Not saved' : dirty(d) ? 'Saving …' : 'Saved'); setTitle($e('sSav'), d ? d.err : '');
    const o = s.online && s.active && (!d || (s.curId || s.programId) !== d.id) ? ui.list.find(r => r.id === (s.curId || s.programId)) : null;
    setText($e('sSta'), s.online ? (STATE[s.state] || String(s.state)) + (o ? `: ${o.name}` : '') : ''); setTitle($e('sSta'), s.msg || '');
    $e('sSta').classList.toggle('bad', !!s.online && s.state === 'error');
  }
  function renderTools() {
    App.$$('.ed-tb button[data-act], .ed-acts button[data-act]', ui.root).forEach(b => {
      const w = why(b.dataset.act);
      if (b.disabled !== !!w) b.disabled = !!w;
      setTitle(b, w ? `${b.dataset.t}: ${w}` : b.dataset.t + (b.dataset.k ? ` (${b.dataset.k})` : ''));
    });
  }
  let lastInfo = '';
  function refresh() {
    if (!ui.root) return;
    renderTabs(); renderBar(); renderTools(); renderStatus(); renderExplorer(); renderEmpty();
    const d = cur(), i = { id: d ? d.id : null, name: d ? d.name : '', dirty: !!d && dirty(d) }, k = JSON.stringify(i);
    if (k !== lastInfo) { lastInfo = k; App.emit('editor', i); }
  }
  function refreshSoon() { later('ref', refresh, 60); }

  // shows the program that contains the running line, and the main program again at the end. Only while the user
  // looks at a program of this run and has done nothing in it for 3 s.
  function followCall(s) {
    const now = Date.now(), d = cur(), used = now - ui.userScroll < 3000;
    if (!s.active) {
      const f = ui.follow1; ui.follow1 = null;
      if (f && d && d.id === f.to && !used && !ui.pal && ui.docs.has(f.from)) activate(f.from);
      return;
    }
    const to = s.curId;
    if (!to || !d || to === d.id || s.state !== 'run' || used || ui.opening || ui.pal || now - ui.followAt < 400 || !inUse(s, d.id)) return;
    if (!ui.docs.has(to) && !(ui.follow && ui.list.some(r => r.id === to))) return;
    ui.followAt = now; ui.follow1 = { from: s.programId, to };
    if (ui.docs.has(to)) activate(to); else open(to, null, true);
  }
  // follows the simulator: line, state, connection
  function tick() {
    if (!ui.root || !ui.root.clientWidth) return;
    const s = st();
    // nothing open yet: show the program of the simulator (once)
    if (ui.isReady && !ui.docs.size && !ui.opening && s.programId && s.programId !== ui.autoId && ui.list.some(r => r.id === s.programId)) {
      ui.autoId = s.programId;
      open(s.programId, null, true);
    }
    followCall(s);
    const k = JSON.stringify(s);
    if (k === ui.skey) return;
    ui.s = s; ui.skey = k;
    paint();
    const rest = JSON.stringify(Object.assign({}, s, { line: 0 }));
    if (rest !== ui.robotKey) { ui.robotKey = rest; refresh(); renderPositions(); checkModel(); }
    const d = cur();
    if (d && s.active && s.state === 'run' && (s.curId || s.programId) === d.id && s.line >= 0 && Date.now() - ui.userScroll > 3000) {
      const y = PAD + s.line * LH, h = scroll.clientHeight;
      if (y < scroll.scrollTop + LH || y > scroll.scrollTop + h - 3 * LH) scroll.scrollTop = Math.max(0, y - h / 3);
    }
  }

  // ==================== actions ====================
  const COMMANDS = [
    ['new', 'New program', 'Ctrl+N'], ['quick', 'Open program', 'Ctrl+P'], ['save', 'Save', 'Ctrl+S'], ['close', 'Close program', ''],
    ['dup', 'Duplicate program', ''], ['ren', 'Rename program', 'F2'], ['del', 'Delete program', ''], ['import', 'Import program file', ''], ['export', 'Export program file', ''],
    ['undo', 'Undo', 'Ctrl+Z'], ['redo', 'Redo', 'Ctrl+Y'], ['find', 'Find', 'Ctrl+F'], ['replace', 'Replace', 'Ctrl+H'], ['searchall', 'Search in all programs', 'Ctrl+Shift+F'],
    ['goline', 'Go to line', 'Ctrl+G'], ['nextprob', 'Next problem', 'F8'], ['comment', 'Comment on or off', 'Ctrl+/'],
    ['suggest', 'Show line suggestions', 'Ctrl+Space'], ['autosug', 'Suggest lines while typing: on or off', ''], ['gocall', 'Open the called program', 'F12'],
    ['run', 'Run program', 'F9'], ['runfrom', 'Run from the cursor', 'Shift+F9'], ['step', 'Run one step', 'F10'], ['hold', 'Hold program', ''], ['stop', 'Stop program', 'Shift+F5'], ['check', 'Check program', ''],
    ['teach', 'Teach position', ''], ['touchcur', 'Touch up the position under the cursor', ''],
    ['followsub', 'Follow into called programs: on or off', ''],
    ['explorer', 'Show programs', 'Ctrl+Shift+E'], ['positions', 'Show positions', ''], ['lines', 'Show the line library', 'Ctrl+Shift+L'], ['assistant', 'Show the assistant', 'Ctrl+I'], ['problems', 'Show or hide problems', 'Ctrl+Shift+M'], ['sidebar', 'Show or hide the side bar', 'Ctrl+B'],
  ];
  function nextProblem() {
    const d = cur(), L = d ? [...d.errs.keys()].sort((a, b) => a - b) : [];
    if (!L.length) { App.toast('There are no problems.', 'info', 2000); return; }
    const li = lineAt(d, caretOff()), n = L.find(x => x > li);
    gotoLine(n != null ? n : L[0]);
  }
  function toggle(o, k, el) { o[k] = !o[k]; el.classList.toggle('on', o[k]); el.setAttribute('aria-pressed', String(o[k])); }
  function act(id, el) {
    let p;
    try { p = doAct(id, el); } catch (e) { p = Promise.reject(e); }
    if (p && p.catch) p.catch(e => { console.error(e); App.toast(String((e && e.message) || e), 'error', 6000); });
  }
  function doAct(id, el) {
    const d = cur(), ds = el ? el.dataset : {}, x = ds.id || ui.id;
    switch (id) {
      case 'save': return d ? save(d, true).then(ok => { if (!ok) refuse(); }) : null;
      case 'undo': return undo(true);
      case 'redo': return undo(false);
      case 'run': case 'step': case 'runfrom': return run(id);
      case 'hold': case 'stop': return simple(id);
      case 'check': return check();
      case 'teach': return teach();
      case 'touch': return touchUp(ds.p);
      case 'touchcur': return touchUp(null);
      case 'goto': return goTo(ds.p);
      case 'config': return pickConfig(ds.p);
      case 'posren': return renamePos(ds.p);
      case 'posdel': return deletePos(ds.p);
      case 'pos': ui.posOpen = ui.posOpen === ds.p ? null : ds.p; return renderPositions();
      case 'line': gotoLine(+ds.line); return ui.narrow && ui.side ? setSide(null) : null;
      case 'new': return newProgram();
      case 'dup': return x ? duplicate(x) : null;
      case 'ren': return x ? rename(x) : null;
      case 'del': return x ? remove(x) : null;
      case 'import': return importFiles();
      case 'export': return x ? exportFile(x) : null;
      case 'open': ui.userScroll = Date.now(); return open(ds.id);
      case 'group': {
        const now = robotNow().id, set = ds.id === now || !now ? ui.shut : ui.open;
        if (set.has(ds.id)) set.delete(ds.id); else set.add(ds.id);
        return renderExplorer();
      }
      case 'tab': ui.userScroll = Date.now(); if (ds.id !== ui.id) activate(ds.id); return focus();
      case 'close': return x ? closeTab(x) : null;
      case 'hit': return open(ds.id, { line: +ds.line, from: +ds.from, to: +ds.to });
      case 'side': return setSide(ui.side === ds.v ? null : ds.v);
      case 'explorer': case 'positions': case 'assistant': return setSide(id);
      case 'lines': setSide(id); $e('lq').focus(); return $e('lq').select();
      case 'lent': ui.lineOpen = ui.lineOpen === ds.id ? null : ds.id; return renderLines();
      case 'lgrp': if (ui.lineShut.has(ds.id)) ui.lineShut.delete(ds.id); else ui.lineShut.add(ds.id); return renderLines();
      case 'lins': return insertEntry(ds.id);
      case 'suggest': if (!d) return null; if (!canEdit(d)) return refuse(); focus(); return suggest('force');
      case 'autosug': setAuto(!ui.auto); return el ? null : App.toast(`Suggest lines while typing: ${ui.auto ? 'on' : 'off'}.`, 'info', 2000);
      case 'followsub': ui.follow = !ui.follow; ls.set('ed.follow', ui.follow); return App.toast(`Follow into called programs: ${ui.follow ? 'on' : 'off'}.`, 'info', 2000);
      case 'gocall': return goCall();
      case 'mkcall': return createCalled(ds.name);
      case 'other': return open(ds.id, { line: +ds.line });
      case 'sidebar': return setSide(ui.side ? null : 'explorer');
      case 'searchall': {
        const t = d && document.activeElement === ta ? d.src.slice(d.sel[0], d.sel[1]) : '';
        if (t && !t.includes('\n')) $e('sq').value = t;
        setSide('search'); $e('sq').focus(); return $e('sq').select();
      }
      case 'scase': toggle(ui.q, 'cs', el); return search();
      case 'sword': toggle(ui.q, 'word', el); return search();
      case 'srepl': return replaceEverywhere();
      case 'find': return openFind();
      case 'replace': return openFind(true);
      case 'fcase': toggle(ui.f, 'cs', el); computeHits(); return paint();
      case 'fword': toggle(ui.f, 'word', el); computeHits(); return paint();
      case 'fnext': return findNext(1);
      case 'fprev': return findNext(-1);
      case 'fclose': return closeFind();
      case 'frep': return replaceOne();
      case 'frall': return replaceAllHere();
      case 'goline': return openPal(':');
      case 'quick': return openPal('');
      case 'nextprob': return nextProblem();
      case 'comment': return lineCmd('comment');
      case 'problems': return setProblems(!ui.prob);
      case 'login': return App.Auth.requireEng('program').then(ok => { if (ok) focus(); });
      case 'mine': case 'theirs': case 'restore': return settle(d, id);
      case 'dropgone': return d ? drop(d) : null;
      default: return null;
    }
  }

  // ==================== keyboard ====================
  // Escape: no more suggestions on this line
  function hush() { const d = cur(); closePop(); ui.ghost = null; if (d) ui.hush = { li: lineAt(d, caretOff()) }; paint(); }
  function onKey(e) {
    const mod = App.$('#modal'), t = e.target, k = e.key || '', l = k.toLowerCase(), alt = e.altKey, sh = e.shiftKey;
    const ctrl = (e.ctrlKey || e.metaKey) && !alt;     // AltGr reports Ctrl+Alt: that is typing, not a shortcut
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    const go = (id, el) => { done(); act(id, el); };
    if (mod && mod.classList.contains('open')) { if (k === 'F5' || k === 'F9' || (ctrl && ['s', 'n', 'o', 'p'].includes(l))) e.preventDefault(); return; }
    if (e.isComposing || e.keyCode === 229) return;
    if (ui.pal && t === $e('palq')) {
      if (k === 'ArrowDown') { done(); movePal(1); return; }
      if (k === 'ArrowUp') { done(); movePal(-1); return; }
      if (k === 'Enter') { done(); runPal(ui.pal.i); return; }
      if (k === 'Escape' || k === 'Tab') { done(); closePal(true); return; }
    }
    const inBar = t.closest && t.closest('.as-root');   // the assistant has its own keys for writing
    if (t === ta && k === 'Tab' && ui.ghost && !sh && !ctrl && !alt && !(ui.pop && ui.pop.chosen)) { done(); acceptGhost(); return; }
    if (t === ta && ui.pop) {
      const p = ui.pop, n = p.items.length;
      if ((k === 'ArrowDown' || k === 'ArrowUp') && !alt && !ctrl && !sh) {
        // the list that opened by itself doesn't hold the cursor back; on the last line Down goes into the list
        if (p.i < 0 && (k === 'ArrowUp' || (!p.part && !p.force && p.li < cur().lines.length - 1))) closePop();
        else { done(); p.i = p.i < 0 ? 0 : (p.i + (k === 'ArrowDown' ? 1 : -1) + n) % n; p.soft = false; p.chosen = true; paintPop(); return; }
      } else if ((k === 'Enter' || (k === 'Tab' && !sh)) && !p.soft && p.i >= 0 && !ctrl && !alt) { done(); accept(p.i); return; }
      else if (k === 'Tab' && !sh && !p.soft && !ctrl && !alt) { done(); p.i = 0; p.chosen = true; paintPop(); return; } // Tab goes into the list
      else if (k === 'Escape') { done(); hush(); return; }
    }
    if (t === ta && k === 'Escape' && ui.ghost) { done(); hush(); return; }
    if (ctrl) {
      const field = t !== ta && ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName);
      if (l === 's') { go('save'); return; }
      if (l === 'n' && !sh) { go('new'); return; }
      if (l === 'p') { done(); openPal(sh ? '>' : ''); return; }
      if (l === 'o' && !sh) { go('quick'); return; }
      if (l === 'f') { go(sh ? 'searchall' : 'find'); return; }
      if (l === 'h' && !sh) { go('replace'); return; }
      if (l === 'g' && !sh) { go('goline'); return; }
      if (l === 'e' && sh) { go('explorer'); return; }
      if (l === 'l' && sh) { go('lines'); return; }
      if (l === 'i' && !sh) { go('assistant'); return; }
      if (l === 'm' && sh) { go('problems'); return; }
      if (l === 'b' && !sh) { go('sidebar'); return; }
      if (l === 'w' && !sh && ui.id) { go('close'); return; }
      if (k === 'PageDown' || k === 'PageUp') { done(); cycleTab(k === 'PageDown' ? 1 : -1); return; }
      if (!field && l === 'z') { go(sh ? 'redo' : 'undo'); return; }
      if (!field && l === 'y') { go('redo'); return; }
      if (!field && (k === '/' || e.code === 'NumpadDivide')) { go('comment'); return; }
      if (t === ta && sh && l === 'k') { done(); lineCmd('del'); return; }
      if (t === ta && k === ' ') { done(); suggest('force'); return; }
    }
    if (!alt && !ctrl) {
      if (k === 'F1') { done(); openPal('>'); return; }
      if (k === 'F3') { go(sh ? 'fprev' : 'fnext'); return; }
      if (k === 'F5') { go(sh ? 'stop' : 'run'); return; }
      if (k === 'F8') { go('nextprob'); return; }
      if (k === 'F9') { go(sh ? 'runfrom' : 'run'); return; }
      if (k === 'F10' && !sh) { go('step'); return; }
      if (k === 'F12' && !sh && t === ta) { go('gocall'); return; }
      const row = t.dataset && t.dataset.act === 'open' ? t : null;
      if (k === 'F2' && !inBar) { go('ren', row); return; }
      if (k === 'Delete' && row) { go('del', row); return; }
    }
    if (t === $e('fq') || t === $e('fr')) {
      if (k === 'Enter') { done(); if (t === $e('fr') && !sh) replaceOne(); else findNext(sh ? -1 : 1); return; }
      if (k === 'Escape') { done(); closeFind(); return; }
    }
    if (t === $e('sq') && k === 'Enter') { done(); search(); return; }
    // rows, tabs and links that are not buttons
    if (!inBar && (k === 'Enter' || k === ' ') && t.dataset && t.dataset.act && t.tagName !== 'BUTTON') { go(t.dataset.act, t); return; }
    const box = (k === 'ArrowDown' || k === 'ArrowUp') && !ctrl && !alt && t.closest ? t.closest('.ed-list') : null;
    if (box) {
      const L = App.$$('button, tr[tabindex]', box).filter(x => !x.disabled), n = L[L.indexOf(t) + (k === 'ArrowDown' ? 1 : -1)];
      if (n) { done(); n.focus(); }
      return;
    }
    if (t !== ta) { if (k === 'Escape' && ui.f.open && !inBar && t !== document.body) { done(); closeFind(); } return; }

    // ---------- text box ----------
    const d = cur();
    if (!d) return;
    if (alt && !e.ctrlKey && !e.metaKey && (k === 'ArrowDown' || k === 'ArrowUp')) { done(); lineCmd(sh ? (k === 'ArrowDown' ? 'dupDown' : 'dupUp') : k === 'ArrowDown' ? 'down' : 'up'); return; }
    if ((k === 'PageDown' || k === 'PageUp') && !alt) { done(); page(k === 'PageDown' ? 1 : -1, sh); return; }
    if (k === 'Escape') { if (d.snip) { done(); d.snip = null; closePop(); } else if (ui.f.open) { done(); closeFind(); } return; }
    if (!canEdit(d)) { if (!ctrl && (k.length === 1 || k === 'Enter' || k === 'Backspace' || k === 'Delete')) { done(); refuse(); } return; }
    if (k === 'Enter' && !ctrl && !alt) { done(); enter(); return; }
    if (k === 'Tab' && !ctrl && !alt) {
      done();
      if (d.snip) { closePop(); nextStop(sh ? -1 : 1); return; }
      const [la, lb] = lineRange(d), [a, b] = d.sel;
      if (sh) lineCmd('outdent');
      else if (lb > la) lineCmd('indent');
      else change(d, d.src.slice(0, a) + '  ' + d.src.slice(b), { sel: [a + 2, a + 2], hint: a });
    }
  }

  // ==================== build ====================
  function paintSpeed() {
    $e('spd').value = ui.speed[ui.kind]; setText($e('spdu'), ui.kind === 'MOVJ' ? '%' : 'mm/s'); $e('spdb').classList.remove('bad');
  }
  function build(el, { host, standalone }) {
    ui.root = el; ui.host = host; ui.standalone = !!standalone;
    const saved = ls.get('ed.side', null), key = id => { const c = COMMANDS.find(x => x[0] === id); return c && c[2] ? ` data-k="${c[2]}"` : ''; };
    if (saved && Number.isFinite(saved.w)) ui.sideW = App.clamp(saved.w, 180, 460);
    if (saved && Number.isFinite(saved.a)) ui.asstW = App.clamp(saved.a, 260, 700);
    ui.auto = ls.get('ed.suggest', true) !== false; ui.follow = ls.get('ed.follow', true) !== false;
    const t = (id, icon, title, label, cls) => `<button data-act="${id}" class="${cls || ''}" data-t="${title}"${key(id)} aria-label="${title}">${icon}${label ? `<span>${label}</span>` : ''}</button>`;
    const side = (v, icon, title) => `<button data-act="side" data-v="${v}" title="${title}" aria-label="${title}">${icon}</button>`;
    const inp = (id, ph) => `<input class="ed-in" id="ed-${id}" type="text" placeholder="${ph}" aria-label="${ph}" autocomplete="off" spellcheck="false">`;
    const tog = (id, txt, title) => `<button class="ed-tg" data-act="${id}" title="${title}" aria-label="${title}" aria-pressed="false">${txt}</button>`;
    el.classList.add('ed-root'); el.tabIndex = -1;
    el.innerHTML = `
      <div class="ed-tb" role="toolbar" aria-label="Program">
        <div class="ed-grp">${t('save', App.icon('save'), 'Save')}${t('undo', IC.undo, 'Undo')}${t('redo', IC.redo, 'Redo')}${t('suggest', IC.hint, 'Suggest a line')}</div>
        <div class="ed-grp">${t('run', App.icon('play'), 'Run program', 'Run', 'ed-run')}${t('runfrom', IC.runfrom, 'Run from the cursor')}${t('step', App.icon('step'), 'Run one step')}${t('hold', App.icon('pause'), 'Hold')}${t('stop', App.icon('stop'), 'Stop')}${t('check', App.icon('check'), 'Check the text and all motions', 'Check')}</div>
        <div class="ed-grp"><select id="ed-kind" aria-label="Motion type" title="Motion type"><option>MOVJ</option><option>MOVL</option><option>MOVC</option></select>
          <div class="in ed-spd" id="ed-spdb"><input id="ed-spd" type="text" inputmode="decimal" aria-label="Speed" title="Speed" autocomplete="off"><span class="u" id="ed-spdu">%</span></div>${t('teach', App.icon('teach'), 'Store the present robot position and insert a motion line', 'Teach position')}</div>
      </div>
      <div class="ed-body">
        <nav class="ed-act" aria-label="Side bar">${side('explorer', IC.files, 'Programs')}${side('search', IC.search, 'Search in all programs')}${side('positions', App.icon('teach'), 'Positions')}${side('lines', IC.lines, 'Line library')}${App.taskId ? '' : side('assistant', IC.chat, 'Assistant')}</nav>
        <aside class="ed-side" id="ed-side">
          <div class="ed-pane" id="ed-p-explorer">
            <div class="ed-ph">Programs</div>
            <div class="ed-acts">${t('new', App.icon('new'), 'New program')}${t('dup', App.icon('copy'), 'Duplicate the open program')}${t('ren', App.icon('edit'), 'Rename the open program')}${t('del', App.icon('trash'), 'Delete the open program')}${t('import', App.icon('import'), 'Import a program file')}${t('export', App.icon('export'), 'Export the open program as a file')}</div>
            <div class="ed-fld">${inp('filter', 'Filter by name')}</div>
            <div class="ed-list" id="ed-expl"></div>
          </div>
          <div class="ed-pane" id="ed-p-search" hidden>
            <div class="ed-ph">Search in all programs</div>
            <div class="ed-fld">${inp('sq', 'Search')}${tog('scase', 'Aa', 'Match case')}${tog('sword', 'ab', 'Whole word')}</div>
            <div class="ed-fld">${inp('sr', 'Replace with')}<button class="sm" data-act="srepl">Replace all</button></div>
            <div class="ed-list" id="ed-sres"></div>
          </div>
          <div class="ed-pane" id="ed-p-positions" hidden>
            <div class="ed-ph">Positions</div>
            <div class="ed-list" id="ed-posl"></div>
          </div>
          <div class="ed-pane" id="ed-p-lines" hidden>
            <div class="ed-ph">Line library</div>
            <div class="ed-fld">${inp('lq', 'Search, for example grip or wait')}</div>
            <div class="ed-list" id="ed-linl"></div>
          </div>
          <div class="ed-pane" id="ed-p-assistant" hidden></div>
        </aside>
        <div class="ed-split" id="ed-split"></div>
        <div class="ed-main">
          <div class="ed-tabs" id="ed-tabs" role="tablist" hidden></div>
          <div class="ed-bar" id="ed-bar" hidden></div>
          <div class="ed-area" id="ed-area" hidden>
            <div class="ed-scroll" id="ed-scroll" tabindex="-1">
              <div class="ed-sheet" id="ed-sheet">
                <div class="ed-gutter" id="ed-gutter" aria-hidden="true"></div>
                <div class="ed-text"><div class="ed-layer ed-font" id="ed-layer" aria-hidden="true"></div><span class="ed-meas ed-font" id="ed-meas" aria-hidden="true"></span>
                  <textarea class="ed-ta ed-font" id="ed-ta" wrap="off" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" aria-label="Program text"></textarea></div>
              </div>
            </div>
            <div class="ed-find" id="ed-find" hidden>
              <div>${inp('fq', 'Find')}${tog('fcase', 'Aa', 'Match case')}${tog('fword', 'ab', 'Whole word')}<span class="ed-fn" id="ed-fn"></span>
                <button class="ed-fb" data-act="fprev" title="Previous (Shift+F3)" aria-label="Previous">${IC.up}</button><button class="ed-fb" data-act="fnext" title="Next (F3)" aria-label="Next">${IC.down}</button><button class="ed-fb" data-act="fclose" title="Close (Esc)" aria-label="Close">${App.icon('close')}</button></div>
              <div id="ed-frow" hidden>${inp('fr', 'Replace with')}<button class="sm" data-act="frep">Replace</button><button class="sm" data-act="frall">All</button></div>
            </div>
          </div>
          <div class="ed-empty" id="ed-empty"></div>
          <div class="ed-help" id="ed-help" hidden></div>
          <section class="ed-prob" id="ed-prob" hidden><div class="ed-ph">Problems<button data-act="problems" title="Close" aria-label="Close problems">${App.icon('close')}</button></div><div class="ed-list" id="ed-probl"></div></section>
        </div>
      </div>
      <div class="ed-status">
        <button id="ed-sProb" data-act="problems" title="Show or hide problems"></button><span id="ed-sRob"></span><span class="ed-sim"><i id="ed-sDot" class="dot"></i><span id="ed-sSim"></span></span>
        <span class="spacer"></span><button id="ed-sSug" data-act="autosug"></button><span id="ed-sSta"></span><span id="ed-sSav"></span><span id="ed-sPos"></span>
      </div>
      <div class="ed-pop" id="ed-pop" role="listbox" hidden></div>
      <div class="ed-pal" id="ed-pal" hidden><input class="ed-in" id="ed-palq" type="text" aria-label="Search programs and commands" placeholder="Program name, &gt; command, : line" autocomplete="off" spellcheck="false"><div class="ed-pall" id="ed-pall" role="listbox"></div></div>`;
    ta = $e('ta'); sheet = $e('sheet'); layer = $e('layer'); gutter = $e('gutter'); scroll = $e('scroll');
    ui.narrow = el.clientWidth > 0 && el.clientWidth < NARROW; el.classList.toggle('ed-narrow', ui.narrow);
    wire(el);
    setSide(ui.narrow ? null : saved && (saved.v === null || SIDES.includes(saved.v)) ? saved.v : 'explorer');
    paintSpeed(); paintOptions(); refresh(); renderProblems();
    ui.ready = (async () => {
      try { await loadDefs(); await refreshList(); await restore(); } catch (e) { console.error(e); }
      ui.isReady = true; saveTabs(); ui.skey = ''; tick();
    })();
    setInterval(tick, 100);
  }
  function wire(el) {
    if (ui.standalone) window.addEventListener('keydown', onKey); else el.addEventListener('keydown', onKey);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (b && el.contains(b)) { if (!b.disabled) act(b.dataset.act, b); return; }
      const i = e.target.closest('.ed-pi');
      if (!i || i.classList.contains('off') || !el.contains(i)) return;
      if (ui.pop && $e('pop').contains(i)) accept(+i.dataset.i); else if (ui.pal) runPal(+i.dataset.i);
    });
    el.addEventListener('mousedown', e => {
      if (e.button === 1 && e.target.closest('.ed-tab')) e.preventDefault(); // no auto-scroll
      // these keep the cursor in the text
      if (e.target.closest('.ed-tb button, .ed-pop, .ed-pall, .ed-status button, .ed-bar button, .ed-pb button')) e.preventDefault();
    });
    el.addEventListener('dblclick', e => { const b = e.target.closest('.ed-lh'); if (b) act('lins', b); });
    el.addEventListener('auxclick', e => { const b = e.target.closest('.ed-tab'); if (b && e.button === 1) { e.preventDefault(); act('close', b); } });

    ta.addEventListener('beforeinput', e => {
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); undo(e.inputType === 'historyUndo'); return; }
      if (!ui.self) ui.before = [ta.selectionStart, ta.selectionEnd];
    });
    ta.addEventListener('input', onInput);
    ta.addEventListener('compositionstart', () => { const d = cur(); closePop(); if (d) ui.comp = { id: d.id, src: d.src, sel: d.sel.slice() }; });
    ta.addEventListener('compositionend', compositionEnd);
    document.addEventListener('selectionchange', () => { if (document.activeElement === ta) caretMoved(); });
    ta.addEventListener('click', e => { if (e.ctrlKey || e.metaKey) { const d = cur(); if (d && LN.opOf(d.lines[lineAt(d, caretOff())]) === 'CALL') act('gocall'); } else if (e.detail === 1) atBlank(); });
    ta.addEventListener('blur', () => { closePop(); if (ui.ghost) { ui.ghost = null; paint(); } const d = cur(); if (d && dirty(d) && !d.clash && !d.gone) save(d); });
    ta.addEventListener('mousemove', e => {
      const d = cur(), m = d && d.errs.get(Math.floor((e.offsetY - PAD) / LH));
      setTitle(ta, m ? m.join('\n') : '');
    });
    // the text box itself must not scroll; the area around it does
    ta.addEventListener('scroll', () => { if (ta.scrollTop) ta.scrollTop = 0; if (ta.scrollLeft) ta.scrollLeft = 0; });
    scroll.addEventListener('scroll', () => {
      const d = cur();
      if (d && ui.shown && scroll.clientHeight) { d.top = scroll.scrollTop; d.left = scroll.scrollLeft; }
      paint(); placePop();
    });
    ['wheel', 'pointerdown'].forEach(n => scroll.addEventListener(n, () => { ui.userScroll = Date.now(); }, { passive: true }));
    ta.addEventListener('keydown', () => { ui.userScroll = Date.now(); });
    gutter.addEventListener('mousedown', e => {
      const d = cur(); if (!d || e.button) return;
      e.preventDefault();
      const li = App.clamp(Math.floor((e.clientY - gutter.getBoundingClientRect().top - PAD) / LH), 0, d.lines.length - 1);
      focus(); setSel(d, d.starts[li], Math.min(d.src.length, lineEnd(d, li) + 1), 'backward'); paint(); caretInfo();
    });
    scroll.addEventListener('pointerdown', () => { if (ui.narrow && ui.side) setSide(null); });

    $e('kind').addEventListener('change', e => { ui.kind = e.target.value; paintSpeed(); });
    $e('spd').addEventListener('input', e => {
      const v = e.target.value.trim().replace(',', '.');
      $e('spdb').classList.remove('bad');
      if (/^\d+(\.\d+)?$/.test(v)) ui.speed[ui.kind] = v;
    });
    $e('filter').addEventListener('input', renderExplorer);
    $e('lq').addEventListener('input', renderLines);
    let wait = 0; $e('sq').addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(search, 250); });
    $e('fq').addEventListener('input', () => { computeHits(); findNext(1, true); });
    $e('palq').addEventListener('input', paintPal);
    $e('palq').addEventListener('blur', () => closePal(false));

    // the mouse wheel moves the program tabs left and right
    $e('tabs').addEventListener('wheel', e => {
      const t = e.currentTarget, d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode ? 32 : 1);
      if (e.ctrlKey || t.scrollWidth <= t.clientWidth) return;
      e.preventDefault(); t.scrollLeft += d;
    }, { passive: false });

    const sp = $e('split');
    sp.addEventListener('pointerdown', e => {
      e.preventDefault(); sp.setPointerCapture(e.pointerId);
      const x0 = e.clientX, as = ui.side === 'assistant', w0 = sideW(ui.side), lo = as ? 260 : 180;
      const mv = ev => {
        const w = Math.round(App.clamp(w0 + ev.clientX - x0, lo, Math.max(lo, Math.min(as ? 700 : 460, el.clientWidth - (as ? 300 : 260)))));
        if (as) ui.asstW = w; else ui.sideW = w;
        $e('side').style.width = w + 'px';
      };
      const up = () => { sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up); sp.removeEventListener('pointercancel', up); ls.set('ed.side', { v: ui.side, w: ui.sideW, a: ui.asstW }); };
      sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up); sp.addEventListener('pointercancel', up);
    });
    new ResizeObserver(() => {
      const w = el.clientWidth;
      if (!w) return;
      const nr = w < NARROW;
      if (nr !== ui.narrow) { ui.narrow = nr; el.classList.toggle('ed-narrow', nr); setSide(nr ? null : ui.side || 'explorer'); } else if (ui.side === 'assistant') $e('side').style.width = sideW('assistant') + 'px';
    }).observe(el);
    new ResizeObserver(() => {
      const d = cur();
      if (!d || !scroll.clientHeight) { ui.shown = false; return; }
      layout();
      if (!ui.shown) { ui.shown = true; scroll.scrollTop = d.top; scroll.scrollLeft = d.left; }
      paint(); placePop();
    }).observe(scroll);

    App.on('user', () => { refresh(); renderPositions(); if (!eng()) flush(); });
    App.on('robot', () => { rbCache.clear(); ui.skey = ''; renderPositions(); });
    App.on('tool', () => { xyzCache = new WeakMap(); ui.skey = ''; renderPositions(); });
    App.on('programs', m => {
      later('list', refreshList, 80);
      const d = ui.docs.get(m.id);
      if (d) d.chain = d.chain.then(() => sync(d)).then(() => true).catch(e => { console.error(e); return false; });
      if (ui.side === 'search' && $e('sq').value) later('search', search, 500);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    window.addEventListener('pagehide', () => { flush(); });
  }
  // ==================== assistant ====================
  // everything the assistant may do goes through these functions; changes use change(), so undo, checks and saving work as usual
  const recOf = d => ({ id: d.id, name: d.name, robotId: d.robotId, robotName: d.robotName, src: d.src, pos: d.pos });
  const problemsOf = d => d.syntax.concat(d.calls).sort((a, b) => a.line - b.line).map(p => ({ line: p.line, msg: p.msg }));
  const bridge = {
    status: () => st(),
    call: (cmd, args) => call(cmd, args),
    toast: (m, k, ms) => App.toast(m, k, ms),
    eng, requireEng: () => App.Auth.requireEng('program'),
    // open program with cursor and selection, or null
    current() {
      const d = cur();
      if (!d) return null;
      const [a, b] = d.sel;
      return Object.assign(recOf(d), { line: lineAt(d, caretOff()), from: lineAt(d, a), to: a === b ? -1 : lineAt(d, b) });
    },
    program: id => { const d = ui.docs.get(id); return d ? recOf(d) : null; },
    async list() {
      await refreshList();
      const now = robotNow().id;
      return ui.list.map(r => { const d = ui.docs.get(r.id); return { id: r.id, name: r.name, robotId: r.robotId, robotName: r.robotName, lines: (d ? d.src : r.src).split('\n').length, open: r.id === ui.id, mine: r.robotId === now }; });
    },
    robot: () => robotNow(),
    async read(id) { const d = ui.docs.get(id); if (d) return recOf(d); const r = await App.Programs.get(id); return r ? { id: r.id, name: r.name, robotId: r.robotId, robotName: r.robotName, src: norm(r.src), pos: r.pos } : null; },
    open: (id, line) => open(id, line == null ? null : { line }, true),
    problems(id) { const d = ui.docs.get(id); if (!d) return []; syntax(d); if (d === cur()) { paint(); renderProblems(); caretInfo(); } return problemsOf(d); },
    // error text or null
    async change(id, src, pos) {
      let d = ui.docs.get(id);
      if (!d) return 'The program is not open any more.';
      if (!(await mayEdit(id))) return eng() ? 'The program is running. Stop it first.' : 'Engineer level is needed to change programs.';
      d = ui.docs.get(id);
      if (!d) return 'The program is not open any more.';
      if (!canEdit(d) || d.clash || d.gone) return 'The program can\'t be changed now.';
      const p = Object.assign({}, pos), test = App.Programs.validate({ id: d.id, name: d.name, robotId: d.robotId, robotName: d.robotName, src, pos: p, createdAt: d.createdAt, modifiedAt: d.createdAt });
      if (test) return test;
      if (d === cur() && ui.comp) return 'The program is being edited.';
      closePop(); d.snip = null;
      change(d, src, { pos: samePos(d.pos, p) ? null : p, sel: src === d.src ? d.sel.slice() : null });
      if (d === cur()) reveal(d, lineAt(d, d.sel[1]), true);
      syntax(d);
      if (d === cur()) { paint(); renderProblems(); caretInfo(); }
      return null;
    },
    // { id } or { error }
    async create(name, src, pos, robot) {
      const e = App.Programs.nameError(name), rb = robot || robotNow();
      if (e) return { error: e };
      if (!rb.id) return { error: 'No robot is known. Open a simulation or a program first.' };
      if (!(await mayEdit())) return { error: 'Engineer level is needed to create programs.' };
      try {
        if ((await App.Programs.list()).some(x => x.robotId === rb.id && callKey(x.name) === callKey(name))) return { error: `A program "${name}" exists already for this robot.` };
        const r = await App.Programs.put(App.Programs.create({ name, robotId: rb.id, robotName: String(rb.name).replace(/[\r\n]+/g, ' '), src: src || blankSrc(name, rb.name), pos: pos || {} }));
        await refreshList(); await open(r.id, null, true);
        return { id: r.id };
      } catch (x) { return { error: String((x && x.message) || x) }; }
    },
    // dry run: { syntax, motion:[{ name, line, msg }], note }
    async check(id) {
      if (!ui.docs.has(id) && !(await open(id, null, true))) return { error: 'The program could not be opened.' };
      const d = ui.docs.get(id), s = st();
      await refreshList(); syntax(d); d.motion = []; d.others = []; mapErrors(d);
      if (d === cur()) { paint(); renderProblems(); caretInfo(); }
      const L = problemsOf(d);
      if (L.length) return { syntax: L, motion: [], note: 'The motions are checked when the text has no errors.' };
      if (!s.online || s.robotId !== d.robotId) return { syntax: [], motion: [], note: s.online ? 'Motions not checked: the simulator has another robot.' : 'Motions not checked: the simulator is not connected.' };
      const e = await hostCheck(d);
      return e ? { error: e.error } : { syntax: [], motion: d.motion.concat(d.others).map(p => ({ name: progName(p.progId), line: p.line, msg: p.msg })), note: '' };
    },
    async run(id) {
      if (ui.id !== id && !(await open(id, null, true))) return 'The program could not be opened.';
      const r = await start('run');
      return r.error || null;
    },
    async stop() { const w = why('stop'); if (w) return w; const r = await call('stop'); tick(); return r.ok ? null : r.error; },
    // tool point of a position [mm] without asking the simulator, or null
    xyz: (robotId, q) => tcp(robotId, q),
    config: (robotId, q) => configName(robotId, q),
    async insert(text) {
      const d = cur();
      if (!d) { App.toast('Open a program first.', 'info'); return; }
      if (!(await mayEdit(d.id)) || d !== cur()) return;
      insertLine(d, norm(text).replace(/\n+$/, ''));
      App.toast('Inserted at the cursor.', 'ok', 2000);
    },
  };
  function openAssistant() {
    const el = $e('p-assistant');
    if (!ui.asst) {
      if (!App.Assistant || !App.Assistant.build) { setHtml(el, '<div class="ed-ph">Assistant</div><div class="ed-none">The assistant is not available.</div>'); return; }
      ui.asst = true; App.Assistant.build(el, bridge);
    }
    App.Assistant.show();
    checkModel(true);
  }
  function focus() { if (!ui.root) return; if (cur()) ta.focus({ preventScroll: true }); else ui.root.focus({ preventScroll: true }); }

  App.Editor = { build, open: (id, at) => open(id, at), focus, flush, unsaved, current: () => ui.id };
})();
