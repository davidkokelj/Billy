// Programming environment: program library, text editor for the robot language, search, positions, teaching, running.
// Runs docked in the simulator (host = App.ProgHost) and in its own window (host = App.Link.connect()).
'use strict';
(function () {
  const { esc } = App, PR = App.Program, ls = App.Store.ls;
  const LH = 20, PAD = 6, PADX = 8, OVER = 25;          // line height, paddings [px] (same values in editor.css), lines drawn beyond the view
  const SAVE_MS = 800, NARROW = 560, MAX_UNDO = 1000;
  const OFF = { online: false, robotId: null, robotName: '', programId: null, state: 'idle', active: false, line: -1, msg: '', simRunning: false, estop: false, replay: false };
  const NOT_CONNECTED = 'Simulator not connected. Open a simulation in ArmCtrl.';
  const KEYWORD = /^\s*(?:(?:MOV[JLC]|TIMER|JUMP|NOP|END)\b|\*)/i, COMMENT = /^\s*'/;

  const svg = p => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const IC = {
    files: svg('<path d="M8 3.5H15L19 7.5V17H8ZM15 3.5V7.5H19M8 7H5V20.5H16V17"/>'),
    search: svg('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15L20.5 20.5"/>'),
    undo: svg('<path d="M8.5 5L4.5 9L8.5 13M4.5 9H14A5 5 0 0 1 14 19H9"/>'),
    redo: svg('<path d="M15.5 5L19.5 9L15.5 13M19.5 9H10A5 5 0 0 0 10 19H15"/>'),
    runfrom: svg('<path d="M4 5H11M4 10H8M4 15H8M4 20H11"/><path d="M12 7.5L20.5 12.5L12 17.5Z" fill="currentColor"/>'),
    up: svg('<path d="M6 14.5L12 8.5L18 14.5"/>'), down: svg('<path d="M6 9.5L12 15.5L18 9.5"/>'), right: svg('<path d="M9.5 6L15.5 12L9.5 18"/>'),
  };

  const HELP = {
    MOVJ: ['MOVJ P001 VJ=25.00', 'Joint motion, the fastest way to a position. VJ: 0.01–100 % of the axis speed.'],
    MOVL: ['MOVL P001 V=150.0', 'Straight line of the tool point. V: 0.1–2000 mm/s.'],
    MOVC: ['MOVC P001 V=120.0', 'Circular arc. Needs 3, 5, 7 … MOVC lines in a row: start, middle, end.'],
    TIMER: ['TIMER T=0.50', 'Waits. T: 0.01–600 s.'],
    JUMP: ['JUMP *LABEL', 'Continues at the label.'],
    LABEL: ['*LABEL', 'Jump target. Up to 12 characters: A–Z, 0–9 and _.'],
    NOP: ['NOP', 'Does nothing.'],
    END: ['END', 'End of the program.'],
    COMMENT: ["' text", 'Comment. The robot ignores this line.'],
  };

  const ui = {
    root: null, host: null, standalone: false, docs: new Map(), id: null, list: [], defs: new Map(), listErr: '', triedDefs: false,
    side: 'explorer', sideW: 230, narrow: false, open: new Set(), shut: new Set(), posOpen: null, prob: false, robotKey: '',
    s: OFF, skey: '', rows: new Map(), cw: 0, before: null, comp: null, userScroll: 0, shown: false,
    autoId: null, ready: Promise.resolve(), isReady: false, busy: false, opening: 0,
    speed: { MOVJ: '25.00', MOVL: '100.0', MOVC: '100.0' }, kind: 'MOVJ',
    f: { open: false, rep: false, cs: false, word: false, hits: [], by: new Map() },
    q: { cs: false, word: false, seq: 0 }, pop: null, pal: null, model: { key: '', bad: false },
  };
  let ta, sheet, layer, gutter, scroll;
  const $e = id => ui.root.querySelector('#ed-' + id);
  const cur = () => (ui.id ? ui.docs.get(ui.id) || null : null);
  const st = () => (ui.host && ui.host.status()) || OFF;
  const eng = () => App.Auth.isEng();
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
      base: { src, pos: r.pos, modifiedAt: r.modifiedAt }, undo: [], redo: [], sel: [0, 0], top: 0, left: 0, syntax: [], motion: [], errs: new Map(),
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
      if (COMMENT.test(t)) return;
      const m = /\bP\d{3}\b/i.exec(t);
      if (m) { const n = m[0].toUpperCase(); if (!u.has(n)) u.set(n, []); u.get(n).push(i); }
    });
    return (d.used = u);
  }
  function syntax(d) {
    clearTimeout(d.ptimer); d.ptimer = 0;
    d.syntax = PR.parse(d.src, d.pos).errors;
    mapErrors(d);
  }
  function mapErrors(d) {
    d.errs = new Map();
    d.syntax.concat(d.motion).forEach(p => { if (!d.errs.has(p.line)) d.errs.set(p.line, []); d.errs.get(p.line).push(p.msg); });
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
    if (join && e.kind === 'ins' && !e.del && !e.ins.includes('\n') && e.from === u.from + u.ins.length) { u.ins += e.ins; u.after = e.after; u.at = now; return; }
    if (join && e.kind === 'del' && !e.ins && !u.ins && e.from + e.del.length === u.from) { u.del = e.del + u.del; u.from = e.from; u.after = e.after; u.at = now; return; }
    if (join && e.kind === 'del' && !e.ins && !u.ins && e.from === u.from) { u.del += e.del; u.after = e.after; u.at = now; return; }
    e.at = now; d.undo.push(e);
    if (d.undo.length > MAX_UNDO) d.undo.shift();
  }
  function shiftSnip(d, from, del, ins) {
    const s = d.snip;
    if (!s) return;
    const end = from + del, dl = ins - del, c = s.stops[s.i];
    if (from < c[0] || end > c[1]) { d.snip = null; return; }
    s.stops.forEach((x, j) => { if (j === s.i) x[1] += dl; else if (x[0] >= end) { x[0] += dl; x[1] += dl; } });
  }
  function apply(d, from, del, ins, sel, pos, native) {
    d.src = d.src.slice(0, from) + ins + d.src.slice(from + del);
    if (pos) d.pos = pos;
    d.sel = sel.slice();
    if (d.motion.length) { d.motion = []; mapErrors(d); }
    shiftSnip(d, from, del, ins.length);
    derive(d);
    if (d === cur()) {
      if (!native) {
        if (del || ins) ta.setRangeText(ins, from, from + del);
        if (ta.value !== d.src) ta.value = d.src;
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
    const after = o.sel || [x.from + x.ins.length, x.from + x.ins.length];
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
  const running = id => { const s = st(); return !!(s.online && s.active && s.programId === id); };
  const canEdit = d => !!d && eng() && !running(d.id);
  async function mayEdit(id) {
    if (!(await App.Auth.requireEng())) return false;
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
  const upper = t => (KEYWORD.test(t) ? t.replace(/[a-z]+/g, x => x.toUpperCase()) : t);
  function save(d, explicit) {
    clearTimeout(d.timer); d.timer = 0;
    if (explicit && canEdit(d) && !ui.comp) {
      const t = d.lines.map(upper).join('\n');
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
      if (ui.narrow && ui.side && ui.side !== 'positions') setSide(null);
      if (!quiet) focus();
      return true;
    } catch (e) { console.error(e); App.toast('The program could not be opened: ' + ((e && e.message) || e), 'error', 6000); return false; } finally { ui.opening--; }
  }
  function activate(id) {
    const old = cur();
    if (old) old.snip = null;
    if (ui.comp) compositionEnd();
    closePop();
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
  const TOK = /(\*\w*)|\b(MOVJ|MOVL|MOVC)\b|\b(TIMER|JUMP|NOP|END)\b|\b(P\d{3})\b|\b(VJ|V|T)(?==)|(\d+(?:\.\d+)?)/gi;
  const TCLS = ['', 'l', 'k', 'w', 'p', 'a', 'n'];
  function hl(t) {
    if (COMMENT.test(t)) return `<span class="ed-c">${esc(t)}</span>`;
    let out = '', at = 0;
    for (const m of t.matchAll(TOK)) {
      let g = 1; while (g < 6 && m[g] === undefined) g++;
      out += esc(t.slice(at, m.index)) + `<span class="ed-${TCLS[g]}">${esc(m[0])}</span>`;
      at = m.index + m[0].length;
    }
    return out + esc(t.slice(at));
  }
  function lineHtml(t, hits, bad) {
    let h = '';
    if (hits) {
      let x = 0; h = '<div class="ed-mk">';
      hits.forEach(k => { h += esc(t.slice(x, k.from)) + `<mark${k.cur ? ' class="cur"' : ''}>${esc(t.slice(k.from, k.to))}</mark>`; x = k.to; });
      h += '</div>';
    }
    if (!bad) return `${h}<div class="ed-tx">${hl(t)}</div>`;
    const n = /^\s*/.exec(t)[0].length;
    return `${h}<div class="ed-tx">${esc(t.slice(0, n))}<span class="ed-sq">${hl(t.slice(n))}</span></div>`;
  }
  // kind 1 = the robot is at this line, 2 = next start line
  function markOf(d) {
    const s = ui.s;
    if (!s.online || s.programId !== d.id || !(s.line >= 0) || (!s.active && s.state === 'end')) return { line: -1, kind: 0 };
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
      const t = d.lines[i], errs = d.errs.get(i), hits = ui.f.open ? ui.f.by.get(i) : null;
      const key = (errs ? '1' : '0') + (hits ? hits.map(h => `${h.from}-${h.to}${h.cur ? '!' : ''}`).join() : '') + '|' + t;
      if (r.key !== key) { r.key = key; r.ln.innerHTML = lineHtml(t, hits, !!errs); }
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
      const m = COMMENT.test(t) ? ['', 'COMMENT'] : /^\s*\*/.test(t) ? ['', 'LABEL'] : /^\s*([A-Za-z]+)/.exec(t), k = m ? m[1].toUpperCase() : '';
      const x = Object.prototype.hasOwnProperty.call(HELP, k) ? HELP[k] : null;
      h = x ? `<code>${esc(x[0])}</code><span>${esc(x[1])}</span>` : '<span>Type an instruction. Ctrl+Space shows all of them.</span>';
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
    paint(); caretInfo();
  }

  // ---------- input ----------
  function onInput(e) {
    const d = cur();
    if (!d) return;
    const sel = [ta.selectionStart, ta.selectionEnd], before = ui.before || d.sel, type = e.inputType || '';
    ui.before = null;
    if (!canEdit(d) && !ui.comp) { ta.value = d.src; ta.setSelectionRange(d.sel[0], d.sel[1]); refuse(); return; }
    const typed = type === 'insertText', del = type.startsWith('delete') && type !== 'deleteByCut' && type !== 'deleteByDrag';
    change(d, ta.value, { native: true, hint: Math.min(before[0], sel[0]), before: before.slice(), sel, kind: typed ? 'ins' : del ? 'del' : null, record: !ui.comp });
    if (ui.comp) return;
    if (typed) suggest('type'); else if (del && ui.pop && !ui.pop.soft) suggest('type'); else closePop();
  }
  // an IME composition becomes one undo entry
  function compositionEnd() {
    const c = ui.comp, d = cur();
    ui.comp = null;
    if (!c || !d || c.id !== d.id) return;
    const sel = [ta.selectionStart, ta.selectionEnd];
    if (ta.value !== d.src) change(d, ta.value, { native: true, sel, record: false });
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
    change(d, d.src.slice(0, s) + upper(left) + '\n' + ind + d.src.slice(b), { sel: [at, at] });
    reveal(d, lineAt(d, at));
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
  function labels(d) {
    const out = [];
    d.lines.forEach(t => { const m = /^\s*\*([A-Z0-9_]{1,12})\s*$/i.exec(t); if (m && !out.includes(m[1].toUpperCase())) out.push(m[1].toUpperCase()); });
    return out;
  }
  function instructions(d) {
    const p = Object.keys(d.pos).sort()[0] || 'P001', v = ui.speed;
    return [
      { label: 'MOVJ', det: 'joint motion', parts: ['MOVJ ', { p }, ' VJ=', { p: v.MOVJ }] },
      { label: 'MOVL', det: 'straight line', parts: ['MOVL ', { p }, ' V=', { p: v.MOVL }] },
      { label: 'MOVC', det: 'arc point', parts: ['MOVC ', { p }, ' V=', { p: v.MOVC }] },
      { label: 'MOVC arc', det: 'start, middle, end', parts: ['MOVC ', { p }, ` V=${v.MOVC}\nMOVC `, { p }, ` V=${v.MOVC}\nMOVC `, { p }, ' V=', { p: v.MOVC }] },
      { label: 'TIMER', det: 'wait [s]', parts: ['TIMER T=', { p: '0.50' }] },
      { label: 'JUMP', det: 'go to a label', parts: ['JUMP *', { p: labels(d)[0] || 'LABEL1' }] },
      { label: 'LABEL', det: 'jump target', parts: ['*', { p: 'LABEL1' }] },
      { label: 'NOP', det: 'does nothing', parts: ['NOP'] },
      { label: 'END', det: 'end of program', parts: ['END'] },
    ];
  }
  // how: 'type' while typing, 'force' on Ctrl+Space, 'soft' for a snippet placeholder (Tab goes on instead of accepting)
  function suggest(how) {
    const d = cur();
    if (!d || !canEdit(d) || ui.comp) { closePop(); return; }
    const a = ta.selectionStart, b = ta.selectionEnd, soft = how === 'soft';
    if (a !== b && !soft) { closePop(); return; }
    const li = lineAt(d, a), left = d.src.slice(d.starts[li], a), rest = d.src.slice(b, lineEnd(d, lineAt(d, b))), tail = /^\w*/.exec(rest)[0];
    let m, items = [], part = '';
    if ((m = /^\s*([A-Za-z]*)$/.exec(left)) && (m[1] || how === 'force') && !rest.trim()) {
      part = m[1].toUpperCase();
      items = instructions(d).filter(x => x.label.startsWith(part));
    } else if ((m = /^\s*JUMP\s+\*?(\w*)$/i.exec(left))) {
      part = m[1].toUpperCase();
      const star = /\*\w*$/.test(left) ? '' : '*';
      items = labels(d).filter(x => x.startsWith(part)).map(x => ({ label: '*' + x, det: 'label', text: star + x, plain: x }));
    } else if ((m = /^\s*MOV[JLC]\s+(P?\d*)$/i.exec(left))) {
      part = m[1].toUpperCase();
      items = Object.keys(d.pos).sort().filter(x => (/^\d/.test(part) ? x.slice(1).includes(part) : x.startsWith(part))).slice(0, 200)
        .map(x => ({ label: x, det: xyzText(d, x), text: x, plain: x }));
    }
    if (!items.length || (how === 'type' && items.length === 1 && (items[0].plain || items[0].label) === part)) { closePop(); return; }
    const keep = soft ? items.findIndex(x => x.plain === d.src.slice(a, b)) : 0;
    ui.pop = { items, i: Math.max(0, keep), from: a - part.length, to: soft ? b : b + tail.length, at: a, soft, li };
    const p = $e('pop');
    p.innerHTML = items.map((x, i) => `<div class="ed-pi" data-i="${i}" role="option"><b>${esc(x.label)}</b><span>${esc(x.det)}</span></div>`).join('');
    p.hidden = false; paintPop(); placePop();
  }
  function paintPop() {
    App.$$('.ed-pi', $e('pop')).forEach((n, i) => { const on = i === ui.pop.i; n.classList.toggle('on', on); if (on) n.scrollIntoView({ block: 'nearest' }); });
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
  function accept(i) {
    const d = cur(), p = ui.pop, it = p && p.items[i];
    closePop();
    if (!it || !d || !canEdit(d)) return;
    const head = d.src.slice(0, p.from), tail = d.src.slice(p.to);
    if (!it.parts) {
      const at = p.from + it.text.length;
      change(d, head + it.text + tail, { sel: [at, at], hint: p.from });
      if (d.snip) nextStop(1); else { setSel(d, at, at); reveal(d, lineAt(d, at)); paint(); caretInfo(); }
      return;
    }
    let t = ''; const stops = [];
    it.parts.forEach(x => { if (typeof x === 'string') t += x; else { stops.push([p.from + t.length, p.from + t.length + x.p.length]); t += x.p; } });
    const end = p.from + t.length;
    d.snip = null;
    change(d, head + t + tail, { sel: stops[0] || [end, end] });
    setSel(d, end, end); reveal(d, lineAt(d, end));
    if (stops.length) { d.snip = { stops, i: 0 }; atStop(d); } else { paint(); caretInfo(); }
  }
  function atStop(d) {
    const c = d.snip.stops[d.snip.i], left = d.src.slice(d.starts[lineAt(d, c[0])], c[0]);
    setSel(d, c[0], c[1]); reveal(d, lineAt(d, c[0])); paint(); caretInfo();
    if (/^\s*(JUMP\s+\*|MOV[JLC]\s+)$/i.test(left)) suggest('soft'); else closePop();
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
    const c = xyzCache.get(q);
    if (c && c.rb === rb) return c.p;
    const p = App.Kin.tcp(rb, q.map(x => x * App.D)).p.map(x => x * 1000);
    xyzCache.set(q, { rb, p });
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
  // a separate window does not know changed link lengths: compare the tool point with the simulator
  async function checkModel() {
    const s = st(), d = cur();
    if (!ui.standalone || !s.online || !d || d.robotId !== s.robotId || ui.side !== 'positions' || ui.model.key === s.robotId) return;
    ui.model = { key: s.robotId, bad: false };
    const r = await call('pose');
    if (!r.ok || !Array.isArray(r.xyz) || !Array.isArray(r.q)) { ui.model.key = ''; return; }
    const p = tcp(s.robotId, r.q);
    ui.model.bad = !!p && Math.hypot(p[0] - r.xyz[0], p[1] - r.xyz[1], p[2] - r.xyz[2]) > 5;
    renderPositions();
  }
  function renderPositions() {
    if (!ui.root || ui.side !== 'positions') return;
    const d = cur(), el = $e('posl');
    if (!d) { setHtml(el, '<div class="ed-none">Open a program to see its positions.</div>'); return; }
    const names = Object.keys(d.pos).sort(), used = uses(d);
    if (!names.length) { setHtml(el, '<div class="ed-none">No positions yet. Move the robot, then use "Teach position".</div>'); return; }
    const wGo = why('goto'), wT = why('touch'), wE = running(d.id) ? 'Stop the program to edit' : null;
    const btn = (a, n, label, w) => `<button class="sm" data-act="${a}" data-p="${n}"${w ? ` disabled title="${esc(w)}"` : ''}>${label}</button>`;
    const rows = names.map(n => {
      const q = d.pos[n], p = tcp(d.robotId, q), on = ui.posOpen === n, u = used.get(n) || [];
      let h = `<tr class="ed-pr${on ? ' sel' : ''}" data-act="pos" data-p="${n}" tabindex="0"><td><b>${n}</b></td>${[0, 1, 2].map(i => `<td class="n">${p ? p[i].toFixed(1) : '–'}</td>`).join('')}</tr>`;
      if (on) {
        h += `<tr class="ed-pd"><td colspan="4"><div class="ed-jo">${q.map((x, i) => `<span><i>J${i + 1}</i>${x.toFixed(2)}°</span>`).join('')}</div>`
          + `<div class="ed-us">${u.length ? `Used in ${u.length === 1 ? 'line' : 'lines'} ${u.slice(0, 40).map(l => `<a role="button" tabindex="0" data-act="line" data-line="${l}">${l + 1}</a>`).join(', ')}${u.length > 40 ? ' …' : ''}` : 'Not used in the program'}</div>`
          + `<div class="ed-pb">${btn('goto', n, 'Go to', wGo)}${btn('touch', n, 'Touch up', wT)}${btn('posren', n, 'Rename', wE)}${btn('posdel', n, 'Delete', wE)}</div></td></tr>`;
      }
      return h;
    }).join('');
    const note = !robotModel(d.robotId) ? 'X, Y, Z are not shown: the robot model is not on this computer.'
      : ui.model.bad && st().robotId === d.robotId ? 'The link lengths were changed in the simulator. X, Y, Z here are for the original lengths.' : '';
    setHtml(el, `${note ? `<div class="ed-note">${note}</div>` : ''}<table><thead><tr><th>Name</th><th class="n">X mm</th><th class="n">Y mm</th><th class="n">Z mm</th></tr></thead><tbody>${rows}</tbody></table>`);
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
        if (s.active && s.programId !== d.id) return 'Another program is running. Stop it first.';
        if (s.active && id === 'runfrom') return 'Stop the program first';
        if (s.active && s.state === 'run' && s.simRunning) return 'The program is already running';
        return s.estop ? 'Release the E-STOP first' : null;
      }
      case 'hold': return !s.online ? NOT_CONNECTED : s.state === 'run' ? null : 'No program is running';
      case 'stop': return !s.online ? NOT_CONNECTED : s.active ? null : 'No program is running';
      case 'teach': case 'touch': case 'touchcur': return locked() || robot() || (s.replay ? 'Close the replay in the simulator first' : null);
      case 'goto': return robot() || (s.active ? 'A program is running. Stop it first.' : s.estop ? 'Release the E-STOP first' : null);
      case 'dup': case 'export': case 'check': case 'goline': case 'find': case 'replace': case 'close': return d ? null : none;
      case 'ren': case 'del': case 'comment': return locked();
      case 'nextprob': return !d ? none : d.errs.size ? null : 'There are no problems';
      default: return null;
    }
  }
  function showErrors(d) {
    setProblems(true);
    const e = d.syntax[0] || d.motion[0];
    if (e) { gotoLine(e.line); App.toast(`Line ${e.line + 1}: ${e.msg}`, 'error', 6000); }
  }
  async function run(id) {
    const d = cur(), w = why(id);
    if (w) { App.toast(w, 'warn'); return; }
    if (ui.busy) return;
    ui.busy = true;
    try {
      const resume = st().active, line = lineAt(d, caretOff());
      if (!resume) {
        if (!(await save(d, true))) { App.toast(`${d.name} is not saved, so it was not started.`, 'error'); refuse(); return; }
        syntax(d);
        if (d === cur()) { paint(); renderProblems(); }
        if (d.syntax.length) { if (d === cur()) showErrors(d); return; }
      }
      ui.userScroll = 0;
      const r = await call('run', { id: d.id, step: id === 'step', line: id === 'runfrom' ? line : null });
      if (!r.ok) App.toast(r.error, 'error', 6000);
    } finally { ui.busy = false; tick(); }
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
    d.motion = []; syntax(d); paint(); renderProblems(); caretInfo();
    if (d.syntax.length) { showErrors(d); return; }
    const s = st(), w = !s.online ? 'Open a simulation to check the motions too.' : s.robotId !== d.robotId ? 'The motions were not checked: the simulator has another robot.' : null;
    if (w) { App.toast('The text has no errors. ' + w, 'info', 6000); return; }
    const src = d.src, pos = d.pos, r = await call('check', { src, pos });
    if (!r.ok) { App.toast(r.error, 'error', 6000); return; }
    if (d.closed) return;
    if (d.src !== src || d.pos !== pos) { App.toast('The program was changed during the check. Check it again.', 'info'); return; }
    d.motion = (r.problems || []).map(p => ({ line: p.line, msg: p.msg, motion: true }));
    mapErrors(d);
    if (d !== cur()) return;
    paint(); renderProblems(); caretInfo();
    if (d.motion.length) showErrors(d); else App.toast('No problems found. All positions can be reached without collision.', 'ok');
  }

  // ---------- teaching ----------
  function insertLine(d, text, pos) {
    let li = lineAt(d, caretOff()), del = 0;
    const t = d.lines[li].trim();
    let e = d.lines.length - 1; while (e >= 0 && !d.lines[e].trim()) e--;
    const last = e >= 0 && /^END$/i.test(d.lines[e].trim()) ? e : -1;
    if (last >= 0 && li >= last) li = last;             // on or below the final END: insert before it
    else if (!t) del = 1; else li++;
    const L = d.lines.slice(); L.splice(li, del, text);
    let at = text.length; for (let i = 0; i < li; i++) at += L[i].length + 1;
    d.snip = null; closePop();
    change(d, L.join('\n'), { sel: [at, at], pos });
    reveal(d, li);
  }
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
  async function touchUp(n) {
    const d = cur(), w = why('touch');
    if (w) { App.toast(w, 'warn'); return; }
    if (!n) {
      const t = d.lines[lineAt(d, caretOff())], m = COMMENT.test(t) ? null : /\bP\d{3}\b/i.exec(t);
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
    change(d, d.lines.map(t => (COMMENT.test(t) ? t : t.replace(re, to))).join('\n'), { pos: p, sel: d.sel.slice() });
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
  async function newProgram() {
    if (!(await mayEdit())) return;
    const s = st(), online = s.online && s.robotId, now = robotNow(), L = online ? null : robots();
    const rid = online ? s.robotId : L.some(r => r.id === now.id) ? now.id : L[0].id;
    const a = await askName('New program', 'Create', await App.Programs.uniqueName('PROGRAM', rid), rid, null, L);
    if (!a) return;
    const name = online ? s.robotName || s.robotId : (L.find(r => r.id === a.robotId) || { name: a.robotId }).name;
    const clean = String(name).replace(/[\r\n]+/g, ' ');
    const r = App.Programs.create({ name: a.name, robotId: a.robotId, robotName: clean, src: `' ${a.name}\n' Robot: ${clean}\nNOP\nEND\n`, pos: {} });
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
    try { ui.list = await App.Programs.list(); ui.listErr = ''; } catch (e) { ui.listErr = String((e && e.message) || e); }
    if (!ui.triedDefs && ui.isReady && ui.list.some(r => !isLib(r.robotId) && !ui.defs.has(r.robotId))) { ui.triedDefs = true; loadDefs().catch(e => console.error(e)); }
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
  function setSide(v) {
    ui.side = v;
    $e('side').hidden = !v; $e('split').hidden = !v || ui.narrow;
    $e('side').style.width = ui.sideW + 'px';
    ['explorer', 'search', 'positions'].forEach(k => { $e('p-' + k).hidden = k !== v; });
    App.$$('.ed-act button', ui.root).forEach(b => { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-pressed', String(b.dataset.v === v)); });
    if (!ui.narrow) ls.set('ed.side', { v, w: ui.sideW });
    if (v === 'explorer') renderExplorer(); else if (v === 'positions') { renderPositions(); checkModel(); } else if (v === 'search') search();
  }
  function setProblems(on) { ui.prob = on; renderProblems(); }
  function renderProblems() {
    const d = cur(), L = d ? d.syntax.concat(d.motion).sort((a, b) => a.line - b.line) : [], b = $e('sProb');
    setHtml(b, `${App.icon(L.length ? 'alarm' : 'check')}<span>${L.length ? plural(L.length, 'problem') : 'No problems'}</span>`);
    b.classList.toggle('bad', !!L.length); b.hidden = !d;
    $e('prob').hidden = !ui.prob || !d;
    if (!ui.prob || !d) return;
    setHtml($e('probl'), L.length ? L.slice(0, 200).map(p => `<button data-act="line" data-line="${p.line}"><i>Line ${p.line + 1}</i><em>${p.motion ? 'Motion' : 'Syntax'}</em><span>${esc(p.msg)}</span></button>`).join('')
      : '<div class="ed-none">No problems. Use Check to test the motions too.</div>');
  }
  function renderTabs() {
    setHtml($e('tabs'), [...ui.docs.values()].map(d => `<div class="ed-tab${d.id === ui.id ? ' on' : ''}" data-act="tab" data-id="${esc(d.id)}" role="tab" tabindex="0" aria-selected="${d.id === ui.id}" title="${esc(d.name)} – ${esc(d.robotName)}"><span>${esc(d.name)}</span>${dirty(d) || d.gone ? '<i class="ed-dot" title="Not saved yet"></i>' : ''}<button data-act="close" data-id="${esc(d.id)}" title="Close" aria-label="Close ${esc(d.name)}">${App.icon('close')}</button></div>`).join(''));
    $e('tabs').hidden = !ui.docs.size;
  }
  function renderBar() {
    const d = cur(), b = $e('bar'), s = st(); let h = '', c = '';
    if (d) {
      if (d.clash) { c = 'warn'; h = '<span>This program was also changed in another window. Which version do you want to keep?</span><button class="sm" data-act="mine">Keep this version</button><button class="sm" data-act="theirs">Load the other version</button>'; }
      else if (d.gone) { c = 'warn'; h = '<span>This program was deleted in another window.</span><button class="sm" data-act="restore">Save it again</button><button class="sm" data-act="dropgone">Close it</button>'; }
      else if (running(d.id)) { c = 'info'; h = '<span>The program is running. Stop the program to edit.</span>'; }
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
    const o = s.online && s.active && (!d || s.programId !== d.id) ? ui.list.find(r => r.id === s.programId) : null;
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

  // follows the simulator: line, state, connection
  function tick() {
    if (!ui.root || !ui.root.clientWidth) return;
    const s = st();
    // nothing open yet: show the program of the simulator (once)
    if (ui.isReady && !ui.docs.size && !ui.opening && s.programId && s.programId !== ui.autoId && ui.list.some(r => r.id === s.programId)) {
      ui.autoId = s.programId;
      open(s.programId, null, true);
    }
    const k = JSON.stringify(s);
    if (k === ui.skey) return;
    ui.s = s; ui.skey = k;
    paint();
    const rest = JSON.stringify(Object.assign({}, s, { line: 0 }));
    if (rest !== ui.robotKey) { ui.robotKey = rest; if (!s.online) ui.model.key = ''; refresh(); renderPositions(); checkModel(); }
    const d = cur();
    if (d && s.active && s.state === 'run' && s.programId === d.id && s.line >= 0 && Date.now() - ui.userScroll > 3000) {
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
    ['run', 'Run program', 'F9'], ['runfrom', 'Run from the cursor', 'Shift+F9'], ['step', 'Run one step', 'F10'], ['hold', 'Hold program', ''], ['stop', 'Stop program', 'Shift+F5'], ['check', 'Check program', ''],
    ['teach', 'Teach position', ''], ['touchcur', 'Touch up the position under the cursor', ''],
    ['explorer', 'Show programs', 'Ctrl+Shift+E'], ['positions', 'Show positions', ''], ['problems', 'Show or hide problems', 'Ctrl+Shift+M'], ['sidebar', 'Show or hide the side bar', 'Ctrl+B'],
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
      case 'open': return open(ds.id);
      case 'group': {
        const now = robotNow().id, set = ds.id === now || !now ? ui.shut : ui.open;
        if (set.has(ds.id)) set.delete(ds.id); else set.add(ds.id);
        return renderExplorer();
      }
      case 'tab': if (ds.id !== ui.id) activate(ds.id); return focus();
      case 'close': return x ? closeTab(x) : null;
      case 'hit': return open(ds.id, { line: +ds.line, from: +ds.from, to: +ds.to });
      case 'side': return setSide(ui.side === ds.v ? null : ds.v);
      case 'explorer': case 'positions': return setSide(id);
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
      case 'login': return App.Auth.requireEng().then(ok => { if (ok) focus(); });
      case 'mine': return d && d.clash ? keepMine(d) : null;
      case 'theirs': if (d && d.clash) { adopt(d, d.clash); refresh(); } return null;
      case 'restore': if (d) { d.restore = true; return save(d); } return null;
      case 'dropgone': return d ? drop(d) : null;
      default: return null;
    }
  }

  // ==================== keyboard ====================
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
    if (t === ta && ui.pop) {
      const p = ui.pop, n = p.items.length;
      if ((k === 'ArrowDown' || k === 'ArrowUp') && !alt && !ctrl && !sh) { done(); p.i = (p.i + (k === 'ArrowDown' ? 1 : -1) + n) % n; p.soft = false; paintPop(); return; }
      if ((k === 'Enter' || (k === 'Tab' && !sh)) && !p.soft && !ctrl && !alt) { done(); accept(p.i); return; }
      if (k === 'Escape') { done(); closePop(); return; }
    }
    if (ctrl) {
      const field = t !== ta && (t.tagName === 'INPUT' || t.tagName === 'SELECT');
      if (l === 's') { go('save'); return; }
      if (l === 'n' && !sh) { go('new'); return; }
      if (l === 'p') { done(); openPal(sh ? '>' : ''); return; }
      if (l === 'o' && !sh) { go('quick'); return; }
      if (l === 'f') { go(sh ? 'searchall' : 'find'); return; }
      if (l === 'h' && !sh) { go('replace'); return; }
      if (l === 'g' && !sh) { go('goline'); return; }
      if (l === 'e' && sh) { go('explorer'); return; }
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
      const row = t.dataset && t.dataset.act === 'open' ? t : null;
      if (k === 'F2') { go('ren', row); return; }
      if (k === 'Delete' && row) { go('del', row); return; }
    }
    if (t === $e('fq') || t === $e('fr')) {
      if (k === 'Enter') { done(); if (t === $e('fr') && !sh) replaceOne(); else findNext(sh ? -1 : 1); return; }
      if (k === 'Escape') { done(); closeFind(); return; }
    }
    if (t === $e('sq') && k === 'Enter') { done(); search(); return; }
    // rows, tabs and links that are not buttons
    if ((k === 'Enter' || k === ' ') && t.dataset && t.dataset.act && t.tagName !== 'BUTTON') { go(t.dataset.act, t); return; }
    const box = (k === 'ArrowDown' || k === 'ArrowUp') && !ctrl && !alt && t.closest ? t.closest('.ed-list') : null;
    if (box) {
      const L = App.$$('button, tr[tabindex]', box).filter(x => !x.disabled), n = L[L.indexOf(t) + (k === 'ArrowDown' ? 1 : -1)];
      if (n) { done(); n.focus(); }
      return;
    }
    if (t !== ta) { if (k === 'Escape' && ui.f.open && t !== document.body) { done(); closeFind(); } return; }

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
    const t = (id, icon, title, label, cls) => `<button data-act="${id}" class="${cls || ''}" data-t="${title}"${key(id)} aria-label="${title}">${icon}${label ? `<span>${label}</span>` : ''}</button>`;
    const side = (v, icon, title) => `<button data-act="side" data-v="${v}" title="${title}" aria-label="${title}">${icon}</button>`;
    const inp = (id, ph) => `<input class="ed-in" id="ed-${id}" type="text" placeholder="${ph}" aria-label="${ph}" autocomplete="off" spellcheck="false">`;
    const tog = (id, txt, title) => `<button class="ed-tg" data-act="${id}" title="${title}" aria-label="${title}" aria-pressed="false">${txt}</button>`;
    el.classList.add('ed-root'); el.tabIndex = -1;
    el.innerHTML = `
      <div class="ed-tb" role="toolbar" aria-label="Program">
        <div class="ed-grp">${t('save', App.icon('save'), 'Save')}${t('undo', IC.undo, 'Undo')}${t('redo', IC.redo, 'Redo')}</div>
        <div class="ed-grp">${t('run', App.icon('play'), 'Run program', 'Run', 'ed-run')}${t('runfrom', IC.runfrom, 'Run from the cursor')}${t('step', App.icon('step'), 'Run one step')}${t('hold', App.icon('pause'), 'Hold')}${t('stop', App.icon('stop'), 'Stop')}${t('check', App.icon('check'), 'Check the text and all motions', 'Check')}</div>
        <div class="ed-grp"><select id="ed-kind" aria-label="Motion type" title="Motion type"><option>MOVJ</option><option>MOVL</option><option>MOVC</option></select>
          <div class="in ed-spd" id="ed-spdb"><input id="ed-spd" type="text" inputmode="decimal" aria-label="Speed" title="Speed" autocomplete="off"><span class="u" id="ed-spdu">%</span></div>${t('teach', App.icon('teach'), 'Store the present robot position and insert a motion line', 'Teach position')}</div>
      </div>
      <div class="ed-body">
        <nav class="ed-act" aria-label="Side bar">${side('explorer', IC.files, 'Programs')}${side('search', IC.search, 'Search in all programs')}${side('positions', App.icon('teach'), 'Positions')}</nav>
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
        <span class="spacer"></span><span id="ed-sSta"></span><span id="ed-sSav"></span><span id="ed-sPos"></span>
      </div>
      <div class="ed-pop" id="ed-pop" role="listbox" hidden></div>
      <div class="ed-pal" id="ed-pal" hidden><input class="ed-in" id="ed-palq" type="text" aria-label="Search programs and commands" placeholder="Program name, &gt; command, : line" autocomplete="off" spellcheck="false"><div class="ed-pall" id="ed-pall" role="listbox"></div></div>`;
    ta = $e('ta'); sheet = $e('sheet'); layer = $e('layer'); gutter = $e('gutter'); scroll = $e('scroll');
    ui.narrow = el.clientWidth > 0 && el.clientWidth < NARROW; el.classList.toggle('ed-narrow', ui.narrow);
    wire(el);
    setSide(ui.narrow ? null : saved && (saved.v === null || ['explorer', 'search', 'positions'].includes(saved.v)) ? saved.v : 'explorer');
    paintSpeed(); refresh(); renderProblems();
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
      if (!i || i.classList.contains('off')) return;
      if (ui.pop && $e('pop').contains(i)) accept(+i.dataset.i); else if (ui.pal) runPal(+i.dataset.i);
    });
    el.addEventListener('mousedown', e => {
      if (e.button === 1 && e.target.closest('.ed-tab')) e.preventDefault(); // no auto-scroll
      // these keep the cursor in the text
      if (e.target.closest('.ed-tb button, .ed-pop, .ed-pall, .ed-status button, .ed-bar button, .ed-pb button')) e.preventDefault();
    });
    el.addEventListener('auxclick', e => { const b = e.target.closest('.ed-tab'); if (b && e.button === 1) { e.preventDefault(); act('close', b); } });

    ta.addEventListener('beforeinput', e => {
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); undo(e.inputType === 'historyUndo'); return; }
      ui.before = [ta.selectionStart, ta.selectionEnd];
    });
    ta.addEventListener('input', onInput);
    ta.addEventListener('compositionstart', () => { const d = cur(); closePop(); if (d) ui.comp = { id: d.id, src: d.src, sel: d.sel.slice() }; });
    ta.addEventListener('compositionend', compositionEnd);
    document.addEventListener('selectionchange', () => { if (document.activeElement === ta) caretMoved(); });
    ta.addEventListener('blur', () => { closePop(); const d = cur(); if (d && dirty(d) && !d.clash && !d.gone) save(d); });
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
    let wait = 0; $e('sq').addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(search, 250); });
    $e('fq').addEventListener('input', () => { computeHits(); findNext(1, true); });
    $e('palq').addEventListener('input', paintPal);
    $e('palq').addEventListener('blur', () => closePal(false));

    const sp = $e('split');
    sp.addEventListener('pointerdown', e => {
      e.preventDefault(); sp.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = ui.sideW;
      const mv = ev => { ui.sideW = Math.round(App.clamp(w0 + ev.clientX - x0, 180, Math.max(180, Math.min(460, el.clientWidth - 260)))); $e('side').style.width = ui.sideW + 'px'; };
      const up = () => { sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up); sp.removeEventListener('pointercancel', up); ls.set('ed.side', { v: ui.side, w: ui.sideW }); };
      sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up); sp.addEventListener('pointercancel', up);
    });
    new ResizeObserver(() => {
      const w = el.clientWidth;
      if (!w) return;
      const nr = w < NARROW;
      if (nr !== ui.narrow) { ui.narrow = nr; el.classList.toggle('ed-narrow', nr); setSide(nr ? null : ui.side || 'explorer'); }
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
    App.on('programs', m => {
      later('list', refreshList, 80);
      const d = ui.docs.get(m.id);
      if (d) d.chain = d.chain.then(() => sync(d)).then(() => true).catch(e => { console.error(e); return false; });
      if (ui.side === 'search' && $e('sq').value) later('search', search, 500);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    window.addEventListener('pagehide', () => { flush(); });
  }
  function focus() { if (!ui.root) return; if (cur()) ta.focus({ preventScroll: true }); else ui.root.focus({ preventScroll: true }); }

  App.Editor = { build, open: (id, at) => open(id, at), focus, flush, unsaved, current: () => ui.id };
})();
