// Canvas charts: live trend (SP / PV / OUT) and step response.
'use strict';
(function () {
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  function setup(cv) {
    const r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(r.width)), H = Math.max(1, Math.round(r.height));
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    return { g, W, H };
  }
  // "nice" axis ticks
  function ticks(lo, hi, count) {
    const span = hi - lo || 1, raw = span / count, p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw) || raw;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return { out, step };
  }
  const dec = step => Math.max(0, Math.min(3, -Math.floor(Math.log10(step) + 1e-9)));

  function frame(g, W, H, L, R, T, B, xr, yr, yt, xlabel, ylabel, rightAxis) {
    const pw = W - L - R, ph = H - T - B;
    g.font = '11px Consolas, monospace'; g.lineWidth = 1;
    g.fillStyle = '#fff'; g.fillRect(L, T, pw, ph);
    const xt = ticks(xr[0], xr[1], 8);
    g.strokeStyle = '#E3E7EB'; g.fillStyle = '#5B6776';
    g.textAlign = 'center'; g.textBaseline = 'top';
    xt.out.forEach(v => { const x = L + (v - xr[0]) / (xr[1] - xr[0]) * pw; g.beginPath(); g.moveTo(x + 0.5, T); g.lineTo(x + 0.5, T + ph); g.stroke(); g.fillText(v.toFixed(dec(xt.step)), x, T + ph + 4); });
    g.textAlign = 'right'; g.textBaseline = 'middle';
    yt.out.forEach(v => { const y = T + (1 - (v - yr[0]) / (yr[1] - yr[0])) * ph; g.beginPath(); g.moveTo(L, y + 0.5); g.lineTo(L + pw, y + 0.5); g.stroke(); g.fillText(v.toFixed(dec(yt.step)), L - 5, y); });
    if (rightAxis) {
      g.textAlign = 'left'; g.fillStyle = css('--out');
      [-100, -50, 0, 50, 100].forEach(v => g.fillText(String(v), L + pw + 5, T + (1 - (v + 100) / 200) * ph));
      g.save(); g.translate(W - 8, T + ph / 2); g.rotate(Math.PI / 2); g.textAlign = 'center'; g.fillText('OUT %', 0, 0); g.restore();
    }
    g.strokeStyle = '#9AA4B0'; g.strokeRect(L + 0.5, T + 0.5, pw, ph);
    g.fillStyle = '#5B6776'; g.textAlign = 'center'; g.textBaseline = 'bottom';
    g.fillText(xlabel, L + pw / 2, H - 1);
    g.save(); g.translate(11, T + ph / 2); g.rotate(-Math.PI / 2); g.textBaseline = 'middle'; g.fillText(ylabel, 0, 0); g.restore();
    return { pw, ph };
  }

  // Live trend of one axis. Returns the latest values for the legend.
  function drawTrend(cv, sim, axis, win, tEnd) {
    const { g, W, H } = setup(cv);
    if (W < 60 || H < 60) return null;
    const NF = App.Sim.NF, t1 = Math.max(tEnd, win), t0 = t1 - win;
    const pts = [];
    sim.forEachSample(t0, (t, d, o) => { if (t <= t1) pts.push([t, d[o + axis * NF], d[o + axis * NF + 1], d[o + axis * NF + 2]]); });
    let lo = Infinity, hi = -Infinity;
    pts.forEach(p => { lo = Math.min(lo, p[1], p[2]); hi = Math.max(hi, p[1], p[2]); });
    if (!pts.length) { const s = sim.snapshot(axis); lo = Math.min(s.pv, s.ref); hi = Math.max(s.pv, s.ref); }
    const span = Math.max(hi - lo, 2), mid = (hi + lo) / 2;
    lo = mid - span * 0.6; hi = mid + span * 0.6;
    const yt = ticks(lo, hi, 5);
    const L = 54, R = 46, T = 10, B = 30;
    const { pw, ph } = frame(g, W, H, L, R, T, B, [t0, t1], [lo, hi], yt, 'Time [s]', 'Position [°]', true);
    const X = t => L + (t - t0) / win * pw, Y = v => T + (1 - (v - lo) / (hi - lo)) * ph, Yo = v => T + (1 - (v + 100) / 200) * ph;
    g.save(); g.beginPath(); g.rect(L, T, pw, ph); g.clip();
    const line = (col, fy, idx, w, dash) => {
      g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath();
      pts.forEach((p, i) => { const x = X(p[0]), y = fy(p[idx]); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.stroke(); g.setLineDash([]);
    };
    line(css('--out'), Yo, 3, 1.2);
    line(css('--sp'), Y, 1, 1.6, [6, 3]);
    line(css('--pv'), Y, 2, 2);
    g.restore();
    if (!pts.length) {
      g.fillStyle = '#5B6776'; g.font = '12px Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('No data recorded — press START', L + pw / 2, T + ph / 2);
    }
    return pts.length ? pts[pts.length - 1] : null;
  }

  // Step response: PV relative to the start position, with the target and the ±2 % band.
  function drawStep(cv, res) {
    const { g, W, H } = setup(cv);
    if (W < 60 || H < 60) return;
    const L = 54, R = 46, T = 10, B = 30;
    if (!res) {
      const yt = ticks(0, 1, 4);
      const { pw, ph } = frame(g, W, H, L, R, T, B, [0, 2], [0, 1], yt, 'Time [s]', 'Δ Position [°]', false);
      g.fillStyle = '#5B6776'; g.font = '12px Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('No step test result yet', L + pw / 2, T + ph / 2);
      return;
    }
    const A = res.step;
    let lo = Math.min(0, A), hi = Math.max(0, A);
    res.ys.forEach(v => { lo = Math.min(lo, v); hi = Math.max(hi, v); });
    const pad = (hi - lo || 1) * 0.08; lo -= pad; hi += pad;
    const yt = ticks(lo, hi, 5);
    const { pw, ph } = frame(g, W, H, L, R, T, B, [0, res.dur], [lo, hi], yt, 'Time [s]', 'Δ Position [°]', true);
    const X = t => L + t / res.dur * pw, Y = v => T + (1 - (v - lo) / (hi - lo)) * ph, Yo = v => T + (1 - (v + 100) / 200) * ph;
    g.save(); g.beginPath(); g.rect(L, T, pw, ph); g.clip();
    g.fillStyle = 'rgba(0,120,138,.10)';
    const b1 = Y(A + 0.02 * Math.abs(A)), b2 = Y(A - 0.02 * Math.abs(A));
    g.fillRect(L, Math.min(b1, b2), pw, Math.abs(b2 - b1));
    const N = res.ts.length, stride = Math.max(1, Math.floor(N / 1500));
    const path = (arr, fy, col, w, dash) => {
      g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath();
      for (let i = 0; i < N; i += stride) { const x = X(res.ts[i]), y = fy(arr[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke(); g.setLineDash([]);
    };
    path(res.us, Yo, css('--out'), 1.1);
    g.strokeStyle = css('--sp'); g.lineWidth = 1.6; g.setLineDash([6, 3]);
    g.beginPath(); g.moveTo(L, Y(A)); g.lineTo(L + pw, Y(A)); g.stroke(); g.setLineDash([]);
    path(res.ys, Y, css('--pv'), 2);
    if (res.settle != null) {
      const x = X(res.settle);
      g.strokeStyle = '#2E7D32'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x, T); g.lineTo(x, T + ph); g.stroke(); g.setLineDash([]);
    }
    g.restore();
  }

  App.Charts = { drawTrend, drawStep };
})();
