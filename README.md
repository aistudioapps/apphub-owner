# App Hub: Owner dashboard

The product owner's view of every App Hub installation: how many companies run it, how many people use it, how actively, which
features, and whether it is healthy. It receives **one anonymous report a day** from each installation (counts and per-person codes;
never names, emails or business data, see App Hub's `docs/USAGE-REPORTING.md`) and shows them. It is **its own project**, never part of a
customer's deployment, and never reads a customer's database.

```
customer's App Hub  --(signed daily report, https)-->  /api/v1/report  -->  this database  -->  the dashboard (only you, password + 2FA)
```

## Set it up (once)

1. **Database**: create a new Postgres for this project (not a customer's). Put its address in `DATABASE_URL`.
2. **Your sign-in**: `npm run owner:init -- you@example.com` prints `OWNER_EMAIL`, `OWNER_PASSWORD_HASH`, `OWNER_TOTP_SECRET`, `INSTALL_SECRET_KEY`, `SESSION_SECRET` and a password. Add the secret to an authenticator app. Keep the five values for the hosting settings; nothing is saved to a file.
3. **Tables**: `npm run db:migrate` (with `DATABASE_URL` set in your shell for that one command).
4. **Vercel**: new project from this repository, set the variables in `.env.example`, deploy.
5. **Connect a customer**: in *their* hosting settings set `USAGE_REPORT_URL=https://<this site>` and run their `npm run db:migrate` (migration `0024_usage_reporting`). After the next daily job it appears under **Installs**; attach a company to it. Until labelled it is left out of every total.

`INSTALL_SECRET_KEY` must never change once installations exist: every installation's reports would be refused and each would register again as a new one.

## What the dashboard shows

Overview: companies, registered / daily / weekly / monthly active people, stickiness, the funnel (installed, labelled, someone signed in, active this week), who needs attention (quiet, dropping), features used, work done. A company page adds 90-day trends, per-module adoption, weekly retention and its installs. Installs: label a company, or stop one installation's reporting.

Health: **quiet** = no report for 3 days; **dropping** = active people this week under half of last week; **unused** = reporting but nobody active in 7 days; **new** = under a week old.

## Test

`OWNER_TEST_CONFIRM=yes DATABASE_URL=<scratch db on this machine> npm test` (with the five secrets set and the dashboard running on `OWNER_TEST_URL`, default `http://127.0.0.1:3100`). It empties the installs tables first.
