# ArmCtrl — Robot Arm PID Controller

ArmCtrl is a browser-based simulator for tuning joint PID controllers on 6-axis robot arms.
It runs a rigid-body dynamics model (Newton–Euler, 2 kHz physics, 1 kHz control) and shows
the arm in 3D, with live trends, step-response analysis, alarms and an event log. Robot jobs
can be taught and run with teach-pendant style instructions (MOVJ, MOVL, MOVC, TIMER, JUMP),
and recorded motion can be replayed.

There is nothing to install and no build step: it is plain HTML, CSS and JavaScript, and it
runs fully offline in your browser.

## Getting started

**Online:** open `https://davidkokelj.github.io/Billy/`.

**Locally:** serve the folder with any static web server and open it in a modern browser
(Chrome, Edge, Firefox or Safari):

```bash
git clone https://github.com/davidkokelj/Billy.git
cd Billy
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` directly from disk may work too, but some browsers restrict storage and
file access for `file://` pages, so a local server is recommended.

## Built-in robots

Pick a robot from the **Robot** list in the toolbar (or **Robot ▸ Select robot**):

| Robot | Axes | Notes |
|---|---|---|
| FANUC LR Mate 200iD/4S | 6 | Compact industrial arm |
| Universal Robots UR5e | 6 | Collaborative arm |
| KUKA KR 6 R900 | 6 | 901 mm reach, 6 kg payload |
| ABB IRB 120 | 6 | 580 mm reach, 3 kg payload |

