// Trend tab: live curves of all axes, recordings of all joints at once, cursor with values.
'use strict';
(function () {
  const { $, $$, esc, fmt } = App;
  // one colour per axis, distinguishable with red-green colour blindness (same values as --j1 … --j6 in analysis.css)
  const COLORS = ['#2A78D6', '#B93E00', '#16A085', '#8A2B8F', '#D79B00', '#23272E'];
  // value = field a − field b (b < 0: only a); recorder fields: 0 setpoint, 1 position, 2 output, 3 speed, 4 torque
  const SIGNALS = [
    { id: 'pos', label: 'Position', unit: '°', d: 2, min: 2, a: 1, b: -1 },
    { id: 'err', label: 'Following error', unit: '°', d: 3, min: 0.1, a: 0, b: 1 },
    { id: 'speed', label: 'Speed', unit: '°/s', d: 1, min: 2, a: 3, b: -1 },
    { id: 'torque', label: 'Torque', unit: 'N·m', d: 2, min: 1, a: 4, b: -1 },
    { id: 'out', label: 'Output', unit: '%', d: 1, min: 10, a: 2, b: -1 },
  ];
  const MAX_REC = 10, MAX_N = 60000, FONT = '12px "Cascadia Mono",Consolas,monospace';
  const sim = () => App.state.sim;

  // ---------- axis scale ----------
  function ticks(lo, hi, count) {
    const raw = (hi - lo || 1) / Math.max(1, count), p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw * (1 - 1e-9)) || raw, out = [];
    let d = 0;
    while (d < 6 && Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-6 * step * 10 ** d) d++;
    for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-6 && out.length < 100; i++) out.push(i * step);
    return { out, step, d };
  }
  // the range with some room, never smaller than min
  function pad(lo, hi, min) {
    if (!(lo <= hi)) { lo = 0; hi = 0; }
    const span = Math.max(hi - lo, min) * 1.12, mid = (hi + lo) / 2;
    return [mid - span / 2, mid + span / 2];
  }

  // ---------- samples ----------
  // A source is { t, d, cap, start, count, n, nf }: a ring buffer (the recorder of the simulation) or a copy (start 0).
  const live = { t: null, d: null, cap: 1, start: 0, count: 0, n: 6, nf: 5 };
  function ring(s) {
    const r = s.rec;
    live.t = r.t; live.d = r.d; live.cap = r.t.length; live.count = r.count; live.start = (r.head - r.count + live.cap) % live.cap;
    live.n = s.n; live.nf = App.Sim.NF;
    return live;
  }
  const timeAt = (src, j) => src.t[(src.start + j) % src.cap];
  // first sample with time >= t (count when there is none)
  function find(src, t) {
    let lo = 0, hi = src.count;
    while (lo < hi) { const m = (lo + hi) >> 1; if (timeAt(src, m) < t) lo = m + 1; else hi = m; }
    return lo;
  }
  function value(src, j, k, a, b) {
    const o = ((src.start + j) % src.cap) * src.n * src.nf + k * src.nf;
    return b < 0 ? src.d[o + a] : src.d[o + a] - src.d[o + b];
  }
  const meta = s => ({ robot: s.rb.name, payload: s.payload, control: s.control || 'pid', date: new Date() });
  // copy of everything the simulation has recorded, or null
  function snapshot() {
    const s = sim();
    if (!s || !s.rec.count) return null;
    const src = ring(s), w = src.n * src.nf, t = new Float64Array(src.count), d = new Float32Array(src.count * w), first = Math.min(src.count, src.cap - src.start);
    t.set(src.t.subarray(src.start, src.start + first)); t.set(src.t.subarray(0, src.count - first), first);
    d.set(src.d.subarray(src.start * w, (src.start + first) * w)); d.set(src.d.subarray(0, (src.count - first) * w), first * w);
    return Object.assign({ name: 'Everything recorded', t, d, cap: t.length, start: 0, count: t.length, n: src.n, nf: src.nf }, meta(s));
  }

  // ---------- state ----------
  const show = [true, true, true, true, true, true];
  let root, cv, ov, tip, recs = [], seq = 0, rec = null, view = null, frozen = false, tEnd = 0;
  let sig = SIGNALS[0], separate = false, win = 20, recWin = 0; // recWin 0 = the whole recording
  let dirty = true, drawn = -1, lastDraw = 0, lastT = 0, mouse = null, cells = [], range = [0, 1], tipHtml = '', project = null;
  const visible = () => App.Shell.tabVisible('bottom', 'trend');
  const el = s => $(s, root);

  function build(host) {
    host.innerHTML = `<div class="an-root an-trend">
      <div class="an-bar">
        <button class="an-rec" data-a="rec"><i></i><span></span></button>
        <select data-a="src" aria-label="Shown data"></select>
        <button data-a="freeze"></button>
        <select data-a="win" aria-label="Time window"></select>
        <span class="an-chips" role="group" aria-label="Axes"><button data-ax="-1">All</button>${COLORS.map((c, k) => `<button data-ax="${k}" title="Show or hide J${k + 1}"><i style="background:${c}"></i>J${k + 1}</button>`).join('')}</span>
        <select data-a="sig" aria-label="Signal">${SIGNALS.map(s => `<option value="${s.id}">${s.label}</option>`).join('')}</select>
        <span class="seg an-lay"><button data-lay="0" title="All axes in one plot">Together</button><button data-lay="1" title="One plot for each axis">Separate</button></span>
        <button data-a="export" class="an-end">Export…</button>
      </div>
      <div class="an-plot"><canvas></canvas><canvas class="an-over"></canvas><div class="an-tip" hidden></div></div>
    </div>`;
    root = host.firstElementChild;
    [cv, ov] = $$('canvas', root); tip = el('.an-tip');
    el('.an-bar').addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.ax != null) toggleAxis(+b.dataset.ax);
      else if (b.dataset.lay != null) separate = b.dataset.lay === '1';
      else if (b.dataset.a === 'rec') toggleRec();
      else if (b.dataset.a === 'freeze') { if (view) select(null); else setFrozen(!frozen); }
      else if (b.dataset.a === 'export') { if (sim()) App.Export.dialog({ kind: 'trend', recording: view }); }
      refresh();
    });
    el('[data-a=sig]').addEventListener('change', e => { sig = SIGNALS.find(s => s.id === e.target.value) || SIGNALS[0]; refresh(); });
    el('[data-a=win]').addEventListener('change', e => { if (view) { recWin = +e.target.value; tEnd = recWin || view.dur; } else win = +e.target.value; refresh(); });
    el('[data-a=src]').addEventListener('change', e => select(recs.find(r => r.id === +e.target.value) || null));
    ov.addEventListener('pointermove', e => { const r = ov.getBoundingClientRect(); mouse = { x: e.clientX - r.left, y: e.clientY - r.top }; if (!pan(e)) cursor(); });
    ov.addEventListener('pointerleave', () => { mouse = null; cursor(); });
    ov.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !(view || frozen) || !cells.length) return;
      grab = { x: e.clientX, tEnd: range[1] };
      try { ov.setPointerCapture(e.pointerId); } catch (_) { /* pointer already released */ }
    });
    ['pointerup', 'pointercancel'].forEach(n => ov.addEventListener(n, () => { grab = null; }));
    App.on('robot', onRobot);
    App.on('project', () => { if (!App.state.project) clear(); });
    App.on('resize', () => { dirty = true; });
    App.on('frame', frame);
    App.on('live', recLabel);
    fillSources(); refresh();
  }
  let grab = null;
  // drag a frozen curve or a recording sideways
  function pan(e) {
    if (!grab || !cells.length) return false;
    const w = range[1] - range[0], s = sim(), src = view || (s && ring(s));
    if (!src || !src.count) return false;
    const last = timeAt(src, src.count - 1), first = view ? 0 : timeAt(src, 0);
    tEnd = App.clamp(grab.tEnd - (e.clientX - grab.x) / cells[0].w * w, Math.min(first + w, Math.max(last, w)), Math.max(last, w));
    dirty = true;
    return true;
  }
  function toggleAxis(k) {
    if (k < 0) { const all = show.every(Boolean); show.fill(!all); if (all) show[Math.max(0, Math.min(5, App.state.sel))] = true; }
    else show[k] = !show[k];
  }
  function setFrozen(f) { frozen = f; if (f) tEnd = range[1]; }
  function select(r) {
    view = r; frozen = false;
    if (r) { recWin = 0; tEnd = r.dur; }
    refresh();
  }
  function fillSources() {
    const s = el('[data-a=src]');
    s.innerHTML = '<option value="0">Live</option>' + recs.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
  }
  const setText = (e, t) => { if (e.textContent !== t) e.textContent = t; };
  function refresh() {
    $$('[data-ax]', root).forEach(b => { const k = +b.dataset.ax, on = k < 0 ? show.every(Boolean) : show[k]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $$('[data-lay]', root).forEach(b => b.classList.toggle('on', (b.dataset.lay === '1') === separate));
    const src = el('[data-a=src]'), fz = el('[data-a=freeze]'), w = el('[data-a=win]'), mode = view ? 'rec' : 'live';
    src.disabled = !recs.length; src.value = String(view ? view.id : 0);
    setText(fz, view ? 'Back to live' : 'Freeze'); fz.classList.toggle('on', !view && frozen);
    fz.title = view ? 'Show the running simulation again' : 'Hold the picture; drag it sideways to look back';
    if (w.dataset.mode !== mode) {
      w.dataset.mode = mode;
      w.innerHTML = (view ? '<option value="0">Whole recording</option>' : '') + [10, 20, 60].map(v => `<option value="${v}">${v} s</option>`).join('');
    }
    w.value = String(view ? recWin : win);
    recLabel();
    dirty = true;
  }
  function recLabel() {
    const b = el('.an-rec'), t = rec ? Math.max(0, rec.last - rec.t0) : 0;
    setText($('span', b), rec ? `Stop recording ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : 'Record');
    if (b.classList.contains('on') !== !!rec) { b.classList.toggle('on', !!rec); }
    const title = rec ? 'Stop and show the recording' : 'Record all six joints together';
    if (b.title !== title) b.title = title;
  }

  // ---------- recording ----------
  async function toggleRec() {
    if (rec) { finish(); return; }
    let s = sim();
    if (!s) return;
    if (s.estop) { App.toast('Release the E-STOP first.', 'warn'); return; }
    if (!s.running) { await App.Control.startStop(); s = sim(); }
    if (!s || !s.running || rec) return;
    const w = s.n * App.Sim.NF;
    rec = { sim: s, t0: s.t, last: s.t, count: 0, w, t: new Float64Array(6000), d: new Float32Array(6000 * w), meta: meta(s) };
    select(null);
  }
  // copy the samples that are new since the last frame, so that a reset of the simulation cannot destroy them
  function capture() {
    const s = rec.sim, r = s.rec, cap = r.t.length, w = rec.w;
    if (s !== sim() || s.t < rec.last - 1e-9) { finish(); return; }
    let m = 0;
    while (m < r.count && r.t[(r.head - 1 - m + 2 * cap) % cap] > rec.last + 1e-9) m++;
    m = Math.min(m, MAX_N - rec.count);
    if (m > 0) {
      if (rec.count + m > rec.t.length) {
        const size = Math.min(MAX_N, Math.max(rec.t.length * 2, rec.count + m)), t = new Float64Array(size), d = new Float32Array(size * w);
        t.set(rec.t); d.set(rec.d); rec.t = t; rec.d = d;
      }
      for (let j = m; j >= 1; j--) {
        const i = (r.head - j + cap) % cap, o = rec.count * w, p = i * w;
        rec.t[rec.count] = r.t[i] - rec.t0;
        for (let q = 0; q < w; q++) rec.d[o + q] = r.d[p + q];
        rec.last = r.t[i]; rec.count++;
      }
    }
    if (rec.count >= MAX_N) { finish(); App.toast('The recording ended after 10 minutes, the longest possible time.', 'warn', 6000); }
  }
  function finish() {
    const r = rec; rec = null;
    if (!r) return;
    if (r.count < 2) { App.toast('Nothing was recorded.', 'warn'); refresh(); return; }
    const it = Object.assign({ id: ++seq, name: 'Recording ' + seq, t: r.t.slice(0, r.count), d: r.d.slice(0, r.count * r.w), cap: r.count, start: 0, count: r.count, n: r.w / App.Sim.NF, nf: App.Sim.NF, dur: r.t[r.count - 1] }, r.meta);
    recs.push(it);
    if (recs.length > MAX_REC) { const old = recs.shift(); App.toast(`${old.name} was removed. The last ${MAX_REC} recordings are kept.`, 'warn', 6000); }
    fillSources(); select(it);
  }
  function clear() {
    rec = null; view = null; recs = []; seq = 0; frozen = false; lastT = 0; mouse = null;
    fillSources(); refresh(); cursor();
  }
  function onRobot() {
    const p = App.state.project, same = p && p === project, had = recs.length || rec;
    project = p;
    clear();
    if (same && had) App.toast('The recordings were removed because the arm was changed.', 'warn', 6000);
  }

  // ---------- drawing ----------
  function frame() {
    const s = sim();
    if (!s) return;
    if (rec) capture();
    if (s.t < lastT - 1e-9) { dirty = true; if (frozen) { frozen = false; refresh(); } } // the simulation was reset
    lastT = s.t;
    const now = performance.now();
    if (now - lastDraw < 50 || !(dirty || (!view && !frozen && s.t !== drawn)) || !visible()) return;
    lastDraw = now;
    draw(s);
  }
  function setup(c) {
    const box = c.parentElement, W = box.clientWidth, H = box.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    const pw = Math.max(1, Math.round(W * dpr)), ph = Math.max(1, Math.round(H * dpr));
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    return { g, W, H };
  }
  function draw(s) {
    const { g, W, H } = setup(cv);
    cells = [];
    if (W < 80 || H < 50) return;
    dirty = false; drawn = s.t;
    const src = view || ring(s);
    let t0, t1;
    if (view) { const w = Math.max(recWin ? Math.min(recWin, view.dur) : view.dur, 0.05); t1 = App.clamp(tEnd, w, Math.max(w, view.dur)); t0 = t1 - w; }
    else { t1 = Math.max(frozen ? tEnd : s.t, win); t0 = t1 - win; }
    range = [t0, t1];
    const axes = []; show.forEach((on, k) => { if (on && k < src.n) axes.push(k); });
    const j0 = Math.max(0, find(src, t0) - 1), j1 = Math.min(src.count, find(src, t1 + 1e-9) + 1);
    const L = 58, T = 20, B = 22;
    if (!axes.length) note(g, W, H, 'Choose at least one axis.');
    else if (separate && axes.length > 1) {
      const rows = Math.max(1, Math.min(axes.length, Math.floor((H - B) / 74))), cols = Math.ceil(axes.length / rows), cw = W / cols, used = Math.ceil(axes.length / cols), ch = (H - B) / used;
      axes.forEach((k, i) => cell(g, src, [k], { x: (i % cols) * cw + L, y: Math.floor(i / cols) * ch + T, w: cw - L - 12, h: ch - T - 6 }, j0, j1, i + cols >= axes.length));
    } else cell(g, src, axes, { x: L, y: T, w: W - L - (axes.length === 1 ? 12 : W < 640 ? 36 : 92), h: H - T - B - 2 }, j0, j1, true);
    if (axes.length && j1 <= j0) note(g, W, H, s.running ? 'Waiting for data…' : 'No data yet. Press Record or start the simulation.');
    cursor();
  }
  function note(g, W, H, text) {
    g.font = '14px "Segoe UI",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText(text).width + 20;
    g.fillStyle = '#fff'; g.fillRect((W - w) / 2, H / 2 - 13, w, 26);
    g.fillStyle = '#566272'; g.fillText(text, W / 2, H / 2);
  }
  // one plot; c: { x, y, w, h } of the plot area
  function cell(g, src, axes, c, j0, j1, showX) {
    if (c.w < 20 || c.h < 10) return;
    const [t0, t1] = range, pos = sig.id === 'pos';
    let lo = Infinity, hi = -Infinity;
    for (const k of axes) for (let j = j0; j < j1; j++) {
      const v = value(src, j, k, sig.a, sig.b);
      if (v < lo) lo = v; if (v > hi) hi = v;
      if (pos) { const u = value(src, j, k, 0, -1); if (u < lo) lo = u; if (u > hi) hi = u; }
    }
    [lo, hi] = pad(lo, hi, sig.min);
    Object.assign(c, { lo, hi, axes }); cells.push(c);
    const sx = c.w / (t1 - t0), Y = v => c.y + (hi - v) / (hi - lo) * c.h;
    // grid and scales
    g.font = FONT; g.lineWidth = 1; g.fillStyle = '#fff'; g.fillRect(c.x, c.y, c.w, c.h);
    g.strokeStyle = '#E3E7EB'; g.fillStyle = '#566272';
    const xt = ticks(t0, t1, c.w / 80), yt = ticks(lo, hi, Math.max(2, c.h / 32));
    g.beginPath();
    xt.out.forEach(v => { const x = Math.round(c.x + (v - t0) * sx) + 0.5; g.moveTo(x, c.y); g.lineTo(x, c.y + c.h); });
    yt.out.forEach(v => { const y = Math.round(Y(v)) + 0.5; g.moveTo(c.x, y); g.lineTo(c.x + c.w, y); });
    g.stroke();
    g.textAlign = 'right'; g.textBaseline = 'middle';
    yt.out.forEach(v => g.fillText(v.toFixed(yt.d), c.x - 5, Y(v)));
    if (showX) { g.textAlign = 'center'; g.textBaseline = 'top'; xt.out.forEach(v => { const x = c.x + (v - t0) * sx; if (x < c.x + c.w - 8) g.fillText(v.toFixed(xt.d) + ' s', x, c.y + c.h + 5); }); }
    g.strokeStyle = '#9AA4B0'; g.strokeRect(c.x + 0.5, c.y + 0.5, c.w, c.h);
    // curves
    g.save(); g.beginPath(); g.rect(c.x, c.y, c.w, c.h); g.clip(); g.lineJoin = 'round';
    for (const k of axes) {
      g.strokeStyle = COLORS[k];
      if (pos) { g.lineWidth = 1.3; g.setLineDash([6, 4]); curve(g, src, j0, j1, k, 0, -1, c, sx); g.setLineDash([]); }
      g.lineWidth = 2; curve(g, src, j0, j1, k, sig.a, sig.b, c, sx);
    }
    g.restore();
    // caption and latest values
    const last = j1 - 1, val = k => (last >= j0 ? fmt(value(src, last, k, sig.a, sig.b), sig.d) : '');
    g.font = '600 12px "Segoe UI",sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#1D2733';
    const single = axes.length === 1, cap = single ? `J${axes[0] + 1}` : '';
    let x = c.x;
    if (single) { g.fillStyle = COLORS[axes[0]]; g.fillRect(x, c.y - 14, 9, 9); g.fillStyle = '#1D2733'; g.fillText(cap, x + 14, c.y - 9); x += 34; }
    const head = single ? `${val(axes[0])} ${val(axes[0]) && sig.unit}` : `${sig.label} [${sig.unit}]`;
    g.font = single ? FONT : '12px "Segoe UI",sans-serif'; g.fillText(head, x, c.y - 9);
    if (pos && c.w > 330) { g.font = '12px "Segoe UI",sans-serif'; g.textAlign = 'right'; g.fillStyle = '#566272'; g.fillText('solid: position   dashed: setpoint', c.x + c.w, c.y - 9); }
    if (!single && last >= j0) {
      const wide = cv.clientWidth - c.x - c.w > 60, tags = axes.map(k => ({ k, y: Y(value(src, last, k, sig.a, sig.b)) })).sort((a, b) => a.y - b.y), gap = Math.min(15, c.h / tags.length);
      tags.forEach((t, i) => { t.y = Math.max(t.y, c.y + 6 + i * gap, i ? tags[i - 1].y + gap : 0); });
      for (let i = tags.length - 1, max = c.y + c.h - 4; i >= 0; i--, max -= gap) if (tags[i].y > max) tags[i].y = max;
      g.font = FONT; g.textAlign = 'left';
      tags.forEach(t => { g.fillStyle = COLORS[t.k]; g.fillRect(c.x + c.w + 6, t.y - 4, 8, 8); g.fillStyle = '#1D2733'; g.fillText(`J${t.k + 1}${wide ? ' ' + val(t.k) : ''}`, c.x + c.w + 17, t.y); });
    }
  }
  // polyline with the smallest and largest value of every pixel column
  function curve(g, src, j0, j1, k, a, b, c, sx) {
    const t0 = range[0], ky = c.h / (c.hi - c.lo), stride = src.n * src.nf, off = k * src.nf, { t, d, cap, start } = src;
    let col = NaN, mn = 0, mx = 0, tn = 0, tx = 0, first = true;
    g.beginPath();
    for (let j = j0; j <= j1; j++) {
      let cc = Infinity, v = 0, tt = 0;
      if (j < j1) { const i = (start + j) % cap, o = i * stride + off; tt = t[i]; v = b < 0 ? d[o + a] : d[o + a] - d[o + b]; cc = Math.floor((tt - t0) * sx); }
      if (cc !== col) {
        if (j > j0) {
          const xa = c.x + (Math.min(tn, tx) - t0) * sx, ya = c.y + (c.hi - (tn <= tx ? mn : mx)) * ky;
          if (first) { g.moveTo(xa, ya); first = false; } else g.lineTo(xa, ya);
          if (tn !== tx) g.lineTo(c.x + (Math.max(tn, tx) - t0) * sx, c.y + (c.hi - (tn <= tx ? mx : mn)) * ky);
        }
        col = cc; mn = mx = v; tn = tx = tt;
      } else { if (v < mn) { mn = v; tn = tt; } if (v > mx) { mx = v; tx = tt; } }
    }
    g.stroke();
  }
  // vertical line and the values of all shown axes at the mouse position
  function cursor() {
    if (!ov) return;
    const { g, W, H } = setup(ov), s = sim();
    const c = mouse && s && !grab && cells.find(q => mouse.x >= q.x - 1 && mouse.x <= q.x + q.w + 1 && mouse.y >= q.y - 18 && mouse.y <= q.y + q.h + 6), src = c && (view || ring(s));
    ov.style.cursor = (view || frozen) && c ? 'grab' : 'crosshair';
    if (!c || !src.count) { tip.hidden = true; return; }
    const w = range[1] - range[0], t = range[0] + (mouse.x - c.x) / c.w * w;
    let j = Math.min(find(src, t), src.count - 1);
    if (j > 0 && t - timeAt(src, j - 1) < timeAt(src, j) - t) j--;
    const ts = timeAt(src, j);
    if (Math.abs(ts - t) > w * 0.02 + 0.02) { tip.hidden = true; return; }
    const pos = sig.id === 'pos', rows = [];
    cells.forEach(q => {
      const x = q.x + (ts - range[0]) / w * q.w;
      if (x < q.x - 1 || x > q.x + q.w + 1) return;
      g.strokeStyle = '#566272'; g.lineWidth = 1; g.beginPath(); g.moveTo(Math.round(x) + 0.5, q.y); g.lineTo(Math.round(x) + 0.5, q.y + q.h); g.stroke();
      q.axes.forEach(k => {
        const v = value(src, j, k, sig.a, sig.b);
        g.fillStyle = COLORS[k]; g.beginPath(); g.arc(x, q.y + (q.hi - v) / (q.hi - q.lo) * q.h, 3.5, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.stroke();
        rows.push(`<tr><td><i style="background:${COLORS[k]}"></i>J${k + 1}</td><td>${fmt(v, sig.d)}</td>${pos ? `<td>${fmt(value(src, j, k, 0, -1), sig.d)}</td>` : ''}</tr>`);
      });
    });
    const html = `<table><tr><th>${fmt(ts, 2)} s</th><th>${pos ? 'Position' : sig.label} [${sig.unit}]</th>${pos ? '<th>Setpoint</th>' : ''}</tr>${rows.join('')}</table>`;
    if (html !== tipHtml) { tipHtml = html; tip.innerHTML = html; }
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    tip.style.left = Math.max(2, mouse.x + 16 + tw > W ? mouse.x - tw - 14 : mouse.x + 16) + 'px';
    tip.style.top = Math.max(0, Math.min(mouse.y - th / 2, H - th - 2)) + 'px';
  }

  App.Trend = { build, COLORS, SIGNALS, ticks, pad, find, value, timeAt, snapshot, recordings: () => recs.slice() };
})();
