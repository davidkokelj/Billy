// Simulation projects: storage (IndexedDB), strict validation and the .armctrl file format.
'use strict';
(function () {
  const DB = App.scoped('armctrl-projects'), STORE = 'projects';
  const N = 6, FORMAT = 'armctrl-project', VERSION = 1;
  const ENVS = ['studio', 'workshop', 'dark'], SPEEDS = [25, 50, 100];
  const ID_RE = /^[A-Za-z0-9_.-]{1,100}$/, POS_RE = /^P\d{3}$/;
  const THUMB_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const DEMO_RE = /^[A-Za-z0-9_-]{1,40}$/; // demo program that is made when the simulation is opened the first time
  const CTRL_RE = /[\u0000-\u001f\u007f]/;
  const JOINT_TYPES = ['revolute', 'continuous', 'fixed'];

  // ---------- database ----------
  let dbp = null;
  function db() {
    if (!dbp) {
      dbp = new Promise((res, rej) => {
        if (!window.indexedDB) { rej(new Error('This browser does not allow the program to store data.')); return; }
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error || new Error('The project storage could not be opened.'));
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
      t.onerror = () => rej(t.error || new Error('The project storage reported an error.'));
      t.onabort = () => rej(t.error || new Error('The project storage is full or not available.'));
    });
  };

  // ---------- helpers ----------
  const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const num = (v, a = -Infinity, b = Infinity) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
  const nums = (v, n, a, b) => Array.isArray(v) && v.length === n && v.every(x => num(x, a, b));
  const text = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max && !CTRL_RE.test(v);
  const isDate = v => typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v));
  const isId = v => typeof v === 'string' && ID_RE.test(v) && !(v in {});
  const isLib = id => App.Library.ids().includes(id);
  function newId() {
    const r = new Uint32Array(2); crypto.getRandomValues(r);
    return 'sim-' + Date.now().toString(36) + '-' + r[0].toString(36) + r[1].toString(36);
  }
  function nameError(s) {
    if (typeof s !== 'string' || !s.trim()) return 'Enter a name.';
    if (s.trim().length > 80) return 'The name can have at most 80 characters.';
    if (CTRL_RE.test(s)) return 'The name contains characters that are not allowed.';
    return null;
  }

  // ---------- record validation ----------
  const NEW_KEYS = App.Params.GAINS.cascade.map(f => f.k), CONTROLS = ['pid', 'cascade'];
  const ANY_HW = { lo: -Infinity, hi: Infinity, vel: Infinity };
  function axisError(c, k, hw) {
    if (!isObj(c)) return `The parameters of axis J${k + 1} are missing.`;
    for (const key of App.Params.KEYS) {
      if (c[key] === undefined && NEW_KEYS.includes(key)) continue; // files of version 1.0
      const e = typeof c[key] === 'number' ? App.Params.validate(key, c[key], c, hw) : 'a number is expected';
      if (e) return `Axis J${k + 1}, parameter "${key}": ${e}.`;
    }
    return null;
  }
  function programError(p) {
    if (!isObj(p)) return 'The program is damaged.';
    if (!text(p.name, 64, 1) || /[<>&"']/.test(p.name)) return 'The program name is not valid.';
    if (typeof p.src !== 'string' || p.src.length > 500000) return 'The program text is not valid.';
    if (p.id != null && !isId(p.id)) return 'The program id is not valid.';
    if (!isObj(p.pos)) return 'The program positions are missing.';
    for (const k of Object.keys(p.pos)) {
      if (!POS_RE.test(k)) return `The position name "${k.slice(0, 20)}" is not valid (P000 to P999 are allowed).`;
      if (!nums(p.pos[k], N, -36000, 36000)) return `Position ${k} must have ${N} axis angles.`;
    }
    return null;
  }
  function validate(o) {
    if (!isObj(o)) return 'This is not a simulation.';
    if (o.format !== FORMAT) return 'This is not an ArmCtrl simulation.';
    if (o.version !== VERSION) return num(o.version) && o.version > VERSION ? 'The simulation was made with a newer version of ArmCtrl.' : 'The simulation format version is not supported.';
    if (!isId(o.id)) return 'The simulation id is not valid.';
    const ne = nameError(o.name); if (ne) return 'The simulation name is not valid. ' + ne;
    if (!isId(o.robotId)) return 'The robot model id is not valid.';
    if (!text(o.robotName, 200)) return 'The robot model name is not valid.';
    if (!isDate(o.createdAt) || !isDate(o.modifiedAt)) return 'The dates are not valid.';
    if (!ENVS.includes(o.env)) return 'The simulation file has an unknown setting (env).';
    if (!num(o.payload, 0, 1000)) return 'The payload must be between 0 and 1000 kg.';
    if (!Array.isArray(o.lengths) || o.lengths.length !== N + 1 || !o.lengths.every(x => x === null || num(x, 0.1, 100000))) return 'The link lengths are not valid.';
    if (o.axes != null) {
      if (!Array.isArray(o.axes) || o.axes.length !== N) return `Parameters for exactly ${N} axes are expected.`;
      for (let k = 0; k < N; k++) { const e = axisError(o.axes[k], k, ANY_HW); if (e) return e; }
    }
    if (o.control != null && !CONTROLS.includes(o.control)) return 'The control type is not known.';
    if (!SPEEDS.includes(o.speedPct)) return 'The speed limit must be 25, 50 or 100 %.';
    if (typeof o.demo !== 'boolean') return 'The program option is not valid.';
    if (o.demoId != null && !(typeof o.demoId === 'string' && DEMO_RE.test(o.demoId))) return 'The demo program is not valid.';
    if (o.program != null) { const e = programError(o.program); if (e) return e; }
    // workstation and tools (version 1.2, optional)
    if (o.cell != null) { const e = App.Cell.validate(o.cell); if (e) return e; }
    if (o.tools != null) { const e = App.Tools.validate(o.tools); if (e) return e; }
    if (o.tool != null && !(Number.isInteger(o.tool) && o.tool >= 0 && o.tool <= (o.tools || []).length)) return 'The active tool does not exist.';
    if (o.thumb != null && o.thumb !== '' && !(typeof o.thumb === 'string' && o.thumb.length <= 4e6 && THUMB_RE.test(o.thumb))) return 'The preview picture is not valid.';
    return null;
  }

  // copy with the known fields only; the record must be valid
  function clean(o) {
    return {
      format: FORMAT, version: VERSION, id: o.id, name: o.name.trim(), robotId: o.robotId, robotName: o.robotName,
      createdAt: o.createdAt, modifiedAt: o.modifiedAt, env: o.env, payload: o.payload, lengths: o.lengths.slice(),
      axes: o.axes ? o.axes.map(c => {
        const a = {};
        App.Params.KEYS.forEach(k => { if (c[k] !== undefined) a[k] = c[k]; });
        if (num(c.sp)) a.sp = c.sp;
        a.mode = 'AUTO'; // never restore MANUAL: an axis with 0 % output would fall
        return a;
      }) : null,
      speedPct: o.speedPct, demo: o.demo, demoId: o.demoId || null, control: o.control || 'pid',
      program: o.program ? { id: o.program.id || null, name: o.program.name, src: o.program.src, pos: Object.fromEntries(Object.keys(o.program.pos).map(k => [k, o.program.pos[k].slice()])) } : null,
      thumb: o.thumb || null, cell: o.cell ? App.Cell.clean(o.cell) : null, tools: App.Tools.clean(o.tools), tool: o.tool || 0,
    };
  }
  function checked(o) { const e = validate(o); if (e) throw new Error(e); return clean(o); }

  // values that depend on the robot: joint limits and link length ranges
  function robotError(rec, def) {
    const rb = App.Robot.create(def);
    if (rb.n !== N) return `Only ${N}-axis arms are supported for now. This model has ${rb.n}.`;
    if (rec.axes) for (let k = 0; k < N; k++) {
      const j = rb.joints[k], vel = j.velocity > 0 ? j.velocity : Math.PI;
      // small tolerance: stored values are rounded to 0.1
      const e = axisError(rec.axes[k], k, { lo: j.lo * App.R2D - 1e-3, hi: j.hi * App.R2D + 1e-3, vel: vel * App.R2D + 0.06 });
      if (e) return e;
    }
    for (const l of App.Design.links(def, null)) {
      const v = rec.lengths[l.index];
      if (v !== null && l.editable && (v < l.min - 0.1 || v > l.max + 0.1)) return `The length of link "${l.name}" must be between ${App.fmt(l.min, 1)} and ${App.fmt(l.max, 1)} mm.`;
    }
    return null;
  }

  // ---------- embedded robot definitions ----------
  function encodeF32(a) {
    const f = a instanceof Float32Array ? a : Float32Array.from(a), b = new Uint8Array(f.buffer, f.byteOffset, f.byteLength), out = [];
    for (let i = 0; i < b.length; i += 0x8000) out.push(String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)));
    return { f32: btoa(out.join('')) };
  }
  function decodeF32(o) {
    if (o instanceof Float32Array) return o;
    if (!isObj(o) || typeof o.f32 !== 'string') throw new Error('mesh data is missing');
    let s;
    try { s = atob(o.f32); } catch (e) { throw new Error('mesh data is damaged'); }
    if (s.length % 4) throw new Error('mesh data is damaged');
    const b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return new Float32Array(b.buffer);
  }
  const allFinite = a => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };
  function isRotation(R) {
    if (!nums(R, 9, -1.001, 1.001)) return false;
    const P = App.M.mul(R, App.M.T(R));
    return P.every((x, i) => Math.abs(x - (i % 4 === 0 ? 1 : 0)) < 1e-3);
  }

  // structural check; returns a clean definition (known fields only) or throws
  function readDef(d) {
    const bad = m => { throw new Error('The robot model is not valid: ' + m + '.'); };
    if (!isObj(d)) bad('no data');
    if (!isId(d.id) || isLib(d.id)) bad('wrong id');
    if (!text(d.name, 200, 1)) bad('wrong name');
    if (!Array.isArray(d.bodies) || d.bodies.length < N + 1 || d.bodies.length > 500) bad('wrong number of parts');
    const bodies = d.bodies.map((b, i) => {
      if (!isObj(b) || !text(b.name, 200)) bad(`part ${i + 1} is damaged`);
      const at = `part "${b.name}"`;
      if (!Number.isInteger(b.parent) || (i === 0 ? b.parent !== -1 : b.parent < 0 || b.parent >= i)) bad(`${at} has a wrong parent`);
      if (!num(b.mass, 0, 1e5)) bad(`${at} has a wrong mass`);
      if (!nums(b.com, 3, -1000, 1000)) bad(`${at} has a wrong centre of mass`);
      if (!nums(b.inertia, 9)) bad(`${at} has a wrong inertia`);
      let joint = null;
      if (i > 0) {
        const j = b.joint;
        if (!isObj(j) || !text(j.name, 200) || !JOINT_TYPES.includes(j.type)) bad(`${at} has a wrong joint`);
        if (!isRotation(j.R) || !nums(j.t, 3, -1000, 1000)) bad(`joint "${j.name}" has a wrong origin`);
        if (!nums(j.axis, 3, -1.001, 1.001) || (j.type !== 'fixed' && Math.abs(App.V.len(j.axis) - 1) > 1e-3)) bad(`joint "${j.name}" has a wrong axis`);
        if (!num(j.lo) || !num(j.hi) || j.lo >= j.hi) bad(`joint "${j.name}" has wrong limits`);
        for (const k of ['effort', 'velocity', 'damping', 'friction']) if (!num(j[k])) bad(`joint "${j.name}" has a wrong ${k}`);
        joint = { name: j.name, type: j.type, R: j.R.slice(), t: j.t.slice(), axis: j.axis.slice(), lo: j.lo, hi: j.hi, effort: j.effort, velocity: j.velocity, damping: j.damping, friction: j.friction };
      } else if (b.joint) bad('the first part must not have a joint');
      if (!Array.isArray(b.visuals) || b.visuals.length > 1000) bad(`${at} has wrong shapes`);
      const visuals = b.visuals.map(v => {
        if (!isObj(v) || !nums(v.color, 3, 0, 1) || !num(v.ks, 0, 10) || !num(v.sh, 0, 1000)) bad(`${at} has a wrong colour`);
        let pos, nrm;
        try { pos = decodeF32(v.pos); nrm = decodeF32(v.nrm); } catch (e) { bad(`${at}: ${e.message}`); }
        if (pos.length % 9 || pos.length !== nrm.length || !allFinite(pos) || !allFinite(nrm)) bad(`${at}: mesh data is damaged`);
        return { color: v.color.slice(), ks: v.ks, sh: v.sh, pos, nrm };
      });
      return { name: b.name, parent: b.parent, mass: b.mass, com: b.com.slice(), inertia: b.inertia.slice(), visuals, joint };
    });
    if (!nums(d.home, N)) bad(`${N} home angles are expected`);
    if (!isObj(d.tcp) || !Number.isInteger(d.tcp.body) || d.tcp.body < 0 || d.tcp.body >= bodies.length || !nums(d.tcp.point, 3, -1000, 1000)) bad('wrong tool point');
    if (!num(d.reach, 1e-3, 1000)) bad('wrong reach');
    if (!num(d.payloadMax, 0, 1e5)) bad('wrong payload');
    const def = {
      id: d.id, name: d.name, maker: text(d.maker, 200) ? d.maker : 'Imported', source: 'urdf', description: text(d.description, 1000) ? d.description : '',
      bodies, home: d.home.slice(), tcp: { body: d.tcp.body, point: d.tcp.point.slice() }, reach: d.reach, payloadMax: d.payloadMax, markers: [],
      importedAt: isDate(d.importedAt) ? d.importedAt : new Date().toISOString(),
    };
    const n = App.Robot.create(def).n;
    if (n !== N) throw new Error(`Only ${N}-axis arms are supported for now. This model has ${n}.`);
    return def;
  }
  function checkDef(def) { try { readDef(def); return null; } catch (e) { return e.message; } }

  // ---------- files ----------
  // subs: the programs that the program of the simulation calls; they travel with the file
  function toFile(record, def, subs) {
    const o = checked(record);
    if (subs && subs.length) o.subs = subs.map(p => ({ name: p.name, src: p.src, pos: p.pos }));
    if (def && def.source === 'urdf') {
      const d = readDef(def);
      d.bodies.forEach(b => b.visuals.forEach(v => { v.pos = encodeF32(v.pos); v.nrm = encodeF32(v.nrm); }));
      o.robotDef = d;
    }
    return JSON.stringify(o);
  }
  function fromFile(txt) {
    let o;
    try { o = JSON.parse(String(txt).replace(/^\uFEFF/, '')); } catch (e) { throw new Error('The file is not an ArmCtrl simulation, or it is damaged.'); }
    if (isObj(o) && o.format === 'armctrl-program') throw new Error('This file contains a robot program, not a simulation. Open a simulation first, then import the program in the programming window.');
    if (!isObj(o) || o.format !== FORMAT) throw new Error('The file is not an ArmCtrl simulation.');
    const record = checked(o);
    record.id = newId();
    record.modifiedAt = new Date().toISOString();
    let subs = [];
    if (o.subs != null) {
      if (!Array.isArray(o.subs) || o.subs.length > 200) throw new Error('The called programs in the file are not valid.');
      subs = o.subs.map(p => {
        const e = isObj(p) && App.Programs.nameError(p.name) ? 'The program name is not valid.' : programError(p);
        if (e) throw new Error('A called program in the file is damaged. ' + e);
        return { name: p.name, src: p.src, pos: Object.fromEntries(Object.keys(p.pos).map(k => [k, p.pos[k].slice()])) };
      });
    }
    let def = null;
    if (!isLib(record.robotId) && o.robotDef != null) {
      def = readDef(o.robotDef);
      if (def.id !== record.robotId) throw new Error('The robot model in the file does not belong to the simulation.');
    }
    const used = (isLib(record.robotId) && App.Library.get(record.robotId)) || (App.Session && App.Session.getDef(record.robotId)) || def;
    // the wrist of the FANUC was longer before version 1.2: a tool length that was allowed then becomes the longest one of today, as on opening
    if (record.robotId === 'fanuc-lrmate-200id-4s' && used) {
      const l = App.Design.links(used, null)[N], v = record.lengths[N];
      if (v !== null && v > l.max && v <= 160.1) record.lengths[N] = l.max;
    }
    if (used) { const e = robotError(record, used); if (e) throw new Error(e); }
    return { record, def, subs };
  }

  // ---------- API ----------
  const time = r => Date.parse(r.modifiedAt) || 0;
  App.Projects = {
    storageError: null, // message of the last failed list(), null when the storage works
    async list() {
      try {
        const all = await tx('readonly', s => s.getAll());
        App.Projects.storageError = null;
        return all.filter(r => !validate(r)).sort((a, b) => time(b) - time(a));
      } catch (e) {
        App.Projects.storageError = String((e && e.message) || e);
        return [];
      }
    },
    get: async id => (await tx('readonly', s => s.get(id))) || null,
    async put(record) { const r = checked(record); await tx('readwrite', s => s.put(r)); return r; },
    remove: id => tx('readwrite', s => s.delete(id)),
    create({ name, robotId, robotName, env = 'studio', payload = 0, speedPct = 50, demo = true, demoId = null, cell = null, tools = [], tool = 0 }) {
      const now = new Date().toISOString();
      return {
        format: FORMAT, version: VERSION, id: newId(), name: String(name).trim(), robotId, robotName, createdAt: now, modifiedAt: now,
        env, payload, lengths: new Array(N + 1).fill(null), axes: null, speedPct, demo: !!demo, demoId, program: null, thumb: null,
        cell: cell ? App.Cell.clean(cell) : null, tools: App.Tools.clean(tools), tool,
      };
    },
    // stored immediately, returns the copy
    async duplicate(id) {
      const src = await App.Projects.get(id);
      if (!src) throw new Error('The simulation no longer exists.');
      const names = new Set((await App.Projects.list()).map(r => r.name.toLowerCase()));
      const base = src.name.replace(/ \(copy(?: \d+)?\)$/, '').slice(0, 66);
      let name = `${base} (copy)`;
      for (let i = 2; names.has(name.toLowerCase()); i++) name = `${base} (copy ${i})`;
      const now = new Date().toISOString();
      return App.Projects.put(Object.assign({}, src, { id: newId(), name, createdAt: now, modifiedAt: now }));
    },
    validate, nameError, checkDef, toFile, fromFile,
  };
})();