Geometry and mass properties are approximations based on public data, not manufacturer
models. You can also import your own robot (see [Importing a robot](#importing-a-robot-urdf)).

## User levels

| Level | What you can do |
|---|---|
| **Operator** (default) | Start / stop / reset the simulation, E-STOP, change setpoints and AUTO/MANUAL mode, view trends and data, acknowledge alarms, export CSV, save presets; run, step, hold and stop jobs, change the override, jog, save jobs |
| **Engineer** | Everything above, plus edit parameters, run step tests, load presets, set payload, copy PID gains, import/remove robots, clear the event log; edit, teach, open and create jobs |

Click **Engineer login…** in the toolbar. The first time, you are asked to choose an engineer password
(at least 4 characters). It is stored (salted and hashed) in this browser only. Use
**Tools ▸ Change engineer password…** to change it, and click the button again (**Log out**) to log out.

> The password is a convenience lock against accidental edits, not real security: anyone
> with access to the browser can clear its site data.

## Window layout

The window works like a desktop engineering program:

- **Menu bar** — File, View, Simulation, Robot, Program, Animation, Tools and Help drop-down menus.
- **Toolbar** (always visible) — START / STOP / RESET, simulation state, robot, simulation
  speed, job run / hold / stop with the job state, alarm indicator, user level and E-STOP.
- **3D view** in the middle, with **docks** on the right and at the bottom.

Every tool is a **panel**: Axis parameters, Program, Animation, Robot & payload, Trend, Step
response, Digital values, Alarms & events. Panels are either docked as tabs or float in their
own window:

- A panel opened from a menu appears in a **floating window**. Drag it by its title bar, resize
  it at the lower right corner, and press the **pin** button (or double-click the title) to pin it
  into the control panel — or drop it onto a dock.
- Drag a docked tab out of its dock (or press its float button) to make it float again.
- Drag the splitters to resize the docks. **View ▸ Reset window layout** restores the default.
- The layout is remembered on this computer.

## Basic workflow

1. **Select a robot** and press **▶ START**.
2. **Select an axis** — pick it in the **Axis** drop-down of the *Axis parameters* panel, or click a link of the robot in the 3D view.
3. **Move it** — enter a setpoint (or drag the slider). The axis follows a speed- and
   acceleration-limited motion profile. In **MANUAL** mode you set the drive output (%) directly.
4. **Watch the result** in the **Trend** panel: setpoint (SP), actual position (PV) and controller output (OUT).
5. **Tune** (engineer) — edit values in the parameter panel, then press **Apply**
   (or **Revert** to discard). Invalid values are highlighted and Apply stays disabled
   until they are fixed. **Defaults** loads the computed default values for the axis.
6. **Measure** with a step test (engineer) and iterate.

Settings are saved automatically per robot in your browser and restored next time.

### Toolbar and shortcuts

| Control | Action |
|---|---|
| ▶ START (**F5**) | Run the simulation |
| ■ STOP (**Shift+F5**) | Pause the simulation; drives hold position when restarted |
| ⟲ RESET | Return to the home position and clear recorded data |
| Sim speed | Time scale 0.1× … 5× (1× = real time) |
| Job ▶ ⏸ ■ (**Ctrl+R** runs) | Run, hold and stop the current job |
| Alarm indicator | Shows unacknowledged alarms; click to open *Alarms & events* |
| E-STOP | Emergency stop: brakes engaged, drives off. Click **RELEASE E-STOP** to release, then START again |

**File ▸ Load / Save parameter preset…** loads or saves all axis parameters as a JSON file.
**Ctrl+O / Ctrl+S** open and save jobs.

### Axis parameters (engineer)

| Group | Parameters |
|---|---|
| Motion profile | Max speed (°/s, up to the joint limit), max acceleration (°/s²) |
| PID controller | Kp, Ki, Kd (torque per degree of error) |
| Dynamics | Link mass, motor inertia, viscous and Coulomb friction, constant disturbance torque |
| Limits & alarms | Soft limits, torque limit (= 100 % output), position-error alarm, speed warning (% of joint limit) |

Default gains are computed for each robot at its rated payload, so they give a stable,
slightly underdamped response out of the box. If the simulation becomes unstable (usually
from very high gains), it stops and raises an alarm — reduce the gains and press START again.

Click a group title to collapse or expand it. **Copy PID gains** copies the gains of the
current axis into the draft of another axis. In the **Robot & payload** panel (Robot menu) you
set a **payload** at the tool point (TCP) to see how load changes the response.

## Programs (jobs)

The **Program** panel (Program ▸ Program editor…) is a small teach pendant. A job is a list of
instructions; positions **P001 … P999** are taught joint positions stored with the job.

| Instruction | Meaning |
|---|---|
| `MOVJ P001 VJ=25.00` | Joint move; VJ = speed in % of the axis maximum speeds (0.01–100) |
| `MOVL P002 V=200.0` | Straight-line move of the tool point; V in mm/s (0.1–2000) |
| `MOVC P003 V=150.0` | Circular move: 3, 5, 7 … consecutive MOVC lines — the first is approached in a straight line, then each (middle, end) pair is one arc |
| `TIMER T=0.50` | Wait 0.01–600 s |
| `*LABEL`, `JUMP *LABEL` | Label and jump |
| `END`, `NOP`, `' comment` | End of job, no operation, comment |

**Teaching (engineer):** jog the robot (Jog section, or setpoints), choose the interpolation and
speed, place the cursor and press **Teach + insert** — the present position is stored as the
next free P### and a motion line is inserted below the cursor. **Touch-up** overwrites the
position used on the cursor line. **Check** verifies syntax and plans every motion.

**Running:** the simulation must be started and all axes in AUTO. **Run** executes from the
current line, **Step** executes one instruction, **Hold** decelerates smoothly and pauses
(Run resumes), **Stop** ends the job, **Line 1** resets the program pointer. **Override**
(1–100 %) scales the speed of every motion; *Continuous* repeats the job.

MOVL and MOVC are rejected with a clear message when the path leaves the reach or the soft
limits, passes near a singularity, or ends in a different arm configuration than the taught
position — use MOVJ there. Switching an axis to MANUAL, E-STOP or RESET stops a running job.
Robots with fewer than 6 axes follow MOVL/MOVC with the tool position only.

Jobs are saved automatically per robot; **Save job…** writes a JSON file
(`format: "armctrl-program"`, `version: 1`). A new robot starts with a demo job.

## Animation

The **Animation** panel sets the simulation time scale, shows the **TCP trail** (path of the
tool point, 5 s – 2 min), turns on a slow **turntable** camera and **replays** recorded motion:
stop the simulation, press **Replay mode**, then play, pause or drag the time slider (the view
shows *REPLAY*). Pressing START leaves replay mode.

## Analysis panels

- **Trend** — live SP / PV / OUT for the selected axis over a 10, 20 or 60 s window.
  **Freeze** pauses the chart; **Export CSV…** saves all recorded samples (100 Hz).
- **Step response** (Tools menu; engineer, simulation running) — applies a step of the chosen size to the
  selected axis from its current position and reports **overshoot**, **rise time (10–90 %)**,
  **settling time (2 %)** and **steady-state error**.
- **Digital values** — a table of target, SP, PV, error, speed, torque, output and status for all axes.
- **Alarms & events** — active alarms with acknowledge buttons, plus an exportable event log.

### Alarms

| Alarm | Severity | Raised when |
|---|---|---|
| Position error | Alarm | Following error exceeds the configured limit (AUTO mode) |
| Output saturated | Alarm | Drive output stays at 100 % (torque limit reached) |
| Speed | Warning | Joint speed exceeds the configured % of its speed limit |
| Soft limit | Alarm | Position leaves the soft limits |
| E-STOP | Alarm | Emergency stop is active |
| Dynamics / unstable | Alarm | The simulation diverged; it is stopped automatically |
| Program | Alarm | A job stopped with an error (unreachable path, MANUAL axis, …); stays listed until acknowledged |

Alarms clear automatically when the condition goes away; acknowledged and cleared alarms are
removed from the list.

## 3D view controls

| Action | Mouse / key |
|---|---|
| Select axis | Click a robot link (Select tool) |
| Orbit | Orbit tool + left drag, or Shift + middle drag, or click the view cube |
| Pan | Pan tool + left drag, or middle drag |
| Zoom | Mouse wheel, or Zoom tool + left drag |
| Fit robot in view | **F6** or double-click middle mouse |
| Home view | **Home** |

The display menu (▾) in the view toolbar has further display options.

## Importing a robot (URDF)

As engineer, choose **File ▸ Import robot (URDF)…** and select either the robot's folder or its files. The
import needs:

- one **`.urdf`** file, and
- its **STL** (binary or ASCII) or **OBJ** meshes, sub-folders included.

`package://` mesh paths are resolved against the selected files. After reading the files,
an import report shows what was found; click **Add and load** to use the robot. Imported
robots are stored in the browser (IndexedDB) and appear under *Imported* in the robot list.
**Robot ▸ Model details…** shows model details; **Remove imported robot** deletes an imported robot and its saved settings.

A small example robot is included in [testdata/testbot/](testdata/testbot/) — import that
folder to try the feature.

## Presets

**File ▸ Save parameter preset…** writes a JSON file (`format: "armctrl-preset"`, `version: 1`) containing the
robot id, payload and all axis parameters. **Load parameter preset…** (engineer) validates the file
before applying it; if it belongs to a different robot that is available, you are asked
whether to switch.

## Where data is stored

Everything stays in your browser — nothing is sent to a server:

- **localStorage** (`armctrl.*` keys): per-robot settings and jobs, last robot, window layout, engineer password hash.
- **IndexedDB** (`armctrl` database): imported robots.

Clearing the site data in your browser resets ArmCtrl completely, including the password.

## Project structure

```
index.html          App layout and panels
css/app.css         Styles
js/core.js          Helpers, math, events, version
js/geom.js          Mesh generation and mass properties
js/robot.js         Kinematics and dynamics (RNEA, mass matrix)
js/library.js       Built-in robot models
js/urdf.js          URDF / STL / OBJ import
js/store.js         localStorage and IndexedDB persistence
js/sim.js           Controllers, motion profiles, simulation, alarms, recorder, step test
js/viewer.js        3D WebGL viewer
js/charts.js        Trend and step-response charts
js/kin.js           Forward / inverse kinematics (damped least squares), circle geometry
js/program.js       Job language parser, trajectory planner (MOVJ/MOVL/MOVC) and runner
js/panels.js        Dockable / floating panel manager
js/menu.js          Menu bar with drop-down menus
js/ui.js            Parameter panel, tables, robots, presets, user levels
js/progpanel.js     Program panel (editor, teaching, run controls)
js/anim.js          Animation panel (time scale, replay, TCP trail)
js/shell.js         Panel registration, menu definitions, shortcuts
js/main.js          Start-up and main loop
electron/main.js    Desktop application shell (Electron)
tools/devserver.py  Local development server (no caching)
testdata/           Self-test and example URDF robot
```

## Self-test (developers)

[testdata/selftest.js](testdata/selftest.js) checks the dynamics, controllers, alarms, import,
presets, inverse kinematics, MOVL/MOVC path accuracy and job execution on every library robot.
Run it with **Help ▸ Run self-test** (the app must be served over HTTP or run as the desktop app),
or from the developer console with `await App.runSelfTest()`, which returns `{ passed, failed, results }`.

## Desktop application (Windows)

The repository is prepared for a desktop build with [Electron](https://www.electronjs.org/):
[electron/main.js](electron/main.js) serves the app from a private `app://` scheme so storage
and the security policy work as on the web. With [Node.js](https://nodejs.org/) (LTS) installed:

```bash
npm install        # once: downloads Electron and electron-builder
npm start          # run the desktop app
npm run dist       # build the installer and a portable .exe into dist/
```

The desktop app keeps its own settings, jobs and password, separate from the browser.
