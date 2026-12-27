# P1-T06g QA report (combined review with security; security is in P1-T06g-security.md)

Tester: qa-tester. I did not build this, and I reproduced each claim myself. Worktree `admin_panel-p1-t06g`, branch `p1-t06g`, head `497a1c9` (draft PR), diff `git diff 497a1c9~1 497a1c9`.

- I did not read `supabase/.env`, and no secret was printed or written.
- The shared stack `kiganto-os` was not restarted or reset. Its container list is the same at the end as at the start.
- Configuration cases ran on a scratch project copy:
  - `project_id` `qa-t06g`, ports 573xx;
  - db, auth and kong only;
  - made-up values only (`qa-fixture-local.apps.googleusercontent.test`, `qa-fixture-not-a-secret`).
- pgTAP ran on my own kdb (`kdb-qat06g`). Both were removed at the end (section 7).

## Verdict

- **Everything an agent can test passes, and I found no defect.** Specifically:
  - the config;
  - the `.env` switch;
  - the `hd` hint, end to end through Auth to Google's URL;
  - the new pgTAP file, which caught 4 of 4 of my own targeted mutants;
  - the web test;
  - the user steps, which are correct.
- **Three acceptance criteria are live checks that need the human's real Google sign-in**, so I cannot verify them:
  - a `kigantoglobal.com` account signs in and lands on its home page;
  - `email_verified` is true in the real identity data;
  - a real Google sign-up passes the insert guard and links (R2-O3).
- Agents may not hold the client secret, and the real client cannot be used here. So the verdict is **BLOCKED** on the human's live checks in build report section 6, not FAIL.
- **To unblock:** the human runs section 6 steps 1 to 5 locally. The step 4 query shows `idv = true`, `umv = true`, `prov = google`, `no_password = t`, `linked = t`, `sign_ins >= 1`, and the step 5 refusal works. Then this can be marked PASS.

## 1. Write paths

`git diff --name-only 497a1c9~1 497a1c9`:

```
orchestration/reports/P1-T06g-build.md
supabase/.env.example
supabase/config.jsonc
supabase/tests/auth/google_identity_shape.test.sql
web/src/app/(auth)/login/google-sign-in-button.test.tsx
web/src/app/(auth)/login/google-sign-in-button.tsx
```

- The row's Writes are `supabase/config.jsonc` (Google block) and `web/src/app/(auth)/login/**` (hint only). Tests and the report are always allowed.
- `supabase/.env.example` is outside the row. The builder states this (decision 5): it is the file P0-T03 made for these names. It holds empty values only. I accept it.
- In `config.jsonc` only the Google block and its comment changed: `redirect_uri` moved from `""` to `http://127.0.0.1:54321/auth/v1/callback`, and `enabled` stays `false`.
- No migration, spec or generated file changed (`git diff --name-only ... -- supabase/migrations` lists 0 files).

## 2. Acceptance criteria

| Criterion | Result | Evidence |
|---|---|---|
| `supabase start` works with no `.env` | **pass** | section 3, case "none": exit 0, `GOTRUE_EXTERNAL_GOOGLE_ENABLED=false`, `/settings` google False |
| … and with only the `.env.example` copy | **pass** | case "example": exit 0, Google False |
| Google on only when `ENABLED=true` and both values are set | **pass, with the known gap** | Both set: on. `ENABLED=false` with both set: off. No `.env`: off. The example copy: off. `ENABLED=true` with empty values also turns it on with the literal `env(...)` client. This is documented in `.env.example` and in the config comment, and is broken, not exploitable (security L-2). |
| `hd` hint sent | **pass** | section 3: supabase-js's own `signInWithOAuth` call sends `hd=kigantoglobal.com`, Auth forwards it, and Google's URL carries `hd=kigantoglobal.com`. Unit test 7 of 7. |
| Another domain is refused by the hook | **pass (SQL)**, live part open | `google_identity_shape` tests 7–9 and 11; P1-T06's 172 hook tests; mutants N2 and N4 |
| `email_verified` true in the real identity data | **BLOCKED** (human, live) | The SQL side is tested: tests 4–6 and 17–18; mutant N1 |
| A real Google sign-up passes the insert guard and links (R2-O3) | **BLOCKED** (human, live) | The SQL side is tested with Auth-shaped rows: tests 12–16; mutant N3 |
| A `kigantoglobal.com` account signs in and lands on its home page | **BLOCKED** (human, live) | needs the real client and a Workspace account |
| The user steps are correct and complete | **pass**, with two suggestions | section 5 |

