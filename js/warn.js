// Warning colours: a soft red gradient on the parts of the robot where a joint has reached its limit or a collision was met.
// The first half is the text of a shader function that viewer.js builds in, the second half decides what is shown.
// Lengths in m, joint angles in degrees unless noted otherwise.
'use strict';
(function () {
  const { V, M, R2D, clamp } = App, Tf = App.Tf;
  const MAX = 6;            // warning points per drawn part

  // c: colour as shown on the screen, p: place in the world. Without warnings the colour comes back unchanged.
  // The colour turns red but keeps its light and shade (a little more red on orange and yellow parts); at the point itself 65 % opacity remain. A thin dark line around
  // the place helps on orange and yellow robots and when red can't be told from other colours.
  const GLSL = `uniform vec4 uWarnP[${MAX}]; uniform float uWarnA[${MAX}]; uniform float uWarnN;
vec4 warn(vec4 c, vec3 p) {
  if (uWarnN < 0.5) return c;
  float keep = 1.0, line = 0.0;
  for (int i = 0; i < ${MAX}; i++) {
    if (float(i) >= uWarnN) break;
    float d = length(p - uWarnP[i].xyz) / uWarnP[i].w, a = uWarnA[i];
    if (d < 1.0) {
      float s = 1.0 - d * d;
      keep *= 1.0 - a * s * s;
      line = max(line, a * (1.0 - smoothstep(0.008, 0.024, abs(d - 0.72))));
    }
  }
  float g = 1.0 - keep, lum = dot(c.rgb, vec3(0.30, 0.59, 0.11));
  vec3 red = vec3(0.93, 0.04, 0.10) * (0.42 + 0.75 * lum);
  float warm = clamp((c.r - c.b) / max(c.r, 0.01), 0.0, 1.0);
  vec3 rgb = mix(c.rgb, red, (0.55 + 0.32 * warm) * g);
  return vec4(mix(rgb, vec3(0.42, 0.0, 0.05), 0.40 * line), c.a * (1.0 - 0.35 * g));
}`;
  const bufP = new Float32Array(MAX * 4), bufA = new Float32Array(MAX), NONE = [];
  // values for the part that is drawn next; the strongest warnings count
  function uniforms(gl, u, list) {
    let L = list || NONE;
    if (!u.uWarnN) return;
    if (L.length > MAX) L = L.slice().sort((a, b) => b.a - a.a).slice(0, MAX);
    gl.uniform1f(u.uWarnN, L.length);
    if (!L.length) return;
    L.forEach((w, i) => { bufP.set(w.p, i * 4); bufP[i * 4 + 3] = Math.max(1e-6, w.r); bufA[i] = clamp(w.a, 0, 1); });
    gl.uniform4fv(u['uWarnP[0]'] || u.uWarnP, bufP); gl.uniform1fv(u['uWarnA[0]'] || u.uWarnA, bufA);
  }

  // ---------- what is shown ----------
  const BAND = 2;                       // the warning of a joint starts this far before its limit [°]
  const HOLD_LIMIT = 2, HOLD_HIT = 3;   // how long a warning stays after its reason has gone [s]
  const IN = 0.15, OUT = 0.4;           // fading [s]
  const GLIDE = 0.12;                   // time constant of a place that moves on its part [s]
  const EVERY = 0.1;                    // collision distances are calculated at most this often [s]
  const SLACK = 0.0005;                 // planned motions end up to this much before their clearance
  const COLLS = 4;                      // collisions shown at the same time
  const st = () => App.state || {};
  const calm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let on = !(App.Store && App.Store.ls.get('warnColours', true) === false);
  let clock = 0, sent = '';
  let S = null;                         // state of the open simulation, see fresh()
  const stamp = h => (h ? (h.wall == null ? h.t : +h.wall) : null);

  function fresh(sim) {
    return { sim, lim: sim.cfg.map((_, k) => ({ a: 0, until: -1, was: stamp((sim.limitHit || [])[k]) })), colls: new Map(),
      hit: sim.hit || null, hitAt: stamp(sim.hit), t: sim.t, q: null, ver: -1, next: 0, scan: true };
  }
  function clear() { S = null; send(NONE); }
  function send(list) {
    const v = st().viewer;
    let sig = '';
    for (const w of list) sig += `${w.key}:${Math.round(w.a * 64)}:${w.p.map(x => Math.round(x * 1e4))};`;
    if (sig === sent) return;
    sent = sig;
    if (v && v.setWarnings) v.setWarnings(list);
  }

  // ---------- places ----------
  const flange = rb => (rb.flange || rb.tcp).body;
  const ownBodies = (rb, k) => rb.bodies.reduce((a, b, i) => { if (b.owner === k) a.push(i); return a; }, []);
  // Middle of the housing of both links at joint k, as distances along the joint axis from the marker: links often sit side by
  // side on the axis, and the red area has to be on the surface of each of them.
  const middles = new WeakMap();
  function middle(rb, k, mk) {
    let c = middles.get(rb); if (!c) middles.set(rb, (c = []));
    if (c[k]) return c[k];
    const T = App.Robot.fk(rb, new Array(rb.n).fill(0)), z = M.mv(T[rb.dofs[k]].R, rb.joints[k].axis), o = Tf.apply(T[mk.body], mk.point), far = 1.4 * mk.R;
    return (c[k] = [k - 1, k].map(own => {
      let lo = Infinity, hi = -Infinity;
      ownBodies(rb, own).forEach(i => (rb.bodies[i].visuals || []).forEach(({ pos }) => {
        const R = T[i].R, x = V.sub(T[i].t, o);
        for (let j = 0; pos && j + 2 < pos.length; j += 3) {
          const a = R[0] * pos[j] + R[1] * pos[j + 1] + R[2] * pos[j + 2] + x[0], b = R[3] * pos[j] + R[4] * pos[j + 1] + R[5] * pos[j + 2] + x[1], d = R[6] * pos[j] + R[7] * pos[j + 1] + R[8] * pos[j + 2] + x[2];
          const h = a * z[0] + b * z[1] + d * z[2];
          if (a * a + b * b + d * d - h * h > 1.44 * mk.R * mk.R) continue;
          if (h < lo) lo = h; if (h > hi) hi = h;
        }
      }));
      return lo > hi ? 0 : (clamp(lo, -far, far) + clamp(hi, -far, far)) / 2;
    }));
  }
  // a side of a pair: number of a link (-1: base), 'tool', 'held' or an object: { bodies | items, T(bodyTransforms) }
  function side(sim, x) {
    const rb = sim.rb, w = sim.world;
    if (x === 'tool') return { bodies: [flange(rb)], T: B => { const F = rb.flange; return Tf.compose(B[F.body], { R: F.R, t: F.point }); } };
    const it = x === 'held' ? w.holding : x && x.it;
    if (it) return { items: [it.id], T: () => it.T };
    const bodies = typeof x === 'number' ? ownBodies(rb, x) : [];
    return bodies.length ? { bodies, T: B => B[bodies[0]] } : null;
  }
  // remembers the two places of contact in the frames of their parts, so that they move along between two calculations
  function place(sim, e, w, B) {
    const r = clamp(0.13 * sim.rb.reach, 0.035, 0.28), p = e.pair, old = e.marks;
    e.marks = [[p.a, w.a], [p.o || p.b, w.b]].map(([x, at]) => {
      const s = x == null ? null : side(sim, x); if (!s || !at || !at.every(Number.isFinite)) return null;
      const T = s.T(B);
      return Object.assign(s, { r, local: M.mv(M.T(T.R), V.sub(at, T.t)) });
    }).filter(Boolean);
    // with parallel faces the closest point can jump from edge to edge: the red area glides there, see frame()
    e.marks.forEach((m, i) => { m.now = old.length === e.marks.length && e.a > 0 ? old[i].now : m.local; });
  }

  // ---------- collisions ----------
  // clearance below which a pair is shown at rest: the protection stops there, planned motions end a little before
  const near = p => (p.soft ? p.m : p.m < App.Collide.MARGIN ? p.m + (p.a === 'tool' || p.b === 'held' ? 0 : SLACK) : p.m + App.Collide.PLAN + SLACK);
  // distances may be asked for without disturbing the collision protection of a moving arm (it has to notice a new part itself)
  const ready = sim => !(sim.running && sim.lim) || !sim.world || sim.col.rev === sim.world.rev;
  const atRest = sim => !sim.running || (sim.ax.every(a => !a.refv) && Array.from(sim.qd).every(x => Math.abs(x) * R2D < 0.2));

  function note(pair, hit) {
    let e = S.colls.get(pair.key);
    if (!e) {
      if (S.colls.size >= COLLS) { let old = null; S.colls.forEach(x => { if (!old || x.until < old.until) old = x; }); S.colls.delete(old.key); }
      e = { key: pair.key, a: 0, until: 0, near: false, marks: [] };
      S.colls.set(pair.key, e);
    }
    e.pair = pair; e.until = clock + HOLD_HIT; if (hit) e.hit = true;
    return e;
  }
  function look() {
    const sim = S.sim, col = sim.col;
    if (sim.hit !== S.hit || stamp(sim.hit) !== S.hitAt) {
      const h = sim.hit; S.hit = h || null; S.hitAt = stamp(h);
      if (!h) S.colls.clear(); // reset
      else if (h.pair && h.pair.key) { note(h.pair, true); S.next = Math.min(S.next, clock); S.scan = true; }
    }
    if (sim.t < S.t) { S.colls.clear(); S.lim.forEach(l => { l.until = -1; l.a = 0; }); S.scan = true; }
    S.t = sim.t;
    if (clock < S.next || !ready(sim)) return;
    const q = sim.q, ver = sim.world ? sim.world.version : 0;
    const moved = !S.q || ver !== S.ver || S.q.some((x, k) => Math.abs(x - q[k]) > 1e-5);
    if (!moved && !S.scan) return;
    S.next = clock + EVERY;
    const Q = Array.from(q), rest = atRest(sim) && !sim.ext;
    if (moved) { S.q = Q; S.ver = ver; }
    if (col.sync) col.sync();
    let B = null;
    // pairs that are already shown
    S.colls.forEach(e => {
      const p = col.pairs.includes(e.pair) ? e.pair : col.pairs.find(x => x.key === e.key), was = e.near;
      if (!p || !col.where) { e.near = false; if (!p) e.until = Math.min(e.until, clock); return; } // the part or the tool is gone
      e.pair = p;
      const w = col.where(p, Q); if (!w) { e.near = false; return; }
      B = B || App.Robot.fk(sim.rb, Q); place(sim, e, w, B);
      // after a stop the arm can stand a little further away (whole tenths of a degree, braking path)
      // where contact is allowed (held part on the table) only penetration counts
      if (p.soft) e.near = col.pairDist(p, col.pose(Q), p.m) <= p.m;
      else e.near = w.d <= near(p) + (e.hit ? 0.002 + 0.004 * sim.rb.reach : 0) + (was ? 0.0005 : 0);
      if (was && !e.near) { e.until = clock + HOLD_HIT; e.hit = false; }
    });
    // parts that are too close to each other while the arm stands still; a running program was checked beforehand
    S.scan = !rest;
    if (!rest) return;
    const T = col.pose(Q);
    for (const p of col.pairs) {
      if (S.colls.has(p.key) && S.colls.get(p.key).near) continue;
      const m = near(p); if (col.pairDist(p, T, m) > m) continue;
      const e = note(p), w = col.where && col.where(p, Q);
      if (w) { B = B || App.Robot.fk(sim.rb, Q); place(sim, e, w, B); e.near = true; }
    }
  }

  // ---------- every frame ----------
  function frame(dt) {
    const { sim, viewer: v } = st();
    if (!sim || !v || !v.setWarnings || v.rb !== sim.rb) { if (S) clear(); return; }
    dt = Math.min(0.25, Math.max(0, dt || 0)); clock += dt;
    if (!S || S.sim !== sim) S = fresh(sim);
    if (!on) { send(NONE); return; }
    const replay = !!(App.Replay && App.Replay.active), out = [], rb = sim.rb;
    const fade = (a, to) => (calm && calm.matches ? to : to > a ? Math.min(to, a + dt / IN) : Math.max(to, a - dt / OUT));
    // joints
    const q = replay ? v.q : sim.q, hits = sim.limitHit || NONE;
    S.lim.forEach((l, k) => {
      const c = sim.cfg[k], x = q[k] * R2D, h = hits[k] || null, at = stamp(h), band = Math.min(BAND, (c.maxDeg - c.minDeg) / 6);
      if (at !== l.was) { l.was = at; l.until = h ? clock + HOLD_LIMIT : -1; if (!h) l.a = 0; } // gone: reset
      let to = band > 0 ? clamp((band - Math.min(x - c.minDeg, c.maxDeg - x)) / (0.95 * band), 0, 1) : 0;
      if (!replay && clock < l.until) to = 1;
      if (!to && !l.a) return;
      l.a = fade(l.a, to);
      if (!(l.a > 0)) return;
      const mk = v.markerOf(k), o = Tf.apply(v.T[mk.body], mk.point), z = M.mv(v.T[rb.dofs[k]].R, rb.joints[k].axis);
      middle(rb, k, mk).forEach((h, i) => out.push({ key: `J${k}/${i}`, p: V.add(o, V.mul(z, h)), r: 1.7 * mk.R, a: l.a, bodies: ownBodies(rb, k - 1 + i), items: null }));
    });
    // collisions; a recording has no information about the workstation of that time
    if (!replay) look();
    if (!replay) S.colls.forEach(e => {
      const to = e.near || clock < e.until ? 1 : 0;
      if (to && !e.marks.length) return; // place not calculated yet
      e.a = fade(e.a, to);
      if (!to && !(e.a > 0)) { S.colls.delete(e.key); return; }
      e.marks.forEach((m, i) => {
        const d = V.sub(m.local, m.now);
        m.now = V.len(d) < 2e-4 || !(dt > 0) ? m.local : V.add(m.now, V.mul(d, 1 - Math.exp(-dt / GLIDE)));
        out.push({ key: e.key + '/' + i, p: Tf.apply(m.T(v.T), m.now), r: m.r, a: e.a, bodies: m.bodies || null, items: m.items || null });
      });
    });
    send(out);
  }

  App.Warn = {
    GLSL, uniforms, MAX,
    // display option "Warning colours", remembered on this computer
    get enabled() { return on; },
    set enabled(x) { on = !!x; if (App.Store) App.Store.ls.set('warnColours', on);
      if (on && S) { // what happened meanwhile isn't shown afterwards
        const s = S.sim; S.hit = s.hit || null; S.hitAt = stamp(s.hit); S.scan = true;
        S.lim.forEach((l, k) => { l.was = stamp((s.limitHit || NONE)[k]); });
      }
      frame(0);
    },
    get list() { return st().viewer && st().viewer.warnings || NONE; },
  };
  App.on('frame', frame);
  App.on('hit', () => { if (S && S.sim === st().sim) S.scan = true; });
  App.on('robot', clear); App.on('cell', () => { if (S) S.scan = true; }); App.on('tool', () => { if (S) S.scan = true; });
  App.on('config', () => { if (S) S.scan = true; });
})();
