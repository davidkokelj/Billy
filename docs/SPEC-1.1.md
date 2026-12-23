# ArmCtrl 1.1 — build spec (optimized prompt)

Read `docs/SPEC.md` first (technical rules, shared state, events, App.Shell / App.Session API). This file wins where they differ.
**Every rule under "Technical rules" there still applies** (plain JS, CSP, escaping, own files only, no git, no browser).

## Why
User feedback on 1.0: *too much on screen, the same thing offered in several places; programming is squeezed into a side
window; the arm can crash into itself; tuning is not like in industry; alarms are hard to read.*
Guiding rule for every decision: **each function exists in exactly one place**, text is short and readable, nothing is decorative.

## Where each function lives (nothing else may repeat it)
| Place | Content |
|---|---|
| Top bar | File, Save, Programming, View menu, Help menu, user, E-STOP |
| Left window | `Model tree` (parts, length, weight, friction, motion limits, torque/alarm limits; NO gains) and `Simulation run` (replay, tool path) |
| Right window | Simulation (start/stop, reset, speed) · Program (choose, run, step, hold, stop) · Move axes (jog, AUTO/MANUAL) |
| Bottom window | `Trend` · `Tuning` · `Alarms` |
| Programming window | program library, editor, teaching, positions; docked in the app or in its own browser/desktop window |

Digital values are removed. Base font is 14px; hints 12px; never smaller than 12px. Keep contrast high (`--text` for content, `--muted` only for labels).
Numbers use `--mono`. Use sentence case, short labels, units next to values.

## Engine additions (integrator writes: collide.js, tune.js, changes in sim.js, program.js, params.js, main.js, shell.js, auth.js)
- `sim.control`: `'pid'` (single-loop PID) or `'cascade'` (industrial: position P loop → velocity PI loop → torque, with speed and model feedforward). Changed only through
  `App.Session.apply({ axes?, control?, lengths?, payload? }) -> error|null`.
- `App.Params.GROUPS` (model tree: dynamics, motion, alarms) and `App.Params.GAINS = { pid: [fields], cascade: [fields] }` (Tuning only). Field = `{k, l, u, d, hint?}`.
  pid: `kp ki kd`; cascade: `kv` (position gain 1/s), `kvp` (velocity gain N·m·s/°), `tn` (integral time ms), `vff` (speed feedforward %), `tff` (model feedforward %), `tf` (torque filter ms).
  `App.Params.validate(key, value, cfg, hw)` covers all of them. All live in `sim.cfg[k]`.
- `sim.safeRange(k) -> { lo, hi, loWhy, hiWhy }`: absolute degrees axis k can reach from its present position without collision, all other axes where they are (soft limits included; `…Why` is text such as `soft limit` or `Link 4 would hit Link 1`). About 5–20 ms: never call it per frame.
- `sim.setTarget(k, deg) -> deg` clamps to soft limits and to the collision-free range; `sim.lastLimit` is the reason text or null after the call.
- `sim.startTest(k, { kind: 'step'|'move', size, dur }) -> error|null` (kind move = normal speed/acceleration limited motion, step = raw setpoint jump). Refused with a clear text when it would leave the limits or collide. Result in event `step` and
  `sim.stepResult = { kind, axis, step, dur, ts, ys, rs, us, overshoot %, rise s|null, settle s|null, sse °, follow ° (largest following error), control }` (`ys` position, `rs` setpoint, both relative to the start in °, `us` output %); `null` when aborted.
- `sim.startTune(k) -> error|null`: moves the axis a few degrees for about 4 s and identifies its load. Event `tune` with
  `{ axis, J (kg·m² at the joint), viscous, coulomb, gravity (N·m), fit (0..1) }`, or `{ axis, error }` when it fails or is aborted. `sim.tuning` = axis or -1.
