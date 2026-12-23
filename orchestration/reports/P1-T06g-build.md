# P1-T06g build report, round 1

Turn Google sign-in on. Built in the worktree `admin_panel-p1-t06g` on branch `p1-t06g` (from p1-foundation at bdcc12e). No commit, no push, nothing remote. LOG.md, BUILD_PLAN.md and QUESTIONS.md were not edited. No `.env*` file except `.env.example` was read, and no secret or client ID is in any file.

## Result

- `supabase/config.jsonc`: the Google block for the "Kiganto OS local" client. `enabled` stays `false` in the file. `supabase/.env` turns Google on with `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=true`. The block sets `redirect_uri` to `http://127.0.0.1:54321/auth/v1/callback`.
- `supabase/.env.example` names the three variables, with no values.
- On the login page, the Google button sends `hd=kigantoglobal.com` (`queryParams`). The button already existed (P1-T06a).
- Tests:
  - a new pgTAP file, `auth/google_identity_shape.test.sql`, with 24 tests; 5 of 5 mutants were caught;
  - a new unit test for the hint, plus an updated deep-link test; removing the hint fails both.
- I tried four `.env` cases, plus the `"enabled": "env(...)"` form, with Supabase CLI 3.7.0 on a scratch copy of the config. With no `supabase/.env`, `supabase start` works and Google is off. The shared stack was not touched.
- Needs the human: the live checks in section 6, and the client IDs in LOG.md (section 5).

## 1. How Google is turned on (CLI 3.7.0, tested)

The CLI does two things that matter here:
- it loads `supabase/.env`;
- it reads any `SUPABASE_<SECTION>_<KEY>` variable as an override of that config key.

So `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=true` flips `auth.external.google.enabled`, and the file can keep `false`. Without `supabase/.env` (CI, every agent), nothing changes.

**Method.**
- A scratch project in `scratchpad/t06g-cfg*`: a copy of this worktree's `config.jsonc`, migrations and seeds. Only `project_id` was changed (`t06g-scratch`), plus the ports (56xxx instead of 54xxx), so that it could not touch the shared stack `kiganto-os`.
- The tested copy and the final file differ only in `project_id`, the ports and comment lines. I checked that with a script that drops the comments and diffs the rest; its output lists only `project_id` and the 9 port lines.
- Each case runs `supabase start -x realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor` (only db and auth). It then reads the auth container's `GOTRUE_EXTERNAL_GOOGLE_*` environment and auth's own `/settings`, and runs `supabase stop --no-backup`.
- The start log went to a temp file and was deleted; only status lines were printed.
- The `.env` files in the scratch dirs held made-up values (`fixture-local-client.apps.googleusercontent.test`, `fixture-not-a-secret`). The scratch dirs are deleted.

**Config parse only** (`supabase status --workdir <dir>`: "No such container" means the config parsed):

```
== envbool-unset   ("enabled": "env(SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED)", no .env)
{"_tag":"Error","error":{"code":"CliConfigValueError","message":"Invalid auth.external.google.enabled in supabase\\config.jsonc: \"env(SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED)\" is not true or false."}}
== envbool-set     (same, .env sets it true)
{"_tag":"Error","error":{"code":"StatusDbInspectError","message":"failed to inspect container health: ... No such container: supabase_db_t06g-scratch"}}
== true-unset      ("enabled": true, no .env)
{"_tag":"Error","error":{"code":"StatusDbInspectError", ... No such container ...}}
```

So `"enabled": "env(...)"` breaks the config for everyone without `supabase/.env`, and I did not use it. `"enabled": true` parses with no `.env`, and Auth would get the literal `env(...)` text. That is the hazard the BUILD_PLAN row names.

**Real `supabase start` with the final block** (`enabled: false` in the file):

