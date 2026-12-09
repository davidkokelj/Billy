// Application shell: dockable panels, the menu bar (File, View, Simulation, ...) and keyboard shortcuts.
'use strict';
(function () {
  const { $, esc } = App;
  const PANELS = [
    // id, title, zone, default state
    ['params', 'Axis parameters', 'right', 'right'],
    ['program', 'Program (jobs)', 'right', 'right'],
    ['anim', 'Animation', 'right', 'right'],
    ['robot', 'Robot & payload', 'right', 'closed'],
    ['trend', 'Trend', 'bottom', 'bottom'],
    ['step', 'Step response', 'bottom', 'bottom'],
    ['digital', 'Digital values', 'bottom', 'bottom'],
    ['alarms', 'Alarms & events', 'bottom', 'bottom'],
  ];
  const ui = () => App.UI, act = () => App.UI.act, sim = () => App.state.sim, viewer = () => App.state.viewer;
  const P = () => App.Panels, PG = () => App.ProgUI, AN = () => App.Anim;
  const isEng = () => App.UI.isEng();
  const ENG = 'Engineer access required (Tools ▸ Engineer login)';

  function initPanels() {
    P().init({ right: $('#dockRight'), bottom: $('#dockBottom'), layer: $('#floatLayer'), splitRight: $('#splitRight'), splitBottom: $('#splitBottom') });
    PANELS.forEach(([id, title, zone, state]) => P().register(id, title, $('#pn-' + id), zone, state));
    PG().build($('#pn-program'));
    AN().build($('#pn-anim'));
    P().restore();
    App.on('panels', () => { ui().trendDirty = true; ui().stepDirty = true; });
  }
  const togglePanel = id => (P().isVisible(id) ? P().close(id) : P().open(id));

  function display(key) {
    const c = viewer().dd && viewer().dd.querySelector(`input[data-k="${key}"]`);
    if (!c) return;
    c.checked = !c.checked; c.dispatchEvent(new Event('change'));
  }

  function robotItems() {
    const lib = App.Library.builtins(), imp = ui().imported || [], cur = App.state.rb && App.state.rb.id;
    const item = r => ({ label: r.name, checked: () => (cur === r.id ? 'dot' : null), act: () => act().changeRobot(r.id) });
    return [{ header: 'Library' }, ...lib.map(item)].concat(imp.length ? [{ header: 'Imported' }, ...imp.map(item)] : []);
  }

  const MENUS = [
    { label: 'File', items: () => [
      { label: 'New job', act: () => PG().newProgram(), enabled: isEng, disabledHint: ENG },
      { label: 'Open job…', key: 'Ctrl+O', act: () => PG().openProgram(), enabled: isEng, disabledHint: ENG },
      { label: 'Save job…', key: 'Ctrl+S', act: () => PG().saveProgram() },
      { sep: true },
      { label: 'Load parameter preset…', act: () => act().loadPreset(), enabled: isEng, disabledHint: ENG },
      { label: 'Save parameter preset…', act: () => act().savePreset() },
      { sep: true },
      { label: 'Import robot (URDF)…', act: () => act().importRobot(), enabled: isEng, disabledHint: ENG },
      { label: 'Remove imported robot', act: () => act().removeRobot(), enabled: () => isEng() && App.state.rb && App.state.rb.source === 'urdf', disabledHint: 'Only imported robots can be removed (engineer)' },
      { sep: true },
      { label: 'Export trend data (CSV)…', act: () => act().exportTrend() },
      { label: 'Export event log (CSV)…', act: () => act().exportLog() },
    ] },
    { label: 'View', items: () => [
      { header: 'Panels' },
      ...PANELS.map(([id, title]) => ({ label: title, checked: () => P().isOpen(id), act: () => (P().isOpen(id) ? P().close(id) : P().open(id)) })),
      { sep: true },
      { label: 'Camera', sub: [
        { label: 'Isometric', act: () => viewer().view('iso') },
        { label: 'Front', act: () => viewer().view('front') },
        { label: 'Back', act: () => viewer().view('back') },
        { label: 'Left', act: () => viewer().view('left') },
        { label: 'Right', act: () => viewer().view('right') },
        { label: 'Top', act: () => viewer().view('top') },
        { sep: true },
        { label: 'Fit robot to view', key: 'F6', act: () => viewer().fit() },
        { label: 'Home view', key: 'Home', act: () => viewer().home() },
      ] },
      { label: 'Display', sub: () => [
        { label: 'Floor grid', checked: () => viewer().disp.grid, act: () => display('grid') },
        { label: 'Shadow', checked: () => viewer().disp.shadow, act: () => display('shadow') },
        { label: 'Reach circle', checked: () => viewer().disp.reach, act: () => display('reach') },
        { label: 'Axis labels', checked: () => viewer().disp.labels, act: () => display('labels') },
        { label: 'TCP trail', checked: () => AN().trailOn, act: () => AN().setTrailOn(!AN().trailOn) },
      ] },
      { sep: true },
      { label: 'Reset window layout', act: () => { P().reset(true); App.toast('Window layout reset.', 'ok'); } },
    ] },
    { label: 'Simulation', items: () => {
      const s = sim();
      return [
        { label: 'Start', key: 'F5', act: () => act().start(), enabled: () => !s.running && !s.estop },
        { label: 'Stop', key: 'Shift+F5', act: () => act().stop(), enabled: () => s.running },
        { label: 'Reset to home', act: () => act().reset(), enabled: () => !s.estop },
        { sep: true },
        { label: s.estop ? 'Release E-STOP' : 'E-STOP', act: () => act().estop() },
        { sep: true },
        { label: 'Acknowledge all alarms', act: () => act().ackAll(), enabled: () => s.alarms.some(a => !a.acked) },
        { label: 'Simulation speed', sub: AN().SPEEDS.map(v => ({ label: v + '×' + (v === 1 ? ' (real time)' : ''), checked: () => (AN().scale === v ? 'dot' : null), act: () => AN().setScale(v) })) },
      ];
    } },
    { label: 'Robot', items: () => [
      { label: 'Select robot', sub: robotItems },
      { sep: true },
      { label: 'Robot & payload…', act: () => P().open('robot') },
      { label: 'Model details…', act: () => act().robotInfo() },
      { sep: true },
      { label: 'Import robot (URDF)…', act: () => act().importRobot(), enabled: isEng, disabledHint: ENG },
      { label: 'Remove imported robot', act: () => act().removeRobot(), enabled: () => isEng() && App.state.rb && App.state.rb.source === 'urdf', disabledHint: 'Only imported robots can be removed (engineer)' },
    ] },
    { label: 'Program', items: () => {
      const r = PG().runner;
      return [
        { label: 'Program editor…', act: () => P().open('program') },
        { sep: true },
        { label: 'Run', key: 'Ctrl+R', act: () => PG().run(), enabled: () => r.state !== 'run' },
        { label: 'Step (one instruction)', act: () => PG().step(), enabled: () => !r.active() || r.state === 'hold' },
        { label: 'Hold', act: () => PG().hold(), enabled: () => r.state === 'run' },
        { label: 'Stop', act: () => PG().stop(), enabled: () => r.active() },
        { sep: true },
        { label: 'Check job', act: () => PG().check() },
        { sep: true },
        { label: 'New job', act: () => PG().newProgram(), enabled: isEng, disabledHint: ENG },
        { label: 'Open job…', key: 'Ctrl+O', act: () => PG().openProgram(), enabled: isEng, disabledHint: ENG },
        { label: 'Save job…', key: 'Ctrl+S', act: () => PG().saveProgram() },
        { sep: true },
        { label: 'Instruction reference…', act: instrHelp },
      ];
    } },
    { label: 'Animation', items: () => [
      { label: 'Animation panel…', act: () => P().open('anim') },
      { sep: true },
      { label: 'Simulation speed', sub: AN().SPEEDS.map(v => ({ label: v + '×', checked: () => (AN().scale === v ? 'dot' : null), act: () => AN().setScale(v) })) },
      { label: AN().replaying ? 'Exit replay' : 'Replay recorded motion', act: () => { P().open('anim'); AN().replaying ? AN().exitReplay() : AN().enterReplay(); }, enabled: () => AN().replaying || !sim().running, disabledHint: 'Stop the simulation to replay' },
      { sep: true },
      { label: 'TCP trail', checked: () => AN().trailOn, act: () => AN().setTrailOn(!AN().trailOn) },
      { label: 'Clear trail', act: () => AN().clearTrail() },
      { label: 'Turntable camera', checked: () => AN().turn, act: () => AN().setTurn(!AN().turn) },
    ] },
    { label: 'Tools', items: () => [
      { label: 'Trend', act: () => P().open('trend') },
      { label: 'Step response test', act: () => P().open('step') },
      { label: 'Digital values', act: () => P().open('digital') },
      { label: 'Alarms & events', act: () => P().open('alarms') },
      { sep: true },
      isEng() ? { label: 'Log out (operator level)', act: () => act().logout() } : { label: 'Engineer login…', act: () => act().login() },
      { label: 'Change engineer password…', act: () => act().changePassword(), enabled: isEng, disabledHint: ENG },
    ] },
    { label: 'Help', items: () => [
      { label: 'Keyboard shortcuts', act: shortcutsHelp },
      { label: 'Program instruction reference', act: instrHelp },
      { label: 'Window layout help', act: layoutHelp },
      { sep: true },
      { label: 'Run self-test', act: runSelfTest },
      { label: 'About ArmCtrl', act: about },
    ] },
  ];

  const info = (title, html) => ui().modal(title, html, [{ label: 'Close', value: true, pri: true }]);
  function shortcutsHelp() {
    info('Keyboard shortcuts', `<table><tbody>
      <tr><td><b>F5</b></td><td>Start simulation</td></tr><tr><td><b>Shift+F5</b></td><td>Stop simulation</td></tr>
      <tr><td><b>Ctrl+R</b></td><td>Run the job</td></tr><tr><td><b>Ctrl+O</b> / <b>Ctrl+S</b></td><td>Open / save job</td></tr>
      <tr><td><b>Esc</b></td><td>Close menus and dialogs</td></tr>
      <tr><td><b>F6</b> / <b>Home</b></td><td>Fit robot to view / home view</td></tr>
      <tr><td><b>Mouse</b></td><td>Left drag: orbit · Middle drag: pan · Shift+middle drag: orbit · Wheel: zoom · Click a link: select axis</td></tr></tbody></table>`);
  }
  function instrHelp() {
    info('Program instructions', `<p>Jobs use a teach-pendant language similar to INFORM. Positions <b>P001 … P999</b> are taught joint positions.</p>
      <table><tbody>
      <tr><td><code>MOVJ P001 VJ=25.00</code></td><td>Joint move. VJ = speed in % of the axis maximum speed (0.01–100).</td></tr>
      <tr><td><code>MOVL P002 V=200.0</code></td><td>Linear move of the tool point. V = speed in mm/s (0.1–2000).</td></tr>
      <tr><td><code>MOVC P003 V=150.0</code></td><td>Circular move. Use 3, 5, 7 … consecutive MOVC lines: the first is approached linearly, then each pair (middle, end) is one arc.</td></tr>
      <tr><td><code>TIMER T=0.50</code></td><td>Wait (0.01–600 s).</td></tr>
      <tr><td><code>*LABEL</code> / <code>JUMP *LABEL</code></td><td>Label and jump.</td></tr>
      <tr><td><code>END</code>, <code>NOP</code>, <code>' text</code></td><td>End of job, no operation, comment.</td></tr></tbody></table>
      <p class="hint">MOVL and MOVC fail with an error when the path leaves the reach or the soft limits, passes a singularity, or ends in another arm configuration than the taught one — use MOVJ there. The job runs only with the simulation started and all axes in AUTO. Override scales the speed of all motions.</p>`);
  }
  function layoutHelp() {
    info('Window layout', `<p>Every panel can be <b>docked</b> (as a tab on the right or at the bottom) or <b>floating</b>.</p>
      <ul><li>Panels opened from a menu appear in a floating window. Drag it by its title bar; drop it on a dock to dock it, or press the pin button (double-click the title bar) to pin it back into the control panel.</li>
      <li>Drag a docked tab away from its dock to make it float again, or use its float button.</li>
      <li>Drag the splitters between the 3D view and the docks to resize them; drag the lower right corner of a floating window to resize it.</li>
      <li>The layout is saved on this computer. <b>View ▸ Reset window layout</b> restores the default.</li></ul>`);
  }
  function about() {
    info('About ArmCtrl', `<p><b>ArmCtrl v${esc(App.VERSION)}</b> — robot arm PID control simulator.</p>
      <p>Per-axis PID position control at 1 kHz, rigid-body dynamics (recursive Newton–Euler) at 2 kHz, alarms to ISA-18.2, URDF import, teach-pendant style jobs (MOVJ/MOVL/MOVC) and motion replay.</p>
      <p class="hint">Library robot models use approximate geometry and mass properties; they are not manufacturer data.</p>`);
  }
  function runSelfTest() {
    const go = async () => {
      App.toast('Self-test running…');
      const r = (await App.runSelfTest()).results;
      const bad = r.filter(x => !x.ok);
      info('Self-test', `<p>${r.length - bad.length} of ${r.length} checks passed.</p><div class="scroll" style="max-height:50vh"><table><tbody>${r.map(x => `<tr><td>${x.ok ? '✓' : '<span style="color:var(--alarm)">✗</span>'}</td><td>${esc(x.name)}</td><td class="n">${esc(x.info)}</td></tr>`).join('')}</tbody></table></div>`);
    };
    if (App.runSelfTest) { go(); return; }
    const sc = document.createElement('script'); sc.src = 'testdata/selftest.js';
    sc.onload = go; sc.onerror = () => App.toast('The self-test file (testdata/selftest.js) is not available.', 'error');
    document.head.appendChild(sc);
  }

  function shortcuts(e) {
    if (document.querySelector('#modal.open')) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (k === 'F5') { e.preventDefault(); e.shiftKey ? act().stop() : act().start(); return; }
    if (ctrl && !e.shiftKey && !e.altKey) {
      const l = k.toLowerCase();
      if (l === 's') { e.preventDefault(); PG().saveProgram(); }
      else if (l === 'o') { e.preventDefault(); if (isEng()) PG().openProgram(); else App.toast(ENG, 'warn'); }
      else if (l === 'r') { e.preventDefault(); PG().run(); }
    }
  }

  App.Shell = {
    init() {
      initPanels();
      App.Menu.build($('#menubar'), MENUS);
      document.addEventListener('keydown', shortcuts);
      // section headers of the robot and animation panels collapse (the parameter panel handles its own)
      document.addEventListener('click', e => { const h = e.target.closest('section.g > h4'); if (h && !h.closest('#params')) h.parentElement.classList.toggle('cl'); });
    },
    PANELS, togglePanel,
  };
})();
