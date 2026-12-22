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

---

# Round 2

Reviewer: security-reviewer (read-only). Date: 2026-12-22. Branch `p0-setup`, commit e9a38af, compared with b78e954 (16 files). Inputs: the round-2 section of `P0-T03-build.md` and LOG.md lines 35 to 38.

**Taken as given.** These are human decisions recorded in LOG.md, and this review does not re-decide them:

- H-1 is RISK ACCEPTED and OPEN. It blocks gate G-0 and must be fixed before real data is loaded locally.
- The M-1 and M-2 guard rails were approved and are now in `.claude/settings.json` and `.mcp.json`.

**What I did not do:**

- No `supabase start` or `stop`. The only Docker command was `docker ps`.
- No `.env` file read. I read only `supabase/.env.example`, and listed `supabase/.temp` by file name.
- No change to `web/` or `admin_panel-p1`.
- No commit and no push.
- No MCP call.
- The only calls to a remote service were three read-only `gh api` GET requests about branch protection on `main`.

## Summary

| ID | Rating | Finding | Status |
|---|---|---|---|
| H-1 | **High — accepted risk, tracked** | The local stack is reachable from the network | Unchanged, not made worse by round 2. Does not block this round |
| M-4 | Medium | The G-0 block on H-1 is recorded only in a LOG.md line, not in the G-0 definition that the gate check reads | New |
| M-5 | Medium | The approved deny rules are not loaded in the sessions doing the work, and GitHub does not protect `main` | New (remainder of M-1 and M-2) |
| M-6 | Medium | The deny list misses the remote-changing commands of Supabase CLI 3.7 and several ways to push to `main` | New (remainder of M-2) |
| L-6 | Low | The Supabase MCP server still loads features this project does not use | Remainder of M-2 |
| L-7 | Low | The P1-T06 criterion does not limit the staging-only test sign-in exception | Remainder of M-3 |
| L-8 | Low | The `.env` read rules cover four folders and only the file tools | Remainder of M-1 |

Status of the round-1 findings:

| ID | Round 2 |
|---|---|
| H-1 | Accepted risk, open. Same evidence as round 1 (below) |
| M-1 | Partly fixed: `supabase/functions/.env*` is now denied. What remains is in M-5 and L-8 |
| M-2 | Partly fixed: the MCP server is `read_only=true` and the PowerShell rules were added. What remains is in M-5, M-6 and L-6 |
| M-3 | Moved to the P1-T06 acceptance criteria, so it is closed for P0-T03. What remains is in L-7 |
| L-1 | Moved to the P1-T06 acceptance criteria. Closed for P0-T03 |
| L-2 | Fixed |
| L-3 | Fixed. The new values apply at the next stack restart, and `storage.vector` is still on |
| L-4 | Closed by an architect decision recorded in the build report |
| L-5 | Fixed |

## Findings

### H-1 (High, accepted risk, tracked): the local stack is still reachable from the network

**Evidence (today)**

```
netstat -ano | LISTENING on 543xx:
TCP 0.0.0.0:54321..54324  pid 1204   TCP [::]:54321..54324  pid 1204   TCP [::1]:54321..54324  pid 12732
docker ps (names and ports only):
supabase_db_kiganto-os      0.0.0.0:54322->5432/tcp, [::]:54322->5432/tcp
supabase_studio_kiganto-os  0.0.0.0:54323->3000/tcp, [::]:54323->3000/tcp
supabase_inbucket_kiganto-os 0.0.0.0:54324->8025/tcp, [::]:54324->8025/tcp
supabase_kong_kiganto-os    0.0.0.0:54321->8000/tcp, [::]:54321->8000/tcp
(other 6 containers publish no host port)
netsh advfirewall ... dir=in: Rule Name: com.docker.backend.exe ; Enabled: Yes ; Profiles: Public ; RemoteIP: Any ; LocalPort: Any ; Action: Allow   (2 rules, no block rule)
Get-NetConnectionProfile: Ethernet Public    Get-NetFirewallProfile Public: Enabled True, DefaultInboundAction NotConfigured
curl, no credentials: :54323/project/default -> 200   :54324/ -> 200   :54321/auth/v1/health -> 200
```

**Assessment**

- Not made worse. The bindings, firewall rules and unauthenticated responses are the same as in round 1. There is still one stack (`kiganto-os`), with no new published port.
- Round 2 made no change to Docker or the firewall.
- Two config changes will slightly shrink the exposure once the stack restarts, which the build report plans for after P1-T01: S3 protocol off and a 25 MiB upload limit.

**Is LOG.md line 36 accurate?**