```
== t06g-cfg: supabase/.env present: no
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)
GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback
GOTRUE_EXTERNAL_GOOGLE_SECRET: other: env(... length 41
auth /settings external.google: False
auth container state: running
{"project_id_filter":"t06g-scratch","backup":false,"message":"Stopped supabase local development setup."}
t06g-scratch containers left: 0

== t06g-cfgB: supabase/.env present: yes   (ENABLED=true, fixture ID, fixture secret)
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=fixture-local-client.apps.googleusercontent.test
GOTRUE_EXTERNAL_GOOGLE_ENABLED=true
GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback
GOTRUE_EXTERNAL_GOOGLE_SECRET: the fixture value from .env
auth /settings external.google: True
auth container state: running
{"project_id_filter":"t06g-scratch","backup":false,"message":"Stopped supabase local development setup."}
t06g-scratch containers left: 0

== t06g-cfgC: supabase/.env present: yes   (ENABLED=true, ID and secret left empty)
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)
GOTRUE_EXTERNAL_GOOGLE_ENABLED=true
GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback
GOTRUE_EXTERNAL_GOOGLE_SECRET: other: env(... length 41
auth /settings external.google: True
...
t06g-scratch containers left: 0

== t06g-cfgD: supabase/.env present: yes   (.env.example copied as it is: all three empty)
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)
GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback
GOTRUE_EXTERNAL_GOOGLE_SECRET: other: env(... length 41
auth /settings external.google: False
...
t06g-scratch containers left: 0
```

What the cases show:
- **No `.env`, or the example copied without values:** Google is off and `supabase start` works. This covers CI's `supabase start -x studio,imgproxy` and every agent.
- **Values filled in and `ENABLED=true`:** Google is on with the real values.
- **Case C.** The CLI treats an empty variable as unset. So `ENABLED=true` with an empty ID turns Google on with the literal text. I did not test what Google answers to that client: I expect it to refuse a client it does not know. The hook still guards every sign-up. `.env.example` and the config comment say to fill in both values before setting `true`.
- **Honest note.** My first run of case B ended `supabase start exit=1`, with no auth container. My log filter did not keep the cause: it kept only Postgres start-up lines. The same case run again, with no change, passed (above), as did C and D after it. Agents were using the machine heavily at the time (7.7 GiB). I take it as a resource or timeout failure, but did not prove that.

`supabase db reset` reads the same config the same way, and it was not run separately on the scratch project. The pgTAP below ran on kdb, which applies the migrations itself.

## 2. What changed

| File | Change |
|---|---|
| `supabase/config.jsonc` | Google block: `enabled: false` kept, with a comment on how `.env` turns it on and why not `env()` on `enabled`. `client_id` and `secret` use `env(...)`. `redirect_uri` is `http://127.0.0.1:54321/auth/v1/callback` (docs/10 step 8.5.2). `skip_nonce_check` stays false: it is only for ID-token sign-in, which is not used. The old `TODO(Q-02)` comment is gone (see section 7). |
| `supabase/.env.example` | `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=`, `..._CLIENT_ID=` and `..._SECRET=`, empty, with instructions. `supabase/.env` is ignored by the root `.gitignore` (`git check-ignore -v supabase/.env` gives `.gitignore:2:.env*`). |
| `web/src/app/(auth)/login/google-sign-in-button.tsx` | `GOOGLE_HOSTED_DOMAIN_HINT = "kigantoglobal.com"` (Q-01); `signInWithOAuth` gets `queryParams: { hd }`. The comment says it is a hint, not a check. |
| `web/src/app/(auth)/login/google-sign-in-button.test.tsx` | New test "asks Google for company accounts only (hd hint, Q-01)". The deep-link test now expects `queryParams`. |
| `supabase/tests/auth/google_identity_shape.test.sql` | New, 24 tests (section 3). |

No SQL, migration, spec or dependency change.

## 3. Tests

### pgTAP: `auth/google_identity_shape.test.sql` (new, kdb)

P1-T06's `auth_hook.test.sql` already covers the domain refusal and `email_verified` false, missing, the string `"true"`, and the number 1. It does so with small payloads. The new file feeds the same functions rows shaped like the ones Supabase Auth writes for a Google sign-up:
- the full Google claims: iss, sub, name, picture, email, `email_verified`, `phone_verified`, provider_id, full_name, avatar_url, and `custom_claims.hd`;
- `email_verified` left out, which is how Auth stores false;
- an `auth.users` row with `encrypted_password` set to `''` or null, and `app_metadata` provider google.

The tests:
- **Hook (11):**
  - accepted: the full claims; mixed case; no `hd` at all;
  - refused:
    - `email_verified` left out or false, with `hd` present;
    - `email_verified` only under `custom_claims`;
    - a forged `hd` (an allowed domain, or the company domain) on a domain that is not allowed;
    - a verified personal account on another domain;
    - not in `people`;
    - an allowlisted address in `user_metadata.email` only.
