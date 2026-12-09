// User interface: header actions, user levels, parameter panel, tables, robots, presets.
'use strict';
(function () {
  const { $, $$, esc, fmt, fmtSigned } = App, S = App.Store;

  // engineer-editable fields per axis
  const GROUPS = [
    { title: 'Motion profile', fields: [
      { k: 'maxSpeed', l: 'Max speed', u: '°/s', d: 1, hint: c => `joint limit ${fmt(c.hw.vel, 0)} °/s` },
      { k: 'maxAccel', l: 'Max acceleration', u: '°/s²', d: 0 } ] },
    { title: 'PID controller', fields: [
      { k: 'kp', l: 'Kp', u: 'N·m/°', d: 4 },
      { k: 'ki', l: 'Ki', u: 'N·m/(°·s)', d: 4 },
      { k: 'kd', l: 'Kd', u: 'N·m·s/°', d: 4 } ] },
    { title: 'Dynamics', fields: [
      { k: 'mass', l: 'Link mass', u: 'kg', d: 3 },
      { k: 'motorJ', l: 'Motor inertia', u: 'kg·m²', d: 4, hint: () => 'reflected to joint' },
      { k: 'viscous', l: 'Viscous friction', u: 'N·m·s/rad', d: 4 },
      { k: 'coulomb', l: 'Coulomb friction', u: 'N·m', d: 4 },
      { k: 'dist', l: 'Disturbance', u: 'N·m', d: 3, hint: () => 'constant external torque' } ] },
    { title: 'Limits & alarms', fields: [
      { k: 'minDeg', l: 'Soft limit min', u: '°', d: 1, hint: c => `hard ${+c.hw.lo.toFixed(3)}°` },
      { k: 'maxDeg', l: 'Soft limit max', u: '°', d: 1, hint: c => `hard ${+c.hw.hi.toFixed(3)}°` },
      { k: 'maxTorque', l: 'Torque limit', u: 'N·m', d: 2, hint: () => '= 100 % output' },
      { k: 'errAlarm', l: 'Position error alarm', u: '°', d: 2 },
      { k: 'speedWarn', l: 'Speed warning', u: '%', d: 0, hint: () => 'of joint speed limit' } ] },
  ];
  const FIELDS = GROUPS.flatMap(g => g.fields);
  const KEYS = FIELDS.map(f => f.k);

  // returns an error string or null
  function validate(k, key, v, c, hw) {
    if (!Number.isFinite(v)) return 'Enter a number';
    const pos = () => (v > 0 ? null : 'Must be greater than 0'), nn = () => (v >= 0 ? null : 'Must not be negative');
    switch (key) {
      case 'maxSpeed': return v > 0 && v <= hw.vel + 1e-9 ? null : `0 < value ≤ ${fmt(hw.vel, 1)}`;
      case 'maxAccel': return v > 0 && v <= 1e5 ? null : '0 < value ≤ 100000';
      case 'kp': case 'kd': return v >= 0 && v <= 1e6 ? null : '0 … 1e6';
      case 'ki': return v >= 0 && v <= 1e7 ? null : '0 … 1e7';
      case 'mass': return v >= 0 && v <= 2000 ? null : '0 … 2000 kg';
      case 'motorJ': return v >= 1e-5 && v <= 1000 ? null : '0.00001 … 1000';
      case 'viscous': case 'coulomb': return nn() || (v <= 1e5 ? null : '≤ 100000');
      case 'dist': return Math.abs(v) <= 1e5 ? null : '|value| ≤ 100000';
      case 'minDeg': return v < hw.lo - 1e-6 ? `≥ hard limit ${fmt(hw.lo, 3)}` : v >= c.maxDeg ? '< soft limit max' : null;
      case 'maxDeg': return v > hw.hi + 1e-6 ? `≤ hard limit ${fmt(hw.hi, 3)}` : v <= c.minDeg ? '> soft limit min' : null;
      case 'maxTorque': return pos() || (v <= 1e6 ? null : '≤ 1e6');
      case 'errAlarm': return v > 0 && v <= 360 ? null : '0 < value ≤ 360';
      case 'speedWarn': return v >= 1 && v <= 100 ? null : '1 … 100';
    }
    return null;
  }

  const ui = { sel: 0, user: 'OPERATOR', draft: null, raw: null, collapsed: [] };
  App.UI = ui;
  const isEng = () => ui.user === 'ENGINEER';
  const sim = () => App.state.sim;

  // ---------- modal ----------
  let modalResolve = null;
  function modal(title, html, buttons) {
    return new Promise(res => {
      if (modalResolve) modalResolve(null);
      modalResolve = res;
      $('#mTitle').textContent = title;
      $('#mBody').innerHTML = html;
      const bb = $('#mBtns'); bb.innerHTML = '';
      buttons.forEach(b => {
        const e = document.createElement('button');
        e.textContent = b.label; if (b.pri) e.className = 'pri';
        e.addEventListener('click', async () => {
          if (b.check) { const ok = await b.check(); if (!ok) return; }
          closeModal(b.value);
        });
        bb.appendChild(e);
      });
      $('#modal').classList.add('open');
      const first = $('#mBody input'); if (first) setTimeout(() => first.focus(), 30);
    });
  }
  function closeModal(v) { $('#modal').classList.remove('open'); const r = modalResolve; modalResolve = null; if (r) r(v); }
  ui.modal = modal; ui.closeModal = closeModal;
  const confirmBox = (title, text, okLabel = 'OK') => modal(title, `<p>${text}</p>`, [{ label: 'Cancel', value: false }, { label: okLabel, value: true, pri: true }]);
  ui.confirm = confirmBox; ui.isEng = isEng;

  // ---------- user levels ----------
  const auth = () => S.ls.get('auth', null);
  const randSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const hashPwd = (salt, p) => App.sha256(salt + ':' + p);
  async function setPassword(title, requireOld) {
    const html = (requireOld ? `<div class="frow"><span>Current password</span><input type="password" id="pwOld"></div>` : `<p>No engineer password is set on this computer. Choose one now (at least 4 characters).</p>`)
      + `<div class="frow"><span>New password</span><input type="password" id="pw1"></div><div class="frow"><span>Repeat password</span><input type="password" id="pw2"></div><div class="msg err" id="pwMsg"></div>`;
    const ok = await modal(title, html, [{ label: 'Cancel', value: false }, { label: 'Save password', pri: true, value: true, check: () => {
      const a = auth(), m = $('#pwMsg');
      if (requireOld && hashPwd(a.salt, $('#pwOld').value) !== a.hash) { m.textContent = 'The current password is wrong.'; return false; }
      const p1 = $('#pw1').value, p2 = $('#pw2').value;
      if (p1.length < 4) { m.textContent = 'The password must have at least 4 characters.'; return false; }
      if (p1 !== p2) { m.textContent = 'The passwords do not match.'; return false; }
      const salt = randSalt();
      if (!S.ls.set('auth', { salt, hash: hashPwd(salt, p1) })) { m.textContent = 'The password could not be stored.'; return false; }
      return true;
    } }]);
    return !!ok;
  }
  async function login() {
    if (!auth()) {
      if (!(await setPassword('Set engineer password', false))) return;
      setUser('ENGINEER'); App.toast('Engineer password set. You are logged in as engineer.', 'ok');
      return;
    }
    const ok = await modal('Engineer login', `<div class="frow"><span>Password</span><input type="password" id="pwIn"></div><div class="msg err" id="pwMsg"></div>`,
      [{ label: 'Cancel', value: false }, { label: 'Log in', pri: true, value: true, check: () => {
        const a = auth();
        if (hashPwd(a.salt, $('#pwIn').value) === a.hash) return true;
        $('#pwMsg').textContent = 'Wrong password.'; $('#pwIn').select();
        sim() && sim().log('EVENT', -1, 'Failed engineer login attempt');
        return false;
      } }]);
    if (ok) setUser('ENGINEER');
  }
  function setUser(u) {
    ui.user = u;
    sim() && sim().log('EVENT', -1, u === 'ENGINEER' ? 'Engineer logged in' : 'Engineer logged out — operator level');
    refreshAccess();
  }
  function refreshAccess() {
    const eng = isEng();
    $('#usrTxt').textContent = ui.user; $('#usrDot').className = 'dot' + (eng ? ' run' : '');
    $('#bUser').textContent = eng ? 'Log out' : 'Engineer login…';
    $('#lockTxt').textContent = eng ? 'Engineer: full access' : '🔒 Operator: setpoint & mode only';
    const tip = 'Engineer access required';
    ['#bImport', '#bApply', '#bRevert', '#bDefAxis', '#bPayload', '#bStep', '#bLogClr'].forEach(s => { const e = $(s); e.disabled = !eng; e.title = eng ? (e.dataset.tip || e.title) : tip; });
    ['#payload', '#stSize', '#stDur'].forEach(s => { $(s).disabled = !eng; });
    $('#bDelRobot').disabled = !eng || !App.state.rb || App.state.rb.source !== 'urdf';
    renderParams();
    $('#fUser').textContent = 'User: ' + ui.user;
    App.ProgUI.refresh();
  }

  // ---------- parameter panel ----------
  function draftFromSim() { ui.draft = sim().cfg.map(c => { const o = {}; KEYS.forEach(k => { o[k] = c[k]; }); return o; }); ui.raw = sim().cfg.map(() => ({})); }
  function axisCtx(k) { return { hw: sim().hw[k] }; }
  function changedKeys(k) { const c = sim().cfg[k], d = ui.draft[k]; return KEYS.filter(key => ui.raw[k][key] != null ? true : d[key] !== c[key]); }
  function errorsOf(k) {
    const d = ui.draft[k], hw = sim().hw[k], e = {};
    KEYS.forEach(key => {
      const raw = ui.raw[k][key];
      const v = raw != null ? Number(String(raw).replace(',', '.').trim()) : d[key];
      const err = raw != null && String(raw).trim() === '' ? 'Enter a number' : validate(k, key, v, d, hw);
      if (err) e[key] = err;
    });
    return e;
  }
  function pending() { let n = 0, bad = 0; for (let k = 0; k < sim().n; k++) { n += changedKeys(k).length; bad += Object.keys(errorsOf(k)).length; } return { n, bad }; }

  function renderParams() {
    const s = sim(); if (!s || !ui.draft) return;
    const k = ui.sel, c = s.cfg[k], d = ui.draft[k], eng = isEng(), ctx = axisCtx(k), errs = errorsOf(k), ch = changedKeys(k), snap = s.snapshot(k);
    const man = snap.mode === 'MAN', dis = eng ? '' : 'disabled title="Engineer access required"';
    const sec = t => `<section class="g ${ui.collapsed.includes(t) ? 'cl' : ''}" data-g="${esc(t)}"><h4 title="Click to collapse or expand">${esc(t)}</h4>`;
    let h = `${sec('Operation')}
      <div class="row"><label>Mode</label><div class="seg"><button data-mode="AUTO" class="${man ? '' : 'on'}">AUTO</button><button data-mode="MAN" class="man ${man ? 'on' : ''}">MANUAL</button></div><span class="hint">${man ? 'Output set directly' : 'PID position control'}</span></div>
      <div class="row"><label>Setpoint</label><div class="in ${man ? 'dis' : ''}"><input id="fSp" value="${fmt(c.sp, 1)}" ${man ? 'disabled' : ''}><span class="u">°</span></div><input type="range" id="rSp" min="${c.minDeg}" max="${c.maxDeg}" step="0.1" value="${c.sp}" ${man ? 'disabled' : ''}></div>
      <div class="row"><label>Manual output</label><div class="in ${man ? '' : 'dis'}"><input id="fMan" value="${fmt(snap.manOut, 1)}" ${man ? '' : 'disabled'}><span class="u">%</span></div><input type="range" id="rMan" min="-100" max="100" step="0.5" value="${snap.manOut}" ${man ? '' : 'disabled'}></div>
      </section>`;
    GROUPS.forEach(g => {
      h += sec(g.title);
      g.fields.forEach(f => {
        const raw = ui.raw[k][f.k], val = raw != null ? raw : String(+(+d[f.k]).toPrecision(6));
        h += `<div class="row ${ch.includes(f.k) ? 'ch' : ''}"><label for="f_${f.k}">${f.l}</label>
          <div class="in ${errs[f.k] ? 'bad' : ''} ${eng ? '' : 'dis'}"><input id="f_${f.k}" data-k="${f.k}" value="${esc(val)}" ${dis}><span class="u">${f.u}</span></div>
          <span class="hint">${errs[f.k] ? `<span style="color:var(--alarm)">${esc(errs[f.k])}</span>` : (f.hint ? esc(f.hint(ctx)) : (ch.includes(f.k) ? `applied ${+c[f.k].toFixed(f.d)}` : ''))}</span></div>`;
      });
      h += '</section>';
    });
    h += `${sec('Copy PID gains')}<div class="row"><label>From J${k + 1} to</label><select id="cpTo" ${eng ? '' : 'disabled'}></select><button class="sm" id="bCopy" ${eng ? '' : 'disabled'} title="${eng ? 'Copy Kp, Ki and Kd of this axis into the draft' : 'Engineer access required'}">Copy to draft</button></div></section>`;
    const box = $('#params'), st = box.scrollTop;
    box.innerHTML = h; box.scrollTop = st;
    fillCopyTargets();
    $('#bCopy').addEventListener('click', copyPid);
    $$('#params section.g > h4').forEach(h4 => h4.addEventListener('click', () => {
      const sc = h4.parentElement, t = sc.dataset.g; sc.classList.toggle('cl');
      ui.collapsed = sc.classList.contains('cl') ? ui.collapsed.concat(t) : ui.collapsed.filter(x => x !== t);
      S.ls.set('collapsed', ui.collapsed);
    }));
    updateApplyBar();
    bindParams();
  }
  function updateApplyBar() {
    const p = pending(), m = $('#applyMsg');
    m.className = 'msg' + (p.bad ? ' err' : p.n ? ' pend' : '');
    m.textContent = p.bad ? `${p.bad} invalid value(s)` : p.n ? `${p.n} pending change(s)` : 'No pending changes';
    $('#bApply').disabled = !isEng() || !p.n || p.bad > 0;
    $('#bRevert').disabled = !isEng() || !p.n;
    $$('#axisSel option').forEach((o, k) => { const t = `J${k + 1}${axisSuffix(sim(), k)}${changedKeys(k).length ? '  ● pending' : ''}`; if (o.textContent !== t) o.textContent = t; });
  }
  function bindParams() {
    const s = sim(), k = ui.sel;
    $$('#params .seg button').forEach(b => b.addEventListener('click', () => { s.setMode(k, b.dataset.mode); renderParams(); App.emit('changed'); }));
    const spIn = $('#fSp'), spR = $('#rSp');
    const setSp = v => { const r = s.setTarget(k, v); spIn.value = fmt(r, 1); spR.value = r; App.emit('changed'); return r; };
    spIn.addEventListener('change', () => {
      const v = Number(spIn.value.replace(',', '.'));
      if (!Number.isFinite(v)) { App.toast('Setpoint must be a number.', 'error'); spIn.value = fmt(s.cfg[k].sp, 1); return; }
      const r = setSp(v);
      if (Math.abs(r - v) > 1e-9) App.toast(`Setpoint limited to ${fmt(r, 1)}° (soft limits ${s.cfg[k].minDeg}° … ${s.cfg[k].maxDeg}°).`, 'warn');
      s.log('EVENT', k, `Setpoint changed to ${fmt(r, 1)}°`);
    });
    spIn.addEventListener('keydown', e => { if (e.key === 'Enter') spIn.blur(); });
    spR.addEventListener('input', () => setSp(+spR.value));
    spR.addEventListener('change', () => s.log('EVENT', k, `Setpoint changed to ${fmt(+spR.value, 1)}°`));
    const mIn = $('#fMan'), mR = $('#rMan');
    mIn.addEventListener('change', () => { const v = Number(mIn.value.replace(',', '.')); if (!Number.isFinite(v)) { mIn.value = fmt(s.ax[k].manOut, 1); return; } s.setManual(k, v); mIn.value = fmt(s.ax[k].manOut, 1); mR.value = s.ax[k].manOut; });
    mIn.addEventListener('keydown', e => { if (e.key === 'Enter') mIn.blur(); });
    mR.addEventListener('input', () => { s.setManual(k, +mR.value); mIn.value = fmt(s.ax[k].manOut, 1); });
    $$('#params input[data-k]').forEach(inp => {
      inp.addEventListener('input', () => {
        const key = inp.dataset.k, txt = inp.value, v = Number(txt.replace(',', '.').trim());
        if (txt.trim() !== '' && Number.isFinite(v)) { ui.draft[k][key] = v; delete ui.raw[k][key]; if (String(v) !== txt.trim()) ui.raw[k][key] = txt; }
        else ui.raw[k][key] = txt;
        // live validity marking without re-rendering (keeps the caret)
        const errs = errorsOf(k);
        $$('#params input[data-k]').forEach(i2 => {
          const kk = i2.dataset.k, wrap = i2.parentElement, row = wrap.parentElement;
          wrap.classList.toggle('bad', !!errs[kk]);
          row.classList.toggle('ch', changedKeys(k).includes(kk));
          const f = FIELDS.find(x => x.k === kk), hint = row.querySelector('.hint');
          hint.innerHTML = errs[kk] ? `<span style="color:var(--alarm)">${esc(errs[kk])}</span>` : (f.hint ? esc(f.hint(axisCtx(k))) : (changedKeys(k).includes(kk) ? `applied ${+s.cfg[k][kk].toFixed(f.d)}` : ''));
        });
        updateApplyBar();
      });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !$('#bApply').disabled) apply(); });
    });
  }
  function apply() {
    const s = sim();
    if (!isEng()) return;
    const p = pending();
    if (p.bad) { App.toast('Correct the invalid values first.', 'error'); return; }
    if (!p.n) return;
    const next = s.cfg.map((c, k) => Object.assign({}, c, ui.draft[k]));
    const changes = [];
    next.forEach((c, k) => KEYS.forEach(key => { if (c[key] !== s.cfg[k][key]) changes.push([k, key, s.cfg[k][key], c[key]]); }));
    s.setConfig(next);
    changes.forEach(([k, key, a, b]) => s.log('EVENT', k, `${FIELDS.find(f => f.k === key).l} changed ${a} → ${b}`));
    draftFromSim(); renderParams(); App.emit('changed');
    App.toast(`Applied ${changes.length} change(s).`, 'ok');
  }
  function revert() { draftFromSim(); renderParams(); }

  // ---------- axis selector, digital table, HUD ----------
  const axisSuffix = (s, k) => { const nm = s.rb.joints[k].name; return nm.toUpperCase() === 'J' + (k + 1) ? '' : ' — ' + nm; };
  function selectAxis(k) {
    const s = sim(); if (!s || k < 0 || k >= s.n) return;
    ui.sel = k;
    $('#axisSel').value = String(k);
    App.state.viewer.setSelected(k);
    $('#trAxis').textContent = 'J' + (k + 1); $('#stAxis').textContent = `J${k + 1}` + axisSuffix(s, k);
    renderParams(); ui.trendDirty = true;
  }
  ui.selectAxis = selectAxis;
  function buildAxisUI() {
    const s = sim(), n = s.n;
    $('#axisSel').innerHTML = s.rb.joints.map((j, k) => `<option value="${k}">J${k + 1}${esc(axisSuffix(s, k))}</option>`).join('');
    $('#digBody').innerHTML = s.rb.joints.map((j, k) => `<tr id="dr${k}"><td><b>J${k + 1}</b></td><td>${esc(j.name)}</td><td></td><td class="n"></td><td class="n"></td><td class="n"></td><td class="n"></td><td class="n"></td><td class="n"></td><td class="n"></td><td></td></tr>`).join('');
    $$('#digBody tr').forEach((r, k) => r.addEventListener('click', () => selectAxis(k)));
    $('#hud').innerHTML = `<b>Joint position</b><div>${s.rb.joints.map((j, k) => `<div id="hj${k}"><span>J${k + 1}</span><span></span></div>`).join('')}</div><b style="margin-top:6px">TCP [mm]</b><div><div><span id="hTcp"></span></div></div>`;
  }
  function fillCopyTargets() {
    const s = sim();
    $('#cpTo').innerHTML = '<option value="all">All other axes</option>' + s.rb.joints.map((j, k) => k === ui.sel ? '' : `<option value="${k}">J${k + 1}</option>`).join('');
  }
  ui.refreshLive = function () {
    const s = sim(); if (!s) return;
    for (let k = 0; k < s.n; k++) {
      const p = s.snapshot(k), c = s.cfg[k], al = s.axisAlarm(k);
      const r = $('#dr' + k);
      if (r) {
        const td = r.children, warn = s.alarms.some(a => a.axis === k && a.active && a.sev === 'WARNING');
        td[2].textContent = p.mode === 'MAN' ? 'MANUAL' : p.step ? 'AUTO (step)' : 'AUTO';
        td[3].textContent = fmt(p.target, 2); td[4].textContent = fmt(p.ref, 2); td[5].textContent = fmt(p.pv, 2);
        td[6].textContent = fmtSigned(p.err, 3); td[7].textContent = fmtSigned(p.pvd, 1); td[8].textContent = fmtSigned(p.tau, 2); td[9].textContent = fmtSigned(p.out, 1);
        td[10].innerHTML = al ? '<span class="sev a">ALARM</span>' : warn ? '<span class="sev w">WARNING</span>' : '<span class="sev i">OK</span>';
        r.style.background = k === ui.sel ? 'var(--accent-l)' : '';
      }
      const h = $('#hj' + k);
      if (h) { h.className = (k === ui.sel ? 'on' : '') + (al ? ' al' : ''); h.lastChild.textContent = fmtSigned(p.pv, 1) + '°'; }
    }
    const T = App.state.viewer.T, rb = s.rb;
    if (T) { const tp = App.Tf.apply(T[rb.tcp.body], rb.tcp.point); $('#hTcp').textContent = tp.map(x => fmt(x * 1000, 1)).join('  '); }
    // operation fields follow the live state when not being edited
    const k = ui.sel, p = s.snapshot(k), a = document.activeElement;
    const spIn = $('#fSp'), spR = $('#rSp'), mIn = $('#fMan'), mR = $('#rMan');
    if (spIn && a !== spIn && a !== spR) { spIn.value = fmt(s.cfg[k].sp, 1); spR.value = s.cfg[k].sp; }
    if (mIn && a !== mIn && a !== mR) { mIn.value = fmt(p.manOut, 1); mR.value = p.manOut; }
    const segOn = $('#params .seg button.on');
    if (segOn && segOn.dataset.mode !== p.mode) renderParams();
    // header state
    const st = s.estop ? 'E-STOP' : s.running ? 'RUNNING' : 'STOPPED';
    $('#stTxt').textContent = st; $('#stDot').className = 'dot' + (s.estop ? ' est' : s.running ? ' run' : '');
    $('#bStart').disabled = s.running || s.estop; $('#bStop').disabled = !s.running;
    const est = $('#bEstop'); est.classList.toggle('active', !!s.estop); est.textContent = s.estop ? 'RELEASE E-STOP' : 'E-STOP';
    $('#bStep').disabled = !isEng() || !s.running || s.estop || s.ax.some(x => x.step);
    $('#fTime').textContent = 't = ' + App.fmtTime(s.t);
    const n = s.activeAlarms(), un = s.alarms.filter(x => !x.acked).length;
    $('#fAlm').textContent = n ? `${n} active alarm(s)` : 'No active alarms'; $('#fAlm').className = n ? 'alarm' : '';
    const ab = $('#tbAlm'); ab.textContent = un ? `⚠ ${un} alarm${un > 1 ? 's' : ''}` : n ? `${n} active` : 'No alarms'; ab.className = 'albtn' + (un ? ' on' : n ? ' act' : '');
    const pr = App.ProgUI.runner, pst = pr.state;
    $('#tbPrg').textContent = App.ProgUI.prog ? `${App.ProgUI.prog.name}: ${{ idle: 'ready', run: 'running', hold: pr.stopReq ? 'stopping' : 'hold', end: 'end', error: 'error' }[pst]}` : '—';
    $('#tbPrg').className = 'pgchip ' + pst;
    $('#tbRun').disabled = pst === 'run'; $('#tbHold').disabled = pst !== 'run'; $('#tbStop').disabled = !pr.active();
    if ($('#tbSpeed').value !== String(App.Anim.scale)) $('#tbSpeed').value = String(App.Anim.scale);
    // write only on change: repainting text over the WebGL canvas every 100 ms stalls some compositors
    const hm = App.Anim.replaying ? 'REPLAY' : s.ext ? 'PROGRAM' : '', hmEl = $('#hudMode');
    if (hmEl.textContent !== hm) hmEl.textContent = hm;
    $('#trMode').textContent = p.mode === 'MAN' ? 'MANUAL' : 'AUTO';
  };

  // ---------- alarms & log ----------
  const tstr = d => d.toLocaleTimeString('en-GB');
  function renderAlarms() {
    const s = sim(); if (!s) return;
    const rows = s.alarms.map(a => `<tr class="${!a.acked && a.sev === 'ALARM' ? 'alm-unack' + (a.active ? ' blink' : '') : a.sev === 'WARNING' && a.active ? 'wrn' : ''}">
      <td>${tstr(a.wall)}</td><td><span class="sev ${a.sev === 'ALARM' ? 'a' : 'w'}">${a.sev}</span></td><td>${a.axis < 0 ? '—' : 'J' + (a.axis + 1)}</td><td class="msgc">${esc(a.msg)}</td>
      <td>${a.active ? 'Active' : 'Cleared'}${a.acked ? ', acknowledged' : ', unacknowledged'}</td><td>${a.acked ? '' : `<button class="sm" data-ack="${a.id}">Ack</button>`}</td></tr>`);
    $('#almBody').innerHTML = rows.length ? rows.join('') : '<tr class="empty"><td colspan="6">No active or unacknowledged alarms</td></tr>';
    $$('#almBody [data-ack]').forEach(b => b.addEventListener('click', () => s.ack(+b.dataset.ack)));
    $('#bAckAll').disabled = !s.alarms.some(a => !a.acked);
    ui.refreshLive();
  }
  function renderLog() {
    const s = sim(); if (!s) return;
    const sev = e => e.sev === 'ALARM' ? 'a' : e.sev === 'WARNING' ? 'w' : 'i';
    $('#logBody').innerHTML = s.events.length ? s.events.slice(0, 300).map(e => `<tr><td>${tstr(e.wall)}</td><td class="n">${e.t.toFixed(3)}</td><td><span class="sev ${sev(e)}">${e.sev}</span></td><td>${e.axis}</td><td class="msgc">${esc(e.msg)}</td></tr>`).join('')
      : '<tr class="empty"><td colspan="5">No events</td></tr>';
  }
  let logQueued = false;
  App.on('log', () => { if (!logQueued) { logQueued = true; requestAnimationFrame(() => { logQueued = false; renderLog(); }); } });
  App.on('alarms', () => renderAlarms());
  App.on('step', res => {
    const s = sim();
    if (res) {
      $('#kOs').innerHTML = `${fmt(res.overshoot, 1)}<small> %</small>`;
      $('#kRise').innerHTML = res.rise == null ? 'n/a' : `${fmt(res.rise, 3)}<small> s</small>`;
      $('#kSet').innerHTML = res.settle == null ? '&gt; ' + res.dur + '<small> s</small>' : `${fmt(res.settle, 3)}<small> s</small>`;
      $('#kSse').innerHTML = `${fmt(res.sse, 3)}<small> °</small>`;
      $('#stMsg').className = 'msg'; $('#stMsg').textContent = `Result of J${res.axis + 1}, step ${res.step > 0 ? '+' : ''}${res.step}° over ${res.dur} s.`;
      ui.lastStep = res;
    } else if (s) { $('#stMsg').className = 'msg err'; $('#stMsg').textContent = 'The step test was aborted.'; }
    ui.stepDirty = true;
  });

  // ---------- robots ----------
  async function fillRobotSelect() {
    const lib = App.Library.builtins(), imp = await S.listRobots();
    ui.imported = imp;
    $('#robotSel').innerHTML = `<optgroup label="Library">${lib.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}</optgroup>`
      + (imp.length ? `<optgroup label="Imported">${imp.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}</optgroup>` : '');
    if (App.state.rb) $('#robotSel').value = App.state.rb.id;
  }
  ui.fillRobotSelect = fillRobotSelect;
  function getDef(id) { return App.Library.has(id) ? App.Library.get(id) : (ui.imported || []).find(r => r.id === id) || null; }
  ui.getDef = getDef;

  async function importRobot() {
    if (!isEng()) return;
    const how = await modal('Import robot (URDF)', `<p>Select the folder of the robot description (it must contain the <b>.urdf</b> file and its <b>STL</b> or <b>OBJ</b> meshes, sub-folders included), or select the files directly.</p>
      <p class="hint">Mesh references such as <code>package://robot/meshes/link1.stl</code> are matched by file name. Xacro and COLLADA (.dae) files are not supported. Units in the URDF are metres, kilograms and radians.</p>`,
      [{ label: 'Cancel', value: null }, { label: 'Select files…', value: 'files' }, { label: 'Select folder…', value: 'dir', pri: true }]);
    if (!how) return;
    const files = await App.pickFiles(how === 'dir' ? { directory: true, multiple: true } : { multiple: true, accept: '.urdf,.stl,.obj' });
    if (!files.length) return;
    await importFromFiles(files);
  }
  async function importFromFiles(files) {
    const s = sim();
    modal('Importing robot…', `<div class="prog" id="impProg">Reading files…</div>`, []);
    let res;
    try { res = await App.Urdf.importFiles(files, m => { const e = $('#impProg'); if (e) e.textContent = m; }); App.Robot.create(res.def); }
    catch (e) {
      closeModal(null);
      await modal('Import failed', `<div class="report"><span class="err">${esc(e.message || e)}</span></div>`, [{ label: 'Close', value: true, pri: true }]);
      s && s.log('EVENT', -1, `Robot import failed: ${e.message || e}`);
      return null;
    }
    closeModal(null);
    const r = res.report;
    const html = `<div class="report"><div><b>${esc(r.name)}</b></div>
      <div>${r.links} links, ${r.dofs.length} axes: ${r.dofs.map(esc).join(', ')}</div>
      <div>${r.meshes} mesh file(s), ${r.triangles.toLocaleString('en')} triangles, estimated reach ${fmt(res.def.reach * 1000, 0)} mm</div>
      ${r.warnings.length ? `<div style="margin-top:6px"><b>Warnings</b><ul>${r.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : '<div style="margin-top:6px;color:var(--ok)">No warnings.</div>'}</div>
      <p style="margin-top:8px">Add this robot to the library and load it?</p>`;
    const ok = await modal('Import report', html, [{ label: 'Cancel', value: false }, { label: 'Add and load', value: true, pri: true }]);
    if (!ok) return null;
    try { await S.putRobot(res.def); }
    catch (e) { App.toast('The robot could not be stored: ' + (e.message || e), 'error', 8000); return null; }
    await fillRobotSelect();
    App.loadRobot(res.def.id);
    sim().log('EVENT', -1, `Robot "${res.def.name}" imported (${r.dofs.length} axes)`);
    App.toast(`Robot "${res.def.name}" imported.`, 'ok');
    return res;
  }
  ui.importFromFiles = importFromFiles;
  async function removeRobot() {
    const rb = App.state.rb;
    if (!isEng() || !rb || rb.source !== 'urdf') return;
    if (!(await confirmBox('Remove robot', `Remove the imported robot <b>${esc(rb.name)}</b> and its saved settings from this computer? This cannot be undone.`, 'Remove'))) return;
    await S.deleteRobot(rb.id);
    S.ls.del('cfg.' + rb.id);
    await fillRobotSelect();
    App.loadRobot(App.Library.ids()[0]);
    App.toast(`Robot "${rb.name}" removed.`, 'ok');
  }
  function robotInfo() {
    const rb = App.state.rb, s = sim(), d = rb.def;
    const mass = rb.dyn.m.reduce((a, b) => a + b, 0) - rb.dyn.payload;
    const rows = rb.joints.map((j, k) => `<tr><td>J${k + 1}</td><td>${esc(j.name)}</td><td class="n">${fmt(s.hw[k].lo, 1)}</td><td class="n">${fmt(s.hw[k].hi, 1)}</td><td class="n">${fmt(s.hw[k].vel, 0)}</td><td class="n">${j.effort ? fmt(j.effort, 1) : '—'}</td></tr>`).join('');
    modal(rb.name, `<p>${esc(d.description || '')}</p>
      <p>Source: ${rb.source === 'urdf' ? 'imported URDF' : 'built-in library (approximate geometry and mass properties)'} · Total moving mass ${fmt(mass, 2)} kg · Reach ${fmt(rb.reach * 1000, 0)} mm${rb.payloadMax ? ` · Rated payload ${rb.payloadMax} kg` : ''}</p>
      <table><thead><tr><th>Axis</th><th>Joint</th><th class="n">Min [°]</th><th class="n">Max [°]</th><th class="n">Speed [°/s]</th><th class="n">Effort [N·m]</th></tr></thead><tbody>${rows}</tbody></table>`,
      [{ label: 'Close', value: true, pri: true }]);
  }

  // ---------- presets ----------
  async function savePreset() {
    const s = sim(), rb = s.rb;
    const data = { format: 'armctrl-preset', version: 1, robotId: rb.id, robotName: rb.name, payload: s.payload, savedAt: new Date().toISOString(),
      axes: s.cfg.map((c, k) => { const o = { joint: rb.joints[k].name, sp: c.sp, mode: s.ax[k].mode }; KEYS.forEach(key => { o[key] = c[key]; }); return o; }) };
    const name = await App.saveText(`${rb.name.replace(/[^\w.-]+/g, '_')}_preset.json`, JSON.stringify(data, null, 2), 'application/json', 'json');
    if (name) { s.log('EVENT', -1, `Preset saved (${name})`); App.toast(`Preset saved: ${name}`, 'ok'); }
  }
  async function loadPreset() {
    if (!isEng()) return;
    const files = await App.pickFiles({ accept: '.json' });
    if (!files.length) return;
    let data;
    try { data = JSON.parse(await files[0].text()); }
    catch (e) { App.toast('The file is not valid JSON.', 'error'); return; }
    await applyPreset(data, files[0].name);
  }
  async function applyPreset(data, fname) {
    const fail = m => { modal('Preset not loaded', `<div class="report"><span class="err">${esc(m)}</span></div>`, [{ label: 'Close', value: true, pri: true }]); return false; };
    if (!data || data.format !== 'armctrl-preset' || data.version !== 1 || !Array.isArray(data.axes)) return fail('This file is not an ArmCtrl preset (format armctrl-preset, version 1).');
    if (data.robotId !== App.state.rb.id) {
      const def = getDef(data.robotId);
      if (!def) return fail(`The preset belongs to robot "${data.robotName || data.robotId}", which is not available on this computer.`);
      if (!(await confirmBox('Switch robot', `The preset belongs to <b>${esc(def.name)}</b>. Switch to this robot and load the preset?`, 'Switch and load'))) return false;
      App.loadRobot(def.id);
    }
    const s = sim();
    if (data.axes.length !== s.n) return fail(`The preset has ${data.axes.length} axes, the robot has ${s.n}.`);
    const next = [], errs = [];
    data.axes.forEach((a, k) => {
      const c = Object.assign({}, s.cfg[k]);
      KEYS.forEach(key => { c[key] = Number(a[key]); });
      KEYS.forEach(key => { const e = validate(k, key, c[key], c, s.hw[k]); if (e) errs.push(`J${k + 1} ${FIELDS.find(f => f.k === key).l}: ${e}`); });
      next.push(c);
    });
    const pl = Number(data.payload);
    if (!(pl >= 0 && pl <= 1000)) errs.push('Payload must be between 0 and 1000 kg.');
    if (errs.length) return fail('Invalid values:\n' + errs.slice(0, 8).join('; '));
    s.setConfig(next);
    s.setPayload(pl);
    data.axes.forEach((a, k) => {
      if (a.mode === 'MAN' || a.mode === 'AUTO') s.setMode(k, a.mode);
      if (Number.isFinite(+a.sp)) s.setTarget(k, +a.sp);
    });
    draftFromSim(); $('#payload').value = pl; renderParams(); App.emit('changed');
    s.log('EVENT', -1, `Preset loaded${fname ? ' (' + fname + ')' : ''}`);
    App.toast('Preset loaded.', 'ok');
    return true;
  }
  ui.applyPreset = applyPreset;

  // ---------- init per robot ----------
  ui.onRobot = function () {
    const s = sim();
    ui.sel = Math.min(ui.sel, s.n - 1);
    draftFromSim(); buildAxisUI();
    $('#rbName').textContent = s.rb.name; $('#mbRobot').textContent = s.rb.name;
    $('#payload').value = s.payload;
    $('#payHint').textContent = s.rb.payloadMax ? `Rated payload ${s.rb.payloadMax} kg. Payload is modelled as a point mass at the TCP.` : 'Payload is modelled as a point mass at the TCP.';
    $('#fRobot').textContent = 'Robot: ' + s.rb.name;
    $('#robotSel').value = s.rb.id;
    ui.lastStep = null; ['#kOs', '#kRise', '#kSet', '#kSse'].forEach(x => { $(x).textContent = '—'; });
    $('#stMsg').className = 'msg'; $('#stMsg').textContent = 'Starts from the current position of the selected axis.';
    ui.stepDirty = true; ui.trendDirty = true;
    selectAxis(ui.sel); refreshAccess(); renderAlarms(); renderLog();
  };

  function copyPid() {
    if (!isEng()) return;
    const k = ui.sel, to = $('#cpTo').value, src = ui.draft[k];
    if (['kp', 'ki', 'kd'].some(key => ui.raw[k][key] != null)) { App.toast('Correct the PID values of this axis first.', 'error'); return; }
    const targets = to === 'all' ? sim().rb.joints.map((_, i) => i).filter(i => i !== k) : [+to];
    targets.forEach(i => ['kp', 'ki', 'kd'].forEach(key => { ui.draft[i][key] = src[key]; delete ui.raw[i][key]; }));
    updateApplyBar();
    App.toast(`PID gains of J${k + 1} copied to ${to === 'all' ? 'all other axes' : 'J' + (+to + 1)} (draft). Press Apply to use them.`);
  }

  // ---------- actions used by the toolbar, menus and keyboard shortcuts ----------
  const act = {
    start() { const e = sim().start(); if (e) App.toast(e, 'error'); },
    stop() { sim().stop(); },
    async reset() {
      const s = sim();
      if (s.estop) { App.toast('Release the E-STOP first.', 'error'); return; }
      if (s.running && !(await confirmBox('Reset simulation', 'The simulation is running. Stop it, move all axes back to the home position and clear the recorded trend data?', 'Reset'))) return;
      s.reset(false); App.state.viewer.setPose(s.q); App.Anim.clearTrail(); renderParams(); ui.trendDirty = true;
    },
    estop() { const s = sim(); s.setEstop(!s.estop); renderParams(); },
    login() { if (!isEng()) login(); },
    logout() { if (isEng()) setUser('OPERATOR'); },
    async changePassword() {
      if (!isEng()) return;
      if (await setPassword('Change engineer password', true)) { App.toast('Password changed.', 'ok'); sim().log('EVENT', -1, 'Engineer password changed'); }
    },
    savePreset, loadPreset, importRobot, removeRobot, robotInfo,
    ackAll() { sim().ackAll(); },
    async exportTrend() { $('#bCsv').click(); },
    async exportLog() { $('#bLogCsv').click(); },
    async changeRobot(id) {
      const s = sim();
      if (!id || (s && id === s.rb.id)) return;
      if (s && s.running && !(await confirmBox('Change robot', 'The simulation is running. Stop it and load another robot?', 'Change robot'))) return;
      if (pending().n && !(await confirmBox('Discard changes', 'There are pending parameter changes that were not applied. Discard them?', 'Discard'))) return;
      if (App.ProgUI.runner.active()) App.ProgUI.runner.abort('robot change');
      App.loadRobot(id);
    },
  };
  ui.act = act;

  // ---------- static bindings ----------
  ui.init = function () {
    $('#fVer').textContent = 'ArmCtrl v' + App.VERSION;
    ui.collapsed = S.ls.get('collapsed', []); if (!Array.isArray(ui.collapsed)) ui.collapsed = [];
    $('#bStart').addEventListener('click', act.start);
    $('#bStop').addEventListener('click', act.stop);
    $('#bReset').addEventListener('click', act.reset);
    $('#bEstop').addEventListener('click', act.estop);
    $('#bUser').addEventListener('click', () => (isEng() ? act.logout() : act.login()));
    $('#axisSel').addEventListener('change', e => selectAxis(+e.target.value));
    $('#tbSpeed').addEventListener('change', e => App.Anim.setScale(+e.target.value));
    $('#tbRun').addEventListener('click', () => App.ProgUI.run());
    $('#tbHold').addEventListener('click', () => App.ProgUI.hold());
    $('#tbStop').addEventListener('click', () => App.ProgUI.stop());
    $('#tbAlm').addEventListener('click', () => App.Panels.open('alarms'));
    $('#bApply').addEventListener('click', apply);
    $('#bRevert').addEventListener('click', revert);
    $('#bDefAxis').addEventListener('click', () => {
      if (!isEng()) return;
      const d = App.Sim.defaults(App.Robot.create(sim().rb.def))[ui.sel];
      KEYS.forEach(key => { ui.draft[ui.sel][key] = d[key]; delete ui.raw[ui.sel][key]; });
      renderParams(); App.toast(`Default values of J${ui.sel + 1} loaded into the draft. Press Apply to use them.`);
    });
    $('#bPayload').addEventListener('click', () => {
      if (!isEng()) return;
      const v = Number($('#payload').value.replace(',', '.'));
      if (!(v >= 0 && v <= 1000)) { App.toast('Payload must be between 0 and 1000 kg.', 'error'); return; }
      const s = sim(), old = s.payload;
      s.setPayload(v); App.emit('changed');
      s.log('EVENT', -1, `Payload changed ${old} → ${v} kg`);
      if (s.rb.payloadMax && v > s.rb.payloadMax) App.toast(`Payload ${v} kg exceeds the rated ${s.rb.payloadMax} kg.`, 'warn');
      else App.toast(`Payload set to ${v} kg.`, 'ok');
    });
    $('#payload').addEventListener('keydown', e => { if (e.key === 'Enter') $('#bPayload').click(); });
    $('#bStep').addEventListener('click', () => {
      const size = Number($('#stSize').value.replace(',', '.')), dur = Number($('#stDur').value.replace(',', '.'));
      const err = !Number.isFinite(size) || !Number.isFinite(dur) ? 'Step size and record time must be numbers.' : sim().startStepTest(ui.sel, size, dur);
      $('#stMsg').className = 'msg' + (err ? ' err' : '');
      $('#stMsg').textContent = err || `Step test of J${ui.sel + 1} running…`;
    });
    $('#bCsv').addEventListener('click', async () => {
      const s = sim();
      if (!s.rec.count) { App.toast('No data recorded yet.', 'warn'); return; }
      const name = await App.saveText(`${s.rb.name.replace(/[^\w.-]+/g, '_')}_trend.csv`, s.csv(), 'text/csv', 'csv');
      if (name) App.toast(`Exported ${s.rec.count} samples to ${name}.`, 'ok');
    });
    $('#bAckAll').addEventListener('click', () => sim().ackAll());
    $('#bLogCsv').addEventListener('click', async () => {
      const s = sim(), q = v => `"${String(v).replace(/"/g, '""')}"`;
      const text = 'time,sim_t_s,type,axis,message\n' + s.events.slice().reverse().map(e => [e.wall.toISOString(), e.t.toFixed(3), e.sev, e.axis, q(e.msg)].join(',')).join('\n') + '\n';
      const name = await App.saveText('event_log.csv', text, 'text/csv', 'csv');
      if (name) App.toast(`Event log exported to ${name}.`, 'ok');
    });
    $('#bLogClr').addEventListener('click', async () => {
      if (!isEng()) return;
      if (!(await confirmBox('Clear event log', 'Delete all entries of the event log?', 'Clear'))) return;
      sim().events.length = 0; sim().log('EVENT', -1, 'Event log cleared by engineer');
    });
    $('#bImport').addEventListener('click', importRobot);
    $('#bDelRobot').addEventListener('click', removeRobot);
    $('#bInfo').addEventListener('click', robotInfo);
    $('#robotSel').addEventListener('change', async e => {
      await act.changeRobot(e.target.value);
      e.target.value = App.state.rb.id;
    });
    $('#trWin').addEventListener('change', () => { ui.trendDirty = true; });
    $('#trFreeze').addEventListener('change', () => { ui.trendDirty = true; ui.freezeT = sim().t; });
    $('#modal').addEventListener('keydown', e => {
      if (e.key === 'Escape' && $('#mBtns button')) closeModal(null);
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { const p = $('#mBtns button.pri'); if (p) p.click(); }
    });
    window.addEventListener('beforeunload', e => { if (pending().n) { e.preventDefault(); e.returnValue = ''; } });
  };
  ui.pending = pending;
  ui.KEYS = KEYS;
  ui.validate = validate;
})();
