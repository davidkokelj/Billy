// Built-in robot library. Geometry and kinematics are approximations based on public data.
'use strict';
(function () {
  const G = App.Geom, D = App.D;
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const { lathe, extrude, circles, rprof } = G;

  const MAT = {
    yel: { a: [0.90, 0.56, 0.00], ks: 0.30, sh: 34 },
    dark: { a: [0.028, 0.030, 0.036], ks: 0.28, sh: 48 },
    base: { a: [0.050, 0.055, 0.064], ks: 0.20, sh: 26 },
    steel: { a: [0.40, 0.42, 0.45], ks: 0.85, sh: 90 },
    white: { a: [0.74, 0.75, 0.76], ks: 0.25, sh: 40 },
    dkgrey: { a: [0.10, 0.105, 0.11], ks: 0.30, sh: 40 },
    orange: { a: [0.92, 0.20, 0.015], ks: 0.30, sh: 34 },
    urgrey: { a: [0.50, 0.52, 0.55], ks: 0.45, sh: 50 },
    urblue: { a: [0.03, 0.17, 0.52], ks: 0.35, sh: 40 },
  };

  const concat = arrs => { const n = arrs.reduce((s, a) => s + a.length, 0), out = new Float32Array(n); let o = 0; arrs.forEach(a => { out.set(a, o); o += a.length; }); return out; };

  // spec units: mm and degrees
  function makeRobot(spec) {
    const S = 0.001;
    const bodies = spec.links.map((L, i) => {
      const parts = [];
      L.build((mat, fn) => { const m = G.newMesh(); fn(m); parts.push({ mat, fm: G.finalize(m, S) }); });
      const byMat = new Map();
      parts.forEach(p => { if (!byMat.has(p.mat)) byMat.set(p.mat, []); byMat.get(p.mat).push(p.fm); });
      const visuals = Array.from(byMat, ([mat, list]) => ({ color: mat.a, ks: mat.ks, sh: mat.sh, pos: concat(list.map(x => x.pos)), nrm: concat(list.map(x => x.nrm)) }));
      const mp = G.massProps(parts.map(p => p.fm.pos));
      const mass = L.mass || 0;
      const J = L.joint;
      return {
        name: L.name, parent: i === 0 ? -1 : i - 1,
        joint: J ? { name: J.name, type: 'revolute', R: App.M.I(), t: J.origin.map(x => x * S), axis: App.V.nrm(J.axis), lo: J.lo * D, hi: J.hi * D, effort: 0, velocity: J.vel * D, damping: 0, friction: 0 } : null,
        mass, com: mp.c, inertia: G.inertiaFrom(mp, mass), visuals,
      };
    });
    return {
      id: spec.id, name: spec.name, maker: spec.maker, source: 'library', description: spec.description,
      bodies, home: spec.home.map(x => x * D),
      tcp: { body: spec.tcp.body, point: spec.tcp.point.map(x => x * S) },
      reach: spec.reach * S, payloadMax: spec.payloadMax,
      markers: (spec.markers || []).map(mk => ({ dof: mk.dof, body: mk.body, point: mk.point ? mk.point.map(x => x * S) : null, R: mk.R ? mk.R * S : null })),
    };
  }

  const SPECS = {};

  SPECS['fanuc-lrmate-200id-4s'] = () => makeRobot({
    id: 'fanuc-lrmate-200id-4s', name: 'FANUC LR Mate 200iD/4S', maker: 'FANUC',
    description: 'Compact 6-axis, 550 mm reach, 4 kg payload (approximate model).',
    reach: 550, payloadMax: 4, home: [0, 0, 0, 0, -90, 0],
    tcp: { body: 6, point: [80, 0, 0] },
    markers: [{ dof: 0, body: 1, point: [0, 0, 165], R: 120 }, { dof: 1, R: 96 }, { dof: 2, R: 82 }, { dof: 3, body: 4, point: [150, 0, 0], R: 64 }, { dof: 4, R: 50 }, { dof: 5, body: 6, point: [80, 0, 0], R: 40 }],
    links: [
      { name: 'base', build: P => {
        P(MAT.base, m => extrude(m, [0, 0, 0], X, Y, Z, circles([[-72, -72, 24], [72, -72, 24], [72, 72, 24], [-72, 72, 24]]), 0, 60, 7));
        P(MAT.dark, m => extrude(m, [0, 0, 0], X, Y, Z, circles([[-112, -28, 5], [-100, -28, 5], [-100, 28, 5], [-112, 28, 5]], 16), 12, 48, 3));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Z, rprof(58, 74, 88, 88, 3)));
      } },
      { name: 'link1', mass: 4.5, joint: { name: 'J1', origin: [0, 0, 0], axis: Z, lo: -170, hi: 170, vel: 450 }, build: P => {
        P(MAT.yel, m => lathe(m, [0, 0, 0], Z, rprof(72, 250, 84, 84, 12)));
        P(MAT.yel, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 205, 80], [50, 330, 74]]), -64, 64, 12));
        P(MAT.dark, m => lathe(m, [50, 0, 330], Y, rprof(62, 126, 48, 48, 6)));
        P(MAT.steel, m => lathe(m, [50, 0, 330], Y, rprof(124, 134, 32, 30, 3), 32));
      } },
      { name: 'link2', mass: 3.5, joint: { name: 'J2', origin: [50, 0, 330], axis: Y, lo: -110, hi: 130, vel: 380 }, build: P => {
        P(MAT.yel, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 0, 68], [0, 260, 56]]), -130, -66, 14));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Y, rprof(-142, -128, 44, 40, 4)));
        P(MAT.dark, m => lathe(m, [0, 0, 260], Y, rprof(-140, -128, 36, 32, 4)));
      } },
      { name: 'link3', mass: 2.5, joint: { name: 'J3', origin: [0, 0, 260], axis: [0, -1, 0], lo: -120, hi: 180, vel: 520 }, build: P => {
        P(MAT.yel, m => lathe(m, [0, 0, 0], Y, rprof(-68, 58, 60, 60, 12)));
        P(MAT.yel, m => lathe(m, [0, 0, 20], X, rprof(-62, 72, 50, 50, 12)));
        P(MAT.dark, m => lathe(m, [0, 0, 20], X, rprof(-138, -50, 39, 39, 7)));
        P(MAT.dark, m => lathe(m, [0, 0, 20], X, rprof(68, 76, 48, 48, 2)));
      } },
      { name: 'link4', mass: 1.2, joint: { name: 'J4', origin: [0, 0, 20], axis: X, lo: -190, hi: 190, vel: 560 }, build: P => {
        P(MAT.yel, m => lathe(m, [0, 0, 0], X, rprof(74, 238, 46, 37, 8)));
        for (const [a, b] of [[24, 44], [-44, -24]]) P(MAT.yel, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[222, 0, 39], [290, 0, 33]]), a, b, 7));
      } },
      { name: 'link5', mass: 0.6, joint: { name: 'J5', origin: [290, 0, 0], axis: [0, -1, 0], lo: -120, hi: 120, vel: 560 }, build: P => {
        P(MAT.yel, m => lathe(m, [0, 0, 0], Y, rprof(-25, 25, 30, 30, 4)));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Y, rprof(-48, -44, 22, 22, 1.5), 32));
        P(MAT.yel, m => lathe(m, [0, 0, 0], X, rprof(-6, 64, 29, 26, 6)));
      } },
      { name: 'link6', mass: 0.15, joint: { name: 'J6', origin: [0, 0, 0], axis: X, lo: -360, hi: 360, vel: 900 }, build: P => {
        P(MAT.steel, m => lathe(m, [0, 0, 0], X, rprof(60, 80, 25, 25, 2), 36));
        P(MAT.dark, m => lathe(m, [80, 4, 14], X, rprof(-1, 0.8, 3.2, 3.2, 0.6), 12));
      } },
    ],
  });

  SPECS['ur-ur5e'] = () => makeRobot({
    id: 'ur-ur5e', name: 'Universal Robots UR5e', maker: 'Universal Robots',
    description: 'Collaborative 6-axis, 850 mm reach, 5 kg payload (approximate model).',
    reach: 850, payloadMax: 5, home: [0, -90, 90, -90, 90, 0],
    tcp: { body: 6, point: [0, 0, 0] },
    markers: [{ dof: 0, body: 1, point: [0, 0, -30], R: 100 }, { dof: 1, R: 88 }, { dof: 2, R: 72 }, { dof: 3, R: 62 }, { dof: 4, R: 62 }, { dof: 5, R: 56 }],
    links: [
      { name: 'base', build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Z, rprof(6, 86, 74, 74, 4)));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Z, rprof(0, 7, 76, 76, 1.5)));
      } },
      { name: 'shoulder_link', mass: 3.761, joint: { name: 'shoulder_pan', origin: [0, 0, 162.5], axis: Z, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Z, rprof(-78, 28, 63, 63, 8)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(40, 200, 63, 63, 8)));
        P(MAT.urblue, m => lathe(m, [0, 0, 0], Y, rprof(198, 210, 55, 55, 3)));
      } },
      { name: 'upper_arm_link', mass: 8.058, joint: { name: 'shoulder_lift', origin: [0, 138, 0], axis: Y, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(-60, 58, 62, 62, 8)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], X, rprof(40, 385, 46, 46, 6)));
        P(MAT.urgrey, m => lathe(m, [425, 0, 0], Y, rprof(-80, 58, 57, 57, 8)));
        P(MAT.urblue, m => lathe(m, [425, 0, 0], Y, rprof(56, 64, 48, 48, 2)));
      } },
      { name: 'forearm_link', mass: 2.846, joint: { name: 'elbow', origin: [425, -131, 0], axis: Y, lo: -180, hi: 180, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(-62, 52, 50, 50, 8)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], X, rprof(35, 360, 38, 38, 6)));
        P(MAT.urgrey, m => lathe(m, [392.2, 0, 0], Y, rprof(-48, 80, 45, 45, 8)));
      } },
      { name: 'wrist_1_link', mass: 1.37, joint: { name: 'wrist_1', origin: [392.2, 126.3, 0], axis: Y, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(-48, 46, 45, 45, 8)));
        P(MAT.urblue, m => lathe(m, [0, 0, 0], Y, rprof(44, 52, 38, 38, 2)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Z, rprof(-58, 0, 44, 44, 6)));
      } },
      { name: 'wrist_2_link', mass: 1.3, joint: { name: 'wrist_2', origin: [0, 0, -99.7], axis: Z, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Z, rprof(-46, 46, 45, 45, 8)));
        P(MAT.urblue, m => lathe(m, [0, 0, 0], Z, rprof(-54, -44, 38, 38, 2)));
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(0, 56, 44, 44, 6)));
      } },
      { name: 'wrist_3_link', mass: 0.365, joint: { name: 'wrist_3', origin: [0, 99.6, 0], axis: Y, lo: -360, hi: 360, vel: 180 }, build: P => {
        P(MAT.urgrey, m => lathe(m, [0, 0, 0], Y, rprof(-46, -6, 45, 45, 6)));
        P(MAT.steel, m => lathe(m, [0, 0, 0], Y, rprof(-7, 0, 31.5, 31.5, 1.5), 36));
        P(MAT.dark, m => lathe(m, [0, 0, 14], Y, rprof(-1, 0.8, 3, 3, 0.5), 12));
      } },
    ],
  });

  SPECS['kuka-kr6-r900'] = () => makeRobot({
    id: 'kuka-kr6-r900', name: 'KUKA KR 6 R900', maker: 'KUKA',
    description: 'Industrial 6-axis, 901 mm reach, 6 kg payload (approximate model).',
    reach: 901, payloadMax: 6, home: [0, -90, 90, 0, 30, 0],
    tcp: { body: 6, point: [80, 0, 0] },
    markers: [{ dof: 0, body: 1, point: [0, 0, 200], R: 150 }, { dof: 1, R: 120 }, { dof: 2, R: 100 }, { dof: 3, body: 4, point: [230, 0, 0], R: 70 }, { dof: 4, R: 60 }, { dof: 5, body: 6, point: [80, 0, 0], R: 44 }],
    links: [
      { name: 'base', build: P => {
        P(MAT.dark, m => extrude(m, [0, 0, 0], X, Y, Z, circles([[-125, -125, 35], [125, -125, 35], [125, 125, 35], [-125, 125, 35]]), 0, 45, 6));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Z, rprof(40, 95, 140, 140, 8)));
      } },
      { name: 'link1', mass: 12, joint: { name: 'A1', origin: [0, 0, 0], axis: [0, 0, -1], lo: -170, hi: 170, vel: 360 }, build: P => {
        P(MAT.orange, m => lathe(m, [0, 0, 0], Z, rprof(90, 300, 125, 118, 14)));
        P(MAT.orange, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 290, 115], [25, 400, 95]]), -90, 90, 14));
        P(MAT.dark, m => lathe(m, [25, 0, 400], Y, rprof(90, 175, 52, 52, 8)));
        P(MAT.dark, m => lathe(m, [25, 0, 400], Y, rprof(173, 185, 40, 38, 3)));
        P(MAT.dark, m => lathe(m, [-95, 0, 0], Z, rprof(250, 380, 45, 45, 8)));
      } },
      { name: 'link2', mass: 10, joint: { name: 'A2', origin: [25, 0, 400], axis: Y, lo: -190, hi: 45, vel: 300 }, build: P => {
        P(MAT.orange, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 0, 88], [455, 0, 70]]), -160, -92, 16));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Y, rprof(-172, -160, 60, 56, 4)));
        P(MAT.dark, m => lathe(m, [455, 0, 0], Y, rprof(-170, -160, 48, 46, 4)));
      } },
      { name: 'link3', mass: 6, joint: { name: 'A3', origin: [455, 0, 0], axis: Y, lo: -120, hi: 156, vel: 360 }, build: P => {
        P(MAT.orange, m => lathe(m, [0, 0, 0], Y, rprof(-92, 75, 72, 72, 14)));
        P(MAT.dark, m => lathe(m, [0, 0, 0], Y, rprof(75, 135, 42, 42, 6)));
        P(MAT.orange, m => lathe(m, [0, 0, 35], X, rprof(-150, 120, 60, 60, 14)));
        P(MAT.dark, m => lathe(m, [0, 0, 35], X, rprof(-215, -148, 44, 44, 7)));
      } },
      { name: 'link4', mass: 2.5, joint: { name: 'A4', origin: [0, 0, 35], axis: [-1, 0, 0], lo: -185, hi: 185, vel: 381 }, build: P => {
        P(MAT.dark, m => lathe(m, [0, 0, 0], X, rprof(116, 124, 56, 56, 2)));
        P(MAT.orange, m => lathe(m, [0, 0, 0], X, rprof(122, 340, 52, 44, 10)));
        for (const [a, b] of [[30, 48], [-48, -30]]) P(MAT.orange, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[330, 0, 46], [420, 0, 40]]), a, b, 6));
      } },
      { name: 'link5', mass: 1.5, joint: { name: 'A5', origin: [420, 0, 0], axis: Y, lo: -120, hi: 120, vel: 388 }, build: P => {
        P(MAT.orange, m => lathe(m, [0, 0, 0], Y, rprof(-30, 30, 36, 36, 5)));
        P(MAT.orange, m => lathe(m, [0, 0, 0], X, rprof(-4, 62, 34, 30, 6)));
      } },
      { name: 'link6', mass: 0.2, joint: { name: 'A6', origin: [0, 0, 0], axis: [-1, 0, 0], lo: -350, hi: 350, vel: 615 }, build: P => {
        P(MAT.steel, m => lathe(m, [0, 0, 0], X, rprof(62, 80, 31.5, 31.5, 2), 36));
        P(MAT.dark, m => lathe(m, [80, 5, 16], X, rprof(-1, 0.8, 3, 3, 0.5), 12));
      } },
    ],
  });

  SPECS['abb-irb120'] = () => makeRobot({
    id: 'abb-irb120', name: 'ABB IRB 120', maker: 'ABB',
    description: 'Compact 6-axis, 580 mm reach, 3 kg payload (approximate model).',
    reach: 580, payloadMax: 3, home: [0, 0, 0, 0, 30, 0],
    tcp: { body: 6, point: [72, 0, 0] },
    markers: [{ dof: 0, body: 1, point: [0, 0, 160], R: 110 }, { dof: 1, R: 85 }, { dof: 2, R: 75 }, { dof: 3, body: 4, point: [150, 0, 0], R: 55 }, { dof: 4, R: 45 }, { dof: 5, body: 6, point: [72, 0, 0], R: 34 }],
    links: [
      { name: 'base', build: P => {
        P(MAT.dkgrey, m => extrude(m, [0, 0, 0], X, Y, Z, circles([[-70, -70, 20], [70, -70, 20], [70, 70, 20], [-70, 70, 20]]), 0, 18, 4));
        P(MAT.white, m => lathe(m, [0, 0, 0], Z, rprof(16, 108, 78, 78, 8)));
      } },
      { name: 'link1', mass: 6, joint: { name: 'J1', origin: [0, 0, 0], axis: Z, lo: -165, hi: 165, vel: 250 }, build: P => {
        P(MAT.dkgrey, m => lathe(m, [0, 0, 0], Z, rprof(104, 114, 80, 80, 2)));
        P(MAT.white, m => lathe(m, [0, 0, 0], Z, rprof(112, 220, 72, 70, 12)));
        P(MAT.white, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 205, 70], [0, 290, 60]]), -58, 58, 10));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 290], Y, rprof(58, 70, 50, 50, 3)));
      } },
      { name: 'link2', mass: 4.5, joint: { name: 'J2', origin: [0, 0, 290], axis: Y, lo: -110, hi: 110, vel: 250 }, build: P => {
        P(MAT.white, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[0, 0, 56], [0, 270, 48]]), -108, -60, 12));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 0], Y, rprof(-118, -108, 42, 40, 3)));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 270], Y, rprof(-116, -108, 36, 34, 3)));
      } },
      { name: 'link3', mass: 3, joint: { name: 'J3', origin: [0, 0, 270], axis: Y, lo: -110, hi: 70, vel: 250 }, build: P => {
        P(MAT.white, m => lathe(m, [0, 0, 0], Y, rprof(-60, 52, 52, 52, 10)));
        P(MAT.white, m => lathe(m, [0, 0, 70], X, rprof(-75, 85, 46, 46, 10)));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 70], X, rprof(-88, -73, 40, 40, 4)));
        P(MAT.dkgrey, m => lathe(m, [0, 0, 70], X, rprof(82, 90, 47, 47, 2)));
      } },
      { name: 'link4', mass: 1.5, joint: { name: 'J4', origin: [0, 0, 70], axis: X, lo: -160, hi: 160, vel: 320 }, build: P => {
        P(MAT.white, m => lathe(m, [0, 0, 0], X, rprof(88, 245, 40, 33, 8)));
        for (const [a, b] of [[22, 36], [-36, -22]]) P(MAT.white, m => extrude(m, [0, 0, 0], X, Z, Y, circles([[235, 0, 34], [302, 0, 29]]), a, b, 5));
      } },
      { name: 'link5', mass: 0.6, joint: { name: 'J5', origin: [302, 0, 0], axis: Y, lo: -120, hi: 120, vel: 320 }, build: P => {
        P(MAT.white, m => lathe(m, [0, 0, 0], Y, rprof(-22, 22, 27, 27, 4)));
        P(MAT.white, m => lathe(m, [0, 0, 0], X, rprof(-4, 56, 26, 22, 5)));
      } },
      { name: 'link6', mass: 0.1, joint: { name: 'J6', origin: [0, 0, 0], axis: X, lo: -400, hi: 400, vel: 420 }, build: P => {
        P(MAT.steel, m => lathe(m, [0, 0, 0], X, rprof(56, 72, 20, 20, 2), 36));
        P(MAT.dkgrey, m => lathe(m, [72, 4, 10], X, rprof(-1, 0.8, 2.5, 2.5, 0.5), 12));
      } },
    ],
  });

  const cache = {};
  App.Library = {
    MAT,
    builtins: () => Object.keys(SPECS).map(id => ({ id, name: SPECS[id]().name })),
    ids: () => Object.keys(SPECS),
    has: id => !!SPECS[id],
    get: id => { if (!SPECS[id]) return null; return cache[id] || (cache[id] = SPECS[id]()); },
  };
  // names without building geometry twice
  const NAMES = { 'fanuc-lrmate-200id-4s': 'FANUC LR Mate 200iD/4S', 'ur-ur5e': 'Universal Robots UR5e', 'kuka-kr6-r900': 'KUKA KR 6 R900', 'abb-irb120': 'ABB IRB 120' };
  App.Library.builtins = () => Object.keys(SPECS).map(id => ({ id, name: NAMES[id] }));
})();
