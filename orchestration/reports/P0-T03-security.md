# P0-T03 security review

Reviewer: security-reviewer (read-only). Date: 2026-12-22. Branch `p0-setup`, commits ac15442, 18ae081, 95e9f2d, aa0eb12.

Scope: `supabase/config.jsonc`, `supabase/.env.example`, `supabase/.gitignore`, `supabase/README.md`, the build report, the LOG.md decisions, secret hygiene across the whole history, `.claude/settings.json`, `.mcp.json`, and the running local stack as seen from this machine.

What I did not do: no `supabase stop` or `start`, no Docker restart, no change to `web/` or any other file except this report, no `.env` file opened (none exists yet; only the two `.env.example` files were read), no secret value printed. Container checks printed only names, ports and mounts, not environment variables.

## Summary

| ID | Rating | Finding |
|---|---|---|
| H-1 | **High** | The local Supabase stack listens on all network interfaces and the Windows Firewall lets the network in |
| M-1 | Medium | The `.env` read deny rules did not apply in this agent session and do not cover `supabase/functions/.env` |
| M-2 | Medium | Remote-change guards can be bypassed (PowerShell tool, other `supabase` commands, Supabase MCP without `read_only`) |
| M-3 | Medium | Email sign-up is on with no confirmation and the hook off; it must not reach staging in this form (local only today) |
| L-1 | Low | The auth hook placeholder points at the `public` schema; requirements for P1-T06 |
| L-2 | Low | `supabase/snippets/` and `supabase/signing_keys.json` are not git-ignored |
| L-3 | Low | Storage defaults differ from docs/07 §7 (50 MiB vs 25 MB; S3 protocol on) |
| L-4 | Low | `api.auto_expose_new_tables` is unset, so it defaults to true |
| L-5 | Low | The CI guard in `verify.md` step 5 fails on prose in `web/` (outside this task) |

None of the four committed files contains a secret. H-1 comes from the machine's Docker and firewall settings. The task did not cause it, but the stack it started is exposed. Fixing it does not need a change in the repository.

## Findings

### H-1 (High): the local stack is reachable from the network

**Evidence**

```
netstat -ano (LISTENING):
TCP 0.0.0.0:54321 / 54322 / 54323 / 54324   pid 1204
TCP [::]:54321  / 54322 / 54323 / 54324     pid 1204
TCP [::1]:5432x                              pid 12732 (wslrelay)
pid 1204 = com.docker.backend.exe

docker inspect, HostConfig.PortBindings:
supabase_db_kiganto-os   {"5432/tcp":[{"HostIp":"","HostPort":"54322"}]}
supabase_kong_kiganto-os {"8000/tcp":[{"HostIp":"","HostPort":"54321"}]}
docker ps: studio 0.0.0.0:54323, inbucket 0.0.0.0:54324, kong 0.0.0.0:54321, db 0.0.0.0:54322 (all also [::])

netsh advfirewall, inbound rules:
Rule Name: com.docker.backend.exe ; Enabled: Yes ; Profiles: Public ; RemoteIP: Any ; LocalPort: Any ; Action: Allow   (2 rules)
no inbound Block rule covers 5432x

Get-NetConnectionProfile: Ethernet = Public
Get-NetFirewallProfile: Public enabled, default inbound not configured (block)
Global IPv6 addresses on Ethernet: 2 (RouterAdvertisement)

No credentials sent:
GET http://127.0.0.1:54323/project/default       -> 200   (Studio; local Studio has no sign-in)
GET http://127.0.0.1:54323/api/platform/profile  -> 200
GET http://127.0.0.1:54324/                      -> 200   (Mailpit)
GET http://127.0.0.1:54321/auth/v1/health        -> 200
Studio mount: bind C:\...\admin_panel\supabase\snippets -> (rw=true)
```

