# ArmCtrl 1.0 — build spec (optimized prompt)

## Goal
ArmCtrl simulates PID-controlled 6-axis robot arms. Rebuild its interface so that it feels like a
Microsoft Office program wrapped around a SolidWorks-style workspace. It ships as a web page
(GitHub Pages) and as a Windows .exe (Electron). UI language: English.

## What the user sees
1. **Start screen** (Word "backstage"; also what the `File` tab opens). Dark accent column on the left:
   Back (only when a simulation is open), Home, New simulation, Open file, Save, Save as, Export, Import model, Close.
   Main area: a large "New simulation" card and a "Recent simulations" list (thumbnail, name, robot, modified;
   open, rename, duplicate, delete).
2. **New simulation** dialog: name; robot model cards with 3D pictures (4 library robots + imported ones);
   basic options: environment (studio / workshop / dark), payload, speed limit (25/50/100 % of the joint
   limits), start with demo program or empty. Create opens the workspace.
3. **Workspace**: ribbon at the top (`File` + command tabs), full-size 3D view, and three windows around it.
   Every window can be shown, hidden, resized, and floated/docked.
   - **Left**: small tabs at the top, `Model tree` and `Simulation run`. The tree lists the arm from the base
     (top) to the last link and tool (bottom). Clicking a part highlights it in 3D and opens its properties:
     distance to the next axis, weight, and the other basics that affect the simulation.
   - **Right** (open by default): simulation control: start / stop / reset, speed, and programming.
   - **Bottom**: analysis: trend, step response, digital values, alarms and events.

Only 6-DOF arms are supported for now: anything else is refused at import with a clear message.
User levels stay: an Operator runs simulations and programs; changing the model, parameters or program text
requires Engineer (password). Never dead-end the user: a locked action calls `App.Shell.requireEng()`.

## Technical rules
- Plain JavaScript, no libraries, no build step, no ES modules. Each file is `'use strict'; (function () { ... App.X = {...}; })();`
- CSP: `script-src 'self'`: no inline scripts, no `on...=` attributes, no eval. Inline `style=` is allowed.
- Escape every user- or file-supplied string with `App.esc` before it goes into innerHTML.
- Use `App.on(event, fn)` / `App.emit(event, data)` between modules. Only call another module's documented API.
- The engine is tested. Do not modify: core, geom, robot, library, urdf, kin, sim, program, charts, viewer, params, icons.
  Read them for exact signatures instead of guessing.
- Edit only the files you own. Prefix your CSS classes and ids. Don't leave TODOs or stubs.
- Don't create files other than your own, don't run git, don't open a browser (integration tests happen later).
- Style: calm Office/SolidWorks look, light theme, dense but readable (13px Segoe UI). Use the CSS variables of
  css/app.css (`--accent --panel --panel2 --line --line2 --text --muted --ok --warn --alarm --mono` ...) and its
  base classes: `button`, `button.pri`, `button.sm`, `button.on`, `.in` (wraps `<input>` + `<span class="u">unit</span>`; `.in.bad`),
  `.seg` (joined buttons, `.on`), `.row` (label | control | hint grid), `.hint`, `.lbl`, `.msg(.err)`, `.scroll`, `table/th/td(.n numeric)`,
  `section.g > h4` (collapsible group; the shell already toggles class `cl` on header click). No emoji; icons: `App.icon(name)`.

## Shared state and events
`App.state = { rb, sim, viewer, project, sel }`; all but viewer are null while no simulation is open.
`sel`: -1 = base, 0..5 = link moved by J1..J6, 6 = tool (TCP).

| Event | Data | Meaning |
|---|---|---|
| `project` | – | a project was opened or closed, or its name / dirty flag / saved state changed |
| `robot` | – | `rb` and `sim` were (re)built: re-render everything that depends on the robot |
| `select` | sel | selection changed |
| `changed` | – | EMIT this after anything that belongs in the project file changed (marks it dirty) |
| `config` | – | axis parameters or payload were changed |
| `user` | – | user level changed |
| `live` | – | 10 Hz while a workspace is open: refresh live numbers here (write to the DOM only on change) |
| `frame` | dt | every animation frame, dt in s |
| `prog` `alarms` `log` `step` | see program.js / sim.js | engine events |

