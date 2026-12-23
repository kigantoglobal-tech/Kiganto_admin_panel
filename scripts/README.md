# scripts

| Script | What it does | When |
|---|---|---|
| `perf.sh` | Runs `supabase/perf/*.sql` (access-check timing bounds) against the local stack, each file in a rolled-back transaction | On demand and before releases |
| `smoke-exposed-schemas.mjs` | Deploy smoke check: the deployed Data API refuses every internal schema (`private`, `audit`, `threads`, `work`, `alerts`, `delivery`, ...) with 406 PGRST106 and answers `public`. Needs `SMOKE_SUPABASE_URL` and `SMOKE_SUPABASE_ANON_KEY` (the publishable key); prints no key. Logic tested by `node --test scripts/smoke-exposed-schemas.test.mjs` | After every deploy (P1-T23 runs it in `deploy-staging.yml`) |
