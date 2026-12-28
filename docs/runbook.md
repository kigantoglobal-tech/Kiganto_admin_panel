# Runbook

What to do when something is wrong with Kiganto OS: who does it, the exact steps, and how to check before and after. Written for production. On staging the same steps work with the staging project.

## Rules for every page of this book

1. **Look first, change second.** Every section starts with something that only reads.
2. **Three kinds of steps:**
   - **Look:** changes nothing. IT may do it at any time.
   - **Repair:** changes something that can be done again or put back. IT does it and tells the Founder.
   - **Cannot be undone:** needs a written yes from the **Founder** (backup: the **Business Head**) first, and a fresh backup (**Actions**, **Backup**, `production`).
3. SQL runs in Supabase, project `kiganto-os-prod`, **SQL Editor**, and nowhere else. Check the project's name at the top before you press **Run**. Do not save queries that hold a person's name or address.
4. What you do in the SQL Editor is written to the panel's audit log **without your name**, because the editor is not a person in the panel. So write it down yourself: one line in `LOG.md` with the date, what and why. `LOG.md` is in a public repository: **never a name, an address or a client**. Those go into the private register (below).
5. Never paste a key, a password or a token anywhere but the password manager and the screen that asks for it.

**Who is who**

| Role here     | Who                                                                                                             | May                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Founder       | Q-06                                                                                                            | say yes to anything that cannot be undone, approve deploys, answer data requests (Q-30) |
| Business Head | Q-06                                                                                                            | the same, when the Founder is away                                                      |
| IT            | the Portal Admin, with access to the Supabase organisation `Kiganto Global Production`, the web host and GitHub | look and repair                                                                         |
| HR            | HR                                                                                                              | people, exits, private details                                                          |
| Coordinator   | whoever looks after the code                                                                                    | changes to the code, migrations, deploys                                                |

**The private register** is one document in the Founder's Drive, open to the Founder, the Business Head and HR. It lists data requests, exits done by hand and incidents: number, date, who asked, what was done, by whom, who said yes. `LOG.md` gets the number only.

**Find the right page**

| What you see                                              | Go to                                       |
| --------------------------------------------------------- | ------------------------------------------- |
| Nobody, or one person, can sign in                        | Sign-in does not work                       |
| Someone leaves today                                      | Someone leaves today                        |
| A phone or laptop is lost, or an account looks taken over | A lost laptop or a stolen account           |
| A key was pasted, sent or published                       | A leaked key                                |
| Ads, SEO or calendar numbers are old                      | Data is out of date                         |
| No emails, or no phone notifications                      | Emails or phone notifications do not arrive |
| No alerts, or far too many                                | Alerts are silent, or there are too many    |
| A client got no report, or a wrong one                    | Client reports                              |
| Something that happens at night did not happen            | Background jobs                             |
| "Is that a fault, or just how it is?"                     | Known limits                                |
| A file was loaded with wrong rows                         | A wrong import                              |
| A deploy is red                                           | A deploy went wrong                         |
| Data is gone, or the database is broken                   | Restore                                     |
| Somebody asks to see or delete their data                 | Personal data: requests and retention       |

## Sign-in does not work

**Everyone**

