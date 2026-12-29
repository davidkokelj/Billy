# RoboDisce and ArmCtrl

**ArmCtrl** is the robot arm simulator in this repository ("Billy"). **RoboDisce** is the online classroom around it: a teacher gives a robot task, students solve it in ArmCtrl in the browser. *Robo* is robot, *disce* is Latin for "learn!". Write it RoboDisce, one word, capital R and D.

Owner: David Kokelj. Use simple words, short answers and practical steps. While you build by the plan, do not ask him: use the defaults in `PLAN.md` and note them.

**Start: `docs/school/PLAN.md`.** It says what to build, in which order, and what "done" means. `docs/school/PROGRESS.md` says where the work is.

## Read before you work

| You work on | Read |
|---|---|
| The simulator | `docs/SPEC.md`, `docs/SPEC-1.1.md`, `docs/SPEC-1.2.md` (the newest wins) |
| What each screen does | `docs/school/PLATFORM.md` |
| Colours, letters, layout, movement, texts | `docs/school/DESIGN.md` |
| Data, server, checks, task mode | `docs/school/ARCHITECTURE.md`, `supabase/migrations/` |
| Accounts, licences, costs | `docs/school/PROVIDERS.md` |
| Sign-in, joining classes | `docs/school/SIGN-IN.md` |
| Moodle, Google Classroom, Teams | `docs/school/INTEGRATIONS.md` |

`docs/school/screens/*.html` are the approved screens as plain HTML. Open them in a browser and match them. Take sizes and colours from there, not from memory. Names, numbers and dates in them are samples.

Finished and tested, use as it is: `supabase/` (database, checking function), `tools/` (setup, build, server), `tests/`, `vendor/`, `docs/school/reference/task-mode.patch`.

## State on 2026-12-29
- Online: https://robodisce.armctrl.workers.dev (the classroom), administrator: https://robodisce-admin.armctrl.workers.dev. `docs/school/PROGRESS.md` has the details. The lines below are from the start of the work.

## State on 2026-12-28
- Done: the simulator, version 1.3.0 (commit e536595).
- Ready and tested, not yet applied: task mode, database, licences, checking function, cloud setup.
- To build: `school.html` with all screens, the connection between simulator and server, six tasks, the browser test.

## Mistakes that must not happen

1. **Never copy the simulator.** Task and review are the real `app.html`. `screens/Task.html` and `screens/TeacherReview.html` are only pictures of it.
2. **Student and teacher never mix.** Student addresses start with `#/s/`, teacher addresses with `#/t/`, the administrator's with `#/a/`. No link from one to the other. The router checks the role before it draws, the database checks again. `tests/static.test.mjs` and check E12 guard this.
3. **No course list.** One class has one course.
4. **No tabs at the top** of the classroom. The menu is on the left, on phones at the bottom.
5. **No extra text.** No welcome, no slogans, no page explanations. If something is not in the approved screens but `PLAN.md` or `PLATFORM.md` needs it, build it in the same style and note it. Otherwise leave it out.
6. **No fixed page width.** Every screen fills a 1920 pixel window.
7. **No old look.** The earlier "Nameplate" design is rejected.
8. **A turned-off block disappears everywhere**, also on the profile.
9. **No dead buttons.** What does not work yet is not shown.
10. **No test is made easier.** `tools/verify.mjs`, `tests/static.test.mjs`, `tests/tasks.test.mjs`, `tests/db.test.mjs` stay as they are.

## Rules
1. The simulator without an account must always keep working, online and as the Windows program.
2. Plain JavaScript, `App` namespace, ordered `<script>` tags, no build step, no libraries. One exception: a pinned copy of `supabase-js` in `vendor/`.
3. Keep the Content-Security-Policy strict. No inline scripts, no `eval`. Add only our own server to `connect-src`.
4. Text from users goes into HTML only through `App.esc` or `textContent`.
5. A student's program is data for our interpreter. Never run it as JavaScript.
6. The browser never decides points, roles, deadlines or attempts. The server does.
7. Never put a secret in the website or the repository. The repository is public. Only the publishable Supabase key may be in the website.
8. Old files must open: `.armctrl` files and programs from every earlier version.
9. Every text of the classroom exists in English and Slovenian (`js/school/i18n.js`, same idea as `site/site.js`).
10. Work in the branch `school`. Do not merge into `main` and do not change the GitHub Pages site. Never force-push.
11. `.env.setup` holds David's keys. Only `tools/` reads it. Never open, print or commit it.

## Commands

```bash
npm run serve            # http://127.0.0.1:8765/school.html with the cloud database
npm run serve:local      # the same with the test database
npm run db               # test database in Docker with the ready-made tasks, mails at http://127.0.0.1:54324
npm run test:db          # rights, licences, tests, attempts to cheat
npm run engine           # after every change in js/ that the checks use
npm run setup            # creates or updates everything in the cloud, safe to repeat
npm run verify           # the definition of "done"
```
In the simulator: **Help > Self-test**, 179 of 179.

## How to work
- Before a new major part, say in one sentence what comes next. No long reports in between.
- Finish what the plan asks for. Report small side effects instead of stopping for them.
- Stop only for: a secret that could become public, deleting data that this work did not create, or costs.
- Run slow, independent checks at the same time. A script of your own should end within a minute.
- Before you write a number (points, sums, times), calculate it with code.

## For David, after the beta
- The name RoboDisce: search EUIPO, TMview and SIPO and check the domains first. Nobody has checked the registers yet.
- Price and licence. First idea: about 300 EUR for 10 licences, paid by invoice.
- Keep the real robot names? Where do the robot models come from? Ask a lawyer before selling.
- Should the repository become private? It is public and has no licence file. A private one has fewer free test minutes.