- **Insert guard, R2-O3 (3):**
  - allowed: the Google sign-up row with `encrypted_password` `''`, and with null;
  - refused: the same row with a password on a real domain.
- **Linking (5):**
  - linked: the full identity; the account with a null password;
  - not linked: `email_verified` left out; `email_verified` only under `custom_claims`; a forged company `hd` on a blocked domain.
- **Later sign-in and the sign-in record (5):**
  - rewriting `identity_data` is not refused, and the link stays;
  - the session insert writes one `sign_in` audit row, through the P1-T05 insert guard, and sets `first_sign_in_at`.

**Mutants** (`scratchpad/t06g-mut/mut.py`). Each one:
1. takes the live function from `pg_get_functiondef`;
2. applies one change;
3. runs the file;
4. restores the function and compares md5 values.

```
md5 at start: {'before_user_created': '53001803965fba67611304810068981d', 'link_person_from_identity': '7d45ddfd22080505805dd4c7fd7685f6', 'is_password_account': '9ab088da7f8806482b90db7e5bf16869'}
baseline: PASS ok auth/google_identity_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
| M1 hook ignores email_verified | applied=True | FAIL (caught) | ... ok=21 not_ok=3 errors=0 | restored identical=True |   (tests 4, 5, 6)
| M2 hook trusts the hd claim for the domain | applied=True | FAIL (caught) | ... ok=22 not_ok=2 errors=0 | restored identical=True |   (tests 7, 8)
| M3 link also reads custom_claims.email_verified | applied=True | FAIL (caught) | ... ok=23 not_ok=1 errors=0 | restored identical=True |   (test 18)
| M4 link ignores email_verified | applied=True | FAIL (caught) | ... ok=22 not_ok=2 errors=0 | restored identical=True |   (tests 17, 18)
| M5 guard counts an empty password as a password | applied=True | FAIL (caught) | ... ok=13 not_ok=1 errors=19 | restored identical=True |   (test 12: "died: 42501")
final: PASS ok auth/google_identity_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
md5 at end:   {'before_user_created': '53001803965fba67611304810068981d', 'link_person_from_identity': '7d45ddfd22080505805dd4c7fd7685f6', 'is_password_account': '9ab088da7f8806482b90db7e5bf16869'}
```

**A first mutant run was invalid, and I threw it away.**
- It took the original functions from migration 13. Migration `05b_hardening` redefines them later, so the restore put back older versions.
- It also sent the SQL in Python text mode, which adds CR characters on Windows.
- I rebuilt kdb (`kdb.sh up`) to undo it, fixed the script (byte I/O, originals from the database), and ran the clean run above. The files below then ran on a newly built kdb.

### Affected pgTAP files (kdb, fresh `up`, after the mutants)

```
$ kdb.sh test t06g <wt> auth/google_identity_shape.test.sql auth/auth_hook.test.sql auth/session_check.test.sql auth/ban_check.test.sql rls/01_grants.test.sql schema/00_spec_columns.test.sql
ok auth/google_identity_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
ok auth/auth_hook.test.sql plan=172 ok=172 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
#         have: 1
#         want: 0
ok auth/ban_check.test.sql plan=29 ok=29 not_ok=0 errors=0
ok rls/01_grants.test.sql plan=30 ok=30 not_ok=0 errors=0
ok schema/00_spec_columns.test.sql plan=2477 ok=2477 not_ok=0 errors=0
kdb summary: files=6 tests=2773 failed_files=1
```

- `session_check` test 10 is the known kdb limitation: the stand-in `auth.refresh_tokens` has no cascade from `auth.sessions`, which the real auth schema has. P1-T18-build.md reports the same failure. This task changes no SQL.
- I did not run `02_policy_shape` or `03_policy_shape_t04`, because no policy changed.
- All pgTAP results here come from kdb. The full suite runs in CI.

### Web (`web/`, after `pnpm install --frozen-lockfile`)

```
$ pnpm typecheck
✓ Types generated successfully
typecheck exit=0
$ pnpm lint
lint exit=0
$ pnpm format:check
All matched files use Prettier code style!
format exit=0
$ pnpm test
 Test Files  49 passed (49)
      Tests  756 passed (756)
$ pnpm build
build exit=0      (route table printed; /login ◐ partial prerender)
$ pnpm exec vitest run "src/app/(auth)/login/google-sign-in-button.test.tsx" --reporter=verbose
 ✓ ... starts Google sign-in back to /auth/callback with the deep link
 ✓ ... asks Google for company accounts only (hd hint, Q-01)
 ... Tests  7 passed (7)
```

