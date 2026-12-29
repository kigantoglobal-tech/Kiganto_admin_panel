# The real database, with the panel still on this PC

This page connects the panel to your real, empty Supabase project while the panel itself still runs on your own Windows PC. Do the steps in order, one at a time. Do not go on before "It worked when" is true.

- **Nothing is sent to anybody.** No email, no phone message. The automatic jobs are installed but switched off.
- **Only you can open the panel,** and only on this PC.
- **Never paste a password or a secret key into the chat.** If something stops, send the coordinator the last lines of the window. They hold no password.

Before you start, the coordinator must have told you: "the final version is in the folder". The script installs exactly the version in that folder.

## Step 1. Look at the project

In [supabase.com/dashboard](https://supabase.com/dashboard), open your project.

1. **SQL Editor**, **New query**, paste this, **Run**:

   ```sql
   select (select name from kiganto_environment.mark) as environment, (select count(*) from auth.users) as accounts;
   ```

   It must say `production` and `0`. If it says an account is there: **Authentication**, **Users**, delete it. If it says the table does not exist: docs/12 part 2, line 3.

2. **Authentication**, **Sign In / Providers**: switch **Email** off. Switch **Google** off too, for now. The rule that decides who may come in is installed in step 3. Your Google values stay saved.

It worked when: the answer is `production` and `0`, and Email and Google are off.

## Step 2. Enter four values

A script cannot do this for you: two of them are secret, so only you should see them.

1. Make a long random word. Open **PowerShell** (Start menu, type `powershell`), paste this line, press Enter:

   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); ($b | ForEach-Object { $_.ToString('x2') }) -join ''
   ```

   Copy the result into your password manager. Call it `CRON_SECRET`. Close the window.

2. In Supabase: **Edge Functions**, **Secrets**. Add two:

   | Name          | Value                                                    |
   | ------------- | -------------------------------------------------------- |
   | `APP_URL`     | `http://127.0.0.1:3000` (exactly this, nothing after it) |
   | `CRON_SECRET` | the long random word                                     |

   Add nothing else here. Above all, **not** `LIVE_CALLS`.

3. In Supabase: **Integrations**, **Vault**, **Secrets**, **Add new secret**. Add two:

   | Name                    | Secret                                                                                                                         |
   | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
   | `kiganto_functions_url` | `https://<project>.supabase.co/functions/v1`. For `<project>` put the 20 letters after `/project/` in the browser's address bar |
   | `kiganto_cron_secret`   | the same long random word                                                                                                      |

It worked when: each of the two pages lists two names.

## Step 3. Install the database

You need: your Supabase sign-in, and the database password (`PROD_DB_PASSWORD` in your password manager). Password lost? **Database**, **Settings**, **Reset database password**, only letters and digits.

1. Open the project folder in Explorer. Click into the address bar at the top, type `powershell`, press Enter.
2. Paste this line, press Enter:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\prod\connect-database.ps1
   ```

3. Answer what it asks:
   - **The 20 letters** of the project.
   - **Sign in.** It shows a link. Open it, sign in, type the code from the browser into the window.
   - Then it shows the project's **name**. Is it the right one? If not, close the window.
   - **The database password.** You see nothing while you paste. That is right.
   - It lists what it would install. Type `yes`.
4. Wait. Do not close the window.

If it says **STOPPED**, read the one sentence after it, do that, and paste the line again. That never does harm: it goes on where it stopped. Lines with **WRONG** are what to correct. Lines with **LATER** are normal.

5. The sign-in made a key for your Supabase account. The script has removed it from this PC. Remove it at Supabase too: your picture, **Account preferences**, **Access Tokens**, delete the newest one.

It worked when: the window says `READY. The real database is installed.`

## Step 4. The first four people

Only people who are in the panel can sign in. Nobody is in it yet.

1. Open [docs/12, part 9](12-production-setup.md#part-9-the-first-people-and-the-first-sign-in) and copy the first grey block.
2. Supabase, **SQL Editor**, **New query**, paste. Replace everything in `<...>`: Founder, Business Head, HR, IT. The email addresses must be the real company Google addresses.
3. **Run**. Do not save the query.

It worked when: you see four rows, and only the Founder has no manager.

## Step 5. Switch Google on

1. [console.cloud.google.com](https://console.cloud.google.com), project `kiganto-os`, **Google Auth Platform**, **Clients**. Open the client whose ID stands in Supabase (the one you made for this PC).
   - Under **Authorised redirect URIs** there must be `https://<project>.supabase.co/auth/v1/callback`, with your 20 letters. If not, **Add URI**, **Save**. Other lines may stay.
   - **Authorised JavaScript origins** stays empty.
   - It does **not** need `127.0.0.1` or `localhost`: Google sends people back to Supabase, and Supabase sends them to the panel.
