# P1-T06g security review (combined review with QA; QA is in P1-T06g-qa.md)

Reviewer: security-reviewer. I did not build this. Worktree `admin_panel-p1-t06g`, branch `p1-t06g`, head `497a1c9`, diff `git diff 497a1c9~1 497a1c9` (6 files: `supabase/config.jsonc`, `supabase/.env.example`, the Google button and its test, `supabase/tests/auth/google_identity_shape.test.sql`, the build report). No SQL, migration, policy or dependency changed.

I did not read `supabase/.env` and I printed no secrets. The configuration tests ran on a scratch project copy (`project_id` `qa-t06g`, ports 573xx), with made-up values only (`qa-fixture-local.apps.googleusercontent.test`, `qa-fixture-not-a-secret`). The shared stack `kiganto-os` was not touched. pgTAP ran on my own kdb (`kdb-qat06g`). Both were removed at the end (section 8).

## Result

No High and no Medium findings. Three Low findings and four notes for P1-T23 and later. **PASS.**

| # | Grade | Finding |
|---|---|---|
| L-1 | Low | Supabase Auth accepts any port and any scheme on the `site_url` host as `redirect_to`. This is known (P1-T06 QA D-3, P1-T23 criterion), and I measured it again. Turning Google on makes it live locally. |
| L-2 | Low | `ENABLED=true` with empty values turns Google on with the literal `env(...)` client. Sign-in is broken, but not exploitable. |
| L-3 | Low | The hosted manual-linking setting is not among P1-T23's pinned Auth settings. The linking trigger defends without it, so this is defence in depth. |
| I-1 | Note | The hook accepts `email_verified` as the JSON string `"true"` (P1-T06 decision, unchanged). |
| I-2 | Note | Any `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED` in the process environment flips Google too, not only `supabase/.env`. |
| I-3 | Note | `hd` is hard-coded to `kigantoglobal.com`. A domain added later in Admin would still be hidden in Google's chooser. This is usability, not security. |
| I-4 | Note | Staging dashboard steps: the order and the two options are right. One addition is suggested. |

## 1. Secrets

- **The diff:** I grepped the full diff for `service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|GOCSPX|apps\.googleusercontent\.com` and for Google client-ID shapes (`[0-9]{8,}-[a-z0-9]{20,}`). There are two hits, and both are prose:
  - the LOG.md template line in the build report: `local client ID <...>.apps.googleusercontent.com` (a placeholder);
  - the `.env.example` comment "ends in .apps.googleusercontent.com".
- **The tree at 497a1c9:** I grepped for `GOCSPX|ya29\.|AIza|<digits>-<hash>.apps.googleusercontent`. The only hits are earlier reports quoting the scan patterns. There is no key body.
- **The build report:**
  - no client-ID or secret shape;
  - its fixture values are `fixture-local-client.apps.googleusercontent.test` and `fixture-not-a-secret`;
  - the staging project ref `hysfptkffgzjmxjjbsmf` is already public in LOG.md and `.mcp.json`, and is not a secret.
- **The config:**
  - `client_id` and `secret` are only `env(...)` references;
  - `supabase/.env` is git-ignored (`git check-ignore -v supabase/.env` gives `.gitignore:2:.env*`);
  - `.env.example` holds empty values only.
- `git status --short` was empty before I wrote these two reports.

## 2. Empty values: exploitable or only broken? (L-2)

