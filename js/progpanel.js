// Program panel: job editor with line numbers, teaching, positions, jogging and run controls.
'use strict';
(function () {
  const { $, esc, fmt, R2D, D } = App, S = App.Store, PR = App.Program;
  const LH = 18; // editor line height [px]
  const runner = new PR.Runner();
  const ui = { el: null, prog: null };
  const sim = () => App.state.sim;
  const isEng = () => App.UI.isEng();
  const NAME_RE = /^[A-Z0-9_-]{1,16}$/;

  // ---------- program storage ----------
  const key = id => 'prog.' + id;
  function store() { const s = sim(); if (s && ui.prog) S.ls.set(key(s.rb.id), ui.prog); }
  function validProg(p, n) {
    if (!p || typeof p.src !== 'string' || typeof p.pos !== 'object' || !p.pos) return false;
    return Object.entries(p.pos).every(([k, v]) => PR.PNAME.test(k) && Array.isArray(v) && v.length === n && v.every(Number.isFinite));
  }
  // demo program built for the current robot (positions found by inverse kinematics around the home pose)
  function sampleProgram(s) {
    const rb = s.rb, home = rb.home.map(x => +(x * R2D).toFixed(3)), K = App.Kin;
    const pos = { P001: home }, H = K.tcp(rb, rb.home);
    const lo = s.cfg.map(c => c.minDeg * D), hi = s.cfg.map(c => c.maxDeg * D);
    const R0 = H.R, sc = Math.min(1, rb.reach / 0.6);
    const pt = (dx, dy, dz) => {
      const r = K.ik(rb, { p: App.V.add(H.p, [dx * sc, dy * sc, dz * sc]), R: R0 }, rb.home, { lo, hi });
      return r.ok ? r.q.map(x => +(x * R2D).toFixed(3)) : null;
    };
    const a = pt(0, -0.1, -0.08), b = pt(0, 0.1, -0.08), c = pt(-0.1, 0, -0.08);
    let src = `' Demo program for ${rb.name}\n' P001 = home position\n*START\nMOVJ P001 VJ=25.00\n`;
    if (a && b && c) {
      Object.assign(pos, { P002: a, P003: b, P004: c });
      src += `MOVL P002 V=150.0\n' semicircle: start P003, middle P004, end P002\nMOVC P003 V=120.0\nMOVC P004 V=120.0\nMOVC P002 V=120.0\nTIMER T=0.50\nMOVJ P001 VJ=50.00\n`;
    } else {
      const q2 = home.map((x, k) => (k < 3 ? +(Math.min(Math.max(x + 20, s.cfg[k].minDeg), s.cfg[k].maxDeg)).toFixed(3) : x));
      pos.P002 = q2; src += `MOVJ P002 VJ=25.00\nTIMER T=0.50\nMOVJ P001 VJ=50.00\n`;
    }
    src += 'END\n';
    // keep only what really plans without errors (MOVL/MOVC may not fit every robot)
    return { format: 'armctrl-program', version: 1, name: 'DEMO', robotId: rb.id, src, pos };
  }
  function loadForRobot() {
    const s = sim(), saved = S.ls.get(key(s.rb.id), null);
    ui.prog = validProg(saved, s.n) ? Object.assign({ name: 'JOB1' }, saved, { robotId: s.rb.id }) : sampleProgram(s);
    runner.attach(s);
    runner.setProgram(ui.prog);
    render();
  }

  // ---------- rendering ----------
  function build(el) {
    ui.el = el;
    el.innerHTML = `
      <div class="pg-bar">
        <label class="lbl">Job</label><input id="pgName" class="tin" maxlength="16" title="Job name (A–Z, 0–9, _ and -)">
        <button class="sm" id="pgNew" title="New empty job (engineer)">New</button>
        <button class="sm" id="pgOpen" title="Open a job file (engineer)">Open…</button>
        <button class="sm" id="pgSave" title="Save the job to a file">Save…</button>
        <button class="sm" id="pgCheck" title="Check syntax and positions">Check</button>
      </div>
      <div class="pg-edit"><div class="pg-gut" id="pgGut"></div><div class="pg-hl" id="pgHl"></div><textarea id="pgSrc" spellcheck="false" wrap="off"></textarea></div>
      <div class="pg-errs" id="pgErrs"></div>
      <div class="pg-bar">
        <select id="pgIns" title="Interpolation of the instruction to insert"><option>MOVJ</option><option>MOVL</option><option>MOVC</option></select>
        <div class="in sm"><input id="pgSpd" value="25.00"><span class="u" id="pgSpdU">VJ %</span></div>
        <button class="sm" id="pgTeach" title="Store the present robot position as a new P### and insert a motion line below the cursor (engineer)">Teach + insert</button>
        <button class="sm" id="pgTouch" title="Overwrite the position used on the cursor line with the present robot position (engineer)">Touch-up</button>
        <button class="sm" id="pgTimer" title="Insert a TIMER line (engineer)">TIMER</button>
      </div>
      <div class="pg-run">
        <button id="pgRun" class="pri" title="Run the job from the current line">▶ Run</button>
        <button id="pgStep" title="Execute one instruction">⏭ Step</button>
        <button id="pgHold" title="Hold: decelerate and pause">⏸ Hold</button>
        <button id="pgStop" title="Stop the job">■ Stop</button>
        <button id="pgTop" title="Set the program pointer to the first line">⤒ Line 1</button>
        <select id="pgCycle" title="Cycle mode"><option value="once">Single cycle</option><option value="continuous">Continuous</option></select>
      </div>
      <div class="pg-run">
        <span class="lbl">Override</span><input type="range" id="pgOv" min="1" max="100" value="100"><b id="pgOvV">100 %</b>
        <span class="pg-state" id="pgState">IDLE</span>
      </div>
      <div class="msg" id="pgMsg"></div>
      <details class="pg-sec" id="pgPosSec" open><summary>Positions</summary><div class="scroll pg-pos"><table><thead id="pgPosH"></thead><tbody id="pgPos"></tbody></table></div></details>
      <details class="pg-sec" id="pgJogSec"><summary>Jog (joint)</summary><div id="pgJog"></div>
        <div class="pg-bar"><span class="lbl">Increment</span><select id="pgJogInc"><option>0.1</option><option selected>1</option><option>5</option><option>10</option></select><span class="hint">Jogging needs a running simulation (START)</span></div></details>`;
    const src = $('#pgSrc', el);
    src.addEventListener('input', () => { if (runner.active()) return; ui.prog.src = src.value; runner.setProgram(ui.prog); store(); paintEditor(); markErrors(false); });
    src.addEventListener('scroll', () => { $('#pgGut', el).scrollTop = src.scrollTop; paintHl(); });
    src.addEventListener('keydown', e => { if (e.key === 'Tab') { e.preventDefault(); } });
    src.addEventListener('click', paintHl); src.addEventListener('keyup', paintHl);
    $('#pgName', el).addEventListener('change', e => {
      const v = e.target.value.trim().toUpperCase();
      if (!NAME_RE.test(v)) { App.toast('Job names use 1–16 characters A–Z, 0–9, _ and -.', 'error'); e.target.value = ui.prog.name; return; }
      ui.prog.name = v; e.target.value = v; store();
    });
    $('#pgNew', el).addEventListener('click', () => newProgram());
    $('#pgOpen', el).addEventListener('click', () => openProgram());
    $('#pgSave', el).addEventListener('click', () => saveProgram());
    $('#pgCheck', el).addEventListener('click', () => check(true));
    $('#pgIns', el).addEventListener('change', e => { $('#pgSpd', el).value = e.target.value === 'MOVJ' ? '25.00' : '100.0'; $('#pgSpdU', el).textContent = e.target.value === 'MOVJ' ? 'VJ %' : 'V mm/s'; });
    $('#pgTeach', el).addEventListener('click', teach);
    $('#pgTouch', el).addEventListener('click', touchUp);
    $('#pgTimer', el).addEventListener('click', () => insertLine('TIMER T=1.00'));
    $('#pgRun', el).addEventListener('click', () => run(false));
    $('#pgStep', el).addEventListener('click', () => run(true));
    $('#pgHold', el).addEventListener('click', () => runner.hold());
    $('#pgStop', el).addEventListener('click', () => runner.stop());
    $('#pgTop', el).addEventListener('click', () => { if (!runner.resetPc()) App.toast('Stop the job first.', 'warn'); });
    $('#pgCycle', el).addEventListener('change', e => { runner.cycle = e.target.value; });
    $('#pgOv', el).addEventListener('input', e => { setOverride(+e.target.value); });
    App.on('prog', () => { refresh(); });
  }
  function setOverride(v) {
    runner.override = Math.min(100, Math.max(1, Math.round(v)));
    if (ui.el) { $('#pgOv', ui.el).value = runner.override; $('#pgOvV', ui.el).textContent = runner.override + ' %'; }
  }
  function render() {
    if (!ui.el || !ui.prog) return;
    const el = ui.el, s = sim();
    $('#pgName', el).value = ui.prog.name;
    $('#pgSrc', el).value = ui.prog.src;
    $('#pgHl', el).style.display = 'none';
    // positions table header
    $('#pgPosH', el).innerHTML = `<tr><th>Pos</th>${s.rb.joints.map((_, k) => `<th class="n">J${k + 1}</th>`).join('')}<th class="n">X</th><th class="n">Y</th><th class="n">Z [mm]</th><th></th></tr>`;
    $('#pgJog', el).innerHTML = s.rb.joints.map((j, k) => `<div class="jog" data-k="${k}"><b>J${k + 1}</b><button class="sm" data-d="-1">−</button><input type="range" min="${s.cfg[k].minDeg}" max="${s.cfg[k].maxDeg}" step="0.1"><button class="sm" data-d="1">+</button><span class="v"></span></div>`).join('');
    el.querySelectorAll('.jog').forEach(row => {
      const k = +row.dataset.k, rng = row.querySelector('input');
      rng.addEventListener('input', () => jogTo(k, +rng.value));
      row.querySelectorAll('button').forEach(b => b.addEventListener('click', () => jogTo(k, sim().ax[k].target + (+b.dataset.d) * +$('#pgJogInc', el).value)));
    });
    paintEditor(); renderPositions(); markErrors(false); refresh();
  }
  function jogTo(k, deg) {
    const s = sim();
    if (s.ext) { App.toast('A program is running — stop it before jogging.', 'warn'); return; }
    if (s.ax[k].mode !== 'AUTO') { App.toast(`J${k + 1} is in MANUAL mode.`, 'warn'); return; }
    s.setTarget(k, deg); App.emit('changed');
  }
  function paintEditor() {
    const el = ui.el, src = $('#pgSrc', el), n = src.value.split('\n').length;
    $('#pgGut', el).innerHTML = Array.from({ length: n }, (_, i) => `<div>${String(i + 1).padStart(3, '0')}</div>`).join('') + '<div>&nbsp;</div>';
    $('#pgGut', el).scrollTop = src.scrollTop;
    paintHl();
  }
  function paintHl() {
    const el = ui.el; if (!el) return;
    const hl = $('#pgHl', el), src = $('#pgSrc', el), line = runner.code && (runner.active() || runner.state === 'idle' || runner.state === 'error') ? runner.curLine() : -1;
    if (line < 0 || runner.state === 'end') { hl.style.display = 'none'; return; }
    hl.style.display = 'block';
    hl.style.top = (4 + line * LH - src.scrollTop) + 'px';
    hl.className = 'pg-hl ' + (runner.state === 'error' ? 'err' : runner.active() ? 'run' : '');
  }
  function renderPositions() {
    const s = sim(), el = ui.el, names = Object.keys(ui.prog.pos).sort();
    $('#pgPos', el).innerHTML = names.length ? names.map(nm => {
      const q = ui.prog.pos[nm], p = App.Kin.tcp(s.rb, q.map(x => x * D)).p;
      return `<tr><td><b>${nm}</b></td>${q.map(x => `<td class="n">${fmt(x, 2)}</td>`).join('')}${p.map(x => `<td class="n">${fmt(x * 1000, 1)}</td>`).join('')}
        <td><button class="sm" data-go="${nm}" title="Move all axes to this position (joint jog)">Go</button> <button class="sm" data-del="${nm}" title="Delete (engineer)">✕</button></td></tr>`;
    }).join('') : `<tr class="empty"><td colspan="${s.n + 5}">No positions. Jog the robot and use Teach + insert.</td></tr>`;
    el.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
      const q = ui.prog.pos[b.dataset.go], s2 = sim();
      if (s2.ext) { App.toast('A program is running.', 'warn'); return; }
      if (!s2.running) App.toast('Press START to move the robot.', 'warn');
      q.forEach((x, k) => s2.setTarget(k, x));
    }));
    el.querySelectorAll('[data-del]').forEach(b => { b.disabled = !isEng(); b.addEventListener('click', async () => {
      const nm = b.dataset.del;
      if (new RegExp(`\\b${nm}\\b`, 'i').test(ui.prog.src) && !(await App.UI.confirm('Delete position', `${nm} is used in the job. Delete it anyway?`, 'Delete'))) return;
      delete ui.prog.pos[nm]; store(); runner.setProgram(ui.prog); renderPositions(); markErrors(false);
    }); });
  }
  function markErrors(toast) {
    const el = ui.el, c = PR.parse(ui.prog.src, ui.prog.pos);
    $('#pgErrs', el).innerHTML = c.errors.slice(0, 6).map(e => `<div data-l="${e.line}">Line ${e.line + 1}: ${esc(e.msg)}</div>`).join('') + (c.errors.length > 6 ? `<div>… ${c.errors.length - 6} more</div>` : '');
    el.querySelectorAll('#pgErrs [data-l]').forEach(d => d.addEventListener('click', () => gotoLine(+d.dataset.l)));
    if (toast) App.toast(c.errors.length ? `${c.errors.length} error(s) in the job.` : 'No errors found.', c.errors.length ? 'error' : 'ok');
    return c;
  }
  function gotoLine(l) {
    const src = $('#pgSrc', ui.el), lines = src.value.split('\n');
    let pos = 0; for (let i = 0; i < l; i++) pos += lines[i].length + 1;
    src.focus(); src.setSelectionRange(pos, pos + (lines[l] || '').length);
    src.scrollTop = Math.max(0, l * LH - src.clientHeight / 2);
  }
  function check(toast) {
    const c = markErrors(false);
    if (c.errors.length) { if (toast) App.toast(`${c.errors.length} error(s) in the job.`, 'error'); return false; }
    // dry-run the motion planning from the start of the job
    const s = sim(), P = ui.prog.pos;
    let q = s.ax.map(a => a.ref), problems = [];
    for (let i = 0; i < c.ins.length && problems.length < 3; i++) {
      const it = c.ins[i]; let r = null;
      if (it.op === 'MOVJ') r = PR.plan(s, 'MOVJ', q, P[it.p], it.v);
      else if (it.op === 'MOVL' || it.role === 'start') r = PR.plan(s, 'MOVL', q, P[it.p], it.v);
      else if (it.role === 'mid') { const e = c.ins[i + 1]; r = PR.plan(s, 'MOVC', q, P[e.p], e.v, P[it.p]); i++; }
      if (!r) continue;
      if (r.error) problems.push(`Line ${it.line + 1}: ${r.error}`);
      else q = r.traj.qs[r.traj.qs.length - 1].slice();
    }
    $('#pgErrs', ui.el).innerHTML = problems.map(p => `<div>${esc(p)}</div>`).join('');
    if (toast) App.toast(problems.length ? `${problems.length} motion problem(s) — see the list below the editor.` : 'Job checked: syntax and all motions are OK (planned from the present position, in program order).', problems.length ? 'error' : 'ok', 6000);
    return !problems.length;
  }

  // ---------- editing ----------
  function cursorLine() { const src = $('#pgSrc', ui.el); return src.value.slice(0, src.selectionStart).split('\n').length - 1; }
  function insertLine(text) {
    if (!isEng()) { App.toast('Engineer access required.', 'warn'); return; }
    if (runner.active()) { App.toast('Stop the job before editing.', 'warn'); return; }
    const src = $('#pgSrc', ui.el), lines = src.value.replace(/\n$/, '').split('\n'), l = Math.min(cursorLine(), lines.length - 1);
    const at = lines[l] && /^\s*END\s*$/i.test(lines[l]) ? l : l + 1;
    lines.splice(at, 0, text);
    ui.prog.src = lines.join('\n') + '\n'; store(); runner.setProgram(ui.prog);
    src.value = ui.prog.src; paintEditor(); markErrors(false); gotoLine(at);
  }
  const pose = () => Array.from(sim().q, x => +(x * R2D).toFixed(3));
  function teach() {
    if (!isEng()) { App.toast('Engineer access required.', 'warn'); return; }
    const kind = $('#pgIns', ui.el).value, v = Number($('#pgSpd', ui.el).value.replace(',', '.'));
    if (kind === 'MOVJ' ? !(v >= 0.01 && v <= 100) : !(v >= 0.1 && v <= 2000)) { App.toast(kind === 'MOVJ' ? 'VJ must be 0.01 … 100 %.' : 'V must be 0.1 … 2000 mm/s.', 'error'); return; }
    if (runner.active()) { App.toast('Stop the job before teaching.', 'warn'); return; }
    let i = 1; while (ui.prog.pos['P' + String(i).padStart(3, '0')]) i++;
    if (i > 999) { App.toast('All 999 positions are used.', 'error'); return; }
    const nm = 'P' + String(i).padStart(3, '0');
    ui.prog.pos[nm] = pose(); renderPositions();
    insertLine(kind === 'MOVJ' ? `MOVJ ${nm} VJ=${v.toFixed(2)}` : `${kind} ${nm} V=${v.toFixed(1)}`);
    App.toast(`${nm} taught.`, 'ok');
  }
  async function touchUp() {
    if (!isEng()) { App.toast('Engineer access required.', 'warn'); return; }
    if (runner.active()) { App.toast('Stop the job first.', 'warn'); return; }
    const line = $('#pgSrc', ui.el).value.split('\n')[cursorLine()] || '', m = /\b(P\d{3})\b/i.exec(line);
    if (!m) { App.toast('Put the cursor on a line that uses a position (P###).', 'warn'); return; }
    const nm = m[1].toUpperCase();
    if (!(await App.UI.confirm('Touch-up', `Overwrite ${nm} with the present robot position?`, 'Overwrite'))) return;
    ui.prog.pos[nm] = pose(); store(); runner.setProgram(ui.prog); renderPositions(); markErrors(false);
    sim().log('EVENT', -1, `Job ${ui.prog.name}: ${nm} touched up`);
  }

  // ---------- file operations ----------
  async function newProgram() {
    if (!isEng()) { App.toast('Engineer access required.', 'warn'); return; }
    if (runner.active()) { App.toast('Stop the job first.', 'warn'); return; }
    if (!(await App.UI.confirm('New job', 'Replace the present job with an empty one? Save it first if you want to keep it.', 'New job'))) return;
    ui.prog = { format: 'armctrl-program', version: 1, name: 'JOB1', robotId: sim().rb.id, src: "' New job\nEND\n", pos: {} };
    store(); runner.setProgram(ui.prog); render();
  }
  async function saveProgram() {
    const s = sim(), data = Object.assign({ format: 'armctrl-program', version: 1 }, ui.prog, { robotId: s.rb.id, robotName: s.rb.name, savedAt: new Date().toISOString() });
    const name = await App.saveText(`${ui.prog.name}.job.json`, JSON.stringify(data, null, 2), 'application/json', 'json');
    if (name) { s.log('EVENT', -1, `Job ${ui.prog.name} saved (${name})`); App.toast(`Job saved: ${name}`, 'ok'); }
  }
  async function openProgram() {
    if (!isEng()) { App.toast('Engineer access required.', 'warn'); return; }
    if (runner.active()) { App.toast('Stop the job first.', 'warn'); return; }
    const files = await App.pickFiles({ accept: '.json' });
    if (!files.length) return;
    let d; try { d = JSON.parse(await files[0].text()); } catch (e) { App.toast('The file is not valid JSON.', 'error'); return; }
    const s = sim();
    if (!d || d.format !== 'armctrl-program' || d.version !== 1) { App.toast('This file is not an ArmCtrl job (armctrl-program, version 1).', 'error'); return; }
    if (d.robotId !== s.rb.id) { App.toast(`The job was taught on "${d.robotName || d.robotId}". Load that robot first.`, 'error', 7000); return; }
    if (!validProg(d, s.n) || !NAME_RE.test(String(d.name || '').toUpperCase())) { App.toast('The job file is damaged (positions or name invalid).', 'error'); return; }
    ui.prog = { format: 'armctrl-program', version: 1, name: String(d.name).toUpperCase(), robotId: s.rb.id, src: d.src, pos: d.pos };
    store(); runner.setProgram(ui.prog); render();
    s.log('EVENT', -1, `Job ${ui.prog.name} opened (${files[0].name})`); App.toast(`Job ${ui.prog.name} opened.`, 'ok');
  }
  function run(step) {
    const e = runner.run(step);
    if (e) App.toast(e, 'error', 6000);
  }

  // ---------- live state ----------
  function refresh() {
    if (!ui.el || !ui.prog) return;
    const el = ui.el, act = runner.active(), eng = isEng(), st = runner.state;
    const label = { idle: 'READY', run: runner.stepMode ? 'STEP' : 'RUNNING', hold: runner.stopReq ? 'STOPPING' : 'HOLD', end: 'END', error: 'ERROR' }[st] || st.toUpperCase();
    const b = $('#pgState', el); b.textContent = label; b.className = 'pg-state ' + st;
    $('#pgMsg', el).textContent = runner.msg ? `${runner.msg}${runner.code ? ` — line ${runner.curLine() + 1}` : ''}` : 'Jog the robot, teach positions with Teach + insert, then press Run.';
    $('#pgMsg', el).className = 'msg' + (st === 'error' ? ' err' : '');
    const src = $('#pgSrc', el); src.readOnly = act || !eng; src.classList.toggle('ro', act || !eng);
    ['#pgNew', '#pgOpen', '#pgTeach', '#pgTouch', '#pgTimer'].forEach(sl => { $(sl, el).disabled = act || !eng; });
    $('#pgName', el).disabled = act || !eng;
    $('#pgRun', el).disabled = st === 'run';
    $('#pgStep', el).disabled = act && st !== 'hold';
    $('#pgHold', el).disabled = st !== 'run';
    $('#pgStop', el).disabled = !act;
    $('#pgTop', el).disabled = act;
    paintHl();
  }
  function tick() {
    if (!ui.el) return;
    const s = sim();
    ui.el.querySelectorAll('.jog').forEach(row => {
      const k = +row.dataset.k, r = row.querySelector('input');
      if (document.activeElement !== r) r.value = s.ax[k].target;
      row.querySelector('.v').textContent = fmt(s.q[k] * R2D, 2) + '°';
    });
  }

  App.ProgUI = {
    build, loadForRobot, refresh, tick, runner, render,
    newProgram, openProgram, saveProgram, check: () => check(true),
    run: () => run(false), step: () => run(true), hold: () => runner.hold(), stop: () => runner.stop(), setOverride,
    get prog() { return ui.prog; },
  };
})();
