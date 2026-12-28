# Staging setup (P1-T23)

The code side is done: `.github/workflows/deploy-staging.yml` migrates the staging database, deploys the edge functions, pins the hosted settings, publishes `web/` to Netlify (free plan, P1-T27) and checks the result on every push to the `staging` branch. This page is the **HUMAN CHECKLIST**: the accounts, secrets and clicks only a person can do.

> **Never paste a secret into chat, LOG.md, a report, an issue or a commit.** Not the tokens, the database password, the keys or `CRON_SECRET`. Secrets go in exactly two places: the password manager, and the screen this page names. When you report back, say "done" and give names only. The project reference, the staging app address and the publishable key are not secrets, but they still go only where this page says.

## What is needed

1. The staging app address
2. A Netlify project
3. Supabase values for CI
4. GitHub Actions secrets and one variable
5. The environment mark on the staging database
6. Edge Function secrets
7. Vault secrets
8. Google off and no accounts yet
9. The `staging` branch and the first deploy
10. Google sign-in on staging
11. The Founder on staging and the live checks
12. The ban check

Do the steps in this order. Steps 1 to 8 can be done today; step 9 needs P1-T27 merged into `p1-foundation` first. Step 2.6 needs two values from step 3, so have the Supabase project open.

When a deploy fails or warns, its line ends with the step of this page to look at, for example `(docs/11-staging-setup.md step 6, Edge Function secrets)`.

## Steps

### 1. The staging app address

1. Choose the address staging will be served on: `https://<name>.netlify.app`, for example `https://kiganto-os-staging.netlify.app`. The name is first come, first served: if step 2.4 says it is taken, choose another.
2. Write it down exactly: `https://`, the host, and nothing after it (no `/`, no path). This page calls it **the staging origin**.
3. Nothing else may ever be served on that host name. Supabase Auth accepts a sign-in return to any page on the site URL's host, so another app there could catch sign-in codes.
   - **Never rename or delete the Netlify project while Supabase still points at its address.** A name that is given up can be taken by anyone, and a stranger's page there could catch staff sign-ins. Always in this order:
     1. Supabase, **Authentication**, **Sign In / Providers**, **Google**: turn it off and save.
     2. Supabase, **Authentication**, **URL Configuration**: change **Site URL** to the new address and delete the old address from **Redirect URLs**. When staging is retired, put `http://localhost:3000` as the Site URL and leave no redirect URL.
     3. Only now rename or delete the Netlify project.
     4. After a rename: change `STAGING_APP_ORIGIN` (step 4.3) and `APP_URL` (step 6), re-run the deploy, then turn Google on again (step 10).

     The same order applies when staging is retired (P5-T06).
4. Use this Netlify project for staging only. Production gets its own host, chosen before go-live (P5-T06).

### 2. A Netlify project

The free plan is enough and allows company use. **Read "The Netlify free plan" at the end of this page first**: it has a monthly allowance, and staging is open to the internet.

Netlify is changing its screens. New accounts often get the "new experience", where a project is called an **app** and its settings are under **Manage**. Where the two differ, both are given below. If a setting is not where this page says, use the search box in **Manage** (or press `Ctrl`+`K`).