**Impact.** Anyone on the same network can open Studio with no password and run any SQL as the database owner. They can also create accounts through the local Auth API (email sign-up is on, confirmation is off and the hook is off; see M-3) and read every email in Mailpit. Because Studio saves snippets into a host folder, they can write `.sql` files into the repository's `supabase/snippets/` folder, which is not git-ignored (L-2), so an agent running `git add -A` could commit them. Database owner rights also give command execution inside the db container. If the router does not filter unsolicited inbound IPv6, the machine's global IPv6 addresses widen this beyond the LAN.

I did not test from a second machine. The listeners, the firewall rule and the unauthenticated responses above are the evidence. Today the local database holds no real data (no migrations and no seed yet). The impact grows as soon as anything real lands locally: a token in local Vault, a `supabase/functions/.env`, an imported CSV, or an `OPENAI_API_KEY` that Studio picks up through `env(OPENAI_API_KEY)`.

**Fix.** This needs a person with admin rights. Restarting Docker also restarts the stack, so coordinate with the QA agent.

1. In Docker Desktop, open Settings, then Docker Engine, add `"ip": "127.0.0.1"` and choose Apply & restart. The Supabase CLI publishes ports with an empty `HostIp`, so they then bind to loopback only.
2. In Windows Firewall, remove or disable the two inbound `com.docker.backend.exe` Allow rules for the Public profile. Or add a block rule, which wins over allow: `New-NetFirewallRule -DisplayName "Block local Supabase" -Direction Inbound -Protocol TCP -LocalPort 54320-54329,8083 -Action Block`.
3. Re-check with `netstat -ano | findstr ":5432"`. Expected result: `127.0.0.1` or `[::1]` only, with no `0.0.0.0` or `[::]` lines. Record the change in LOG.md. Apply the same setting on any other machine that runs `supabase start`.

### M-1 (Medium): the `.env` read deny rules did not apply in this session and miss a path

**Evidence.**

- `.claude/settings.json` denies `Read(./supabase/.env.*)` and `Read(./web/.env.*)`. The Read tool in this reviewer session still opened `supabase/.env.example` and `web/.env.example`, which match those patterns. My brief allowed reading them, but the deny rule should have refused them. Either the project rules are not applied to agents started this way, or the `./` patterns do not match Windows absolute paths. In both cases the rule cannot be relied on.
- No pattern covers `supabase/functions/.env`, the edge-functions secrets file that `supabase/README.md` names. `./supabase/.env*` does not match a file inside `functions/`.
- Read rules guard the built-in file tools only. `cat` in Bash and `Get-Content` in PowerShell are not covered.
- Nothing has been exposed: `find . -name '.env*'` (excluding `node_modules`) lists only the two `.env.example` files.

**Fix.** Do this before P1-T06 creates `supabase/.env` with the Google secret.

- Add `Read(**/.env)`, `Read(**/.env.local)`, `Read(**/.env.*.local)`, `Read(**/.env.keys)`, `Read(./supabase/functions/.env)` and `Read(./supabase/functions/.env.*)`.
- Check in a fresh session and in a launched agent with `/permissions` that a read of `supabase/.env.example` is refused. That proves the patterns match. Then narrow the patterns so `.env.example` stays readable, if wanted.
- For enforcement that does not depend on pattern matching, add a PreToolUse hook that refuses any Read, Grep, Bash or PowerShell call naming a `.env` file other than `.env.example`.

### M-2 (Medium): remote-change guards can be bypassed

**Evidence.**

- All command rules are `Bash(...)`. Agents in this repository also have the PowerShell tool, and CLAUDE.md tells them to use PowerShell syntax. `Bash(...)` rules do not match PowerShell tool calls, so `supabase db push`, `supabase link`, `git push --force` and `git push origin main` are not refused there.
- Prefix gaps:
  - Pushes: `git push -f`, `git push --force-with-lease`, `git push origin +main`, `git push origin HEAD:main`, `git push -u origin main`, a bare `git push` while on `main`, and `gh pr merge`.
  - Supabase commands that change or copy the remote project without `supabase link`, through `--project-ref` or `--db-url`: `supabase config push`, `supabase functions deploy`, `supabase secrets set` and `supabase secrets unset`, `supabase db reset --db-url`, `supabase migration repair`, `supabase db dump`, `supabase projects delete`, `supabase branches *`. LOG.md records that the CLI is signed in.
