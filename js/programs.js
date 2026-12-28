// Robot program library: storage (IndexedDB) shared by all windows, validation, search and program files.
'use strict';
(function () {
  const DB = App.scoped('armctrl-programs'), STORE = 'programs', CHANNEL = App.scoped('armctrl-programs');
  const N = 6, MAX_SRC = 500000;
  const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$/, ID_RE = /^[A-Za-z0-9_.-]{1,100}$/, POS_RE = /^P\d{3}$/;
  const CTRL_RE = /[\u0000-\u001f\u007f]/;

  // ---------- database ----------
  let dbp = null;
  function db() {
    if (!dbp) {
      dbp = new Promise((res, rej) => {
        if (!window.indexedDB) { rej(new Error('This browser does not allow the program to store data.')); return; }
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error || new Error('The program library could not be opened.'));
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
      t.onerror = () => rej(t.error || new Error('The program library reported an error.'));
      t.onabort = () => rej(t.error || new Error('The program library is full or not available.'));
    });
  };

  // ---------- change notification ----------
  const chan = window.BroadcastChannel ? new BroadcastChannel(CHANNEL) : null;
  if (chan) {
    chan.onmessage = e => {
      const m = e.data;
      if (m && typeof m.id === 'string' && (m.kind === 'put' || m.kind === 'remove')) App.emit('programs', { id: m.id, kind: m.kind, remote: true });
    };
  }
  function notify(id, kind) {
    if (chan) chan.postMessage({ id, kind });
    App.emit('programs', { id, kind, remote: false });
  }

  // ---------- helpers ----------
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const text = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max && !CTRL_RE.test(v);
  const isId = v => typeof v === 'string' && ID_RE.test(v) && !(v in {});
  const isDate = v => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));
  const lines = s => String(s).replace(/\r\n?/g, '\n');
  const time = r => Date.parse(r.modifiedAt) || 0;
  function newId() {
    const r = new Uint32Array(2); crypto.getRandomValues(r);
    return 'prg-' + Date.now().toString(36) + '-' + r[0].toString(36) + r[1].toString(36);
  }
  function copyPos(pos) {
    const out = {};
    Object.keys(pos).sort().forEach(k => { out[k] = Array.isArray(pos[k]) ? pos[k].slice() : pos[k]; });
    return out;
  }
  function nameError(s) {
    if (typeof s !== 'string' || !s.trim()) return 'Enter a name.';
    if (s.length > 40) return 'The name can have at most 40 characters.';
    if (!NAME_RE.test(s)) return 'Use letters A–Z, digits, space, _ . and -. The name starts with a letter or digit.';
    return null;
  }
  function validate(o) {
    if (!isObj(o)) return 'This is not a robot program.';
    if (!isId(o.id)) return 'The program id is not valid.';
    const ne = nameError(o.name); if (ne) return 'The program name is not valid. ' + ne;
    if (!isId(o.robotId)) return 'The robot of the program is not known.';
    if (!text(o.robotName, 200)) return 'The robot name is not valid.';
    if (typeof o.src !== 'string') return 'The program text is missing.';
    if (o.src.length > MAX_SRC) return 'The program text is too long.';
    if (!isObj(o.pos)) return 'The program positions are missing.';
    for (const k of Object.keys(o.pos)) {
      if (!POS_RE.test(k)) return `The position name "${k.slice(0, 20)}" is not valid (P000 to P999 are allowed).`;
      const q = o.pos[k];
      if (!Array.isArray(q) || q.length !== N || !q.every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= 36000)) return `Position ${k} must have ${N} axis angles.`;
    }
    if (!isDate(o.createdAt) || !isDate(o.modifiedAt)) return 'The dates of the program are not valid.';
    return null;
  }
  const copy = o => ({ id: o.id, name: o.name, robotId: o.robotId, robotName: o.robotName, src: typeof o.src === 'string' ? lines(o.src) : o.src,
    pos: isObj(o.pos) ? copyPos(o.pos) : o.pos, createdAt: o.createdAt, modifiedAt: o.modifiedAt });

  // ---------- library ----------
  const list = async () => (await tx('readonly', s => s.getAll())).filter(r => !validate(r)).sort((a, b) => time(b) - time(a));
  const get = async id => (await tx('readonly', s => s.get(String(id)))) || null;
  async function put(record) {
    if (!isObj(record)) throw new Error('This is not a robot program.');
    const r = copy(record);
    r.modifiedAt = new Date().toISOString();
    if (!r.createdAt) r.createdAt = r.modifiedAt;
    const e = validate(r);
    if (e) throw new Error(e);
    const d = await db(), low = r.name.toLowerCase();
    // name check and write in one transaction, so that two windows can't store the same name
    await new Promise((res, rej) => {
      const t = d.transaction(STORE, 'readwrite'), s = t.objectStore(STORE), q = s.getAll();
      let dup = false;
      q.onsuccess = () => {
        dup = q.result.some(x => x.id !== r.id && x.robotId === r.robotId && String(x.name).toLowerCase() === low);
        if (dup) t.abort(); else s.put(r);
      };
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error || new Error('The program could not be stored.'));
      t.onabort = () => rej(dup ? new Error(`A program named "${r.name}" already exists for this robot.`) : t.error || new Error('The program library is full or not available.'));
    });
    notify(r.id, 'put');
    return copy(r);
  }
  async function remove(id) {
    await tx('readwrite', s => s.delete(String(id)));
    notify(String(id), 'remove');
  }
  function create({ name, robotId, robotName, src = '', pos = {} }) {
    const now = new Date().toISOString();
    return { id: newId(), name: String(name).trim(), robotId, robotName: String(robotName || robotId || ''), src: lines(src), pos: copyPos(pos || {}), createdAt: now, modifiedAt: now };
  }
  function cleanName(s) {
    const n = String(s == null ? '' : s).replace(/[^A-Za-z0-9 _.-]+/g, '_').replace(/^[^A-Za-z0-9]+/, '').slice(0, 40).trim();
    return n || 'PROGRAM';
  }
  async function uniqueName(base, robotId) {
    const b = cleanName(base), used = new Set((await list()).filter(r => r.robotId === robotId).map(r => r.name.toLowerCase()));
    if (!used.has(b.toLowerCase())) return b;
    const stem = b.replace(/ \d+$/, '').slice(0, 34).trim();
    for (let i = 2; ; i++) if (!used.has(`${stem} ${i}`.toLowerCase())) return `${stem} ${i}`;
  }

  // ---------- search ----------
  function matcher(txt, { caseSensitive = false, word = false } = {}) {
    const p = String(txt).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(word ? `(?<![A-Za-z0-9_])${p}(?![A-Za-z0-9_])` : p, caseSensitive ? 'g' : 'gi');
  }
  async function search(txt, opt = {}) {
    if (!txt) return [];
    const re = matcher(txt, opt), out = [];
    (await list()).forEach(r => {
      if (opt.robotId && r.robotId !== opt.robotId) return;
      const hits = [];
      r.src.split('\n').forEach((t, line) => {
        for (const m of t.matchAll(re)) hits.push({ line, text: t, from: m.index, to: m.index + m[0].length });
      });
      if (hits.length) out.push({ id: r.id, name: r.name, hits });
    });
    return out;
  }

  // ---------- called programs ----------
  const key = n => App.Program.callKey(n);
  const calls = r => App.Program.parse(r.src, r.pos).ins.filter(i => i.op === 'CALL');
  // Everything that a program calls, directly or through others. prog: { name, robotId, src, pos } – it doesn't have to be stored.
  // → { list: records without prog itself, missing: [{ prog: name of the calling program, progId, line, name }], cycle: 'A → B → A' | null }
  async function closure(prog) {
    const out = { list: [], missing: [], cycle: null }, main = calls(prog);
    if (!main.length) return out;
    const all = new Map(), state = new Map();
    (await list()).forEach(r => { if (r.robotId === prog.robotId) all.set(key(r.name), r); });
    all.set(key(prog.name), prog); // the given version counts, not the stored one
    const visit = (p, way) => {
      const path = way.concat(p); state.set(p, 1);
      for (const i of p === prog ? main : calls(p)) {
        const c = all.get(key(i.name));
        if (!c) out.missing.push({ prog: p.name, progId: p.id, line: i.line, name: i.name });
        else if (state.get(c) === 1) out.cycle = out.cycle || path.slice(path.indexOf(c)).concat(c).map(x => x.name).join(' → ');
        else if (!state.has(c)) { out.list.push(c); visit(c, path); }
      }
      state.set(p, 2);
    };
    visit(prog, []);
    return out;
  }
  // programs of the same robot that call the program with this name
  async function callers(name, robotId) {
    const k = key(name);
    return (await list()).filter(r => r.robotId === robotId && key(r.name) !== k && calls(r).some(i => key(i.name) === k));
  }

  // the same text with other names in the CALL lines; names: Map from the key of the old name to the new name
  const renameCalls = (src, names) => src.split('\n').map(t => { const m = /^(\s*CALL\s+)(.+?)(\s*)$/i.exec(t), n = m && names.get(key(m[2])); return n ? m[1] + n + m[3] : t; }).join('\n');
  // Stores the called programs of a simulation file. A program that is already there is used; when it differs, the one from the
  // file gets another name. main: program of the simulation, its CALL lines are adapted.
  async function addSubs(subs, main, robotId, robotName) {
    if (!subs.length) return;
    const same = (a, b) => lines(a.src) === lines(b.src) && JSON.stringify(copyPos(a.pos)) === JSON.stringify(copyPos(b.pos));
    const taken = new Set(subs.map(p => key(p.name)));
    const free = async n => { let u = await uniqueName(n, robotId); for (let i = 2; taken.has(key(u)); i++) u = await uniqueName(`${n.slice(0, 34).trim()} ${i}`, robotId); taken.add(key(u)); return u; };
    const names = new Map(), mine = new Map((await list()).filter(r => r.robotId === robotId).map(r => [key(r.name), r]));
    for (const p of subs) { const r = mine.get(key(p.name)); if (r && !same(r, p)) names.set(key(p.name), await free(p.name)); }
    // a program that calls a renamed one needs another text, so it can't be shared with the library either
    for (let more = names.size > 0; more;) {
      more = false;
      for (const p of subs) if (!names.has(key(p.name)) && mine.has(key(p.name)) && renameCalls(p.src, names) !== p.src) { names.set(key(p.name), await free(p.name)); more = true; }
    }
    for (const p of subs) {
      const n = names.get(key(p.name));
      if (n || !mine.has(key(p.name))) await put(create({ name: n || p.name, robotId, robotName, src: renameCalls(p.src, names), pos: p.pos }));
    }
    if (main) main.src = renameCalls(main.src, names);
  }

  // ---------- files ----------
  function toFile(r) {
    return JSON.stringify({ format: 'armctrl-program', version: 1, name: r.name, robotId: r.robotId, robotName: r.robotName, savedAt: new Date().toISOString(), src: r.src, pos: copyPos(r.pos) }, null, 2);
  }
  function fromFile(txt) {
    let o;
    try { o = JSON.parse(String(txt).replace(/^\uFEFF/, '')); } catch (e) { throw new Error('The file is not an ArmCtrl program, or it is damaged.'); }
    if (isObj(o) && o.format === 'armctrl-project') throw new Error('This file contains a simulation. Open it from the File page of ArmCtrl.');
    if (!isObj(o) || o.format !== 'armctrl-program') throw new Error('The file is not an ArmCtrl program.');
    if (o.version !== 1) throw new Error('The program file was made with another version of ArmCtrl and can\'t be read.');
    if (!isId(o.robotId)) throw new Error('The file does not say for which robot the program was made.');
    if (typeof o.src !== 'string' || !isObj(o.pos)) throw new Error('The program file is damaged (text or positions are missing).');
    const lib = App.Library.builtins().find(b => b.id === o.robotId);
    const r = create({ name: cleanName(o.name), robotId: o.robotId, robotName: text(o.robotName, 200, 1) ? o.robotName : (lib ? lib.name : o.robotId), src: o.src, pos: o.pos });
    const e = validate(r);
    if (e) throw new Error(e);
    return r;
  }

  App.Programs = { list, get, put, remove, create, uniqueName, validate, search, closure, callers, addSubs, toFile, fromFile, nameError, matcher };
})();
