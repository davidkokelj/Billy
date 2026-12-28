# Next steps: the ideas in detail

Agreed with David on 2026-12-28. Start only when David says so. Nothing here is built yet. The state is in `PROGRESS.md`.

## 14 Design
| Idea | What changes |
|---|---|
| Visual hierarchy | Each screen has one thing that is seen first. Student home: the next task. Teacher home: what waits for a review. Students: the points. Settings: the class code. Licences: open requests. Everything else gets smaller, lighter or further away |
| 8-point grid | All spacing in steps of 8: 8, 16, 24, 32, 48, 64. 4 only inside small parts, such as an icon and its word |
| Type scale | Few fixed sizes instead of many, for example 14, 17, 20, 28, 40, 56. Now there are more than ten |
| Full-bleed picture | Only the sign-in page: the robot fills the window, the form stands on a plain white area. Pause button and still picture for "less movement" stay |

Not wanted: layered glass, ambient light. Colours, letters, menu and logo stay. Contrast stays at least 4.5:1, controls at least 44 high. Afterwards: pictures before and after at 390, 768, 1440 and 1920, and `DESIGN.md` gets the new sizes.

## 15 Sign-in with a password
1. First time: school e-mail, code by e-mail, then "Choose a password". Without a place in a licence nothing is sent, as now.
2. Later: e-mail and password.
3. "Forgotten password": a code again, then a new password.
4. The profile gets "Change password".
- At least 10 characters. Supabase stores only a scrambled form.
- The code by e-mail always comes first, so nobody can take the address of another person.
- A first password from the teacher: not now. The teacher would know it, and the code already does the job.
- Test: wrong password many times, forgotten password, an address of another school, two people at one computer.

## 16 School accounts
- "Sign in with Microsoft" opens the login page of the school, as Teams does. At David's school this goes through Arnes.
- Needs from David: a Microsoft Azure account (it asks for a card), then `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET` in `.env.setup`. Look at the costs on Microsoft's page before agreeing.
- The IT of the school may have to allow RoboDisce once.
- An address that Microsoft does not mark as confirmed gets no account. This is built and tested.
- ArnesAAI directly: later. Arnes has to accept the service, and Supabase may need a paid plan for it. Check both first.

## 17 Safer administrator
1. An own page for the administrator with no link from the public page.
2. A second factor: a code from an app on the phone. The database asks for it too, not only the page.
3. Cloudflare Access in front of the page. Only after the website is online. Check that the free plan is enough.
4. A log: who changed which licence, when, from what to what. Nobody can change it on the website.
- Think of the way back in when the phone is lost.

## Order
14, 15, 17 (points 1, 2 and 4), then the keys and the website, then 16 and point 3 of 17.
