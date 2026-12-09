// Animation panel: simulation time scale, replay of recorded motion, TCP trail, turntable camera.
'use strict';
(function () {
  const { $, fmt, D } = App;
  const SPEEDS = [0.1, 0.25, 0.5, 1, 2, 5];
  const A = { el: null, scale: 1, replay: null, trail: { on: true, secs: 10, pts: [], lastT: -1 }, turn: false, turnSpeed: 12 };
  const sim = () => App.state.sim, viewer = () => App.state.viewer;

  function build(el) {
    A.el = el;
    el.innerHTML = `
      <section class="g"><h4>Simulation speed</h4>
        <div class="row wide"><label>Time scale</label><div class="seg" id="anSpeed">${SPEEDS.map(v => `<button data-v="${v}">${v}×</button>`).join('')}</div></div><div class="hint">1× = real time. Slower or faster than real time; the control and physics step stay 1 ms / 0.5 ms.</div>
      </section>
      <section class="g"><h4>Replay recorded motion</h4>
        <div class="an-rep">
          <button id="anRep" class="sm" title="Show the recorded motion (simulation must be stopped)">Replay mode</button>
          <button id="anPlay" class="sm" title="Play / pause">▶</button>
          <select id="anRepSpd" title="Replay speed">${SPEEDS.map(v => `<option value="${v}" ${v === 1 ? 'selected' : ''}>${v}×</option>`).join('')}</select>
          <span class="v" id="anRepT">—</span>
        </div>
        <div class="an-rep"><input type="range" id="anSlider" min="0" max="1" step="0.01" value="0" disabled></div>
        <div class="hint" id="anRepHint">Records 100 samples per second (up to 10 minutes). Stop the simulation to replay.</div>
      </section>
      <section class="g"><h4>TCP trail</h4>
        <div class="row"><label>Show trail</label><label><input type="checkbox" id="anTrail" checked> Path of the tool point</label><span></span></div>
        <div class="row"><label>Length</label><select id="anTrailLen"><option value="5">5 s</option><option value="10" selected>10 s</option><option value="30">30 s</option><option value="120">2 min</option></select><button class="sm" id="anTrailClr">Clear</button></div>
      </section>
      <section class="g"><h4>Camera</h4>
        <div class="row"><label>Turntable</label><label><input type="checkbox" id="anTurn"> Rotate the view slowly</label><span></span></div>
        <div class="row wide"><label>Standard views</label><div class="seg">${['iso', 'front', 'top', 'right'].map(v => `<button data-view="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div></div>
      </section>`;
    el.querySelectorAll('#anSpeed button').forEach(b => b.addEventListener('click', () => setScale(+b.dataset.v)));
    $('#anRep', el).addEventListener('click', () => (A.replay ? exitReplay() : enterReplay()));
    $('#anPlay', el).addEventListener('click', () => { if (!A.replay) enterReplay(); if (A.replay) A.replay.playing = !A.replay.playing; paint(); });
    $('#anSlider', el).addEventListener('input', e => { if (A.replay) { A.replay.t = +e.target.value; A.replay.playing = false; showReplay(); paint(); } });
    $('#anRepSpd', el).addEventListener('change', e => { if (A.replay) A.replay.speed = +e.target.value; });
    $('#anTrail', el).addEventListener('change', e => { A.trail.on = e.target.checked; pushTrail(); });
    $('#anTrailLen', el).addEventListener('change', e => { A.trail.secs = +e.target.value; });
    $('#anTrailClr', el).addEventListener('click', clearTrail);
    $('#anTurn', el).addEventListener('change', e => { A.turn = e.target.checked; });
    el.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => viewer().view(b.dataset.view)));
    paint();
  }
  function setScale(v) {
    if (!SPEEDS.includes(v)) return;
    A.scale = v; const s = sim(); if (s) s.timeScale = v;
    paint(); App.emit('anim');
  }
  function enterReplay() {
    const s = sim();
    if (s.running) { App.toast('Stop the simulation to replay the recording.', 'warn'); return; }
    const r = s.recRange();
    if (!r) { App.toast('Nothing recorded yet. Run the simulation first.', 'warn'); return; }
    A.replay = { t0: r[0], t1: r[1], t: r[0], playing: true, speed: +$('#anRepSpd', A.el).value };
    s.log('EVENT', -1, 'Replay mode on');
    showReplay(); paint(); App.emit('anim');
  }
  function exitReplay() {
    if (!A.replay) return;
    A.replay = null;
    const s = sim(); viewer().setPose(s.q);
    paint(); App.emit('anim');
  }
  function showReplay() {
    const r = A.replay, smp = sim().sampleAt(r.t);
    if (smp) viewer().setPose(smp.q.map(x => x * D));
  }
  function paint() {
    if (!A.el) return;
    const el = A.el, r = A.replay;
    el.querySelectorAll('#anSpeed button').forEach(b => b.classList.toggle('on', +b.dataset.v === A.scale));
    $('#anRep', el).classList.toggle('on', !!r); $('#anRep', el).textContent = r ? 'Exit replay' : 'Replay mode';
    $('#anPlay', el).textContent = r && r.playing ? '⏸' : '▶';
    const sl = $('#anSlider', el); sl.disabled = !r;
    if (r) { sl.min = r.t0; sl.max = r.t1; sl.value = r.t; $('#anRepT', el).textContent = `${fmt(r.t, 2)} / ${fmt(r.t1, 2)} s`; }
    else $('#anRepT', el).textContent = '—';
  }

  // ---------- trail ----------
  function clearTrail() { A.trail.pts = []; A.trail.lastT = -1; pushTrail(); }
  function sampleTrail() {
    const s = sim(), v = viewer(), tr = A.trail;
    if (!tr.on || !s.running || !v.T) return;
    if (tr.lastT >= 0 && s.t - tr.lastT < 0.02 && s.t >= tr.lastT) return;
    if (s.t < tr.lastT) tr.pts = [];
    tr.lastT = s.t;
    const p = App.Tf.apply(v.T[s.rb.tcp.body], s.rb.tcp.point);
    tr.pts.push([s.t, p[0], p[1], p[2]]);
    while (tr.pts.length && tr.pts[0][0] < s.t - tr.secs) tr.pts.shift();
    pushTrail();
  }
  function pushTrail() {
    const tr = A.trail, v = viewer();
    if (!v) return;
    if (!tr.on || A.replay) { v.setTrail(null); return; }
    v.setTrail(tr.pts.map(p => [p[1], p[2], p[3]]));
  }

  // called from the main loop every frame
  function frame(dt) {
    if (A.replay && A.replay.playing) {
      const r = A.replay;
      r.t += dt * r.speed;
      if (r.t >= r.t1) { r.t = r.t1; r.playing = false; }
      showReplay(); if (A.el) { $('#anSlider', A.el).value = r.t; $('#anRepT', A.el).textContent = `${fmt(r.t, 2)} / ${fmt(r.t1, 2)} s`; $('#anPlay', A.el).textContent = r.playing ? '⏸' : '▶'; }
    }
    if (A.replay && sim().running) exitReplay();
    sampleTrail();
    if (A.turn) { const c = viewer().cam; c.az = ((c.az + A.turnSpeed * dt) % 360 + 540) % 360 - 180; viewer().dirty = true; }
  }
  function onRobot() { exitReplay(); clearTrail(); const s = sim(); s.timeScale = A.scale; }

  App.Anim = { build, frame, onRobot, setScale, enterReplay, exitReplay, clearTrail, SPEEDS, get scale() { return A.scale; }, get replaying() { return !!A.replay; }, get trailOn() { return A.trail.on; }, setTrailOn(v) { A.trail.on = v; if (A.el) $('#anTrail', A.el).checked = v; pushTrail(); }, get turn() { return A.turn; }, setTurn(v) { A.turn = v; if (A.el) $('#anTurn', A.el).checked = v; } };
})();
