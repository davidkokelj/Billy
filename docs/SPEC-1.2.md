# ArmCtrl 1.2 – design and interfaces

Plain JavaScript, `App` namespace, ordered `<script>` tags, no build step, no libraries, CSP `default-src 'self'`.
English UI in short, plain sentences. No decoration that carries no information. Everything from 1.0/1.1 keeps working:
old simulations, old programs and old files must open unchanged, and the self-test must still pass.

**Units.** Stored data (records, UI, language): mm, degrees, kg. Runtime (robot, sim, world): m, rad. Orientation `r=[rx,ry,rz]`
means `R = Rz(rz)·Ry(ry)·Rx(rx)` = `App.M.rpy(rx,ry,rz)`. Transforms are `{R (row-major 9), t (3)}`, see `App.Tf`.

## 1. What the user gets

- **Workstation** instead of a background: objects around the robot (obstacles, tables, fixtures, conveyor, movable parts) and user
  frames. Chosen in the New simulation dialog (ready-made, own, or "Create own"), stored in the simulation, taking part in
  collision checks. Edited only in a separate window (`workstation.html`), never in the simulation view.
- **Tools**: gripper and welding torch, mounted on the flange. TOOL 0 is always the bare flange. The tool centre point (TCP) of a new
  tool is *not set*; the user has to set it (button "Set TCP to the tool tip" or six numbers). A program selects the tool with `TOOL n`.
- **Frames**: Base (robot base = world), Tool (always at the TCP), user frames UF1…UF9 placed in the workstation.
- **Move** tab in the left window next to Model tree: by joint angle, or along/around the axes of Base, Tool or a user frame.
- **Programming**: CALL and more instructions, line library panel, line suggestions, AI assistant.
- **Demo programs** that use all of this.

## 2. Data model (stored in the simulation record; all optional, old files don't have them)

```js
record.cell  = { name: 'Pick and place',              // null / missing = empty floor
  objects: [{ id:'o1', type:'box', name:'Table', size:[x,y,z], p:[x,y,z], r:[rx,ry,rz], color:'#8A949E', part:false, mass:0, speed:0 }],
  frames:  [{ n:1, name:'Table corner', p:[x,y,z], r:[rx,ry,rz] }] }
record.tools = [{ type:'gripper'|'torch', name:'Gripper', tcp:[x,y,z,rx,ry,rz], set:true }]   // TOOL 1 is tools[0]; at most 7
record.tool  = 0                                       // active tool number when the simulation opens
```
Object origin `p`: centre of the bottom face; local z up. `part:true` = movable workpiece (box and cylinder only, `mass` in kg);
otherwise fixed obstacle. `speed` [mm/s] only for conveyors (belt moves along local +x). At most 60 objects, 9 frames.
`tcp` is relative to the flange frame: origin in the middle of the flange face, **z pointing away from the robot**.
`record.env` stays in the record for compatibility but is always treated as `studio`; the environment menu disappears.

Object types: `box`, `cylinder` (size [d,d,h]), `table` (top and 4 legs), `pallet`, `bin` (open box, 4 walls and floor), `fence` (panel with posts),
`pedestal` (column with plate), `conveyor` (belt on legs), `rack` (2 shelves), `weldment` (T-joint of two plates: base plate and upright web, seam along local x),
`fixture` (plate with two clamps).

## 3. Files and owners – each file is edited by its owner only

