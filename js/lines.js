// Line library: the one description of every instruction of the robot language. Used by the library panel, the help line,
// the suggestions and the assistant. Pure data and text functions, no page elements.
//   entry  { id, op, group, syntax, parts, title, text, limits, example, common, find }
//   parts  text and placeholders { p: default text, k: kind }; the kind says what fill() puts in from the open program
'use strict';
(function () {
  const GROUPS = ['Motion', 'Tool and frame', 'Gripper and welding', 'Flow', 'Counters', 'Other', 'Building blocks'];
  const pos = { p: 'P001', k: 'pos' }, vj = { p: '25.00', k: 'MOVJ' }, vl = { p: '100.0', k: 'MOVL' }, vc = { p: '100.0', k: 'MOVC' };
  const n = p => ({ p, k: 'num' }), cnt = { p: 'B001', k: 'var' }, lab = { p: 'LABEL1', k: 'label' };

  const LIST = [
    // ---------- motion ----------
    { id: 'movj', op: 'MOVJ', group: 'Motion', common: true, title: 'Joint motion', syntax: 'MOVJ P001 VJ=25.00', parts: ['MOVJ ', pos, ' VJ=', vj],
      text: 'Moves all axes together to a taught position. This is the fastest way, but the tool does not move on a straight line. Use it for long moves in free space.',
      limits: 'VJ: 0.01–100 % of the axis speed.', example: 'MOVJ P001 VJ=25.00', find: 'move fast go to position home axis' },
    { id: 'movl', op: 'MOVL', group: 'Motion', common: true, title: 'Straight line', syntax: 'MOVL P001 V=100.0', parts: ['MOVL ', pos, ' V=', vl],
      text: 'Moves the tool point on a straight line to a taught position. Use it to approach a part, to leave it and for work along an edge.',
      limits: 'V: 0.1–2000 mm/s.', example: 'MOVL P001 V=100.0', find: 'move linear approach' },
    { id: 'movc', op: 'MOVC', group: 'Motion', title: 'Arc point', syntax: 'MOVC P001 V=100.0', parts: ['MOVC ', pos, ' V=', vc],
      text: 'One point of a circular arc. An arc needs at least three MOVC lines in a row: start, middle and end. Every two more lines add another arc.',
      limits: '3, 5, 7 … MOVC lines in a row. V: 0.1–2000 mm/s.', example: 'MOVC P001 V=100.0\nMOVC P002 V=100.0\nMOVC P003 V=100.0', find: 'move circle circular curve round' },
    { id: 'arc', op: 'MOVC', group: 'Motion', title: 'Complete arc', syntax: 'MOVC ×3', parts: ['MOVC ', pos, ' V=', vc, '\nMOVC ', pos, ' V=', vc, '\nMOVC ', pos, ' V=', vc],
      text: 'The three lines of one arc. The robot moves straight to the first position, then on the arc through the second to the third.',
      limits: 'The three positions must not lie on one line.', example: 'MOVC P001 V=100.0\nMOVC P002 V=100.0\nMOVC P003 V=100.0', find: 'arc circle circular start middle end curve' },
    { id: 'imov', op: 'IMOV', group: 'Motion', common: true, title: 'Relative motion', syntax: 'IMOV X=0.0 Y=0.0 Z=50.0 V=100.0', parts: ['IMOV X=', n('0.0'), ' Y=', n('0.0'), ' Z=', n('50.0'), ' V=', vl],
      text: 'Moves the tool on a straight line by a distance, starting where the robot is now. The directions belong to the frame chosen with FRAME. RX, RY and RZ turn the tool [°].',
      limits: 'Any of X Y Z (±10000 mm) and RX RY RZ (±360°), at least one. V at the end: 0.1–2000 mm/s.', example: 'IMOV X=0.0 Y=0.0 Z=50.0 V=100.0', find: 'move relative increment offset lift up down distance rotate turn' },
    // ---------- tool and frame ----------
    { id: 'tool', op: 'TOOL', group: 'Tool and frame', title: 'Select the tool', syntax: 'TOOL 1', parts: ['TOOL ', { p: '1', k: 'tool' }],
      text: 'Selects the tool and its tool point (TCP). 0 is the bare flange. The robot stands still while the tool changes, and it must not hold a part.',
      limits: '0–7. The tool must be mounted in the simulation.', example: 'TOOL 1', find: 'gripper torch tcp change mount flange' },
    { id: 'frame', op: 'FRAME', group: 'Tool and frame', title: 'Select the frame', syntax: 'FRAME BASE | TOOL | UF1', parts: ['FRAME ', { p: 'BASE', k: 'frame' }],
      text: 'Chooses the directions for IMOV and SHIFT: the robot base, the tool, or a user frame of the workstation. It does not change the taught positions. Every program run starts with BASE.',
      limits: 'BASE, TOOL or UF1–UF9.', example: 'FRAME BASE', find: 'coordinate system user axes directions' },
    { id: 'shift', op: 'SHIFT', group: 'Tool and frame', title: 'Shift the positions', syntax: 'SHIFT X=0.0 Y=0.0 Z=0.0', parts: ['SHIFT X=', n('0.0'), ' Y=', n('0.0'), ' Z=', n('50.0')],
      text: 'Moves all following positions by a distance in the present frame. Several SHIFT lines add up, for example to place parts in rows. SHIFT OFF ends it.',
      limits: 'Any of X, Y, Z: ±10000 mm.', example: 'SHIFT X=0.0 Y=0.0 Z=50.0\nMOVJ P001 VJ=25.00\nSHIFT OFF', find: 'offset pallet row above' },
    { id: 'shiftoff', op: 'SHIFT', group: 'Tool and frame', title: 'End the shift', syntax: 'SHIFT OFF', parts: ['SHIFT OFF'],
      text: 'The following positions are used as they were taught.', example: 'SHIFT OFF', find: 'offset reset clear' },
    // ---------- gripper and welding ----------
    { id: 'handclose', op: 'HAND', group: 'Gripper and welding', common: true, title: 'Close the gripper', syntax: 'HAND CLOSE', parts: ['HAND CLOSE'],
      text: 'Closes the gripper and holds the part between the fingers. The program goes on when the fingers have stopped.',
      limits: 'Needs a gripper with a set TCP (TOOL n).', example: 'HAND CLOSE', find: 'grip gripper grasp pick hold take' },
    { id: 'handopen', op: 'HAND', group: 'Gripper and welding', common: true, title: 'Open the gripper', syntax: 'HAND OPEN', parts: ['HAND OPEN'],
      text: 'Opens the gripper and lets the part go. The program goes on when the fingers have stopped.',
      limits: 'Needs a gripper with a set TCP (TOOL n).', example: 'HAND OPEN', find: 'grip gripper release place drop' },
    { id: 'arcon', op: 'ARCON', group: 'Gripper and welding', title: 'Welding arc on', syntax: 'ARCON', parts: ['ARCON'],
      text: 'Switches the welding arc on. The following motions leave a seam until ARCOF.', limits: 'Needs a welding torch with a set TCP (TOOL n).', example: 'ARCON\nMOVL P001 V=10.0\nARCOF', find: 'weld welding torch seam start' },
    { id: 'arcof', op: 'ARCOF', group: 'Gripper and welding', title: 'Welding arc off', syntax: 'ARCOF', parts: ['ARCOF'],
      text: 'Switches the welding arc off. Always use it before the torch leaves the part.', example: 'ARCOF', find: 'weld welding torch seam end stop' },
    // ---------- flow ----------
    { id: 'timer', op: 'TIMER', group: 'Flow', common: true, title: 'Wait', syntax: 'TIMER T=0.50', parts: ['TIMER T=', n('0.50')],
      text: 'The robot waits for this time.', limits: 'T: 0.01–600 s.', example: 'TIMER T=0.50', find: 'pause delay seconds time' },
    { id: 'label', op: 'LABEL', group: 'Flow', title: 'Label', syntax: '*LABEL', parts: ['*', { p: 'LABEL1', k: 'newlabel' }],
      text: 'A mark that JUMP goes to. Each label may appear once in a program.', limits: 'Up to 12 characters: A–Z, 0–9 and _.', example: '*LABEL1', find: 'mark jump target' },
    { id: 'jump', op: 'JUMP', group: 'Flow', title: 'Jump', syntax: 'JUMP *LABEL', parts: ['JUMP *', lab],
      text: 'Continues at the label. A loop without a motion or a TIMER in it is stopped with an error.', example: '*LABEL1\nTIMER T=0.50\nJUMP *LABEL1', find: 'goto go to loop repeat' },
    { id: 'jumpif', op: 'JUMP', group: 'Flow', title: 'Jump with a condition', syntax: 'JUMP *LABEL IF B001<4', parts: ['JUMP *', lab, ' IF ', cnt, '<', n('4')],
      text: 'Continues at the label only when the condition is true, otherwise with the next line. The right side is a number or another counter.',
      limits: '=  <>  <  >  <=  >=', example: '*LABEL1\nTIMER T=0.50\nINC B001\nJUMP *LABEL1 IF B001<4', find: 'if when condition compare branch loop' },
    { id: 'call', op: 'CALL', group: 'Flow', common: true, title: 'Call a program', syntax: 'CALL PROGRAM', parts: ['CALL ', { p: 'PROGRAM', k: 'prog' }],
      text: 'Runs another program of the same robot, then goes on with the next line. Tool, frame, shift and counters stay as the called program leaves them.',
      limits: 'Up to 10 calls deep. A program can\'t call itself.', example: 'CALL HOME', find: 'subprogram subroutine job run other' },
    { id: 'ret', op: 'RET', group: 'Flow', title: 'Return', syntax: 'RET', parts: ['RET'],
      text: 'Goes back to the program that made the CALL. In the main program it ends the program.', example: 'RET', find: 'back end subprogram' },
    { id: 'end', op: 'END', group: 'Flow', title: 'End of the program', syntax: 'END', parts: ['END'],
      text: 'The program ends here. In a called program it goes back to the calling program.', example: 'END', find: 'stop finish' },
    // ---------- counters ----------
    { id: 'set', op: 'SET', group: 'Counters', title: 'Set a counter', syntax: 'SET B001 0', parts: ['SET ', cnt, ' ', n('0')],
      text: 'Gives a counter a value. All counters are 0 when a program is started.', limits: 'B000–B099, whole numbers −32768…32767.', example: 'SET B001 0', find: 'variable number value' },
    { id: 'inc', op: 'INC', group: 'Counters', title: 'Counter plus 1', syntax: 'INC B001', parts: ['INC ', cnt],
      text: 'Adds 1 to a counter.', limits: 'B000–B099.', example: 'INC B001', find: 'increase add count up variable' },
    { id: 'dec', op: 'DEC', group: 'Counters', title: 'Counter minus 1', syntax: 'DEC B001', parts: ['DEC ', cnt],
      text: 'Takes 1 from a counter.', limits: 'B000–B099.', example: 'DEC B001', find: 'decrease subtract count down variable' },
    // ---------- other ----------
    { id: 'msg', op: 'MSG', group: 'Other', title: 'Show a message', syntax: 'MSG Text', parts: ['MSG ', { p: 'Text', k: 'text' }],
      text: 'Shows a text in the program panel and in the event log. The robot does not wait.', limits: 'Up to 120 characters.', example: 'MSG Part placed', find: 'message log display print text' },
    { id: 'nop', op: 'NOP', group: 'Other', title: 'No operation', syntax: 'NOP', parts: ['NOP'], text: 'Does nothing. Often used as the first line.', example: 'NOP', find: 'empty nothing' },
    { id: 'comment', op: 'COMMENT', group: 'Other', title: 'Comment', syntax: "' text", parts: ["' ", { p: 'Comment', k: 'text' }],
      text: 'A note for people. The robot ignores this line.', example: "' Pick the part from the table", find: 'comment note remark' },
    // ---------- building blocks ----------
    { id: 'b-pick', op: 'BLOCK', group: 'Building blocks', title: 'Pick a part', syntax: 'Pick block',
      parts: ['HAND OPEN\nSHIFT X=0.0 Y=0.0 Z=', n('80.0'), '\nMOVJ ', { p: 'P001', k: 'pos', id: 1 }, ' VJ=', vj, '\nSHIFT OFF\nMOVL ', { k: 'same', id: 1 }, ' V=', vl, '\nHAND CLOSE\nIMOV X=0.0 Y=0.0 Z=80.0 V=', vl],
      text: 'Moves above the part, down, closes the gripper and lifts the part. Only the gripping position has to be taught; the way above it comes from SHIFT. Use it with FRAME BASE.',
      limits: 'Needs a gripper (TOOL n). SHIFT OFF also ends a shift that was set before.',
      example: 'HAND OPEN\nSHIFT X=0.0 Y=0.0 Z=80.0\nMOVJ P001 VJ=25.00\nSHIFT OFF\nMOVL P001 V=100.0\nHAND CLOSE\nIMOV X=0.0 Y=0.0 Z=80.0 V=100.0', find: 'pick grip take part gripper' },
    { id: 'b-place', op: 'BLOCK', group: 'Building blocks', title: 'Place a part', syntax: 'Place block',
      parts: ['SHIFT X=0.0 Y=0.0 Z=', n('80.0'), '\nMOVJ ', { p: 'P002', k: 'pos', id: 1 }, ' VJ=', vj, '\nSHIFT OFF\nMOVL ', { k: 'same', id: 1 }, ' V=', vl, '\nHAND OPEN\nIMOV X=0.0 Y=0.0 Z=80.0 V=', vl],
      text: 'Moves above the target, down, opens the gripper and moves up again. Only the placing position has to be taught. Use it with FRAME BASE.',
      limits: 'Needs a gripper (TOOL n). SHIFT OFF also ends a shift that was set before.',
      example: 'SHIFT X=0.0 Y=0.0 Z=80.0\nMOVJ P002 VJ=25.00\nSHIFT OFF\nMOVL P002 V=100.0\nHAND OPEN\nIMOV X=0.0 Y=0.0 Z=80.0 V=100.0', find: 'place put release drop part gripper' },
    { id: 'b-loop', op: 'BLOCK', group: 'Building blocks', title: 'Loop with a counter', syntax: 'Loop block',
      parts: ['SET ', { p: 'B001', k: 'newvar', id: 1 }, ' 0\n*', { p: 'LOOP', k: 'newlabel', id: 2 }, '\nTIMER T=', n('0.50'), '\nINC ', { k: 'same', id: 1 }, '\nJUMP *', { k: 'same', id: 2 }, ' IF ', { k: 'same', id: 1 }, '<', n('4')],
      text: 'Repeats the lines between the label and INC. Replace the TIMER line with your own lines.', limits: 'Use another counter for a loop inside a loop.',
      example: 'SET B001 0\n*LOOP\nTIMER T=0.50\nINC B001\nJUMP *LOOP IF B001<4', find: 'loop repeat times count cycle for' },
    { id: 'b-row', op: 'BLOCK', group: 'Building blocks', title: 'Positions in a row', syntax: 'Row block',
      parts: ['SET ', { p: 'B001', k: 'newvar', id: 1 }, ' 0\n*', { p: 'ROW', k: 'newlabel', id: 2 }, '\nMOVL ', { p: 'P001', k: 'pos' }, ' V=', vl, '\nIMOV X=0.0 Y=0.0 Z=80.0 V=', vl, '\nSHIFT X=', n('60.0'), ' Y=', n('0.0'), ' Z=0.0\nINC ', { k: 'same', id: 1 }, '\nJUMP *', { k: 'same', id: 2 }, ' IF ', { k: 'same', id: 1 }, '<', n('4'), '\nSHIFT OFF'],
      text: 'Goes to one taught position several times, each time shifted by the same distance, for example to fill a row on a pallet.', limits: 'The distance belongs to the frame chosen with FRAME.',
      example: 'SET B001 0\n*ROW\nMOVL P001 V=100.0\nIMOV X=0.0 Y=0.0 Z=80.0 V=100.0\nSHIFT X=60.0 Y=0.0 Z=0.0\nINC B001\nJUMP *ROW IF B001<4\nSHIFT OFF', find: 'pallet row pattern shift stack' },
    { id: 'b-weld', op: 'BLOCK', group: 'Building blocks', title: 'Weld a seam', syntax: 'Weld block',
      parts: ['MOVL ', { p: 'P001', k: 'pos' }, ' V=', vl, '\nARCON\nTIMER T=0.30\nMOVL ', { p: 'P002', k: 'pos' }, ' V=', n('10.0'), '\nARCOF\nFRAME TOOL\nIMOV X=0.0 Y=0.0 Z=', n('-80.0'), ' V=', vl, '\nFRAME BASE'],
      text: 'Moves to the start of the seam, welds a straight seam to the second position and moves the torch back along its own axis.', limits: 'Needs a welding torch (TOOL n).',
      example: 'MOVL P001 V=100.0\nARCON\nTIMER T=0.30\nMOVL P002 V=10.0\nARCOF\nFRAME TOOL\nIMOV X=0.0 Y=0.0 Z=-80.0 V=100.0\nFRAME BASE', find: 'weld welding seam torch arc' },
    { id: 'b-start', op: 'BLOCK', group: 'Building blocks', title: 'Start of a program', syntax: 'Start block',
      parts: ['NOP\nTOOL ', { p: '1', k: 'tool' }, '\nFRAME BASE\nSHIFT OFF\nMOVJ ', { p: 'P001', k: 'pos' }, ' VJ=', vj],
      text: 'Selects tool and frame, switches off an old shift and moves to a safe first position.', example: 'NOP\nTOOL 1\nFRAME BASE\nSHIFT OFF\nMOVJ P001 VJ=25.00', find: 'start begin header home safe' },
  ];
  const BY = new Map(LIST.map(e => [e.id, e]));
  const OPS = [...new Set(LIST.map(e => e.op))].filter(o => !['LABEL', 'COMMENT', 'BLOCK'].includes(o));
  const COMMENT = /^\s*'/;

  // ---------- what a line is ----------
  const opOf = t => (COMMENT.test(t) ? 'COMMENT' : /^\s*\*/.test(t) ? 'LABEL' : ((/^\s*([A-Za-z]+)/.exec(t) || ['', ''])[1]).toUpperCase());
  // entry that describes a program line, or null
  function help(t) {
    const op = opOf(t);
    if (op === 'HAND') return BY.get(/\bOPEN\b/i.test(t) ? 'handopen' : 'handclose');
    if (op === 'SHIFT') return BY.get(/\bOFF\b/i.test(t) ? 'shiftoff' : 'shift');
    if (op === 'JUMP') return BY.get(/\bIF\b/i.test(t) ? 'jumpif' : 'jump');
    return LIST.find(e => e.op === op && e.op !== 'BLOCK') || null;
  }
  // instruction words in capitals; names after CALL, texts and comments stay as they are
  function upper(t) {
    const op = opOf(t);
    if (op === 'COMMENT' || !(op === 'LABEL' || OPS.includes(op))) return t;
    if (op === 'CALL' || op === 'MSG') return t.replace(/[A-Za-z]+/, x => x.toUpperCase());
    return t.replace(/[a-z]+/g, x => x.toUpperCase());
  }
  // 0 = the instruction starts with the text, 1 = words of the title, 2 = search words, 3 = the text is somewhere, -1 = no match
  function rank(e, query) {
    const q = String(query).trim().toLowerCase();
    if (!q) return 0;
    const line = e.op === 'BLOCK' ? '' : plain(e).toLowerCase();
    if (line.startsWith(q) || e.op.toLowerCase() === q) return 0;
    const W = q.split(/\s+/), has = t => { const words = t.toLowerCase().split(/[^a-z0-9]+/); return W.every(w => words.some(x => x.startsWith(w))); };
    if (has(e.title)) return 1;
    if (has(`${e.title} ${e.find || ''} ${e.op === 'BLOCK' ? e.syntax : e.op}`)) return 2;
    const all = `${e.title} ${e.syntax} ${e.text} ${e.limits || ''} ${e.find || ''}`.toLowerCase();
    return W.every(w => w.length > 2 && all.includes(w)) ? 3 : -1;
  }
  const plain = e => e.parts.map(x => (typeof x === 'string' ? x : x.p || '')).join('');

  // ---------- context ----------
  // ctx { lines, li, pos, progs:[names], tools:[{n,name,type}], tool, frames:[{ref,name}], speed:{MOVJ,MOVL,MOVC} }; everything is optional
  const get = (c, k, d) => (c && c[k] != null ? c[k] : d);
  // what one line contains; kept by text, because the same lines are asked for with every key
  const INFO = new Map();
  function info(t) {
    let x = INFO.get(t), m;
    if (x) return x;
    const op = opOf(t); x = { op, pos: null, speed: null, label: null, jump: null, vars: null, call: null };
    if (op === 'LABEL') { if ((m = /^\s*\*([A-Z0-9_]{1,12})\s*$/i.exec(t))) x.label = m[1].toUpperCase(); }
    else if (op === 'CALL') x.call = t.trim().slice(4).trim().toLowerCase();
    else if (op && op !== 'COMMENT' && op !== 'MSG') {
      if ((m = /\bP\d{3}\b/i.exec(t))) x.pos = m[0].toUpperCase();
      if (/^MOV/.test(op) && (m = /\bV?J?=\s*(\d+(?:\.\d+)?)\s*$/i.exec(t))) x.speed = m[1];
      if (op === 'JUMP' && (m = /\*([A-Z0-9_]{1,12})/i.exec(t))) x.jump = m[1].toUpperCase();
      if (/^(JUMP|SET|INC|DEC)$/.test(op) && (m = t.match(/\bB\d{3}\b/gi))) x.vars = m.map(v => v.toUpperCase());
    }
    if (INFO.size > 20000) INFO.clear();
    INFO.set(t, x);
    return x;
  }
  function scan(c) {
    if (c && c._s) return c._s;
    const L = get(c, 'lines', []), used = new Set(), labels = new Set(), jumps = [], vars = new Set(), calls = new Set(), speed = {}; let hasTool = false, hasEnd = false;
    for (let i = 0; i < L.length; i++) {
      const x = info(L[i]);
      if (x.pos) used.add(x.pos);
      if (x.speed) speed[x.op] = x.speed;
      if (x.label) labels.add(x.label);
      if (x.jump) jumps.push(x.jump);
      if (x.vars) x.vars.forEach(v => vars.add(v));
      if (x.call) calls.add(x.call);
      if (x.op === 'TOOL') hasTool = true; else if (x.op === 'END') hasEnd = true;
    }
    const names = Object.keys(get(c, 'pos', {})).sort();
    const s = { used, labels: [...labels], jumps, vars: [...vars], calls, speed, hasTool, hasEnd, names, free: names.filter(x => !used.has(x)) };
    if (c) c._s = s;
    return s;
  }
  // positions for new motions: taught ones that no line uses, then free names
  function nextPos(c, count) {
    const P = get(c, 'pos', {}), s = scan(c), out = s.free.slice(0, count);
    if (!out.length && count === 1) { if (s.names.length) return [s.names[0]]; }
    for (let i = 1; out.length < count && i < 1000; i++) { const x = 'P' + String(i).padStart(3, '0'); if (!P[x] && !s.used.has(x)) out.push(x); }
    while (out.length < count) out.push('P001');
    return out;
  }
  const speedOf = (c, op, d) => scan(c).speed[op] || get(get(c, 'speed', null), op, d);
  function freeLabel(c, base) { const L = scan(c).labels, b = base.replace(/\d+$/, ''); if (!L.includes(base)) return base; for (let i = 2; ; i++) if (!L.includes(b + i)) return b + i; }
  function freeVar(c) { const V = scan(c).vars; for (let i = 1; i < 100; i++) { const v = 'B' + String(i).padStart(3, '0'); if (!V.includes(v)) return v; } return 'B001'; }
  // parts of an entry with values that fit the open program; equal ids get the same value
  function fill(entry, c) {
    const s = scan(c), P = nextPos(c, Math.max(1, entry.parts.filter(x => x.k === 'pos').length)), ids = {}; let k = 0;
    return entry.parts.map(x => {
      if (typeof x === 'string') return x;
      if (x.k === 'same') return { p: ids[x.id], k: 'same', id: x.id }; // follows the first placeholder with this id
      let p = x.p;
      if (x.k === 'pos') p = P[k++];
      else if (x.k === 'MOVJ' || x.k === 'MOVL' || x.k === 'MOVC') p = speedOf(c, x.k, x.p);
      else if (x.k === 'label') p = s.labels[0] || x.p;
      else if (x.k === 'newlabel') p = freeLabel(c, x.p);
      else if (x.k === 'var') p = s.vars[s.vars.length - 1] || x.p;
      else if (x.k === 'newvar') p = freeVar(c);
      else if (x.k === 'prog') p = get(c, 'progs', []).find(y => !s.calls.has(y.toLowerCase())) || get(c, 'progs', [])[0] || x.p;
      else if (x.k === 'tool') { const T = get(c, 'tools', []).filter(t => t.n > 0); if (T.length) p = String(T[0].n); }
      if (x.id) ids[x.id] = p;
      return x.id ? { p, k: x.k, id: x.id } : { p, k: x.k };
    }).reduce((a, x) => { if (typeof x === 'string' && typeof a[a.length - 1] === 'string') a[a.length - 1] += x; else a.push(x); return a; }, []);
  }
  const textOf = parts => parts.map(x => (typeof x === 'string' ? x : x.p)).join('');

  // ---------- prediction of the next line ----------
  // suggestions for the line c.li, best first: [{ label, det, text, why, sure }]; sure = nothing else makes sense
  function predict(c) {
    const L = get(c, 'lines', []), li = Math.min(get(c, 'li', L.length), L.length), s = scan(c), out = [];
    const add = (text, why, sure) => { if (!out.some(x => x.text === text)) out.push({ label: text, det: why, text, why, sure: !!sure }); };
    // instructions before this line, nearest first
    const back = []; for (let i = li - 1; i >= 0 && back.length < 400; i--) { const op = opOf(L[i]); if (op && op !== 'COMMENT') back.push({ op, t: L[i].trim() }); }
    const prev = back[0] || null, find = f => back.find(f), free = s.free;
    const move = (op, p) => `${op} ${p} ${op === 'MOVJ' ? 'VJ' : 'V'}=${speedOf(c, op, op === 'MOVJ' ? '25.00' : '100.0')}`;
    const tools = get(c, 'tools', []).filter(t => t.n > 0);

    let run = 0; while (run < back.length && back[run].op === 'MOVC') run++;
    let after = 0; for (let i = li + 1; i < L.length; i++) { const op = opOf(L[i]); if (!op || op === 'COMMENT') continue; if (op !== 'MOVC') break; after++; }
    const total = run + after, need = total < 3 ? 3 - total : total % 2 ? 0 : 1;
    if (run && need) add(move('MOVC', nextPos(c, 1)[0]), `The arc needs ${need} more ${need === 1 ? 'point' : 'points'}`, true);
    if (out.length) return out;                          // any other line would cut the arc
    // a jump to a label that doesn't exist
    const miss = s.jumps.find(j => !s.labels.includes(j));
    if (miss) add('*' + miss, 'JUMP needs this label');

    const lastTool = find(x => x.op === 'TOOL'), tn = lastTool ? +(/\d+/.exec(lastTool.t) || [NaN])[0] : NaN, tool = tools.find(t => t.n === tn) || (!lastTool ? tools.find(t => t.n === get(c, 'tool', 0)) : null);
    const hand = find(x => x.op === 'HAND'), closed = !!hand && /CLOSE/i.test(hand.t), arc = find(x => x.op === 'ARCON' || x.op === 'ARCOF'), shift = find(x => x.op === 'SHIFT');
    if (tools.length && !s.hasTool && back.every(x => x.op === 'NOP' || x.op === 'MSG')) add(`TOOL ${tools[0].n}`, `Selects ${tools[0].name}`);
    if (prev) {
      if (prev.op === 'HAND') add(`IMOV X=0.0 Y=0.0 Z=80.0 V=${speedOf(c, 'MOVL', '100.0')}`, 'Moves up from the part');
      if (prev.op === 'SET') add('*' + freeLabel(c, 'LOOP'), 'Start of a loop');
      if (prev.op === 'INC' || prev.op === 'DEC') {
        const v = (/B\d{3}/i.exec(prev.t) || ['B001'])[0].toUpperCase(), lb = find(x => x.op === 'LABEL');
        if (lb) add(`JUMP *${lb.t.slice(1).toUpperCase()} IF ${v}${prev.op === 'INC' ? '<4' : '>0'}`, 'Repeats the loop', true);
      }
      if (prev.op === 'ARCON') { const p = nextPos(c, 1)[0]; add(`MOVL ${p} V=10.0`, 'Welds to this position'); }
      if (prev.op === 'MOVL') {
        if (arc && arc.op === 'ARCON') add('ARCOF', 'Ends the seam');
        else if (tool && tool.type === 'gripper') add(closed ? 'HAND OPEN' : 'HAND CLOSE', closed ? 'Puts the part down' : 'Takes the part');
        else if (tool && tool.type === 'torch') add('ARCON', 'Starts the seam');
      }
    }
    const lastMove = find(x => /^MOV[JL]$/.test(x.op)), kind = lastMove ? lastMove.op : 'MOVJ';
    free.filter(p => !out.some(x => x.text.includes(p))).slice(0, 2).forEach(p => add(move(kind, p), `${p} is not used yet`));
    if (shift && !/OFF/i.test(shift.t) && prev.op !== 'SHIFT') add('SHIFT OFF', 'A shift is still on');
    const open = s.labels.find(l => !s.jumps.includes(l) && back.some(x => x.op === 'LABEL' && x.t.slice(1).toUpperCase() === l));
    if (open && prev && !['LABEL', 'SET', 'INC', 'DEC'].includes(prev.op)) add('JUMP *' + open, 'No line jumps to this label yet');
    const sub = get(c, 'progs', []).find(x => !s.calls.has(x.toLowerCase()));
    if (!free.length && lastMove && prev !== lastMove) { const first = back.slice().reverse().find(x => x.op === 'MOVJ'), p = first && /\bP\d{3}\b/i.exec(first.t); if (p && !lastMove.t.toUpperCase().includes(p[0].toUpperCase())) add(move('MOVJ', p[0].toUpperCase()), 'Back to the first position'); }
    if (sub && out.length < 4) add('CALL ' + sub, 'Runs this program');
    if (!s.hasEnd && back.length > 1 && !L.slice(li + 1).some(t => opOf(t))) add('END', 'The program has no END yet');
    return out.slice(0, 4);
  }

  // ---------- description for the assistant ----------
  function prompt() {
    return GROUPS.map(g => `## ${g}\n` + LIST.filter(e => e.group === g).map(e =>
      `- ${e.op === 'BLOCK' ? e.title : `${e.syntax} – ${e.title}`}. ${e.text}${e.limits ? ` Limits: ${e.limits}` : ''}` + (e.example !== e.syntax ? `\n  Example:\n${e.example.split('\n').map(x => '    ' + x).join('\n')}` : '')).join('\n')).join('\n\n');
  }

  App.Lines = { GROUPS, LIST, OPS, get: id => BY.get(id) || null, opOf, help, upper, rank, fill, textOf, scan, predict, prompt };
})();
