# Build plan

For Claude Code. Work through steps 0 to 12 in order. Do not ask David anything. Everything he has to do was done before the start (`START-HERE.md`).

## How to work
- Keep `docs/school/PROGRESS.md`: one line per step (`todo`, `doing`, `done`, `blocked-by-David: reason`), then "Decisions", then "Open for David". Update it at the end of each step and commit. After a compaction or a restart read it first.
- One commit per step or smaller. Push the branch `school` after each step.
- **Done** means: the "Done when" line was really run and seen, not assumed.
- A step fails twice in the same way: read the error completely, look into the documentation of the tool, try another way. Never weaken a test, a database rule or a permission to get further.
- Something is blocked (a missing key, an outage): note it, do everything that does not depend on it, come back at the end.
- Long commands run in the background. Use the pictures in `docs/school/img` before inventing anything.
- Files that are finished and tested. Use them, do not rewrite them: `supabase/`, `tools/`, `server/`, `vendor/`, `tests/db.test.mjs`, `tests/static.test.mjs`, `tests/tasks.test.mjs`, `docs/school/reference/`. `tools/verify.mjs`, `tests/static.test.mjs`, `tests/tasks.test.mjs` and `tests/db.test.mjs` are locked: if one is wrong, write the proof into PROGRESS.md and go on. In the others fix the smallest thing and note why.
- Database changes go into a **new** file `supabase/migrations/<UTC date and time, 14 digits>_<name>.sql`, written by hand (`supabase migration new` waits for input). Then `npx supabase migration up` for the test database. Give every direct `supabase` command `</dev/null` (PowerShell: `$null |` in front).

## Defaults for open questions
| Question | Default |
|---|---|
| Name | RoboDisce |
| First language | The browser's: Slovenian for `sl`, otherwise English. Can be changed in the profile |
| Session | Ends when the browser closes (school computers are shared). Switch "Stay signed in" in the profile, off at the start |
| Name of a student | From Google or Microsoft, otherwise the part before the @. Can be changed in the profile |
| Photos | Off until the teacher turns them on |
| Logo | `docs/school/logos/robodisce-*.svg`, rules in `DESIGN.md` |
| Attempts | 3. Handing in late is allowed and marked "Late" |
| Teachers | Only with a teacher code from the administrator |
| Robot names | As they are now |
| Assistant in tasks | None, RoboDisce has no AI |
| ArnesAAI, Moodle, Teams, Google Classroom | Not in the beta. "Other classrooms" shows only **Copy link**, no dead buttons |

---

## Step 0: start
`git status` must show only the files of this package. `git switch -c school`. Write PROGRESS.md. Check `node --version` (22 or newer), and whether Docker answers (`docker info`).
**Done when:** the package is committed on the branch and `git check-ignore .env.setup` prints the name.

## Step 1: task mode
```bash
git apply --3way --whitespace=nowarn docs/school/reference/task-mode.patch
npm install
npx playwright install chromium
npm run engine
```
**Done when:** `node docs/school/reference/check.test.js` passes, `app.html?task=three-parts` works in a browser (`npm run serve`), `app.html` alone is unchanged, and the self-test passes 179 of 179 (load `testdata/selftest.js`, then `App.runSelfTest()`).

## Step 2: server
1. Docker answers: `npm run db`, then `npm run test:db`. No Docker: push the branch and read the result of the action "School" (`https://api.github.com/repos/davidkokelj/Billy/actions/runs?branch=school`).
2. `npm run setup`. Exit code 2 means a key is missing: note it as blocked-by-David and go on with the test database. `school.html` does not exist yet, that is fine.

**Done when:** the database test passed, and setup printed four times `ok` (or the missing key is noted).

## Step 3: frame, sign-in, joining
Files, all plain scripts in the `App` namespace:

| File | Content |
|---|---|
| `school.html` | One page. CSP: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'`. Tags in order: `vendor/supabase-2.121.0.js`, `js/school/config.js`, `js/check.js` is not needed here, then the files below |
| `css/school.css`, `fonts/` | From `docs/school/screens` (styles, `fonts.css`, `fonts/`). Classes instead of the inline styles |
| `js/school/i18n.js` | `App.SchoolTexts = { en: {…}, sl: {…} }`, `App.t(key, values)`. Slovenian for students: "ti". Errors from the database are English: a table maps them to texts |
| `js/school/client.js` | `App.schoolClient()` makes the Supabase client, always with the same options, and knows "Stay signed in" (sessionStorage or localStorage). `app.html` uses the same file |
| `js/school/store.js` | All calls. No other file of the classroom talks to the server. See "Calls" |
| `js/school/ui.js` | Side menu, block, button, switch, dialog, table, picture of a task. User text only through `textContent` or an escape function |
| `js/school/main.js` | Router and start |
| `js/school/view-*.js` | `view-sign-in.js`, `view-join.js`, `view-s-*.js` student, `view-t-*.js` teacher, `view-a-*.js` administrator |
| `img/school/` | Copies of `pick-loop.webp`, `pick.jpg`, logos |