2. Supabase, **Authentication**, **Hooks**: **Before User Created** is on. If it is off, stop and tell the coordinator.
3. Supabase, **Authentication**, **URL Configuration**. The script has filled this in. Compare:
   - **Site URL:** `http://127.0.0.1:3000`
   - **Redirect URLs:** `http://127.0.0.1:3000/auth/callback` and `http://127.0.0.1:3000/auth/callback\?**`
4. Supabase, **Authentication**, **Sign In / Providers**, **Google**: on. Client ID and secret are there (if not, paste them). **Skip nonce check** and **Allow users without an email** stay off. **Save**.

It worked when: Google is on, and the addresses are exactly the ones above.

## Step 6. Start the panel

1. Close the window of the trial panel. Both use the same address, so only one can run.
2. In the project folder (as in step 3), paste:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\prod\panel-on-this-pc.ps1
   ```

3. The first time it asks for the 20 letters and for the **publishable key**: Supabase, **Project Settings**, **API Keys**. It starts with `sb_publishable_`. **Never the secret key.**
4. The first start takes a few minutes. Then your browser opens.
5. Click **Sign in with Google**, as the Founder.
6. Now try somebody who must **not** get in: in a private window, a company account that is not one of the four. The page must say "This account cannot sign in to Kiganto OS."

Always open `http://127.0.0.1:3000`. With `localhost` the sign-in does not work.

Leave the window open while you use the panel. Close it to stop the panel. Next time, paste the same line: it starts in seconds.

It worked when: the Founder sees **Overview**, and the other account is refused.

The panel is empty now. That is right. How to fill it: docs/12 part 10. Before real data goes in, read the next two parts.

## What is different from the full go-live

|                          | Now                                                          | After go-live (docs/12)       |
| ------------------------ | ------------------------------------------------------------ | ----------------------------- |
| Who can open it          | only somebody at this PC                                     | everybody in the company      |
| Address                  | `http://127.0.0.1:3000`                                      | `https://os.kiganto.com`      |
| When this PC is off      | no panel. The data is safe at Supabase                       | the panel runs                |
| Alerts, KPIs, reminders  | not worked out: the jobs are off                             | on                            |
| Email and phone messages | none                                                         | on                            |
| New version              | the coordinator says so; then step 3 again, then step 6      | GitHub, with your approval    |
| Second copy of the data  | only Supabase's own daily copy, and only on the **Pro** plan | a second one every night      |

On Supabase's Free plan there is no daily copy, and a project that nobody uses for a week is paused. So: **Pro before real data goes in.** That costs money, and the Founder decides it.

## Going back

**Before real data is in,** you can start from zero at any time. Do not empty the database by hand. Make a new project instead:

1. Supabase, **Project Settings**, **General**, **Delete project**. Look at the name twice.
2. Make a new one as in docs/12 part 2 (Mumbai, the mark `production`, a new password).
3. Start again at step 1 of this page. The 20 letters are new, so change them in the Vault value and in the Google client, and enter the Google client ID and secret in Supabase again. In step 6 add ` -Forget` to the end of the line once.

**After the first real client, person or invoice is in, nobody does this any more.** Not you, not the coordinator, not a script. A mistake is then corrected in the panel, or by a new version. A lost database comes back only from a copy (docs/runbook.md, Restore).

## Later: GitHub takes over

When the web host and the address are ready, go on with docs/12 at part 3. The project stays, and so does everything in it. What to do differently:

1. **Part 2** is done, except line 6 (the user for the deploy).
2. **Part 4:** make the client `Kiganto OS production` as it says there, with the same `https://<project>.supabase.co/auth/v1/callback`. Enter its ID and secret in Supabase.
3. **Part 5:** the four values are there. Change only `APP_URL`, to `https://os.kiganto.com`, right before the first deploy.
4. **Part 8:** the deploy looks at what is installed and adds only what is new. That works because the script writes the same list of versions as GitHub does. One condition for the coordinator: the version installed from this PC must be part of `main`, and none of its migration files may have been changed or renamed since.
5. The deploy puts the internet address in place of `http://127.0.0.1:3000`. From then on sign-in on this PC's own panel no longer works. That is right: stop using it. The script of step 3 then refuses too, so it cannot undo this.
6. **Part 9** is done. In **part 10** the jobs are off already. **Part 12** switches them on.