1. **Account.** Go to [app.netlify.com/signup](https://app.netlify.com/signup) and sign up with the shared IT admin account (Q-04). The free plan has one seat, so this account is the only one that can open the project's settings. Choose the **Free** plan. If a screen asks for a card, stop and choose Free instead. Turn on two-factor sign-in in your Netlify user settings.
2. **A placeholder page.** Netlify makes a project from a folder you drop on it. The GitHub workflow replaces the page later.
   1. Open **Notepad**, type `Coming soon`, then **File**, **Save as**. Make a new folder `netlify-start` on your desktop and save in it with **Save as type** set to **All files** and the name `index.html`.
   2. The folder must hold that one file and nothing else. **Never drop the Kiganto OS code folder here.**
3. **Create the project.** Signed in to Netlify, open [app.netlify.com/drop](https://app.netlify.com/drop) and drag the `netlify-start` folder onto the drop area. After a few seconds the project exists, with a random name.
   - Use that link, not the box on Netlify's home page. In the new experience, a file dropped into the prompt box there publishes nothing.
   - Do **not** use **Import a Git repository**, and never connect this project to GitHub. Only the GitHub workflow may publish staging. A connected project would also build on its own, at every push, without the checks and without the database step.
   - If it was connected already: **Project configuration**, **Developer settings**, **Continuous deployment**, **Build settings**, **Configure**, set **Build status** to **Stopped builds**, and save.
4. **Name.** Open the project. On its overview choose **Customize**, **Manage project name and cover image**, and type the name from step 1 without `https://` and `.netlify.app` (for example `kiganto-os-staging`). New experience: **Manage**, your app, **Name and address**. Check that the address shown is exactly the staging origin. After the first deploy, never change this name without the order in step 1.3.
5. **Make it public.** Netlify starts new projects as private, and on the free plan only the account owner can open a private project: the Founder and the deploy checks could not. Choose **Make public** on the project, or **Project configuration**, **General**, **Visitor access**, **Project visibility**, set production deploys to **Public**, leave previews **Private**, and save. New experience: **Manage**, your app, **Who can see it**.
   - Check: open the staging origin in a private browser window. You see "Coming soon" with no sign-in page.
6. **Environment variables.** **Project configuration**, **Environment variables**, **Add a variable**. New experience: search for "environment variables" in **Manage**. Add these to the project, not to the whole team, each with the same value for all deploy contexts. Leave **Contains secret values** unticked: both values are public by design, they are part of the page every visitor's browser loads, and marking them secret makes Netlify stop the build when it finds them there.
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://<project reference>.supabase.co` (the project reference is in step 3.3);
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = the **publishable** key (step 3.4, it starts with `sb_publishable_`). **Never the secret key**, which starts with `sb_secret_`;
   - Add nothing else. Leave `NEXT_PUBLIC_VAPID_PUBLIC_KEY` out: push is mocked on staging (step 6.2), and without it Settings says push is not set up. Never add `KIGANTO_TEST_SIGN_IN`: the test sign-in must stay off on this public site. The app refuses it on Netlify even if it is set, and every deploy checks that it is off.
7. **Project ID.** **Project configuration**, **General**, **Project details**, **Project information**: copy the **Project ID** into the password manager as `NETLIFY_SITE_ID`. New experience: **Manage**, the **App ID** below the app name. It is the same value.
8. **Deploy token.** Your avatar, **User settings**, **Applications**, **Personal access tokens**, **New access token**. Name it `kiganto-os staging deploy`, choose an **Expiration** of about 90 days, click **Generate token**, and copy it once into the password manager as `NETLIFY_AUTH_TOKEN`. Put a reminder in your calendar to renew it.
   - The token acts as your whole Netlify account, not one project. So keep nothing but staging in this account: if production ever goes on Netlify, it needs a **separate** account (P5-T06).
   - Resetting the Netlify password cancels the token. Make a new one and update the GitHub secret (step 4).

### 3. Supabase values for CI

1. The CI token comes from a **separate Supabase user that belongs only to the staging organisation**, never from your own account.
   - **Why:** a Supabase access token can do everything its user can do, in every organisation and project that user is a member of. It is not limited to one project. Your own account will also be in the production organisation (P5-T06), so a token made from it would open production too. The token sits in GitHub, where a person who can change the deploy workflow could reach it. A token from a user who is only in the staging organisation can, at worst, touch staging.
   1. Make the CI user: in a private browser window, sign up at [supabase.com/dashboard](https://supabase.com/dashboard) with a company mailbox you control that is not your own login (for example a group address for CI). Save its password in the password manager and turn on two-factor sign-in (**Account preferences**, **Security**).
   2. In your own account: the `Kiganto Global` organisation that holds `kiganto-os-staging` (docs/10 step 7), **Settings**, **Team**, **Invite**: the CI user's address, role **Administrator** (the deploy changes Auth settings and function secrets, which **Developer** cannot). Accept the invitation in the private window.
   3. Never invite the CI user to any other organisation. Production (P5-T06) must be created in a **separate organisation** that the CI user is not a member of; this step only protects production while that holds.
   4. Signed in as the CI user: your avatar, **Account preferences**, **Access Tokens**, **Generate new token**. Name it `kiganto-os GitHub deploy`. Copy it once into the password manager as `SUPABASE_ACCESS_TOKEN`. Revoke it at once if it ever leaks.
2. The database password from docs/10 step 7.4 is `STAGING_DB_PASSWORD`. If it is lost: project `kiganto-os-staging`, **Project Settings**, **Database**, **Reset database password**.
3. The project reference from docs/10 step 7.5 is `STAGING_PROJECT_REF`: exactly 20 lower-case letters and digits. Copy it from the address bar as it is; the deploy refuses anything else.
4. **Project Settings**, **API Keys**: the **publishable** key (`sb_publishable_…`) is `STAGING_SUPABASE_PUBLISHABLE_KEY`.

### 4. GitHub Actions secrets and one variable

The repository is public for now, and on a public repository GitHub Free includes environments and branch rules. Use both: then only the `staging` branch can read the secrets, and nobody can push to that branch directly.

1. Open the repository on GitHub, then **Settings**, **Environments**, **New environment**. Name it exactly `staging` and click **Configure environment**.
   - **Deployment branches and tags**: choose **Selected branches and tags**, **Add deployment branch or tag rule**, type `staging`, and add it.
   - Leave **Required reviewers** off. Each deploy has three jobs that use the environment, so a person would have to approve three times; the branch rule in step 9.6 already puts a check before every deploy.
2. On the same page, under **Environment secrets**, click **Add environment secret** once for each row. Type the name exactly; paste the value from the password manager.

   | Name | Value from |
   |---|---|
   | `SUPABASE_ACCESS_TOKEN` | step 3.1 |
   | `STAGING_DB_PASSWORD` | step 3.2 |
   | `STAGING_PROJECT_REF` | step 3.3 |
   | `STAGING_SUPABASE_PUBLISHABLE_KEY` | step 3.4 (used by the smoke checks) |
   | `NETLIFY_AUTH_TOKEN` | step 2.8 |
   | `NETLIFY_SITE_ID` | step 2.7 |

   That is six secrets. They must **not** also be under **Settings**, **Secrets and variables**, **Actions**, **Repository secrets**: a workflow on any branch could read them there. If you added them there before, delete those copies. If any secret whose name starts with `VERCEL_` is there from an earlier version of this page, delete it, and delete the token on Vercel.

3. **Settings**, **Secrets and variables**, **Actions**, the **Variables** tab, **New repository variable**: name `STAGING_APP_ORIGIN`, value the staging origin from step 1 (for example `https://kiganto-os-staging.netlify.app`, no `/` at the end).

4. **Outside contributors.** **Settings**, **Actions**, **General**, **Approval for running fork pull request workflows from contributors**: choose **Require approval for all external contributors** and save. Read a stranger's change before you approve its run.
5. **Protect `main`.** **Settings**, **Rules**, **Rulesets**, **New ruleset**, **New branch ruleset**:
   - **Ruleset Name** `main`, **Enforcement status** **Active**, **Bypass list** empty;
   - **Target branches**, **Add target**, **Include by pattern**: `main`;
   - tick **Restrict deletions**, **Block force pushes**, and **Require a pull request before merging** with **Required approvals** 0 (nobody can approve their own pull request);
   - tick **Require status checks to pass**, **Add checks**, and add these seven by name:
     - `Web (lint, format, typecheck, unit tests, build)`
     - `Spec check and key guard`
     - `Edge functions (deno check and test)`
     - `Local Supabase, database tests`, `Local Supabase, e2e 1/3`, `Local Supabase, e2e 2/3` and `Local Supabase, e2e 3/3`

     Leave **Require branches to be up to date before merging** unticked;
   - click **Create**.
   - **Do not protect `p1-foundation` this way.** The coordinator pushes reviewed merges and log entries straight to it, and a pull request rule would stop that. `staging` gets the same rule in step 9.6, once it exists.

**If the repository becomes private again while on GitHub Free**, the environment, its secrets and both branch rules stop working at once: anyone with write access can push to `main` and `staging`, and the next deploy stops with "Not set: ...". Either move to GitHub Team first (planned for P5-T06), which keeps all of it, or add the six secrets again as **repository secrets** and accept that anyone with write access can reach them.

The action logs of a public repository are public too. The workflow prints names and addresses, never a secret. After the first deploy, read the log of **Build and publish** once to confirm that Netlify's tool does the same.

### 5. The environment mark on the staging database

The mark is one row in the database that says "staging". It is written once, by hand, before the first deploy.

1. Supabase, project `kiganto-os-staging`, **SQL Editor**, **New query**. Look at the project's name at the top once more, then run:

   ```sql
   create schema if not exists kiganto_environment;
   create table if not exists kiganto_environment.mark (
     only_one boolean primary key default true check (only_one),
     name text not null check (name in ('staging', 'production')));
   insert into kiganto_environment.mark (name) values ('staging');
   ```

   It worked when it says "Success. No rows returned". If Supabase first warns that the new table has no row level security, run it anyway: the first deploy turns that on, and until then the table holds only this one word.
2. Check it. Run:

   ```sql
   select (select name from kiganto_environment.mark) as environment,
          coalesce(current_setting('app.settings.jwt_secret', true), '') = '' as jwt_secret_not_set;
   ```

   Expected: `staging` and `true`. If the second one is `false`, tell the coordinator: only Supabase itself can take that setting away.
3. If something else came:
   - **"violates check constraint"**: a typing mistake. Only the words `staging` and `production` are accepted, in small letters. Correct the word and run the whole block again.
   - **"duplicate key value"**: the mark is there already. Run the check of line 2.
   - **The check shows `production`**: the wrong one of the two words. First make sure that this is the staging project. Then: `update kiganto_environment.mark set name = 'staging';` Never do this in the production project: nobody ever changes the mark there (docs/12 part 2).

The workflow's first step refuses to touch a database that is not marked `staging`, so this step is also what stops a wrong project reference from being migrated or seeded. The background jobs and the guard in front of the made-up data look at the same mark.

### 6. Edge Function secrets

1. Supabase, **Edge Functions**, **Secrets** (or **Manage secrets**). Add:
   - `APP_URL` = the staging origin, exactly as in step 1;
   - `CRON_SECRET` = a new random value. Make it in PowerShell on your own machine and copy it straight into the password manager:

     ```powershell
     $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join ''
     ```

2. Do **not** set `LIVE_CALLS`. Without it every email, push and WhatsApp send on staging is mocked: the staging people are fictional `kigantoglobal.test` addresses. It is one switch for the whole project: turning it on for email also turns on every sync that has a token in Vault (docs/08). Brevo needs nothing here: no account, no key, no webhook. Its steps are for production (docs/12, part 11).
3. `CRON_SECRET` and the Vault value in step 7 must always be the same; change them together.

#### Lead intake (optional)

The website form and Meta lead ads (P2-T09, [docs/08](08-integrations.md#lead-intake-website-form-and-meta-lead-ads)). Without these secrets the function refuses every caller; nothing else depends on it. Names only here; make each value as for `CRON_SECRET`, with a different value for each.

1. **Website form:** `WEBSITE_LEAD_SECRET`. Give the same value to the website's server, through the password manager. The address is `https://<project reference>.supabase.co/functions/v1/lead-intake/website`.
2. **Meta lead ads:** `META_APP_SECRET` (Meta app, **App settings**, **Basic**), `META_LEADS_VERIFY_TOKEN`, and `META_LEADS_PAGE_IDS` = the ids of Kiganto's own Facebook pages, with commas between them (not a secret; no client pages). In the Meta app, **Webhooks**, **Page**, field `leadgen`: callback address `https://<project reference>.supabase.co/functions/v1/lead-intake/meta` and the same verify token.
3. **Reading the Meta leads, production only:** `META_LEADS_ACCESS_TOKEN` (a page token with `leads_retrieval`) and `LIVE_CALLS` = `1`. `LIVE_CALLS` also turns on email, push and Google Calendar where their own secrets are set.

### 7. Vault secrets

1. Supabase, **Integrations**, **Vault**, **Secrets**, **Add new secret**, twice:
   - name `kiganto_functions_url`, secret `https://<project reference>.supabase.co/functions/v1`;
   - name `kiganto_cron_secret`, secret: the same value as `CRON_SECRET` (step 6).
2. The settings check compares the two through their digests and prints only "match" or "differs".
3. Provider tokens go here too, later, each under a name that starts with `integ_` (docs/08, "How to connect a provider").
4. **Google Sheets on staging:** follow docs/12 part 11, "Google Sheets, step by step", with a service account of its own (`kiganto-sheets-staging`) and a made-up sheet. Never share a real sheet with the staging address. It needs `kiganto_functions_url` and `kiganto_cron_secret` from above, and `LIVE_CALLS` = `1`.

### 8. Google off and no accounts yet

docs/10 step 8.8 may already have turned Google on in the staging project, before the hook that decides who may sign in existed there. Until step 10, Google must be off:

1. Supabase, project `kiganto-os-staging`, **Authentication**, **Sign In / Providers**, **Google**. If it is on, turn it off and click **Save**. Keep the client ID and secret in the password manager; step 10 needs them again.
2. **SQL Editor**, **New query**. Run:

   ```sql
   select count(*) from auth.users;
   ```

   Expected: `0`. If it is more than 0, stop and tell the coordinator the number (not the addresses): those accounts were made before the hook could check them.

### 9. The `staging` branch and the first deploy

1. Wait until the coordinator says P1-T27 is merged into `p1-foundation`. Then bring everything into `main` once. GitHub shows the **Run workflow** button only for workflows that are on `main`, and steps 1.3, 9.5 and 12 need it. This deploys nothing. In **Pull requests**, in this order:
   - open pull request **#2** (`p1-foundation` into `p0-setup`), click **Ready for review**, wait until its checks are green, then **Merge pull request** and **Confirm merge**. **Do not click "Delete branch"**: `p1-foundation` is still in use;
   - open pull request **#1** (`p0-setup` into `main`), wait until its checks are green again, then merge it the same way;
   - check: **Actions** now lists **Deploy staging** on the left, and opening it shows **Run workflow**. Do not run it yet.
2. GitHub, the repository, **Code**, the branch menu, **View all branches**, **New branch**: name `staging`, source `p1-foundation`. Click **Create new branch**. This push starts the first deploy.
3. Open **Actions**, **Deploy staging**, and the new run. It takes about 40 minutes: CI (about 30), then **Migrate the staging database and pin its settings**, **Deploy web/ to Netlify**, **Smoke checks and the settings check**.
4. Expected at the end: every job green. In the last job, `WARN` lines are fine at this point: "Google is off" (step 10), "nobody linked yet" (step 11), and "missing or weak ..." with the name of a security header on `/brands`, `/auth/no-such-page` or `/sw.js`. Send that last one to the coordinator: Netlify answered without the app's headers there. The sign-in page itself is checked strictly.
5. If a step fails, first look at **which job** failed. The jobs run in order, and an earlier one is not undone when a later one fails:

   | Failed job | What is live now | What to do |
   |---|---|---|
   | **Migrate the staging database and pin its settings** | The app is unchanged. Some migrations and edge functions may already be new | Fix the cause, then **Re-run failed jobs**: what is applied already is skipped |
   | **Deploy web/ to Netlify** | The database is new, the app is still the old version, and nothing was checked | Fix the cause, then **Re-run failed jobs**. Do not undo the database |
   | **Smoke checks and the settings check** | The new version is already live for everyone | Fix the cause soon. If the sign-in page or the test sign-in is the problem, make the project private (step 2.5) until it is fixed |

   Then read the `FAIL` line: it names the setting and the step of this page. Common ones:
   - `WARN db no kiganto cron jobs`: the background jobs were not scheduled. First run the check of step 5: the mark must say `staging`. Then run the block under **Repair** in `docs/runbook.md`, Background jobs, in the **SQL Editor**. It puts every job back and is safe to repeat. Then **Re-run all jobs**.
   - "Not set: ..." names a GitHub secret or variable that is missing or misspelt: add it (step 4), then **Re-run failed jobs**.
   - **Build and publish** stops with a message about signing in, access or the project not being found: the token has expired or was copied wrongly (step 2.8), or `NETLIFY_SITE_ID` is wrong (step 2.7). Update the GitHub secret, then **Re-run failed jobs**.
   - `/login answered 401` (or any number but 200): the project is still private (step 2.5), the month's allowance is used up and Netlify has paused it (see "The Netlify free plan" below), or the address in `STAGING_APP_ORIGIN` is wrong (steps 1 and 4.3).
   - "/login is not the Kiganto OS page": the project's address and `STAGING_APP_ORIGIN` differ. Correct the `STAGING_APP_ORIGIN` variable (step 4.3) and `APP_URL` (step 6) to match the project, then **Re-run all jobs**. If it is the project's name that must change, follow the order in step 1.3.
   - "/login says sign-in is not set up": the two Supabase values are missing on Netlify (step 2.6). Add them, then **Re-run all jobs**: they are read when the app is built.
   - "inserted before the last migration": a migration sorts before one already applied. Ask the coordinator; the run can be started by hand (**Run workflow**, branch `staging`, tick `include_all`).

   **Before a deploy that brings the brand rules (P2-T01, P2-T10) to a database that already has brands**, run this in the **SQL Editor**. It only reads:

   ```sql
   select 'health without a reason' as problem, count(*) from public.brands
    where health in ('amber', 'red')
      and coalesce(health_reason, '') !~ '[^[:space:]\u00a0\u1680\u2000-\u200b\u2028-\u202f\u205f\u3000\ufeff]'
   union all
   select 'health reason over 500 characters', count(*) from public.brands
    where health in ('amber', 'red') and char_length(health_reason) > 500
   union all
   select 'member who ends before they start', count(*) from public.brand_members where to_date < from_date
   union all
   select 'link that is not a plain https address', count(*) from public.brand_links
    where url !~* '^https://[^/?#@[:space:]\\]+([/?#][^[:space:]]*)?$';
   ```

   Every count must be 0. The first, third and fourth stop the migration. The second lets it pass, but then every later change to that brand is refused until its reason is shortened. If a count is not 0, send the names of the problems to the coordinator, not the rows.
6. **Protect `staging`** now that the branch exists: repeat step 4.5 with the name `staging` and the pattern `staging`. From now on, staging changes only through a pull request from `p1-foundation` into `staging` with green checks. Except in step 1.3, do not change Auth URL settings, hooks, providers or Realtime "Allow public access" by hand: the next deploy puts the pinned values back. Google is the one exception: you turn it on in step 10, and the deploy leaves it as it is.

### 10. Google sign-in on staging

The first deploy has turned on both Auth hooks (`before_user_created`, and `drop_email`, which sends no auth email at all on staging). Check, then turn Google on:

1. Supabase, **Authentication**, **Hooks**: **Before User Created** is on with `auth_hooks.before_user_created`, and **Send Email** is on with `auth_hooks.drop_email`. No other hook is on (the deploy turns others off and its check fails on one). If either of the two is off, stop: Google must not be on without the first.
2. **Authentication**, **Sign In / Providers**, **Google**:
   - turn Google on;
   - paste the **Kiganto OS staging** client ID and secret from the password manager (docs/10 step 8.6);
   - leave **Skip nonce check** and **Allow users without an email** off;
   - click **Save**.
3. Google Cloud, **Google Auth Platform**, **Clients**, **Kiganto OS staging**: the authorised redirect URI is exactly `https://<project reference>.supabase.co/auth/v1/callback`.

### 11. The Founder on staging and the live checks

1. Supabase **SQL Editor**: give the seeded Founder row your real work address (staging only; never in the repository, G-13):

   ```sql
   update public.people set work_email = '<you>@kigantoglobal.com' where work_email = 'asha.test@kigantoglobal.test';
   ```

2. Open the staging origin in your browser. On `/login`, click **Sign in with Google**:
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
5. **Sign-in address:** `select ip from public.audit_log where action = 'sign_in' order by id desc limit 1;` shows your own public address (search "what is my IP" to compare), not a Netlify or Supabase address (P1-T06 L-2). If it does not, tell the coordinator; sign-in still works.
   - **A forged address must not get through.** Install a browser extension that adds request headers (for example ModHeader), and add `x-nf-client-connection-ip` with the value `203.0.113.9` for the staging origin only. Sign out, sign in again and run the same query. It must still show your own address. If it shows `203.0.113.9`, tell the coordinator: the address in the sign-in log cannot be trusted on Netlify. Remove the extension afterwards.
6. **Secure cookie:** in the browser's developer tools, **Application**, **Cookies**, the staging origin: the `sb-…-auth-token` cookie has **Secure** ticked.
7. Tell the coordinator the results (yes or no for each), never a value from the password manager.

### 12. The ban check

1. GitHub **Actions**, **Deploy staging**, **Run workflow**: branch `staging`, tick **ban_probe**, click **Run workflow**.
2. The last job prints `ok   ban probe: a linked person reads as themselves, and as nobody once banned (rolled back)`. The probe runs inside one transaction that always ends in an error, so nothing it does is kept (P1-T06s I-3).

## The Netlify free plan

Checked on 25 December 2026 against Netlify's own pages (links below). Plans change, so look again before relying on a number.

- **Company use is allowed.** Vercel's free plan does not allow it, which is why staging is on Netlify (user decision, 24 December 2026). [Source](https://www.netlify.com/solutions/web-applications/)
- **300 credits a month, and no way to buy more on the free plan.** Each successful publish costs 15 credits, so at most 20 a month before any visits are counted. Visits use the rest: 20 credits per GB sent, 10 per GB-hour of server time, 2 per 10,000 requests. A failed deploy costs nothing. So merge into `staging` in batches, not for every small change. [Source](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/)
- **When the credits run out, staging stops until the next billing month.** Visitors see "Site not available", and nothing new can be published. Netlify emails at 50%, 75%, 90% and 100%. No data is lost: the data is in Supabase. A stranger can cause this too: anyone's visits to the public address use the same credits. A paid plan ends the pause; payment is the Founder's decision, never an agent's. [Source](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/)
- **Staging is open to the internet.** On the free plan the only login wall is "private", which lets in the account owner alone, and there is no password option. Anyone who finds the address sees the sign-in page and nothing more: only a company Google account of a person in `people` gets in, the test sign-in is off, and the database checks every request. Keep only fictional data on staging. [Source](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/)
- **Old versions may stay reachable.** Every publish also gets its own permanent address (`https://<deploy id>--<name>.netlify.app`). After the second deploy, open the first one's address from the project's **Deploys** list in a private window. If it opens, delete the older deploys there after every security fix.
- **Netlify's Next.js adapter is pinned** to the version in `web/package.json`, so a new release cannot run beside the deploy token unreviewed. Netlify advises against pinning, so update it together with Next.js.
- **The server part runs in the United States.** New projects run in Ohio, and choosing a region needs a paid plan. The database is in Mumbai, so pages on staging can be slower than production will be. Do not judge speed on staging. [Source](https://docs.netlify.com/build/functions/configuration/)
- **A "Powered by Netlify" badge** shows in the corner of public pages. On a free account made after 30 October 2026 it cannot be turned off. It is harmless. [Source](https://docs.netlify.com/manage/projects/powered-by-netlify-badge/)

## Notes

- **Mail on staging.** No auth email leaves staging: the Send Email hook `auth_hooks.drop_email` drops every one (magic links, recovery, email change, confirmations). Nothing there needs one: staff use Google. This closes P1-T06 security L-5 and R2-I1. App notifications stay mocked while `LIVE_CALLS` is unset (the check warns if it is set).
- **Sign-in methods on staging.** Google only. The email provider (the fictional test sign-in) stays off, pinned by `scripts/staging-settings.mjs`, until a task adds staging e2e and turns it on there (P1-T23 security L-3).
- **People imports** take at most 150 rows per file on the people sheet (other sheets 2,000), so one file stays well inside the hosted 8 s statement timeout. Split larger files.
- **The local stack** (`supabase start`) is started only from the checkout that holds `supabase/.env` (P1-T06g S-1). Staging is never started locally.
- **What the deploy checks every time** (`scripts/README.md`): exposed schemas, public Realtime channels refused, the app is up and public, the security headers, no open redirect, the test sign-in off, every pinned Auth setting, no Auth hook but the two, no other sign-in provider, Realtime private only, the environment mark, `jwt_secret` unset, Vault and function secrets present and matching, cron jobs scheduled, and that the access check can read bans.