**Measured** on the scratch project, with CLI 3.7.0 (`supabase start`, then the auth container's environment and `/auth/v1/settings`):

| `supabase/.env` | `GOTRUE_EXTERNAL_GOOGLE_ENABLED` | client ID Auth gets | secret Auth gets | `/settings` google |
|---|---|---|---|---|
| none | false | literal `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)` | literal `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)` | False |
| `.env.example` copied as it is | false | literal | literal | False |
| `ENABLED=true`, both empty | **true** | **literal** | **literal** | **True** |
| `ENABLED=true`, ID only | true | fixture ID | literal | True |
| `ENABLED=true`, both set | true | fixture ID | fixture value | True |
| `ENABLED=false`, both set | false | fixture ID | fixture value | False |

With both empty, the sign-in button sends the browser to Google like this (my probe ran supabase-js's own `signInWithOAuth`, then fetched the authorize URL):

```
button -> {"status":302,"host":"accounts.google.com/o/oauth2/v2/auth","client_id":"env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)","redirect_uri":"http://127.0.0.1:54321/auth/v1/callback","hd":"kigantoglobal.com","scope":"email profile","response_type":"code",...}
```

**It is only broken, for these reasons:**

- **The code flow.**
  - Google answers an unknown `client_id` with `invalid_client`, and the person never gets a code.
  - Nobody can register a Google OAuth client with the ID `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)`, because Google assigns client IDs.
  - The literal secret is public in the repository, but a secret matters only to the party that issues codes for that client, which is Google.
  - No one can mint a code that this Auth would exchange successfully.
- **The ID-token flow** (`POST /token?grant_type=id_token`):
  - it is on whenever Google is on;
  - Auth checks the token's signature against Google's keys and its `aud` against the configured client ID;
  - Google never issues a token whose `aud` is the literal text.
- **The hook still runs** on every sign-up, whatever the client. The hook and the linking trigger do not depend on the client configuration at all.
- **Scope:** local only. Staging is set in the dashboard, not from this file.

**Fix (optional):** none is needed for security. `.env.example` and the config comment already say to fill in both values before setting `true`. A one-line preflight in a helper script would turn the silent misconfiguration into an error, for example by refusing `ENABLED=true` with an empty ID. The "ID only" case is also not a weakness: the ID-token path then works with the real client, exactly as it does when both values are set.

## 3. The hook refuses other domains and does not rely on `hd`

**Reading the code.**
- `auth_hooks.before_user_created` (migration 13, live md5 `53001803…`, unchanged by this task) takes the domain from `event.user.email` only, lower-cased:
  - exactly one `@`;
  - an exact match against `allowed_email_domains`;
  - then the exact address against `people` with access.
- Nothing reads `custom_claims` or `hd`.
- `link_person_from_identity` (md5 `7d45ddfd…`) takes the address from `identity_data.email` only. It also requires:
  - an allowed domain;
  - no password and no other identity;
  - a person with access.
- `hd` is only in the browser (`queryParams`). It is documented as a hint, and the hook refuses without it.

**Tests and mutants** (kdb, my own mutants, separate from the builder's; details in P1-T06g-qa.md section 4):
- N2, the hook taking the address from `user_metadata.email`: caught by test 11.
- N4, the link trusting `custom_claims.hd` for the domain check: caught by test 19. The person on `blocked-corp.test` was linked under the mutant.
- The builder's M2, the hook trusting `hd`: caught by tests 7 and 8, as reported.

**Live.** The authorize call with `hd` removed by hand gives `hd=null` in Google's URL, and Auth does not add it. With the Internal audience, Google itself blocks accounts outside the Workspace organisation. The hook is the guard for organisation accounts that are not on an allowed domain or not in `people`.

## 4. `email_verified` is required

- **The hook:** `lower(coalesce(user_metadata ->> 'email_verified', '')) <> 'true'` refuses for provider google.
  - Refused: missing (Auth's omitempty false), false, a number, and nested under `custom_claims` (tests 4–6 here, and P1-T06's 172 tests).
  - N1, the hook also reading `custom_claims.email_verified`: caught by test 6.
- **The link:** `identity_data ->> 'email_verified'` must be `'true'`.
  - The builder's M3 and M4 were caught.
  - `identity_data` is written by Auth from Google's userinfo. The person cannot edit it, unlike `user_metadata` after sign-up. The hook reads `user_metadata` only at creation, before the person could change it.
- **I-1:** the JSON string `"true"` is accepted by both. This was a P1-T06 decision (`auth_hook.test.sql` line 216 pins it). Auth's Google claims type has a boolean `email_verified`, so a string cannot come from Google. No change is needed.
- **Live confirmation is still open.** It needs the human's real sign-in (build report section 6, step 4). QA reports it as BLOCKED, not as done.

## 5. Redirect allow-list and `redirectTo` (L-1)

**Measured.** I sent 13 `redirect_to` values to `/auth/v1/authorize?provider=google` with Google on. Then I read `auth.flow_state.referrer`, which is where Auth will send the browser after Google, with the code:

| `redirect_to` sent | Auth stored |
|---|---|
| `http://127.0.0.1:3000/auth/callback?next=%2Fbrands%2Fdemo%3Fthread%3D42` (the button) | kept |
| `http://127.0.0.1:3000/auth/callback` | kept |
| `http://127.0.0.1:3000/auth/callback?next=%2Fx` | kept |
| `http://localhost:3000/auth/callback?next=%2Fx` | kept |
| `https://evil.example/auth/callback` | `http://127.0.0.1:3000` (site_url fallback) |
| `https://evil.example/auth/callback?x=http://127.0.0.1:3000/auth/callback` | site_url |
| `http://127.0.0.1.evil.example:3000/auth/callback` | site_url |
| `http://localhost:4000/auth/callback` | site_url |
| `http://localhost:3000/auth/callbackX` | site_url (the `\?` glob holds) |
| `//evil.example/auth/callback` | site_url |
| `javascript:alert(1)` | site_url |
| `http://127.0.0.1:9999/steal` | **kept** |
| `https://127.0.0.1/anything` | **kept** |

- **No open redirect to another host** through `redirectTo`. The allow-list entries pin scheme, host, port and path, as P1-T06 required. Nothing outside the list gets through, apart from the `site_url` host rule.
- **L-1, the known `site_url` host rule:**
  - Auth accepts any port, scheme and path on the `site_url` host name (`127.0.0.1` locally).
  - Turning Google on makes this reachable for real. An attacker could start a PKCE flow with their own `code_challenge` and `redirect_to=http://127.0.0.1:<port>/…`, and send the link to a colleague. If the attacker also has a listener on the victim's loopback, they get a code they can exchange for the victim's session.
  - Locally this needs code on the victim's machine, so it is Low.
  - On staging the same rule makes any path on the app host a possible code sink. P1-T23 already requires that the staging `site_url` is the exact app origin and that nothing else is served on that host.
  - I add one point for P1-T23: the app must have **no open redirect on any path**. A path that forwards its query string to another host would leak the code. I checked today's app:
    - `/auth/callback` sends only to `safeNextPath(next)`, which allows only same-origin paths and refuses `//`, auth paths and unsafe characters;
    - the proxy redirects only to `/login?next=<same-origin path>`;
    - sign-out goes to `/login`.
  - So there is no open redirect today.
- **Not changed by this task.** `additional_redirect_urls` and `site_url` are unchanged in the diff, and the auth container shows them as expected:
  - `GOTRUE_SITE_URL=http://127.0.0.1:3000`;
  - `GOTRUE_URI_ALLOW_LIST=http://127.0.0.1:3000/auth/callback,http://127.0.0.1:3000/auth/callback\?**,http://localhost:3000/auth/callback,http://localhost:3000/auth/callback\?**`.

## 6. `site_url`

- **Local:** `http://127.0.0.1:3000`, unchanged. It is the Next dev server. With L-1, any service on another loopback port can receive a code. That is accepted for local development only.
- **Staging:** set by P1-T23, as the exact app origin (BUILD_PLAN P1-T23 and build report section 5 step 4). Until P1-T23 sets it, hosted Auth's default `site_url` would send people to `http://localhost:3000` after Google. That is broken, not exploitable. It is one more reason to turn Google on only after P1-T23, as the steps say.

## 7. The staging dashboard steps (build report section 5)

- **The hook first, then Google.** Correct and important. Without the hook, Google on would let any organisation account create an `auth.users` row. It would see nothing: `me()` would be null and no link would be made, because the trigger still needs `people` and an allowed domain. But the row should not exist.
- **"Skip nonce check" off.**
  - Correct: `GOTRUE_EXTERNAL_GOOGLE_SKIP_NONCE_CHECK=false` locally too.
  - The nonce check matters only for the ID-token flow, which the app does not use. Leaving it on stops a replayed Google ID token, for example one taken from another site that uses the same client, from being exchanged without its nonce.
  - The code flow does not use a nonce (`nonce:false` in Google's URL), and that is expected.
- **"Allow users without an email" off.** Correct (`GOTRUE_EXTERNAL_GOOGLE_EMAIL_OPTIONAL=false` locally). If it were on, the hook would still refuse a null email. Leaving it off keeps the identity data the trigger matches on.
- **The staging redirect URI** `https://hysfptkffgzjmxjjbsmf.supabase.co/auth/v1/callback`. Correct for the project. The Google client must list exactly this.
- **Redirect URLs in the dashboard** `https://<app host>/auth/callback` and `https://<app host>/auth/callback\?**`.
  - Correct. In the dashboard, type a single backslash; the JSON file doubles it.
  - No wildcard host.
- **L-3 (suggested addition).** Confirm in the dashboard that manual linking is off, along with anonymous sign-ins and phone. Better, add these to P1-T23's pinned-settings script.
  - The linking trigger already refuses accounts with a password or another identity (P1-T06 M-1). So manual linking on would not give a link to a test account.
  - But migration 13's comment above the trigger (line 264) names manual linking off as an assumption, and `config.jsonc` does not reach hosted settings.

## 8. Other notes

- **I-2.** The CLI reads `SUPABASE_AUTH_EXTERNAL_GOOGLE_ENABLED` from the shell environment as well as from `supabase/.env`. Nothing in CI or the repository sets it, and the other two values would still be literal (L-2). This is a note only.
- **I-3.** `GOOGLE_HOSTED_DOMAIN_HINT` is a constant. If Admin later adds a second allowed domain, Google's chooser would still offer only `kigantoglobal.com` until the constant changes. This is not a security issue: the hook is the guard.
- **Auth configuration seen with Google on:**
  - `GOTRUE_HOOK_BEFORE_USER_CREATED_ENABLED=true` with `pg-functions://postgres/auth_hooks/before_user_created`;
  - `GOTRUE_SECURITY_MANUAL_LINKING_ENABLED=false`;
  - `GOTRUE_DISABLE_SIGNUP=false` (needed for first sign-in);
  - anonymous sign-ins off (config).
- **Scratch cleanup:**
  - the scratch project stopped with `--no-backup` after each case ("qa-t06g containers left: 0", and 0 `qa-t06g` volumes);
  - its directory and its fixture `.env` were deleted;
  - `kdb.sh down qat06g` gave "removed kdb-qat06g".

PASS