### Project record (plain JSON)
```
{ format:'armctrl-project', version:1, id, name, robotId, robotName, createdAt, modifiedAt (ISO strings),
  env:'studio'|'workshop'|'dark', payload (kg), lengths: [7 numbers|null] (mm, see App.Design), axes: [6 cfg] | null (null = defaults),
  speedPct: 25|50|100, demo: bool, program: {name, src, pos} | null (null = create on first open), thumb: dataURL|null }
```

### APIs
**App.Shell** (shell.js) `modal(title, html, buttons) -> Promise(value)`; buttons `[{label, value, pri, check: async()=>bool}]`, body
`#mBody`; `closeModal(v)`; `confirm(title, html, okLabel) -> Promise<bool>`; `isEng()`; `requireEng() -> Promise<bool>` (shows login if needed);
`select(sel)`; `showStart()`; `showWorkspace()`; `openWindow('left'|'right'|'bottom', tab?)`.

**App.Session** (main.js) `open(project) -> bool` (builds robot + sim, shows the workspace, resets dirty); `save() -> Promise<bool>`;
`saveAs() -> Promise<bool>` (asks for a name); `close() -> Promise<bool>` (asks about unsaved changes); `dirty`;
`confirmLeave() -> Promise<bool>` (offers Save / Don't save / Cancel when dirty; true immediately otherwise);
`apply({ axes?, lengths?, payload? }) -> error string | null` (the ONLY way to change parameters: validated by the caller, rebuilds
the robot when lengths change, keeps pose where possible, emits config/robot + changed);
`getDef(robotId) -> robot def | null`; `robots() -> [{id, name, source:'library'|'urdf', def}]`; `refreshRobots() -> Promise`.

**App.Projects** (projects.js) `list() -> Promise<[record]>` newest first; `get(id)`; `put(record)`; `remove(id)`;
`create({name, robotId, robotName, env, payload, speedPct, demo}) -> record` (not stored); `duplicate(id) -> Promise<record>`;
`validate(obj) -> error | null` (strict: types, finite numbers, 6 axes, position names); `toFile(record, def) -> string`
(embeds the def of imported robots; Float32Arrays as base64 `{f32:'...'}`); `fromFile(text) -> {record, def|null}` (throws Error with a user-readable message;
gives the record a new id). Uses its own IndexedDB database `armctrl-projects`.

**App.Design** (design.js) editable arm geometry. `links(def, lengths) -> [7]` base, J1..J6 links, each
`{ index 0..6, sel -1..5, name, joint (name|null), length, original (mm), editable, min, max, toward: 'J2 axis' | 'tool point' }`; the length of link i is the distance from its own joint origin
to the next joint origin (base: to J1; last link: to the TCP). `editable` is false when the original length is < 1 mm or a fixed body lies between.
Range: 50–200 % of the original. `apply(def, lengths) -> def` returns the same object when nothing differs, otherwise a new def: the link is stretched along
unit vector d from its origin to the next with A = E + (s−1)·d·dᵀ. Apply A to child joint origins, com, markers of that body, tcp point (last link), visuals' positions; normals by A⁻ᵀ (renormalised);
inertia through the second-moment matrix (Σ = ½tr(I)E − I about the com, Σ' = AΣAᵀ, I' = tr(Σ')E − Σ'); mass unchanged. `reach` grows by the sum of length changes of links 1..6. Never mutate the input def.

**App.Start** (start.js) `build(el)`, `show(page?)` page 'home'|'new', `hide()`. **App.Thumb** `robot(def) -> dataURL` cached per def id (one shared hidden Viewer).

**App.Tree** (tree.js) `build(treeEl, runEl)`. Also owns replay and trail: **App.Replay** `{ active, exit() }`.

**App.Control** (control.js) `build(el)`; `loadProgram(program|null, demo)` called by the session after `robot`; `getProgram() -> {name, src, pos}`; `runner`;
`setScale(v)` / `scale` (0.1, 0.25, 0.5, 1, 2, 5); `run() step() hold() stop() startStop() reset() check()`; `newProgram() openProgram() saveProgram()` (single-program JSON files).

**App.Params** (params.js) `GROUPS`, `FIELDS`, `KEYS`, `validate(key, value, cfg, hw) -> error|null`. **App.icon(name)** see icons.js.