## 3. Configuration cases (CLI 3.7.0, scratch project)

**Method.**
- `run-case.sh` writes the case's `supabase/.env` with fixture values, or no file.
- It runs `supabase start --workdir . -x realtime,storage-api,imgproxy,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor`.
- It reads the auth container's `GOTRUE_*` environment and `GET :57321/auth/v1/settings`. When Google is on, it runs `probe.cjs`.
- It stops with `supabase stop --no-backup`. The start log went to a file, was never printed, and was deleted.
- The scratch config differs from the worktree's only in `project_id` and 8 port lines (a `diff` run printed only those).

**The six cases** (secret column: what Auth received, as "the QA fixture value" or the literal text):

```
== case none (env mode none): supabase/.env present: no
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)
GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback
GOTRUE_EXTERNAL_GOOGLE_SECRET: literal: env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)
GET :57321/auth/v1/settings external.google: False

== case example (env mode example): supabase/.env present: yes
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)
GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
GET :57321/auth/v1/settings external.google: False

== case full (env mode full): supabase/.env present: yes        (ENABLED=true, both fixture values)
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=qa-fixture-local.apps.googleusercontent.test
GOTRUE_EXTERNAL_GOOGLE_EMAIL_OPTIONAL=false
GOTRUE_EXTERNAL_GOOGLE_ENABLED=true
GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI=http://127.0.0.1:54321/auth/v1/callback
GOTRUE_EXTERNAL_GOOGLE_SKIP_NONCE_CHECK=false
GOTRUE_EXTERNAL_GOOGLE_SECRET: the QA fixture value
GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED=true
GOTRUE_SECURITY_MANUAL_LINKING_ENABLED=false
GET :57321/auth/v1/settings external.google: True

== case emptytrue (env mode empty-true): supabase/.env present: yes   (ENABLED=true, both empty)
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)
GOTRUE_EXTERNAL_GOOGLE_ENABLED=true
GOTRUE_EXTERNAL_GOOGLE_SECRET: literal: env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)
GET :57321/auth/v1/settings external.google: True

== case idonly (env mode id-only): supabase/.env present: yes        (ENABLED=true, ID set, secret empty)
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=qa-fixture-local.apps.googleusercontent.test
GOTRUE_EXTERNAL_GOOGLE_ENABLED=true
GOTRUE_EXTERNAL_GOOGLE_SECRET: literal: env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)
GET :57321/auth/v1/settings external.google: True

== case falsefull (env mode false-full): supabase/.env present: yes  (ENABLED=false, both set)
supabase start exit=0
GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID=qa-fixture-local.apps.googleusercontent.test
GOTRUE_EXTERNAL_GOOGLE_ENABLED=false
GOTRUE_EXTERNAL_GOOGLE_SECRET: the QA fixture value
GET :57321/auth/v1/settings external.google: False
```

- Every case ended "Stopped supabase local development setup." and "qa-t06g containers left: 0".
- All six starts succeeded the first time. I did not see the builder's one-off `exit=1`.
- Two more cases were not in the builder's report: "ID only", where the code flow would fail at Google's token step, and `ENABLED=false` with both values, which stays off.