- **Hint mutant.** I deleted the `queryParams` line and ran the file: "Tests 2 failed | 5 passed (7)". The two failures were the deep-link test and the hint test. Then I restored the file from a copy.
- **A later comment-only edit** to the button's doc comment came after the full gates. Then `prettier --check` and `eslint` on both button files passed.

## 4. What only a live Google sign-in can show

These cannot be checked locally until `supabase/.env` exists, and they need a real Google account:
1. **`email_verified` is true in the real identity data.** The hook reads `user_metadata.email_verified`, and the linking trigger reads `identity_data.email_verified`. Supabase Auth leaves the key out when Google says false. The tests assume Auth copies Google's verified flag into both places, so check it once on a real row (section 6, step 4).
2. **A real Google sign-up passes the auth.users insert guard and links (P1-T06 QA R2-O3).** The tests use `encrypted_password` `''` and null, and provider google. The real row's columns should be confirmed.
3. **The Before User Created payload carries `app_metadata.provider = 'google'`.** The hook refuses any other provider. If a real Workspace person in `people` is refused, this is the first thing to check.
4. **The `hd` hint narrows Google's account chooser.** With the Internal audience, Google itself blocks accounts outside the Workspace organisation (`org_internal`) before Supabase sees them. So the hook's domain refusal can be seen live only for an organisation account that is not on an allowed domain or is not in `people`.

## 5. Steps for the user

### Local (`supabase/.env`)

1. Copy `supabase/.env.example` to `supabase/.env`. Fill in the **Kiganto OS local** client from the password manager:
   - `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=` the local client ID;
   - `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=` the local client secret;
   - `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED=true`, set **after** both values above.
2. In Google Cloud, check that the local client's authorised redirect URI is exactly `http://127.0.0.1:54321/auth/v1/callback`.
3. After this branch is merged, run `supabase stop`, then `supabase start`, from the repository. Agents share this stack, so ask the coordinator for a quiet moment, or take the lock.
4. Never paste the secret in chat, LOG.md, a report or a commit. `supabase/.env` is git-ignored.

### Staging dashboard (after P1-T23 has migrated staging)

1. **First**, in Authentication, then Hooks, turn on **Before User Created** with Postgres function `auth_hooks.before_user_created`. P1-T23 migrates the function. Turning Google on before the hook would let any organisation account create an auth user. That user would see nothing, since `me()` is null and there would be no link, but it should not exist.
2. In Authentication, then Sign In / Providers, then Google:
   - turn Google on;
   - paste the **Kiganto OS staging** client ID and secret;
   - leave "Skip nonce check" and "Allow users without an email" off;
   - click Save.
3. In Google Cloud, the staging client's authorised redirect URI must be exactly `https://hysfptkffgzjmxjjbsmf.supabase.co/auth/v1/callback`.
4. P1-T23 sets the Site URL and Redirect URLs (Authentication, then URL Configuration). They need the same shape as config.jsonc: `https://<staging app host>/auth/callback` and `https://<staging app host>/auth/callback\?**`, with no wildcard host.

### LOG.md (the coordinator writes it; agents do not edit LOG.md)

Record the two **client IDs only**, never the secrets, in one line in the usual format, for example:

`2026-12-2x | P1-T06g | - | HUMAN | Google OAuth clients created (docs/10 step 8): local client ID <...>.apps.googleusercontent.com (redirect http://127.0.0.1:54321/auth/v1/callback); staging client ID <...>.apps.googleusercontent.com (redirect https://hysfptkffgzjmxjjbsmf.supabase.co/auth/v1/callback); audience Internal; secrets only in the password manager, supabase/.env and the staging dashboard`

The BUILD_PLAN row names LOG.md for this ("client IDs in LOG.md").

## 6. Live checks once Google verification is finished

Local, after the steps above:
1. `curl -s http://127.0.0.1:54321/auth/v1/settings` shows `"google":true` under `external`.
2. The seeds are fictional, so give yourself a person **in the local database only** (it is reset by `db reset`, and never committed, per G-13). For example, to take the seeded Founder row:
   `docker exec supabase_db_kiganto-os psql -U postgres -c "update public.people set work_email = '<you>@kigantoglobal.com' where work_email = 'asha.test@kigantoglobal.test'"`
