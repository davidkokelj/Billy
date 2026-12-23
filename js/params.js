// Axis parameters: groups, labels, units and validation (shared by the model tree and project files).
'use strict';
(function () {
  const { fmt } = App;
  // l: label, u: unit, d: decimals for display; hint(hw) optional
  const GROUPS = [
    { id: 'dynamics', title: 'Weight & friction', fields: [
      { k: 'mass', l: 'Weight (mass)', u: 'kg', d: 3 },
      { k: 'motorJ', l: 'Motor inertia', u: 'kg·m²', d: 4, hint: () => 'reflected to the joint' },
      { k: 'viscous', l: 'Viscous friction', u: 'N·m·s/rad', d: 4 },
      { k: 'coulomb', l: 'Coulomb friction', u: 'N·m', d: 4 },
      { k: 'dist', l: 'Disturbance', u: 'N·m', d: 3, hint: () => 'constant external torque' } ] },
    { id: 'motion', title: 'Motion', fields: [
      { k: 'maxSpeed', l: 'Max speed', u: '°/s', d: 1, hint: hw => `joint limit ${fmt(hw.vel, 0)} °/s` },
      { k: 'maxAccel', l: 'Max acceleration', u: '°/s²', d: 0 },
      { k: 'minDeg', l: 'Soft limit min', u: '°', d: 1, hint: hw => `hard ${+hw.lo.toFixed(3)}°` },
      { k: 'maxDeg', l: 'Soft limit max', u: '°', d: 1, hint: hw => `hard ${+hw.hi.toFixed(3)}°` } ] },
    { id: 'pid', title: 'PID controller', fields: [
      { k: 'kp', l: 'Kp', u: 'N·m/°', d: 4 },
      { k: 'ki', l: 'Ki', u: 'N·m/(°·s)', d: 4 },
      { k: 'kd', l: 'Kd', u: 'N·m·s/°', d: 4 } ] },
    { id: 'alarms', title: 'Torque & alarms', fields: [
      { k: 'maxTorque', l: 'Torque limit', u: 'N·m', d: 2, hint: () => '= 100 % output' },
      { k: 'errAlarm', l: 'Position error alarm', u: '°', d: 2 },
      { k: 'speedWarn', l: 'Speed warning', u: '%', d: 0, hint: () => 'of the joint speed limit' } ] },
  ];
  const FIELDS = GROUPS.flatMap(g => g.fields), KEYS = FIELDS.map(f => f.k);

  // returns an error string or null; c: the whole axis configuration, hw: { lo, hi, vel } in degrees
  function validate(key, v, c, hw) {
    if (!Number.isFinite(v)) return 'Enter a number';
    switch (key) {
      case 'maxSpeed': return v > 0 && v <= hw.vel + 1e-9 ? null : `0 < value ≤ ${fmt(hw.vel, 1)}`;
      case 'maxAccel': return v > 0 && v <= 1e5 ? null : '0 < value ≤ 100000';
      case 'kp': case 'kd': return v >= 0 && v <= 1e6 ? null : '0 … 1e6';
      case 'ki': return v >= 0 && v <= 1e7 ? null : '0 … 1e7';
      case 'mass': return v >= 0 && v <= 2000 ? null : '0 … 2000 kg';
      case 'motorJ': return v >= 1e-5 && v <= 1000 ? null : '0.00001 … 1000';
      case 'viscous': case 'coulomb': return v >= 0 && v <= 1e5 ? null : '0 … 100000';
      case 'dist': return Math.abs(v) <= 1e5 ? null : '|value| ≤ 100000';
      case 'minDeg': return v < hw.lo - 1e-6 ? `≥ hard limit ${fmt(hw.lo, 3)}` : v >= c.maxDeg ? '< soft limit max' : null;
      case 'maxDeg': return v > hw.hi + 1e-6 ? `≤ hard limit ${fmt(hw.hi, 3)}` : v <= c.minDeg ? '> soft limit min' : null;
      case 'maxTorque': return v > 0 && v <= 1e6 ? null : '0 < value ≤ 1e6';
      case 'errAlarm': return v > 0 && v <= 360 ? null : '0 < value ≤ 360';
      case 'speedWarn': return v >= 1 && v <= 100 ? null : '1 … 100';
    }
    return null;
  }
  App.Params = { GROUPS, FIELDS, KEYS, validate };
})();
