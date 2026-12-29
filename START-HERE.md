# Start here, David

Claude Code builds everything. You do one thing before: about 20 minutes of signing up. Nobody else can do that part, because Supabase, Cloudflare and Google want a real person who accepts their terms.

**Cost: 0 EUR.** None of the three needs a credit card.

## 1 Make the accounts

| | What to do | Where | Copy this |
|---|---|---|---|
| 1 | **Supabase** (accounts, database). Sign up with GitHub. Then Account > Access Tokens > Generate new token, name `robodisce` | https://supabase.com/dashboard/account/tokens | token, starts with `sbp_` |
| 2 | **Cloudflare** (the website). Sign up. Then My Profile > API Tokens > Create Token > template **Edit Cloudflare Workers** > Account Resources: your account, Zone Resources: All zones > Create | https://dash.cloudflare.com/profile/api-tokens | token |
| 3 | **Gmail** (sends the sign-in codes). Make a *new* account only for this, for example `robodisce.app@gmail.com`. Turn on 2-Step Verification, then make an app password | https://myaccount.google.com/apppasswords | 16 letters |

Without number 3 everything still gets built, but only you can sign in.

## 2 Prepare the computer

1. Install, if missing: [Node.js 22 or newer](https://nodejs.org), [Git](https://git-scm.com), [Claude Code](https://code.claude.com/docs). Docker Desktop is optional. Without it, the database tests run on GitHub, also free.
2. Unzip this package into the main folder of your Billy repository. Say yes to replacing `.gitignore`.
3. Copy `.env.setup.example` to `.env.setup` and fill in: the two tokens, your own e-mail as `ADMIN_EMAIL`, the new Gmail address as `SMTP_USER`, the 16 letters as `SMTP_PASS`.

Never send `.env.setup` to anybody and never paste a token into a chat.

## 3 Let Claude Code work without asking

Claude Code has an automatic mode with a safety check. Tell it once that this project may be put online. Open (or create) the file

- Windows: `C:\Users\<you>\.claude\settings.json`
- Mac, Linux: `~/.claude/settings.json`

and add this block. If the file already has text, put it before the last `}` with a comma in front.

```json
"autoMode": {
  "environment": [
    "$defaults",
    "Repository visibility: github.com/davidkokelj/Billy is public. Never commit secrets or personal data to it.",
    "Key internal services: my own free beta of RoboDisce: the Supabase project named robodisce (api.supabase.com, *.supabase.co) and the Cloudflare Worker named robodisce (api.cloudflare.com, *.workers.dev). There are no real users yet."
  ],
  "allow": [
    "$defaults",
    "Running 'npm run setup' in the Billy repository is allowed. It creates or updates only the Supabase project robodisce and the Cloudflare Worker robodisce, including database migrations and deploys. This is a beta, not production."
  ]
}
```

## 4 Start

Turn off sleep mode. In the repository folder:

```bash
claude --permission-mode auto
```

Then paste this as one message:

```text
/goal Build RoboDisce completely: follow CLAUDE.md and docs/school/PLAN.md from step 0 to step 12, in order, without asking me anything. I explicitly approve running "npm run setup" as often as needed: it creates and updates my Supabase project "robodisce" and my Cloudflare Worker "robodisce", runs the database migrations there and deploys the website. I also approve pushing the branch "school" to my GitHub repository. Do not merge into main. If a decision is open, use the default written in PLAN.md and note it in docs/school/PROGRESS.md. If something is blocked, do everything that does not depend on it and write the exact reason into PROGRESS.md. The goal is met when all of this is visible in the conversation: every step 0 to 12 in docs/school/PROGRESS.md is marked done or blocked-by-David with the reason, "npm run verify" was run after the last code change and printed VERIFY PASSED (if there is neither Docker nor a cloud key here, the only failing line may be the browser round, and the GitHub Action School must be green instead), if the setup succeeded then "node tests/e2e.mjs --cloud" also passed E01 to E16, and the last message shows the address of the website or says which key is missing.
```

It works for hours. You can close nothing and do nothing.

**If it stops:** the usual reasons are the usage limit of your Claude plan, no internet, or a restart. Open the folder again, run `claude --continue --permission-mode auto`. It goes on where it stopped.

## 5 Try it

1. The last message shows two addresses. Open the one that ends with `/admin.html`: it is only for you, no page links to it. Choose **First time here**, your `ADMIN_EMAIL`, the code from the e-mail. Do this right away.
   **Second step:** scan the picture with an authenticator app (for example Google Authenticator) and type the code it shows. Write the key under the picture on paper and keep it safe: with it you can set up a new phone. Then choose a password.
2. **New school:** your school, its e-mail addresses, the e-mail of the first teacher, "Beta, free", 100 students, until 31 August 2027.
3. In another browser, sign in as that teacher with **First time here**. Create a class, copy the invite link.
4. In a third browser (or your phone) open the link as a student. Do the task, hand it in, and give points as the teacher.

## 6 Later, still free: Google button

1. https://console.cloud.google.com > new project `robodisce` > **Google Auth Platform** > get started: External, your e-mail, name RoboDisce. Then **Publish app**.
2. Clients > Create > Web application. Redirect address: the one `npm run setup` prints.
3. Put the id and the secret into `.env.setup`, run `npm run setup`. The button appears by itself.

**Microsoft button:** works the same way, but Microsoft wants an Azure account with a credit card for it. Not needed for the beta: students can use their school address with a code. Ask the IT person of your school whether they can register the app for you. It is free for them.

## 7 Once a week
`npm run setup` is not needed. Look at **Licences**, and read the messages of your testers. The free database has **no backup**: do not promise schools that nothing can be lost. Before a school pays, switch to the paid plan (`docs/school/PROVIDERS.md`).