3. At `http://127.0.0.1:3000/login`, click Sign in with Google:
   - the account chooser offers only kigantoglobal.com accounts (`hd`);
   - after choosing, you land on your home page (`/`).
4. Run `docker exec supabase_db_kiganto-os psql -U postgres -c "<sql>"` with this SQL, which shows no secrets:
   ```sql
   select i.provider, i.identity_data->>'email_verified' as idv, i.identity_data->'custom_claims'->>'hd' as hd,
          u.raw_user_meta_data->>'email_verified' as umv, u.raw_app_meta_data->>'provider' as prov,
          coalesce(u.encrypted_password,'') = '' as no_password,
          (select p.auth_user_id = u.id from public.people p where lower(p.work_email) = lower(u.email)) as linked,
          (select count(*) from public.audit_log a join public.people p on p.id = a.actor_id
            where a.action = 'sign_in' and p.auth_user_id = u.id) as sign_ins
   from auth.users u join auth.identities i on i.user_id = u.id where i.provider = 'google';
   ```
   Expected: `idv = true`, `umv = true`, `prov = google`, `no_password = t`, `linked = t`, `sign_ins >= 1`. That closes R2-O3 and the `email_verified` check.
5. **Refusal:** sign in with a kigantoglobal.com account that is **not** in `people`.
   - `/login` shows "This account is not allowed to sign in to Kiganto OS. Use your company Google account, or ask HR to check your access."
   - `select count(*) from auth.users where email = '<that address>'` is 0.
6. **Optional:** remove `hd` from Google's URL by hand and choose a personal Gmail account. Google should stop it (`org_internal`). If it ever gets through, the hook refuses it as in step 5.

On staging, after P1-T23: do steps 3 to 5 against the staging app, using the SQL editor for step 4. The Founder signs in with Google (G-1).

## 7. Decisions and notes

1. **`enabled` stays false in the file; `.env` flips it through the CLI's variable override.** This is the only form I found that keeps `supabase start` working without `.env` and turns Google on only where `.env` sets it (section 1). For the coordinator: if a later CLI version stops loading `supabase/.env` or stops reading `SUPABASE_*` overrides, Google stays off. That fails closed.
2. **The `hd` hint is UI only.** Nothing in SQL reads it, and two mutants (M2, M3) show the tests would catch it if anything did.
3. **`TODO(Q-02)` removed from config.jsonc.** The user reports that the Workspace admin work for sign-in is done: the clients exist (LOG 2026-12-23 coordinator line). Q-02 itself is still blank in QUESTIONS.md, and it also covers calendar access (Q-20) and DNS records (Q-03). Please record the answer. **Coordinator decision:** if you want the TODO kept until then, it is one comment line.
4. **"Google OAuth verification is still pending."** With Audience **Internal** (docs/10 step 8.4), Google needs no app verification for sign-in. If the pending verification is for the Gmail API sender (Q-03), or for an External audience, the user should confirm which one. Google sign-in should not need to wait for it.
5. **Write paths.** I wrote only `supabase/config.jsonc` (the Google block), `supabase/.env.example`, the button and its test (hint only), a new test file and this report. `.env.example` is not listed in the row's Writes, but the task brief asks for it (P0-T03 made it).
6. **Not done here:**
   - the live checks in section 6, which need the user;
   - turning Google on in the staging dashboard, which is the user's step after P1-T23.

## 8. Scratch and cleanup

- `kdb-t06g` was removed (`kdb.sh down t06g`: "removed kdb-t06g").
- The scratch project's containers were stopped each time ("t06g-scratch containers left: 0").
- `docker ps -a` then showed no `t06g` container.
- The scratch dirs with made-up `.env` values were deleted.
- Kept in the scratchpad: the mutant script `t06g-mut/mut.py`, `t06g-cfg/` (a config copy with no `.env`), `t06g-start.sh`, and the web test and build logs.

## git status --short

```
 M supabase/.env.example
 M supabase/config.jsonc
 M web/src/app/(auth)/login/google-sign-in-button.test.tsx
 M web/src/app/(auth)/login/google-sign-in-button.tsx
?? supabase/tests/auth/google_identity_shape.test.sql
?? orchestration/reports/P1-T06g-build.md
```
