# scripts

Every `*.test.mjs` here runs in CI (`node --test scripts/`, guards job) against fakes and recorded fixtures; none calls a live API (G-12). The deploy scripts print setting names and non-secret values only, never a token, key, secret or digest.

| Script | What it does | When |
|---|---|---|
| `perf.sh` | Runs `supabase/perf/*.sql` (access-check timing bounds) against the local stack, each file in a rolled-back transaction | On demand and before releases |
| `smoke-exposed-schemas.mjs` | Deploy smoke check: the deployed Data API refuses every internal schema (`private`, `audit`, `threads`, `work`, `alerts`, `delivery`, ...) with 406 PGRST106 and answers `public` (the REST root with 200, or an rpc lookup with 404 PGRST202 where the root needs a secret key, P1-T07 Q-6). Needs `SMOKE_SUPABASE_URL` and `SMOKE_SUPABASE_ANON_KEY` (the publishable key) | After every staging deploy (`deploy-staging.yml`) |
| `smoke-realtime.mjs` | Deploy smoke check: an anonymous join to a public `thread:<id>` Realtime channel is refused (private channels only, P1-T09). Same two variables | After every staging deploy |
| `smoke-app.mjs` | Deploy smoke check of the web app: `/login` 200 with the Kiganto OS page (the deploy works, the Netlify project is public and has its Supabase values), `/login/test` 404 (the test sign-in is off, with no switch to allow it), the security headers of `web/next.config.ts` on `/login`, and no open redirect on 12 probe paths (P1-T06g L-1). Needs only `SMOKE_APP_ORIGIN`; no secret (P1-T27) | After every staging deploy |
| `staging-settings.mjs` | Pins and checks the hosted staging settings through the Supabase Management API: `plan` (dry run, no token), `preflight` (app.environment must be `staging`), `apply` (Auth and Realtime), `check` (Auth with no other hook or provider on, Realtime, exposed schemas, database facts, Edge Function secrets, the CRON_SECRET / Vault match, a WARN if `LIVE_CALLS` is set), `ban-probe` (rolled back). `apply` and `ban-probe` run the preflight themselves first and change nothing unless the target says `staging`. Every FAIL or WARN that needs a human names its step as `docs/11-staging-setup.md step N, <heading>` (the tests check each one exists). `--fixture <dir>` replays `fixtures/staging-settings/`. Needs `SUPABASE_ACCESS_TOKEN`, `STAGING_PROJECT_REF`, `STAGING_APP_ORIGIN` | `deploy-staging.yml`; by hand only with the token in your own shell, never pasted anywhere |
| `seed-guard.test.mjs` | Pins that `supabase/seed.sql` starts with `select private.refuse_on_production(...)` (the guard's behaviour is pgTAP `auth/staging_guards.test.sql`) | CI |

The human steps for staging (accounts, secrets, the first deploy, Google) are in `docs/11-staging-setup.md`.