| Owner | Files |
|---|---|
| Lead | `app.html`, `programming.html`, `js/main.js`, `js/core.js`, `js/icons.js`, `css/app.css`, `electron/*`, `tools/*`, `package.json`, `README.md`, `testdata/*`, `.claude/launch.json` |
| Engine | `js/cell.js` (new), `js/tools.js` (new), `js/world.js` (new), `js/robot.js`, `js/kin.js`, `js/collide.js`, `js/sim.js`, `js/library.js`, `js/projects.js`, `js/geom.js` |
| Language | `js/program.js`, `js/programs.js`, `js/control.js`, `css/control.css`, `js/link.js`, `js/demos.js` (new) |
| Panels | `js/jog.js` (new), `js/move.js` (new), `css/move.css` (new), `js/tree.js`, `css/tree.css`, `js/shell.js` |
| Station | `js/viewer.js`, `js/cells.js` (new), `js/workstation.js` (new), `workstation.html` (new), `css/workstation.css` (new), `js/start.js`, `css/start.css` |
| Config | `js/config.js` (new), `css/config.css` (new) |
| Warn | `js/warn.js` (new) |
| Editor | `js/editor.js`, `js/programming.js`, `js/lines.js` (new), `js/assistant.js` (new), `css/editor.css`, `css/assistant.css` (new) |

Script order: core, icons, geom, robot, library, urdf, store, kin, **cell, tools**, collide, **world**, tune, sim, **config, warn**, viewer, program, **lines**, params, design, projects, auth,
programs, **cells**, link, shell, trend, pdf, export, alarms, tuning, **jog**, tree, **move, demos**, control, **assistant**, editor, start, main.
Code may use later files only at run time (inside functions).

## 4. Interfaces

### App.Cell (js/cell.js) – pure data and shapes
```
TYPES            ordered { box:{ label, icon?, size:[..] default, min:[..], max:[..], part:boolean allowed, color } , … }
empty()          → { name:'Empty floor', objects:[], frames:[] }
validate(cell)   → error text | null            clean(cell) → copy with the known fields only
TEMPLATES        [{ id:'empty'|'pick'|'pallet'|'weld', name, description }]
template(id, rb) → cell, scaled/placed for the reach of this robot (rb from App.Robot.create)
newObject(type, cell) → object with unique id and name, default size      newFrame(cell) → next free n, or null
toT(p, r)        → {R,t} from mm/deg            fromT(T) → { p:[mm], r:[deg] } (rounded to 0.001)
pose(o)          → {R,t} of the object
visuals(o)       → [{ pos:Float32Array, nrm, color:[r,g,b], ks, sh }] in the object's local frame [m]
bounds(o)        → { mn, mx } local [m]
solids(o)        → [[ [x,y,z], … ]] convex solids as corner points, local [m] (a table = top + legs)
text(cell)       → short plain-text description of all objects and frames (for the assistant)
```
Template contents (object names are used by the demos): **pick**: table "Table" in front, parts "Part 1…3" (cubes about 40 mm), bin "Bin" at the side,
UF1 at the table corner; **pallet**: conveyor "Conveyor" with parts "Box 1…4", pallet "Pallet", UF1 at the pallet corner; **weld**: fixture/table with weldment "Workpiece",
fence behind, UF1 at the start of the seam with x along the seam. Everything a demo needs must be reachable with the tool pointing down for all four library robots.

### App.Tools (js/tools.js)
```
TYPES            { gripper:{ label:'Gripper', mass, stroke:80 }, torch:{ label:'Welding torch', mass } }
create(type)     → { type, name, tcp:[0,0,0,0,0,0], set:false }
tip(tool)        → [x,y,z,rx,ry,rz] true tool centre point (gripper: between the finger tips; torch: wire tip, neck bent so that rx/ry ≠ 0)
validate(list) → error|null        clean(list) → copy
visuals(tool)    → like Cell.visuals, in the flange frame [m], each with move: 0 | +1 | -1 (finger, shifted by move·opening/2 along x)
solids(tool)     → [{ pts, move }]    com(tool) → [x,y,z] m in the flange frame
mount(rb, tool|null) sets rb.tool and rb.tcp = { body, point, R } (point/R in the body frame)
```
`App.Robot.create` adds `rb.flange = { body, point, R }` (z outwards; correct for all library robots and imported ones) and `rb.tcp.R`. `App.Kin.tcp(rb,q).R` is the TCP orientation.
`rb.tcp` without a tool is the flange. `setDynamics(rb, massOverride, payload, loads)`; `loads=[{m, p, body}]` are extra point masses (tool, held part).

