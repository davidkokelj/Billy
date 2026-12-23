// Analysis window: trend, step response, digital values, alarms and event log.
'use strict';
(function () {
  const { $, $$, esc, fmt, fmtSigned } = App;
  const sim = () => App.state.sim, vis = tab => App.Shell.tabVisible('bottom', tab);
  let axis = 0, trendDirty = true, stepDirty = true, freezeT = 0, lastTrend = 0, last = null, logDirty = true;

  function build() {
    $('#anTrend').innerHTML = `<div class="chartbox"><canvas id="cvTrend"></canvas></div>
      <div class="legend">
        <label>Axis <select class="an-axis"></select></label>
        <div><span class="sw sp"></span>Setpoint<span class="v" id="lgSp">—</span></div>
        <div><span class="sw pv"></span>Position<span class="v" id="lgPv">—</span></div>
        <div><span class="sw out"></span>Output<span class="v" id="lgOut">—</span></div>
        <label>Window <select id="trWin"><option value="10">10 s</option><option value="20" selected>20 s</option><option value="60">60 s</option></select></label>
        <label><input type="checkbox" id="trFreeze"> Freeze</label>
        <button class="sm" id="bCsv" title="Export all recorded samples (100 Hz)">Export CSV…</button>
      </div>`;
    $('#anStep').innerHTML = `<div class="chartbox"><canvas id="cvStep"></canvas></div>
      <div class="steppanel">
        <div class="frow"><span>Axis</span><select class="an-axis"></select></div>
        <div class="frow"><span>Step size</span><div class="in"><input id="stSize" value="10"><span class="u">°</span></div></div>
        <div class="frow"><span>Record time</span><div class="in"><input id="stDur" value="3"><span class="u">s</span></div></div>
        <button class="pri" id="bStep">Run step test</button>
        <div class="msg" id="stMsg"></div>
        <div class="kpis">${[['kOs', 'Overshoot'], ['kRise', 'Rise time 10–90 %'], ['kSet', 'Settling time 2 %'], ['kSse', 'Steady-state error']].map(([i, l]) => `<div class="kpi"><div class="n" id="${i}">—</div><div class="l">${l}</div></div>`).join('')}</div>
      </div>`;
    $('#anDigital').innerHTML = `<div class="scroll"><table><thead><tr><th>Axis</th><th>Mode</th>${['Target [°]', 'Setpoint [°]', 'Position [°]', 'Error [°]', 'Speed [°/s]', 'Torque [N·m]', 'Output [%]'].map(h => `<th class="n">${h}</th>`).join('')}<th>Status</th></tr></thead><tbody id="digBody"></tbody></table></div>`;
    $('#anAlarms').innerHTML = `<div class="almcol"><div class="subh"><span>Active alarms</span><button class="sm" id="bAckAll">Acknowledge all</button></div>
        <div class="scroll"><table><thead><tr><th>Time</th><th>Severity</th><th>Axis</th><th>Message</th><th>State</th><th></th></tr></thead><tbody id="almBody"></tbody></table></div></div>
      <div class="almcol"><div class="subh"><span>Event log</span><span><button class="sm" id="bLogCsv">Export…</button> <button class="sm" id="bLogClr">Clear</button></span></div>
        <div class="scroll"><table><thead><tr><th>Time</th><th class="n">Sim t [s]</th><th>Type</th><th>Axis</th><th>Message</th></tr></thead><tbody id="logBody"></tbody></table></div></div>`;
    $$('.an-axis').forEach(s => s.addEventListener('change', () => App.Shell.select(+s.value)));
    $('#trWin').addEventListener('change', () => { trendDirty = true; });
    $('#trFreeze').addEventListener('change', () => { trendDirty = true; freezeT = sim() ? sim().t : 0; });
    $('#bCsv').addEventListener('click', exportTrend); $('#bLogCsv').addEventListener('click', exportLog);
    $('#bAckAll').addEventListener('click', () => sim() && sim().ackAll());
    $('#almBody').addEventListener('click', e => { const b = e.target.closest('[data-ack]'); if (b) sim().ack(+b.dataset.ack); });
    $('#digBody').addEventListener('click', e => { const r = e.target.closest('tr'); if (r) App.Shell.select(r.sectionRowIndex); });
    $('#bLogClr').addEventListener('click', async () => {
      if (!(await App.Shell.requireEng()) || !(await App.Shell.confirm('Clear event log', 'Delete all entries of the event log?', 'Clear'))) return;
      sim().events.length = 0; sim().log('EVENT', -1, 'Event log cleared by engineer');
    });
    $('#bStep').addEventListener('click', stepTest);
    App.on('robot', onRobot); App.on('select', onSelect);
    App.on('resize', () => { trendDirty = true; stepDirty = true; logDirty = true; });
    App.on('alarms', () => { renderAlarms(); }); App.on('log', () => { logDirty = true; });
    App.on('step', onStep); App.on('live', live); App.on('frame', frame);
  }
  function onRobot() {
    const s = sim(); if (!s) return;
    $$('.an-axis').forEach(e => { e.innerHTML = s.rb.joints.map((_, k) => `<option value="${k}">J${k + 1}</option>`).join(''); });
    $('#digBody').innerHTML = s.rb.joints.map((_, k) => `<tr><td><b>J${k + 1}</b></td><td></td>${'<td class="n"></td>'.repeat(7)}<td></td></tr>`).join('');
    last = null; $('#trFreeze').checked = false;
    ['#kOs', '#kRise', '#kSet', '#kSse'].forEach(x => { $(x).textContent = '—'; });
    msg('Moves the axis by the step size from where it is now.'); onSelect(App.state.sel); renderAlarms(); logDirty = true; trendDirty = stepDirty = true;
  }
  function onSelect(sel) { if (sel >= 0 && sel < 6) axis = sel; $$('.an-axis').forEach(e => { e.value = String(axis); }); trendDirty = true; }
  const msg = (t, err) => { $('#stMsg').className = 'msg' + (err ? ' err' : ''); $('#stMsg').textContent = t; };
  async function stepTest() {
    if (!sim() || !(await App.Shell.requireEng())) return;
    const s = sim(), size = Number($('#stSize').value.replace(',', '.')), dur = Number($('#stDur').value.replace(',', '.'));
    if (!s.running && !s.estop) App.Control.startStop();
    const e = !Number.isFinite(size) || !Number.isFinite(dur) ? 'Step size and record time must be numbers.' : s.startStepTest(axis, size, dur);
    msg(e || `Step test of J${axis + 1} running…`, !!e);
  }
  function onStep(res) {
    if (!sim()) return;
    if (!res) { msg('The step test was aborted.', true); stepDirty = true; return; }
    if (res !== sim().stepResult) return; // from another simulation (self-test)
    last = res; stepDirty = true;
    $('#kOs').innerHTML = `${fmt(res.overshoot, 1)}<small> %</small>`;
    $('#kRise').innerHTML = res.rise == null ? 'n/a' : `${fmt(res.rise, 3)}<small> s</small>`;
    $('#kSet').innerHTML = res.settle == null ? `&gt; ${res.dur}<small> s</small>` : `${fmt(res.settle, 3)}<small> s</small>`;
    $('#kSse').innerHTML = `${fmt(res.sse, 3)}<small> °</small>`;
    msg(`Result of J${res.axis + 1}, step ${res.step > 0 ? '+' : ''}${res.step}° over ${res.dur} s.`);
  }
  const put = (td, t) => { if (td.textContent !== t) td.textContent = t; };
  function live() {
    const s = sim(); if (!s) return;
    if (vis('digital')) Array.from($('#digBody').children).forEach((r, k) => {
      const p = s.snapshot(k), td = r.children, al = s.axisAlarm(k), w = s.alarms.some(a => a.axis === k && a.active && a.sev === 'WARNING');
      put(td[1], p.mode === 'MAN' ? 'Manual' : p.step ? 'Auto (step)' : 'Auto');
      [fmt(p.target, 2), fmt(p.ref, 2), fmt(p.pv, 2), fmtSigned(p.err, 3), fmtSigned(p.pvd, 1), fmtSigned(p.tau, 2), fmtSigned(p.out, 1)].forEach((t, i) => put(td[2 + i], t));
      const h = al ? 'Alarm' : w ? 'Warning' : 'OK'; if (td[9].textContent !== h) td[9].innerHTML = `<span class="sev ${al ? 'a' : w ? 'w' : 'i'}">${h}</span>`;
      r.classList.toggle('sel', k === axis);
    });
    if (vis('alarms') && logDirty) renderLog();
  }
  const tstr = d => d.toLocaleTimeString('en-GB');
  function renderAlarms() {
    const s = sim(); if (!s) return;
    $('#almBody').innerHTML = s.alarms.map(a => `<tr class="${!a.acked && a.sev === 'ALARM' ? 'alm-unack' : a.sev === 'WARNING' && a.active ? 'wrn' : ''}"><td>${tstr(a.wall)}</td><td><span class="sev ${a.sev === 'ALARM' ? 'a' : 'w'}">${a.sev}</span></td><td>${a.axis < 0 ? '—' : 'J' + (a.axis + 1)}</td><td class="msgc">${esc(a.msg)}</td><td>${a.active ? 'Active' : 'Cleared'}</td><td>${a.acked ? 'Acknowledged' : `<button class="sm" data-ack="${a.id}">Acknowledge</button>`}</td></tr>`).join('') || '<tr class="empty"><td colspan="6">No alarms</td></tr>';
    $('#bAckAll').disabled = !s.alarms.some(a => !a.acked);
  }
  function renderLog() {
    logDirty = false;
    $('#logBody').innerHTML = sim().events.slice(0, 200).map(e => `<tr><td>${tstr(e.wall)}</td><td class="n">${fmt(e.t, 2)}</td><td><span class="sev ${e.sev === 'ALARM' ? 'a' : e.sev === 'WARNING' ? 'w' : 'i'}">${e.sev}</span></td><td>${esc(e.axis)}</td><td class="msgc">${esc(e.msg)}</td></tr>`).join('');
  }
  function frame() {
    const s = sim(); if (!s) return;
    const now = performance.now(), frozen = $('#trFreeze').checked;
    if (vis('trend') && (trendDirty || (s.running && !frozen)) && now - lastTrend > 50) {
      lastTrend = now; trendDirty = false;
      const v = App.Charts.drawTrend($('#cvTrend'), s, axis, +$('#trWin').value, frozen ? freezeT : s.t);
      put($('#lgSp'), v ? fmt(v[1], 2) + '°' : '—'); put($('#lgPv'), v ? fmt(v[2], 2) + '°' : '—'); put($('#lgOut'), v ? fmt(v[3], 1) + ' %' : '—');
    }
    if (vis('step') && stepDirty) { stepDirty = false; App.Charts.drawStep($('#cvStep'), last); }
  }
  const fname = () => App.state.project.name.replace(/[^\w.-]+/g, '_');
  async function exportTrend() {
    const s = sim(); if (!s) return;
    if (!s.rec.count) { App.toast('Nothing recorded yet. Start the simulation first.', 'warn'); return; }
    const n = await App.saveText(fname() + '_trend.csv', s.csv(), 'text/csv', 'csv');
    if (n) App.toast(`Exported ${s.rec.count} samples to ${n}.`, 'ok');
  }
  async function exportLog() {
    const s = sim(); if (!s) return;
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const n = await App.saveText(fname() + '_events.csv', 'time,sim_t_s,type,axis,message\n' + s.events.slice().reverse().map(e => [e.wall.toISOString(), e.t.toFixed(3), e.sev, e.axis, q(e.msg)].join(',')).join('\n') + '\n', 'text/csv', 'csv');
    if (n) App.toast(`Event log exported to ${n}.`, 'ok');
  }
  App.Analysis = { build, exportTrend, exportLog };
})();
