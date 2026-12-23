# ArmCtrl — robot arm simulator

ArmCtrl simulates and controls 6-axis robot arms in 3D: PID or industrial cascade control
at 1 kHz, rigid-body dynamics at 2 kHz, workstations, tools, collision protection, robot programs,
auto-tuning, trends and alarms. It is plain HTML, CSS and JavaScript with no build step.

- **Presentation:** https://davidkokelj.github.io/Billy/ (`index.html` and `site/`)
- **Online program:** https://davidkokelj.github.io/Billy/app.html
- **Windows program:** download `ArmCtrl-Setup` (installer) or `ArmCtrl-Portable` (no
  installation) from [Releases](https://github.com/davidkokelj/Billy/releases). The files are not
  signed, so Windows SmartScreen may ask for confirmation.

## Start screen

ArmCtrl opens with a start screen. The left column holds **Home, New, Open file, Save, Save as,
Export, Workstations, Import model** and **Close**; the main area shows **New simulation** and the
**recent simulations**.

**New simulation** asks for the robot, the workstation and the program to start with (a demo or an empty program).

On a phone or tablet the online program first says that ArmCtrl is made for a computer, with **Continue anyway** and **Back** (to the presentation page).

| Built-in model | Notes |
|---|---|
| FANUC LR Mate 200iD/4S | Compact industrial arm |
| Universal Robots UR5e | Collaborative arm |
| KUKA KR 6 R900 | 6 kg payload |
| ABB IRB 120 | 3 kg payload |

Geometry and masses are approximations from public data, not manufacturer models.

## Workspace

- **Top bar:** File (start screen), Save, Programming, Modeling, View, Help, user level and E-STOP.
- **Left – Model tree:** every part of the arm from the base to the tool. Click a part (or click it
  in the 3D view) to change its length, weight, friction and limits.
- **Left – Move:** move the arm by joint angle, or along and around the axes of the base, the tool or a
  user frame. **Configuration** lists the other arm postures that reach the same point.
- **Left – Simulation run:** replay and tool path.
- **Right – Simulation control:** start, stop, reset, speed; run a program.
- **Bottom – Trend, Tuning, Alarms.**
- **Programming:** the program library and editor. It opens in its own window; **Show in main window** moves it into
  the simulator, **Separate window** moves it out again.
- **Modeling:** changes the workstation of the open simulation, in its own window.

Every window can be minimised to the edge of the screen, resized with its divider, or floated.
**View ▸ Reset window layout** restores the default.

| Key | Action |
|---|---|
| F5 / Shift+F5 | Start / stop the simulation |
| F9 | Run the robot program |
| Ctrl+S / Ctrl+Shift+S | Save / save as |
| Ctrl+N / Ctrl+O | New simulation / start screen |
| F6 / Home | Fit the robot / home view |

## Workstation, tools and frames

- **Workstation:** the objects around the robot: tables, bins, fences, conveyors and movable parts. Choose a
  ready-made one or create your own in a separate window. It is saved with the
  simulation, and its objects take part in the collision checks.
- **Modeling:** **Sketch** (S) draws a rectangle, a circle or a closed outline on the floor or on a flat face and gives
  it a height. **Move** (M) and **Rotate** (R) work with arrows and rings (15° steps, Shift: 1°) or typed values.
- **Tools:** a gripper that picks up parts and a welding torch that draws the seam. Tool 0 is the bare flange.
  The tool centre point (TCP) of a new tool has to be set in the model tree before the tool can be used.
- **Frames:** Base, Tool (always at the TCP) and up to nine user frames, UF1 to UF9. **User frame** (F) places one with a
  click on a face, a corner or the centre of a circle; keep the button down to turn it in steps of 15°.

## Collision protection

ArmCtrl calculates the distance between the arm, the tool, a held part, the workstation and the floor, and stops
the arm before they touch.
Setpoints stop at the last free position, step tests and programs that would end in a collision are
refused with the reason, and any other motion is braked in time (alarm "Motion stopped").
A soft red area shows where a joint reached its limit or where parts would touch.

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
**Engineer** can also change the robot, tune it, edit programs, workstations and tools, and import models. The engineer
password is chosen at the first login and stored salted and hashed on that computer only. It prevents
accidental changes; it is not a security barrier.

## Programming

Programs are kept in a library on the computer, so there is no need to look for files: find a program by
name or search the text of all programs. The editor marks errors while typing. It opens
in its own window, for example on a second monitor, and stays connected to the simulator.
The Windows installer also adds the shortcut **ArmCtrl Programming**, which opens only this window.

| Instruction | Meaning |
|---|---|
| `MOVJ P001 VJ=25.00` | Joint move, speed in % (0.01–100) |
| `MOVL P002 V=200.0` | Straight line of the tool point, mm/s (0.1–2000) |
| `MOVC P003 V=150.0` | Circular move, 3, 5, 7 … consecutive lines |
| `TIMER T=0.50` | Wait 0.01–600 s |
| `IMOV X=0.0 Y=0.0 Z=50.0 V=100.0` | Relative straight move in the selected frame |
| `CALL HOME` / `RET` | Run another program / return to the calling program |
| `TOOL 1` | Select the tool and its TCP (0 = flange) |
| `FRAME BASE`, `TOOL`, `UF1` | Frame of IMOV and SHIFT |
| `SHIFT X=60.0` / `SHIFT OFF` | Move all following positions |
| `HAND OPEN` / `HAND CLOSE` | Gripper |
| `ARCON` / `ARCOF` | Welding arc on / off |
| `SET B001 0`, `INC B001`, `DEC B001` | Counters |
| `*LABEL`, `JUMP *LABEL IF B001<4` | Label, jump, jump with a condition |
| `MSG Text` | Show a text |
| `END`, `NOP`, `' comment` | End, no operation, comment |

MOVL and MOVC are refused with a message when the path leaves the reach or the soft limits,
passes near a singularity, or needs another arm configuration. Use MOVJ there.

**Line library** explains every instruction and inserts it. **Ctrl+Space** suggests the next line; the suggestions
can also stay on while typing.

**Assistant** is an AI helper that explains, checks and writes programs together with you. By default it uses Google Gemini,
which is free within a daily quota: create a free key in [Google AI Studio](https://aistudio.google.com/apikey) and paste it
into the panel. Google may use what you send with the free quota to improve its products, and requires an age of 18.
Claude from Anthropic can be chosen instead; it needs an Anthropic API key and is billed to that account. Your messages, the
program text and a description of the workstation are sent to the chosen service. Changes are applied only after you approve
them, unless you allow automatic changes for the chat.

## Importing a model

**Import model** reads a `.urdf` file with its STL or OBJ meshes (choose the folder). Only arms with
exactly 6 movable axes are accepted for now. The model in [testdata/testbot/](testdata/testbot/)
has 3 axes and is only used by the self-test.

## Where data is stored

Everything stays on your computer, except what you send to the assistant: simulations, programs, workstations and
imported models are in IndexedDB, window layout and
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
[docs/SPEC.md](docs/SPEC.md), [docs/SPEC-1.1.md](docs/SPEC-1.1.md) and [docs/SPEC-1.2.md](docs/SPEC-1.2.md).
**Help ▸ Self-test** checks dynamics, control, kinematics, programs and the project format on every built-in robot.