### App.World (js/world.js) – run-time state of workstation and tool
```
new World(rb, cell, tools, toolNo)
.cell .tools .toolNo .tool (object|null)
.items   [{ id, name, type, o, part, fixed, visuals, T, home, held, moving }]       T = present pose; fixed objects never move
.opening [mm] .handTarget .holding (item|null) .arc (bool) .welds [[ [x,y,z], … ], …] in m .busy (hand is moving)
.version  number that grows with every visible change (viewer redraws when it changes)
setTool(n) → error|null      refused while a part is held; error when the tool doesn't exist
hand(open) → error|null      only with a gripper; takes 0.4 s of simulation time; closing grips the part between the fingers
setArc(on) → error|null      only with a torch
update(sim)                  every control tick: fingers, held part, conveyor, falling/dropped parts, weld seam
frame(ref, q)  → {R,t}|null  ref 'BASE' | 'TOOL' | 'UF1'…; q [rad] needed for TOOL
reset()                      all parts back to their start pose, gripper open, seams removed, tool as at start
snapshot() / restore(s)      light copies for planning
```
A tool whose TCP is not set can be mounted and moved, but `hand()` and `setArc(true)` answer: `Set the TCP of tool 1 (Gripper) first.`

### App.Sim.Sim
`new Sim(rb, cfg, payload, { cell, tools, tool })` (4th argument optional). `sim.world` always exists.
`sim.setTool(n)`, `sim.setTools(list)`, `sim.setCell(cell)` → error|null; refused while running a program or jogging; they update kinematics, dynamics, collision model, and emit `App.emit('tool')`.
The tool may only be changed at standstill. While a program owns the axes the runner uses `sim.changeTool(n)` (same work, no "busy" refusal).
`sim.jog`: null or an object with `update(sim)` (called every tick right after `hook`) and `abort(reason)`; while it is set `sim.ext` is true and `sim.busy()` says the arm is moved by hand.
stop, reset, E-STOP, halt, brake and instability call `sim.jog.abort(reason)`. `reset()` also resets the world and restores the tool number the simulation was opened with.
`sim.planner(q?)` → an independent planning copy usable as first argument of `App.Program.plan`: `{ rb, n, cfg, col, world, lower, q (deg), setTool(n), hand(open) (instant), setArc(on), frame(ref) }`.
Collision text names objects: `Link 5 would hit Table`, `The gripper would hit Fence`, `The held part would hit …`.

### Collisions
`sim.col` = `App.Collide.Model(rb)`, `col.setWorld(world)`. Links 1…6, tool and held part against fixed objects, floor and robot; links also against movable parts.
Links keep `MARGIN` 8 mm to objects, the tool 2 mm (it has to work near tables). Contact between tool/held part and movable parts, and between a held part and what it stands on, is allowed
(checked with hulls shrunk by 2 mm, so real penetration is still found). The base of the robot is not checked against objects it stands on. Performance: a tick with a full workstation has to stay well below 0.5 ms on average, so
fixed objects are transformed once and far pairs are skipped by bounding volumes.

