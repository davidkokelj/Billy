# Architecture

```
Browser                                    Supabase, Frankfurt
school.html   js/school/*          --->    accounts, database, rules per row (supabase/migrations)
app.html      + task-store.js      --->    hand_in(), drafts
                                           function "check": same engine files, writes results
Cloudflare Worker "robodisce": serves dist-web, once a day a sign of life to the database
```

Which provider and why: `PROVIDERS.md`. Files and calls: `PLAN.md`, steps 3 and 5 and "Calls".

## Data formats

**Task** (`armctrl-task`, version 1): see `reference/task-example.json`.
- `record` holds the parts of a simulation record (`App.Projects`) that describe the cell: robot, lengths, payload, control, speed, workstation, tools.
- `start` is the program the student begins with.
- `checks` and `rules` as below.
- For a robot that is not in the library, embed `robotDef` in the same way as `.armctrl` files do. The reference does not support this yet.

**Work** (`armctrl-work`, version 1): see `reference/work-example.json`. The main program and all programs it calls. Collect them with `App.Programs.closure({ ...program, robotId })`. Without `robotId` it finds nothing.

## Automatic checks

`App.Program.simulate()` runs a program without time: it follows jumps, calls, tools and the gripper and finds collisions. `check.js` uses it and then looks at the result.

| Type | Settings | Passed when |
|---|---|---|
| `program_ends` | | It reaches END without a problem |
| `no_collision` | | The arm moved and no problem was found |
| `parts_in` | `object`, `count` | So many parts lie inside the box of the object |
| `part_at` | `part`, `p`, `tol` | The part is within `tol` mm of the point |
| `time_max` | `seconds` | Planned time is not longer |
| `uses`, `not_used` | `op`, `min` | An instruction is used, or not used |
| `lines_max` | `lines` | All programs together, without comments and empty lines |

`needs: "c3"` on a check: its points only count when check c3 is passed. Without it, an empty program would get points for being fast.

Tested on 2026-12-28 with the engine of commit e536595:
- The engine files run in Node without a browser. The "pick and place" demo ran on all four robots with the same result twice, in about 0.4 to 0.7 s each.
- Right program 10 of 10 points, empty program 0, one part missing 0 (in this task the other points count only with all parts in the bin), collision with the table 0, endless loop found.

Limits you must know:
- **Planned, not physical.** The check follows the planned path. It does not see swinging, bad PID values or parts moved by a running conveyor. It does not record weld seams either.
- Welding and tuning tasks therefore need a second kind of check: step the real `Sim` without drawing (`sim.start()`, then `sim.tick()`) and read `world.welds`, `sim.alarms` or `sim.stepResult`. Not in the beta.
- Problems are recognised by their text ("Collision: ..."). Add a field `kind` to the problems in `js/program.js` and use that instead.

## Handing in
1. Browser: `hand_in(assignment, work)`. The database checks membership, dates and attempts.
2. The browser calls the function `check` with the id. It loads work and assignment itself, runs `evaluate` and writes `results` with the engine version.
3. If that call never came (browser closed), the review of the teacher calls it again.
4. The points of the student's browser are never sent or used.

The function `check` stops a calculation after 1.2 s. `tools/build-engine.mjs` makes its engine from the same files as the website, and the version is stored with each result.

## Task mode in the simulator: already done

`reference/task-mode.patch` was made for commit e536595. It does this:

| Topic | How |
|---|---|
| Start | `app.html?task=<id>` opens the cell directly. `&review=<id>` opens it for the teacher. An id that is wrong or unknown gives an error page, never the normal library |
| Rights | `App.Auth.can('program')` in one place. In a task the program is free, robot, tools and workstation are locked. The engineer login of the normal simulator has no effect |
| Data | `App.scoped(name)` gives every task its own IndexedDB, localStorage and channel names. Tasks never mix with the normal library |
| What is handed in | Always the main program of the task (its id is kept), also when another program is loaded. Before that, every open window saves its text. If one can't, nothing is handed in and the student is told |
| Review | Starts empty every time, so an old and a new version never mix |
| Shortcuts | Ctrl+N, Ctrl+O and Ctrl+Shift+S do nothing in a task |
| Saving | Autosave after 2 seconds, and when the page is left |
| Checks | A thin tick means: fulfilled, but it counts only when the missing check is done (`needs`) |

