# Production setup and go-live

This page takes you from "staging works" to "the company uses the panel". It lists what to create, where to click, what to type into which box, what it costs, and in which order. The code side is ready: `.github/workflows/deploy-prod.yml` publishes to production, and `.github/workflows/backup.yml` copies the database every night. Both stay **off** until you switch them on here.

> **Never paste a secret into chat, LOG.md, a report, an issue or a commit.** A secret is a password, a token or a private key. Secrets go in exactly two places: the password manager, and the screen this page names. When you report back, say "done" and give names only. The project reference, the panel's address and the publishable key are not secrets.

**The database now, the web host later?** Then start with [docs/13](13-real-database-panel-on-this-pc.md): the real database with the panel on your own PC. Its last part says how this page goes on from there.

Words used here:

- **Deploy:** put a new version of the panel live.
- **Repository:** the project's code on GitHub.
- **Migration:** a file that changes the shape of the database, for example a new table.
- **Edge function:** a small program that runs at Supabase, for example the one that sends emails.
- **Background job:** something the database starts by itself at set times, for example the alert check every 15 minutes.

## The order

| Part | What                                       | Who                                                   |
| ---- | ------------------------------------------ | ----------------------------------------------------- |
| 1    | Decide first                               | Founder                                               |
| 2    | The production database                    | Founder or IT                                         |
| 3    | The web host and the panel's address       | Founder or IT; then wait for the DNS record           |
| 4    | Google sign-in for production              | Workspace admin                                       |
| 5    | Keys for the server part                   | IT                                                    |
| 6    | GitHub                                     | IT                                                    |
| 7    | Backups                                    | Founder and IT                                        |
| 8    | The first deploy                           | Founder approves                                      |
| 9    | The first people and the first sign-in     | Founder, HR, IT                                       |
| 10   | Your data                                  | Founder, Business Head, HR, Finance, Account Managers |
| 11   | Email, phone notifications and connections | IT, Ads lead                                          |
| 12   | Go-live day                                | Founder                                               |
| 13   | Day one and week one                       | IT, everyone                                          |

**Every part ends with "It worked when".** Do not go on before that is true.

**What costs money** (each marked with **Costs money** where it comes up): Supabase Pro in part 2, the web host in part 3, storage above 10 GB in part 7, WhatsApp messages in part 11. Nothing else on this page does.

**What must be decided before you pay for anything:** the table in part 1, above all the web host, the address and whether the repository stays public.

Do the parts in this order. One exception: ask for the Google Ads and Meta approvals of part 11 now (Q-23, Q-24). Other companies decide how long they take, and it can be weeks.

## What it costs

Prices were read on 26 December 2026 on the pages linked here. They are in US dollars, without tax, and they change: look again before you pay. **Paying is the Founder's decision (Q-31), never an agent's.**

