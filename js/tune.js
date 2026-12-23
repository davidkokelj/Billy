// Controller gains from the load inertia and a stiffness level, as in the auto-tuning of servo drives.
'use strict';
(function () {
  const { D } = App;
  const MIN = 1, MAX = 10, DEFAULT = 7;
  const sig = (x, s = 3) => (x > 0 ? Number(x.toPrecision(s)) : 0);
  const geo = (a, b, level) => a * Math.pow(b / a, (level - MIN) / (MAX - MIN));

  // J: inertia at the joint [kg·m²] including the motor
  function gains(J, level) {
    const l = App.clamp(level, MIN, MAX), Jd = J * D; // N·m per °/s²
    // single loop: triple-pole style placement  kp = J w², kd = 2 J w, ki = J w³ / 12
    const w = geo(20, 85, l);
    // cascade: speed loop bandwidth wv, position loop a quarter of it, integral time 5 / wv
    const wv = geo(40, 200, l);
    return {
      kp: sig(Jd * w * w), ki: sig(Jd * w * w * w / 12), kd: sig(2 * Jd * w),
      kv: sig(wv / 4), kvp: sig(Jd * wv), tn: sig(5000 / wv), vff: 100, tff: 100, tf: sig(App.clamp(100 / wv, 0.5, 2)),
    };
  }
  // stiffness level that belongs to the gains of an axis, or null when they were set by hand.
  // Only the ratios count, they don't depend on the inertia the gains were calculated for.
  function level(c, J, control) {
    const near = (a, b) => Math.abs(a - b) <= 0.02 * Math.abs(b) + 1e-9;
    for (let l = MIN; l <= MAX; l++) {
      const g = gains(1, l);
      if (control === 'cascade' ? ['kv', 'tn', 'vff', 'tff', 'tf'].every(k => near(c[k], g[k])) && c.kvp > 0
        : c.kd > 0 && near(c.kp / c.kd, g.kp / g.kd) && near(c.ki / c.kd, g.ki / g.kd)) return l;
    }
    return null;
  }
  // inertia of axis k in the present position from the model
  function inertia(sim, k) { return App.Robot.massMatrix(sim.rb, Array.from(sim.q))[k * sim.n + k] + sim.cfg[k].motorJ; }

  App.Tune = { gains, level, inertia, MIN, MAX, DEFAULT };
})();
