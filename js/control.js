// Right window: simulation and program (choose and run). Also the program host for the editor and other windows.
'use strict';
(function () {
  const { esc, R2D, D, clamp } = App, PR = App.Program;
  const SCALES = [0.1, 0.25, 0.5, 1, 2, 5];
  const GOTO_BUSY = 'A program is running. Stop it before moving the robot by hand.';
  const runner = new PR.Runner();
  const ui = {
    el: null, scale: 1, lastRefuse: 0,
    prog: null, parsed: null, inLib: null, pending: false, list: [], listSeq: 0, optHtml: '',
    starting: false, startSeq: 0, building: false, // the called programs are being loaded; a demo program is being made
  };
  const sim = () => App.state && App.state.sim;
  const $c = id => App.$('#ct-' + id, ui.el);
  const round3 = x => +x.toFixed(3);

  // DOM writes only when something changed
  const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
  const setClass = (n, c) => { if (n.className !== c) n.className = c; };
  const setDis = (n, d) => { if (n.disabled !== !!d) n.disabled = !!d; };
  const setTitle = (n, t) => { if (n.title !== t) n.title = t; };
  const setHidden = (n, h) => { if (n.hidden !== !!h) n.hidden = !!h; };

  // ==================== program data ====================
  const validId = id => typeof id === 'string' && /^[A-Za-z0-9_.-]{1,100}$/.test(id);
  function validProg(p, n) {
    if (!p || typeof p.src !== 'string' || !p.pos || typeof p.pos !== 'object') return false;
    return Object.entries(p.pos).every(([k, v]) => PR.PNAME.test(k) && Array.isArray(v) && v.length === n && v.every(Number.isFinite));
  }
  function copyPos(pos) {
    const out = {};
    Object.keys(pos).sort().forEach(k => { out[k] = Array.from(pos[k]); });
    return out;
  }
  // a name that the library accepts
  const cleanName = t => String(t == null ? '' : t).replace(/[^A-Za-z0-9 _.-]+/g, ' ').replace(/\s+/g, ' ').replace(/^[^A-Za-z0-9]+/, '').slice(0, 40).trim() || 'Program';
  const demoName = s => cleanName('Demo ' + cleanName(s.rb.name));
  const makeProg = (s, id, name, src, pos) => ({ id, name, robotId: s.rb.id, src: String(src).replace(/\r\n?/g, '\n'), pos: copyPos(pos) });
  const sameText = (a, b) => a.src === b.src && JSON.stringify(copyPos(a.pos)) === JSON.stringify(copyPos(b.pos));
  const newRecord = (s, name, src, pos) => App.Programs.create({ name, robotId: s.rb.id, robotName: s.rb.name, src, pos });

  // demo program for the current robot: positions by inverse kinematics around the home pose.
  // Only motions that can be planned (reachable, no collision) are used.
  function sampleProgram(s) {
    const rb = s.rb, K = App.Kin, H = K.tcp(rb, rb.home), size = Math.min(1, rb.reach / 0.6);
    const home = Array.from(rb.home, (x, k) => round3(clamp(x * R2D, s.cfg[k].minDeg, s.cfg[k].maxDeg)));
    const lo = s.cfg.map(c => c.minDeg * D), hi = s.cfg.map(c => c.maxDeg * D), pos = { P001: home };
    const ok = (kind, from, to, v, via) => !PR.plan(s, kind, from, to, v, via).error;
    const point = (f, x, y, z) => {
      const r = K.ik(rb, { p: App.V.add(H.p, [x * f, y * f, z * f]), R: H.R }, rb.home, { lo, hi });
      return r.ok ? Array.from(r.q, a => round3(a * R2D)) : null;
    };
    let body = '';
    for (const f of [1, 0.6, 0.3]) {
      const a = point(f * size, 0, -0.1, -0.08), b = point(f * size, 0, 0.1, -0.08), c = point(f * size, -0.1, 0, -0.08);
      if (!a || !b || !c) continue;
      const first = ok('MOVL', home, a, 150) ? 'MOVL P002 V=150.0\n' : ok('MOVJ', home, a, 25) ? 'MOVJ P002 VJ=25.00\n' : '';
      if (!first) continue;
      if (ok('MOVL', a, b, 120) && ok('MOVC', b, a, 120, c) && ok('MOVJ', a, home, 50)) {
        body = first + "' semicircle: start P003, middle P004, end P002\nMOVC P003 V=120.0\nMOVC P004 V=120.0\nMOVC P002 V=120.0\n";
      } else if (ok('MOVJ', a, b, 25) && ok('MOVJ', b, c, 25) && ok('MOVJ', c, home, 50)) {
        body = first + 'MOVJ P003 VJ=25.00\nMOVJ P004 VJ=25.00\n';
      } else continue;
      Object.assign(pos, { P002: a, P003: b, P004: c });
      break;
    }
    if (!body) {
      for (const d of [20, -20, 8, -8]) {
        const q = home.map((x, k) => (k < 3 ? round3(clamp(x + d, s.cfg[k].minDeg, s.cfg[k].maxDeg)) : x));
        if (!ok('MOVJ', home, q, 25) || !ok('MOVJ', q, home, 50)) continue;
        pos.P002 = q; body = 'MOVJ P002 VJ=25.00\n';
        break;
      }
    }
    const src = `' Demo program for ${String(rb.name).replace(/[\r\n]+/g, ' ')}\n' P001 = home position\nMOVJ P001 VJ=25.00\n${body}TIMER T=0.50\nMOVJ P001 VJ=50.00\nEND\n`;
    return newRecord(s, demoName(s), src, pos);
  }

  // ==================== loading and library ====================
  function setProg(p) {
    ui.prog = p; ui.pending = false;
    ui.parsed = p ? PR.parse(p.src, p.pos) : null;
    runner.setProgram(p);
  }
  // called by the session when a robot was built; program: snapshot of the project, or null
  function loadProgram(program, demo) {
    const s = sim();
    if (!s) return;
    s.timeScale = ui.scale; cache.sim = null; ui.starting = false; ui.startSeq++; ui.building = false;
    const demoId = !program && demo && App.Demos && App.state.project && App.state.project.demoId, ready = demoId && (App.Demos.LIST || []).some(d => d.id === demoId);
    let p = null, isDemo = false, isNew = false;
    try {
      if (program && validProg(program, s.n)) {
        const name = cleanName(program.name);
        isNew = !validId(program.id);
        p = makeProg(s, isNew ? newRecord(s, name, program.src, program.pos).id : program.id, name, program.src, program.pos);
      } else if (program) App.toast('The stored program is damaged and was not loaded.', 'error', 7000);
      else if (demo && !ready) { const r = sampleProgram(s); isDemo = true; p = makeProg(s, r.id, r.name, r.src, r.pos); }
    } catch (e) { console.error(e); App.toast('The program could not be loaded: ' + e.message, 'error', 7000); }
    ui.inLib = null;
    runner.stopReq = false;
    runner.attach(s);
    setProg(p);
    render();
    refreshList();
    if (p) syncLibrary(s, p, isDemo, isNew);
    if (ready) openDemo(s, demoId);
  }
  // demo program of a new simulation; when it can't be made, the simple one is used
  async function openDemo(s, id) {
    const e = await makeDemo(s, id, false);
    if (!e || sim() !== s || ui.prog) return;
    let more = '';
    try { const r = sampleProgram(s), p = makeProg(s, r.id, r.name, r.src, r.pos); setProg(p); render(); syncLibrary(s, p, true, false); more = ' A simple motion program was loaded instead.'; } catch (x) { console.error(x); }
    App.toast(`The demo program could not be loaded: ${e}${more}`, 'error', 8000);
  }
  // builds a demo program, stores it with its called programs in the library and loads it; returns the error text or null
  async function makeDemo(s, id, tell) {
    if (ui.building) return 'A demo program is already being made.';
    ui.building = true; refresh();
    try {
      const d = await App.Demos.build(id, s);
      if (sim() !== s) return 'The simulation was closed in the meantime.';
      const L = App.Programs, names = new Map(), key = PR.callKey;
      // a program of the user with the same name but other content stays; the demo then takes another name
      const store = async x => {
        const src = x.src.split('\n').map(t => { const m = /^(\s*CALL\s+)(.+?)\s*$/i.exec(t); return m && names.has(key(m[2])) ? m[1] + names.get(key(m[2])) : t; }).join('\n');
        const mine = (await L.list()).filter(r => r.robotId === s.rb.id), like = r => key(r.name) === key(x.name) || (key(r.name).startsWith(key(x.name) + ' ') && /^\d+$/.test(r.name.slice(x.name.length + 1)));
        const old = mine.find(r => like(r) && sameText(r, { src, pos: x.pos }));
        const rec = old || (await L.put(newRecord(s, mine.some(r => key(r.name) === key(x.name)) ? await L.uniqueName(x.name, s.rb.id) : x.name, src, x.pos)));
        names.set(key(x.name), rec.name);
        return rec;
      };
      for (const x of d.subs) { await store(x); if (sim() !== s) return 'The simulation was closed in the meantime.'; }
      const rec = await store(d.main);
      if (sim() !== s) return 'The simulation was closed in the meantime.';
      if (runner.active()) return 'Stop the running program first.';
      adopt(s, rec, tell);
      return null;
    } catch (e) { console.warn(e); return e.message || String(e); } finally { if (sim() === s) { ui.building = false; refresh(); } }
  }
  async function loadDemo(id) {
    const s = sim();
    if (!s) return 'No simulation is open.';
    if (!App.Demos || !(App.Demos.LIST || []).some(d => d.id === id)) return 'This demo program is not known.';
    if (runner.active()) return 'Stop the running program first.';
    return makeDemo(s, id, true);
  }
  function getProgram() {
    const p = ui.prog;
    return p ? { id: p.id, name: p.name, src: p.src, pos: copyPos(p.pos) } : null;
  }
  // the library is the master: use its version of the program, or store the snapshot there
  async function syncLibrary(s, p, isDemo, isNew) {
    const L = App.Programs, still = () => sim() === s && ui.prog === p;
    try {
      const list = await L.list();
      if (!still()) return;
      let rec = list.find(r => r.id === p.id), moved = false;
      if (rec && rec.robotId !== p.robotId) { rec = null; moved = true; p.id = newRecord(s, p.name, p.src, p.pos).id; }
      const mine = list.filter(r => r.robotId === p.robotId);
      if (!rec && isDemo) rec = mine.find(r => r.name.toLowerCase() === p.name.toLowerCase());
      if (!rec && isNew) rec = mine.find(r => sameText(r, p)); // program of an older project, stored at an earlier opening
      if (rec && validProg(rec, s.n)) { adopt(s, rec, !isDemo); return; }
      const name = await L.uniqueName(p.name, p.robotId);
      if (!still()) return;
      const renamed = name !== p.name;
      p.name = name;
      await L.put(Object.assign(newRecord(s, name, p.src, p.pos), { id: p.id }));
      if (!still()) return;
      ui.inLib = true;
      if (renamed || isNew || moved) App.emit('changed');
    } catch (e) {
      console.error(e);
      if (!still()) return;
      ui.inLib = false;
      App.toast('The program could not be stored in the program library: ' + (e.message || e), 'warn', 7000);
    }
    renderList(); refresh();
  }
  // takes over a library record; postponed while the program runs
  function adopt(s, rec, tell) {
    ui.inLib = true;
    if (runner.active()) { ui.pending = true; renderList(); return; }
    const old = ui.prog, same = old && old.id === rec.id && old.name === rec.name && sameText(old, rec);
    ui.pending = false;
    if (!same) setProg(makeProg(s, rec.id, rec.name, rec.src, rec.pos));
    renderList(); refresh();
    if (!same && tell) App.emit('changed');
  }
  async function reload() {
    const s = sim(), id = ui.prog && ui.prog.id;
    ui.pending = false;
    if (!s || !id) return;
    try {
      const rec = await App.Programs.get(id);
      if (sim() !== s || !ui.prog || ui.prog.id !== id) return;
      if (!rec) { ui.inLib = false; renderList(); refresh(); } else if (rec.robotId === s.rb.id && validProg(rec, s.n)) adopt(s, rec, true);
    } catch (e) { console.error(e); }
  }
  // loads a program of the library; returns the error text or null
  async function loadId(id) {
    const s = sim();
    if (!s) return 'No simulation is open.';
    if (!validId(id)) return 'The program is not in the library.';
    const rec = await App.Programs.get(id);
    if (!s || sim() !== s) return 'The simulation was closed in the meantime.';
    if (!rec) return 'The program is not in the library.';
    if (rec.robotId !== s.rb.id) return `The program belongs to the robot "${rec.robotName || rec.robotId}".`;
    if (!validProg(rec, s.n)) return 'The program is damaged.';
    if (runner.active()) return 'Stop the running program first.';
    adopt(s, rec, true);
    return null;
  }
  async function refreshList() {
    const s = sim(), seq = ++ui.listSeq;
    if (!s) { ui.list = []; renderList(); return; }
    let list = [];
    try { list = await App.Programs.list(); } catch (e) { console.error(e); }
    if (seq !== ui.listSeq || sim() !== s) return;
    ui.list = list.filter(r => r.robotId === s.rb.id).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    renderList();
  }
  function onPrograms(ev) {
    if (!sim()) return;
    refreshList();
    if (!ev || !ui.prog || ev.id !== ui.prog.id) return;
    if (ev.kind === 'remove') { ui.inLib = false; ui.pending = false; renderList(); refresh(); } else if (runner.active()) ui.pending = true;
    else reload();
  }

  // ==================== collision-free range (shared with the tree and the tuning tool) ====================
  // sim.safeRange takes some ms, so results are kept until the robot has moved
  const cache = { sim: null, load: '', q: [], r: [] };
  const load = s => (s.world ? `${s.world.toolNo}|${s.world.holding ? s.world.holding.id : ''}|${s.world.handTarget}|${s.world.cellRev}` : '');
  const fresh = s => cache.sim === s && cache.load === load(s) && cache.q.every((x, k) => Math.abs(x - s.q[k] * R2D) < 0.05);
  function range(k) {
    const s = sim();
    if (!s || !(k >= 0 && k < s.n)) return null;
    if (!fresh(s)) { cache.sim = s; cache.load = load(s); cache.q = Array.from(s.q, x => x * R2D); cache.r = []; }
    if (!cache.r[k]) cache.r[k] = s.safeRange(k);
    return cache.r[k];
  }
  const peek = (s, k) => (fresh(s) ? cache.r[k] : null);
  const testing = s => s.ax.some(a => a.step), tuning = s => s.tuning != null && s.tuning >= 0;
  function atRest() {
    const s = sim();
    if (!s) return false;
    if (!s.running) return true;
    return !s.ext && !s.jog && !runner.active() && !testing(s) && !tuning(s)
      && s.ax.every((a, k) => (a.mode === 'MAN' || Math.abs(a.ref - a.target) < 1e-6) && Math.abs(s.qd[k]) * R2D < 0.05);
  }

  // ==================== view ====================
  const runBtn = (id, icon, label, title, cls) => `<button id="ct-${id}" class="ct-rb ${cls || ''}" title="${title}">${App.icon(icon)}<span>${label}</span></button>`;
  function build(el) {
    ui.el = el;
    el.classList.add('ct-root');
    el.innerHTML = `
      <section class="ct-sec">
        <div class="ct-head"><h3>Simulation</h3><span class="ct-time" id="ct-time" title="Simulation time">00:00:00.0</span><span id="ct-badge" class="ct-badge">Stopped</span></div>
        <div class="ct-simbtns"><button id="ct-start" class="pri ct-start"></button><button id="ct-reset" class="ct-reset" title="Stop, return to the home position and clear the recording">${App.icon('reset')}<span>Reset</span></button></div>
        <div class="ct-line"><span class="ct-lbl">Speed</span><div class="seg ct-seg" id="ct-scale" role="group" aria-label="Simulation speed">${SCALES.map(v => `<button data-v="${v}" title="${v} times real time">${v}×</button>`).join('')}</div></div>
      </section>
      <section class="ct-sec">
        <div class="ct-head"><h3>Program</h3><span id="ct-state" class="ct-badge">Ready</span></div>
        <div class="ct-line"><select id="ct-prog" aria-label="Program"></select><button id="ct-edit" class="ct-ib" title="Open the program in the programming window">${App.icon('edit')}<span>Edit</span></button></div>
        <div class="ct-runbtns">
          ${runBtn('run', 'play', 'Run', 'Run the program (F9)', 'pri')}
          ${runBtn('step', 'step', 'Step', 'Execute one instruction')}
          ${runBtn('hold', 'pause', 'Hold', 'Slow down and pause; Run continues')}
          ${runBtn('stop', 'stop', 'Stop', 'Stop the program; the simulation keeps running')}
        </div>
        <div class="ct-msg" id="ct-msg" role="status"></div>
        <div class="ct-say" id="ct-say" title="Message of the program" hidden></div>
        <div class="ct-lines"><span>Now</span><code id="ct-now"></code><span>Next</span><code id="ct-next"></code>
          <span class="ct-in">In</span><code class="ct-in" id="ct-in" title="Called program that is being executed"></code><span>Tool</span><code id="ct-tool"></code></div>
        <div class="ct-line"><span class="ct-lbl">Cycle</span><div class="seg ct-seg" id="ct-cycle" role="group" aria-label="Cycle"><button data-v="once">Single</button><button data-v="continuous">Continuous</button></div></div>
        <div class="ct-line"><label class="ct-lbl" for="ct-ov">Override</label><input type="range" id="ct-ov" min="1" max="100" step="1" value="100" title="Program speed in % of the programmed speed"><span class="ct-ovv" id="ct-ovv">100 %</span></div>
      </section>`;
    const click = (id, fn) => $c(id).addEventListener('click', () => fn());
    click('start', startStop); click('reset', reset);
    click('run', run); click('step', step); click('hold', hold); click('stop', stop);
    click('edit', () => (ui.prog ? App.Shell.openProgramming(ui.prog.id) : App.Shell.openProgramming()));
    const seg = (id, fn) => $c(id).addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) fn(b.dataset.v); });
    seg('scale', v => setScale(+v));
    seg('cycle', v => { runner.cycle = v; paintSegs(); refresh(); });
    $c('ov').addEventListener('input', e => { runner.override = clamp(Math.round(+e.target.value), 1, 100); setText($c('ovv'), runner.override + ' %'); });
    $c('prog').addEventListener('change', async e => {
      const id = e.target.value;
      if (!id || (ui.prog && ui.prog.id === id)) return;
      let err;
      try { err = await loadId(id); } catch (x) { console.error(x); err = 'The program could not be loaded: ' + (x.message || x); }
      if (err) App.toast(err, 'error', 6000);
      ui.optHtml = ''; renderList();
    });
    paintSegs(); render();
  }
  function render() {
    if (!ui.el) return;
    renderList(); refresh();
  }
  function paintSegs() {
    if (!ui.el) return;
    const mark = (id, v) => App.$$('button', $c(id)).forEach(b => {
      const on = b.dataset.v === String(v);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    mark('scale', ui.scale); mark('cycle', runner.cycle);
  }
  function renderList() {
    if (!ui.el) return;
    const p = ui.prog, sel = $c('prog'), known = p && ui.list.some(r => r.id === p.id);
    const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
    const h = (p ? '' : opt('', ui.list.length ? 'Choose a program' : 'No programs yet'))
      + (p && !known ? opt(p.id, p.name + (ui.inLib === false ? ' (not in the library)' : '')) : '')
      + ui.list.map(r => opt(r.id, r.name)).join('');
    if (h !== ui.optHtml) { ui.optHtml = h; sel.innerHTML = h; }
    const v = p ? p.id : '';
    if (sel.value !== v) sel.value = v;
  }

  // ---------- current and next line ----------
  const texts = new WeakMap(); // lines of the program texts
  function lineText(prog, line) {
    if (!prog || line < 0) return '';
    if (!texts.has(prog)) texts.set(prog, prog.src.split('\n'));
    return `${line + 1}  ${(texts.get(prog)[line] || '').trim()}`;
  }
  const toolText = s => { const w = s && s.world, t = w && w.tool; return !w ? '—' : !t ? '0  Flange' : `${w.toolNo}  ${t.name}${t.set ? '' : ' (TCP not set)'}`; };
  function paintLines(s) {
    let now = '—', next = '—';
    const busy = !!(runner.motion || runner.timer || runner.wait), sub = ui.prog && runner.cur() !== ui.prog ? runner.cur() : null;
    if (ui.prog) {
      if (busy) now = lineText(runner.cur(), runner.curLine()) || '—';
      const n = runner.ahead();
      next = (n && lineText(n.prog, n.line)) || 'End of program';
    }
    setText($c('now'), now); setTitle($c('now'), now); setText($c('next'), next); setTitle($c('next'), next);
    const by = sub && runner.stack[runner.stack.length - 1];
    setText($c('in'), by ? `${sub.name}, called by ${by.prog.name}` : '');
    App.$$('.ct-in', ui.el).forEach(n => setHidden(n, !by));
    const t = toolText(s); setText($c('tool'), t); setTitle($c('tool'), t);
  }

  // state of all controls
  function refresh() {
    if (!ui.el) return;
    const s = sim(), on = !!(s && s.running), act = runner.active(), st = runner.state, none = !s || !ui.prog, starting = ui.starting;
    const rep = !!(App.Replay && App.Replay.active);
    const b = !s ? ['Stopped', ''] : s.estop ? ['E-STOP', ' error'] : rep ? ['Replay', ' end'] : on ? ['Running', ' run'] : ['Stopped', ''];
    setText($c('badge'), b[0]); setClass($c('badge'), 'ct-badge' + b[1]);
    setText($c('time'), App.fmtTime(s ? s.t : 0));
    const start = $c('start'), mode = on ? 'stop' : 'start';
    if (start.dataset.mode !== mode) {
      start.dataset.mode = mode;
      start.innerHTML = on ? `${App.icon('stop')}<span>Stop</span>` : `${App.icon('play')}<span>Start</span>`;
      start.title = on ? 'Stop the simulation' : 'Start the simulation';
    }
    setDis(start, !s); setDis($c('reset'), !s);

    const paused = act && !on, stopping = act && !!runner.stopReq, at = runner.where();
    const label = none ? 'None' : starting ? 'Starting' : paused ? 'Paused' : stopping ? 'Stopping' : ({ idle: 'Ready', run: runner.stepMode ? 'Step' : 'Running', hold: 'Hold', end: 'Finished', error: 'Error' }[st] || 'Ready');
    setText($c('state'), label); setClass($c('state'), 'ct-badge ' + (none || starting ? '' : paused || stopping ? 'hold' : st));
    const bad = !none && !act && st !== 'error' && ui.parsed.errors[0];
    const msg = ui.building ? 'Preparing the demo program…' : none ? (ui.list.length ? 'Choose a program to run.' : 'Press Edit to write a program.')
      : bad ? `Line ${bad.line + 1}: ${bad.msg}. Press Edit to correct it.`
        : starting ? 'Loading the called programs…' : paused ? `Paused at ${at}. Press Run to continue.`
          : stopping ? 'Stopping…'
            : st === 'run' ? runner.wait ? `Waiting for the ${runner.wait.i.op === 'TOOL' ? 'tool' : 'gripper'} at ${at}.` : `Running ${at}.`
              : st === 'hold' ? `On hold at ${at}. Press Run to continue.`
                : st === 'end' ? 'Program finished.'
                  : runner.msg || 'Press Run to start.';
    setText($c('msg'), msg); setClass($c('msg'), 'ct-msg' + (!ui.building && !starting && (st === 'error' || bad) ? ' err' : ''));
    const say = none ? '' : runner.note; setText($c('say'), say); setHidden($c('say'), !say);
    setDis($c('prog'), !s || act || starting || ui.building || (!ui.prog && !ui.list.length));
    setDis($c('edit'), !s);
    setDis($c('run'), none || starting || stopping || (st === 'run' && on));
    setDis($c('step'), none || starting || stopping || (act && st !== 'hold'));
    setDis($c('hold'), none || st !== 'run');
    setDis($c('stop'), none || (!starting && !act && st !== 'error'));
    paintLines(s);
  }

  // ==================== moving by hand (the Move tab, the tree and the tuning tool) ====================
  // why the axes can't be moved by hand now, or ''
  function blocked(s = sim()) {
    return !s ? 'No simulation is open.' : s.estop ? 'Release the E-STOP to move the axes.' : s.jog && !runner.active() ? 'The arm is being moved.'
      : s.ext || runner.active() ? 'The program controls the axes.' : testing(s) ? 'A controller test is running.' : tuning(s) ? 'Auto-tune is running.' : '';
  }
  function refuse(msg) {
    const now = Date.now();
    if (now - ui.lastRefuse > 1500) { ui.lastRefuse = now; App.toast(msg, 'warn'); } // a dragged slider would flood the screen
    return false;
  }
  // Moves one axis under position control; starts the simulation if necessary.
  // → false when it is refused, or { v: target [deg], why: reason why it stops there, or '' }
  function moveAxis(k, deg) {
    const s = sim();
    if (!s || !(k >= 0 && k < s.n) || !Number.isFinite(deg)) return false;
    const why = blocked(s);
    if (why) return refuse(why);
    if (s.ax[k].mode !== 'AUTO') return refuse(`J${k + 1} is in MANUAL mode. Switch it to AUTO first.`);
    const e = ensureRunning();
    if (e) return refuse(e);
    const r = cache.sim === s && cache.load === load(s) ? cache.r[k] : null, v = s.setTarget(k, deg); // the range is that of the last standstill
    return { v, why: s.lastLimit || (r && (v >= r.hi - 0.11 ? r.hiWhy : v <= r.lo + 0.11 ? r.loWhy : '')) || '' };
  }

  // ==================== simulation ====================
  // leaves replay and starts the simulation if necessary; returns the error text or null
  function ensureRunning() {
    const s = sim();
    if (!s) return 'No simulation is open.';
    if (App.Replay && App.Replay.active) App.Replay.exit();
    const e = s.running ? null : s.start();
    refresh();
    return e || null;
  }
  function startStop() {
    const s = sim();
    if (!s) return;
    if (!s.running) { const e = ensureRunning(); if (e) App.toast(e, 'error', 6000); return; }
    s.stop();
    if (runner.stopReq) runner.stop(); // a pending stop cannot finish without simulation ticks
    refresh();
  }
  async function reset() {
    const s = sim();
    if (!s) return;
    if (s.running && !(await App.Shell.confirm('Reset simulation', 'The simulation is running. Stop it, return to the home position and clear the recording?', 'Reset'))) return;
    if (sim() !== s) return;
    if (App.Replay && App.Replay.active) App.Replay.exit();
    ui.startSeq++; ui.starting = false;
    s.reset();
    if (App.state.viewer) App.state.viewer.setPose(s.q);
    refresh();
  }
  function setScale(v) {
    if (!SCALES.includes(+v)) return;
    ui.scale = +v;
    const s = sim(); if (s) s.timeScale = ui.scale;
    paintSegs();
  }

  // ==================== running the program ====================
  const CANCELLED = 'The start was cancelled.';
  // Returns the error text or null. Called programs are loaded from the library before every start;
  // a running program keeps the versions it was started with.
  async function begin(stepMode) {
    const s = sim(), p = ui.prog;
    if (!s) return 'No simulation is open.';
    if (!p) return ui.building ? 'The demo program is not ready yet.' : 'No program is loaded.';
    if (ui.starting) return 'The program is already being started.';
    if (runner.stopReq && s.running) return 'The program is still stopping.';
    if (!runner.active()) {
      const c = ui.parsed;
      if (c.errors.length) return `Line ${c.errors[0].line + 1}: ${c.errors[0].msg}`;
      let subs = [];
      if (c.ins.some(i => i.op === 'CALL')) {
        const seq = ++ui.startSeq;
        ui.starting = true; refresh();
        try { subs = (await App.Programs.closure(p)).list; } catch (e) { console.error(e); if (seq === ui.startSeq) return 'The called programs could not be loaded: ' + (e.message || e); }
        finally { if (seq === ui.startSeq) { ui.starting = false; refresh(); } }
        if (seq !== ui.startSeq || sim() !== s || ui.prog !== p || runner.active()) return CANCELLED;
      }
      runner.setSubs(subs.map(r => makeProg(s, r.id, r.name, r.src, r.pos)));
    }
    const e = ensureRunning() || runner.run(stepMode) || null;
    refresh();
    return e;
  }
  async function start(stepMode) {
    const s = sim();
    if (!s || ui.starting) return;
    const e = await begin(stepMode);
    if (e && e !== CANCELLED && sim() === s) App.toast(e, 'error', 6000);
  }
  const run = () => start(false), step = () => start(true);
  function hold() { if (sim()) runner.hold(); }
  function stop() {
    if (!sim()) return;
    if (ui.starting) { ui.starting = false; ui.startSeq++; refresh(); }
    runner.stop();
  }

  // dry run of a program from the present position, with jumps, calls and tools; → [{ progId, prog, line, msg }]
  async function check(a) {
    const s = sim(), known = a.id != null && validId(a.id) ? await App.Programs.get(a.id) : null;
    const prog = { id: a.id != null ? a.id : null, name: typeof a.name === 'string' && a.name ? a.name : known ? known.name : 'Program', robotId: s.rb.id, src: a.src.replace(/\r\n?/g, '\n'), pos: a.pos };
    const c = await App.Programs.closure(prog);
    if (sim() !== s) throw new Error('The simulation was closed in the meantime.');
    return (await PR.simulate(s.planner(s.ax.map(x => x.ref)), prog, c.list, { alive: () => sim() === s })).problems;
  }

  // ==================== program host ====================
  // present joint angles [deg]; tiny control errors beyond a soft limit are cut off so that the position stays usable
  function pose(s) {
    return Array.from(s.q, (x, k) => {
      const d = x * R2D, c = s.cfg[k], v = clamp(d, c.minDeg, c.maxDeg);
      return round3(Math.abs(v - d) < 0.2 ? v : d);
    });
  }
  // every command returns an error text, or an object with the results (or nothing)
  const CMDS = {
    load: a => loadId(a.id),
    dock: a => App.Shell.dockProgramming(typeof a.id === 'string' ? a.id : null), // the programming window moves into this window
    async run(a) {
      const id = a.id != null ? a.id : ui.prog && ui.prog.id;
      if (!id) return 'No program is loaded.';
      if (runner.active()) {
        if (!ui.prog || ui.prog.id !== id) return 'Another program is running. Stop it first.';
        if (a.line != null) return 'Stop the program before choosing another start line.';
        if (runner.state === 'run' && sim().running) return 'The program is already running.';
      } else {
        const e = await loadId(id); // always the version of the library
        if (e) return e;
        if (a.line != null && !runner.setLine(a.line)) return 'There is no instruction at or below this line.';
      }
      return begin(!!a.step);
    },
    hold, stop,
    pose() {
      const s = sim();
      if (App.Replay && App.Replay.active) return 'Close the replay first.';
      const P = App.Kin.tcp(s.rb, Array.from(s.q));
      return { q: pose(s), xyz: P.p.map(x => round3(x * 1000)), r: App.Cell.fromT({ R: P.R, t: P.p }).r };
    },
    goto(a) {
      const s = sim();
      if (!Array.isArray(a.q) || a.q.length !== s.n || !a.q.every(Number.isFinite)) return 'The position is not valid.';
      if (runner.active()) return GOTO_BUSY;
      return ensureRunning() || s.moveTo(a.q.slice());
    },
    async check(a) {
      if (!validProg(a, sim().n)) return 'The program is damaged.';
      return { problems: await check(a) };
    },
    // joint angles for a tool position; without r the tool points down
    solve(a) {
      const s = sim(), e = poseArgs(s, a) || (vec(a.p, 3, 20000) ? null : 'The position is not valid.') || (a.r == null || vec(a.r, 3, 360) ? null : 'The orientation is not valid.')
        || (a.near == null || vec(a.near, s.n, 36000) ? null : 'The starting position is not valid.');
      if (e) return e;
      const near = a.near ? a.near.slice() : pose(s), pl = s.planner(near), w = a.tool != null && a.tool !== pl.world.toolNo ? pl.setTool(a.tool) : null;
      if (w) return w;
      const F = frameT(pl, a.frame, pose(s)), T = App.Tf.compose(F, App.Cell.toT(a.p, a.r || [0, 0, 0])), goal = { p: T.t, R: a.r ? T.R : null };
      const free = PR.solve(pl, goal, near, { free: true }), q = free || PR.solve(pl, goal, near);
      if (!q) return 'The robot can\'t reach this position (out of reach or soft limit).';
      const hit = free ? null : pl.col.hit(q.map(x => x * D));
      return Object.assign({ q: q.map(round3) }, hit ? { warning: pl.col.text(hit) } : {});
    },
    // tool position for joint angles
    xyz(a) {
      const s = sim(), e = poseArgs(s, a) || (vec(a.q, s.n, 36000) ? null : 'The joint angles are not valid.');
      if (e) return e;
      const pl = s.planner(a.q.slice()), w = a.tool != null && a.tool !== pl.world.toolNo ? pl.setTool(a.tool) : null;
      if (w) return w;
      const F = frameT(pl, a.frame, pose(s)), P = App.Kin.tcp(pl.rb, a.q.map(x => x * D)), Rt = App.M.T(F.R);
      return App.Cell.fromT({ R: App.M.mul(Rt, P.R), t: App.M.mv(Rt, App.V.sub(P.p, F.t)) });
    },
    // all arm configurations that reach the tool position of q
    async configs(a) {
      const s = sim(), e = poseArgs(s, a) || (vec(a.q, s.n, 36000) ? null : 'The joint angles are not valid.');
      if (e) return e;
      if (!App.Config || !App.Config.list) return 'The arm configurations are not available.';
      if (a.tool == null || a.tool === s.world.toolNo) return { list: await App.Config.list(s, a.q.slice()) };
      const pl = s.planner(a.q.slice()), w = pl.setTool(a.tool);
      return w || { list: await App.Config.list(pl, a.q.slice()) };
    },
    scene() {
      const s = sim(), w = s.world, P = App.Kin.tcp(s.rb, Array.from(s.q)), c = App.Cell.clean(w.cell);
      // movable parts where they are now
      w.items.forEach(i => { const o = i.part && c.objects.find(x => x.id === i.id); if (o) Object.assign(o, App.Cell.fromT(i.T)); });
      return { robot: s.rb.name, reach: Math.round(s.rb.reach * 1000), text: App.Cell.text(c), objects: c.objects, frames: c.frames, tools: App.Tools.clean(w.tools), tool: w.toolNo, pose: App.Cell.fromT({ R: P.R, t: P.p }) };
    },
    cell() {
      const s = sim(), w = s.world, p = App.state.project;
      return { cell: App.Cell.clean(w.cell), robotId: s.rb.id, lengths: (p && p.lengths) || null, tools: App.Tools.clean(w.tools), tool: w.toolNo, q: pose(s) };
    },
    setCell(a) {
      if (!App.Auth.isEng()) return 'Log in as engineer to change the workstation.';
      if (!a.cell || typeof a.cell !== 'object') return 'The workstation is not valid.';
      if (runner.active() || ui.starting) return 'A program is running. Stop it before changing the workstation.';
      return App.Session.setCell(a.cell);
    },
  };
  const vec = (v, n, max) => Array.isArray(v) && v.length === n && v.every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= max);
  function poseArgs(s, a) {
    if (a.tool != null && !(Number.isInteger(a.tool) && a.tool >= 0 && a.tool <= s.world.tools.length)) return `Tool ${String(a.tool).slice(0, 10)} does not exist.`;
    if (a.frame != null && !frames(s).some(f => f.ref === a.frame)) return `The frame ${String(a.frame).slice(0, 10)} does not exist in this workstation.`;
    return null;
  }
  const frames = s => [{ ref: 'BASE', name: 'Base' }, { ref: 'TOOL', name: 'Tool' }].concat(((s.world && s.world.cell && s.world.cell.frames) || []).map(f => ({ ref: 'UF' + f.n, name: f.name })));
  // frame in base axes; TOOL is the present tool position of the robot
  function frameT(pl, ref, q) {
    if (ref == null || ref === 'BASE') return App.Tf.I();
    if (ref === 'TOOL') { const P = App.Kin.tcp(pl.rb, q.map(x => x * D)); return { R: P.R, t: P.p }; }
    return pl.world.frame(ref);
  }
  App.ProgHost = {
    status() {
      const s = sim(), p = ui.prog, w = s && s.world, c = s && runner.cur(), act = !!s && (runner.active() || ui.starting);
      return {
        curId: c ? c.id : null, ids: act ? runner.programs().map(x => x.id) : [], note: s ? runner.note : '',
        tool: w ? w.toolNo : 0, tools: w ? w.tools.map((t, i) => ({ n: i + 1, name: t.name, type: t.type, set: !!t.set })) : [], frames: s ? frames(s) : [], cell: w && w.cell ? w.cell.name : null,
        online: !!s, robotId: s ? s.rb.id : null, robotName: s ? s.rb.name : null, programId: s && p ? p.id : null,
        state: runner.state, active: act, line: s && runner.code ? runner.curLine() : -1, msg: runner.msg || '',
        simRunning: !!(s && s.running), estop: !!(s && s.estop), replay: !!(App.Replay && App.Replay.active),
      };
    },
    async call(cmd, args) {
      try {
        if (!Object.prototype.hasOwnProperty.call(CMDS, cmd)) return { ok: false, error: 'Unknown command.' };
        if (!sim()) return { ok: false, error: 'Open a simulation first.' };
        const r = await CMDS[cmd](args || {});
        return typeof r === 'string' ? { ok: false, error: r } : Object.assign({}, r, { ok: true });
      } catch (e) { console.error(e); return { ok: false, error: e.message || String(e) }; }
    },
  };

  // ==================== events ====================
  App.on('prog', () => { if (ui.pending && !runner.active()) reload(); refresh(); });
  App.on('programs', onPrograms);
  App.on('project', () => {
    if (!sim() && ui.prog) { setProg(null); ui.inLib = null; ui.list = []; ui.listSeq++; cache.sim = null; ui.starting = false; ui.startSeq++; ui.building = false; render(); } else refresh();
  });
  App.on('live', () => {
    const s = sim();
    if (!s) return;
    if (!s.running) runner.rest();
    if (ui.pending && !runner.active()) reload();
    refresh();
  });
  App.on('robot', () => { const s = sim(); cache.sim = null; if (s) s.timeScale = ui.scale; render(); });
  ['config', 'cell', 'tool'].forEach(ev => App.on(ev, () => { cache.sim = null; if (ev !== 'config') refresh(); }));

  App.Control = {
    build, loadProgram, getProgram, runner, setScale, get scale() { return ui.scale; },
    run, step, hold, stop, startStop, reset,
    range, atRest, moveAxis, ensureRunning, blocked, // shared with js/move.js, js/tree.js and js/tuning.js
    loadDemo,
  };
})();