| What                                                                         | Plan                                | A month                                                                                                      | Source                                                                |
| ---------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Supabase, production                                                         | Pro                                 | $25. Includes one small server ($10 of credit), 8 GB of database, 100 GB of files, daily backups kept 7 days | [Supabase pricing](https://supabase.com/pricing)                      |
| Web host                                                                     | Vercel Pro (default here)           | $20 for a developer seat, with $20 of usage included                                                         | [Vercel pricing](https://vercel.com/pricing)                          |
|                                                                              | or Netlify Pro                      | $20, with 3,000 credits                                                                                      | [Netlify pricing](https://www.netlify.com/pricing/)                   |
| Second backup                                                                | Cloudflare R2 (default here)        | $0 up to 10 GB; above that about 2 cents a GB                                                                | [R2 pricing](https://developers.cloudflare.com/r2/pricing/)           |
| GitHub                                                                       | Free while the repository is public | $0                                                                                                           | [GitHub pricing](https://github.com/pricing)                          |
|                                                                              | Team, only if it becomes private    | $4 a person                                                                                                  | same page. Read part 1, decision 2 first                              |
| Restore to any minute (optional, Q-29)                                       | Supabase add-on                     | about $100 for 7 days of history                                                                             | [Supabase backups](https://supabase.com/docs/guides/platform/backups) |
| Error monitoring (optional)                                                  | Sentry                              | $0 for one user, $29 for a team                                                                              | [Sentry pricing](https://sentry.io/pricing/)                          |
| Email (Brevo, Q-03)                                                          | free, or a paid plan                | $0 for 300 emails a day with "Sent with Brevo" under each; a paid plan before clients get reports            | [Brevo pricing](https://www.brevo.com/pricing/)                       |
| WhatsApp (later, Q-27)                                                       | for each message                    | see Meta's rate card for India                                                                               | docs/08                                                               |
| Google and Meta connections, the address                                     | existing                            | $0                                                                                                           | docs/07 §11                                                           |

With the defaults that is **about $45 a month**: Supabase and one Vercel seat. Brevo's paid plan comes on top.

**The size of the database server.** The server inside the $25 is the size Micro, with 1 GB of memory. The next size, Small, has 2 GB and costs about $5 a month more ([Supabase, compute](https://supabase.com/docs/guides/platform/compute-and-disk), read on 27 December 2026). **Advice: take Small from go-live day on.** In our test one busy connection to the database grew to about 120 MB, and the panel keeps several open. Change it in the project's settings under **Infrastructure**; the panel is away for about two minutes. It can be made smaller again in the same place.

## Part 1. Decide first

| #   | Question                                                                                                                                                                                                                                                                                                                                           | Default used on this page                                                                                                                                                                                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Which web host?** The panel runs on both.                                                                                                                                                                                                                                                                                                        | **Vercel Pro.** It can run the pages in Mumbai, next to the database (`web/vercel.json` says so already). Netlify also works; its differences are at the end of part 3.                                                                   |
| 2   | **Does the repository stay public?** Your approval before each deploy (Q-06) is a GitHub feature that needs a **public** repository, or GitHub's Enterprise plan. On the Team plan a private repository has no approval button ([GitHub's page](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)). | **Stays public** for now. The repository holds no secrets, no client data and no real names of staff. If you make it private on Team, deploys to production **stop**: the deploy checks that the approval exists before it does anything. |
| 3   | **Which address?** (Q-05, answered)                                                                                                                                                                                                                                                                                                                          | `os.kiganto.com`                                                                                                                                                                                                                          |
| 4   | **Who approves a deploy?** (Q-06, answered)                                                                                                                                                                                                                                                                                                        | The Founder; the Business Head is the backup                                                                                                                                                                                              |
| 5   | **Where do the nightly copies go?** (Q-29)                                                                                                                                                                                                                                                                                                         | Cloudflare R2, kept 8 weeks. Any storage that speaks "S3" works, for example Amazon S3 in Mumbai                                                                                                                                          |
| 6   | **Restore to any minute?** (Q-29)                                                                                                                                                                                                                                                                                                                  | Not at the start. With daily backups, at worst one day of work is lost. If that is too much, buy the add-on before go-live                                                                                                                |
| 7   | **Who answers questions about personal data?** (Q-30)                                                                                                                                                                                                                                                                                              | The Founder. Confirm the retention periods with your legal adviser                                                                                                                                                                        |

Write the answers in `QUESTIONS.md`, or tell the coordinator.

**What the panel cannot take over from before.** Read this before you plan the date:

- **A contract that began before 2010**, or one without a number, is refused.
- **What was delivered before.** What clients have signed can be loaded, but it counts from the day of the load. Earlier months stay empty.
- **A change of what a client signed, agreed after the load,** does not come from a file. It goes through a deal and its approval, like any new agreement.

It worked when: the seven answers are written down, and somebody owns each of the parts below.

## Part 2. The production database

1. **A separate organisation.** **Costs money** (Pro). In [supabase.com/dashboard](https://supabase.com/dashboard), with your own account: the organisation menu at the top left, **New organization**. Name `Kiganto Global Production`, type **Company**, plan **Pro**. Add the company card.
   - Why separate: the staging deploy key works for a whole organisation. If production were in the same one, a leak on staging would open production.
   - Never invite the staging CI user (docs/11 step 3) to it.
2. **The project.** **New project**: name `kiganto-os-prod`, region **South Asia (Mumbai)**.
   - For the database password click **Generate a password**. If it holds anything but letters and digits, generate again: signs like `@` and `/` cause trouble later. Save it in the password manager as `PROD_DB_PASSWORD`.
3. **Mark it as production.** Do this now, before anything else touches the database: every deploy and every backup looks at this mark first, and refuses without it. The mark is one row in the database. **SQL Editor**, **New query**. Look at the project's name at the top once more, then run:

   ```sql
   create schema if not exists kiganto_environment;
   create table if not exists kiganto_environment.mark (
     only_one boolean primary key default true check (only_one),
     name text not null check (name in ('staging', 'production')));
   insert into kiganto_environment.mark (name) values ('production');
   ```

   It worked when it says "Success. No rows returned". If Supabase first warns that the new table has no row level security, run it anyway: the first deploy turns that on, and until then the table holds only this one word. Now check. Expected: `production` and `0`.

   ```sql
   select (select name from kiganto_environment.mark) as environment, (select count(*) from auth.users) as accounts;
   ```

   If something else came:
   - **"violates check constraint"**: a typing mistake. Only the words `staging` and `production` are accepted, in small letters. Correct the word and run the whole block again.
   - **"duplicate key value"**: the mark is there already. Run the check.
   - **The check shows `staging`**: the wrong one of the two words. Only now, before the first deploy: `update kiganto_environment.mark set name = 'production';`

   **After the first deploy nobody ever changes or deletes this row.** It keeps the made-up people out, keeps the test sign-in shut, and lets the background jobs, the deploy and the backup run.

4. **Close the other way in.** **Authentication**, **Sign In / Providers**: turn **Email** off and save. A new project accepts sign-ups by email until you do this. Google stays off too until part 9.
5. **Note four values.** They are not secrets, but each has its place:

   | Call it                         | Where to find it                                                                                                                          |
   | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
   | `PROD_PROJECT_REF`              | the 20 letters and digits after `/project/` in the address bar                                                                            |
   | `PROD_DB_POOLER_HOST`           | **Connect** (top of the page), **Session pooler**: the part between `@` and `:5432`. It looks like `aws-1-ap-south-1.pooler.supabase.com` |
   | `PROD_SUPABASE_PUBLISHABLE_KEY` | **Project Settings**, **API Keys**: the **publishable** key, it starts with `sb_publishable_`. **Never** the secret key, `sb_secret_`     |
   | the project's address           | `https://<project reference>.supabase.co`                                                                                                 |

6. **A user for the deploy.** As on staging (docs/11 step 3), but with its own mailbox: in a private browser window make a second Supabase account, for example with a group address for CI, with two-factor sign-in. Invite it to `Kiganto Global Production` **only**, role **Administrator**. Signed in as that user: avatar, **Account preferences**, **Access Tokens**, **Generate new token**, name `kiganto-os production deploy`. Save it as `PROD_SUPABASE_ACCESS_TOKEN`.
7. **Backups.** **Database**, **Backups**: the page says daily backups are on. The first one appears after the first night.

It worked when: the check in line 3 says `production` and `0`, **Email** is off, and the password manager holds `PROD_DB_PASSWORD` and `PROD_SUPABASE_ACCESS_TOKEN`.

## Part 3. The web host and the panel's address

These steps are for Vercel. Its screens change; if a setting is not where this page says, use the search box in **Settings**.

1. **Costs money** (Pro). Sign up at [vercel.com](https://vercel.com) with the shared IT admin account and make a **new team** on **Pro**, for production only. Two-factor sign-in on.
2. **Add New**, **Project**, **Import** next to the Kiganto OS repository. If it is not listed, **Adjust GitHub App Permissions** and allow this one repository only.
   - **Root Directory:** `web`. **Framework Preset:** Next.js.
   - Add no variables yet. Click **Deploy**. This first build may fail; that is fine, and nobody can sign in to it.
3. In the project, **Settings**:
   1. **Git**, **Ignored Build Step**: **Don't build anything**, **Save**. Only the GitHub workflow may publish. Otherwise Vercel would publish by itself, without the approval and before the database is ready.
   2. **Functions**, **Function Region**: Mumbai, `bom1`.
   3. **Environment Variables**, for **Production** only:

      | Name                                   | Value                                |
      | -------------------------------------- | ------------------------------------ |
      | `NEXT_PUBLIC_SUPABASE_URL`             | the project's address from part 2    |
      | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the publishable key from part 2      |
      | `NEXT_PUBLIC_VAPID_PUBLIC_KEY`         | the **public** phone key from part 5 |

      Never add `KIGANTO_TEST_SIGN_IN`. The app refuses it here, and every deploy checks that.

   4. **General**: copy the **Project ID** into the password manager as `VERCEL_PROJECT_ID`. Team **Settings**, **General**: the **Team ID** is `VERCEL_ORG_ID`.
4. Avatar, **Account Settings**, **Tokens**, **Create Token**: name `kiganto-os production deploy`, only this team, expiry 90 days. Save it as `VERCEL_TOKEN`, and put a reminder in your calendar a week before it ends.
5. **The address.** Project **Settings**, **Domains**, **Add Existing**: type `os.kiganto.com`. Vercel shows one DNS record of the type **CNAME**. Whoever manages the domain (Q-05) enters it exactly as shown, where the domain's DNS records are kept. Change nothing else there: email runs on the other records.
   - Wait until Vercel shows the domain as valid. It can take a few hours.
   - Write down the panel's address: `https://os.kiganto.com`, with nothing after it. This is `PROD_APP_ORIGIN`.

**If you choose Netlify instead:** use a **separate Netlify account**, not the staging one, on the Pro plan. Make the project as in docs/11 step 2, with production's values and the project set to **Public**. Choose a functions region near Mumbai if your plan offers it. The secrets are then `PROD_NETLIFY_AUTH_TOKEN` and `PROD_NETLIFY_SITE_ID`, and `PROD_WEB_HOST` in part 6 is `netlify`.

It worked when: Vercel shows the domain as valid, the three variables are there for **Production**, and `VERCEL_TOKEN`, `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` are in the password manager.

## Part 4. Google sign-in for production

1. [console.cloud.google.com](https://console.cloud.google.com), project `kiganto-os`, **Google Auth Platform**, **Audience**: it says **Internal**. Then only your Workspace accounts can even try.
2. **Clients**, **Create client**, **Web application**, name `Kiganto OS production`.
   - Authorised redirect URI: `https://<project reference>.supabase.co/auth/v1/callback`, with **production's** reference.
3. Save the client ID and secret in the password manager. Do **not** enter them in Supabase yet: that is part 9, after the first deploy. The check that decides who may sign in comes with that deploy.

It worked when: the client `Kiganto OS production` shows production's address, and both values are in the password manager.

## Part 5. Keys for the server part

1. Make a random value in PowerShell on your own computer, and copy it straight into the password manager as `CRON_SECRET`. Make a new one for production; never use staging's.

   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join ''
   ```

2. Make the pair of keys for phone notifications, also in PowerShell. Save both lines in the password manager. The **public** one also goes to the web host (part 3):

   ```powershell
   node -e "const {publicKey,privateKey}=require('crypto').generateKeyPairSync('ec',{namedCurve:'P-256'});const p=publicKey.export({format:'jwk'}),d=privateKey.export({format:'jwk'});console.log('VAPID_PUBLIC_KEY ',Buffer.concat([Buffer.from([4]),Buffer.from(p.x,'base64url'),Buffer.from(p.y,'base64url')]).toString('base64url'));console.log('VAPID_PRIVATE_KEY',d.d)"
   ```

3. Supabase, project `kiganto-os-prod`, **Edge Functions**, **Secrets**, add:

   | Name          | Value                                     |
   | ------------- | ----------------------------------------- |
   | `APP_URL`     | the panel's address, exactly as in part 3 |
   | `CRON_SECRET` | from 1                                    |

   Nothing else yet. **Do not set `LIVE_CALLS` before go-live day**: it is the main switch for every email, phone notification and connection. The one exception is Google Sheets before that day: part 11, "Google Sheets, step by step", A 9.

4. **Integrations**, **Vault**, **Secrets**, **Add new secret**, twice. Vault is Supabase's locked drawer; the background jobs read from it.

   | Name                    | Secret                                                 |
   | ----------------------- | ------------------------------------------------------ |
   | `kiganto_functions_url` | `https://<project reference>.supabase.co/functions/v1` |
   | `kiganto_cron_secret`   | the same value as `CRON_SECRET`                        |

   The deploy compares the two and stops if they differ. Change them only together.

It worked when: **Edge Functions**, **Secrets** lists two names, Vault lists two names, and the web host has the public phone key.

## Part 6. GitHub

1. **The approval.** The repository, **Settings**, **Environments**, **New environment**, name exactly `production`, **Configure environment**:
   - tick **Required reviewers**, add the Founder and the Business Head (their GitHub accounts, with read access to the repository), and **Save protection rules**. One of the two is enough for each deploy;
   - leave **Prevent self-review** off if the Founder also starts deploys. If it is on, somebody else has to approve;
   - **Deployment branches and tags**: **Selected branches and tags**, add `main`, and nothing else.
2. In the same environment, **Add environment secret** for each row. Type the name exactly.

   | Name                         | From           |
   | ---------------------------- | -------------- |
   | `PROD_SUPABASE_ACCESS_TOKEN` | part 2, line 6 |
   | `PROD_DB_PASSWORD`           | part 2, line 2 |
   | `VERCEL_TOKEN`               | part 3, line 4 |
   | `VERCEL_ORG_ID`              | part 3, line 3 |
   | `VERCEL_PROJECT_ID`          | part 3, line 3 |

   They must not also be **Repository secrets**: a workflow on any branch could read them there.

3. **Settings**, **Secrets and variables**, **Actions**, **Variables**, **New repository variable**, for each row:

   | Name                            | Value                                  |
   | ------------------------------- | -------------------------------------- |
   | `PROD_APP_ORIGIN`               | the panel's address, no `/` at the end |
   | `PROD_PROJECT_REF`              | part 2, line 5                         |
   | `PROD_SUPABASE_PUBLISHABLE_KEY` | part 2, line 5                         |
   | `PROD_DB_POOLER_HOST`           | part 2, line 5                         |
   | `PROD_WEB_HOST`                 | `vercel` (or `netlify`)                |

   Leave `PROD_DEPLOY` out until part 8. That one switches production deploys on.

4. **The main branch is protected.** docs/11 step 4.5 did this. Check: **Settings**, **Rules**, **Rulesets**, `main` is **Active**, with **Require a pull request before merging** and the seven checks that docs/11 step 4.5 names: web, spec, edge functions, and `Local Supabase` four times (the database tests, and the browser tests in three parts). If the list still has `Database tests and e2e against local Supabase`, take that one out: it no longer exists, and GitHub would wait for it for ever. From now on `main` changes only through a pull request.
   - The checks of a pull request keep their names. New: after a merge, the checks of `main` run inside **Deploy production**, no longer as a run of their own.

It worked when: the environment `production` shows two reviewers, the branch `main` and five secrets, and **Variables** lists the five names. The first deploy checks all of it and names what is missing.

## Part 7. Backups

Supabase copies the database every day and keeps 7 days. That copy lives in the same Supabase account: if the account is lost or somebody deletes the project, it is gone too. So a second, encrypted copy goes somewhere else every night and stays 8 weeks (56 days).

1. **The lock and its key.** The copies are locked with a public key and open only with the matching private key. In PowerShell:

   ```powershell
   winget install FiloSottile.age
   ```

   Close and reopen PowerShell, then:

   ```powershell
   age-keygen
   ```

   It prints a line `Public key: age1...` and a line `AGE-SECRET-KEY-1...`. Save both in the password manager, in an entry that the **Founder and the Business Head** can both open, and keep the private key on paper in the safe as well.
   - **Without the private key every copy is worthless.** Nobody can make it again, not GitHub and not the coordinator.
   - The private key never goes into GitHub, Supabase or a chat.

2. **The storage place** (Cloudflare R2). **Costs money** above 10 GB. Make an account at [dash.cloudflare.com](https://dash.cloudflare.com) with the company mailbox, two-factor sign-in on. **R2 object storage**, **Create bucket**, name `kiganto-os-backups`, location Asia-Pacific if offered, not public.
   - **Settings** of the bucket, **Bucket lock rules**, **Add rule**: prefix `kiganto-os/production/`, 50 days. Then nobody can delete or change a copy in that time, not even with the key from the next line.
   - **R2** overview, **API Tokens**, **Manage**, create a token: permission **Object Read & Write**, only this bucket. Save **Access Key ID** as `BACKUP_ACCESS_KEY_ID` and **Secret Access Key** as `BACKUP_SECRET_ACCESS_KEY`. The storage address is `https://<account id>.r2.cloudflarestorage.com`.
3. **GitHub**, **Settings**, **Environments**, **New environment**, name exactly `backup`. No reviewers, because it runs at night. **Deployment branches and tags**: `main` only. Secrets of this environment:

   | Name                                                  | Value                                            |
   | ----------------------------------------------------- | ------------------------------------------------ |
   | `PROD_BACKUP_DB_PASSWORD`                             | the same as `PROD_DB_PASSWORD`                   |
   | `BACKUP_ACCESS_KEY_ID` and `BACKUP_SECRET_ACCESS_KEY` | from 2                                           |
   | `STAGING_BACKUP_DB_PASSWORD`                          | the staging database password, for the test in 5 |

4. Repository variables:

   | Name                                              | Value                                               |
   | ------------------------------------------------- | --------------------------------------------------- |
   | `BACKUP_AGE_RECIPIENT`                            | the **public** key, `age1...`                       |
   | `BACKUP_BUCKET`                                   | `kiganto-os-backups`                                |
   | `BACKUP_ENDPOINT`                                 | the storage address from 2                          |
   | `STAGING_BACKUP_REF` and `STAGING_DB_POOLER_HOST` | staging's project reference and session pooler host |
   | `BACKUP_KEEP_DAYS`                                | only if you want another number than 56             |
   | `BACKUP_REGION`                                   | only for Amazon S3, for example `ap-south-1`        |

5. **Try it with staging first:** **Actions**, **Backup**, **Run workflow**, `staging`. Green means: copied, read from start to end, encrypted, stored, downloaded again, opened and compared.
6. **Do the first restore drill** with that copy (docs/runbook.md, Restore drill). Do this before real data comes in: a backup that nobody ever restored may not work.
7. After the first production deploy (part 8), run it once for `production`. Then add the repository variable `BACKUPS` with the value `on`. From then on it runs every night at 02:47 India time, and a missing key makes the run fail instead of staying silent.

**What the copies do not hold:** files that people uploaded into the panel, such as attachments on remarks. Supabase's own daily backup does not hold them either ([Supabase says so](https://supabase.com/docs/guides/platform/backups)). Keep important documents in Google Drive and link them. TODO(user question): should uploaded files be copied as well?

It worked when: the staging run is green, the drill is written into LOG.md, and after part 8 the run for `production` is green too.

## Part 8. The first deploy

1. Everything that should go live is on staging and works there, and gate G-4 is signed (Q-06).
2. Add the repository variable `PROD_DEPLOY` with the value `on`.
3. Make a pull request from `staging` into `main`, wait for the green checks, and merge it. This starts **Deploy production** under **Actions**.
   - While `PROD_DEPLOY` was not on, a merge into `main` ran only the checks. You can also start a deploy by hand: **Run workflow**, branch `main`.
4. After the checks comes **A person must approve, and nothing is missing**. If it is red, its lines name what is missing and the part of this page.
5. GitHub then waits: **Review deployments**. The Founder or the Business Head opens the run, ticks `production`, and clicks **Approve and deploy**. Before you approve, read the list of changes in the pull request, and think of the day: not on a Friday evening, and not while monthly reports go out.
   - If two runs wait, reject the older one.
6. What happens next, in this order: the database mark is checked; migrations; the reference lists (units, departments, services, settings, KPI and alert definitions, never any made-up data); the edge functions; the sign-in settings; a check of all settings; the app; smoke checks from outside.
7. Expected: all green. `WARN` lines are normal at this point for: Google is off, nobody has signed in, `LIVE_CALLS` is not set, email and push are off, no daily backup yet.
8. If a step is red: docs/runbook.md, A deploy went wrong. The short version: fix the cause and use **Re-run failed jobs**. Never undo the database.
9. **Prove that the fence works.** Ask the coordinator to try a direct push to `main` and to show you GitHub's refusal. The next morning, check **Database**, **Backups** in Supabase.

It worked when: all four jobs of **Deploy production** are green, and the panel's address shows the sign-in page.

**What a later deploy changes, and what not.** Names of units, departments, services, KPIs and alert rules come from the code, so a name changed by hand goes back at the next deploy. What people set in the panel stays: settings, alert limits, KPI targets and weights, and role profiles.

**Database and functions go together.** The deploy brings both. If somebody ever installs only the database update by hand, the edge function `attachment-check` has to be deployed right after it: from the update with the chats (`20261231020000_58_chats.sql`) on, it also checks the files that people send in a chat. With the old function files on remarks go on working, but every file in a chat is refused with "could not be checked".

## Part 9. The first people and the first sign-in

Only people who are in the panel can sign in, and at first nobody is. So the first four are entered in the **SQL Editor** of `kiganto-os-prod`. Replace everything in `<...>`. Do not save the query, and never put it in the repository.

```sql
insert into public.people (work_email, full_name, display_name, role, unit_id, department_id, employment_status)
select v.email, v.full_name, v.short_name, v.role::public.app_role, u.id, d.id, 'active'
from (values
  ('<founder>@kigantoglobal.com',       '<full name>', '<short name>', 'founder',       'management', 'management'),
  ('<business head>@kigantoglobal.com', '<full name>', '<short name>', 'business_head', 'management', 'management'),
  ('<hr>@kigantoglobal.com',            '<full name>', '<short name>', 'hr',            'shared',     'hr'),
  ('<it>@kigantoglobal.com',            '<full name>', '<short name>', 'portal_admin',  'shared',     null)
) as v(email, full_name, short_name, role, unit, department)
join public.business_units u on u.code = v.unit
left join public.departments d on d.code = v.department;

update public.people p set manager_id = m.id from public.people m
where (p.role = 'business_head' and m.role = 'founder') or (p.role in ('hr', 'portal_admin') and m.role = 'business_head');

select work_email, role, manager_id is not null as has_manager from public.people order by role;
```

Expected: four rows, and only the Founder without a manager. **Leave these four out of the file of people in part 10:** they are in the panel already, and their rows would be refused.

Then switch Google on:

1. Supabase, **Authentication**, **Hooks**: **Before User Created** is on with `auth_hooks.before_user_created`. If it is off, stop: without it any company account could get in. **Send Email** is off: that one is for staging only.
2. **Authentication**, **Sign In / Providers**, **Google**: on; paste the client ID and secret of `Kiganto OS production`; leave **Skip nonce check** and **Allow users without an email** off; **Save**.
3. The Founder opens the panel's address and clicks **Sign in with Google**. You land on **Overview**. Then the Business Head, HR and IT do the same.
4. Check the refusals: in a private window, sign in with a company account that is **not** in the panel. The page says "This account cannot sign in to Kiganto OS." Try a private Gmail account too: Google itself refuses it.
5. Check the sign-in record. It shows the four, each with that person's own internet address:

   ```sql
   select at, actor_role, ip from public.audit_log where action = 'sign_in' order by at desc limit 5;
   ```

   The Founder sees the same in the panel: **Admin**, **Audit log**, what happened: signed in.

It worked when: four people see their own **Overview**, and an account that is not in the panel is refused.

## Part 10. Your data

**First switch the background jobs off**, so that nobody gets alerts about half-entered data. SQL Editor:

```sql
select cron.alter_job(jobid, active := false) from cron.job where jobname like 'kiganto-%';
```

Do not deploy in this time. If you must, run the line again afterwards.

In the panel: **Admin**, **Imports**, choose the **Sheet**, choose the **CSV file**, **Check file**, read the problems, correct the file, then **Apply**. Nothing is written until every row is right. **Download the … template** on that page gives the empty file; `templates/import/README.md` explains the columns. Keep the filled files in the company's Drive, never in the repository.

### Fill and save a sheet

Do this right from the start; it is what most refused files had wrong.

1. **Before you type or paste**, select all columns and set them to text. Excel: **Home**, the box that says "General", **Text**. Google Sheets: **Format**, **Number**, **Plain text**. Otherwise the spreadsheet changes phone numbers, long numbers and dates by itself.
2. Fill it like this:

   | What                           | Write                                  | Not                                                    |
   | ------------------------------ | -------------------------------------- | ------------------------------------------------------ |
   | A date                         | `2026-12-31`, the year first           | `31/12/2026`, `31 Dec`                                 |
   | An amount                      | `35000` or `35000.50`, in rupees       | `1,25,000`, `₹35000`, `35k`                            |
   | A percentage                   | `18`                                   | `18%`                                                  |
   | A phone number, a UTR          | as text, all digits: `+91 90000 00101` | `9.19E+11`: the last digits are gone, so type it again |
   | Yes or no                      | `true` or `false`                      | `yes`, `x`                                             |
   | Nothing to say                 | an empty cell                          | `N/A`, `-`                                             |
   | A role, a department, a status | `team_lead`; `Team Lead` is taken too  | a word of your own                                     |

3. **Save as CSV UTF-8.** Excel: **File**, **Save as**, "CSV UTF-8 (Comma delimited)", not the plain "CSV (Comma delimited)". Google Sheets: **File**, **Download**, **Comma-separated values**.
4. **Keep the spreadsheet and correct there**, then save the CSV again. Do not open the CSV in Excel and save it: Excel then changes the dates and long numbers once more.

**Each person has 12 checks in 10 minutes**, refused files included. After that the panel says "Too many uploads. Try again in … seconds." So correct everything the check lists before you try again.

### What the check says

It names the row and the column. Start at the top: one wrong row of a Team Lead gives a message for everybody under that person, and those go away by themselves.

| The panel says                                                                                                                                                                | Do                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| "The file is not saved in UTF-8, so letters such as "é" or Hindi are lost."                                                                                                   | step 3 above                                                         |
| "must be a date as YYYY-MM-DD, the year first, e.g. 2026-12-31"                                                                                                               | step 2 above                                                         |
| "must be rupees, e.g. 35000 or 35000.50 (digits, at most two decimals, no commas, signs or symbols)"                                                                          | step 2 above                                                         |
| "the spreadsheet cut this number short, and its last digits are gone; format the column as text, type the number again and save"                                              | make the column text first, then type the number from the source     |
| "leave the cell empty when there is nothing to fill in"                                                                                                                       | empty the cell                                                       |
| "is not one of the codes there are: …"                                                                                                                                        | take one of the codes it lists                                       |
| "this person stands in row 5 of this file, and that row has a problem: correct it first"                                                                                      | correct row 5 only                                                   |
| "this person stands further down, in row 39 of this file: move that row above this one"                                                                                       | the manager's row goes above                                         |
| "no person has this work email, or you may not see them; check the spelling"                                                                                                  | correct the address, or load that person first                       |
| "the manager must work here and be the Founder, the Business Head, a head (Digital Marketing, Operations, Sales) or a Team Lead, and not somebody who reports to this person" | give another manager: see "Who can be a manager" below the big table |
| "nobody can sign in with this address; it must end in …"                                                                                                                      | the company address. A private address cannot sign in                |
| "already exists: another row has the same work_email" (or slug, or number)                                                                                                    | it is twice in the file, or in the panel already. Take the row out   |

**The same file a second time does no harm.** The check says "This same file was loaded on … already.", refuses the rows, and nothing is there twice. So if you are not sure whether **Apply** worked, look at the list of imports on that page, or check the file once more. **But a file is not the way to correct what is loaded.** Correct that in the panel. In sheets without a number or address of their own (contacts, links, deals) a row with one changed cell counts as a new one, and you would have both.

### The order

| Order | What                                             | Who                                     | How                                                                                                                                                                                                                                                                                                                                           |
| ----- | ------------------------------------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | The rules                                        | Founder, Business Head                  | **Admin**, **Settings**: office hours (09:30 to 19:30), daily update (reminder 12:30, at the latest 18:30), answer times, smallest amounts, time of the client report (10:30). These are your answers already; look once more. **Day the panel was opened:** enter the day you plan to go live. Then it does not matter who signs in before; if the day moves, change it. Each says what it changes                                                                                                                                                                                      |
| 2     | Holidays of the year                             | HR, the Business Head or the Founder    | `holidays.csv`, or **People**, **Holidays**, **Add a holiday**. **First**, because every due time that is worked out later skips these days, and due times that are set do not move                                                                                                                                                           |
| 3     | Everyone who works here                          | **The Founder**                         | `people.csv`, at most 150 rows a file, managers above the people who report to them. **Without the four people of part 9.** Every address ends in `@kigantoglobal.com`. Not everybody can be a manager: see below the table. Write `active` for people who already work here: they get no welcome email. Why the Founder: see below the table |
| 4     | Private details                                  | HR only                                 | `people_private.csv`. Phone numbers as text. Never salary, bank, PAN or Aadhaar numbers                                                                                                                                                                                                                                                       |
| 5     | Who leads which department and unit              | Business Head or Founder                | **Admin**, **Access mapping**, **Who leads what**. Go through every line that says nobody leads it. A lead comes from the department and is no employee or sales executive, so set the roles first. Alerts, handoffs, recurring work and reviews depend on it                                                                               |
| 6     | What the Operations Head oversees                | Nobody                                  | Nothing to do: the role gives the four units (Kiganto Agency, Studio, AI, Tech)                                                                                                                                                                                                                                                               |
| 7     | Brands                                           | Business Head                           | `brands.csv`, with their status and Account Manager. Red and amber need a reason. When two brands have one name, the check asks: "Two brands have the same name: … If they are one client, take one of them out of the file." It does not refuse them                                                                                         |
| 8     | Who works on which brand                         | Business Head                           | `brand_members.csv`. Before the contracts: the other roles can do it only afterwards                                                                                                                                                                                                                                                          |
| 9     | Contracts of clients you already have            | Business Head, Founder or Head of Sales | `contracts.csv`. Each needs its number, its status today and its end date, or no end date at all. Fees in rupees in the columns that end in `_inr`. Nobody gets a message                                                                                                                                                                     |
| 10    | The services in those contracts                  | the same                                | `contract_services.csv`: the contract's number, the service, its fee. This opens the brand for the departments that work on it. If the services do not add up to the fee, the check says so; it does not stop you                                                                                                                             |
| 11    | What those clients have signed                   | **Business Head or Founder only**       | `sows.csv`, one row for each contract: from, until, and the day it was signed. **Before the open deals**: while a client has a deal whose SOW is being agreed, it is refused. No prices in it, because the delivery teams read it                                                                                                             |
| 12    | What that is each month                          | the same                                | `sow_items.csv`, one row for each deliverable: the contract's number, the service, what, how many a month. The best day is the first of a month: only the days from the load on are due. Lines can be added for 30 days                                                                                                                       |
| 13    | Client contacts, links, Drive folders            | Account Managers                        | on each brand: **Add a contact**, **Add a link**. Or all at once: the Business Head loads `brand_contacts.csv`. **Do not tick "Gets the daily report" yet**: once sending is on, that client gets an email every morning                                                                                                                      |
| 14    | Open deals                                       | Sales Operations                        | **Sales pipeline**, **New lead**, then move it to its stage. Or all at once: the Business Head loads `opportunities.csv`. Every deal from the file comes in at the first stage, so each is moved by hand                                                                                                                                               |
| 15    | Unpaid invoices                                  | Finance                                 | `invoices.csv`: the client, the contract's number, the invoice's own number, and **the day it was issued**: see below the table. Also this month's invoices of the contracts you loaded: the panel asks for them only from next month on                                                                                                      |
| 16    | What was paid on them                            | Finance                                 | `payments.csv`: the client and the invoice's number. A payment that is there already is refused. Read what the check asks before **Apply**, for example "more than is due"                                                                                                                                                                    |
| 17    | People costs, if wanted                          | Finance or HR                           | `people_costs.csv`                                                                                                                                                                                                                                                                                                                            |
| 18    | Ad accounts, social accounts, websites, creators | Team Leads                              | **Performance ads**, **Add an ad account**; **Social media**, **Social accounts**; **SEO**, **Add website**; **Influencers**, **New creator**. Caps and targets too                                                                                                                                                                           |
| 19    | Running tasks, projects and recurring work       | Team Leads                              | **Tasks**, **New task**; **Projects**, **New project**; **Tasks**, **Recurring work**. Only what is really open. The regular work of everybody else: the Business Head downloads the starter list there, changes it and loads it as `task_templates.csv`                                                                                                                                                                                                                            |
| 20    | KPI weights and targets                          | Founder, Business Head                  | **Performance**, **Targets and weights** (Q-22). A KPI counts once it has a weight, a target and a baseline; until then it says "Tracking only"                                                                                                                                                                                                      |

**Why the Founder loads the people.** Only the Founder makes somebody HR (Q-44). When the Business Head loads the file, everyone comes in, but whoever is HR in it starts as an Employee and waits: the Founder approves each one by hand under **Waiting for my decision**. When the Founder loads the file, nobody waits. The same holds for a second Founder or Business Head in the file: only the Founder can add them.

**Who can be a manager.** Only the Founder, the Business Head, the Digital Marketing Head, the Operations Head, the Head of Sales and the Team Leads. **HR, Finance and Account Managers cannot be anybody's manager.** So an accounts assistant or a second person in HR goes under the Business Head in the file, also when they work for the Finance manager day by day.

**The day an invoice was issued.** An invoice with that day counts as sent on it. Nobody is asked to send it again, and when its due day has passed, the Account Manager gets "Invoice unpaid". That is what you want for old unpaid invoices, so give each its true day, and load the payments right after. Leave the day empty only when the client does not have the invoice yet: then it stands under **Billing**, **To send**.

**Each person sees only the sheets they can load.** If a sheet is not in the list, it is another person's job.

Something was loaded wrongly: docs/runbook.md, A wrong import.

Then check. Every number should be 0, or you know why it is not:

```sql
select 'holidays still to come: this one should not be 0' as what, count(*) from public.holidays where day >= current_date and removed_at is null union all
select 'department without a lead' as what, count(*) from public.departments where lead_person_id is null
union all select 'person without a manager', count(*) from public.people where manager_id is null and employment_status = 'active' and role <> 'founder'
union all select 'client brand without an Account Manager', count(*) from public.brands where account_manager_id is null and kind = 'client'
union all select 'active client brand without a running contract', count(*) from public.brands b where b.kind = 'client' and b.status = 'active'
  and not exists (select 1 from public.contracts c where c.brand_id = b.id and c.status in ('active', 'paused'))
union all select 'running loaded contract without what the client signed', count(*) from public.contracts c where c.imported_on is not null
  and c.status in ('active', 'paused') and not exists (select 1 from public.sows s where s.contract_id = c.id)
union all select 'signed list without a line', count(*) from public.sows s where s.imported_on is not null
  and not exists (select 1 from public.sow_items i where i.sow_id = s.id)
union all select 'person who waits for the Founder to become HR', count(*) from public.setup_requests where kind::text = 'hr_role' and status::text = 'pending'
union all select 'file that was checked and never applied', count(*) from public.imports where status::text in ('validating', 'ready');
```

Files that were refused on the way are not counted: they wrote nothing, and they stay in the list of imports for good.

Run **Backup** for `production` now, and every evening while data is being entered.

It worked when: the check above holds no surprise, **Billing**, **Renewals** shows the contracts, **This month** on two brands shows what the client signed, and their Account Managers say that it is right.

## Part 11. Email, phone notifications and connections

Prepare all of this before go-live day. Nothing goes out while `LIVE_CALLS` is not set. **`LIVE_CALLS` is one switch for everything:** once it is on, every connection whose keys are in place is live.

1. **Email with Brevo** (Q-03, decided 28 December 2026). About 30 minutes of work, then up to two days until the domain is known everywhere. Brevo changes its menus from time to time: a label can read a little differently.

   1. **Account.** On [brevo.com](https://www.brevo.com), **Sign up free**, with a company address (Q-04), not a private one. Fill in the company's details and confirm the email and the phone number. Keep the password in the password manager and switch on two-step sign-in. If Brevo says that the account is still being checked, answer its message first: until then it sends nothing.
   2. **Which plan.** The free plan sends **300 emails in a day** and puts **"Sent with Brevo" under every email** ([limits of the free plan](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan)). That is fine for a trial. Before the first client gets a report, take a paid plan that leaves the line out ([plans](https://www.brevo.com/pricing/)). The panel counts along: it holds what is over the limit, critical messages go first, and it tells the Portal Admin.
   3. **Domain.** Click your name or **Settings**, **Senders, domains, IPs**, **Domains**, **Add a domain**: `kigantoglobal.com`. Choose to do it yourself. Brevo shows the records below, with your own values. Leave this page open.
   4. **DNS records.** Whoever manages the domain opens the place where its DNS records are kept and **adds** these. Copy each value from Brevo's page; do not type it.

      | Type  | Name                | Value                                                           | What for                         |
      | ----- | ------------------- | --------------------------------------------------------------- | -------------------------------- |
      | TXT   | `@`                 | `brevo-code:...`                                                | shows that the domain is ours    |
      | CNAME | `brevo1._domainkey` | as shown                                                        | signs our emails (DKIM)          |
      | CNAME | `brevo2._domainkey` | as shown                                                        | signs our emails (DKIM)          |
      | TXT   | `_dmarc`            | as shown, **only if there is no `_dmarc` record yet**           | tells others to trust the signature |

      - Brevo can show one TXT record `mail._domainkey` in place of the two CNAME ones. Take what your page shows.
      - **There may be only one `_dmarc` record.** If there is one already, keep it, and add only Brevo's `rua=` address to the end of it.
      - **Do not touch any other record.** The MX and SPF records belong to Google Workspace: without them nobody gets email.
      - At Cloudflare: set the two CNAME records to **DNS only** (grey cloud).

   5. Back at Brevo: **Authenticate this email domain**. It worked when the domain says **Authenticated**. If not, wait: it can take up to 48 hours ([Brevo's page](https://help.brevo.com/hc/en-us/articles/12163873383186-Authenticate-your-domain-with-Brevo-Brevo-code-DKIM-DMARC)).
   6. **Sender.** Same place, **Senders**, **Add a sender**: name `Kiganto OS`, address `admin@kigantoglobal.com`. If Brevo sends a code to that mailbox, type it in. Clients see this address on their reports too.
   7. **Do not block unknown addresses.** **Settings**, **Security**, **Authorized IPs**: for **API keys**, the blocking of unknown IP addresses must be **off** (**Deactivate blocking**). Our server calls from changing addresses, so with blocking on, emails stop. Brevo switches the blocking on **by itself** when it saw no new address for 30 days ([Brevo's page](https://help.brevo.com/hc/en-us/articles/5740111683858-Authorize-and-block-IP-addresses-for-API-and-SMTP-security)), so look here again a month after go-live. If it happens, the panel tells the Portal Admin, and Brevo writes to the owner of the account.
   8. **No tracking.** **Settings**, **Automations**, **Transactional emails**, **Tracking**: **Anonymous email tracking** = **Yes**, and **Save** ([Brevo's page](https://help.brevo.com/hc/en-us/articles/11643306229906-Can-I-anonymize-the-tracking-of-opens-and-clicks-for-my-emails)). Then nobody can see who opened what. Brevo cannot switch the counting off altogether for an account like ours; the panel asks for it with every email and never reads opens or clicks.
   9. **Key.** **Settings**, **SMTP & API**, **API keys**, **Generate a new API key**, name `Kiganto OS production`. If it asks for the access: **Restricted**, with sending transactional emails only. If it asks for an end date: none, or write the date in the calendar. **The key is shown once:** copy it straight into the password manager. It must be an API key, not an SMTP key. Never into a chat, an email, a file or the panel.
   10. **A test, before the panel uses it.** In PowerShell on your own computer, paste this. It asks for the key, which you do not see while you paste it, and for your own address:

       ```powershell
       $k = [Net.NetworkCredential]::new('', (Read-Host 'API key' -AsSecureString)).Password
       $to = Read-Host 'Your own email address'
       $body = @{ sender = @{ name = 'Kiganto OS'; email = 'admin@kigantoglobal.com' }; to = @(@{ email = $to }); subject = 'Test from Kiganto OS'; textContent = 'It works.' } | ConvertTo-Json -Depth 4
       Invoke-RestMethod -Method Post -Uri 'https://api.brevo.com/v3/smtp/email' -Headers @{ 'api-key' = $k } -ContentType 'application/json' -Body $body
       Remove-Variable k
       ```

       It worked when it answers with a `messageId` and the email is in your inbox, not in spam. In Gmail, **Show original** says `DKIM: PASS` and `DMARC: PASS`. An answer with `unauthorized` means the key (line 9) or blocked addresses (line 7); one about the sender means lines 5 and 6.

   11. **Tell the panel.** Supabase, project `kiganto-os-prod`, **Edge Functions**, **Secrets**, **Add new secret**, one after the other:

       | Name                   | Value                                                                                                          |
       | ---------------------- | -------------------------------------------------------------------------------------------------------------- |
       | `EMAIL_PROVIDER`       | `brevo` (small letters)                                                                                        |
       | `EMAIL_FROM`           | `Kiganto OS <admin@kigantoglobal.com>`, exactly the sender of line 6                                           |
       | `BREVO_API_KEY`        | the key from line 9                                                                                            |
       | `BREVO_WEBHOOK_SECRET` | a new random value, made as `CRON_SECRET` in part 5                                                            |
       | `EMAIL_DAILY_LIMIT`    | **only with a paid plan:** the emails it allows in a day, or `none`. Without this line the panel stops at 300  |

   12. **Emails that come back.** Brevo tells the panel when an address does not exist. At Brevo open [Webhooks for transactional email](https://app-smtp.brevo.com/webhook#modal-add-webhook), add one:
       - address (URL): `https://<project reference>.supabase.co/functions/v1/email-webhook`;
       - authentication: **Token**, with the value of `BREVO_WEBHOOK_SECRET`;
       - events: only **Hard bounce**, **Blocked** and **Invalid email**. Not opens, not clicks.

   Nothing goes out yet: the panel starts sending with `LIVE_CALLS` on go-live day. **To check that day:** give one test contact on a brand of our own the address `nobody-here@kigantoglobal.com` and send it a report. Within some minutes the report must say that the email came back. If it does not, line 12 is not right.
2. **Phone notifications:** function secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (part 5) and `VAPID_SUBJECT` = `mailto:admin@kigantoglobal.com`. The public key is also on the web host (part 3); if you added it after the last deploy, deploy once more.
3. **Connections.** The steps for each are in [docs/08](08-integrations.md). Each key goes into **Vault** under a name that starts with `integ_`. In the panel, **Admin**, **Integrations**, **Set up** holds only the account number and that name.

   | Connection                              | Who                | Wait for                                                                                                        |
   | --------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------- |
   | Google Calendar and Meet (Q-20)         | Workspace admin    | the decision whether one key may reach every calendar                                                           |
   | Meta ads, Instagram and Facebook (Q-24) | Ads lead and IT    | Meta's app review                                                                                               |
   | Google Ads (Q-23)                       | Ads lead           | Google's Basic access, in a Google Cloud project of its own                                                     |
   | Search Console and Google Analytics     | IT and SEO lead    | each client adds the service account to its website                                                             |
   | Google Sheets                           | Founder and IT     | nothing: see "Google Sheets, step by step" below                                                                |
   | YouTube, LinkedIn                       | Social lead and IT | LinkedIn's approval; its key ends after about 60 days                                                           |
   | Website form and Meta lead ads          | website developer  | docs/11, "Lead intake"                                                                                          |
   | WhatsApp for client reports (Q-27)      | Founder            | the number and Meta's approval of the message. **Costs money** for each message. Without it reports go by email |

   None of these has to be ready on go-live day. What is not connected says so in the panel.

4. **Sentry** (error monitoring) is in the plan, but the app does not send anything to it yet. Skip it; errors are in the logs of Supabase and the web host. TODO(user question): add it?

**Other ways to send email.** Brevo is the way we use. Two others stay possible, with other secrets instead of the `BREVO_` ones:

- **Gmail**, from one mailbox of our own. Google Cloud, project `kiganto-os`: enable the **Gmail API**; **Clients**, **Create client**, **Web application**, name `Kiganto OS mail`, redirect URI `https://developers.google.com/oauthplayground`. In the [OAuth Playground](https://developers.google.com/oauthplayground), the gear, **Use your own OAuth credentials**, that client; scope only `https://www.googleapis.com/auth/gmail.send`; sign in **as the sending mailbox**, exchange the code, copy the **refresh token**. Secrets: `EMAIL_PROVIDER` = `gmail`, `EMAIL_FROM`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`. When somebody changes the password of that mailbox, Google ends this key ([Google says so](https://developers.google.com/identity/protocols/oauth2)). Emails that come back are not noticed.
- **Resend:** its own domain records, then `EMAIL_PROVIDER` = `resend`, `EMAIL_FROM`, `RESEND_API_KEY`. Emails that come back are not noticed.

### Google Sheets, step by step

About 20 minutes, once. After that a new sheet takes two minutes. You need a Google account that may use Google Cloud, and somebody who can open Supabase.

**A. Make the panel's own Google address (once)**

1. Open [console.cloud.google.com](https://console.cloud.google.com) and choose the project `kiganto-os` at the top.
2. In the search box at the top type **Google Sheets API**, open it, press **Enable**. Do the same for **Google Drive API**.
3. Search for **Service accounts** and open it. **Create service account**. Name: `kiganto-sheets`. **Create and continue**, then **Done**. It needs no role.
4. Click the new address in the list, then **Keys**, **Add key**, **Create new key**, **JSON**, **Create**. A file is downloaded. It is a key to your sheets: do not send it to anybody, not by email and not in a chat.
   - If Google says that keys are switched off by a policy (`iam.disableServiceAccountKeyCreation`): companies that came to Google Cloud after 3 May 2024 start that way. The administrator of your Google organisation has to allow it for this project.
5. Open the file with Notepad, select everything, copy it.
6. Supabase, your project, **Integrations**, **Vault**, **Add new secret**. Name: `integ_google_sheets`. Secret: paste the whole text, from `{` to `}`. Save.
7. Delete the downloaded file, and empty the recycle bin.
8. In the panel: **Admin**, **Integrations**, **Google Sheets**, **Set up**. Leave the name as it is, `integ_google_sheets`. **Save**.

It worked when **Admin**, **Google Sheets** shows an address that ends in `.iam.gserviceaccount.com`.

9. **Switch it on.** Until now the panel does not call Google at all. Two switches:

   - Supabase, **Edge Functions**, **Secrets**: `LIVE_CALLS` = `1`. Without it nothing is read or written: a file that you connect stays at "Being looked at".
   - Supabase, **SQL Editor**, this one line. It switches on only the job that looks at the sheets every minute; all others stay as they are:

     ```sql
     select cron.alter_job(jobid, active := true) from cron.job where jobname = 'kiganto-sheets-live';
     ```

     Expected: one row. Look with `select jobname, active from cron.job where active;`: with nothing else switched on it shows only `kiganto-sheets-live`. It needs no other job. The line of part 10 that switches the jobs off switches this one off too. (The alerts about sheets, for example that one cannot be read, come with the alert jobs on go-live day.)

   **Does anything else go out now?** Not as long as the keys in part 11 for email and phone notifications are not entered, and no other connection has its key: `LIVE_CALLS` is one switch for all of them, and each needs its own keys besides. If some are entered already, look at `select jobname from cron.job where active;` first: emails and notifications go out only with `kiganto-dispatch`, `kiganto-digest`, `kiganto-live` or `kiganto-client-reports` on.

   **To switch it off again:** the same line with `active := false`, and delete the secret `LIVE_CALLS`. Rows that were saved stay.

   **On go-live day (part 12)** delete `LIVE_CALLS` first, before you switch all jobs on, and set it again in step 4. Otherwise the messages that have piled up in the panel until then go out by email and to the phones.

**B. Upload the workbooks**

They are in `templates/sheets/`. Upload the `.xlsx` files, not the CSV files. **Whoever can open a Google file reads every tab in it**, so there are five, split by who may read them in the panel:

| File | What is in it | Share it with |
| --- | --- | --- |
| `Kiganto-setup.xlsx` | what is set up once: branches, teams, people, services, brands, targets, creators, requisitions | the Founder and the Business Head |
| `Kiganto-sales.xlsx` | deals, calls, growth plans | the Founder, the Business Head, the Head of Sales, Sales Operations |
| `Kiganto-money.xlsx` | contracts, scopes of work, proposals, invoices, payments, what projects are worth | the Founder, the Business Head, the Head of Sales, Finance |
| `Kiganto-daily.xlsx` | tasks, client issues, blockers, projects, content, studio, SEO. No money | the team. Make one copy for each branch or team, with its own work in it: whoever opens a copy reads all its rows |
| `Kiganto-private.xlsx` | private details and what people cost | HR only |

1. [drive.google.com](https://drive.google.com), **New**, **File upload**, choose the file. Open it. When ".XLSX" stands beside its name: **File**, **Save as Google Sheets**, and go on with the new one. Delete the uploaded one, so that nobody fills in the wrong file.
2. Read its first tab, **Guide**: which tab is for what, who fills it in, in which order, and one made-up example for each. The second tab, **Headings**, explains every heading. The same is in `docs/training/sheet-headings.generated.md`.
3. Yellow headings are needed, blue ones may stay empty, grey ones are filled by the panel. Point at a heading: its note says what to write.

**C. Connect a file (for each of them)**

1. **Share**, paste the address of the panel, choose **Editor**, take the tick off **Notify people**, **Share**. Then add the people of the table above, one by one. Under **General access** choose **Restricted**.
2. Copy the address of the sheet from the browser. In the panel: **Admin**, **Google Sheets**, paste it, **Connect**. The tabs appear after a moment. Guide and Headings are not among them.
3. Read what the page says about the sharing: who can edit the file, and in red whether somebody can open it who may not read all of that in the panel, or whether money and the daily work stand in one file.
4. For each tab you want to use: **Use this tab**, whose rights it has, **Check the first rows**. Correct the sheet, **Choose again** if needed.
5. The person whose rights it has presses **Take over**. From then on every change is taken. In the tabs `people`, `departments` and `business_units` the page first names everybody who would get a leading role, HR, Finance or Portal Admin, or who would lead or manage others; confirm it only when all of it is right. Afterwards these things are changed in the panel only. Leads are filled in only by the take-over of the Founder or the Business Head.

**In which order.** The numbers in the Guide, also from file to file: branches and teams, people, brands, contracts, and so on. If you get it wrong nothing breaks: a row that names a brand which is not there yet says **Waiting**, and is saved when the brand comes.

**Not in a sheet:** daily updates (everybody writes their own in the panel), who stands in for whom, and which email endings may sign in. The last two are set in the panel under Admin, or loaded once as a CSV file in part 10.

**Whose rights.** For most sheets the Founder or the Business Head; for a team's copy of the daily file its Team Lead is better, because the sheet can then do no more than they can, and its list of clients names only theirs (everybody who can open the file sees that list). For the Founder or the Business Head a file of the team has no list of clients. For `people_private` only HR; share that file with HR and the panel's address and with nobody else, or it is refused. For `people_costs` the same with the Founder, the Business Head, HR and Finance.

**If a key was seen by somebody:** Google Cloud, the service account, **Keys**, delete it, make a new one, and replace the text in Vault under the same name. The sheets stay connected.

It worked when: the last settings check of **Deploy production** says "function secrets for email are all set" and the same for push, and **Admin**, **Integrations** shows each connection you prepared as set up.

## Part 12. Go-live day

The Founder goes through this list with IT, in the morning of a working day. In `LOG.md` write the date, "go-live", and what was **not** all right. No names of people or clients there.

**Before**

- [ ] The restore drill was done and is recorded in LOG.md (part 7).
- [ ] The last **Deploy production** is green, and so is a **Backup** of `production` from today.
- [ ] Supabase, **Database**, **Backups** shows daily backups. The repository variable `BACKUPS` is `on`.
- [ ] The check at the end of part 10 shows no surprise.
- [ ] No client contact is marked "Gets the daily report" yet, unless that client expects it: `select count(*) from public.brand_contacts where receives_daily_report;`
- [ ] **Today, not earlier:** two people sign in and look: an Account Manager sees only their own brands; an employee sees no prices and no **Sales pipeline** in the menu.
- [ ] The training notes (`docs/training/`) went to everyone, and everyone knows the address and the day.

**Switch on, in this order**

**First, if Google Sheets is in use already** (part 11, A 9): Supabase, **Edge Functions**, **Secrets**: delete `LIVE_CALLS`. It comes back in step 4. If it stays, the messages that have piled up in the panel until today go out by email and to the phones.

1. The background jobs:

   ```sql
   select cron.alter_job(jobid, active := true) from cron.job where jobname like 'kiganto-%';
   select jobname, schedule, active from cron.job order by jobname;
   ```

   Expected: every row says `true`. If a job you expect is missing, see docs/runbook.md, Background jobs.

2. **Wait one hour.** The first alerts appear in the panel. While `LIVE_CALLS` is not set, a message that falls due is marked "not sent" and is never sent later. So the pile of alerts about old data stays out of everyone's mail.
3. Look at **Overview** of the Founder and of one Team Lead. There are few alerts on the first morning, and they are about something real: invoices past their due day, brands that the file calls red, contracts that end within 30 days. Deals that nobody moves follow after a week, amber brands after two. Any other pile of alerts means that a date was loaded wrongly: correct the date, not the rule. A rule that is wrong for us: **Admin**, **Alert rules**.
   - Nobody gets "Daily update missing" for a day before today. Look at **Admin**, **Settings**, **Day the panel was opened**: it must say today. The panel writes that day down by itself when the **first Employee** signs in. If an Employee looked in earlier, it says that earlier day: the Founder or the Business Head enters today and clicks **Save**, then **Change it**. The alerts for the days before go within a quarter of an hour. From today on it counts for everybody who has to write one, signed in or not.
4. Supabase, **Edge Functions**, **Secrets**: `LIVE_CALLS` = `1`.
5. Test on yourself. In **Settings**, click **Turn on push on this device**. Ask somebody to write you a remark: the bell shows it at once, and your phone within a minute or two. Leave it unread: the email arrives after about 30 minutes.
6. **Actions**, **Deploy production**, **Run workflow**, and approve it. This publishes nothing new, but it checks every setting. Expected: no `WARN` about jobs, `LIVE_CALLS`, email or push.
7. Tell everyone to sign in, and give them [docs/training/start-here.md](training/start-here.md).
8. The next days, one client at a time: tick **Gets the daily report** on a contact, look at the report the next morning, then the next client.

**If it goes wrong today:** delete the secret `LIVE_CALLS` and switch the jobs off with the line in part 10. Nobody loses work, and the panel stays usable. Then take the time to find the cause.

## Part 13. Day one and week one

| When                                          | Look at                                           | All right means                                                                                                                                                                                                                                                                                                            | If not                                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Day one, noon                                 | who has signed in (the line below)                | more than half                                                                                                                                                                                                                                                                                                             | HR asks the others. A missing Google account is the usual cause. **Do ask:** from today on their daily updates count as missing, and nothing else tells HR about somebody who worked here before |
| Day one, 18:45                                | **Daily update**, **Team**                             | "Submitted" for most. Whoever has not signed in is listed as missing, and that is right: an update is owed from today on                                                                                                                                                                             | Team Leads remind people                                                                                                                                                    |
| Day two, 08:00                                | Background jobs (docs/runbook.md)                 | every job ran in the night, none failed                                                                                                                                                                                                                                                                                    | docs/runbook.md, Background jobs                                                                                                                                            |
| Day two, 09:15                                | your mailbox                                      | one morning digest                                                                                                                                                                                                                                                                                                         | docs/runbook.md, Emails or phone notifications do not arrive                                                                                                                |
| Every morning, week one                       | GitHub, **Actions**, **Backup**                   | green, from last night                                                                                                                                                                                                                                                                                                     | docs/runbook.md, Backups                                                                                                                                                    |
| Every morning, week one                       | **Admin**, **Sync runs** and **Integrations**     | "None failed in the last 24 hours"                                                                                                                                                                                                                                                                                         | docs/runbook.md, Data is out of date                                                                                                                                        |
| Day two and three                             | **Performance**                                          | numbers are there; many say "Tracking only" or "Data incomplete"                                                                                                                                                                                                                                                           | that is right in the first weeks                                                                                                                                            |
| The third working day after signing in, 10:00 | alerts "Get-started steps not done"               | **a wave: everybody with an open step under Get started gets one.** It is true, and it goes when the steps are done                                                                                                                                                                                                        | say so beforehand: do the steps in the first two days. After two more working days the manager gets it                                                                      |
| Monday, 11:00                                 | **Weekly summaries**                              | every department has one, once the panel was open for a whole week from Monday on. Before that it says "Not due"                                                                                                                                                                   | Team Leads                                                                                                                                                                  |
| The 1st and the 5th                           | **Client reports**; **Billing**, **To send**      | a draft for each client brand, **but none for the time before the load**. A contract loaded up to the 15th: the first report is about that month. Loaded later: about the next month. Invoices are asked for from the month after the load, one for each active contract with a monthly fee. Reports and invoices are sent | Account Managers, Finance                                                                                                                                                   |
| Day one and Friday, 11:00                     | Supabase, **Observability**, **Database**: memory | below 80%. Above it: the next size of the server (What it costs, above)                                                                                                                                                                                                                                                    |
| End of week one                               | usage and bill of Supabase and the web host       | far below the included amounts                                                                                                                                                                                                                                                                                             | tell the coordinator before anything is upgraded                                                                                                                            |
| End of week one                               | ask three people what took too long               |                                                                                                                                                                                                                                                                                                                            | give it to the coordinator                                                                                                                                                  |

```sql
select count(*) filter (where first_sign_in_at is not null) as signed_in, count(*) as everyone
from public.people where employment_status = 'active';
```

The query counts who has signed in. The names of those who never did stand on the Portal Admin's Overview, under **People to set up**.

After week one: look at **Backup** and **Sync runs** once a week, do the restore drill once a quarter, and renew the 90-day keys in time (docs/runbook.md, The calendar).