`i18n.js` touches no browser object while it loads; the language is found in `main.js`. Files `view-s-`, `view-t-`, `view-a-` contain no address of another role, not even in a comment after code. The menu entry "Teacher" of the administrator is in `ui.js`. Never `box-shadow`, use `outline` or `border`.

Start of the page: keep `?join=CODE` in `sessionStorage` and remove it from the address. No session: sign-in. Session: `start_session()`, which makes the account, sets the administrator role and returns `classes` and `invites`. Then use the kept code. Then show open invitations (`answer_invite`). No class, no invitation and role student: join screen. Otherwise home of the role.

**Role of a person in a class** comes from `classes[].role`. Teachers land on `#/t/home`, students on `#/s/home`, the administrator on `#/a/licences` with one extra entry "Teacher" in the menu only when this account teaches a class. The router compares the area with the role before it draws. Wrong area: go to the own home, without a message.

The join screen has one field. A code that starts with `T-` goes to `become_teacher`, everything else to `join_class`. A new teacher then sees one field "Name of the class" and **Create**.

**Done when:** in a browser: code by e-mail, invite link before sign-in, wrong code, teacher code, reload, sign out. In the test database the mail is at http://127.0.0.1:54324.

## Step 4: student
Home, Tasks, Profile as in the pictures, with real data. One call: `my_work(class)`. State of a task:

| State | When (newest submission `s`, its grade `g`) |
|---|---|
| Not started | no draft, no `s` |
| Started | draft, no `s` |
| Waiting | `s`, no `g` |
| Points | `s`, `g`, `g.redo` false |
| Change needed | `g.redo` true. Back in To do, at the top, with the message |

Points are the sum over returned tasks, "of" is the sum of their `max_points`. Average grade over tasks with a grade. Pictures of tasks: draw them once with the simulator and store them as `tasks/<slug>.jpg`. A teacher's own task takes the picture of its robot cell.
**Edit** changes `set_hidden`. A block that the class turned off is not there at all.
**Done when:** all states look right with test data, and home fills 1920 pixels with all blocks, with two blocks and without tasks.

## Step 5: the real ArmCtrl with the server
`js/school/task-store.js`, in `app.html` directly before `js/task.js`. It does something only when `App.taskId` is a UUID. Then it sets `App.TaskStore` and at the first call loads `vendor/supabase-2.121.0.js`, `config.js` and `client.js` as script elements, so the normal simulator loads nothing more. Add `connect-src` nowhere by hand: `serve.mjs` and `build-web.mjs` add the address.

| Function | Does |
|---|---|
| `load()` | `open_assignment(id)`. Sets `user.name`, `teacher`, `grades` (`show_grades` of the class). Returns the `definition`; for a test also `endsAt` (from `ends_at`). In a preview (`App.preview`): the `definition` from `tasks` |
| `draft()`, `saveDraft(work)` | Table `drafts`. `savedAt = new Date(saved_at).toISOString()`; send `saved_at: new Date().toISOString()` when saving (upsert) |
| `handed()` | Newest own submission or null |
| `handIn(work)` | `hand_in`, then `check` (below) without waiting for it. An error of the check is no error of handing in |
| `submission(id)` | `{ student, work }` for the review. Also calls `check` when there is no result yet |
| `returnPoints(id, r)` | `return_points` with `p, g, msg, ask_changes` |
| `home`, `teacherHome` | `school.html#/s/tasks`, `school.html#/t/home` |

`check`: `functions.invoke('check', { body: { submission } })`. On an error try again up to 5 times, each time after a random 1 to 8 seconds. The same waiting for every answer 429.

Open tasks and reviews in the **same tab**: a new tab has no session. Links: `app.html?task=<assignment>&u=<first 8 characters of the user id>`, for the review also `&review=<submission>`. If the signed-in user does not match `u`, show the error page of task mode. No session: go to `school.html`.

**Tests** (`kind = 'test'`): before opening, a dialog "The test takes 45 minutes. The time starts now." and `start_test`. In the simulator: remaining time in the top bar, no Check button, and at the end the program is handed in by itself, once, without a question. Try it with a short time by changing `endsAt` in the browser.
**Done when:** work started in one browser goes on in a second one, two students at one computer see nothing of each other, and `app.html` without a task makes no request to the server.

