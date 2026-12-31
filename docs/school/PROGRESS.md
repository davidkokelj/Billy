# Progress

| Step | State |
|---|---|
| 0 Start | done |
| 1 Task mode | done |
| 2 Server | database test passed in the GitHub Action. `npm run setup` done on 2026-12-28: the database is in Frankfurt |
| 3 Frame, sign-in, joining | done |
| 4 Student | done |
| 5 ArmCtrl with the server | done |
| 6 Teacher | done |
| 7 Administrator | done |
| 8 Own data | done |
| 9 Six tasks | done, every solution ran to its end in the simulator |
| 10 Browser round | done: E01 to E16, plus E17 (trial and order) and E18 (shared computers) |
| 11 Compare and polish | done, list below |
| 12 Attack, publish, hand over | attack done, list below. Online since 2026-12-28: https://robodisce.armctrl.workers.dev, E01 to E24 passed there on 2026-12-29 |
| 13 Accounts only with a licence, free trial, orders (David, 2026-12-28) | done, `PROVIDERS.md` |

## Next (David, 2026-12-28), details in `NEXT.md`
| Step | State |
|---|---|
| 14 Design on every screen: visual hierarchy, 8-point grid, a type scale with few sizes. Full-bleed picture only on the sign-in page. No layered glass, no ambient light | done, sizes in `DESIGN.md` |
| 15 Sign-in: the first time a code by e-mail proves the address, then the person sets a password. After that e-mail and password. "Forgotten" sends a code again. The rule "only addresses of a school with a licence" stays | done, details in `SIGN-IN.md`, test E19 |
| 16 School accounts: "Sign in with Microsoft" leads to the page of the school, for many Slovenian schools the one of Arnes. The button exists, it needs the keys of Microsoft. ArnesAAI directly: later, needs the approval of Arnes | to do |
| 17 Administrator: own address that is not linked from the public page, a second factor, Cloudflare Access in front, a log of every change of a licence | done: own page `admin.html`, phone code, history (test E20, `SIGN-IN.md`). To do: Cloudflare Access, when the website is online |

## 18 The list of David, 2026-12-28 (voice)
| Wish | State |
|---|---|
| A school admin: adds teachers, also several in one class, removes accounts | done, `#/t/school` |
| Places for teachers and students | done |
| Several endings for one school, nobody joins a class of another school | done, `@*.school.si` |
| No existing account becomes a teacher with a code | done: teachers are added by e-mail |
| Open and edit a given task | done, `#/t/task` |
| Dashboard, price, payment, invoice file | done |
| Label next to the logo, larger text, more movement, no 0 in an empty points field | done |
| The website opens with RoboDisce, without ArmCtrl | done. GitHub Pages is unchanged |
| Safety check | done, below |
| The school admin gives the role to a colleague (2026-12-31) | built: `20261231120000_hand_over.sql`, button on `#/t/school`. Not in the picture of the screen, same style as on the administrator's page. Online after `npm run setup` |
| No AI in RoboDisce (2026-12-31) | built: `tools/build-web.mjs` leaves the assistant out. ArmCtrl keeps it. Online after `npm run setup` |

**Safety check, 2026-12-29.** Read again: all new rules of the database. Tested: students, teachers, other schools and visitors call every new function (`tests/schools.test.mjs`).
| Found | Now |
|---|---|
| A student could send an order with the own address and became a teacher when David approved it | Fixed: an order adds a teacher only in a school without one, and never an existing account |
| With several teachers in a class each could throw the others out or delete the class | Fixed: only the school admin changes teachers, only the maker or the school admin deletes |
| The code of the phone counted as long as the session lived | Fixed: 12 hours, and the page signs out after 15 minutes without a touch |
| A deleted account that was still signed in got stuck on "Try again" | Fixed: back to the sign-in page |
| Missing pages answered 500 | Fixed: 404 |

## 19 "Do all" (David, 2026-12-29)
| Point | State |
|---|---|
| E-mails the server sends by itself | done |
| Claude can change licences | done without a new key: `npm run licences` |
| Telling Google about the website | done: Search Console, sitemap handed in on 2026-12-29. Google had not read it yet that day |
| Tests | GitHub (real database) and E01 to E24 on both live addresses passed, 2026-12-29 |
| Cloudflare Access | Not now (David, 2026-12-29: no payment details). Prepared: the administrator has an own address, so that Access can lock all of it. David has to set up Zero Trust (Cloudflare asks for a way to pay, also for the free plan), then Workers > robodisce-admin > Settings > workers.dev > Cloudflare Access |
| Sign-in with Microsoft | open: needs an own Microsoft account with a card and a phone number. The school's account would need the school's permission |



