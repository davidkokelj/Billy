# Providers and licences

Decided on 2026-12-28. Limits were read on the providers' own pages on that day. Check them again before a school pays.

## Which provider does what

| Job | Provider | Free limit | Enough for the beta? |
|---|---|---|---|
| Accounts, sign-in | **Supabase Auth** | 50 000 people a month | Yes |
| Database, access rules | **Supabase Postgres**, Frankfurt | 500 MB, 5 GB traffic a month | Yes, a handed-in program has a few kB |
| Automatic checks | **Supabase Edge Function** | 500 000 calls a month, 2 s of computing per worker | Yes, a check needs 0.2 to 0.6 s |
| Website | **Cloudflare Workers**, static files | Unlimited for static files, 25 MiB per file | Yes |
| E-mail with the code | **Gmail** account with app password | A few hundred a day | Yes, for some classes |
| Google button | **Google Cloud** | Free | Optional |
| Microsoft button | **Microsoft Entra** | Free, but the Azure account wants a credit card | Later |
| Code, tests | **GitHub** and Actions | Free for a public repository | Yes |
| Licences | **Our own table**, no provider | | Yes |
| Payment | **None.** Invoice by hand | | Later |

## Why not something else
- **GitHub Pages** for the classroom: its rules exclude commercial software as a service and pages that handle passwords. The simulator and the info page can stay there.
- **Vercel free plan:** only for non-commercial use.
- **Keygen, Paddle, Lemon Squeezy:** made for licence keys of programs and for payment by card. Here the account *is* the licence, and public schools pay by invoice.
- **Firebase, Auth0, Clerk:** good, but accounts and data in one database with rules per row is simpler and easier to test.
- **Supabase's own e-mail service:** sends only to members of the project team, 2 per hour. That is why Gmail is needed.

## Weak points of the free plan, and what is done about them

| Problem | Solution |
|---|---|
| The project pauses after a week without use | The Cloudflare Worker asks the database for a sign of life every day |
| No backup | `docs/school/PLAN.md` step 12 makes `npm run backup` for a copy on David's computer |
| Sign-ins are limited per address, and a whole class sits behind one school network | `npm run setup` raises the refill to 200 in 5 minutes. A burst of about 30 at the same second is the limit, so one class fits. The website waits and tries again |
| A stranger can use up the e-mails of the hour by asking for many codes | Accepted for the beta. Before selling: Cloudflare Turnstile (free) in Supabase's captcha setting, and an own mail service |
| Checks could run out of time | At most 1.2 s per check, one after the other. A check that ran out of time is never stored, the website asks again. If the function fails, the teacher's review calculates the same points |
| Gmail blocks the account or lands in spam | Test with one school address first. Later an own domain with a mail service |
| No own address, only `robodisce.….workers.dev` | A domain costs about 10 to 15 EUR a year. Put it into `SITE_URL` |

## How a licence works

An account belongs to a school. The school has a licence. No keys, nothing to install.

**No account without a licence.** A person can sign in for the first time only with an address of a school that has a valid licence, for example `@sts.example.si`. This is the same for e-mail, Google and Microsoft: Supabase asks our database before it makes an account (`before_user_created`), and the first sign-in checks again. Free mail services such as Gmail can't be the address of a school. The part after the @ must be exactly the same: `@example.si` does not include `@sts.example.si`, so add both.

| Field | Meaning |
|---|---|
| `plan` | `trial` (free trial), `school` (paid) or `beta` (free, for the pilot) |
| `seats` | Places. A student takes one with the first sign-in. It is free again when all classes of the student are archived or the account is deleted. Teachers are free |
| `starts_on`, `ends_on` | Both days included |
| `active` | The switch: on after the invoice is paid |
| `note` | Invoice number |
| `teachers` | Places for teachers, empty = no limit |
| `price`, `paid_on` | The agreed price and the day it was paid, typed by David |
| table `licence_files` | The invoice as a file, up to 10 for each licence |

**The way of a licence**
1. On the sign-in page a teacher opens **For schools: trial and licences** and sends the form. This needs no account and gives no rights.
2. David sees it on the Dashboard (`#/a/home`) and presses **Approve**. Places and the last day can be changed there. This makes the school, its address, the licence and the teacher in one step. The server sends the e-mail by itself.
3. The teacher signs in and creates a class. No code is needed.
4. Students sign in with their school e-mail until the places are used.
5. The teacher orders with **Order licences** on the profile. **Approve** turns the trial into a licence. Classes, accounts and points stay.

Without the form: David presses **New school** and types the name, the addresses, the licence and the e-mail of the first teacher. That teacher signs in with "First time here" and is the school admin, who adds the others. There are no teacher codes any more: a code made a teacher out of any account that had it.

**E-mails the server sends** (`supabase/functions/mail`, table `mails`): approved request, new teacher, reminder 30 and 7 days before the end (school admin and David), new request (David). Each only once, at most 100 a day, so that codes for signing in always have room in the same mailbox. What did not arrive is on the Dashboard.

**From the command line:** `npm run licences` lists all licences; `set`, `renew` and `teacher` change them and only do it with `--yes`. It uses the keys that are already in `.env.setup`.

**Several addresses:** `@school.si` is exactly this ending. `@*.school.si` also takes `@sts.school.si`, `@sg.school.si` and so on. Endings that many schools share (`*.arnes.si`, `*.co.uk`) are refused. A class takes only students with an address of its school.

An order adds a teacher only when the school has none yet. Otherwise anybody could order and become a teacher.

**Free trial:** 30 days, 15 students, 1 class, once per school, only with a school address. Everything else works, tests too, because a teacher should see the whole product with a real group. After the last day everything can be read, but there are no new tasks, classes or accounts. The start values are in `js/school/view-sign-in.js` (`TRIAL`).

**When a paid licence ends** (not a trial) nobody new can get an account, and every teacher keeps 1 class with 5 students. When a licence ends, nothing is deleted. Students can read everything and still hand in tasks they already have. New classes, new students and new tasks are blocked while there is more than the free size. An archived class is closed: it can be read, but nothing can be given or handed in, and opening it again needs free seats.

All of this is decided in the database (`supabase/migrations`), never in the browser.

## From beta to sale
1. A company form (for example s.p.) and a tax adviser, before the first invoice.
2. Supabase Pro, 25 USD a month: no pausing, daily backups.
3. Own domain, mail service with that domain.
4. Before selling also: a second teacher in a class, a captcha, a limit on calls of the check.
5. Agreement about data protection with each school. Many students are minors: ask a lawyer.
6. Change the licence of the school from `beta` to `school`, or approve its order.
7. Check the name RoboDisce, the robot names and the source of the robot models.

## Sources
- https://supabase.com/pricing
- https://supabase.com/docs/guides/functions/limits
- https://supabase.com/docs/guides/auth/auth-smtp
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- https://supabase.com/docs/guides/auth/social-login/auth-azure