## Step 6: teacher
Home, Students, New task, Settings, Profile as in the pictures, and the review in ArmCtrl.
- New task: choose a ready-made task as the start (picture, text, checks). Changing text or points saves an own copy in `tasks`, then `assign`. A test always gets an own copy, the database refuses it otherwise. **Open in ArmCtrl** opens `app.html?preview=<slug>` for an unchanged ready-made task, otherwise `app.html?preview=<id of the own copy>`.
- `class_blocked(class)` gives the text when the licence is too small or over. Show it at the top of Home and Settings.
- **Download points:** CSV, UTF-8 with BOM, semicolons. A cell that starts with `= + - @` gets an apostrophe in front.
- More than one class: the title becomes a menu.
- Remove a student, replace the code, archive, open again, delete an archived class (`delete_class`): each with one question.

**Done when:** the round of `PLATFORM.md` works between two browsers.

## Step 7: administrator
`#/a/licences` as in `screens/AdminLicences.html`: `admin_overview`, `admin_save_school`, `admin_save_licence`, `admin_teacher_code`, `admin_remove_teacher`. State: Active, Ended, Off, "Starts 1 Sep". Edit fills the form on the right, with the switch "Active". The teacher code is shown once in a dialog with **Copy**; it is valid for 30 days and one person.
**Done when:** a licence with 1 seat lets one student in and refuses the second with a clear text.

## Step 8: own data
Profile: photo (made 256 × 256 JPEG in the browser with a canvas, under 60 kB, this also removes the place where it was taken), name, language, "Stay signed in", connect Google when it is configured, **Download my data** (`export_me`, JSON file), **Delete my account** (`delete_me`, the person types DELETE or IZBRIŠI). Sign-out removes this person's work from the browser: databases with `-u-<first 8>` in the name (`indexedDB.databases()`) **and** the entries of localStorage with it. Before that look for an entry `…-u-<first 8>.dirty`: then a program did not reach the server, and the person is asked first. A student can also leave a class.
A short page `privacy.html` in both languages: what is stored, where (Frankfurt), why, how to delete, David's address as contact, "Beta". Mark it as a draft that a lawyer must read.
**Done when:** after deleting, the account and all its rows are gone, and the browser has no database of it.

## Step 9: six tasks
Files `tasks/<slug>.json` with `position` 1 to 6 and `tests/solutions/<slug>.json`:

| Slug | Title | Idea | Checks |
|---|---|---|---|
| `move-axes` | Move every axis | Six MOVJ, one per axis | ends, `uses` MOVJ at least 6, at most 40 lines |
| `joint-or-line` | Joint or straight line | Same way once with MOVJ, once with MOVL | ends, no collision, `uses` MOVJ and MOVL |
| `weld-seam` | Weld a straight seam | Welding cell of the simulator's demo. The torch needs its `tcp` and `set: true` in `record.tools`, otherwise the check says "Set the TCP of tool 1" | ends, no collision, `uses` the arc commands and MOVL. Seams are not measured, say so in the teacher hint |
| `three-parts` | Three parts into the bin | exists | exists |
| `stack-boxes` | Stack four boxes | Palletizing cell | ends, no collision, `part_at` for each box, time |
| `find-mistakes` | Find the mistakes | The pick-and-place program with three mistakes in it | all parts in the bin, no collision, time |

Take cells and programs from `js/demos.js`. Use `needs` so that the start program gets less than half of the points. The six JSON files also need `labels`. After changing tasks: `node tools/seed-local.mjs`. Slovenian texts: `sl: { title, text, hints, labels }`, shown when the language is Slovenian.
**Done when:** `node tests/tasks.test.mjs` passes, and each solution was also run once in the simulator until its end.

## Step 10: the browser round
`tests/e2e.mjs` with Playwright. `--local` uses `localStatus()`, `--cloud` uses `cloudStatus()` from `tools/local.mjs` and the published address. Accounts: `auth.admin.generateLink({ type: 'magiclink', email })` gives `email_otp`, so no mailbox is needed; addresses end with `@e2e.robodisce.test`. It starts `tools/serve.mjs --local` itself on a free `PORT` and stops it at the end; with `--cloud` it uses the published website (`SITE_URL` or the address in `wrangler.jsonc` and Cloudflare, or start `serve.mjs` without `--local`). The administrator of the run is added to `admin_emails` with the secret key. At the end, also after an error, delete the accounts, the schools and the `admin_emails` row this run made, nothing else. Print `ok  E01 …` per check.