## Compared with the approved pictures (1440 and 390 pixels)
| Screen | Result |
|---|---|
| Sign in, code | Same. Only the ways that are set up are shown, plus "For schools", "Privacy" and "Send a new code" |
| Join class | Same, plus "Sign out" |
| Student home, edit, simple | Same. Without a next task the upper row is only as high as its blocks |
| Student tasks | Same |
| Student profile | Same, plus "Name", "Stay signed in" and "My data" (`PLAN.md`, step 8). No ArnesAAI, it does not work yet |
| Teacher home | Same, "Late" next to the day |
| Teacher students | Same, plus a small cross to remove a student |
| Teacher new task | Six ready-made tasks instead of four cells |
| Teacher settings | Same, plus "Replace code" and "Classes". "Other classrooms" has only "Copy link", the rest does not work yet |
| Teacher profile | Same, plus "Licence", "Name", "Stay signed in" and "My data" |
| Licences | Same, plus requests and the addresses of the school. "From", "Active" and the teachers appear with Edit |
| Task, review | The real ArmCtrl |

Checked with the keyboard only: sign in, licences, both profiles, settings, dialogs (Escape closes, the focus goes back). With `prefers-reduced-motion` nothing moves, and the robot is a still picture.

## Attack
A second agent tried to break the classroom on the test system. It could not read other people's data, become teacher or administrator, or run a script.

| Found | Now |
|---|---|
| Full points without moving the arm (instructions behind END were counted) | Fixed: only executed instructions count, and motions only when the arm moves |
| A teacher who left the school could open the class again | Fixed |
| "Download my data" showed the points of a test too early | Fixed |
| "Stay signed in" stayed for the next person; other tabs kept the session | Fixed |
| A link joined a class or changed the school without asking | Fixed: it asks first |
| A program with 66,000 lines blocked the check | Fixed: at most 5000 lines, and a program that is always too slow no longer blocks others |
| A program with a wrong name could not be reviewed | Fixed |
| A teacher changed the school, the old classes went on | Fixed: they are archived |
| Turned-off tests could be started | Fixed |
| Many tries for a code at the same moment | Lock added |
| A school with 2 places can teach 4 students by archiving and opening classes in turn | Left: never more than 2 at the same time |
| Deleting the account gives new attempts for tasks (not for tests) | Left: the new account needs a place, and the old work is gone |
| A teacher who left can still read the own archived classes | Stays so: decided by David, 2026-12-28. The classes are closed and can only be read or deleted |

Tests for this: `tests/accounts.test.mjs` (`npm run test:accounts`), E17, E18.

## Decisions
- `supabase/migrations/20261228200000_accounts.sql`: addresses of the schools, places, requests, trial, and the fixes above. The paid licence keeps the old rule "1 class with 5 students" after its end, a trial does not.
- `tools/seed-local.mjs` makes a school for the addresses of the tests, because nobody without a school can sign in any more. `tests/db.test.mjs` is unchanged.
- `tools/setup.mjs` turns on the check of new accounts and stops when Supabase did not accept it.
- The website sends no mail itself. After "Approve" David's own mail program opens with a finished text.
- The package's `.claude/settings.json` is not in the repository. It changes what Claude Code may do without asking, so David adds it himself if he wants it.
- No Docker on this computer: the database tests run in the GitHub Action "School".
- `supabase/migrations/20261228150000_classroom.sql`, four changes to the finished database:
  1. `profiles.locale` can be empty: then the website saves the language of the browser.
  2. `class_started()`: the teacher's table can say "Started" without showing the draft.
  3. "Ask for changes" gives one more attempt (tasks only). Before, a student without attempts could not hand in the changes.
  4. After the licence ended, a teacher with more than one class gets no new students. Before, the free 5 students were counted, but not the free 1 class.
- `js/collide.js`, `js/program.js`: the check for collisions is about twice as fast. "Stack four boxes" needs it to stay inside the 1.2 seconds of the server. Compared with the old code: 559 random paths and 12,000 positions, no difference.
- `js/task.js`: a test shows the time that is left, has no Check button, hands in once by itself at the end, and has no "Ask for changes".
- `tools/build-web.mjs`: `privacy.html` added to the list of files.
- In the code of the classroom the store is `App.School`, because the simulator already has an `App.Store`.
- `privacy.html` names the GitHub account as contact. The repository is public, so David's e-mail address is not in it.
- `Settings` has a block "Classes" that is not in the approved picture: `PLAN.md` asks for new class, archive, open again and delete.
- The administrator has an own profile, `#/a/profile`.

## Open for David
- Sign in once at `admin.html` with `ADMIN_EMAIL` and set up the phone. The codes by e-mail arrive (checked on 2026-12-28).
- `privacy.html` is a draft. A lawyer must read it, and it needs an e-mail address as contact.
