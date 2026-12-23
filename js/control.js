// Right window: simulation control, robot program editor, teaching, positions and jogging.
'use strict';
(function () {
  const { esc, fmt, R2D, D } = App, PR = App.Program;
  const LH = 18, PAD = 4;                    // editor line height and top padding [px], same values in control.css
  const SCALES = [0.1, 0.25, 0.5, 1, 2, 5], INCS = [0.1, 1, 5, 10];
  const NAME_RE = /^[A-Z0-9_-]{1,16}$/;
  const EMPTY_SRC = "' New program\nEND\n";
  const runner = new PR.Runner();
  const ui = {
    el: null, prog: null, parsed: null, scale: 1, inc: 1, open: new Set(), lines: 0, lastLine: -1, lastRefuse: 0,
    speed: { MOVJ: '25.00', MOVL: '100.0', MOVC: '100.0' },
  };
  const sim = () => App.state && App.state.sim;
  const isEng = () => !!(App.Shell && App.Shell.isEng());
  const $c = id => App.$('#ct-' + id, ui.el);
  const round3 = x => +x.toFixed(3);

  // DOM writes only when something changed
  const setText = (n, t) => { if (n.textContent !== t) n.textContent = t; };
  const setClass = (n, c) => { if (n.className !== c) n.className = c; };
  const setDis = (n, d) => { if (n.disabled !== !!d) n.disabled = !!d; };
  const setHidden = (n, h) => { if (n.hidden !== !!h) n.hidden = !!h; };

  // ---------- program data ----------
  function makeProg(name, src, pos) {
    const s = sim();
    return { format: 'armctrl-program', version: 1, name, robotId: s ? s.rb.id : null, src: String(src).replace(/\r\n?/g, '\n'), pos };
  }
  function copyPos(pos) {
    const out = {};
    Object.keys(pos).forEach(k => { out[k] = Array.from(pos[k]); });
    return out;
  }
  function validProg(p, n) {
    if (!p || typeof p.src !== 'string' || !p.pos || typeof p.pos !== 'object') return false;
    return Object.entries(p.pos).every(([k, v]) => PR.PNAME.test(k) && Array.isArray(v) && v.length === n && v.every(Number.isFinite));
  }
  // demo program for the current robot: positions by inverse kinematics around the home pose
  function sampleProgram(s) {
    const rb = s.rb, K = App.Kin, home = Array.from(rb.home, x => round3(x * R2D)), pos = { P001: home };
    const H = K.tcp(rb, rb.home), sc = Math.min(1, rb.reach / 0.6);
    const lo = s.cfg.map(c => c.minDeg * D), hi = s.cfg.map(c => c.maxDeg * D);
    const pt = (dx, dy, dz) => {
      const r = K.ik(rb, { p: App.V.add(H.p, [dx * sc, dy * sc, dz * sc]), R: H.R }, rb.home, { lo, hi });
      return r.ok ? Array.from(r.q, x => round3(x * R2D)) : null;
    };
    const ok = (kind, from, to, v, via) => !PR.plan(s, kind, from, to, v, via).error;
    const a = pt(0, -0.1, -0.08), b = pt(0, 0.1, -0.08), c = pt(-0.1, 0, -0.08);
    let src = `' Demo program for ${String(rb.name).replace(/[\r\n]+/g, ' ')}\n' P001 = home position\n*START\nMOVJ P001 VJ=25.00\n`;
    if (a && b && c) {
      Object.assign(pos, { P002: a, P003: b, P004: c });
      src += ok('MOVL', home, a, 150) ? 'MOVL P002 V=150.0\n' : 'MOVJ P002 VJ=25.00\n';
      src += ok('MOVL', a, b, 120) && ok('MOVC', b, a, 120, c)
        ? "' semicircle: start P003, middle P004, end P002\nMOVC P003 V=120.0\nMOVC P004 V=120.0\nMOVC P002 V=120.0\n"
        : 'MOVJ P003 VJ=25.00\nMOVJ P004 VJ=25.00\n';
    } else {
      pos.P002 = home.map((x, k) => (k < 3 ? round3(App.clamp(x + 20, s.cfg[k].minDeg, s.cfg[k].maxDeg)) : x));
      src += 'MOVJ P002 VJ=25.00\n';
    }
    src += 'TIMER T=0.50\nMOVJ P001 VJ=50.00\nEND\n';
    return makeProg('DEMO', src, pos);
  }
  function loadProgram(program, demo) {
    const s = sim();
    if (!s) return;
    s.timeScale = ui.scale;
    if (program && validProg(program, s.n)) {
      const nm = String(program.name || '').trim().toUpperCase();
      ui.prog = makeProg(NAME_RE.test(nm) ? nm : 'JOB1', program.src, copyPos(program.pos));
    } else {
      if (program) App.toast('The stored program is damaged and was replaced by an empty one.', 'error', 7000);
      ui.prog = !program && demo ? sampleProgram(s) : makeProg('JOB1', EMPTY_SRC, {});
    }
    runner.stopReq = false;
    runner.attach(s);
    runner.setProgram(ui.prog);
    render();
  }
  function getProgram() {
    const p = ui.prog;
    return p ? { name: p.name, src: p.src, pos: copyPos(p.pos) } : null;
  }
  // after any change of name, text or positions
  function touched() { runner.setProgram(ui.prog); App.emit('changed'); }

  // ---------- view ----------
  const runBtn = (id, icon, label, title, cls) => `<button id="ct-${id}" class="ct-rb ${cls || ''}" title="${title}">${App.icon(icon)}<span>${label}</span></button>`;
  function build(el) {
    ui.el = el;
    el.classList.add('ct-root');
    el.innerHTML = `
      <div class="ct-sim">
        <div class="ct-head"><b>Simulation</b><span class="ct-time" id="ct-time" title="Simulation time">00:00:00.0</span><span id="ct-badge" class="ct-badge">STOPPED</span></div>
        <div class="ct-simbtns"><button id="ct-start" class="pri ct-start"></button><button id="ct-reset" class="ct-reset" title="Stop and return to the home position; clears the recording">${App.icon('reset')}<span>Reset</span></button></div>
        <div class="ct-line"><span class="lbl">Speed</span><div class="seg ct-seg" id="ct-scale" role="group" aria-label="Simulation speed">${SCALES.map(v => `<button data-v="${v}" title="Simulation runs at ${v} times real time">${v}x</button>`).join('')}</div></div>
      </div>
      <div class="ct-scroll">
        <div class="ct-prog">
          <div class="ct-head"><b>Program</b><input id="ct-name" class="ct-name" maxlength="16" spellcheck="false" aria-label="Program name" title="Program name (A–Z, 0–9, _ and -)"></div>
          <div class="ct-tools">
            <button class="sm" id="ct-new" title="New empty program">New</button>
            <button class="sm" id="ct-open" title="Open a program file">Open…</button>
            <button class="sm" id="ct-save" title="Save the program as a separate file">Save as file…</button>
            <button class="sm" id="ct-check" title="Check the syntax and plan every motion without moving the robot">Check</button>
          </div>
          <div class="ct-runbtns">
            ${runBtn('run', 'play', 'Run', 'Run the program from the marked line', 'pri')}
            ${runBtn('step', 'step', 'Step', 'Execute one instruction')}
            ${runBtn('hold', 'pause', 'Hold', 'Decelerate and pause; Run continues')}
            ${runBtn('stop', 'stop', 'Stop', 'Stop the program (the simulation keeps running)')}
            ${runBtn('top', 'top', 'To line 1', 'Set the program pointer to the first line')}
          </div>
          <div class="ct-line"><span class="lbl">Cycle</span><div class="seg ct-seg" id="ct-cycle" role="group" aria-label="Cycle mode"><button data-v="once">Single cycle</button><button data-v="continuous">Continuous</button></div></div>
          <div class="ct-line"><label class="lbl" for="ct-ov">Override</label><input type="range" id="ct-ov" min="1" max="100" step="1" value="100" title="Program speed in % of the programmed speed"><span class="ct-ovv" id="ct-ovv">100 %</span></div>
          <div class="ct-status"><span id="ct-state" class="ct-badge">READY</span><span id="ct-msg" class="ct-msg"></span></div>
        </div>
        <div class="ct-ro" id="ct-ro"><button id="ct-login" class="ct-link">Read-only – log in to edit</button></div>
        <div class="ct-edit">
          <div class="ct-gut" aria-hidden="true"><div id="ct-gut"></div></div>
          <div class="ct-code"><div class="ct-hl" id="ct-hl" hidden></div><textarea id="ct-src" spellcheck="false" autocomplete="off" autocapitalize="off" wrap="off" aria-label="Program text"></textarea></div>
        </div>
        <div class="ct-errs" id="ct-errs" hidden></div>
        <div class="ct-teach">
          <div class="ct-tline">
            <b>Teach</b>
            <select id="ct-ins" aria-label="Instruction type" title="Motion type of the line to insert"><option>MOVJ</option><option>MOVL</option><option>MOVC</option></select>
            <div class="in ct-spd" id="ct-spdbox"><input id="ct-spd" inputmode="decimal" aria-label="Speed"><span class="u" id="ct-spdu">%</span></div>
            <button class="sm ct-help" id="ct-help" title="Instruction help" aria-label="Instruction help">${App.icon('help')}</button>
          </div>
          <div class="ct-tools">
            <button class="sm" id="ct-teach" title="Store the present robot position as a new P### and insert a motion line below the cursor">Teach position</button>
            <button class="sm" id="ct-touch" title="Overwrite the position used on the cursor line with the present robot position">Touch up</button>
            <button class="sm" id="ct-timer" title="Insert a waiting time below the cursor">Insert TIMER</button>
          </div>
        </div>
        <section class="g ct-sec"><h4>Positions</h4><div class="ct-pos"><table>
          <thead><tr><th>Name</th><th class="n">X mm</th><th class="n">Y mm</th><th class="n">Z mm</th><th></th></tr></thead><tbody id="ct-pos"></tbody></table></div></section>
        <section class="g ct-sec cl"><h4>Jog</h4><div class="ct-jogs">
          <div class="ct-line"><span class="lbl">Increment</span><div class="seg ct-seg" id="ct-inc" role="group" aria-label="Jog increment">${INCS.map(v => `<button data-v="${v}">${v}°</button>`).join('')}</div></div>
          <div id="ct-jog"></div></div></section>
      </div>`;
    const click = (id, fn) => $c(id).addEventListener('click', () => fn());
    click('start', startStop); click('reset', reset);
    click('new', newProgram); click('open', openProgram); click('save', saveProgram); click('check', check);
    click('run', run); click('step', step); click('hold', hold); click('stop', stop);
    click('top', () => { if (!runner.resetPc()) App.toast('Stop the program first.', 'warn'); });
    click('teach', teach); click('touch', touchUp); click('timer', insertTimer); click('help', help);
    click('login', () => App.Shell.requireEng());
    const seg = (id, fn) => $c(id).addEventListener('click', e => { const b = e.target.closest('button[data-v]'); if (b) fn(b.dataset.v); });
    seg('scale', v => setScale(+v));
    seg('inc', v => { ui.inc = +v; paintSegs(); });
    seg('cycle', v => { runner.cycle = v; paintSegs(); });
    $c('ov').addEventListener('input', e => { runner.override = App.clamp(Math.round(+e.target.value), 1, 100); setText($c('ovv'), runner.override + ' %'); });

    const src = $c('src');
    src.addEventListener('input', onInput);
    src.addEventListener('scroll', paintScroll);
    const name = $c('name');
    name.addEventListener('change', () => {
      if (!ui.prog) return;
      const v = name.value.trim().toUpperCase();
      if (name.readOnly) { name.value = ui.prog.name; return; }
      if (!NAME_RE.test(v)) { App.toast('Program names use 1–16 characters: A–Z, 0–9, _ and -.', 'error'); name.value = ui.prog.name; return; }
      name.value = v;
      if (v !== ui.prog.name) { ui.prog.name = v; App.emit('changed'); }
    });
    $c('ins').addEventListener('change', paintSpeed);
    $c('spd').addEventListener('input', e => { ui.speed[$c('ins').value] = e.target.value; $c('spdbox').classList.remove('bad'); });
    $c('errs').addEventListener('click', e => { const b = e.target.closest('[data-l]'); if (b) gotoLine(+b.dataset.l, true); });
    $c('pos').addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const nm = b.dataset.p;
      if (b.dataset.act === 'go') goTo(nm);
      else if (b.dataset.act === 'del') deletePos(nm);
      else { if (ui.open.has(nm)) ui.open.delete(nm); else ui.open.add(nm); renderPositions(); }
    });
    const jog = $c('jog');
    jog.addEventListener('click', e => {
      const b = e.target.closest('button[data-d]'), s = sim();
      if (!b || !s) return;
      const k = +b.closest('.ct-jrow').dataset.k;
      jogTo(k, round3(s.ax[k].target + (+b.dataset.d) * ui.inc));
    });
    jog.addEventListener('input', e => { if (e.target.type === 'range') jogTo(+e.target.closest('.ct-jrow').dataset.k, +e.target.value); });
    paintSpeed(); paintSegs(); render();
  }

  function render() {
    if (!ui.el) return;
    const s = sim(), p = ui.prog;
    if (s && p) {
      const src = $c('src');
      $c('name').value = p.name;
      if (src.value !== p.src) { src.value = p.src; src.scrollTop = 0; src.scrollLeft = 0; }
      ui.lastLine = -1;
      reparse(); paintGutter(); renderPositions(); renderJog();
    }
    refresh();
  }
  function paintSegs() {
    if (!ui.el) return;
    const mark = (id, v) => App.$$('button', $c(id)).forEach(b => {
      const on = b.dataset.v === String(v);
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    });
    mark('scale', ui.scale); mark('inc', ui.inc); mark('cycle', runner.cycle);
  }
  function paintSpeed() {
    const kind = $c('ins').value;
    $c('spd').value = ui.speed[kind];
    $c('spdu').textContent = kind === 'MOVJ' ? '%' : 'mm/s';
    $c('spdbox').title = kind === 'MOVJ' ? 'Joint speed VJ, 0.01–100 % of the axis speed limits' : 'Path speed V, 0.1–2000 mm/s';
    $c('spdbox').classList.remove('bad');
  }
  function paintGutter() {
    const n = $c('src').value.split('\n').length;
    if (n !== ui.lines) {
      ui.lines = n;
      $c('gut').innerHTML = Array.from({ length: n }, (_, i) => `<div>${i + 1}</div>`).join('');
    }
    paintScroll();
  }
  function paintScroll() {
    $c('gut').style.transform = `translateY(${-$c('src').scrollTop}px)`;
    paintHl();
  }
  // line of the program pointer (before the first run: the first instruction)
  function pointerLine() {
    if (runner.code) return runner.curLine();
    const i = ui.parsed && ui.parsed.ins[0];
    return i ? i.line : -1;
  }
  function paintHl() {
    const hl = $c('hl'), line = ui.prog && sim() ? pointerLine() : -1;
    setHidden(hl, line < 0);
    if (line < 0) return;
    const top = (PAD + line * LH - $c('src').scrollTop) + 'px';
    if (hl.style.top !== top) hl.style.top = top;
    setClass(hl, 'ct-hl' + (runner.state === 'error' ? ' err' : runner.active() ? ' run' : ''));
  }
  // keep the running line visible
  function followLine() {
    const line = runner.active() ? pointerLine() : -1;
    if (line === ui.lastLine) return;
    ui.lastLine = line;
    if (line < 0) return;
    const src = $c('src'), y = line * LH;
    if (y < src.scrollTop || y + LH + PAD > src.scrollTop + src.clientHeight) src.scrollTop = Math.max(0, y - src.clientHeight / 2);
  }
  function showErrors(list) {
    const box = $c('errs');
    box.innerHTML = list.slice(0, 20).map(e => `<button data-l="${e.line}" title="Go to this line">Line ${e.line + 1}: ${esc(e.msg)}</button>`).join('')
      + (list.length > 20 ? `<div>… ${list.length - 20} more</div>` : '');
    box.hidden = !list.length;
  }
  function reparse() {
    ui.parsed = PR.parse(ui.prog.src, ui.prog.pos);
    showErrors(ui.parsed.errors);
    return ui.parsed;
  }
  function renderPositions() {
    const s = sim();
    if (!ui.el || !s || !ui.prog) return;
    const mm = x => fmt(Math.round(x * 10000) / 10 + 0, 1);
    $c('pos').innerHTML = Object.keys(ui.prog.pos).sort().map(nm => {
      const q = ui.prog.pos[nm], p = App.Kin.tcp(s.rb, q.map(x => x * D)).p, open = ui.open.has(nm);
      const joints = q.map((x, k) => `J${k + 1} ${fmt(x, 2)}°`);
      return `<tr><td><button class="ct-link" data-act="more" data-p="${nm}" aria-expanded="${open}" title="${joints.join('  ')}">${nm}</button></td>${p.map(x => `<td class="n">${mm(x)}</td>`).join('')}
        <td class="ct-acts"><button class="sm" data-act="go" data-p="${nm}" title="Move all axes to ${nm}">Go to</button><button class="sm ct-ibtn" data-act="del" data-p="${nm}" title="Delete ${nm}" aria-label="Delete ${nm}">${App.icon('trash')}</button></td></tr>`
        + (open ? `<tr class="ct-joints"><td colspan="5"><div>${joints.map(j => `<span>${j}</span>`).join('')}</div></td></tr>` : '');
    }).join('') || '<tr class="empty"><td colspan="5" class="ct-wrap">No positions yet. Jog the robot, then press Teach position.</td></tr>';
  }
  function renderJog() {
    const s = sim();
    if (!ui.el || !s) return;
    $c('jog').innerHTML = s.rb.joints.map((j, k) => `<div class="ct-jrow" data-k="${k}"><b title="${esc(j.name || '')}">J${k + 1}</b><button class="sm" data-d="-1" aria-label="J${k + 1} minus">−</button><input type="range" min="${s.cfg[k].minDeg}" max="${s.cfg[k].maxDeg}" step="0.1" aria-label="J${k + 1} target"><button class="sm" data-d="1" aria-label="J${k + 1} plus">+</button><span class="ct-jv"></span></div>`).join('');
    ui.jog = App.$$('.ct-jrow', $c('jog')).map(r => ({ rng: App.$('input', r), val: App.$('.ct-jv', r), t: null }));
    paintJog();
  }
  function paintJog() {
    const s = sim();
    if (!s || !ui.jog || ui.jog.length !== s.n) return;
    ui.jog.forEach((r, k) => {
      const t = s.ax[k].target;
      if (r.t !== t) { r.t = t; r.rng.value = t; }
      setText(r.val, fmt(s.q[k] * R2D, 2) + '°');
    });
  }

  // state of every control; writes to the DOM only on change
  function refresh() {
    if (!ui.el) return;
    const s = sim(), on = !!(s && s.running), act = runner.active(), st = runner.state, eng = isEng(), none = !s || !ui.prog;
    const rep = !!(App.Replay && App.Replay.active);
    // simulation block
    const b = !s ? ['STOPPED', ''] : s.estop ? ['E-STOP', ' error'] : rep ? ['REPLAY', ' end'] : on && act ? ['PROGRAM', ' run'] : on ? ['RUNNING', ' run'] : ['STOPPED', ''];
    setText($c('badge'), b[0]); setClass($c('badge'), 'ct-badge' + b[1]);
    setText($c('time'), App.fmtTime(s ? s.t : 0));
    const start = $c('start'), mode = on ? 'stop' : 'start';
    if (start.dataset.mode !== mode) {
      start.dataset.mode = mode;
      start.innerHTML = on ? `${App.icon('stop')}<span>Stop</span>` : `${App.icon('play')}<span>Start</span>`;
      start.title = on ? 'Stop the simulation' : 'Start the simulation';
    }
    setDis(start, !s); setDis($c('reset'), !s);
    // program block
    const paused = act && !on;
    const label = paused ? 'PAUSED' : ({ idle: 'READY', run: runner.stepMode ? 'STEP' : 'RUNNING', hold: runner.stopReq ? 'STOPPING' : 'HOLD', end: 'END', error: 'ERROR' }[st] || String(st).toUpperCase());
    setText($c('state'), label); setClass($c('state'), 'ct-badge ' + (paused ? 'hold' : st));
    let msg = paused ? 'Simulation stopped, press Run to continue' : runner.msg || 'Press Run to start the program';
    if (act && pointerLine() >= 0) msg += ` – line ${pointerLine() + 1}`;
    setText($c('msg'), msg); setClass($c('msg'), 'ct-msg' + (st === 'error' ? ' err' : ''));
    setDis($c('run'), none || (st === 'run' && on));
    setDis($c('step'), none || (act && st !== 'hold'));
    setDis($c('hold'), none || st !== 'run');
    setDis($c('stop'), none || (!act && st !== 'error'));
    setDis($c('top'), none || act);
    // editing
    const ro = none || act || !eng, src = $c('src');
    if (src.readOnly !== ro) { src.readOnly = ro; $c('name').readOnly = ro; src.classList.toggle('ro', ro); }
    setHidden($c('ro'), eng);
    paintHl(); followLine();
  }
  function live() { refresh(); if (ui.el) paintJog(); }

  // ---------- simulation ----------
  function leaveReplay() {
    if (!(App.Replay && App.Replay.active)) return false;
    App.Replay.exit(); return true;
  }
  // leaves replay and starts the simulation if necessary; false (with a message) when that is impossible
  function ensureRunning() {
    const s = sim();
    if (!s) return false;
    leaveReplay();
    const e = s.running ? null : s.start();
    if (e) App.toast(e, 'error', 6000);
    refresh();
    return !e;
  }
  function startStop() {
    const s = sim();
    if (!s) return;
    if (!s.running) { ensureRunning(); return; }
    s.stop();
    if (runner.stopReq) runner.stop(); // a pending stop cannot finish without simulation ticks
    refresh();
  }
  async function reset() {
    let s = sim();
    if (!s) return;
    if (s.running && !(await App.Shell.confirm('Reset simulation', 'The simulation is running. Stop it, return to the home position and clear the recording?', 'Reset'))) return;
    s = sim();
    if (!s) return;
    leaveReplay();
    s.reset();
    if (App.state.viewer) App.state.viewer.setPose(s.q);
    live();
  }
  function setScale(v) {
    if (!SCALES.includes(+v)) return;
    ui.scale = +v;
    const s = sim(); if (s) s.timeScale = ui.scale;
    paintSegs();
  }

  // ---------- running the program ----------
  function start(stepMode) {
    const s = sim();
    if (!s || !ui.prog) return;
    if (runner.stopReq && s.running) { App.toast('The program is still stopping.', 'warn'); return; }
    if (!runner.active()) {
      const c = reparse();
      if (c.errors.length) { App.toast(`Line ${c.errors[0].line + 1}: ${c.errors[0].msg}`, 'error', 6000); return; }
    }
    if (!ensureRunning()) return;
    const e = runner.run(stepMode);
    if (e) App.toast(e, 'error', 6000);
    refresh();
  }
  const run = () => start(false);
  const step = () => start(true);
  function hold() { if (sim()) runner.hold(); }
  function stop() { if (sim()) runner.stop(); }

  // syntax check and dry run of the motion planning, in program order from the present position
  function check() {
    const s = sim();
    if (!s || !ui.prog || !ui.el) return false;
    const c = reparse(), P = ui.prog.pos, problems = [];
    if (c.errors.length) { App.toast(`${c.errors.length} error(s) in the program, see the list below the editor.`, 'error'); return false; }
    let q = s.ax.map(a => a.ref);
    for (let i = 0; i < c.ins.length && problems.length < 5; i++) {
      const it = c.ins[i]; let r, end = it.p;
      if (it.op === 'MOVJ') r = PR.plan(s, 'MOVJ', q, P[it.p], it.v);
      else if (it.op === 'MOVL' || it.role === 'start') r = PR.plan(s, 'MOVL', q, P[it.p], it.v);
      else if (it.role === 'mid') { const e = c.ins[++i]; end = e.p; r = PR.plan(s, 'MOVC', q, P[e.p], e.v, P[it.p]); }
      else continue;
      if (r.error) problems.push({ line: it.line, msg: r.error });
      q = P[end].slice();
    }
    showErrors(problems);
    App.toast(problems.length ? `${problems.length} motion problem(s), see the list below the editor.` : 'Program checked: the syntax and all motions are OK.', problems.length ? 'error' : 'ok', 6000);
    return !problems.length;
  }

  // ---------- editing ----------
  // login if necessary, and no running program; every editing action passes here
  async function mayEdit() {
    if (!sim() || !ui.prog) return false;
    if (!(await App.Shell.requireEng())) return false;
    if (!sim() || !ui.prog) return false;
    if (runner.active()) { App.toast('Stop the program before editing.', 'warn'); return false; }
    refresh(); // unlocks the editor right after a login
    return true;
  }
  function onInput() {
    const src = $c('src');
    if (!ui.prog) return;
    if (runner.active()) { src.value = ui.prog.src; return; }
    if (src.value === ui.prog.src) return;
    ui.prog.src = src.value;
    touched(); reparse(); paintGutter(); refresh();
  }
  const cursorLine = () => { const src = $c('src'); return src.value.slice(0, src.selectionStart).split('\n').length - 1; };
  const lineStart = (lines, l) => { let p = 0; for (let i = 0; i < l; i++) p += lines[i].length + 1; return p; };
  function gotoLine(l, select) {
    const src = $c('src'), lines = src.value.split('\n');
    if (l >= lines.length) return;
    const p = lineStart(lines, l), end = p + lines[l].length;
    src.focus(); src.setSelectionRange(select ? p : end, end);
    const y = l * LH;
    if (y < src.scrollTop || y + LH + PAD > src.scrollTop + src.clientHeight) src.scrollTop = Math.max(0, y - src.clientHeight / 2);
  }
  // below the cursor line, but never behind the last END
  function insertLine(text) {
    const src = $c('src'), lines = src.value.split('\n'), isEnd = t => /^\s*END\s*$/i.test(t);
    const l = cursorLine();
    let at = isEnd(lines[l]) || (l === lines.length - 1 && !lines[l].trim()) ? l : l + 1, last = lines.length - 1;
    while (last >= 0 && !isEnd(lines[last])) last--;
    if (last >= 0 && at > last) at = last;
    const behind = at >= lines.length, p = behind ? src.value.length : lineStart(lines, at), ins = behind ? '\n' + text : text + '\n';
    const want = src.value.slice(0, p) + ins + src.value.slice(p);
    src.focus(); src.setSelectionRange(p, p);
    let done = false;
    try { done = document.execCommand('insertText', false, ins); } catch (e) { done = false; } // keeps the native undo history
    if (!done || src.value !== want) src.value = want;
    onInput();
    gotoLine(at);
  }
  // present joint angles [deg]; tiny control errors beyond a soft limit are cut off so that the position stays usable
  function pose(s) {
    return Array.from(s.q, (x, k) => {
      const d = x * R2D, c = s.cfg[k], v = App.clamp(d, c.minDeg, c.maxDeg);
      return round3(Math.abs(v - d) < 0.2 ? v : d);
    });
  }
  function replayBlocks() {
    if (!leaveReplay()) return false;
    App.toast('Replay closed. The robot is back at its present position, please repeat the command.', 'warn', 6000);
    return true;
  }
  async function teach() {
    if (!(await mayEdit()) || replayBlocks()) return;
    const kind = $c('ins').value, raw = $c('spd').value.trim().replace(',', '.'), v = raw === '' ? NaN : Number(raw);
    if (kind === 'MOVJ' ? !(v >= 0.01 && v <= 100) : !(v >= 0.1 && v <= 2000)) {
      $c('spdbox').classList.add('bad');
      App.toast(kind === 'MOVJ' ? 'VJ must be 0.01 … 100 %.' : 'V must be 0.1 … 2000 mm/s.', 'error'); return;
    }
    const nameOf = n => 'P' + String(n).padStart(3, '0');
    let i = 1; while (i <= 999 && ui.prog.pos[nameOf(i)]) i++;
    if (i > 999) { App.toast('All 999 positions are used.', 'error'); return; }
    const nm = nameOf(i);
    ui.prog.pos[nm] = pose(sim());
    renderPositions();
    insertLine(kind === 'MOVJ' ? `MOVJ ${nm} VJ=${v.toFixed(2)}` : `${kind} ${nm} V=${v.toFixed(1)}`);
    App.toast(`${nm} taught.`, 'ok');
  }
  async function insertTimer() { if (await mayEdit()) insertLine('TIMER T=1.00'); }
  function positionsChanged() { touched(); reparse(); renderPositions(); refresh(); }
  async function touchUp() {
    if (!(await mayEdit()) || replayBlocks()) return;
    const m = /\b(P\d{3})\b/i.exec(($c('src').value.split('\n')[cursorLine()] || '').replace(/^\s*'.*$/, ''));
    if (!m) { App.toast('Put the cursor on a line that uses a position (P###).', 'warn'); return; }
    const nm = m[1].toUpperCase(), prog = ui.prog;
    if (!(await App.Shell.confirm('Touch up', `Overwrite ${nm} with the present robot position?`, 'Overwrite'))) return;
    const s = sim();
    if (!s || ui.prog !== prog || runner.active()) return;
    prog.pos[nm] = pose(s);
    positionsChanged();
    s.log('EVENT', -1, `Program ${prog.name}: ${nm} touched up`);
  }
  async function deletePos(nm) {
    if (!(await mayEdit())) return;
    const prog = ui.prog, used = new RegExp(`^(?!\\s*').*\\b${nm}\\b`, 'im').test(prog.src);
    if (!(await App.Shell.confirm('Delete position', used ? `${nm} is used in the program. Delete it anyway?` : `Delete ${nm}?`, 'Delete'))) return;
    if (!sim() || ui.prog !== prog || runner.active()) return;
    delete prog.pos[nm]; ui.open.delete(nm);
    positionsChanged();
  }

  // ---------- jog ----------
  function refuse(msg) {
    const now = Date.now();
    if (now - ui.lastRefuse > 1500) { ui.lastRefuse = now; App.toast(msg, 'warn'); } // a dragged slider would flood the screen
    if (ui.jog) ui.jog.forEach(r => { r.t = null; });
    paintJog();
    return false;
  }
  function mayJog(axes) {
    const s = sim();
    if (!s) return false;
    if (s.ext || runner.active()) return refuse('A program is running. Stop it before moving the robot by hand.');
    if (s.ax.some(a => a.step)) return refuse('A step test is running.');
    const man = axes.find(k => s.ax[k].mode !== 'AUTO');
    if (man != null) return refuse(`J${man + 1} is in MANUAL mode. Switch it to AUTO first.`);
    if (s.estop) return refuse('Release the E-STOP first.');
    return ensureRunning();
  }
  function jogTo(k, deg) {
    if (!mayJog([k])) return;
    sim().setTarget(k, deg);
    paintJog();
  }
  function goTo(nm) {
    const s = sim(), q = ui.prog && ui.prog.pos[nm];
    if (!s || !q || !mayJog(q.map((_, k) => k))) return;
    const cut = q.findIndex((x, k) => Math.abs(s.setTarget(k, x) - x) > 1e-6);
    if (cut >= 0) App.toast(`${nm} is outside the soft limits of J${cut + 1}; the robot stops at the limit.`, 'warn', 6000);
    paintJog();
  }

  // ---------- files and help ----------
  function setProg(p) {
    ui.prog = p; ui.open.clear();
    touched(); render();
  }
  async function newProgram() {
    if (!(await mayEdit())) return;
    if (!(await App.Shell.confirm('New program', 'Replace the present program and its positions with an empty one? Save it as a file first if you want to keep it.', 'New program'))) return;
    if (!sim() || runner.active()) return;
    setProg(makeProg('JOB1', EMPTY_SRC, {}));
  }
  async function saveProgram() {
    const s = sim(), p = getProgram();
    if (!s || !p) return;
    const data = { format: 'armctrl-program', version: 1, name: p.name, robotId: s.rb.id, robotName: s.rb.name, savedAt: new Date().toISOString(), src: p.src, pos: p.pos };
    try {
      const f = await App.saveText(`${p.name}.job.json`, JSON.stringify(data, null, 2), 'application/json', 'json');
      if (f) { s.log('EVENT', -1, `Program ${p.name} saved (${f})`); App.toast(`Program saved: ${f}`, 'ok'); }
    } catch (e) { App.toast('The program could not be saved: ' + e.message, 'error', 6000); }
  }
  async function openProgram() {
    if (!(await mayEdit())) return;
    const files = await App.pickFiles({ accept: '.json' });
    if (!files.length) return;
    let d; try { d = JSON.parse(await files[0].text()); } catch (e) { App.toast('The file is not valid JSON.', 'error'); return; }
    const s = sim();
    if (!s || runner.active()) return;
    if (!d || d.format !== 'armctrl-program' || d.version !== 1) { App.toast('This file is not an ArmCtrl program.', 'error'); return; }
    if (d.robotId !== s.rb.id) { App.toast(`The program was taught on "${d.robotName || d.robotId}". Open a simulation with that robot.`, 'error', 7000); return; }
    const nm = String(d.name || '').toUpperCase();
    if (!validProg(d, s.n) || !NAME_RE.test(nm)) { App.toast('The program file is damaged (positions or name invalid).', 'error'); return; }
    setProg(makeProg(nm, d.src, copyPos(d.pos)));
    s.log('EVENT', -1, `Program ${nm} opened (${files[0].name})`);
    App.toast(`Program ${nm} opened.`, 'ok');
  }
  const HELP = [
    ['MOVJ P001 VJ=25.00', 'Joint motion. VJ: 0.01–100 % of the axis speed limits. Fastest and always possible.'],
    ['MOVL P002 V=150.0', 'Straight line of the tool point. V: 0.1–2000 mm/s.'],
    ['MOVC P003 V=120.0', 'Circular arc. Needs 3, 5, 7 … MOVC lines in a row: start, middle, end, then middle, end …'],
    ['TIMER T=0.50', 'Wait. T: 0.01–600 s.'],
    ['*LABEL', 'Jump target, up to 12 characters A–Z, 0–9, _.'],
    ['JUMP *LABEL', 'Continue at the label.'],
    ['NOP', 'Does nothing.'],
    ['END', 'End of the program.'],
    ["' text", 'Comment.'],
  ];
  function help() {
    return App.Shell.modal('Program instructions',
      `<table class="ct-helptab"><thead><tr><th>Instruction</th><th>Meaning</th></tr></thead><tbody>${HELP.map(r => `<tr><td><code>${esc(r[0])}</code></td><td class="ct-wrap">${esc(r[1])}</td></tr>`).join('')}</tbody></table>
       <p class="hint">Teach position stores the present pose as P### and inserts the motion line below the cursor.</p>`,
      [{ label: 'Close', value: true, pri: true }]);
  }

  // ---------- events ----------
  App.on('prog', refresh);
  App.on('user', refresh);
  App.on('project', refresh);
  App.on('live', live);
  App.on('robot', () => { const s = sim(); if (s) s.timeScale = ui.scale; });
  App.on('config', () => { if (ui.el && ui.prog) renderJog(); }); // the soft limits may have changed

  App.Control = {
    build, loadProgram, getProgram, runner, setScale, get scale() { return ui.scale; },
    run, step, hold, stop, startStop, reset, check, newProgram, openProgram, saveProgram,
  };
})();