- It is accurate on the essentials:
  - ports 54321 to 54324 on all addresses;
  - Docker allowed inbound by the firewall on the Public profile;
  - Studio and the database reachable from the same network;
  - RISK ACCEPTED, OPEN, and to be fixed before real data is loaded locally.
- It leaves out three details the risk owner should know:
  - Mailpit and Auth sign-up are open too. Anyone on the network can create local accounts and read every local email.
  - The machine has global IPv6 addresses. If the router lets inbound IPv6 through, the stack is reachable from beyond the LAN.
  - Studio writes into the repository folder (`supabase/snippets/`, now git-ignored).
- Its claim that H-1 "is listed on gate G-0" is not true of the gate definition; see M-4.

**Fix.** Unchanged from round 1: set `"ip": "127.0.0.1"` in the Docker Engine settings, or add the inbound block rule. Then check with `netstat` that only `127.0.0.1` and `[::1]` appear.

### M-4 (Medium): the G-0 block on H-1 is not recorded where the gate is checked

**Evidence**

- BUILD_PLAN.md line 38, the full text of gate G-0: "Q-01, Q-04 and Q-06 answered; steps 1 to 7 in `docs/10-phase-0-setup.md` set up; LOG.md lists the repository and the Supabase project reference. …". It does not mention H-1, the local port binding or the firewall.
- `git grep -nE "RISK ACCEPTED|H-1|loopback|real data is loaded"` over HEAD, excluding the two P0-T03 review reports, finds only LOG.md line 36 and the build report.
- `.claude/agents/architect.md` line 18 sets the gate procedure: "check every task in the phase is `[x]` with a passing QA report, run the full check…". `.claude/commands/status.md` reads only "the last 20 lines of `LOG.md`".

**Impact**

- The risk was accepted on the condition that it blocks G-0.
- P0-T03 can now be marked `[x]`, and none of the gate checks looks for an open risk entry.
- Once LOG.md grows by about 20 lines, nothing in the gate procedure will show H-1. G-0 could then pass with the stack still open, and the condition "fixed before real data is loaded locally" would have no checkpoint.

**Fix (architect)**

- Add to the G-0 line in BUILD_PLAN.md: "P0-T03 security H-1 closed: local Supabase ports bound to loopback only (`netstat -ano | findstr :5432` shows only `127.0.0.1` or `[::1]`), recorded in LOG.md."
- Add to the gate step in `architect.md`: "no LOG.md entry for this phase is still RISK ACCEPTED, OPEN."

### M-5 (Medium): the deny rules are not enforced in practice, and `main` is unprotected

**Evidence**

- In this reviewer session, the Read tool returned `C:\Users\ADMIN\Downloads\admin_panel\supabase\.env.example` (5 lines, names only), although `Read(./supabase/.env.*)` denies it. Round 1 saw the same.
- LOG.md line 37 gives the reason: "this repository's settings load only in Claude Code sessions started in the repository folder; the current session started in the home folder, so the orchestrator applies the same rules by hand and states them in every agent brief."
- So today every rule in `.claude/settings.json` is advisory: a command is refused only if the agent follows its brief. I could not test whether the `PowerShell(...)` rule syntax matches PowerShell tool calls, because no project rule is loaded here.
- `gh api repos/kigantoglobal-tech/Kiganto_admin_panel/branches/main` returns `{"name":"main","protected":false}`.
- `.../branches/main/protection` and `.../rulesets` both return `HTTP 403 "Upgrade to GitHub Pro or make this repository public to enable this feature."`
- Nothing on the server stops a push or a force push to `main`. The client rules are the only guard, and they are not loaded.

**Impact.** Nobody outside can exploit this. But a mistaken push to `main`, a force push over its history, or a hosted Supabase change is stopped only by the wording of a brief.

**Fix**

1. Make the rules load in the sessions that do the work. Either:
   - start the orchestrator from `C:\Users\ADMIN\Downloads\admin_panel`, or
   - copy the deny list into the user-level `~/.claude/settings.json`.
2. Prove they load, in that session:
   - A Read of `supabase/.env.example` must be refused. That pattern also matches `.env.example`, so narrow it afterwards if wanted.
   - `supabase db push --help` must be refused in the Bash tool and again in the PowerShell tool. It is harmless if the rule fails, because the command only prints help. This also proves the `PowerShell(...)` syntax.
3. On the server: a GitHub Team or Pro plan allows branch protection on `main` (docs/07 §12). Until then, only a person pushes to `main`.

### M-6 (Medium): commands and push forms the deny list does not cover

