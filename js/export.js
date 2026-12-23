// Export dialog: curves, test results and the event log as PDF report, CSV, JSON or picture.
'use strict';
(function () {
  const { $, $$, esc, fmt } = App;
  const TEXT = '#1D2733', MUTED = '#566272', LINE = '#C5CBD3', GRID = '#E3E7EB', SP = '#6B7683', ACCENT = '#005E6D';
  const sim = () => App.state.sim, two = v => String(v).padStart(2, '0');
  const dateText = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  const controlText = c => (c === 'cascade' ? 'Cascade control (position, speed, torque)' : 'PID control');
  const FORMATS = {
    pdf: { label: 'PDF report', ext: 'pdf', mime: 'application/pdf' },
    csv: { label: 'CSV', ext: 'csv', mime: 'text/csv' },
    csveu: { label: 'CSV for Excel in European format (semicolon, decimal comma)', ext: 'csv', mime: 'text/csv' },
    json: { label: 'JSON', ext: 'json', mime: 'application/json' },
    png: { label: 'PNG picture', ext: 'png', mime: 'image/png' },
  };
  const KINDS = {
    trend: { title: 'Export curves', suffix: 'trend', formats: ['pdf', 'csv', 'csveu', 'json', 'png'] },
    test: { title: 'Export test result', suffix: 'test', formats: ['pdf', 'csv', 'csveu', 'json', 'png'] },
    log: { title: 'Export event log', suffix: 'events', formats: ['csv', 'csveu', 'pdf'] },
  };
  const PARTS = [{ id: 'resp', label: 'Response' }, { id: 'err', label: 'Following error' }, { id: 'out', label: 'Output' }];
  const SEVS = [{ id: 'ALARM', label: 'Alarms' }, { id: 'WARNING', label: 'Warnings' }, { id: 'EVENT', label: 'Events' }];
  const lastFormat = {};

  // the gains can be changed after a test, so remember the ones it was made with
  const gainsOf = new WeakMap();
  App.on('step', res => { const s = sim(); if (res && s && res === s.stepResult) gainsOf.set(res, Object.assign({}, s.cfg[res.axis])); });

  // ---------- drawing surface for pictures: same methods as a page of App.Pdf ----------
  class Canvas {
    constructor(g) { this.g = g; }
    pen(o) { this.g.strokeStyle = o.color; this.g.lineWidth = o.width || 1; this.g.setLineDash(o.dash || []); }
    font(size, bold) { this.g.font = `${bold ? '600 ' : ''}${size}px "Segoe UI",Arial,sans-serif`; }
    line(x1, y1, x2, y2, o) { const g = this.g; this.pen(o); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
    poly(xs, ys, n, o) { const g = this.g; if (n < 2) return; this.pen(o); g.lineJoin = 'round'; g.beginPath(); g.moveTo(xs[0], ys[0]); for (let i = 1; i < n; i++) g.lineTo(xs[i], ys[i]); g.stroke(); }
    rect(x, y, w, h, o) { if (o.fill) { this.g.fillStyle = o.fill; this.g.fillRect(x, y, w, h); } if (o.color) { this.pen(o); this.g.strokeRect(x, y, w, h); } }
    text(str, x, y, o) {
      const g = this.g;
      g.save(); this.font(o.size || 10, o.bold); g.fillStyle = o.color || TEXT; g.textAlign = o.align || 'left'; g.textBaseline = 'alphabetic';
      g.translate(x, y); if (o.up) g.rotate(-Math.PI / 2); g.fillText(str, 0, 0); g.restore();
    }
    clip(x, y, w, h, draw) { const g = this.g; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); draw(); g.restore(); }
    textWidth(str, size, bold) { this.font(size, bold); return this.g.measureText(str).width; }
  }

  // ---------- curves ----------
  // At most about max points: smallest and largest value of each group of samples. time(i), val(i) for i = 0 … n − 1
  function thin(n, time, val, max) {
    const xs = [], ys = [];
    if (n <= max) { for (let i = 0; i < n; i++) { xs.push(time(i)); ys.push(val(i)); } return { xs, ys, n }; }
    const groups = Math.floor(max / 2);
    for (let b = 0; b < groups; b++) {
      const i0 = Math.floor(b * n / groups), i1 = Math.floor((b + 1) * n / groups);
      let lo = i0, hi = i0, vl = val(i0), vh = vl;
      for (let i = i0 + 1; i < i1; i++) { const v = val(i); if (v < vl) { vl = v; lo = i; } if (v > vh) { vh = v; hi = i; } }
      const a = Math.min(lo, hi), z = Math.max(lo, hi);
      xs.push(time(a)); ys.push(val(a));
      if (z !== a) { xs.push(time(z)); ys.push(val(z)); }
    }
    return { xs, ys, n: xs.length };
  }
  const curveOf = (src, k, a, b, style) => Object.assign(thin(src.count, i => src.t[i], i => App.Trend.value(src, i, k, a, b), 1500), style);

  // o: { title, unit, min, t0, t1, series: [{ xs, ys, n, label, color, dash, width }], xlabel, note, band: [lo, hi] }
  // The whole chart fits into x, y, w, h; charts with the same x and w are aligned.
  function chart(p, x, y, w, h, o) {
    const L = 52, T = 17, B = o.xlabel ? 28 : 6, px = x + L, py = y + T, pw = w - L - 6, ph = h - T - B, S = 8.5;
    let lo = Infinity, hi = -Infinity;
    o.series.forEach(s => { for (let i = 0; i < s.n; i++) { if (s.ys[i] < lo) lo = s.ys[i]; if (s.ys[i] > hi) hi = s.ys[i]; } });
    [lo, hi] = App.Trend.pad(lo, hi, o.min || 1);
    const span = o.t1 - o.t0 || 1, X = t => px + (t - o.t0) / span * pw, Y = v => py + (hi - v) / (hi - lo) * ph;
    const xt = App.Trend.ticks(o.t0, o.t1, pw / 60), yt = App.Trend.ticks(lo, hi, Math.max(2, ph / 24));
    p.rect(px, py, pw, ph, { fill: '#FFFFFF' });
    if (o.band) p.clip(px, py, pw, ph, () => p.rect(px, Y(o.band[1]), pw, Y(o.band[0]) - Y(o.band[1]), { fill: '#D9EEF1' }));
    xt.out.forEach(v => {
      p.line(X(v), py, X(v), py + ph, { color: GRID, width: 0.6 });
      if (o.xlabel) p.text(v.toFixed(xt.d), X(v), py + ph + 11, { size: S, color: MUTED, align: 'center' });
    });
    yt.out.forEach(v => { p.line(px, Y(v), px + pw, Y(v), { color: GRID, width: 0.6 }); p.text(v.toFixed(yt.d), px - 4, Y(v) + 3, { size: S, color: MUTED, align: 'right' }); });
    p.clip(px, py, pw, ph, () => o.series.forEach(s => p.poly(s.xs.map(X), s.ys.map(Y), s.n, { color: s.color, dash: s.dash, width: s.width || 1.2 })));
    p.rect(px, py, pw, ph, { color: '#9AA4B0', width: 0.8 });
    p.text(`[${o.unit}]`, x + 9, py + ph / 2, { size: S, color: MUTED, align: 'center', up: true });
    if (o.xlabel) p.text('Time [s]', px + pw / 2, py + ph + 23, { size: S, color: MUTED, align: 'center' });
    p.text(o.title, px, y + 11, { size: 10, bold: true, color: TEXT });
    let r = px + pw;
    if (o.note) { p.text(o.note, r, y + 11, { size: S, color: MUTED, align: 'right' }); r -= p.textWidth(o.note, S) + 12; }
    o.series.filter(s => s.label).reverse().forEach(s => {
      p.text(s.label, r, y + 11, { size: S, color: TEXT, align: 'right' }); r -= p.textWidth(s.label, S) + 4;
      p.line(r - 18, y + 8, r, y + 8, { color: s.color, dash: s.dash, width: 1.6 }); r -= 28;
    });
  }

  // ---------- PDF report ----------
  const M = 42; // page margin
  class Report {
    constructor(title, pairs) {
      this.doc = App.Pdf.create({ title }); this.W = this.doc.W - 2 * M; this.bottom = this.doc.H - 46; this.foot = title;
      this.newPage();
      this.p.text(title, M, this.y + 18, { size: 20, bold: true, color: ACCENT }); this.y += 34;
      pairs.forEach(([k, v]) => {
        const lines = App.Pdf.wrap(v, 10, false, this.W - 90);
        this.p.text(k, M, this.y + 9, { size: 10, color: MUTED });
        lines.forEach(l => { this.p.text(l, M + 90, this.y + 9, { size: 10, color: TEXT }); this.y += 14; });
      });
      this.y += 10;
    }
    newPage() { this.p = this.doc.addPage(); this.y = M; }
    need(h) { if (this.y + h > this.bottom && this.y > M) this.newPage(); }
    heading(t, keep = 0) { this.need(24 + keep); this.p.text(t, M, this.y + 13, { size: 13, bold: true, color: TEXT }); this.y += 22; }
    // cols: [{ h, w, right }], rows: arrays of texts; a long text in the last column is wrapped
    table(cols, rows) {
      const S = 9, last = cols.length - 1;
      const head = () => {
        this.p.rect(M, this.y, this.W, 17, { fill: '#F3F5F7' });
        let x = M;
        cols.forEach(c => { this.p.text(c.h, c.right ? x + c.w - 5 : x + 5, this.y + 12, { size: S, bold: true, color: MUTED, align: c.right ? 'right' : 'left' }); x += c.w; });
        this.y += 17; this.p.line(M, this.y, M + this.W, this.y, { color: LINE, width: 0.8 });
      };
      this.need(60); head();
      rows.forEach(r => {
        const lines = App.Pdf.wrap(r[last], S, false, cols[last].w - 10), h = lines.length * 11 + 5;
        if (this.y + h > this.bottom) { this.newPage(); head(); }
        let x = M;
        cols.forEach((c, i) => {
          (i === last ? lines : [r[i]]).forEach((t, q) => this.p.text(t, c.right ? x + c.w - 5 : x + 5, this.y + 11 + q * 11, { size: S, color: TEXT, align: c.right ? 'right' : 'left' }));
          x += c.w;
        });
        this.y += h; this.p.line(M, this.y, M + this.W, this.y, { color: GRID, width: 0.6 });
      });
      this.y += 16;
    }
    // charts below each other that share the time axis; keeps them on one page
    charts(list, height) {
      list.forEach((o, i) => { const end = i === list.length - 1, h = height + (end ? 22 : 0); chart(this.p, M, this.y, this.W, h, Object.assign({ xlabel: end }, o)); this.y += h; });
      this.y += 12;
    }
    blob() {
      const n = this.doc.pages.length, y = this.doc.H - 26;
      this.doc.pages.forEach((p, i) => {
        p.line(M, y - 12, M + this.W, y - 12, { color: LINE, width: 0.6 });
        p.text(`${this.foot} · ArmCtrl ${App.VERSION}`, M, y, { size: 8.5, color: MUTED });
        p.text(`Page ${i + 1} of ${n}`, M + this.W, y, { size: 8.5, color: MUTED, align: 'right' });
      });
      return this.doc.blob();
    }
  }
  const project = () => (App.state.project ? App.state.project.name : 'Simulation');
  const about = (m, extra) => [['Simulation', project()], ['Robot', m.robot], ['Date', dateText(m.date)], ['Payload', `${fmt(m.payload, 2)} kg`], ['Control', controlText(m.control)]].concat(extra);

  // ---------- text files ----------
  // rows: arrays of numbers (with d decimals) or strings
  function csv(head, rows, eu) {
    const sep = eu ? ';' : ',', q = v => (/[",;\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const text = v => (typeof v === 'number' ? (eu ? num(v).replace('.', ',') : num(v)) : q(String(v)));
    const out = [head.join(sep)];
    for (const r of rows) out.push(r.map(text).join(sep));
    return (eu ? '\uFEFF' : '') + out.join('\r\n') + '\r\n';
  }
  const num = v => (!Number.isFinite(v) ? '' : Math.abs(v) < 5e-5 ? '0' : v.toFixed(4));
  const r4 = v => Math.round(v * 1e4) / 1e4 || 0;
  async function picture(w, list, height) {
    const cv = document.createElement('canvas'), SC = 2, H = list.length * height + 22 + 44;
    cv.width = w * SC; cv.height = H * SC;
    const g = cv.getContext('2d'), p = new Canvas(g);
    g.scale(SC, SC); p.rect(0, 0, w, H, { fill: '#FFFFFF' });
    p.text(project(), 14, 24, { size: 15, bold: true, color: TEXT });
    let y = 38;
    list.forEach((o, i) => { const end = i === list.length - 1, h = height + (end ? 22 : 0); chart(p, 10, y, w - 20, h, Object.assign({ xlabel: end }, o)); y += h; });
    const b = await new Promise(res => cv.toBlob(res, 'image/png'));
    if (!b) throw new Error('The picture could not be created.');
    return b;
  }

  // ---------- trend ----------
  const COLS = { pos: ['position_deg'], err: ['following_error_deg'], speed: ['speed_deg_per_s'], torque: ['torque_Nm'], out: ['output_pct'] };
  function trendFile(format, src, axes, sigs) {
    const T = App.Trend, t0 = src.t[0], t1 = src.t[src.count - 1], dur = t1 - t0;
    const setp = { label: 'Setpoint', color: SP, dash: [4, 3], width: 1 };
    if (format === 'png') return picture(1200, sigs.map(g => ({ title: g.label, unit: g.unit, min: g.min, t0, t1, note: g.id === 'pos' ? 'dashed: setpoint' : '',
      series: (g.id === 'pos' ? axes.map(k => curveOf(src, k, 0, -1, { color: T.COLORS[k], dash: [5, 4], width: 1 })) : []).concat(axes.map(k => curveOf(src, k, g.a, g.b, { label: 'J' + (k + 1), color: T.COLORS[k], width: 1.6 }))) })), sigs.length > 2 ? 230 : 320);
    if (format === 'pdf') {
      const rep = new Report('Trend report', about(src, [['Recorded', `${src.name}, ${fmt(dur, 1)} s, ${src.count} samples per axis`]]));
      rep.heading('Summary', 60);
      const w = (rep.W - 40) / 5;
      rep.table([{ h: 'Axis', w: 40 }, { h: 'Min position [°]', w, right: true }, { h: 'Max position [°]', w, right: true }, { h: 'Largest error [°]', w, right: true }, { h: 'Peak torque [N·m]', w, right: true }, { h: 'Peak speed [°/s]', w, right: true }],
        axes.map(k => {
          let lo = Infinity, hi = -Infinity, e = 0, tq = 0, v = 0;
          for (let i = 0; i < src.count; i++) {
            const p = T.value(src, i, k, 1, -1);
            if (p < lo) lo = p; if (p > hi) hi = p;
            e = Math.max(e, Math.abs(T.value(src, i, k, 0, 1))); tq = Math.max(tq, Math.abs(T.value(src, i, k, 4, -1))); v = Math.max(v, Math.abs(T.value(src, i, k, 3, -1)));
          }
          return ['J' + (k + 1), fmt(lo, 2), fmt(hi, 2), fmt(e, 3), fmt(tq, 2), fmt(v, 1)];
        }));
      const h = sigs.length === 1 ? 170 : sigs.length === 2 ? 125 : 100;
      axes.forEach(k => {
        rep.heading('Axis J' + (k + 1), sigs.length * h + 34);
        rep.charts(sigs.map(g => ({ title: g.label, unit: g.unit, min: g.min, t0, t1,
          series: [curveOf(src, k, g.a, g.b, { label: g.id === 'pos' ? 'Position' : '', color: T.COLORS[k], width: 1.3 })].concat(g.id === 'pos' ? [curveOf(src, k, 0, -1, setp)] : []) })), h);
      });
      return rep.blob();
    }
    // columns: axis by axis, the position together with its setpoint
    const cols = [];
    axes.forEach(k => sigs.forEach(g => { if (g.id === 'pos') cols.push({ k, a: 0, b: -1, name: 'setpoint_deg' }); cols.push({ k, a: g.a, b: g.b, name: COLS[g.id][0] }); }));
    if (format === 'json') {
      const out = { format: 'armctrl-trend', version: 1, simulation: project(), robot: src.robot, payload_kg: src.payload, control: src.control, date: src.date.toISOString(), source: src.name, time_s: Array.from(src.t, r4), axes: {} };
      cols.forEach(c => { const a = (out.axes['J' + (c.k + 1)] = out.axes['J' + (c.k + 1)] || {}), v = new Array(src.count); for (let i = 0; i < src.count; i++) v[i] = r4(T.value(src, i, c.k, c.a, c.b)); a[c.name] = v; });
      return JSON.stringify(out);
    }
    const rows = function* () { for (let i = 0; i < src.count; i++) { const r = [src.t[i]]; for (const c of cols) r.push(T.value(src, i, c.k, c.a, c.b)); yield r; } };
    return csv(['time_s'].concat(cols.map(c => `J${c.k + 1}_${c.name}`)), rows(), format === 'csveu');
  }

  // ---------- step or motion test ----------
  function testFile(format, res, parts) {
    const s = sim(), n = res.ts.length, control = res.control || (s && s.control) || 'pid', cfg = gainsOf.get(res) || (s && s.cfg[res.axis]) || {};
    const ref = i => (res.rs ? res.rs[i] : res.step), move = res.kind === 'move', color = App.Trend.COLORS[res.axis];
    const curve = (val, style) => Object.assign(thin(n, i => res.ts[i], val, 1500), style), has = id => parts.includes(id);
    const m = { robot: s ? s.rb.name : '', payload: s ? s.payload : 0, control, date: new Date() }, t0 = 0, t1 = res.dur;
    if (format === 'pdf' || format === 'png') {
      const list = [], A = Math.abs(res.step) * 0.02;
      if (has('resp')) list.push({ title: `J${res.axis + 1} position from the start point`, unit: '°', min: 0.1, t0, t1, band: move ? null : [res.step - A, res.step + A], note: move ? '' : 'shaded: ±2 %',
        series: [curve(i => res.ys[i], { label: 'Position', color, width: 1.5 }), curve(ref, { label: 'Setpoint', color: SP, dash: [4, 3], width: 1.1 })] });
      if (has('err')) list.push({ title: 'Following error', unit: '°', min: 0.01, t0, t1, series: [curve(i => ref(i) - res.ys[i], { color, width: 1.3 })] });
      if (has('out')) list.push({ title: 'Output', unit: '%', min: 5, t0, t1, series: [curve(i => res.us[i], { color, width: 1.3 })] });
      if (format === 'png') return picture(1000, list, list.length > 1 ? 240 : 400);
      const rep = new Report(move ? 'Motion test report' : 'Step test report', about(m, [['Test', `J${res.axis + 1}, ${move ? 'normal motion' : 'step'} of ${res.step > 0 ? '+' : ''}${+res.step.toFixed(3)}°, ${fmt(res.dur, 1)} s`]]));
      const val = (v, d, u, none) => (v == null || !Number.isFinite(v) ? none : `${v.toFixed(d)} ${u}`), half = rep.W / 2, two2 = h => [{ h, w: half }, { h: 'Value', w: half }];
      rep.heading('Result', 100);
      rep.table(two2('Quantity'), [['Overshoot', val(res.overshoot, 1, '%', 'n/a')], ...(move ? [] : [['Rise time 10–90 %', val(res.rise, 3, 's', 'n/a')]]),
        [move ? 'Settling time after arrival (±0.05°)' : 'Settling time (±2 %)', val(res.settle, 3, 's', `not settled within ${fmt(res.dur, 1)} s`)], ['Steady-state error', val(res.sse, 3, '°', 'n/a')]].concat(res.follow == null ? [] : [['Largest following error', val(res.follow, 3, '°', 'n/a')]]));
      const G = App.Params.GAINS, fields = (G && G[control]) || (App.Params.FIELDS || []).filter(f => ['kp', 'ki', 'kd'].includes(f.k));
      rep.heading('Controller settings used', 80);
      rep.table(two2('Setting'), fields.filter(f => Number.isFinite(cfg[f.k])).map(f => [f.l, `${+cfg[f.k].toPrecision(6)} ${f.u}`]));
      // the charts share the rest of the page
      const h = App.clamp((rep.bottom - rep.y - 60) / list.length, 95, 260);
      rep.heading('Curves', list.length * h + 34);
      rep.charts(list, h);
      return rep.blob();
    }
    const cols = [];
    if (has('resp')) cols.push(['setpoint_deg', ref], ['position_deg', i => res.ys[i]]);
    if (has('err')) cols.push(['following_error_deg', i => ref(i) - res.ys[i]]);
    if (has('out')) cols.push(['output_pct', i => res.us[i]]);
    if (format === 'json') {
      const gains = {}; (control === 'cascade' ? ['kv', 'kvp', 'tn', 'vff', 'tff', 'tf'] : ['kp', 'ki', 'kd']).forEach(k => { if (Number.isFinite(cfg[k])) gains[k] = cfg[k]; });
      const nul = v => (Number.isFinite(v) ? r4(v) : null);
      const out = { format: 'armctrl-test', version: 1, simulation: project(), robot: m.robot, payload_kg: m.payload, control, date: m.date.toISOString(), kind: res.kind || 'step', axis: 'J' + (res.axis + 1), size_deg: res.step, duration_s: res.dur, gains,
        result: { overshoot_pct: nul(res.overshoot), rise_s: nul(res.rise), settle_s: nul(res.settle), steady_state_error_deg: nul(res.sse), largest_following_error_deg: nul(res.follow) }, time_s: Array.from(res.ts, r4) };
      cols.forEach(([name, f]) => { out[name] = Array.from(res.ts, (_, i) => r4(f(i))); });
      return JSON.stringify(out);
    }
    const rows = function* () { for (let i = 0; i < n; i++) yield [res.ts[i]].concat(cols.map(c => c[1](i))); };
    return csv(['time_s'].concat(cols.map(c => c[0])), rows(), format === 'csveu');
  }

  // ---------- event log ----------
  const TYPE = { ALARM: 'Alarm', WARNING: 'Warning', EVENT: 'Event' };
  function logFile(format, sevs) {
    const s = sim(), list = s.events.filter(e => sevs.includes(TYPE[e.sev] ? e.sev : 'EVENT')).reverse(), type = e => TYPE[e.sev] || 'Event', ax = e => (/^J\d/.test(e.axis) ? e.axis : '');
    if (format === 'pdf') {
      const rep = new Report('Event log', about({ robot: s.rb.name, payload: s.payload, control: s.control, date: new Date() }, [['Entries', String(list.length)]]));
      rep.table([{ h: 'Date and time', w: 105 }, { h: 'Simulation [s]', w: 75, right: true }, { h: 'Type', w: 55 }, { h: 'Axis', w: 35 }, { h: 'Message', w: rep.W - 270 }], list.map(e => [dateText(e.wall), fmt(e.t, 2), type(e), ax(e), e.msg]));
      return rep.blob();
    }
    return csv(['date_time', 'simulation_time_s', 'type', 'axis', 'message'], list.map(e => [dateText(e.wall), e.t, type(e), ax(e), e.msg]), format === 'csveu');
  }

  // ---------- dialog ----------
  const cleanName = v => v.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/, '');
  const checks = (group, items) => `<div class="an-checks" data-g="${group}">${items.map(i => `<label><input type="checkbox" value="${i.id}" ${i.on === false ? '' : 'checked'}>${i.color ? `<i style="background:${i.color}"></i>` : ''}${esc(i.label)}</label>`).join('')}</div>`;
  const frow = (label, html) => `<div class="frow"><span>${label}</span>${html}</div>`;

  // { kind: 'trend', recording } | { kind: 'test', result? } | { kind: 'log' } -> Promise<true when a file was written>
  async function dialog(o) {
    const K = KINDS[o.kind], s = sim();
    if (!K || !s) return false;
    const recs = o.kind === 'trend' ? App.Trend.recordings() : [], res = o.result || s.stepResult;
    if (o.kind === 'trend' && !s.rec.count && !recs.length) { App.toast('Nothing recorded yet. Start the simulation first.', 'warn'); return false; }
    if (o.kind === 'test' && !(res && res.ts && res.ts.length > 1)) { App.toast('There is no test result yet. Run a test first.', 'warn'); return false; }
    if (o.kind === 'log' && !s.events.length) { App.toast('The event log is empty.', 'warn'); return false; }
    const fmtSel = K.formats.includes(lastFormat[o.kind]) ? lastFormat[o.kind] : K.formats[0];
    let html = frow('File name', `<input type="text" id="anName" maxlength="120" spellcheck="false" value="${esc(cleanName(`${project()} ${K.suffix}`))}">`)
      + frow('File type', `<select id="anFmt">${K.formats.map(f => `<option value="${f}" ${f === fmtSel ? 'selected' : ''}>${FORMATS[f].label}</option>`).join('')}</select>`);
    if (o.kind === 'trend') {
      const cur = o.recording && recs.includes(o.recording) ? o.recording : s.rec.count ? null : recs[recs.length - 1];
      const r = s.recRange ? s.recRange() : null;
      html += frow('Time range', `<select id="anSrc">${s.rec.count ? `<option value="0">Everything recorded${r ? ` (${fmt(r[1] - r[0], 0)} s)` : ''}</option>` : ''}${recs.map(x => `<option value="${x.id}" ${x === cur ? 'selected' : ''}>${esc(x.name)} (${fmt(x.dur, 1)} s)</option>`).join('')}</select>`)
        + frow('Axes', checks('axes', App.Trend.COLORS.slice(0, s.n).map((color, k) => ({ id: k, label: 'J' + (k + 1), color }))))
        + frow('Signals', checks('sigs', App.Trend.SIGNALS.map(g => ({ id: g.id, label: g.id === 'pos' ? 'Position and setpoint' : g.label, on: g.id === 'pos' || g.id === 'err' }))));
    } else html += frow('Content', checks('parts', o.kind === 'test' ? PARTS : SEVS));
    html = `<div class="an-export">${html}<div class="msg err" id="anMsg" role="alert"></div></div>`;
    const picked = g => $$(`#mBody [data-g=${g}] input:checked`).map(i => i.value);
    let c = null;
    const ok = await App.Shell.modal(K.title, html, [{ label: 'Cancel', value: false }, { label: 'Export', value: true, pri: true, check: async () => {
      const q = { format: $('#anFmt').value, src: $('#anSrc') ? +$('#anSrc').value : 0, axes: picked('axes').map(Number), sigs: picked('sigs'), parts: picked('parts') };
      const f = FORMATS[q.format]; let name = cleanName($('#anName').value);
      if (name.toLowerCase().endsWith('.' + f.ext)) name = name.slice(0, -f.ext.length - 1);
      q.name = name;
      const err = !name ? 'Enter a file name.' : o.kind !== 'trend' ? (q.parts.length ? '' : 'Choose at least one kind of content.') : !q.axes.length ? 'Choose at least one axis.' : !q.sigs.length ? 'Choose at least one signal.' : '';
      $('#anMsg').textContent = err;
      if (err) return false;
      c = q; return true;
    } }]);
    if (!ok || !c || sim() !== s) return false;
    lastFormat[o.kind] = c.format;
    const f = FORMATS[c.format];
    try {
      let data;
      if (o.kind === 'trend') {
        const src = c.src ? recs.find(r => r.id === c.src) : App.Trend.snapshot();
        if (!src || src.count < 2) { App.toast('There is no recorded data in this range.', 'warn'); return false; }
        if (src.count > 15000) { App.toast('Preparing the file…', 'info', 1500); await new Promise(r => setTimeout(r, 40)); }
        data = trendFile(c.format, src, c.axes, App.Trend.SIGNALS.filter(g => c.sigs.includes(g.id)));
      } else data = o.kind === 'test' ? testFile(c.format, res, c.parts) : logFile(c.format, c.parts);
      const file = await App.saveText(`${c.name}.${f.ext}`, await data, f.mime, f.ext);
      if (!file) return false;
      App.toast(`Exported to ${file}.`, 'ok');
      return true;
    } catch (e) { console.error(e); App.toast('The export failed: ' + e.message, 'error', 8000); return false; }
  }

  App.Export = { dialog };
})();