1. Look: open the panel's address in a private window.
   - No page at all: the web host is down, or the address is wrong. Look at the web host's status page and its last deployment.
   - The page says "Sign-in is not set up on this server yet": the two public Supabase values are missing on the web host (docs/12 part 3). Add them and deploy again.
   - "Could not reach the sign-in service": look at [status.supabase.com](https://status.supabase.com) and at the project's page in Supabase. If the project is paused or restarting, wait.
   - "Google sign-in is not switched on here yet": Supabase, **Authentication**, **Sign In / Providers**, **Google**.
2. Look: who signed in lately?

   ```sql
   select date_trunc('hour', at) as hour, count(*) from public.audit_log
   where action = 'sign_in' and at > now() - interval '2 days' group by 1 order by 1 desc;
   ```

   If it stops at a certain hour: what was deployed or changed then?

3. Repair: **Actions**, **Deploy production**, **Run workflow**, approve. It puts every sign-in setting back and names what was wrong.
4. If Google refuses with "redirect_uri_mismatch": Google Cloud, **Clients**, `Kiganto OS production`: the redirect address must be `https://<project reference>.supabase.co/auth/v1/callback`.

**One person**

```sql
select p.work_email, p.role, p.employment_status, p.exit_on, p.first_sign_in_at,
       p.auth_user_id is not null as has_account, u.banned_until, lower(u.email) = lower(p.work_email) as same_address
from public.people p left join auth.users u on u.id = p.auth_user_id
where p.work_email = '<address>';
```

| Answer                                                   | Means                                                               | Do                                       |
| -------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------- |
| no row                                                   | the person is not in the panel, or the address is spelt differently | HR adds or corrects them                 |
| `exited`, or `exit_on` in the past                       | access has ended                                                    | if that is wrong: Re-hiring someone      |
| `banned_until` in the future                             | somebody closed the account                                         | Bans and sessions                        |
| `same_address` is false, or the address in Google is new | the Google address was changed                                      | A Google address was changed             |
| everything looks right                                   | the wrong Google account in the browser                             | sign out of Google, use a private window |

## Someone leaves today

HR does this, on the last working day or the moment it is decided. When HR is away: the Business Head.

1. **Hand over first.** **Handover** in the menu: choose the person, tick what moves, choose who takes it, **Check**, **Hand over**. If there is no time, do step 2 first: the list stays afterwards.
2. **End the access.** **Admin**, **Access mapping**, the person, **Set the last working day**. If they have already left, tick **They have already left: end their access now**. They are signed out at once and cannot sign in again.
   - With a last day in the future, access ends by itself at midnight (India) after that day.
   - Open work never stops an exit. What is still there shows under **Handover**, first in the list: "Can no longer sign in, with work still open".
3. **Google Workspace:** IT suspends the account, moves the mailbox and the Drive files, and removes it from groups. Kiganto OS cannot do this.
4. **Everything else** the person could open: Meta Business Manager, Google Ads, client accounts, GitHub, Supabase, the password manager. Change shared passwords they knew.
5. Check:

   ```sql
   select p.work_email, p.employment_status, p.exit_on, u.banned_until > now() as account_closed,
          (select count(*) from auth.sessions s where s.user_id = p.auth_user_id) as open_sessions
   from public.people p left join auth.users u on u.id = p.auth_user_id where p.work_email = '<address>';
   ```

   Expected: `exited`, `account_closed` true, `open_sessions` 0.

**By SQL**, only when the panel cannot be used (a repair; HR or the Business Head asks for it). The database signs the person out and closes the account by itself:

```sql
update public.people set employment_status = 'exited', exit_on = (now() at time zone 'Asia/Kolkata')::date
where work_email = '<address>';
```

**Do not use "Delete user" in Supabase, Authentication, for somebody who leaves.** It removes only the sign-in account: the panel still counts them as working here, so with their Google account they would simply get a new one. (A "soft" delete through the Auth API is refused for people of the panel and changes nothing.) Leaving always goes through the steps above.

## Re-hiring someone

An exit closes the account for good. Bringing someone back needs two things: the record, and the account.

1. HR and the Business Head agree on role, department and manager. They may differ from before.
2. In the panel: **Admin**, **Access mapping**, the person, **They work here again**. This does both, and first ends whatever is left of old sessions. For a role with more reach the Business Head or the Founder does it.
3. By SQL, only when the panel cannot be used. First end what is left of old sessions, then open the account:

   ```sql
   begin;
   update public.people set employment_status = 'active', exit_on = null where work_email = '<address>';
   delete from auth.sessions where user_id = (select auth_user_id from public.people where work_email = '<address>');
   update auth.users set banned_until = null where id = (select auth_user_id from public.people where work_email = '<address>');
   commit;
   ```

   If only the first line is done, the person still cannot sign in, and the database shows them nothing: a closed account counts everywhere.

4. Un-suspend the Google Workspace account.
5. Check with the query for one person (Sign-in does not work): `active`, `exit_on` empty, `banned_until` empty. Then the person signs in.
6. Their old brands and projects do **not** come back by themselves: a Team Lead adds them again.
7. **Somebody who comes back as HR:** when the Business Head or HR brings them back, they are an Employee until the Founder approves (Q-44). When the Founder brings them back, they are HR at once.

## A Google address was changed

When Workspace gives somebody a new address (a new surname, for example), sign-in stops for that person. That is on purpose: the panel knows people by their address, and a changed address could be somebody else. Nothing is lost.

**Before** a change: tell IT, and do it at the end of a day.

1. IT changes the address in the Google Admin console.
2. Look: `select id, work_email, auth_user_id from public.people where work_email = '<old address>';` Exactly one row. Note the `auth_user_id`.
3. Repair. The person gets the new address, and the link to the old account goes:

   ```sql
   update public.people set work_email = '<new address>', auth_user_id = null where work_email = '<old address>';
   ```

4. Supabase, **Authentication**, **Users**: search the old address, check that its id is the one from step 2, and **Delete user**. This removes only the sign-in account. The person's record, work and history stay.
5. The person signs in with the new address. A new account is made and linked by itself. Check with the query for one person: `has_account` true, `same_address` true.
6. They turn on phone notifications again in **Settings** if they do not arrive.

## Bans and sessions

A **session** is one signed-in device. A **ban** closes an account for a time. Both are in Supabase, **Authentication**, **Users**.

- **A ban works at once.** The database asks for it at every request, so a banned person sees nothing from that moment, even with the panel still open.
- **Lifting a ban gives the old devices their access back**, for as long as their pass still runs (up to an hour). So for an account you do not trust: **first end the sessions, then lift the ban.**

  ```sql
  delete from auth.sessions where user_id = (select auth_user_id from public.people where work_email = '<address>');
  ```

- **For somebody who leaves, do not use a ban.** Use Someone leaves today: it ends the sessions, closes the account and shows in the record. A ban alone leaves them as "active" in every list, and work still goes to them.
- **Signing everyone out** (a repair, but everyone has to sign in again; the Founder says yes): `delete from auth.sessions;`
- **A signed-in device that uses an old pass again** is refused, but its session goes on. That is how Supabase works, and it is not a sign of an attack by itself. If you do suspect one, end the sessions as above.
- To end the sessions of everyone who has left, once more: `select * from public.revoke_exited_sessions();` It runs every hour by itself and never touches people who work here.

**How long a pass lasts (decision).** After sign-in the browser holds a pass that is renewed every hour (`jwt_exp`, 3,600 seconds). Data, remarks and files are cut off at once at sign-out, exit or ban, because the database checks the session itself. One small thing goes on until the pass ends, at most an hour: a remark window that was already open still sees **that** somebody is typing or present, never what is written. A shorter pass would close that gap and make every device renew more often. **Decision: stay at one hour**, which Supabase recommends. The deploy puts it back if somebody changes it. Look at this again if typing signs ever matter.

## A lost laptop or a stolen account

Speed matters more than order. IT does this; HR or the Business Head says so.

1. **Google first:** Admin console, the person: reset the password, sign out of all devices, and remove unknown second factors. The panel has no password of its own; Google is the door.
2. **End the panel's sessions:** the line under Bans and sessions. If somebody may be using the account now, ban it first (**Authentication**, **Users**, the person, **Ban user**, 24 hours).
3. **Phone notifications:** a device can be switched off only on the device itself, so switch off all of this person's devices here; they turn it on again on the clean one: `update public.push_subscriptions set expired_at = now() where person_id = (select id from public.people where work_email = '<address>') and expired_at is null;`
4. Look at what the account did since the loss:

   ```sql
   select at, action, table_name, record_id, ip from public.audit_log
   where actor_id = (select id from public.people where work_email = '<address>') and at > '<yyyy-mm-dd hh:mm>+05:30'
   order by at;
   ```

   The internet address (`ip`) is a hint, not proof. Reading leaves no trace here, only changes and sign-ins do.

5. If keys were on the laptop (password manager, GitHub, Supabase): A leaked key.
6. When the person has a clean device: end the sessions once more, lift the ban, sign in.
7. Write it into the private register. Was personal data within reach? Then the Founder decides with the legal adviser whether people or the Data Protection Board must be told, and by when.

## A leaked key

**Replace the key at its source, first of all.** Deleting the message or the commit does not help: assume it was read. IT does this; tell the Founder at once.

| Key                                                            | Replace it here                                                                              | Then put the new one here                                                                                                            |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `PROD_SUPABASE_ACCESS_TOKEN`                                   | Supabase, as the production CI user, **Access Tokens**: revoke, make a new one               | GitHub environment `production`                                                                                                      |
| `PROD_DB_PASSWORD`                                             | Supabase, **Project Settings**, **Database**, **Reset database password**                    | GitHub environments `production` and `backup` (`PROD_BACKUP_DB_PASSWORD`)                                                            |
| Supabase **secret** key (`sb_secret_`)                         | **Project Settings**, **API Keys**: make a new one, then delete the old one                  | nowhere: only Supabase's own functions use it. Deploy once, so that they take the new one                                            |
| `CRON_SECRET`                                                  | make a new value (docs/12 part 5)                                                            | function secret `CRON_SECRET` **and** Vault `kiganto_cron_secret`, right after each other                                            |
| Google sign-in client secret                                   | Google Cloud, **Clients**, `Kiganto OS production`, **Add secret**, later delete the old one | Supabase, **Google** provider                                                                                                        |
| `BREVO_API_KEY`                                                | Brevo, **Settings**, **SMTP & API**, **API keys**: make a new one, then delete the old one   | function secret                                                                                                                      |
| `BREVO_WEBHOOK_SECRET`                                         | make a new value (docs/12 part 5)                                                            | function secret **and** the token of the webhook at Brevo, right after each other                                                    |
| Gmail refresh token (only if Gmail is used)                    | the mailbox's Google account, **Security**, third-party access: remove `Kiganto OS mail`     | make a new one (docs/12 part 11)                                                                                                     |
| `GMAIL_CLIENT_SECRET`                                          | Google Cloud, **Clients**, `Kiganto OS mail`                                                 | function secret, and make a new refresh token                                                                                        |
| `GOOGLE_CALENDAR_SA_KEY` or another Google service account key | Google Cloud, **IAM and admin**, **Service accounts**, **Keys**: delete, make a new one      | function secret, or Vault `integ_...`                                                                                                |
| Meta, YouTube, LinkedIn, WhatsApp token                        | in that provider's console                                                                   | Vault, the same `integ_...` name                                                                                                     |
| `VAPID_PRIVATE_KEY`                                            | make a new pair (docs/12 part 5)                                                             | function secrets and the web host; then deploy. **Everyone** must turn on phone notifications again                                  |
| `WEBSITE_LEAD_SECRET`, `META_APP_SECRET`                       | make new, or Meta app settings                                                               | function secret, and the website's server                                                                                            |
| `VERCEL_TOKEN` or `PROD_NETLIFY_AUTH_TOKEN`                    | the web host, **Tokens**                                                                     | GitHub environment `production`                                                                                                      |
| `BACKUP_ACCESS_KEY_ID`, `BACKUP_SECRET_ACCESS_KEY`             | Cloudflare, R2, **API Tokens**                                                               | GitHub environment `backup`. The copies are encrypted, so nobody could read them                                                     |
| The **private** backup key (`AGE-SECRET-KEY-`)                 | make a new pair (docs/12 part 7)                                                             | `BACKUP_AGE_RECIPIENT`. The old key still opens the old copies: change the storage key too, and keep the old private key for 8 weeks |

Not secret, no need to change: the publishable key (`sb_publishable_`), the project reference, the panel's address, the public phone key, `age1...`.

After every change: **Actions**, **Deploy production**, **Run workflow**. Its settings check says whether the parts fit together. Then look at what the key could do since the leak: Supabase, **Logs**; GitHub, your account's **Settings**, **Security log**; and the audit log query above.

If a key landed in the repository, tell the coordinator: the history stays public, so only replacing it helps.

## Background jobs

The database starts these by itself: alerts, reminders, emails, syncs, the nightly KPI run. Look:

```sql
select j.jobname, j.schedule, j.active,
       (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid) as last_run,
       (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_status
from cron.job j where j.jobname like 'kiganto-%' order by j.jobname;
```

The schedule is in UTC; the list below has India time. What failed today, with the reason:

```sql
select j.jobname, d.start_time, d.return_message from cron.job_run_details d join cron.job j using (jobid)
where d.status = 'failed' and d.start_time > now() - interval '1 day' order by d.start_time desc limit 20;
```

**Repair.** A job is off: `select cron.alter_job(jobid, active := true) from cron.job where jobname = '<name>';` A job is missing: this puts every job of the code back, and is safe to repeat:

```sql
do $$ declare f record; begin
  for f in select p.proname from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname ~ '^schedule_.+_jobs?$'
  loop execute format('select private.%I()', f.proname); end loop;
end $$;
```

If it says the jobs run only on staging or production, the environment mark is missing. Look: `select name from kiganto_environment.mark;` In production the answer must be `production`. No row: write it as in docs/12 part 2, line 3, then run the block again. A wrong word: tell the coordinator before you touch anything, because on production nobody ever changes this row.

**A job that was cut off.** A job may run for 15 minutes; then the database stops it. It keeps nothing of that run, and the next run starts from the beginning. This shows the ones of the last week, and what still runs or never ended:

```sql
select j.jobname, d.start_time at time zone 'Asia/Kolkata' as started, d.status,
       extract(epoch from coalesce(d.end_time, now()) - d.start_time)::int as seconds, d.return_message
from cron.job_run_details d join cron.job j using (jobid)
where d.start_time > now() - interval '7 days'
  and (d.return_message ~* 'statement timeout|server restarted|job canceled' or (d.status = 'running' and d.start_time < now() - interval '1 minute'))
order by d.start_time desc limit 50;
```

- `canceling statement due to statement timeout` after about 900 seconds: it needed more than its 15 minutes. After about 120 seconds: its command has lost its own limit, and the 2 minutes Supabase gives everybody counted. Look with `select jobname, command from cron.job;` for `set statement_timeout = '15min'` (only jobs that call an edge function have none), and put every job back with the block under Repair.
- `server restarted`: the database was started again in the middle of it. `job canceled`: somebody turned the job off while it ran. Nothing to repair; run it by hand if the list below says so.
- `running` is normal up to 15 minutes.
- For the KPIs: `select day, finished_at from kpi.runs order by started_at desc limit 3;` A night without a row was cut off or did not start.
- Twice in a week, or more than 10 minutes (`seconds`): tell the coordinator before it stops being enough.

**Running a long job by hand.** The SQL Editor stops after 60 seconds, so let the database start it: this runs one job in 2 minutes from now. When it is through, the block under Repair puts its usual time back (forgotten: it goes on running once a day at that minute).

```sql
select cron.alter_job(jobid, schedule := to_char(now() at time zone 'UTC' + interval '2 minutes', 'FMMI FMHH24 * * *'))
from cron.job where jobname = 'kiganto-kpi-compute';
```

**What runs when, and what to do when one failed.** "Catches up" means: the next run does what was missed, so usually nothing is to do. "By hand" is safe to repeat.

| Job (`kiganto-...`)                                                                                   | India time                                | If it failed                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dispatch`                                                                                            | every minute                              | emails and phone messages wait up to 24 hours, then are dropped: Emails or phone notifications do not arrive                                                                                                               |
| `digest`                                                                                              | every 15 minutes, sends at 9:00           | a morning without a digest; it is not sent later in the day than about noon                                                                                                                                                |
| `live` | every 5 seconds | alerts come with the regular runs, at most 15 minutes, an hour or a day later; open pages say Live but show changes only when loaded again. Look: `select ticked_at from private.live_state;` and `select * from private.live_rules where marked_at is not null;` |
| `job-history` | 4:20 | catches up. It deletes for good: the history of jobs, never a business record |
| `alerts-15m`, `alerts-hourly`                                                                         | every 15 minutes; every hour              | catches up                                                                                                                                                                                                                 |
| `alerts-daily`                                                                                        | 8:00, 9:00, 10:00                         | catches up at the next of the three; by hand `select alerts.run('daily');`                                                                                                                                                 |
| `daily-update-reminder`                                                                               | every 15 minutes, all day                 | it reminds only between the reminder time and the cut-off (**Settings**: 12:30 and 18:30), once a day for each person; by email whoever never signed in, on their first five working days. Missed: that day has no reminder                                                                                     |
| `threads-auto-resolve`                                                                                | every hour                                | catches up                                                                                                                                                                                                                 |
| `revoke-exited-sessions`                                                                              | every hour                                | access has ended anyway; by hand `select * from public.revoke_exited_sessions();`                                                                                                                                          |
| `setup-welcome`                                                                                       | 9:00                                      | catches up: `select setup.send_due_welcomes();`                                                                                                                                                                            |
| `tasks-recurring`                                                                                     | 0:15                                      | no new recurring tasks that night. Catches up the next night, and no task is made twice; by hand `select tasks.create_recurring();`                                                                                        |
| `tasks-due-soon`                                                                                      | every 15 minutes                          | catches up. What is past its due time by then has the alert "Task overdue"                                                                                                                                                        |
| `contracts-end`                                                                                       | 0:05                                      | a contract whose last day is over still says "active", so its fee still counts. By hand `select private.end_due_contracts();`. A warning "contract ... was not ended" names one that is stuck: the coordinator             |
| `deliverables-open-month`                                                                             | 0:30                                      | on the 1st **This month** stays empty. Catches up the next night; by hand `select deliverables.open_month();`                                                                                                              |
| `kpi-compute`                                                                                         | 1:00                                      | yesterday's numbers are missing; the pages say so. By hand: Running a long job by hand, above; `select kpi.compute_all();` alone takes a few minutes. One KPI that fails does not stop the others: `select day, failures from kpi.runs order by started_at desc limit 3;` |
| `kpi-late-ads`                                                                                        | 1:15                                      | ads KPIs of an earlier period miss late sales. By hand `select kpi.delivery_late_ads();`                                                                                                                                   |
| the nightly syncs (`meta-...`, `google_ads-...`, `gsc-...`, `ga4-...`, `youtube-...`, `linkedin-...`) | between 1:30 and 9:30, each several times | the next run goes on where it stopped: Data is out of date                                                                                                                                                                 |
| `hiring-retention`                                                                                    | 2:45                                      | catches up                                                                                                                                                                                                                 |
| `retention-notifications`, `retention-ad-spend`                                                       | 4:00, 4:10                                | catches up. They delete for good: notifications older than 12 months, hourly ad spend older than 90 days, at most 100,000 rows a night. Never daily totals, never the audit log                                            |
| `competitor-snapshots`                                                                                | Monday 6:00                               | the week has no lines to count. By hand on the same Monday `select private.open_competitor_snapshots();`                                                                                                                   |
| `monthly-reports`                                                                                     | 6:11                                      | on the 1st no drafts. Catches up until the 5th; by hand `select private.monthly_reports_tick();`                                                                                                                           |
| `client-reports`                                                                                      | every 5 minutes                           | Client reports                                                                                                                                                                                                             |
| `sync-calendar`                                                                                       | every 15 minutes                          | clashes with Google times are not seen; catches up                                                                                                                                                                         |

The list of runs grows by some thousand rows a day. When the database gets large, IT may delete runs older than 30 days: `delete from cron.job_run_details where start_time < now() - interval '30 days';` That is a log, not company data.

## Data is out of date

You see it in **Admin**, **Integrations** ("Data out of date", "Last sync failed"), in **Sync runs**, and as the alert "Data out of date". Numbers in the panel then are old, not wrong, and say from when they are. No new ads alert is raised from old numbers.

1. Look: **Admin**, **Sync runs**, filter by source and "Failed". The words there name the usual causes:

   | It says                                               | Do                                                                                     |
   | ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
   | The token was refused                                 | make a new token at the provider and replace it in Vault under the same name (docs/08) |
   | No access to an account                               | the client took the access away: the Account Manager asks for it again                 |
   | The provider asked us to slow down, or did not answer | wait an hour; it tries again by itself                                                 |
   | Token missing                                         | the Vault name in **Integrations** and the name in Vault differ                        |
   | A fault in our sync                                   | the coordinator                                                                        |

2. Or by SQL:

   ```sql
   select provider, job, status, started_at, finished_at, rows_in, rows_upserted, error
   from public.sync_runs order by started_at desc limit 30;
   ```

3. No runs at all: Background jobs. Runs in the job list but none here: the database cannot reach the function. Look at its last answers:

   ```sql
   select created, status_code, timed_out, error_msg from net._http_response order by created desc limit 20;
   ```

   `401` means `CRON_SECRET` and Vault `kiganto_cron_secret` differ. No rows means that a Vault value is missing (docs/12 part 5). `LIVE_CALLS` not set means that nothing is called at all.

4. Repair: one sync by hand: `select private.call_sync_job('<job as in the list>');` After an outage the next run fetches the missed days by itself.

## Emails or phone notifications do not arrive

The bell in the panel always works; only the messages outside are missing.

1. Look, for one person or for all:

   ```sql
   select coalesce(email_state::text, 'not due yet') as email, coalesce(push_state::text, 'not due yet') as phone, count(*),
          max(created_at) as newest, max(email_detail) as an_email_reason, max(push_detail) as a_phone_reason
   from public.notifications where created_at > now() - interval '1 day' group by 1, 2 order by 3 desc;
   ```

   | State                            | Means                                                                                       |
   | -------------------------------- | ------------------------------------------------------------------------------------------- |
   | `sent`                           | it left the panel. Look in the spam folder; the person's own settings may also hold it back |
   | `skipped`                        | on purpose: quiet hours, already read, switched off by the person, or the hourly limit      |
   | `provider_off`                   | `LIVE_CALLS` or a key is missing. These messages are never sent later                       |
   | `failed`                         | the reason stands beside it                                                                 |
   | everything "not due yet" and old | the job `kiganto-dispatch` does not run: Background jobs                                    |

2. The reason beside `failed` or `not due yet`. Line numbers are those of docs/12, part 11, 1. The Portal Admin has an alert for all but the last one.

   | Reason                              | Means                                                             | Do                                                                                                                                                     |
   | ----------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
   | `ip_refused`                        | Brevo blocks the address our server calls from                    | Brevo, **Settings**, **Security**, **Authorized IPs**: **Deactivate blocking** for API keys (line 7)                                                    |
   | `key_refused`                       | the key is wrong, deleted or past its end date                    | make a new key, replace `BREVO_API_KEY` (line 9)                                                                                                       |
   | `sender_refused`                    | the sender or the domain is not confirmed any more                | Brevo, **Senders, domains, IPs**: both must be green. `EMAIL_FROM` must be exactly that sender (lines 5 and 6)                                          |
   | `account_refused`                   | Brevo does not let the account send                               | sign in at Brevo, read its message, answer it                                                                                                          |
   | `daily_limit`                       | the plan's emails of the last 24 hours are used up                | nothing: they go out by themselves, critical ones first. Often? A bigger plan, and its number in `EMAIL_DAILY_LIMIT` (line 11)                          |
   | `bounced`, `bad_address`, `blocked` | this one address does not take email                              | correct the work address (**People**), or make the mailbox. `blocked` stays: at Brevo, **Transactional**, blocked contacts, unblock the address, once it is right |
   | `token_invalid_grant`               | only with Gmail: the password of the sending mailbox was changed  | a new refresh token, replace `GMAIL_REFRESH_TOKEN` (docs/12 part 11, Other ways)                                                                       |
   | `http_429`, `http_5..`, `timeout`   | Brevo was busy or away                                            | look at [status.brevo.com](https://status.brevo.com). The panel tried four times                                                                       |

3. Everything says `sent`, but nobody gets anything: look at Brevo, **Transactional**, **Logs**, for one address. It says what became of the email.
4. One phone only: **Settings**, **Devices**: turn push off and on again on that device. On an iPhone the panel must first be put on the home screen (share button, **Add to Home Screen**).
5. After a repair, ask somebody for a test remark. Tell people that messages of the outage are in the panel, in the bell and the **Inbox**, but were not sent.

## Alerts are silent, or there are too many

In the panel first: **Admin**, **Alert rules** shows for each rule whether it runs, how many alerts are open, its limits and who changed them last. By SQL:

1. Look: when did the alert check run, and what did it raise?

   ```sql
   select rule_code, state, severity, count(*), max(first_seen_at) as newest, max(last_seen_at) as last_checked
   from public.alerts where last_seen_at > now() - interval '2 days' group by 1, 2, 3 order by newest desc;
   select code, enabled, severity, params from public.alert_rules order by code;
   ```

2. **Silent:** `last_checked` is older than an hour: the jobs `kiganto-alerts-15m`, `-hourly` or `-daily` do not run: Background jobs. By hand, safe to repeat: `select alerts.run('15m');` (also `'hourly'`, `'daily'`).
3. **One rule silent:** does the page say **Off** or **Not running yet**? Is its source out of date? Rules on ads data wait for fresh numbers. Does the person who should get it lead the department? Alerts go to the lead set in the panel, and to the next one up when there is none.
4. **Too many:** the Founder or the Business Head decides. Most of the time the dates are wrong, not the rule. **Admin**, **Alert rules**, the rule: change its limit, its severity or who is told later, or take off **Switched on**. It counts from the next time the rule runs, and the page keeps the earlier values. Times such as the cut-off of the daily update are under **Settings**.
5. **In the first weeks** these are normal: "Get-started steps not done" for everybody with open steps, on the third working day after signing in; "Invoice unpaid" for the old invoices that were loaded. **Not there by design:** nobody owes a daily update or a weekly summary for a day before the panel was opened, which is the day the first Employee signed in (**Admin**, **Settings**, **Day the panel was opened**; the Founder or the Business Head corrects it there if somebody looked in too early). From then on everybody who has to write one owes it, from the first working day after they were added, **also when they never signed in**. If one person gets "Daily update missing" every day, look first whether they ever signed in: the Portal Admin's Overview names them under **People to set up**.
6. **One alert that nobody can solve now:** open it, **Snooze** (7 days in all for low and medium, 24 hours for high and critical) or **Hand over**. An alert clears itself when its cause is gone. Only a rule marked "A person must close it" shows **Resolve**.

## Client reports

The daily report goes out by itself at the time in **Settings** (10:30 in the morning), about the day before, to the contacts marked **Gets the daily report**. The monthly one is a draft from the 1st; the Account Manager approves and sends it.

1. Look: **Client reports**, the report. It says what it waits for, who got it and who did not, and why.

   | It says                                           | Do                                                                                                                                                                                      |
   | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | it waits for numbers                              | the ad account was not read to the end of the day yet: Data is out of date. It goes out by itself when they are there, until 9:00 pm. After that this day's report is not sent any more |
   | Sending is switched off                           | `LIVE_CALLS` or the email keys: Emails or phone notifications do not arrive                                                                                                             |
   | No answer came, so it may or may not have arrived | ask the client. The panel does not repeat it by itself, so that nobody gets it twice                                                                                                    |
   | The email came back                               | correct the address on the brand; then **Send to those who do not have it**                                                                                                             |
   | Waits: today's emails are used up                 | nothing, or a bigger plan at Brevo: Emails or phone notifications do not arrive                                                                                                         |
   | The email service refused our key, server, sender | Emails or phone notifications do not arrive; then **Send to those who do not have it**                                                                                                  |
   | The service did not take it                       | look at the address; then **Send to those who do not have it**                                                                                                                          |

2. **A wrong report went out:** monthly: **Correct this report**, change the text, approve and send; it arrives marked as corrected. Daily: write to the client yourself.
3. **An ad account we lost** holds the daily report up every morning. Get the access back, or archive the account (**Performance ads**, the account, **Archive the account**).
4. **A client wants no more reports:** take the tick off on the contact. "STOP" on WhatsApp does it by itself for that number.

## A wrong import

The order of a first load (holidays, people, brands, contracts, their services, what the clients signed, invoices, payments) is in docs/12 part 10. A file in the wrong order is refused, not half loaded.

**The check refuses a file:** nothing was written, so nothing is to repair. What each message means and how to save a sheet: docs/12 part 10. "Too many uploads. Try again in … seconds.": each person has 12 checks in 10 minutes, so wait. **Loaded twice by mistake:** the check says "This same file was loaded on … already." and refuses the rows; nothing is there twice.

An import writes all its rows or none. There is no "undo" button, because people may already have worked on the rows. One exception: what a client signed (`sows.csv`), see 3.

1. Look: which one was it?

   ```sql
   select i.id, i.sheet, i.file_name, i.status, i.rows_ok, i.applied_at, p.display_name as loaded_by
   from public.imports i left join public.people p on p.id = i.created_by order by i.created_at desc limit 20;
   ```

   Status `failed`, `ready` or `cancelled`: nothing was written, so there is nothing to repair. Correct the file and load it again.

2. Look: what did it write? Put in the id:

   ```sql
   select a.table_name, a.action, a.record_id, a.after from public.audit_log a join public.imports i on i.id = '<import id>'
   where a.actor_id = i.created_by and a.at between i.applied_at - interval '1 minute' and i.applied_at order by a.id;
   ```

3. **A few rows:** correct them in the panel. Nothing is deleted there; use the way each page offers: invoice **Void** (an invoice loaded with the wrong day of issue counts as sent on that day, and alerts follow its due day), payment **Cancel payment**, brand member **Last day**, contact or link **Archive**, deal **Lost**, a person who never existed: Someone leaves today. **A holiday:** **Remove from the list**, a passed one for 7 days after it was added. **A contract from before the panel:** on the brand's **Billing** tab, **Contracts without a deal**: the Business Head and the Head of Sales correct number, dates and fees, Finance number, GST and days to pay. A contract that should not be there: **End contract**. **What a client signed** (`sows.csv`, `sow_items.csv`): the Business Head or the Founder, on the client's page, **This month**, **End it or take it back**, tick **It was loaded wrongly: take it back**. That works for 30 days and only while nothing was delivered on it; then load the right file. Later: give it a **Last day** there.
4. **Many rows, noticed at once, before anyone worked on them:** talk to the coordinator, who writes the correction as a reviewed script. **Cannot be undone:** the Founder says yes; make a backup first.
5. **Everything is wrong and nothing else happened since:** Restore, to the last backup before the import. All work since that backup is lost for everyone, so this is only for the days before go-live.

## A deploy went wrong

The jobs of **Deploy production** run in order and stop at the first red one. What was done stays done.

| Red                                                                    | What is live now                             | Do                                                                                                                                                                     |
| ---------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CI**                                                                 | the old version                              | the coordinator fixes the code. Nothing was touched                                                                                                                    |
| **A person must approve, and nothing is missing**                      | the old version                              | read its lines: they name the missing value and the part of docs/12. "Nobody has to approve": the repository became private, or somebody removed the reviewers         |
| **Database, functions, settings, then the app**, a step before the app | the old app; the database may already be new | fix the cause, then **Re-run failed jobs** and approve again. Migrations that are in stay in and are skipped. The old app works with the new database for a short time |
| the same job, a step of the web host                                   | the old app, the new database                | the same. Often the 90-day token of the web host has ended                                                                                                             |
| **Smoke checks from outside**                                          | the **new** version, for everyone            | read the line. If the test sign-in answers, or sign-in is broken: go back at once                                                                                      |

**Going back to the version before** (a repair; the Founder or the Business Head says so): on the web host, **Deployments**, the last good one, **Instant Rollback** (Netlify: **Deploys**, **Publish deploy**). This changes only the app. **The database never goes back:** every change of it only adds, and undoing it by hand loses data. If the old app does not work with the new database, the coordinator writes a correction and deploys that.

Afterwards Vercel keeps showing the version you went back to, until you undo the rollback there or the next deploy is promoted. Tell the coordinator, so that the next deploy really goes live.

## Backups

There are two, on purpose:

|          | Supabase's own                             | The nightly copy                                      |
| -------- | ------------------------------------------ | ----------------------------------------------------- |
| When     | every day                                  | every night, 02:47 India time                         |
| Kept     | 7 days                                     | 56 days (8 weeks), and always the newest 7            |
| Where    | in the same Supabase account               | encrypted, in another company's storage               |
| Good for | "yesterday was still right"                | the account is lost, or a mistake noticed after weeks |
| Restore  | one click, but the panel is down meanwhile | by hand, see below                                    |

Point-in-time recovery (restore to any minute) is not bought (Q-29 default). If it is bought one day, Supabase stops its daily backups, because the add-on replaces them; the nightly copy goes on.

**Look, once a week:** GitHub, **Actions**, **Backup**: the last run is green and not older than a day. Supabase, **Database**, **Backups**: the newest is from last night.

**When the nightly run is red**, open it. The red step tells you what to do:

| Step                                         | Do                                                                                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Everything this run needs is present         | add what the line names (docs/12 part 7)                                                                                                                                                         |
| Copy the database                            | the password was changed, or the database is not reachable. "This database says ...": the reference points to another project, or the environment mark is missing (docs/12 part 2)               |
| Read the copy from start to end and count it | "outside the dumped schemas": the coordinator adds the new schema in `scripts/backup-check.mjs`, as copied or as left out with a reason. Anything else: run it again; twice red: the coordinator |
| Store, or Download it again                  | the storage key has ended, or the storage place is full or gone                                                                                                                                  |
| Delete copies past their time                | the lock of the bucket is longer than 56 days. The new copy is safe                                                                                                                              |

**When there is no run at all:** GitHub switches night runs off by itself after 60 days without any change in a public repository. **Actions**, **Backup**, **Enable workflow**. Also look whether the variable `BACKUPS` is still `on`. GitHub writes about a red run only to the person who last changed the schedule, so do look yourself.

### What the nightly copy holds

- **In it:** every table of the panel with every row, the audit log included; the shape of the database; and a list with the number of rows of each table.
- **Not in it:**
  - **uploaded files** (attachments). Supabase's own backup does not hold them either;
  - **sign-in accounts.** They are not needed: everybody signs in with Google again, and the panel links them by address by itself. People who have left stay locked out;
  - **keys** in Vault and in the function secrets. They come from the password manager;
  - the list of background jobs: the code puts them back;
  - **the environment mark** (schema `kiganto_environment`), left out on purpose: a copy of production must not call a drill production. The empty table comes along, the row does not.
- It is full of personal data. Whoever opens a copy treats it like the database itself: on a company computer with an encrypted disk, and deleted the same day.

## Restore

**Cannot be undone. The Founder says yes.** First decide what you need:

| Case                                            | Way                                                                                                                                                                    |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One record was changed wrongly                  | no restore. The audit log holds the old values: `select at, action, before, after from public.audit_log where record_id = '<id>' order by at;` Correct it in the panel |
| Some rows are gone or wrong, noticed after days | way B into a **new** project, then the coordinator copies back only those rows                                                                                         |
| The whole database is broken, noticed today     | way A                                                                                                                                                                  |
| The Supabase account or project is gone         | way B                                                                                                                                                                  |

### Way A: Supabase's own backup

1. Tell everyone: the panel is closed until you say so. Everything entered since the backup will be lost.
2. Run **Backup** for `production` once more, if it still works. Even a damaged state may help later.
3. Switch the background jobs off (docs/12 part 10).
4. Supabase, **Database**, **Backups**, choose the newest one **before** the damage, **Restore**. The project does not answer until it is done.
5. Check: After a restore, below.

### Way B: the nightly copy, into a new project

You need: a computer with the private backup key, Ubuntu (on Windows: WSL), the Supabase CLI, and the repository. Install the two tools once: `sudo apt install age postgresql-client`.

1. Make a new project in the organisation `Kiganto Global Production`, Mumbai, as in docs/12 part 2, with its own password. Note its project reference and its session pooler host.
2. **Leave out line 3 of docs/12 part 2, the environment mark.** Without it no background job starts while the rows are loaded. A real restore gets the mark in step 7; a drill never gets it.
3. Download the copy: Cloudflare, **R2**, the bucket, `kiganto-os/production/`, the newest file before the damage. Open it:

   ```bash
   mkdir -m 700 ~/restore && cd ~/restore
   age -d -i <file with the private key> <downloaded file> | tar -xz
   cat manifest.json | head -20
   ```

   The manifest names `last_migration` and `commit`. The newest file in `supabase/migrations/` of that commit must start with that number. If it does not (a copy of staging can be ahead of `main`), find the right commit with `git log --all -- "supabase/migrations/<last_migration>*"`.

4. Build the empty database from the code of that day. In the repository:

   ```bash
   git checkout <commit from the manifest>
   supabase link --project-ref <new reference>
   supabase db push --remote=<new reference> --skip-vault
   ```

   Type the new password when it asks. **Without any seed option.** The last migration it applies must be the one in the manifest.

5. Load the rows. All in one go: if one line fails, nothing is kept.

   ```bash
   export PGPASSWORD='<new password>'
   psql --single-transaction --set=ON_ERROR_STOP=1 \
     --host=<new pooler host> --port=5432 --username=postgres.<new reference> --dbname=postgres \
     -c "set session_replication_role = replica" \
     -f scripts/prod/restore-empty.sql \
     -f ~/restore/data.sql
   unset PGPASSWORD
   ```

   `restore-empty.sql` takes out the few rows the migrations brought, because the copy brings them again. It refuses as soon as the database holds one person, so it cannot empty a database in use.

6. Compare the numbers. This prints every table whose number of rows is not the one in the manifest; nothing printed is right:

   ```bash
   node -e 'const m=require(process.env.HOME+"/restore/manifest.json").tables;console.log(Object.keys(m).map(t=>`select ${"'"+t+"'"} as name, count(*) as now, ${m[t]} as in_copy from ${t} having count(*) <> ${m[t]}`).join(" union all ")+";")' > ~/restore/compare.sql
   psql --host=<new pooler host> --port=5432 --username=postgres.<new reference> --dbname=postgres -f ~/restore/compare.sql
   ```

7. **Drill:** stop here, write down the times, delete the project and the folder (`rm -rf ~/restore`).
   **Real restore:** now write the mark `production` (docs/12 part 2, line 3; if the table is there already, that is fine), but only if the old project is gone or its background jobs are off: two databases must not write to clients at the same time. Then go on with docs/12 parts 2 to 6 for the new project: settings, Google redirect address, function secrets, Vault, GitHub variables and secrets, the two Supabase values on the web host. Then **Deploy production**. Background jobs: the block in Background jobs. Uploaded files are lost if the old project is gone.
8. `git checkout` the branch you were on.

### After a restore

- [ ] The numbers fit (step 6, or for way A: people, brands and tasks as you remember them).
- [ ] One person of each kind signs in: Founder, Account Manager, employee.
- [ ] **Deploy production**, **Run workflow** is green.
- [ ] Background jobs are on, and **Backup** for `production` runs through.
- [ ] People who left since the backup: set them as left **again**. The backup does not know it.
- [ ] Data requests since the backup (candidates cleared, contacts removed): do them **again**, from the private register.
- [ ] Everyone knows from when the data is and what to enter again.

## Restore drill

Once a quarter, and once before go-live. IT does it, somebody else watches. The aim: does it work, and how long does it take?

- **Before go-live:** with a copy of **staging** (docs/12 part 7), into a new free project `kiganto-os-drill` in the staging organisation. Everything on staging is made up, so nothing can leak. A free organisation has room for two projects.
- **After go-live, every quarter:** with a copy of **production**, into a new project in `Kiganto Global Production`. Never into the staging project, and never into a free one: real data does not belong there. The project costs a few cents for the hours it exists.

Steps: Way B, 1 to 7. Never write the environment mark, set no key, turn on no provider: then the drill project sends nothing and lets nobody in. Delete it the same day, check that it is gone, and check that the downloaded copy is gone too.

Never use Supabase's own **Restore to a new project** for a drill: that copies the whole database, so the mark `production` and the background jobs would come along.

Write one line in `LOG.md`, with this table under it (numbers only, never a name):

| Restore drill                               |                  |
| ------------------------------------------- | ---------------- |
| Date, done by (role)                        |                  |
| Copy of (staging or production), from       |                  |
| Newest migration in the copy                |                  |
| Download and open: minutes                  |                  |
| Build the empty database: minutes           |                  |
| Load: minutes                               |                  |
| Tables, rows in the copy                    |                  |
| Tables whose numbers differ                 | must be 0        |
| Longest gap: work that would have been lost |                  |
| What did not work as this page says         |                  |
| Project and files deleted                   | yes or no        |
| Result                                      | passed or failed |

A drill that failed is an incident: repair it and do it again within a week. **Tried on 27 December 2026** with made-up data, on a local Supabase: copy, check, empty database, load, compare. 130 tables, 1,860 rows, no difference; the load took a second. The same runs in every CI run (`scripts/rehearse-install.sh`). **Not done yet:** the drill on hosted Supabase before go-live. Rights and network are different there, so it stays on the list.

## Personal data: requests and retention

India's DPDP Act gives people rights over their data. The Founder answers requests (Q-30 default). Confirm the time limits with a legal adviser; this page is not legal advice.

**Every request, the same six steps**

1. Give it a number in the private register: date, who asks, what they want.
2. Make sure that it is really them: answer only to the address or number the panel already has.
3. Look what there is (below). Must something be kept, for example invoices? Then say so.
4. The Founder says yes, in writing, with the number.
5. IT does it, with the Founder or HR watching. Check, and note who did it and when.
6. One line in `LOG.md`: "data request 3 done". Never a name.

The database writes each change to its audit log, but without the name of whoever used the SQL Editor. That is why the register names them.

### Someone who applied for a job

What there is: name, email, source, the steps with their reasons, interview notes. Candidates who were not hired are cleared by themselves 12 months after closing, every night (docs/07 §8, Q-30). On request it goes earlier:

```sql
-- Look: find the person. Do not save this query.
select c.id, c.name, c.stage, c.stage_at, r.role_title from public.candidates c
join public.requisitions r on r.id = c.requisition_id where c.email = '<address>' or c.name ilike '%<name>%';
```

```sql
-- Cannot be undone. One line for each id.
select private.clear_candidate('<id>');
```

- **Who may:** only the owner of the database can run it, so IT in the SQL Editor, after the Founder's yes. Talent and HR cannot do it in the panel, on purpose.
- **What it does:** name, email, source, reasons, interview notes and places are emptied. The stages and their dates stay, for the numbers; who it was does not.
- **Check:** the first query finds nothing; `select name, email, cleared_at from public.candidates where id = '<id>';` says "Details cleared".
- **By hand as well:** Google Calendar entries, emails, CVs in Drive, and remarks that name the person. Talent looks for those.

### Someone at a client, a lead or a creator

In the panel first: the Account Manager archives the contact (**Archive contact**). Then, after the Founder's yes, IT empties it. **Cannot be undone:**

```sql
update public.brand_contacts set name = 'Removed on request', email = null, phone = null, designation = null,
  receives_daily_report = false, whatsapp_opt_in = false where id = '<id>';
```

For a lead: `public.opportunities`, columns `contact_name`, `contact_email`, `contact_phone`. For a creator: `public.creators`, `name`, `manager_name`, `contact_email`, `contact_phone`. If a person only wants no more messages: untick **WhatsApp** and the daily report on the contact, nothing else.

Then the audit log: The audit log, below.

### Someone who works or worked here

- **See their data:** HR puts it together: the profile, **Private details**, leave, requests, reviews. There is no export button. IT helps with a query for one person id.
- **Delete it:** HR empties **Private details** (personal email, phone, birthday, emergency contact). Name and work stay as the record of who did what. When the law or a contract asks for more, the coordinator writes a script and the Founder says yes.

### The audit log

Every change is kept, with the values before and after. Nobody can change or delete a line, not even IT by accident: the database refuses. Birthdays, private phone numbers and the like are masked from the start, but **names and emails of clients' contacts, leads and creators are in there**, and stay after you empty the record itself.

- **How long:** 7 years (docs/07 §8, Q-30). Nothing deletes it by itself, and the first lines reach that age in 2034. Until then its size is what matters: `select pg_size_pretty(pg_total_relation_size('public.audit_log'));` The Pro plan includes 8 GB for the whole database.
- **To remove a person from it**, the lock must be opened for a moment. **Cannot be undone.** Approval: the Founder **and** the architect of the code, each in writing, before; and a line in `LOG.md` (rule G-17). It is done by hand and not as a migration, because a migration would sit in the public repository.

  First look, and note the number of lines:

  ```sql
  select count(*) from public.audit_log where table_name = '<table>' and record_id = '<id>';
  ```

  Then all in one go. Between the two `alter` lines the log is open, so never run a part of it:

  ```sql
  begin;
  alter table public.audit_log disable trigger audit_log_append_only;
  update public.audit_log a set
    before = (select jsonb_object_agg(k, case when k = any (c.cols) and v <> 'null' then '"[removed on request]"'::jsonb else v end) from jsonb_each(a.before) x(k, v)),
    after  = (select jsonb_object_agg(k, case when k = any (c.cols) and v <> 'null' then '"[removed on request]"'::jsonb else v end) from jsonb_each(a.after) x(k, v))
  from (select array['name', 'email', 'phone', 'designation', 'contact_name', 'contact_email', 'contact_phone', 'manager_name'] as cols) c
  where a.table_name = '<table>' and a.record_id = '<id>';
  alter table public.audit_log enable trigger audit_log_append_only;
  commit;
  ```

  Check three things: the same number of lines as before; no line shows the name; and the lock is closed again. This must be refused with "audit_log is append-only":

  ```sql
  update public.audit_log set ip = ip where false;
  ```

- **After 7 years**, once a year, the same way with `delete from public.audit_log where at < now() - interval '7 years';` between the two `alter` lines. The same two approvals.
- **Copies:** a removed person is still in the backups until those are gone: 7 days at Supabase, 56 days in the nightly copies. Say so in the answer. After a restore, do the request again.

### How long things are kept

| What                                   | Meant to be kept (Q-30)                      | Does something delete it today?                       |
| -------------------------------------- | -------------------------------------------- | ----------------------------------------------------- |
| Candidates not hired                   | 12 months after closing                      | yes, every night at 2:45                              |
| Audit log                              | 7 years                                      | no, by hand as above                                  |
| Notifications                          | 12 months, read or not                       | yes, every night at 4:00                              |
| Ad spend by the hour                   | 90 days                                      | yes, every night at 4:10. The totals of each day stay |
| Holidays, people, clients, work, money | as long as the company wants                 | no                                                    |
| People who left                        | their work stays; private details on request | by hand                                               |
| Nightly copies                         | 56 days                                      | yes                                                   |

## Limits against misuse

- **Signing in:** Supabase limits tries by itself. **Authentication**, **Rate Limits** shows the numbers; leave them.
- **Importing, sending, asking for access and website forms** have their own limits in the panel.
- **Asking the database many questions in a row** has no limit for each person. What could a signed-in person learn with that? One small thing: a record they may not see answers a little slower than one that does not exist. By guessing task keys or brand addresses and measuring the time, they could learn **that** something exists, never what it says.
  - Supabase's own way to limit requests works for writing only, not for reading ([Supabase's page](https://supabase.com/docs/guides/api/securing-your-api)), so it would not close this.
  - **Decision: accepted for now.** Only people with a company account can try, and thousands of questions show in Supabase, **Logs**, **API**. If it ever matters, the coordinator can make every request cost the same time (P1-T04p review, L-1).
- **Too much traffic from outside:** the web host's firewall. On Vercel: **Firewall**, the attack mode. A person then waits a few seconds; nobody is locked out.

## Known limits

Not faults: this is how the panel works today (27 December 2026).

**Work and people**

- Recurring tasks go to whoever the list names: the lead of the department, one person, everybody with a role, or the Account Manager of each active client. The lead gets them without a reviewer when they can hand them on; everybody else has their nearest Team Lead or unit head, Sales and Sales Operations the Head of Sales, Talent HR, and the rest the Business Head. A department that the Founder leads gets none.
- Nobody gets a recurring task that is due on their leave, before they start or after they left. Leave approved later than a task was made (up to 7 days ahead) leaves the task there; it does not count for their score.
- Recurring work for a client who left, is paused or has no contract any more, or whom the lead or the person does not have, makes no tasks. **Tasks**, **Recurring work** says why, and the lead is told once. What was missed is not made later.
- A department without a lead gets no weekly summary, no recurring work, and its handoffs wait for the head of the unit or the Operations Head. **Admin**, **Access mapping**, **Who leads what** names each one.
- A department may be led by somebody who is not a Team Lead, such as HR for HR. The weekly summary is asked of Team Leads only.
- Somebody who worked here before the panel and never signs in gets no alert and never counts as "missing". Only **People to set up** on the Portal Admin's Overview names them.
- HR, Finance and Account Managers cannot be anybody's manager. Their people report to the Business Head or a Team Lead in the panel.
- The person who waits to become HR gets no message while they wait. **Access mapping** says so.
- A request about the Business Head can be opened by the Founder only, in every list, search and number of the panel. Two limits: whoever holds the database itself (IT in Supabase, or whoever opens a backup) could still read it, so nobody opens the table of HR requests there without the Founder's yes. And it needs a Founder who can sign in; if requests to HR are switched off under **Settings**, this one cannot be sent in the panel either.
- No message is sent for performance reviews: not when one starts, not when one is due, not when one is shared.
- On notice and on leave show only to HR, the Founder and the Business Head on the pages. Somebody with technical knowledge can still read the status through the database's public door.
- Two holidays on the same day are not possible. A changed holiday does not move due times that are already set.
- A person's own phone number, location and shown name are changed by HR.

**Clients and money**

- What a client signed before the panel counts from the day it was loaded. Earlier months stay empty. It ends with its contract and rests while that is paused; what was signed on a deal in the panel does neither: it follows the client's own status.
- A client from before the panel gets no monthly report for the time before the load. A contract loaded up to the 15th: the first report is about that month. Loaded later: about the next month.
- Ending or pausing a contract tells nobody. It shows on the brand's **Billing** tab only. A pause cannot be planned ahead.
- The invoice for the month of a contract's last day is asked for in full, also when the client has left by then. A contract that ended during a pause owes none.
- **A client who leaves: end the contracts first**, then set the client's **Status**. A client set to paused or churned while a contract runs without an agreed end is asked for no more invoices.
- An ended contract can be reopened for 7 days; later a new one is needed. An end date that is typed on a form takes a planned end back.
- A due date that was wrong and noticed after its day still counts as missed in the KPIs.
- An ad account that is not in rupees shows counts, but no amounts.

**Connections**

- No connection to Meta, Google, YouTube, LinkedIn or WhatsApp has been tried with a real account yet. docs/08 lists for each what to compare on the first day.
- The panel only reads the ad platforms. It never pauses a campaign.
- WhatsApp goes to clients only, not to staff.
- A post is measured only when its link is recorded in the panel.

**Behind the scenes**

- Uploaded files are in no backup.
- **The database's memory.** The panel is quick because each connection remembers how to answer; that takes about 120 MB for each busy one. When pages fail for a minute at the busiest time and come back by themselves, look at the memory in Supabase, **Observability**, **Database**. Above 80%: take the next size of the server (docs/12, What it costs).
- Expired access and expired cover stop working by their date, but their rows stay.
- Every deploy to **staging** puts the role profiles back to the repository's version. Production keeps them.

## The calendar

| When                                | What                                                                                                                                                                   | Who             |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Every week                          | **Backup** green, **Sync runs** without failures, Supabase **Advisors** without red                                                                                    | IT              |
| Every month                         | the bills; database size; who holds the roles Founder, HR, Finance and Portal Admin                                                                                    | IT, Founder     |
| Every 50 days                       | LinkedIn, and Meta if its key has an end date: a new key in Vault, the new end date in **Integrations**                                                                | IT              |
| Every 80 days                       | new `VERCEL_TOKEN`, before the 90 days end; the same for staging's `NETLIFY_AUTH_TOKEN`                                                                                | IT              |
| Every quarter                       | restore drill; people who left but still have an account somewhere (Someone leaves today, 4)                                                                           | IT, HR          |
| Every year                          | new keys for Google service accounts; HR loads the holidays of the next year before it begins (**People**, **Holidays**); the retention periods with the legal adviser | IT, HR, Founder |
| Before a provider's date in docs/08 | for example a new Google Ads or Meta version                                                                                                                           | coordinator     |

## After every incident

Within two days, a quarter of an hour with everyone involved: what happened, when did we notice, what helped, what do we change so that it does not come back. No blame. In the private register: everything. In `LOG.md`: one line without names. If this page was wrong or missed something, correct it the same day.