**Evidence: Supabase CLI 3.7.0** (from `supabase --help` and each group's `--help`)

- These commands change a hosted project and are not denied:
  - `db query`, `db reset`, `migration up` and `migration down`
  - `backups restore`
  - `postgres-config update` and `delete`
  - `network-restrictions update`, `network-bans remove` and `ssl-enforcement update`
  - `sso add`, `remove` and `update`
  - `domains create`, `activate` and `delete`
  - `vanity-subdomains activate` and `delete`
  - `encryption update-root-key`
  - `branches update`, `pause` and `unpause`
  - `storage cp` and `mv`
  - `seed buckets`, `notebooks push` and `orgs create`
- These copy hosted data out and are not denied: `db dump`, and `db query --remote --read-only`.
- In 3.7, `--remote[=<ref|branch|url>]` targets a project without `supabase link`, so the existing `supabase link` rule no longer gates them. For example, `supabase db reset --remote=<staging ref> --yes` resets staging.
- The existing rules are prefix rules, so other spellings of the same command bypass them:
  - global flags before the subcommand: `supabase --debug db push`, `supabase --workdir . link`;
  - the full path: `C:\Users\ADMIN\scoop\shims\supabase.exe db push`;
  - the PowerShell call operator: `& supabase db push`;
  - `cmd /c supabase …`.

**Evidence: git and GitHub.** These push forms are not covered:

- `git push origin p0-setup:main`
- `git push origin HEAD:refs/heads/main`
- `git push origin +main`
- `git push --set-upstream origin main`
- `git push --all` and `git push --mirror`
- `git push origin --delete main` and `git push origin :main`
- a flag after the refspec: `git push origin p0-setup --force`
- a bare `git push` while on `main`
- `git -C <dir> push …`
- `gh pr merge`

**Mitigations observed**

- The CLI says "hosted changes only accept this flag [`--yes`] or SUPABASE_YES exported in your shell". Agents run without an interactive prompt, so a hosted change needs a deliberate `--yes`.
- `SUPABASE_YES` is not set at the user, machine or process level.
- `supabase/.temp` has no `project-ref` file, so the folder is not linked.
- Git has no such brake, and `main` is unprotected (M-5).

**Fix**

1. Supabase: every hosted change in CLI 3.7 needs `--yes` or `SUPABASE_YES`, so deny those as one chokepoint, plus the remote-targeting flags:
   - `Bash(supabase *--yes*)`
   - `Bash(*SUPABASE_YES*)`
   - `Bash(supabase *--remote*)`
   - `Bash(supabase *--db-url*)`
   - the same four as `PowerShell(...)` rules.
2. Git and GitHub:
   - `Bash(git push *main*)`
   - `Bash(git push *--force*)`
   - `Bash(git push * -f*)`
   - `Bash(git push *+*)`
   - `Bash(git push *--all*)`
   - `Bash(git push *--mirror*)`
   - `Bash(git push *--delete*)`
   - `Bash(git -C * push*)`
   - `Bash(gh pr merge*)`
   - the same as `PowerShell(...)` rules.
3. A `*` in the middle of a rule needs a Claude Code version that supports it. Check with `/permissions`.
4. The robust option is a PreToolUse hook on Bash and PowerShell. It refuses:
   - `git push` to `main`, or with a force flag, `+` or a delete;
   - `supabase` with `--yes`, `--remote`, `--db-url` or `link`, or a hosted-only subcommand;
   - any command naming `SUPABASE_YES`.

   It can also check the current branch for a bare `git push`.

### L-6 (Low): the Supabase MCP server loads more features than needed

**Evidence.**

- Parsed from the `.mcp.json` URL: `read_only: ['true']`, `project_ref: hysfptkffgzjmxjjbsmf`, `features: 'docs,account,database,debugging,development,functions,branching,feedback,notebooks'`.
- With read-only on, what remains is reading staging data, logs and project metadata into an agent's context.
- `account`, `branching`, `functions` and `notebooks` are not used by any P0 or P1 task.
- I made no MCP call, so this is the configuration only.

**Fix.** Narrow the list to `features=docs,database,debugging,development`, or fewer.

### L-7 (Low): the P1-T06 criterion leaves the staging test sign-in open-ended

**Evidence.** The text in BUILD_PLAN.md:

> "email and password sign-up is off, or the hook refuses every provider except Google, apart from the staging-only test sign-in; the hook function is executable only by `supabase_auth_admin` (revoked from `anon`, `authenticated` and `public`); Google is turned on only when `supabase/.env` exists…"

**What it covers.** This is enough for P1-T06 to act on the core of M-3 (email sign-up off, or a Google-only hook) and of L-1 (the grants).

**What is missing**

- The staging exception has no limit. Someone could register an email and password account on staging under a real allowlisted address, and P1-T06 would link it to that person (the M-3 takeover path).

**Fix.** Add to the criterion:

- the exception covers only a reserved fictional test domain (for example `example.test`), or a fixed list of fictional test accounts;
- `auth_user_id` is linked only from a Google identity with a verified email;
- authorisation never uses `auth.jwt()->>'email'`;
- the hook fails closed with one generic refusal message;
- the L-1 domain test cases: a domain with a suffix added, a lookalike prefix, a subdomain, and mixed case.

The P1-T06 security review should check these points either way.

### L-8 (Low): gaps in the `.env` read rules

**Evidence.**

- The Read rules name `./.env*`, `./web/.env*`, `./supabase/.env*` and `./supabase/functions/.env*`. There is no `**/.env*` pattern for future folders.
- `cat` in the Bash tool and `Get-Content` in PowerShell are not covered.
- `supabase/.temp/start-secrets` exists locally (git-ignored, never committed, not opened). It is not covered by any rule either.
- Nothing is exposed today. `find . -name '.env*'`, excluding `node_modules`, lists only `supabase/.env.example` and `web/.env.example`.

**Fix.** Add these rules before P1-T06 creates `supabase/.env`:

- `Read(**/.env)`, `Read(**/.env.local)`, `Read(**/.env.*.local)` and `Read(./supabase/.temp/**)`;
- the PreToolUse hook from M-6, also refusing shell reads of a `.env` file other than `.env.example`.

## Checked, no finding

- **L-2 fixed:** `git check-ignore -v --no-index` gives:
  - `supabase/snippets/x.sql` and `supabase/snippets/sub/y.sql` match `.gitignore:25:supabase/snippets/`;
  - `supabase/signing_keys.json` matches `.gitignore:26`;
  - `a.pem` and `dir/b.pem` match `.gitignore:29:*.pem`;
  - `supabase/c.key` and `web/d.key` match `.gitignore:30:*.key`;
  - `.env`, `supabase/.env` and `supabase/functions/.env` match `.gitignore:2:.env*`;
  - `supabase/functions/.env.local` matches `supabase/.gitignore:7`.
- **`.env.example` files stay tracked:**
  - `.env.example`, `supabase/.env.example` and `supabase/functions/.env.example` match the negation `.gitignore:3:!.env.example`, and `web/.env.example` matches `web/.gitignore:35`.
  - `git ls-files` lists `supabase/.env.example` and `web/.env.example`.
  - `git ls-files -ci --exclude-standard` (tracked files that match an ignore rule) is empty.
  - No `*.pem`, `*.key`, `signing_keys`, `snippets/`, `.temp/` or `settings.local` file is tracked.
- **L-3 fixed:** `supabase/config.jsonc` line 137 reads `"file_size_limit": "25MiB"`, and lines 150 to 152 read `"s3_protocol": { "enabled": false }`, each with a comment citing docs/07 §7.
  - `storage.vector.enabled` is still `true` (line 175). It is unused and local only, so the remaining risk is negligible.
  - The running stack keeps the old values until the planned restart.
- **L-4:** the build report records why the default stays: every table has RLS (G-02), and P1-T04 checks `pg_policies`. Closed as an architect decision.
- **L-5 fixed:** `git grep -nE "service_role|SUPABASE_SERVICE_ROLE" -- web` and the CI guard `git grep -nE 'SERVICE_ROLE|sb_secret_|c2VydmljZV9yb2xl|NlcnZpY2Vfcm9sZ|zZXJ2aWNlX3JvbG' -- web` both exit 1 (no match).
- **`.claude/settings.json`:**
  - It is valid JSON (`json.load`), with 46 deny rules: 8 `Read`, 19 `Bash` and 19 `PowerShell`.
  - The `Read` rules include `./supabase/functions/.env` and `./supabase/functions/.env.*`.
  - For both `Bash(...)` and `PowerShell(...)`, it denies:
    - pushes to `main`: `git push origin main`, `git push origin HEAD:main`, `git push -u origin main`;
    - force pushes: `--force`, `-f`, `--force-with-lease`;
    - Supabase: `db push`, `link`, `migration repair`, `functions deploy` and `delete`, `secrets set` and `unset`, `config push`, `projects create` and `delete`, `branches create` and `delete`, `storage rm`.
  - This matches the brief and LOG.md line 37. Gaps are in M-5, M-6 and L-8.
- **`.mcp.json`:** valid JSON. The server keys are `type` and `url` only, and the URL has `read_only=true`. A grep for `token|bearer|authorization|header|key|sbp_|secret` finds nothing.
- **`.claude/settings.local.json`:** not tracked (`git ls-files --error-unmatch` fails). It has only the keys `enabledMcpjsonServers` and `enableAllProjectMcpServers`.
- **`.gitattributes` tracks no secret-bearing file.**
  - Attributes do not change what git tracks or ignores. `git check-attr` shows the ignored secret paths (`.env`, `supabase/.env`, `*.pem`, `signing_keys.json`, `snippets/`) get `text: auto` and `eol: lf`, and they stay ignored (above).
  - Round 2 added only `.gitattributes`, three reports and a screenshot (`git diff --name-status`).
  - The `-text` rules cover 41 CSV templates and 3 files in `docs/sources/`.
  - Every tracked CSV is a header line only, for example `templates/import/people_private.csv`: `personal_email,personal_phone,date_of_birth,emergency_contact,documents_complete`.
- **History, all 6 commits:** I ran the brief's scan, `git grep -nE "sbp_|sb_secret_|sk_live|-----BEGIN|AIza|ya29\." $(git rev-list --all)`.
  - Every hit is prose, in these files:
    - `security-reviewer.md` (the scan command);
    - `.github/workflows/ci.yml` line 66 (the guard regex);
    - `P0-T03-security.md` (round 1's commands);
    - `P0-T04-qa.md` (QA's commands and quotes).
  - The matched tokens are the bare prefixes `AIza`, `sb_secret_`, `sbp_` and `sk_live`, with no key body after any of them.
  - A wider scan for value shapes found only database URLs with the password masked as `***` (`P0-T03-build.md:67`, `P0-T03-qa.md:207/221/231`). It covered JWTs, `sb_publishable_`, `sb_secret_`, `sbp_`, `GOCSPX-`, `*.apps.googleusercontent.com`, AWS, GitHub, Slack, Meta, `sk_live_`, `AIza…`, `ya29.…`, PEM private keys, and database URLs with a password.
  - `P0-T03-qa.md` prints `supabase status` with every key shown as `<redacted>`, or by field name only. The publishable key was "never printed".
  - `orchestration/reports/P0-T04/home.png` shows only "Kiganto OS / The admin panel is being built. Sign-in comes in phase 1."
- **LOG.md lines 35 to 38:** they match what I observed, except that the G-0 listing is missing from BUILD_PLAN (M-4).
  - Line 36 (H-1, round 1 result, round-2 fixes) matches the evidence above.
  - Line 37 lists the guard rails as they are in the two files, and correctly states that they do not load in the current session; I confirmed this with the Read probe.
  - Line 38 (P0-T04) agrees with the `web/` wording changes.
- **Dependencies:** round 2 changes no `package.json` or lockfile, so there is no new dependency.
- **Not applicable yet:** no migrations, RLS, views, RPCs, edge functions, buckets, fixtures or personal data.

## Commands run (round 2)

- **Git:** `git status`, `git log`, `git diff --stat`, `git diff --name-status`, and the diff of every config and plan file between b78e954 and e9a38af.
- **Files and JSON:** `cat` of `.claude/settings.json`, `.mcp.json`, `.gitignore` and `.gitattributes`. `python json.load` on both JSON files; for `settings.local.json`, key names only.
- **Ignore, tracking and attributes:** `git check-ignore -v --no-index` on 16 paths, plus `-n` on 5; `git ls-files` filters; `git ls-files -ci --exclude-standard`; `git check-attr -a`.
- **Content checks:** the line count of every tracked CSV, and `grep` and `sed` on `config.jsonc`, BUILD_PLAN.md, LOG.md and the `.claude` command and agent files.
- **History scans:** the brief's `git grep` over `$(git rev-list --all)` plus a wider value-shape scan, and a grep for long tokens in the reports.
- **Live stack:** `netstat -ano`; `docker ps`, names and ports only; `netsh advfirewall firewall show rule name=all dir=in verbose`, filtered to Docker; `Get-NetConnectionProfile`; `Get-NetFirewallProfile`; `curl` status codes for Studio, Mailpit and Auth.
- **Supabase CLI** (help text only, no command run): `supabase --version`, `supabase --help`, and `--help` for 21 command groups plus `db query`, `db reset`, `migration up` and `down`, `backups restore` and `db push`.
- **Environment:** a presence check for `SUPABASE_YES` at user, machine and process level; an `ls` of `supabase/.temp`, names only; `find . -name '.env*'`.
- **GitHub:** `gh api` GET on `branches/main`, `branches/main/protection` and `rulesets`.
- **Read tool:** `supabase/.env.example`, as the deny-rule probe, and `orchestration/reports/P0-T04/home.png`.

PASS