### Language (js/program.js) – old programs stay valid
```
MOVJ P001 VJ=25.00            MOVL P001 V=100.0            MOVC P001 V=100.0
IMOV X=0.0 Y=0.0 Z=50.0 V=100.0      relative straight move in the selected frame; any of X Y Z [mm] RX RY RZ [deg], at least one
TOOL 1                        select the tool and its TCP (0 = flange)
FRAME BASE | TOOL | UF1       frame of IMOV and SHIFT (BASE at program start)
SHIFT X=60.0 Y=0.0 Z=0.0      moves all following positions; adds up      SHIFT OFF
HAND OPEN | HAND CLOSE        gripper        ARCON | ARCOF   welding arc
TIMER T=0.50
SET B001 0    INC B001    DEC B001        counters B000…B099, whole numbers −32768…32767, 0 at program start
*LABEL    JUMP *LABEL    JUMP *LABEL IF B001<4        = <> < > <= >=, right side a number or a counter
CALL HOME                     runs another program of the same robot (name as in the library, spaces allowed, not case-sensitive), then goes on
RET                           back to the calling program (in the main program: end)
MSG Text                      shows a text in the program panel and the event log
NOP    END    ' comment
```
`parse(src,pos)` → `{ins,labels,errors}` (each `ins` has `line`, `op`; `CALL` has `name`). Calls may be nested 10 deep; recursion is an error found before the start. Tool, frame, shift and counters are shared by all called programs; the frame is BASE and the shift is off
at the start of the main program. `App.Programs.closure(prog)` → `{ list:[programs], missing:[{prog,line,name}], cycle:text|null }` loads everything that is called.
`Runner.setProgram(prog, subs)`; `runner.cur()` → program that is being executed now; `curLine()` refers to it; `runner.stack`; `runner.vars`.
`App.Program.simulate(planner, prog, subs, {limit})` executes a program without time (follows jumps, calls, tools, gripper) → `{ problems:[{progId,line,msg}], steps, time, end }`; async, gives the page time to breathe.

### Control and program host (js/control.js, js/link.js)
`App.Control` keeps: build, loadProgram, getProgram, runner, setScale, run, step, hold, stop, startStop, reset, range, atRest, and gives the Move tab: `moveAxis(k,deg)` → `false` or `{ v, why }`, `ensureRunning()` → error|null, `blocked(sim)` → text|'', `setManual/setMode` through sim.
The section "Move axes" leaves this window. The Program section shows which called program is running and the active tool.
Host status gets `curId` (program that contains `line`), `ids` (all programs in use, locked for editing), `tool`, `tools:[{n,name,type,set}]`, `frames:[{ref,name}]`, `cell` (name).
New host commands (also in `link.js` CMDS):
```
solve   { p:[mm], r:[deg]|null, frame:'BASE', tool:n|null, near:q|null } → { q }      joint angles for a tool position; r null = tool pointing down in base z
xyz     { q, frame, tool } → { p, r }
scene   {} → { robot, reach, text (App.Cell.text), objects, frames, tools, tool, pose:{p,r} }
cell    {} → { cell, robotId, lengths, tools, tool, q }                setCell { cell } → applied to the open simulation (engineer; refused while running)
```
`run` and `check` use the closure of the program; `check` answers `{ problems:[{progId,line,msg}] }`.

### Session (js/main.js)
`App.Session.setCell(cell)`, `setTools(tools)`, `setTool(n)` → error|null: change simulation and record, emit `cell` / `tool` / `changed`. `App.state.sim.world` is the present world. Events: `cell` (workstation replaced), `tool` (tool or TCP changed), `robot`.

### Jog (js/jog.js)
`App.Jog.start(sim, { frame, axis:0..5, dir:±1, speed })` hold-to-run → error|null, `App.Jog.end(sim)` smooth stop, `App.Jog.step(sim, { frame, axis, dir, dist })`, `App.Jog.active(sim)`, `App.Jog.why(sim)` why it stopped (limit, collision, singularity).
Path = straight line or rotation about the TCP along the chosen frame axis, IK in small steps, checked against soft limits, singularities and collisions before it is executed; stops in front of an obstacle instead of raising an alarm.

### Viewer (js/viewer.js)
`setRobot(rb)`, `setWorld(world|null)` (reads `world.items`, tool, seams; redraws on `world.version`), display option "Frames" (TCP frame and user frames as small coloured axes with name), `pickItem(x,y)` → `{kind:'body',i}|{kind:'item',id}|null`,
`setItem(id)` highlighted object. `fit/home` include robot and nearby workstation. Works also without robot parts (workstation window draws the robot as reference).

### Own workstations (js/cells.js)
IndexedDB `armctrl-cells`: `App.Cells.list/get/put/remove`, records `{ id, name, cell, modifiedAt }`; changes are announced on BroadcastChannel `armctrl-cells` → `App.emit('cells')`.
`App.Cells.edit({ mode:'new'|'own'|'sim', id?, robotId? })` opens `workstation.html` in its own window (`armctrl-workstation`); `sim` edits the workstation of the open simulation through `App.Link` (`cell`/`setCell`).

