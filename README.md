# ArmCtrl — robot arm simulator

ArmCtrl simulates and controls 6-axis robot arms in 3D: PID position control at 1 kHz, full
rigid-body dynamics (Newton–Euler, 2 kHz), robot programs (MOVJ, MOVL, MOVC), step tests,
trends and alarms. It is plain HTML, CSS and JavaScript with no build step.

- **Online:** https://davidkokelj.github.io/Billy/
- **Windows program:** download `ArmCtrl-Setup` (installer) or `ArmCtrl-Portable` (no
  installation) from [Releases](https://github.com/davidkokelj/Billy/releases). The files are not
  signed, so Windows SmartScreen may ask for confirmation.

## Start screen

ArmCtrl opens with a start screen. The left column holds **Home, New, Open file, Save, Save as,
Export, Import model** and **Close**; the main area shows **New simulation** and the
**recent simulations**.

**New simulation** asks for the robot model and a few basic options, then creates the simulation.

| Built-in model | Notes |
|---|---|
| FANUC LR Mate 200iD/4S | Compact industrial arm |
| Universal Robots UR5e | Collaborative arm |
| KUKA KR 6 R900 | 6 kg payload |
| ABB IRB 120 | 3 kg payload |

Geometry and masses are approximations from public data, not manufacturer models.

## Workspace

- **Top:** the File button (back to the start screen) and the ribbon: Simulation, View, Analysis, Tools, Help.
- **Left – Model tree:** every part of the arm, from the base at the top to the tool at the
  bottom. Click a part (or click it in the 3D view) to change the distance between axes, its
  weight, friction, limits and PID gains. The green check applies, the red cross discards.
- **Left – Simulation run:** live state, axes and setpoints, results, replay and tool path.
- **Right – Simulation control:** start, stop, reset, speed, the robot program, teaching and jogging.
- **Bottom – Analysis:** trend, step response, digital values, alarms and events.

Every window can be hidden, resized with its divider, or floated. **View ▸ Reset layout** restores the default.

| Key | Action |
|---|---|
| F5 / Shift+F5 | Start / stop the simulation |
| F9 | Run the robot program |
| Ctrl+S / Ctrl+Shift+S | Save / save as |
| Ctrl+N / Ctrl+O | New simulation / start screen |
| F6 / Home | Fit the robot / home view |

## User levels

**Operator** (default) can run simulations and programs, change setpoints and modes, jog, save
and export. **Engineer** can also change the robot, its parameters and the program, run step
tests and import models. The engineer password is chosen at the first login and stored salted and
hashed on that computer only. It prevents accidental changes; it is not a security barrier.

## Robot programs

| Instruction | Meaning |
|---|---|
| `MOVJ P001 VJ=25.00` | Joint move, speed in % (0.01–100) |
| `MOVL P002 V=200.0` | Straight line of the tool point, mm/s (0.1–2000) |
| `MOVC P003 V=150.0` | Circular move, 3, 5, 7 … consecutive lines |
| `TIMER T=0.50` | Wait 0.01–600 s |
| `*LABEL`, `JUMP *LABEL` | Label and jump |
| `END`, `NOP`, `' comment` | End, no operation, comment |

MOVL and MOVC are refused with a message when the path leaves the reach or the soft limits,
passes near a singularity, or needs another arm configuration. Use MOVJ there.

## Importing a model

**Import model** reads a `.urdf` file with its STL or OBJ meshes (choose the folder). Only arms with
exactly 6 movable axes are accepted for now. The model in [testdata/testbot/](testdata/testbot/)
has 3 axes and is only used by the self-test.

## Where data is stored

Everything stays on your computer: simulations and imported models in IndexedDB, window layout and
password hash in localStorage. Clearing the site data deletes them, so use **Export** for backups.
The website and the Windows program keep separate data.

## Development

```bash
python tools/devserver.py      # local server without caching
npm install && npm start       # desktop app (needs Node.js)
npm run dist                   # build the .exe files into dist/
```

Pushing a tag such as `v1.0.0` builds the .exe files on GitHub and attaches them to a release
([workflow](.github/workflows/desktop.yml)). The module contract is in [docs/SPEC.md](docs/SPEC.md).
**Tools ▸ Self-test** checks dynamics, control, kinematics, programs and the project format on every built-in robot.