`App.TaskStore` in `js/task.js` is the only part that talks to storage: `user, teacher, grades, home, teacherHome, load, handIn, handed, submission, returnPoints`. The demo keeps everything in this browser. For the server, replace this object and nothing else. `handIn` and `returnPoints` must throw an error when nothing was stored.

Still to do with the server:
- Put the user id into `App.scoped`, because school computers are shared.
- Set `home` to `school.html#/s/tasks` and `teacherHome` to `school.html#/t/home`. Now both go to `index.html`.
- No assistant, whatever `rules.assistant` says: RoboDisce has no AI. `tools/build-web.mjs` leaves its files and servers out of the website; ArmCtrl itself keeps it.
- `rules.editWorkstation` has no effect yet, because `workstation.html` does not know tasks.

## Database
`supabase/migrations/20270101000000_school.sql`. `tests/db.test.mjs` signs in six people with real codes in a real local Supabase and tries to cheat.

- A student sees own work, own classes and the teacher's name, not the other students.
- A teacher sees only own classes. Other teachers and the administrator see nothing of them.
- The text of a task is only given out by `open_assignment()`, a test only after `start_test()`.
- An assignment keeps a copy of the task. Later changes don't touch a running task.
- Seats, licences, roles, attempts and times are decided in functions, never in the browser.
- A wrong class code is counted: 10 tries in 10 minutes.
- `20261229000000_schools.sql`: school admin (`profiles.manages`, `lead_school()`), `school_*` functions, places for teachers, `edit_assignment`. `admin_teacher_code` and `become_teacher` stay in the database because `tests/db.test.mjs` uses them. Only the administrator can make such a code, the website neither makes nor takes one, and all old codes are switched off.
- `20261229120000_mail.sql`: triggers write e-mails into `mails`. `supabase/functions/mail` sends them over TLS (port 465). Anybody may call it, because the caller chooses nothing.
- The page of the administrator is an own Worker (`robodisce-admin`, `wrangler.admin.jsonc`, `dist-admin`). Test on the website: `SITE_URL=https://robodisce.armctrl.workers.dev ADMIN_URL=https://robodisce-admin.armctrl.workers.dev/ node tests/e2e.mjs --cloud`. When Cloudflare Access is on: `npm run serve` and `ADMIN_URL=http://127.0.0.1:8765/admin.html`.
- The administrator needs the second step: `is_admin()` is false as long as a phone is set up and its code was not typed in this session. The table `admin_log` is written by triggers; nobody can change or delete a line, the website can't even read it except through `admin_history()`.
- An address counts for the e-mail list and the administrator only when it is confirmed. From Microsoft only with the claim `xms_edov`.
- An invitation by e-mail must be accepted. A student can leave a class.
- Students read their results only through `my_work()`, which leaves out what the class turned off. Points of a test come from the teacher.
- A test can be started once per address, also after deleting the account.
- A program has at most 200 000 characters, a teacher 200 tasks, a class 200 tasks.
- Not covered: a second teacher in a class, Moodle (LTI). Somebody with two e-mail addresses can do a test twice: the teacher sees both names.

## Security checklist before the pilot
- [ ] Both test files pass, and the database tests also pass on the real project.
- [ ] No secret in the repository or the website (`git log -p` too).
- [ ] Rate limits for sign-in, class codes, hand-in and checks.
- [ ] Headers: CSP, `frame-ancestors` only for connected Moodles, HSTS, `nosniff`.
- [ ] Task and work files are validated on the server with the existing functions (`App.Cell.validate`, `App.Tools.validate`, `readWork`).
- [ ] A user with two browser windows and two accounts sees no foreign data.
- [ ] Backup made and restored once.
- [ ] Data protection: list of stored data, agreement with the school, date for deletion after the school year, server in the EU. Many students are minors. Ask a lawyer.
