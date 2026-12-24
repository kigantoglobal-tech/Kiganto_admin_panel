# Staging setup (P1-T23)

The code side is done: `.github/workflows/deploy-staging.yml` migrates the staging database, deploys the edge functions, pins the hosted settings, deploys `web/` to Vercel and checks the result on every push to the `staging` branch. This page is the **HUMAN CHECKLIST**: the accounts, secrets and clicks only a person can do.

> **Never paste a secret into chat, LOG.md, a report, an issue or a commit.** Not the tokens, the database password, the keys, the bypass secret or `CRON_SECRET`. Secrets go in exactly two places: the password manager, and the screen this page names. When you report back, say "done" and give names only. The project reference, the staging app address and the publishable key are not secrets, but they still go only where this page says.

## What is needed

1. The staging app address
2. A Vercel project
3. Supabase values for CI
4. GitHub Actions secrets and one variable
5. `app.environment` on the staging database
6. Edge Function secrets
7. Vault secrets
8. The `staging` branch and the first deploy
9. Google sign-in on staging
10. The Founder on staging and the live checks
11. The ban check

Do the steps in this order. Steps 1 to 7 can be done today; step 8 needs the P1-T23 branch merged into `p1-foundation` first.

## Steps

### 1. The staging app address

1. Choose the address staging will be served on, for example `https://kiganto-os-staging.vercel.app`. A `*.vercel.app` name is first come, first served: if step 8 says it is taken, choose another.
2. Write it down exactly: `https://`, the host, and nothing after it (no `/`, no path). This page calls it **the staging origin**.
3. Nothing else may ever be served on that host name. Supabase Auth accepts a sign-in return to any page on the site URL's host, so another app there could catch sign-in codes.

### 2. A Vercel project