### Line library (js/lines.js)
`App.Lines.LIST` `[{ id, op, group, syntax, parts (snippet), title, text, example, common:boolean }]` – the one description of every instruction, used by the library panel, the help line, the suggestions and the assistant prompt.
`App.Lines.predict(ctx)` → ordered suggestions `[{ label, det, parts|text, why }]` from the line before, the open MOVC run, held tool, unused positions, labels and programs.

### Arm configurations (js/config.js) – one tool position, several arm postures
```
App.Config.name(rb, q)              → { id:'F-U-N', text:'Front, elbow up, wrist not flipped' }     q [rad]
App.Config.solve(rb, {p,R}, near, { lo, hi }) → [{ q [rad], id, text }] all different joint solutions of a tool pose, nearest first
App.Config.list(sim, qDeg)          → [{ q [deg], id, text, current, free:boolean, why }] for the tool pose of qDeg with the active tool; checks soft limits and collisions
App.Config.build(el)                section "Configuration" of the Move tab: list, current one marked, "Move" per entry (sim.moveTo), preview in the 3D view
App.Config.pick(list, title)        → Promise<q [deg] | null>  dialog to choose one (positions panel of the editor, both windows)
```
Host command (control.js, link.js): `configs { q, tool:n|null }` → `{ list }`. The positions panel gets "Configuration…" per position: replaces its joint angles by those of another configuration (same tool point), undo works.
Viewer: `setGhost(q|null)` [rad] draws a second, transparent robot in this pose.

### Warning colours (js/warn.js, loaded before viewer.js)
Links turn slightly transparent with a soft red gradient around the place where a joint has reached its limit or a collision was met.
```
App.Warn.GLSL                       fragment-shader text: uniforms and `vec4 warn(vec4 color, vec3 worldPos)`   (color and result = final display colour, not premultiplied)
App.Warn.uniforms(gl, u, list)      sets the uniforms for the body/item that is drawn next (list may be empty)
viewer.setWarnings(list)            [{ p:[x,y,z] world m, r: radius m, a: strength 0…1, bodies:[body index] | null, items:[id] | null }]; viewer.js includes GLSL, calls uniforms per part and draws parts with warnings blended, after the opaque ones
sim.hit                             { pair, kind:'stopped'|'refused', t, wall } last collision that stopped or refused a motion (null after reset), event `App.emit('hit')`
sim.limitHit[k]                     { side:'lo'|'hi', wall } axis was stopped or refused at its soft limit
col.where(pair, q)                  → { p:[x,y,z] middle between the closest points, a, b, d, bodies:[…], items:[…] } world [m]; q [rad]
```

## 5. Rules
- Engineer level is needed to change workstation, tools, TCP and programs (`App.Auth.requireEng()` / `isEng()`); moving and running are allowed for operators.
- Every number that comes from a file, another window or the assistant is validated before use. Text goes into HTML only through `App.esc`.
- Nothing may crash when a file of another owner isn't finished yet; test with small stubs and report missing parts.
- No `eval`, inline scripts or outside resources. The only outside addresses are `https://generativelanguage.googleapis.com` and `https://api.anthropic.com` (assistant).

## 1.3: modeling
- New object type `extrusion`: `pts` = closed outline [[x, y], …] in mm (3–24 points, lines must not cross), scaled to `size`; fixed objects only. Collision checks use convex pieces (`App.Geom.convexParts`).
- `App.Pick` (js/pick.js): faces of the objects, ray hit, snap points, `frameAt` for user frames. No state.
- Workstation window: `S.op` is the running tool (sketch → extrude, or frame), `S.giz` the arrows or rings of the selection, `S.axes` own or base axes. `viewer.edit.hover(x, y)` gets the pointer while a tool runs.
- Programming window: scroll bars for the program tabs and the text are always shown when they are needed.