- `App.Tune.gains(J, level) -> { kp, ki, kd, kv, kvp, tn, vff, tff, tf }` for stiffness level 1 (soft) … 10 (stiff), default `App.Tune.DEFAULT` ; `App.Tune.level(cfg, J, control) -> number|null` nearest level when the gains match one, else null.
- Collision protection is always on. A motion that would collide is stopped before contact and raises alarm type `COLL`; a program path that collides is refused with its line number.
- `App.Runner.setLine(line)`: next start line (0-based source line). `runner.curLine()`.
- `App.Alarms.info(type) -> { title, cause, fix }` is written by agent C (alarms.js). Types: POSERR SAT SPEED SOFTLIM ESTOP DYN PROG COLL.

## Programs
Programs live in a library shared by all windows; a project stores a snapshot of its loaded program including the library id.

**App.Programs** (programs.js, agent A): own IndexedDB `armctrl-programs`. Record `{ id, name, robotId, robotName, src, pos, createdAt, modifiedAt }`; name `^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$`, unique per robot (case-insensitive), `pos` = `{P001: [6 numbers in °]}`, ids `^[A-Za-z0-9_.-]{1,100}$`.
`list() -> Promise<[record]>` (newest first), `get(id)`, `put(record)` (validates, throws readable Errors, sets modifiedAt), `remove(id)`, `create({name, robotId, robotName, src, pos}) -> record` (not stored), `uniqueName(base, robotId) -> Promise<name>`, `validate(o) -> error|null`,
`search(text, {robotId?, caseSensitive?, word?}) -> Promise<[{id, name, hits:[{line, text, from, to}]}]>`, `toFile(record) -> string`, `fromFile(text) -> record` (reads `armctrl-program` v1 files of ArmCtrl 0.3–1.0: `{format,version,name,robotId,robotName,src,pos}`; new id).
After `put`/`remove`, emits `App.emit('programs', {id, kind:'put'|'remove', remote:bool})` in every window (BroadcastChannel `armctrl-programs` for the others).

**Program host**: the simulator as seen by the editor. Same interface in-process and across windows:
```
host.status() -> { online, robotId, robotName, programId, state:'idle|run|hold|end|error', active:bool, line (0-based source line, -1), msg, simRunning, estop, replay }
host.call(cmd, args) -> Promise<{ ok:true, ... } | { ok:false, error }>
  load {id} · run {id, step:bool, line:number|null} (loads id when it is not loaded, starts the simulation if needed) · hold · stop
  pose -> {q:[6 °], xyz:[3 mm]} · goto {q} · check {src, pos} -> {problems:[{line, msg}]} (dry run of all motions incl. collisions)
```
`App.ProgHost` = in-process host, written by agent B in control.js. `App.Link` (link.js, agent A): `serve(host)` in the simulator window, `connect() -> host proxy` in a separate window (BroadcastChannel `armctrl-link`, request ids, 4 s timeout → `{ok:false,error}`; status pushed every 100 ms while a program is active and every 1 s otherwise; `online:false` after 3 s without one; when several simulators are open, the one that had focus last answers).

**App.Editor** (editor.js, agent A): `build(el, { host, standalone })`, `open(id)`, `focus()`. `App.Auth` (auth.js, integrator; loaded in both windows): `modal, closeModal, confirm, isEng, requireEng` with the same signatures as App.Shell's. The editor uses App.Auth, never App.Shell.

## Window structure (integrator)
`index.html`: `App.Tree.build(treeEl, runEl)`, `App.Control.build(el)`, `App.Trend.build(el)`, `App.Tuning.build(el)`, `App.Alarms.build(el)`, `App.Editor.build(el, {host: App.ProgHost, standalone: false})`.
`programming.html` + `js/programming.js` (agent A): the editor alone. `App.Shell.openWindow('left'|'right'|'bottom'|'code', tab?)`; bottom tabs `trend tuning alarms`. `App.Shell.tabVisible(window, tab)`: skip drawing while false.
`App.Shell.openProgramming(id?)` opens the docked programming window; `App.Shell.popOut()` moves it to its own window.
`App.toast(text, kind, ms)`, `App.saveText(name, textOrBlob, mime, ext) -> Promise<filename|null>`, `App.pickFiles`.
