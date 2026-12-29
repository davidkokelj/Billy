# Sign-in, and how it puts students into the right class

**Status:** the server part is ready (`start_session`, `join_class`, `add_emails`) and `npm run setup` configures the providers. Beta: e-mail and password, Google when its keys are there. Microsoft needs an Azure account with a credit card, or the help of the school's IT. ArnesAAI last.

**Who can sign in:** only addresses of a school with a valid licence and a free place (`PROVIDERS.md`). Google and Microsoft make no exception: a private Gmail account is refused.

**A link never acts by itself** for somebody who is already signed in: the person is asked first.

**Password (David, 2026-12-28).** The first time a code by e-mail proves the address, then the person chooses a password. After that: e-mail and password. "Forgotten password" and "Change password" send a code again. At least 10 characters. Supabase keeps only a scrambled form.
- A password that a stranger set for an address is thrown away when the owner confirms the address (`20261228210000_password.sql`).
- A new password ends the other sessions of the person.
- Many wrong passwords: Supabase limits them for each internet address, not for each account. A limit for each account needs a paid Supabase plan (hook "password verification attempt").

**Teachers (David, 2026-12-28):** the school admin or David types the e-mail address. The person signs in with "First time here", gets the code, chooses a password and is a teacher.

**The website opens with the classroom** (`/`). The simulator opens there only for a task (`js/school/only-tasks.js`). ArmCtrl without an account stays on GitHub Pages and as the Windows program.

## 1 The idea in one picture

```
teacher shares link  ->  student clicks  ->  signs in  ->  is in the class
 ?join=KTM-482           code is kept        any way       no code typed
```

Signing in answers only "who is this?". It does **not** say which class somebody is in. These ways fill the gap:

| Way | Student does | Teacher does | Build |
|---|---|---|---|
| **Invite link** | Clicks, signs in | Shares one link | 1st |
| **Class code** | Types 6 characters once | Writes it on the board | 1st |
| **E-mail list** | Only signs in | Pastes the school addresses once | 2nd |
| **Moodle (LTI)** | Clicks in Arnes Učilnica | Adds the tool once | 3rd, needs Arnes |
| **Class import** | Only signs in | Clicks "Import from Teams / Google Classroom" | 4th, needs the school's IT |

Fully automatic, without a click by anybody: only Moodle and class import can do it, because only they know the classes.

## 2 The join step, the same for every sign-in

1. `school.html?join=<code>`.
2. The code is kept in `sessionStorage` before the browser goes to Microsoft or Google, and read again afterwards.
3. After sign-in: `start_session()` makes the account and looks for the confirmed address in the teacher's lists.
4. Then `join_class(code)`. The server adds a **student**, never a teacher.
5. Still no class: the screen "Join your class".
6. The code is deleted from the browser.

Rules for codes: six characters without 0, O, 1, I. The teacher can replace a code, and the old one stops at once. At most 10 tries in 10 minutes per person and address. Joining twice changes nothing.

Rules for the e-mail list:
- Only an address that the provider or our own code has **confirmed** counts.
- The person gets an invitation at the next sign-in and decides. Then the entry is deleted.
- The list belongs to one class. It is deleted at the end of the school year.

## 3 Buttons

Files are in `logos/`, sources in `logos/SOURCES.md`. Do not redraw or recolour them.

| Button | Rules |
|---|---|
| Microsoft | Text "Sign in with Microsoft", the coloured symbol, unchanged |
| Google | "Sign in with Google", "Continue with Google" or "Sign up with Google". Only the coloured G on white. Not smaller or less visible than the others |
| ArnesAAI | No public rules found. Ask `aaa-podpora@arnes.si` before the public start |
| E-mail | Our own icon |

`google-g-light-square.svg` uses effects that some pages remove, and then parts of the G are missing. Use `google-g.png`. It is made from the same file.

## 4 How it stays exchangeable

```js
App.SchoolConfig.signIn   // ['google', 'email'], written by "npm run setup"

const PROVIDER = { microsoft: 'azure', google: 'google', arnes: 'custom:arnes' };
supabase.auth.signInWithOAuth({
  provider: PROVIDER[kind],
  options: { redirectTo: location.origin + '/school.html', scopes: kind === 'microsoft' ? 'email' : undefined }
});

// e-mail and password
await supabase.auth.signInWithPassword({ email, password });

// the first time, or a forgotten password: a code, then updateUser({ password })
await supabase.auth.signInWithOtp({ email });
await supabase.auth.verifyOtp({ email, token, type: 'email' });
```
Use the PKCE flow. Allow only our own return addresses.

