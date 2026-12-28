# Progress

| Step | State |
|---|---|
| 0 Start | done |
| 1 Task mode | done |
| 2 Server | database test passed in the GitHub Action. `npm run setup`: blocked by David, keys are missing in `.env.setup` (exit code 2) |
| 3 Frame, sign-in, joining | done |
| 4 Student | done |
| 5 ArmCtrl with the server | done |
| 6 Teacher | done |
| 7 Administrator | done |
| 8 Own data | done |
| 9 Six tasks | done, every solution ran to its end in the simulator |
| 10 Browser round | done: E01 to E16 |
| 11 Compare and polish | doing |
| 12 Attack, publish, hand over | todo |

## Decisions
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
- Put the keys into `.env.setup`: `SUPABASE_ACCESS_TOKEN`, `CLOUDFLARE_API_TOKEN`, `ADMIN_EMAIL`, and for the codes by e-mail `SMTP_USER` and `SMTP_PASS`. Then `npm run setup`.
- `privacy.html` is a draft. A lawyer must read it, and it needs an e-mail address as contact.