- `.mcp.json` connects the Supabase MCP to the staging project without `read_only=true`, with the `database`, `functions`, `branching`, `development`, `debugging` and `account` features. `.claude/settings.local.json` holds `enableAllProjectMcpServers` and `enabledMcpjsonServers`, so the MCP loads in every session here. Its `execute_sql`, `apply_migration`, `deploy_edge_function` and branch tools do what `supabase db push` does, and no rule refuses them. LOG.md already notes that `read_only` is not set.

**Fix.**

- Add `&read_only=true` to the MCP URL and drop the features that are not needed (`account`, `branching`, `functions`). Until then, deny `mcp__supabase__execute_sql`, `mcp__supabase__apply_migration`, `mcp__supabase__deploy_edge_function` and `mcp__supabase__*_branch`.
- Add matching `PowerShell(...)` rules for every `Bash(...)` rule.
- Add rules for the push forms and `supabase` commands listed above.
- Once the repository is in an organisation, branch protection is the real guard (docs/07 §12).

### M-3 (Medium; local only today): email sign-up without confirmation, hook off

**Evidence** (`config.jsonc`):

- `auth.enable_signup: true`
- `auth.email.enabled: true`
- `auth.email.enable_confirmations: false`
- `auth.email.secure_password_change: false`
- `minimum_password_length: 6`
- `password_requirements: ""`
- `email.otp_expiry: 3600`
- `email.max_frequency: "1s"`
- `hook.before_user_created.enabled: false`

The build report flags the email provider for P1-T06.

**Why it matters.** `enable_signup` must stay true for Google first sign-in, so the hook is the only gate. The hook checks an email string, not who owns the mailbox. If email sign-up with no confirmation reaches staging or production, anyone can register `<allowlisted person>@<company domain>` with a password. The hook would pass it. P1-T06's "link `auth_user_id` on first sign-in" would then tie that account to the real person: an account takeover. Locally it only exposes fictional data, through the network path in H-1. It would be High on staging or production.

**Fix in P1-T06.**

- Set `auth.email.enabled: false` in `config.jsonc` and on staging and production (docs/07 §7: Google only).
- If a staging-only e2e test sign-in needs email and password:
  - make the hook refuse every provider except `google`, with an exception only for a reserved test domain such as `example.test`;
  - link `auth_user_id` only from a Google identity with a verified email;
  - set `enable_confirmations: true`, `secure_password_change: true`, a minimum length of 12 or more with `password_requirements` set, an `otp_expiry` of 900 or less, and a `max_frequency` of 60s on that project;
  - keep the test credentials in CI secrets only.
- Never authorise by `auth.jwt()->>'email'`; use `people.auth_user_id`.

### L-1 (Low): hook placeholder in `public`; what must be true when P1-T06 enables it

`uri: pg-functions://postgres/public/hook_before_user_created`, `enabled: false`. The function does not exist yet, so nothing is exposed today. `public` is exposed through the Data API (`api.schemas`), so the function will be callable as `/rest/v1/rpc/hook_before_user_created` unless grants are removed. That would let anyone test whether an email is on the allowlist.

When P1-T06 turns it on:

- Put the function in a schema that is not exposed, or `revoke execute ... from public, anon, authenticated`, and `grant execute` only to `supabase_auth_admin`.
- Use `security definer` with `set search_path = ''`, and give it read access to only the columns it needs.
- Fail closed: any error refuses the sign-up. Return the same generic 403 message for every refusal, so it does not reveal whether the domain or the allowlist caused it.
- Domain check: lower-case the email and compare the exact part after the last `@` with the allowed domains. Test `x@kiganto.com.evil.com`, `x@evilkiganto.com`, `x@sub.kiganto.com` and mixed case.
- Allowlist: exact, case-insensitive match on `people.email`. Refuse when `employment_status = 'exited'`. Refuse any provider other than Google (M-3).
- The hook runs only when an account is created. Exits must also be enforced through `revoke-sessions` (ban the auth user and sign out all sessions) and `current_person_id()` returning null. pgTAP or e2e tests should cover each case in the P1-T06 acceptance list.

