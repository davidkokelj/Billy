# ArmCtrl — Robot Arm PID Controller

ArmCtrl is a browser-based simulator for tuning joint PID controllers on 6-axis robot arms.
It runs a rigid-body dynamics model (Newton–Euler, 2 kHz physics, 1 kHz control) and shows
the arm in 3D, with live trends, step-response analysis, alarms and an event log.

There is nothing to install and no build step: it is plain HTML, CSS and JavaScript, and it
runs fully offline in your browser.

## Getting started

**Online:** if GitHub Pages is enabled for this repository, open
`https://davidkokelj.github.io/Billy/`.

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

Pick a robot from the **Robot** list above the 3D view:

| Robot | Axes | Notes |
|---|---|---|
| FANUC LR Mate 200iD/4S | 6 | Compact industrial arm |
| Universal Robots UR5e | 6 | Collaborative arm |
| KUKA KR 6 R900 | 6 | 901 mm reach, 6 kg payload |

Geometry and mass properties are approximations based on public data, not manufacturer
models. You can also import your own robot (see [Importing a robot](#importing-a-robot-urdf)).

## User levels

| Level | What you can do |
|---|---|
| **Operator** (default) | Start / stop / reset the simulation, E-STOP, change setpoints and AUTO/MANUAL mode, view trends and data, acknowledge alarms, export CSV, save presets |
| **Engineer** | Everything above, plus edit parameters, run step tests, load presets, set payload, copy PID gains, import/remove robots, clear the event log |

Click **Engineer login…**. The first time, you are asked to choose an engineer password
(at least 4 characters). It is stored (salted and hashed) in this browser only. Use
**Password…** to change it, and click the login button again to log out.

> The password is a convenience lock against accidental edits, not real security: anyone
> with access to the browser can clear its site data.

## Basic workflow

1. **Select a robot** and press **▶ START**.
2. **Select an axis** — click it in the axis list on the right, or click a link of the robot in the 3D view.
3. **Move it** — enter a setpoint (or drag the slider). The axis follows a speed- and
   acceleration-limited motion profile. In **MANUAL** mode you set the drive output (%) directly.
4. **Watch the result** in the **Trend** tab: setpoint (SP), actual position (PV) and controller output (OUT).
5. **Tune** (engineer) — edit values in the parameter panel, then press **Apply**
   (or **Revert** to discard). Invalid values are highlighted and Apply stays disabled
   until they are fixed. **Defaults** loads the computed default values for the axis.
6. **Measure** with a step test (engineer) and iterate.

Settings are saved automatically per robot in your browser and restored next time.

### Header controls

| Button | Action |
|---|---|
| ▶ START | Run the simulation |
| ■ STOP | Pause the simulation; drives hold position when restarted |
| ⟲ RESET | Return to the home position and clear recorded data |
| E-STOP | Emergency stop: brakes engaged, drives off. Click **RELEASE E-STOP** to release, then START again |
| Load / Save preset… | Load or save all axis parameters as a JSON file |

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

**Model tools:** set a **payload** at the tool point (TCP) to see how load changes the
response, and **copy** the PID gains of the current axis into another axis's draft.

## Tabs

- **Trend** — live SP / PV / OUT for the selected axis over a 10, 20 or 60 s window.
  **Freeze** pauses the chart; **Export CSV…** saves all recorded samples (100 Hz).
- **Step response** (engineer, simulation running) — applies a step of the chosen size to the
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

As engineer, click **Import…** and select either the robot's folder or its files. The
import needs:

- one **`.urdf`** file, and
- its **STL** (binary or ASCII) or **OBJ** meshes, sub-folders included.

`package://` mesh paths are resolved against the selected files. After reading the files,
an import report shows what was found; click **Add and load** to use the robot. Imported
robots are stored in the browser (IndexedDB) and appear under *Imported* in the robot list.
**Info** shows model details; **Remove** deletes an imported robot and its saved settings.

A small example robot is included in [testdata/testbot/](testdata/testbot/) — import that
folder to try the feature.

## Presets

**Save preset…** writes a JSON file (`format: "armctrl-preset"`, `version: 1`) containing the
robot id, payload and all axis parameters. **Load preset…** (engineer) validates the file
before applying it; if it belongs to a different robot that is available, you are asked
whether to switch.

## Where data is stored

Everything stays in your browser — nothing is sent to a server:

- **localStorage** (`armctrl.*` keys): per-robot settings, last robot, engineer password hash.
- **IndexedDB** (`armctrl` database): imported robots.

Clearing the site data in your browser resets ArmCtrl completely, including the password.

## Project structure

```
index.html          App layout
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
js/ui.js            User interface
js/main.js          Start-up and main loop
testdata/           Self-test and example URDF robot
```

## Self-test (developers)

[testdata/selftest.js](testdata/selftest.js) checks the dynamics, controllers, alarms, import
and presets. With the app served over HTTP (the test fetches the example robot from
`testdata/`), paste the file's contents into the browser's developer
console and run:

```js
await App.runSelfTest()
```

It returns `{ passed, failed, results }`.
