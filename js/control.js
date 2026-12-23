// Right window: simulation, program (choose and run) and moving the axes. Also the program host for the editor.
'use strict';
(function () {
  const { esc, fmt, R2D, D, clamp } = App, PR = App.Program;
  const SCALES = [0.1, 0.25, 0.5, 1, 2, 5], INCS = [0.1, 1, 5, 10];
  const GOTO_BUSY = 'A program is running. Stop it before moving the robot by hand.';
  const runner = new PR.Runner();
  const ui = {
    el: null, scale: 1, inc: 1, lastRefuse: 0,
    prog: null, parsed: null, src: [], inLib: null, pending: false, list: [], listSeq: 0, optHtml: '',
    rows: [], slide: null, slideT: 0,
  };
  const sim = () => App.state && App.state.sim;
  const $c = id => App.$('#ct-' + id, ui.el);
  const round3 = x => +x.toFixed(3);
  const degText = v => fmt(v, 1).replace('-', '−') + '°';
  const num = t => { const s = String(t).trim().replace(',', '.').replace('−', '-'); return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN; };

  // DOM writes only when something changed
  const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
  const setClass = (n, c) => { if (n.className !== c) n.className = c; };
  const setDis = (n, d) => { if (n.disabled !== !!d) n.disabled = !!d; };
  const setTitle = (n, t) => { if (n.title !== t) n.title = t; };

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
    ui.src = p ? p.src.split('\n') : [];
    runner.setProgram(p);
  }
  // called by the session when a robot was built; program: snapshot of the project, or null
  function loadProgram(program, demo) {
    const s = sim();
    if (!s) return;
    s.timeScale = ui.scale; cache.sim = null; ui.slide = null;
    let p = null, isDemo = false, isNew = false;
    try {
      if (program && validProg(program, s.n)) {
        const name = cleanName(program.name);
        isNew = !validId(program.id);
        p = makeProg(s, isNew ? newRecord(s, name, program.src, program.pos).id : program.id, name, program.src, program.pos);
      } else if (program) App.toast('The stored program is damaged and was not loaded.', 'error', 7000);
      else if (demo) { const r = sampleProgram(s); isDemo = true; p = makeProg(s, r.id, r.name, r.src, r.pos); }
    } catch (e) { console.error(e); App.toast('The program could not be loaded: ' + e.message, 'error', 7000); }
    ui.inLib = null;
    runner.stopReq = false;
    runner.attach(s);
    setProg(p);
    render();
    refreshList();
    if (p) syncLibrary(s, p, isDemo, isNew);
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
  const cache = { sim: null, q: [], r: [] };
  const fresh = s => cache.sim === s && cache.q.every((x, k) => Math.abs(x - s.q[k] * R2D) < 0.05);
  function range(k) {
    const s = sim();
    if (!s || !(k >= 0 && k < s.n)) return null;
    if (!fresh(s)) { cache.sim = s; cache.q = Array.from(s.q, x => x * R2D); cache.r = []; }
    if (!cache.r[k]) cache.r[k] = s.safeRange(k);
    return cache.r[k];
  }
  const peek = (s, k) => (fresh(s) ? cache.r[k] : null);
  const testing = s => s.ax.some(a => a.step), tuning = s => s.tuning != null && s.tuning >= 0;
  function atRest() {
    const s = sim();
    if (!s) return false;
    if (!s.running) return true;
    return !s.ext && !runner.active() && !testing(s) && !tuning(s)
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
        <div class="ct-lines"><span>Now</span><code id="ct-now"></code><span>Next</span><code id="ct-next"></code></div>
        <div class="ct-line"><span class="ct-lbl">Cycle</span><div class="seg ct-seg" id="ct-cycle" role="group" aria-label="Cycle"><button data-v="once">Single</button><button data-v="continuous">Continuous</button></div></div>
        <div class="ct-line"><label class="ct-lbl" for="ct-ov">Override</label><input type="range" id="ct-ov" min="1" max="100" step="1" value="100" title="Program speed in % of the programmed speed"><span class="ct-ovv" id="ct-ovv">100 %</span></div>
      </section>
      <section class="ct-sec">
        <div class="ct-head"><h3>Move axes</h3></div>
        <div class="ct-line"><span class="ct-lbl">Increment</span><div class="seg ct-seg" id="ct-inc" role="group" aria-label="Increment of the plus and minus buttons">${INCS.map(v => `<button data-v="${v}">${v}°</button>`).join('')}</div></div>
        <div class="ct-why" id="ct-why" role="status"></div>
        <div id="ct-axes"></div>
      </section>`;
    const click = (id, fn) => $c(id).addEventListener('click', () => fn());
    click('start', startStop); click('reset', reset);
    click('run', run); click('step', step); click('hold', hold); click('stop', stop);
    click('edit', () => (ui.prog ? App.Shell.openProgramming(ui.prog.id) : App.Shell.openProgramming()));
    const seg = (id, fn) => $c(id).addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) fn(b.dataset.v); });
    seg('scale', v => setScale(+v));
    seg('inc', v => { ui.inc = +v; paintSegs(); });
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
    bindAxes($c('axes'));
    paintSegs(); render();
  }
  function render() {
    if (!ui.el) return;
    renderList(); renderAxes(); refresh();
  }
  function paintSegs() {
    if (!ui.el) return;
    const mark = (id, v) => App.$$('button', $c(id)).forEach(b => {
      const on = b.dataset.v === String(v);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on));
    });
    mark('scale', ui.scale); mark('inc', ui.inc); mark('cycle', runner.cycle);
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
  const lineText = it => (it ? `${it.line + 1}  ${(ui.src[it.line] || '').trim()}` : '');
  // next instruction that does something: skips labels, follows jumps
  function nextIns(code, i) {
    for (let g = 0; g < 200; g++) {
      const it = code.ins[i];
      if (!it || it.op === 'END') { if (runner.cycle !== 'continuous' || !runner.active() || !code.ins.length) return null; i = 0; continue; }
      if (it.op === 'JUMP') { i = code.labels[it.label]; if (i == null) return null; continue; }
      if (it.op === 'LABEL' || it.op === 'NOP') { i++; continue; }
      return it;
    }
    return null;
  }
  function paintLines() {
    const code = runner.code || ui.parsed;
    let now = '—', next = '—';
    if (ui.prog && code) {
      const busy = !!(runner.motion || runner.timer), pc = runner.pc;
      if (busy) now = lineText(code.ins[pc]) || '—';
      next = lineText(nextIns(code, busy ? pc + ((runner.motion && runner.motion.span) || 1) : pc)) || 'End of program';
    }
    setText($c('now'), now); setTitle($c('now'), now); setText($c('next'), next); setTitle($c('next'), next);
  }

  // state of all controls
  function refresh() {
    if (!ui.el) return;
    const s = sim(), on = !!(s && s.running), act = runner.active(), st = runner.state, none = !s || !ui.prog;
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

    const paused = act && !on, stopping = act && !!runner.stopReq, line = runner.curLine() + 1;
    const label = none ? 'None' : paused ? 'Paused' : stopping ? 'Stopping' : ({ idle: 'Ready', run: runner.stepMode ? 'Step' : 'Running', hold: 'Hold', end: 'Finished', error: 'Error' }[st] || 'Ready');
    setText($c('state'), label); setClass($c('state'), 'ct-badge ' + (none ? '' : paused || stopping ? 'hold' : st));
    const bad = !none && !act && st !== 'error' && ui.parsed.errors[0];
    const msg = none ? (ui.list.length ? 'Choose a program to run.' : 'Press Edit to write a program.')
      : bad ? `Line ${bad.line + 1}: ${bad.msg}. Press Edit to correct it.`
        : paused ? `Paused at line ${line}. Press Run to continue.`
          : stopping ? 'Stopping…'
            : st === 'run' ? `Running line ${line}.`
              : st === 'hold' ? `On hold at line ${line}. Press Run to continue.`
                : st === 'end' ? 'Program finished.'
                  : runner.msg || 'Press Run to start.';
    setText($c('msg'), msg); setClass($c('msg'), 'ct-msg' + (st === 'error' || bad ? ' err' : ''));
    setDis($c('prog'), !s || act || (!ui.prog && !ui.list.length));
    setDis($c('edit'), !s);
    setDis($c('run'), none || stopping || (st === 'run' && on));
    setDis($c('step'), none || stopping || (act && st !== 'hold'));
    setDis($c('hold'), none || st !== 'run');
    setDis($c('stop'), none || (!act && st !== 'error'));
    paintLines();
  }

  // ==================== move axes ====================
  const jointName = (s, k) => { const n = String(s.rb.joints[k].name || ''); return n.toUpperCase() === 'J' + (k + 1) ? '' : n; };
  function renderAxes() {
    const s = sim(), box = $c('axes');
    if (!s) { box.innerHTML = ''; ui.rows = []; return; }
    box.innerHTML = s.rb.joints.map((_, k) => {
      const J = 'J' + (k + 1), n = jointName(s, k);
      return `<div class="ct-ax" data-k="${k}">
        <div class="ct-axh"><b>${J}</b><span class="ct-axn" title="${esc(n)}">${esc(n)}</span><span class="ct-pv" title="Present position"></span>
          <div class="seg ct-mode" role="group" aria-label="${J} mode"><button data-m="AUTO" title="Position control">AUTO</button><button data-m="MAN" title="Constant motor output, no position control">MANUAL</button></div></div>
        <div class="ct-axm"><button data-d="-1" aria-label="${J} minus">−</button><input type="range" step="0.1" aria-label="${J} target"><button data-d="1" aria-label="${J} plus">+</button>
          <div class="in"><input class="ct-num" type="text" inputmode="decimal" autocomplete="off" aria-label="${J} target value"><span class="u">°</span></div></div>
        <div class="ct-note"></div></div>`;
    }).join('');
    ui.rows = App.$$('.ct-ax', box).map(r => ({
      el: r, pv: App.$('.ct-pv', r), modes: App.$$('[data-m]', r), btns: App.$$('[data-d]', r), rng: App.$('input[type=range]', r),
      num: App.$('.ct-num', r), unit: App.$('.u', r), note: App.$('.ct-note', r), r: null, limit: '', limitV: null, drag: false,
    }));
    markSel(); paintAxes(true);
  }
  function markSel() { const sel = App.state.sel; ui.rows.forEach((r, k) => r.el.classList.toggle('on', k === sel)); }
  // why the axes can't be moved by hand now, or ''
  function blocked(s) {
    return s.estop ? 'Release the E-STOP to move the axes.' : s.ext || runner.active() ? 'The program controls the axes.'
      : testing(s) ? 'A controller test is running.' : tuning(s) ? 'Auto-tune is running.' : '';
  }
  const valueOf = (s, k) => (s.ax[k].mode === 'MAN' ? s.ax[k].manOut : s.ax[k].target);
  const numText = v => String(+v.toFixed(1));
  function paintAxes(force) {
    const s = sim();
    if (!s || !ui.el || ui.rows.length !== s.n) return;
    const why = blocked(s), act = document.activeElement;
    setText($c('why'), why); $c('why').hidden = !why;
    ui.rows.forEach((r, k) => {
      const man = s.ax[k].mode === 'MAN', c = s.cfg[k], v = valueOf(s, k), t = numText(v);
      setText(r.pv, degText(s.q[k] * R2D));
      r.modes.forEach(b => { const on = (b.dataset.m === 'MAN') === man; if (b.classList.contains('on') !== on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } setDis(b, why); });
      setText(r.unit, man ? '%' : '°');
      const lo = man ? -100 : r.r ? Math.ceil(r.r.lo * 10 - 1e-6) / 10 : c.minDeg, hi = man ? 100 : r.r ? Math.floor(r.r.hi * 10 + 1e-6) / 10 : c.maxDeg;
      const min = numText(Math.min(lo, hi)), max = numText(Math.max(lo, hi));
      if (r.rng.min !== min) r.rng.min = min;
      if (r.rng.max !== max) r.rng.max = max;
      if ((force || (!r.drag && !(ui.slide && ui.slide.k === k))) && r.rng.dataset.v !== t + min + max) { r.rng.dataset.v = t + min + max; r.rng.value = t; }
      if ((force || r.num !== act) && r.num.value !== t) r.num.value = t;
      [r.rng, r.num, r.btns[0], r.btns[1]].forEach(n => setDis(n, why));
      const lim = !man && r.limit && s.ax[k].target === r.limitV ? r.limit : '';
      const note = man ? 'Motor output in % of the torque limit. The position is not controlled.' : lim || `Range ${degText(+min)} to ${degText(+max)}`;
      setText(r.note, note); setClass(r.note, 'ct-note' + (lim ? ' lim' : ''));
      setTitle(r.note, !man && r.r ? `Minimum: ${r.r.loWhy}. Maximum: ${r.r.hiWhy}.` : '');
    });
  }
  // one range per call, only while the arm stands still and the window is visible
  function updateRanges() {
    const s = sim();
    if (!s || !ui.rows.length || !ui.el.clientWidth || !atRest()) return;
    for (let k = 0; k < ui.rows.length; k++) {
      const have = peek(s, k), r = ui.rows[k];
      if (have && r.r === have) continue;
      r.r = range(k);
      if (!have) return;
    }
  }
  function bindAxes(box) {
    const rowOf = e => { const el = e.target.closest('.ct-ax'); return el ? +el.dataset.k : -1; };
    const pick = e => { const k = rowOf(e); if (k >= 0 && App.state.sel !== k) App.Shell.select(k); };
    box.addEventListener('focusin', pick);
    box.addEventListener('click', e => {
      pick(e);
      const k = rowOf(e), s = sim(), d = e.target.closest('button[data-d]'), m = e.target.closest('button[data-m]');
      if (k < 0 || !s) return;
      if (d) setValue(k, round3(valueOf(s, k) + (+d.dataset.d) * ui.inc));
      else if (m && s.ax[k].mode !== m.dataset.m && !blocked(s)) { s.setMode(k, m.dataset.m); ui.rows[k].limit = ''; paintAxes(true); }
    });
    box.addEventListener('pointerdown', e => {
      const k = rowOf(e), s = sim();
      if (k < 0 || !s || e.target.type !== 'range' || e.target.disabled) return;
      ui.rows[k].drag = true;
      if (s.ax[k].mode !== 'MAN') { ui.rows[k].r = range(k); paintAxes(); }
    });
    ['pointerup', 'pointercancel'].forEach(ev => window.addEventListener(ev, () => ui.rows.forEach(r => { r.drag = false; })));
    box.addEventListener('input', e => {
      if (e.target.type !== 'range') return;
      const k = rowOf(e);
      if (ui.slide && ui.slide.k !== k) flushSlide();
      ui.slide = { k, v: +e.target.value };
      if (!ui.slideT) ui.slideT = setTimeout(flushSlide, 60); // each target is checked for collisions, so not on every mouse event
    });
    box.addEventListener('change', e => {
      const k = rowOf(e), s = sim();
      if (k < 0 || !s) return;
      if (e.target.type === 'range') { flushSlide(); e.target.dataset.v = ''; ui.rows[k].drag = false; paintAxes(); return; }
      const v = num(e.target.value);
      if (!Number.isFinite(v)) App.toast('Enter a number.', 'error');
      else if (e.target.value !== numText(valueOf(s, k))) setValue(k, v);
      paintAxes(true);
    });
    box.addEventListener('keydown', e => {
      if (!e.target.classList.contains('ct-num') || (e.key !== 'Enter' && e.key !== 'Escape')) return;
      const k = rowOf(e), s = sim();
      if (e.key === 'Escape' && s) e.target.value = numText(valueOf(s, k));
      e.preventDefault(); e.stopPropagation(); e.target.blur();
    });
  }
  function flushSlide() {
    clearTimeout(ui.slideT); ui.slideT = 0;
    const x = ui.slide; ui.slide = null;
    if (x && sim()) setValue(x.k, x.v);
  }
  function setValue(k, v) {
    const s = sim();
    if (s.ax[k].mode === 'MAN') { if (!blocked(s)) s.setManual(k, v); paintAxes(); } else moveAxis(k, v);
  }
  function refuse(msg) {
    const now = Date.now();
    if (now - ui.lastRefuse > 1500) { ui.lastRefuse = now; App.toast(msg, 'warn'); } // a dragged slider would flood the screen
    ui.rows.forEach(r => { r.drag = false; r.rng.dataset.v = ''; });
    paintAxes(true);
    return false;
  }
  // moves one axis under position control; starts the simulation if necessary
  function moveAxis(k, deg) {
    const s = sim();
    if (!s) return false;
    const why = blocked(s);
    if (why) return refuse(why);
    if (s.ax[k].mode !== 'AUTO') return refuse(`J${k + 1} is in MANUAL mode. Switch it to AUTO first.`);
    const e = ensureRunning();
    if (e) return refuse(e);
    const v = s.setTarget(k, deg), row = ui.rows[k];
    if (row) {
      const r = row.r, at = s.lastLimit || (r && (v >= r.hi - 0.11 ? r.hiWhy : v <= r.lo + 0.11 ? r.loWhy : ''));
      row.limit = at ? `Stops at ${degText(v)}: ${at}` : '';
      row.limitV = v;
      paintAxes();
    }
    return true;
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
    refresh(); paintAxes();
  }
  async function reset() {
    const s = sim();
    if (!s) return;
    if (s.running && !(await App.Shell.confirm('Reset simulation', 'The simulation is running. Stop it, return to the home position and clear the recording?', 'Reset'))) return;
    if (sim() !== s) return;
    if (App.Replay && App.Replay.active) App.Replay.exit();
    s.reset();
    ui.rows.forEach(r => { r.limit = ''; });
    if (App.state.viewer) App.state.viewer.setPose(s.q);
    refresh(); paintAxes(true);
  }
  function setScale(v) {
    if (!SCALES.includes(+v)) return;
    ui.scale = +v;
    const s = sim(); if (s) s.timeScale = ui.scale;
    paintSegs();
  }

  // ==================== running the program ====================
  // returns the error text or null
  function begin(stepMode) {
    const s = sim();
    if (!s) return 'No simulation is open.';
    if (!ui.prog) return 'No program is loaded.';
    if (runner.stopReq && s.running) return 'The program is still stopping.';
    if (!runner.active()) {
      const c = ui.parsed;
      if (c.errors.length) return `Line ${c.errors[0].line + 1}: ${c.errors[0].msg}`;
    }
    const e = ensureRunning() || runner.run(stepMode) || null;
    refresh(); paintAxes();
    return e;
  }
  const start = stepMode => { if (!sim()) return; const e = begin(stepMode); if (e) App.toast(e, 'error', 6000); };
  const run = () => start(false), step = () => start(true);
  function hold() { if (sim()) runner.hold(); }
  function stop() { if (sim()) runner.stop(); }

  // dry run of all motions in program order from the present position
  async function check(src, pos) {
    const s = sim(), c = PR.parse(src, pos), problems = [];
    if (c.errors.length) return c.errors.map(e => ({ line: e.line, msg: e.msg }));
    let q = s.ax.map(a => a.ref), t0 = performance.now();
    for (let i = 0; i < c.ins.length && problems.length < 5; i++) {
      const it = c.ins[i]; let r, end = it.p;
      if (it.op === 'MOVJ') r = PR.plan(s, 'MOVJ', q, pos[it.p], it.v);
      else if (it.op === 'MOVL' || it.role === 'start') r = PR.plan(s, 'MOVL', q, pos[it.p], it.v);
      else if (it.role === 'mid') { const e = c.ins[++i]; end = e.p; r = PR.plan(s, 'MOVC', q, pos[e.p], e.v, pos[it.p]); }
      else continue;
      if (r.error) problems.push({ line: it.line, msg: r.error });
      q = pos[end].slice();
      if (performance.now() - t0 > 30) { // long programs must not freeze the picture
        await new Promise(res => setTimeout(res, 0));
        if (sim() !== s) throw new Error('The simulation was closed in the meantime.');
        t0 = performance.now();
      }
    }
    return problems;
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
      return { q: pose(s), xyz: App.Kin.tcp(s.rb, Array.from(s.q)).p.map(x => round3(x * 1000)) };
    },
    goto(a) {
      const s = sim();
      if (!Array.isArray(a.q) || a.q.length !== s.n || !a.q.every(Number.isFinite)) return 'The position is not valid.';
      if (runner.active()) return GOTO_BUSY;
      return ensureRunning() || s.moveTo(a.q.slice());
    },
    async check(a) {
      if (!validProg(a, sim().n)) return 'The program is damaged.';
      return { problems: await check(a.src, a.pos) };
    },
  };
  App.ProgHost = {
    status() {
      const s = sim(), p = ui.prog;
      return {
        online: !!s, robotId: s ? s.rb.id : null, robotName: s ? s.rb.name : null, programId: s && p ? p.id : null,
        state: runner.state, active: !!s && runner.active(), line: s && runner.code ? runner.curLine() : -1, msg: runner.msg || '',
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
    if (!sim() && ui.prog) { setProg(null); ui.inLib = null; ui.list = []; ui.listSeq++; cache.sim = null; render(); } else refresh();
  });
  App.on('live', () => {
    if (!sim()) return;
    if (ui.pending && !runner.active()) reload();
    refresh();
    if (ui.el) { updateRanges(); paintAxes(); }
  });
  App.on('robot', () => { const s = sim(); cache.sim = null; if (s) s.timeScale = ui.scale; render(); });
  App.on('config', () => { cache.sim = null; ui.rows.forEach(r => { r.limit = ''; r.r = null; }); if (ui.el) paintAxes(); });
  App.on('select', markSel);

  App.Control = {
    build, loadProgram, getProgram, runner, setScale, get scale() { return ui.scale; },
    run, step, hold, stop, startStop, reset,
    range, atRest, moveAxis, // shared with js/tree.js and js/tuning.js
  };
})();