### L-2 (Low): local files that are not git-ignored

`git check-ignore -v --no-index` reports `supabase/snippets/x.sql` and `supabase/signing_keys.json` as NOT ignored.

- Studio writes saved SQL into `supabase/snippets/` (see the bind mount in H-1). Saved queries can hold data or credentials.
- `config.jsonc` says "DO NOT commit your signing keys file to git". The setting is commented out today.
- The root `.gitignore` has no `*.pem`; `web/.gitignore` has one.

**Fix.** The task that owns `.gitignore` adds `supabase/snippets/`, `supabase/signing_keys.json` and `*.pem`.

### L-3 (Low): storage defaults

- `storage.file_size_limit: "50MiB"`, while docs/07 §7 says 25 MB.
- `storage.s3_protocol.enabled: true` adds a local S3 credential path through port 54321. It is reachable from the network until H-1 is fixed.
- `storage.vector.enabled: true` is not used.

**Fix.** When P1 adds buckets, set them private with `file_size_limit` 25 MiB and a MIME allowlist (docs/07 §7). Set the global limit to 25MiB. Turn S3 protocol and vector off locally unless a task needs them.

### L-4 (Low): `api.auto_expose_new_tables` unset

The commented default notes that a fresh project falls back to `true`. Every new `public` table is then granted to `anon` and `authenticated`, and RLS (G-02) is the only barrier.