**`hd`, end to end** (case full; `probe.cjs` calls supabase-js 2.120.1's `signInWithOAuth` exactly as the button does, with `skipBrowserRedirect`, then fetches the URL without following it):

```
button authorize params: provider,redirect_to,code_challenge,code_challenge_method,hd hd=kigantoglobal.com
button -> {"status":302,"host":"accounts.google.com/o/oauth2/v2/auth","client_id":"qa-fixture-local.apps.googleusercontent.test","redirect_uri":"http://127.0.0.1:54321/auth/v1/callback","hd":"kigantoglobal.com","scope":"email profile","response_type":"code","nonce":false,...}
no hd param -> hd=null status 302
```

- The hint reaches Google.
- Google is sent the API's callback `http://127.0.0.1:54321/auth/v1/callback`, which matches docs/10 step 8.5.2.
- Auth adds no `hd` of its own, so the hint is not a guard. The security report covers this.

**Extra case: an agent's `supabase db reset` without `.env`.** Agents reset the shared stack from their own worktrees, which have no `supabase/.env`. Does that turn the user's Google off?

```
start with .env exit=0
  auth env ENABLED: GOTRUE_EXTERNAL_GOOGLE_ENABLED=true  started: 2026-12-23T15:48:55Z  settings google: True
db reset WITHOUT .env exit=0
Restarting containers...
Finished supabase db reset.
  auth env ENABLED: GOTRUE_EXTERNAL_GOOGLE_ENABLED=true  started: 2026-12-23T15:51:08Z  settings google: True
```

- `db reset` restarts Auth with its original environment, so Google stays on.
- Only a `supabase stop` followed by `supabase start` from a folder without `supabase/.env` turns it off. That fails closed (Google off), and the fix is to start again from the checkout that holds `.env`. Suggestion S-1 in section 5 covers this.

## 4. The new pgTAP file

**Run** (kdb, fresh `up`, 31 migrations of this worktree):

```
$ kdb.sh test qat06g <wt> auth/google_identity_shape.test.sql auth/auth_hook.test.sql auth/session_check.test.sql auth/ban_check.test.sql rls/01_grants.test.sql schema/00_spec_columns.test.sql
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

- `session_check` test 10 is the kdb stand-in limitation. The stand-in `auth.refresh_tokens` (kdb `stubs_auth.sql` line 18) has no cascade from `auth.sessions`, unlike the real auth schema.
- This task changes no SQL, and P1-T18 reported the same result.
- I did not run `02_policy_shape` or `03_policy_shape_t04`, because no policy changed.
- All of these results come from kdb. The full suite and e2e run in CI on the draft PR.

**Is the file meaningful?**
- Yes. It feeds the live functions rows shaped like Auth's Google rows:
  - the full claim set;
  - `email_verified` omitted, which is how Auth stores false;
  - `custom_claims.hd`;
  - `encrypted_password` `''` and null;
  - app_metadata provider google.
- It covers the hook, the insert guard, the linking trigger, a later sign-in and the sign-in audit row.
- Fixtures are fictional (`fixture-corp.test`, `blocked-corp.test`, `example.com`). The password column gets a placeholder, never a password or a hash (G-07). Everything runs in a rolled-back transaction.

**My own mutants.** These are different from the builder's M1–M5. Script `scratchpad/qa-t06g/mut.py`. For each mutant it:
1. takes the live function from `pg_get_functiondef`;
2. applies one change;
3. runs the file;
4. restores the original and compares md5 values.

```
md5 at start: {'before_user_created': '53001803965fba67611304810068981d', 'link_person_from_identity': '7d45ddfd22080505805dd4c7fd7685f6', 'guard_new_user': '262a0ed8c292131ae63d91eb19856042'}
baseline: PASS ok auth/google_identity_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
| N1 hook also accepts email_verified nested under custom_claims | applied=True | FAIL (caught) | ... ok=23 not_ok=1 | restored identical=True |
     not ok 6 - hook: email_verified only under custom_claims: refused
| N2 hook takes the address from user_metadata.email before user.email | applied=True | FAIL (caught) | ... ok=23 not_ok=1 | restored identical=True |
     not ok 11 - hook: an allowlisted address in user_metadata.email does not help an unknown user email
| N3 insert guard trusts the provider label google (skips the password check) | applied=True | FAIL (caught) | ... ok=23 not_ok=1 | restored identical=True |
     not ok 14 - insert guard: the same row with a password on a real domain: refused
     #       caught: no exception
     #       wanted: 42501
| N4 link trusts custom_claims.hd for the allowed-domain check | applied=True | FAIL (caught) | ... ok=23 not_ok=1 | restored identical=True |
     not ok 19 - link: hd claims the company domain, address on a domain that is not allowed: not linked
| N5 link drops the no-password condition (links accounts that have a password) | applied=True | PASS (missed) | ok ... plan=24 ok=24 | auth_hook.test.sql: FAIL ... ok=171 not_ok=1 | restored identical=True |
final: PASS ok auth/google_identity_shape.test.sql plan=24 ok=24 not_ok=0 errors=0
md5 at end:   {... same three values ...} identical to start: True
```

- **The targeted mutants:** N1 to N4 cover the hook, the insert guard and the linking trigger, and all four were caught. Each was caught by the test written for that rule.
- **N5, outside this file's scope:** I chose it to see where the "no password" link rule is pinned. The new file misses it, because it has no Google identity on a password account. P1-T06's `auth_hook.test.sql` catches it (171 of 172 under the mutant), so the rule is covered across the suite. This is not a defect.
- **Restores:** every function was restored byte for byte (md5 equal), and the final run is 24 of 24.

**Web:**

```
$ pnpm exec vitest run "src/app/(auth)/login/google-sign-in-button.test.tsx"
 Test Files  1 passed (1)
      Tests  7 passed (7)
```

- The new test pins `GOOGLE_HOSTED_DOMAIN_HINT === "kigantoglobal.com"` and `queryParams` `toEqual({ hd: "kigantoglobal.com" })`. So a changed, widened or removed hint fails.
- The builder's removal mutant ("2 failed | 5 passed") matches this.
- I did not re-run the whole web suite, lint, typecheck or build. Only two web files changed, and CI runs those gates on the PR.

## 5. The user steps (build report sections 5 and 6)

I checked each step against docs/10 step 8, the config, and the running scratch Auth.

**Local** (section 5):
- Correct, matching what I measured:
  - copy `.env.example`;
  - fill in the ID and secret;
  - set `ENABLED=true` last;
  - check that the client's redirect URI is exactly `http://127.0.0.1:54321/auth/v1/callback`;
  - stop and start;
  - never paste the secret.
- Google accepts the plain `http` loopback-IP redirect for a Web client.

**Live checks** (section 6):
- Step 2's `update public.people set work_email = '<you>@kigantoglobal.com' where work_email = 'asha.test@kigantoglobal.test'` works. On kdb, in a rolled-back transaction with a fictional stand-in address, it gave `UPDATE 1`, and the hook answered `{}` for a verified Google sign-up with that address.
- Step 4's query runs (0 rows on kdb, as expected) and shows no secrets.
- The expected values are the right ones to close R2-O3 and the `email_verified` criterion.
- Step 5 matches `auth_hooks.refusal()`'s message.

**Staging** (section 5):
- The hook order is right: Before User Created first, then Google.
- Skip nonce check and "allow users without an email" stay off.
- The redirect URI `https://hysfptkffgzjmxjjbsmf.supabase.co/auth/v1/callback` is right for the project in LOG.md.
- The dashboard Redirect URLs `https://<app host>/auth/callback` and `…/auth/callback\?**` are right. In the dashboard the backslash is typed once.
- Setting the Site URL is correctly left to P1-T23. Until then hosted Auth would send people to its default `site_url` after Google.

**Redirect allow-list as it runs** (13 `redirect_to` values; full table in security section 5):
- the four allowed callback forms are kept;
- other hosts, `//host`, `javascript:`, `localhost:4000` and `/auth/callbackX` fall back to `site_url`;
- `http://127.0.0.1:9999/…` and `https://127.0.0.1/…` are kept. This is the known `site_url` host rule (P1-T06 QA D-3), carried in P1-T23.

**Suggestions** (not defects; the steps work as written):
- **S-1 (local, section 5 step 3):** add "start the shared stack from the checkout that holds `supabase/.env`". It is per folder, and each worktree has its own `supabase/` folder. Agents' `supabase db reset` keeps Google on (section 3), but a stop and start from an agent's worktree turns it off again until restarted from that checkout.
- **S-2 (staging, step 2):** also confirm that manual linking, anonymous sign-ins and phone are off. Ideally P1-T23's pinned-settings script checks them (security L-3).

## 6. G-rules

- **G-01:** paths as in section 1, with `.env.example` explained.
- **G-06:** no secrets, and `.env` is not read.
- **G-12:** no live calls. The probe stopped at Google's URL and did not fetch it.
- **G-13:** fictional fixtures.
- **G-14:** no UI text changed.
- **G-19:** the build report matches what I reproduced. The builder's honest note about one `exit=1` start did not recur in my 7 starts.
- **G-20:** `TODO(Q-02)` was removed. Q-02 is still blank in QUESTIONS.md. This is coordinator decision 3 in the build report; I raise no defect.

## 7. Cleanup

- After each case, the scratch project was stopped with `--no-backup`: 0 `qa-t06g` containers and 0 volumes.
- Its directory and fixture `.env` files are deleted. What is left in `scratchpad/qa-t06g/` is scripts and outputs with fixture values only.
- `kdb.sh down qat06g` gave "removed kdb-qat06g".
- At the end, `docker ps -a` shows no `qa-t06g` or `qat06g` container, and the `kiganto-os` containers are the same set as at the start.

BLOCKED