| | Check |
|---|---|
| E01 | Administrator adds a school with a licence of 2 students and makes a teacher code |
| E02 | Teacher signs in, uses the code, creates a class |
| E03 | Student opens the invite link, signs in, is in the class without typing the code |
| E04 | Second student accepts the invitation by e-mail, third one is refused: class full |
| E05 | Teacher gives "Three parts into the bin"; the student sees it on Home as the next task |
| E06 | Student opens the real ArmCtrl, changes the program, "Saved" appears |
| E07 | The same student goes on in a second browser with the same program |
| E08 | Another student at the first browser does not see that program. The first one signs out and in again: the program is still there |
| E09 | Hand in, the server gives the points of the check, Home shows "Waiting" |
| E10 | Teacher reviews in ArmCtrl, gives 9 points and grade 5, the student sees both |
| E11 | "Ask for changes" puts the task back into To do with the message |
| E12 | A student who types `#/t/home`, `#/a/licences` or a review address lands on the own home and gets no data |
| E13 | Teacher turns grades off: they are gone on Home and Profile. Student hides a block, reload keeps it |
| E14 | A test: hidden before the start, time runs, one attempt, the student sees no points before the teacher returned it |
| E15 | Licence ends: no new class or student, old work readable, clear text for the teacher |
| E16 | Every screen at 390, 768, 1440 and 1920 pixels in both languages: no sideways scrolling, no error in the console, no request to another server |

**Done when:** `npm run verify` prints VERIFY PASSED. With no Docker and no cloud keys the browser round can't run here: then it must be green in the GitHub Action.

## Step 11: compare and polish
Make pictures of every screen at 1440 and 390 pixels and lay them next to `docs/school/img`. Fix what differs, except real data. Use each screen with the keyboard only. Check movement and `prefers-reduced-motion` against `DESIGN.md`.
**Done when:** a list in PROGRESS.md says for each screen: same, or why not.

## Step 12: attack it, publish it, hand it over
1. Start one subagent with fresh eyes as attacker: only the public address and key, the code, and a student account in the test database. Its job: read other people's data, get points, become a teacher, get around the licence, run script through names, task texts and messages. Fix what it finds, each with a test.
2. `npm run backup`: a script that saves all tables as JSON into `backups/` (ignored by git) with `cloudStatus()`.
3. A short teacher guide `docs/school/TEACHER.md` and `docs/school/UCITELJ.md` (one page: first class, first task, review).
4. `npm run setup`, then `npm run verify`, then `node tests/e2e.mjs --cloud` (E01 to E16 against the published website), then push.
5. Last message to David, in simple English, at most 15 lines: address, what works, what was tested, what is open, and what he must still do. No claims without a test behind them.

**Done when:** the website answers, verify passed after the last change, and PROGRESS.md is complete.

---

## Calls
`const db = supabase.createClient(url, key, { auth: { flowType: 'pkce', detectSessionInUrl: true, storage: … } })`

| Need | Call |
|---|---|
| Code by e-mail | `auth.signInWithOtp({ email })`, then `auth.verifyOtp({ email, token, type: 'email' })` |
| Google, Microsoft | `auth.signInWithOAuth({ provider: 'google' or 'azure', options: { redirectTo: origin + '/school.html', scopes: 'email' } })`. Buttons only from `App.SchoolConfig.signIn` |
| After sign-in | `rpc('start_session')` gives `{ id, name, role, locale, email, classes: [{ id, name, role, show_points, show_grades, show_tests, show_photos, hidden }], invites: [{ class_id, name, teacher }] }` |
| Join, teacher code | `rpc('join_class', { code })`, `rpc('become_teacher', { code })` give `{ ok, error }` |
| Class | `rpc('create_class', { class_name })`, `rpc('replace_code', { class })`, `rpc('add_emails', { class, list })`, `from('classes').select()`, `.update({ name, archived, show_points, show_grades, show_tests, show_photos })` |
| Invitation | `rpc('answer_invite', { class, accept })` |
| Student's pages | `rpc('my_work', { class })`: all tasks with own submissions, newest first, and what was returned. Hidden things are missing or null |
| Members | `from('class_members').select('user_id, role, profiles(name)')`, `.delete()` |
| Tasks | `from('tasks').select()` (teacher), `.insert({ title, definition })`, `rpc('assign', { class, task, due, attempts, kind, minutes, late })` |
| Assignments | `from('assignments').select('id, class_id, task_id, kind, minutes, title, max_points, opens_at, due_at, attempts')`. `definition` only through `rpc('open_assignment', { assignment })` |
| Work, teacher | `from('submissions').select('id, assignment_id, student_id, attempt, handed_in_at, late, results(points, max), grades(points, grade, message, redo, returned_at)')` |
| Own block settings | `hidden` in `start_session`, `rpc('set_hidden', { class, blocks })` |

Errors: `error.message` is a finished sentence for the cases in the migration. Everything else: "That did not work. Try again."