**Fix (defence in depth, architect's choice).** Keep the pgTAP check that every `public` table has RLS enabled. Optionally set this to `false` here and on staging and production, with explicit grants in migrations. If only one environment changes, tests and deploys behave differently.

### L-5 (Low, outside P0-T03): `verify.md` step 5 fails on prose

`git grep -nE "service_role|SUPABASE_SERVICE_ROLE" -- web` returns `web/.env.example:3` and `web/README.md:15`. Both are warnings, not keys. A guard that always fails tends to get weakened or ignored.

**Fix** (P0-T04 owner or architect): reword those two lines, for example to "the service key", or make the CI grep look for key-shaped values and variable names (`SUPABASE_SERVICE_ROLE_KEY`, `sb_secret_`, a JWT whose role is `service_role`).

## Checked, no finding

- **Secrets in `config.jsonc`:** every secret field uses `env()`. These are `studio.openai_api_key`, `sms.twilio.auth_token`, `external.google.client_id` and `secret`, `external.apple.secret`, and `experimental.s3_*`. Twilio SIDs and the Apple `client_id` are `""`. Vault, captcha, SMTP and `edge_runtime.secrets` are commented out. A scan of secret-named keys found no literal value.
- **Google provider:** `enabled: false`, `skip_nonce_check: false` and `email_optional: false`. The ID and secret come from `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)` and `env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)`, and `TODO(Q-02)` is marked, matching the LOG.md decision.
- **Redirects:** `site_url` is `http://127.0.0.1:3000`. `additional_redirect_urls` has exactly two entries, `http://127.0.0.1:3000/auth/callback` and `http://localhost:3000/auth/callback`, both exact paths with no wildcards. For staging (P1-T23), use the https site URL and exact callbacks. Never add a broad `https://*.vercel.app/**`; if previews are needed, scope the pattern to the team.
- **Other auth settings:**
  - `jwt_expiry: 3600` matches docs/07 §7, with refresh-token rotation on and a 10 s reuse interval.
  - Anonymous sign-ins and manual linking are off. SMS is off with `test_otp` commented out. Web3, third-party auth and the OAuth server are off.
  - MFA is off; Google Workspace 2-step verification covers it.
  - Rate limits are the Supabase defaults that docs/07 §7 names.
  - Session time limits are not set, which is a hosted Pro feature. Exits rely on `revoke-sessions` (L-1).
- **`db` settings:** `network_restrictions` and `ssl_enforcement` apply only to hosted projects. Locally they change nothing; P5 decides them for production. Seeding is local only; production uses `--no-seed` (FILE_STRUCTURE).
- **`supabase/.env.example`:** two names with empty values, plus comments. **`supabase/.gitignore`:** `.branches`, `.temp`, `.env.keys`, `.env.local`, `.env.*.local`. **`supabase/README.md`:** CLI boilerplate, no secrets.
- **History scan:** I ran `git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|sbp_|sb_secret_" $(git rev-list --all)` over all 4 commits.
  - Every hit is prose: `security-reviewer.md`, `verify.md`, `CLAUDE.md`, `FILE_STRUCTURE.md`, `docs/04`, `docs/07`, a comment in `config.jsonc` line 25, `web/.env.example` line 3 and `web/README.md` line 15.
  - A wider scan for JWT, Google OAuth (`GOCSPX-`, `*.apps.googleusercontent.com`), `sb_publishable_`, GitHub, Slack, AWS and database URLs with passwords found one false positive: a sha512 integrity hash in `web/pnpm-lock.yaml` line 2681.
  - `git log --all --name-only` shows no `.temp`, `.branches`, `start-secrets`, `snippets`, `*.log` or `*.pem` ever committed. Commit aa0eb12 holds only the 4 supabase files, BUILD_PLAN.md, LOG.md and the build report.
- **Ignore rules** (`git check-ignore -v --no-index`):
  - Ignored: `.env`, `.env.local`, `.env.production`, `supabase/.env`, `supabase/.env.local`, `supabase/.env.keys`, `supabase/functions/.env`, `web/.env`, `web/.env.local`, `web/.env.production.local`, `.claude/settings.local.json`, `supabase/.temp/*` and `supabase/.branches/*`.
  - Kept: `.env.example`, `supabase/.env.example` and `web/.env.example` match the `!.env.example` negation and are tracked.
- **`.claude/settings.local.json`:** not tracked and never in history. It holds only the keys `enableAllProjectMcpServers` and `enabledMcpjsonServers`.
- **`.mcp.json`:** a remote HTTP server with browser sign-in. There is no token, header or key in the file, and the project reference is not a secret. `read_only` is covered in M-2.
- **`.claude/settings.json`:** the text of the deny list still includes `.env` reads (root, `web/`, `supabase/`), `supabase db push`, `supabase link`, `git push --force` and `git push origin main`. How well these rules work is covered in M-1 and M-2.
- **Analytics off and the Docker daemon:**
  - No listener on 2375 or 2376.
  - Docker Desktop `settings-store.json` has no TCP or expose key, so the default applies: not exposed.
  - `~/.docker/daemon.json` keys are `builder`, `gc`, `defaultKeepStorage`, `enabled` and `experimental`, with no `hosts` or `ip`.
  - Turning analytics off reduces exposure: no vector container holding Docker API access, and no Logflare port 54327 published to all interfaces as in H-1.
  - The only loss is the local Studio logs explorer. Auth and Postgres logs are still available through `docker logs`, and staging and production logging are unaffected. Choosing not to expose the daemon without TLS was correct.
- **Reports:** `orchestration/` has no key-shaped strings. The build report masks the database password and prints URLs only.
- **Dependencies:** `pnpm audit --audit-level high` in `web/` exited 0 with "No known vulnerabilities found". This task adds no dependency.
- **Not applicable yet:** no migrations, so no RLS, views or RPCs. No edge functions, no storage buckets, no fixtures and no personal data. Security headers are checked in P5.

## Commands run (key output above)

`git status`, `git log`, `git ls-files`, `git show --stat aa0eb12`, both history `git grep` scans, `git check-ignore -v --no-index` on 17 paths, `git log --all --name-only`, `find . -name '.env*'`, `netstat -ano`, `Get-NetConnectionProfile`, `Get-NetFirewallProfile`, `netsh advfirewall firewall show rule name=all dir=in`, `Get-NetIPAddress`, `docker ps` and `docker inspect` (names, ports and mounts only), `curl` status codes for Studio, Mailpit and Auth, key-name-only reads of the Docker settings files and `settings.local.json`, and `pnpm audit --audit-level high`.

FAIL