## 5 Setup

### E-mail
In Supabase, the e-mail template must contain `{{ .Token }}`, otherwise a link is sent instead of a code. Connect an own mail service. The built-in one is only for tests.

### Microsoft
1. Entra admin centre: new app registration, accounts "in any organizational directory".
2. Return address `https://<project>.supabase.co/auth/v1/callback`.
3. Permissions `openid profile email`.
4. Client id and secret into Supabase, provider Azure. Write down when the secret ends.
5. "Need admin approval" at the first try: send the school's IT the consent link.
6. Turn on the optional claim `xms_edov`. It says whether the address is confirmed. Without it **never** use the e-mail for the class list.

### Google
1. Google Cloud project, consent screen "External", scopes `openid email profile`.
2. OAuth client "Web application" with the same return address.
3. A school can block unknown apps for students under 18. Then the school has to allow ours.

### ArnesAAI
- SAML 2.0. We would be a service provider. An organisation that is not a member joins on the proposal of an existing identity provider, for example David's school (special terms, section 3.3).
- Each school has its own sign-in page. So put a small bridge between ArnesAAI and Supabase (for example Keycloak or SATOSA) and connect it as a custom provider.
- It can tell the school (`schacHomeOrganization`), student or staff (`eduPersonAffiliation`), and perhaps a department (`ou`). It gives **no list of classes**. So the invite link is needed here too.
- First step: write to Arnes and ask for conditions, costs and a test environment.
- At David's school the Microsoft sign-in goes through an Arnes page. So Microsoft may be enough for the pilot. Test this first.

### Class import
| | Microsoft | Google |
|---|---|---|
| Call | `GET /education/me/classes` | `courses.list` with `studentId=me` |
| Permission | `EduRoster.ReadBasic`, consent of the school's IT | `classroom.courses.readonly`, review by Google |
| Works | Only for Microsoft education accounts with classes | Only for Google Classroom |

Ask for these permissions only when a teacher clicks "Connect", never at sign-in.

## 6 Traps

- **Role.** Everybody starts as a student. Only the server gives the teacher role: by hand in the pilot. `staff` from a school may suggest it, not decide it.
- **Same person, two accounts.** Somebody signs in with Google today and Microsoft tomorrow. Supabase links accounts with the same confirmed address by itself. Check in the settings that this is only for confirmed ones. Otherwise connect them from the profile, while signed in.
- **Identity** is the provider's id (Microsoft: tenant id and object id), never the e-mail text.
- **Shared computers.** Sign-out clears drafts and this person's databases in the browser. "Stay signed in" is off.
- **Minors.** Store name, e-mail, provider id. Photo only if the student uploads one. Ask a lawyer about consent before the pilot.

## 7 Tests
- [ ] Invite link, not signed in: after sign-in the student is in the class, for each button
- [ ] Link opened twice; link of a second class
- [ ] Old code after the teacher replaced it
- [ ] Address in the list, but not confirmed: must not join
- [ ] Code used by a teacher account: becomes a student in that class only
- [ ] Sign-in stopped halfway
- [ ] Two students one after the other at the same computer
- [ ] A student opens `#/t/home`: lands on `#/s/home`, and the server returns nothing

## Sources
- Microsoft button: https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-branding-in-apps
- Google button: https://developers.google.com/identity/branding-guidelines
- Supabase, Microsoft: https://supabase.com/docs/guides/auth/social-login/auth-azure
- Supabase, Google: https://supabase.com/docs/guides/auth/social-login/auth-google
- Supabase, custom providers: https://supabase.com/docs/guides/auth/custom-oauth-providers
- ArnesAAI for developers: https://aai.arnes.si/aai/zarazvijalce
- ArnesAAI special terms: https://www.arnes.si/files/2019/04/Posebni-pogoji-za-uporabo-infrastrukture-federacije-ArnesAAI.pdf

## The administrator
`admin.html` has its own session, only in the open tab. First the address and password, then a code from an app on the phone. The first person who signs in with the address of the administrator sets up the phone, so do it right after `npm run setup`.

**Phone lost, key on paper:** type the key into the app on the new phone.
**Phone and key lost:** sign in to Supabase, open **SQL Editor** and run this with the address of the administrator. The next sign-in asks for a new phone.
```sql
delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'ADDRESS');
```
So protect the Supabase account with a second step as well.