1. Go to [vercel.com](https://vercel.com) and sign in with the company account. The team must be on **Pro** (docs/07 §11; Hobby is not for commercial use).
2. Click **Add New…**, then **Project**, then **Import** next to the `kiganto-os` repository. If the repository is not listed, click **Adjust GitHub App Permissions** and allow the Vercel app on this one repository only.
3. On the configure screen:
   1. **Root Directory**: click **Edit**, choose `web`, then **Continue**.
   2. **Framework Preset**: Next.js (it is detected).
   3. Add no environment variables here.
   4. Click **Deploy**. This first build comes from the default branch. It is not staging and may fail; that is fine.
4. Open the project, then **Settings**:
   1. **General**, **Node.js Version**: the highest offered (26.x if listed, else 24.x). Click **Save**.
   2. **General**: copy the **Project ID** (`prj_…`) into the password manager as `VERCEL_PROJECT_ID`.
   3. **Functions**, **Function Region**: Mumbai, `bom1`. (`web/vercel.json` pins it too.)
   4. **Deployment Protection**:
      - **Vercel Authentication**: on, **Standard Protection**. Only members of the Vercel team can open staging. The Founder must be a team member (Team **Settings**, **Members**, **Invite**).
      - **Protection Bypass for Automation**: click **Add**, then copy the secret into the password manager as `VERCEL_AUTOMATION_BYPASS_SECRET`. CI uses it for the smoke checks.
   5. **Environment Variables**: add each of these for **Preview** only (untick Production and Development):
      - `NEXT_PUBLIC_SUPABASE_URL` = `https://<project reference>.supabase.co`;
      - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = the **publishable** key (step 3.4). Never the secret key;
      - optional: `NEXT_PUBLIC_VAPID_PUBLIC_KEY` = the staging VAPID **public** key, if push should work on staging.
      - Do **not** add `KIGANTO_TEST_SIGN_IN`. The test sign-in stays off on staging until a task adds staging e2e.
   6. If you chose a custom domain instead of `*.vercel.app` in step 1: **Domains**, **Add Domain**, type it, leave it unassigned to Production, and create the DNS record Vercel shows.
5. Team **Settings**, **General**: copy the **Team ID** (`team_…`) into the password manager as `VERCEL_ORG_ID`.
6. Your avatar, **Account Settings**, **Tokens**: **Create Token**, name `kiganto-os staging deploy`, scope the team, expiry 90 days. Copy it once into the password manager as `VERCEL_TOKEN`. Put a reminder in your calendar to renew it.

After the P1-T23 merge, `web/vercel.json` turns Vercel's own Git deployments off: only the workflow deploys.

### 3. Supabase values for CI

1. [supabase.com/dashboard](https://supabase.com/dashboard), your avatar, **Account preferences**, **Access Tokens**, **Generate new token**. Name it `kiganto-os GitHub deploy`. Copy it once into the password manager as `SUPABASE_ACCESS_TOKEN`.
   - This token can act on every project of your Supabase account. Production lives in its own organisation (P5-T06); revoke this token if it ever leaks.
2. The database password from docs/10 step 7.4 is `STAGING_DB_PASSWORD`. If it is lost: project `kiganto-os-staging`, **Project Settings**, **Database**, **Reset database password**.
3. The project reference from docs/10 step 7.5 is `STAGING_PROJECT_REF` (20 letters and digits).
4. **Project Settings**, **API Keys**: the **publishable** key (`sb_publishable_…`) is `STAGING_SUPABASE_PUBLISHABLE_KEY`.

### 4. GitHub Actions secrets and one variable

1. Open the repository on GitHub, then **Settings**, **Secrets and variables**, **Actions**.
2. On the **Secrets** tab, click **New repository secret** once for each row. Type the name exactly; paste the value from the password manager.

   | Name | Value from |
   |---|---|
   | `SUPABASE_ACCESS_TOKEN` | step 3.1 |
   | `STAGING_DB_PASSWORD` | step 3.2 |
   | `STAGING_PROJECT_REF` | step 3.3 |
   | `STAGING_SUPABASE_PUBLISHABLE_KEY` | step 3.4 (used by the smoke checks) |
   | `VERCEL_TOKEN` | step 2.6 |
   | `VERCEL_ORG_ID` | step 2.5 |
   | `VERCEL_PROJECT_ID` | step 2.4.2 |
   | `VERCEL_AUTOMATION_BYPASS_SECRET` | step 2.4.4 (used by the smoke checks) |

3. On the **Variables** tab, click **New repository variable**: name `STAGING_APP_ORIGIN`, value the staging origin from step 1 (for example `https://kiganto-os-staging.vercel.app`, no `/` at the end).

GitHub Free has no deployment environments for private repositories, so these are repository secrets. Anyone with write access to the repository could reach them through a workflow; keep write access to the people who need it. They move to a protected `staging` environment with GitHub Team (P5-T06).

### 5. `app.environment` on the staging database

1. Supabase, project `kiganto-os-staging`, **SQL Editor**, **New query**. Run:

   ```sql
   alter database postgres set app.environment = 'staging';
   ```

2. Open a **new** query tab (a new connection) and run:

   ```sql
   select current_setting('app.environment', true) as environment,
          coalesce(current_setting('app.settings.jwt_secret', true), '') = '' as jwt_secret_not_set;
   ```

   Expected: `staging` and `true`.
3. If step 1 says "permission denied", stop and tell the coordinator: the deploy refuses to run without it, the cron jobs need it, and the seed guard relies on it.

The workflow's first step refuses to touch a database that does not say `staging`, so this step is also what stops a wrong project reference from being migrated or seeded.

### 6. Edge Function secrets

1. Supabase, **Edge Functions**, **Secrets** (or **Manage secrets**). Add:
   - `APP_URL` = the staging origin, exactly as in step 1;
   - `CRON_SECRET` = a new random value. Make it in PowerShell on your own machine and copy it straight into the password manager:

     ```powershell
     $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join ''
     ```

2. Do **not** set `LIVE_CALLS`. Without it every email, push and WhatsApp send on staging is mocked: the staging people are fictional `kigantoglobal.test` addresses.
3. `CRON_SECRET` and the Vault value in step 7 must always be the same; change them together.

### 7. Vault secrets

1. Supabase, **Integrations**, **Vault**, **Secrets**, **Add new secret**, twice:
   - name `kiganto_functions_url`, secret `https://<project reference>.supabase.co/functions/v1`;
   - name `kiganto_cron_secret`, secret: the same value as `CRON_SECRET` (step 6).
2. The settings check compares the two through their digests and prints only "match" or "differs".

### 8. The `staging` branch and the first deploy

1. Wait until the coordinator says P1-T23 is merged into `p1-foundation`.
2. GitHub, the repository, **Code**, the branch menu, **View all branches**, **New branch**: name `staging`, source `p1-foundation`. Click **Create new branch**. This push starts the first deploy.
3. Open **Actions**, **Deploy staging**, and the new run. It takes about 40 minutes: CI (about 30), then **Migrate the staging database and pin its settings**, **Deploy web/ to Vercel**, **Smoke checks and the settings check**.
4. Expected at the end: every job green. In the last job, `WARN` lines are fine at this point: "Google is off" (step 9) and "nobody linked yet" (step 10).
5. If a step fails, read its `FAIL` line: it names the setting and the step of this page. Common ones:
   - `vercel alias set` fails: the `*.vercel.app` name is taken. Choose another (step 1), update the `STAGING_APP_ORIGIN` variable and `APP_URL`, then **Re-run all jobs**.
   - "inserted before the last migration": a migration sorts before one already applied. Ask the coordinator; the run can be started by hand (**Run workflow**, branch `staging`, tick `include_all`).
6. From now on, staging changes only by merging into `staging` (GitHub Free cannot protect the branch; P5-T06 adds protection). Do not change Auth URL settings, hooks, providers or Realtime "Allow public access" by hand: the next deploy puts the pinned values back.

### 9. Google sign-in on staging

The first deploy has turned on both Auth hooks (`before_user_created`, and `drop_email`, which sends no auth email at all on staging). Check, then turn Google on:

1. Supabase, **Authentication**, **Hooks**: **Before User Created** is on with `auth_hooks.before_user_created`, and **Send Email** is on with `auth_hooks.drop_email`. If either is off, stop: Google must not be on without the first.
2. **Authentication**, **Sign In / Providers**, **Google**:
   - turn Google on;
   - paste the **Kiganto OS staging** client ID and secret from the password manager (docs/10 step 8.6);
   - leave **Skip nonce check** and **Allow users without an email** off;
   - click **Save**.
3. Google Cloud, **Google Auth Platform**, **Clients**, **Kiganto OS staging**: the authorised redirect URI is exactly `https://<project reference>.supabase.co/auth/v1/callback`.

### 10. The Founder on staging and the live checks

1. Supabase **SQL Editor**: give the seeded Founder row your real work address (staging only; never in the repository, G-13):

   ```sql
   update public.people set work_email = '<you>@kigantoglobal.com' where work_email = 'asha.test@kigantoglobal.test';
   ```

2. Open the staging origin in your browser. If Vercel asks, sign in to Vercel first (deployment protection). On `/login`, click **Sign in with Google**:
   - the account chooser offers only kigantoglobal.com accounts;
   - you land on your home page (`/`). This is the G-1 sign-in.
3. **SQL Editor**, run (it shows no secrets):

   ```sql
   select i.provider, i.identity_data->>'email_verified' as idv, i.identity_data->'custom_claims'->>'hd' as hd,
          u.raw_user_meta_data->>'email_verified' as umv, u.raw_app_meta_data->>'provider' as prov,
          coalesce(u.encrypted_password,'') = '' as no_password,
          (select p.auth_user_id = u.id from public.people p where lower(p.work_email) = lower(u.email)) as linked,
          (select count(*) from public.audit_log a join public.people p on p.id = a.actor_id
            where a.action = 'sign_in' and p.auth_user_id = u.id) as sign_ins
   from auth.users u join auth.identities i on i.user_id = u.id where i.provider = 'google';
   ```

   Expected: `idv = true`, `umv = true`, `prov = google`, `no_password = t`, `linked = t`, `sign_ins >= 1` (P1-T06g checks).
4. **Refusal:** in a private window, sign in with a kigantoglobal.com account that is **not** in `people`. `/login` shows "This account is not allowed to sign in to Kiganto OS. Use your company Google account, or ask HR to check your access." Then `select count(*) from auth.users where email = '<that address>';` is `0`.
5. **Sign-in address:** `select ip from public.audit_log where action = 'sign_in' order by id desc limit 1;` shows your own public address (search "what is my IP" to compare), not a Vercel or Supabase address (P1-T06 L-2).
6. **Secure cookie:** in the browser's developer tools, **Application**, **Cookies**, the staging origin: the `sb-…-auth-token` cookie has **Secure** ticked.
7. Tell the coordinator the results (yes or no for each), never a value from the password manager.

### 11. The ban check

1. GitHub **Actions**, **Deploy staging**, **Run workflow**: branch `staging`, tick **ban_probe**, click **Run workflow**.
2. The last job prints `ok   ban probe: a linked person reads as themselves, and as nobody once banned (rolled back)`. The probe runs inside one transaction that always ends in an error, so nothing it does is kept (P1-T06s I-3).

## Notes

- **Mail on staging.** No auth email leaves staging: the Send Email hook `auth_hooks.drop_email` drops every one (magic links, recovery, email change, confirmations). Nothing there needs one: staff use Google, and the fictional test accounts are on `kigantoglobal.test`, which has no mailboxes. This closes P1-T06 security L-5 and R2-I1. App notifications stay mocked while `LIVE_CALLS` is unset.
- **People imports** take at most 150 rows per file on the people sheet (other sheets 2,000), so one file stays well inside the hosted 8 s statement timeout. Split larger files.
- **The local stack** (`supabase start`) is started only from the checkout that holds `supabase/.env` (P1-T06g S-1). Staging is never started locally.
- **What the deploy checks every time** (`scripts/README.md`): exposed schemas, public Realtime channels refused, deployment protection on, no open redirect, the test sign-in off, every pinned Auth setting, Realtime private only, `app.environment`, `jwt_secret` unset, Vault and function secrets present and matching, cron jobs scheduled, and that the access check can read bans.
