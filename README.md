# ArmCtrl — robot arm simulator

ArmCtrl simulates and controls 6-axis robot arms in 3D: PID or industrial cascade control
at 1 kHz, rigid-body dynamics at 2 kHz, collision protection, robot programs (MOVJ, MOVL, MOVC),
auto-tuning, trends and alarms. It is plain HTML, CSS and JavaScript with no build step.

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

- **Top bar:** File (start screen), Save, Programming, View, Help, user level and E-STOP.
- **Left – Model tree:** every part of the arm from the base to the tool. Click a part (or click it
  in the 3D view) to change its length, weight, friction and limits.
- **Left – Simulation run:** replay and tool path.
- **Right – Simulation control:** start, stop, reset, speed; run a program; move the axes.
- **Bottom – Trend, Tuning, Alarms.**
- **Programming:** the program library and editor, docked in the window or in its own window.

Every window can be minimised to the edge of the screen, resized with its divider, or floated.
**View ▸ Reset window layout** restores the default.

| Key | Action |
|---|---|
| F5 / Shift+F5 | Start / stop the simulation |
| F9 | Run the robot program |
| Ctrl+S / Ctrl+Shift+S | Save / save as |
| Ctrl+N / Ctrl+O | New simulation / start screen |
| F6 / Home | Fit the robot / home view |

## Collision protection

ArmCtrl calculates the distance between the links, the base and the floor and never lets them touch.
Setpoints stop at the last free position, step tests and programs that would end in a collision are
refused with the reason, and any other motion is braked in time (alarm "Motion stopped").

## Control and tuning

| Control type | Structure |
|---|---|
| PID | one loop from the position error to the torque |
| Industrial cascade | position loop (P) → speed loop (PI) → torque, with speed and model feedforward |

Industrial robots use the cascade. **Auto-tune** moves an axis a few degrees, measures inertia,
friction and gravity load, and calculates the gains for the chosen stiffness (1 soft … 10 stiff), as
servo drives do. The step or move test shows the result next to the previous one.

## Recording and export

**Trend** records all axes at once: position, setpoint, error, speed, torque and output. **Export**
offers the axes, signals and the file type (PDF, CSV, …).

## User levels

**Operator** (default) can run simulations and programs, move axes, record, save and export.
**Engineer** can also change the robot, tune it, edit programs and import models. The engineer
password is chosen at the first login and stored salted and hashed on that computer only. It prevents
accidental changes; it is not a security barrier.

## Programming

Programs are kept in a library on the computer, so there is no need to look for files: find a program by
name or search the text of all programs. The editor marks errors while typing. **Separate window** moves
it to its own window, for example on a second monitor; it stays connected to the simulator.
The Windows installer also adds the shortcut **ArmCtrl Programming**, which opens only this window.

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

Everything stays on your computer: simulations, programs and imported models in IndexedDB, window layout and
password hash in localStorage. Clearing the site data deletes them, so use **Export** for backups.
The website and the Windows program keep separate data.

## Development

```bash
python tools/devserver.py      # local server without caching
npm install && npm start       # desktop app (needs Node.js)
npm run dist                   # build the .exe files into dist/
```

Pushing a tag such as `v1.0.0` builds the .exe files on GitHub and attaches them to a release
([workflow](.github/workflows/desktop.yml)). The module contract is in
[docs/SPEC.md](docs/SPEC.md) and [docs/SPEC-1.1.md](docs/SPEC-1.1.md).
**Help ▸ Self-test** checks dynamics, control, kinematics, programs and the project format on every built-in robot.
