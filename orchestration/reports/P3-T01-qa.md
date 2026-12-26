# P3-T01 QA review (first review): integration framework

Worktree `admin_panel-p3-t01`, branch p3-t01 at b912edd, `git diff p1-foundation...HEAD`. Nothing committed, nothing remote, no provider called, no `.env*` read, shared stack not used by me. Database results come from a private `kdb-p3t01q`, not the real stack. The PC restarted near the end; the full pgTAP run had already finished and its log is complete.

## Verdict: FAIL

Both acceptance criteria are met and the framework is sound. **Four Medium** defects should go into the same fix round as the security review's M-1 to M-3. Q-1 is the important one: after an outage, old data is reported as fresh. Q-4 will probably fail the e2e in CI.

## Acceptance criteria

| Criterion | Result | Evidence |
|---|---|---|
| A fixture connector run writes `sync_runs` | Met | `runner.test.ts` 18/18 (Node shim); `integrations/01_framework` green; the builder ran runner and real SQL together. I tested the runner and the SQL separately |
| A stale source raises the alert | Met | `alerts/10_integration_stale` 28/28; own probes. Opens once, to the Portal Admin; clears after a sync |
| Scope: runner, Vault access, two pages, the alert | Partly met | Built; Q-1 to Q-4 below |

## Medium

### Q-1. After an outage, the next run reads an old window and is recorded as a fresh sync

`runner.ts:239` (`place?.window ?? connector.window(...)`) and `sync_start` (takes the last run's `resume` at any age).

Steps (throwaway connector, accounts a, b, c, 7-day window): the token is refused at b on 11 Dec, and is replaced 12 days later.

```
5  token dies on b        partial http_401  a, b @2026-12-05..2026-12-11
5b fixed 12 days later    ok                b, c @2026-12-05..2026-12-11   (a not read; nothing after 11 Dec read)
```

The same in SQL: `sync_start` returned the 12-day-old place; finishing it `ok` set `connected`, `last_ok_at = now()`, and the alert to `auto_resolved, Cleared: a sync worked again.`; `stale_sources` was empty. So the page says "Connected", and rules guarded by `alerts.source_stale` run on 12-day-old data, until the next run: an hour for an hourly job, a day for a daily one.

**Fix:** drop a saved place whose window ended too long ago (for example more than 1 day before the new window's end), or read the fresh window in the same run after finishing the old one, and count only that as the sync. Add a test with a gap.

**Related, for P3-T02:** `window(now)` is not told the last good sync, so any outage longer than the window leaves days that are never read, whatever is done about the saved place. Passing that date to `window` now avoids changing the contract later.

### Q-2. The page hides "late" and "failing" behind other words

`_lib/integrations.ts:136` returns before the stale check at line 143, and `stale_since` is never shown.

| Situation | Chip | Alert |
|---|---|---|
| Set up, every run fails (`http_403`), past the limit | Waiting for the first sync | Open: "No sync has worked since ..." |
| Connected again after 60 days (Q-5) | Waiting for the first sync | Open: "Last successful sync 26 Oct" |
| Was working, last run failed, not late yet | Connected (green), with a "Last problem" line | None yet |
| `integration_health()` fails | Connected (green), no message on the page | May be open |

The alert links to this page, which then does not say the same thing. **Fix:** check late before `request_sent`, show since when, show a failed last run as its own state, and say so when health could not be read.

### Q-3. The home tiles do not match the page

`components/home/AdminHome.tsx:26-36`. The Portal Admin's home always shows "Integration health" and "Sync runs" as not available, "Fills in when integrations are connected", with no link to either page. docs/04 §2 names both for this home. Once a source is connected the text is untrue. The builder reported it as outside the task's paths, so the coordinator needs to give it an owner; at least the two links belong with this task.

### Q-4. "Saved." disappears on the first set-up, and the e2e waits for it

`integrations/page.tsx:88`: `key={connection?.id ?? source.provider}`. The first save gives the card a new key, so React replaces the form and its message. Probe: "Saved." after the first set-up's refresh: **false**; after a later change: **true**. The person gets no confirmation, and keyboard focus is lost.

`web/e2e/f-integrations.spec.ts:159` expects "Saved." at exactly this step, so it will probably fail or be flaky in CI (not run here). **Fix:** a key that does not change for the first connection of a provider.

## Low

- **Q-5. Alert at once on reconnecting.** `20261225111000:41`: a source connected again after 60 days raised the alert one minute later, from its old last sync, before any run was due. Likewise Meta connected a minute ago, with an ad account already marked connected 40 days ago, is late immediately (union at line 45). Count from the new connection.
- **Q-6. Wrong closing words.** Disconnecting a late source closes its alert with "Cleared: a sync worked again." (line 77). No sync worked. Use words true for both.
- **Q-7. One rate-limited account stops all the others.** With a one-hour limit on account a, four daily runs all ended `failed rate_limited` and never reached b or c. docs/08 says Meta's limits are per ad account. A connector can avoid it by throwing kind `target`; docs/08 "How to add a connector" must say so before P3-T02.
- **Q-8. A failed account is forgotten when the run is also cut.** a fails (403), c is rate limited: the run stores only `rate_limited`; the next run reads c only, ends `ok` and clears "Last problem". a's failure shows only as a count on the older run.
- **Q-9. No accounts at all is a full success.** An empty account list ends `ok`, 0 read, "Connected". Give it its own code (G-10).
- **Q-10. Codes instead of words.** `errorText` has no words for `graph.190`, `connector_error` or `internal_error`: the card says "Error graph.190". The "Token expired" card does not say what to do (replace the token in Vault, docs/08).
- **Q-11. Two connections for one provider.** Nothing stops a second one (two tabs, probe E). Both would sync, and the extra card can never be removed, only disconnected.
- **Q-12. Focus.** Pressing Disconnect removes the button and focus falls to the page body (`ConnectionForm.tsx:90`). Move it to the question.
- **Q-13. e2e labels.** "E2E Employee Fixture" is also used in `f-imports.spec.ts:80`; names must be unique per file (`E2E 51 ...`). `integ_e2e_youtube` must also change with security M-2.

## Info

- If a server action rejects (connection lost), the form throws to the error boundary and what was typed is lost. The other `*Form*.tsx` files do not catch it either; the imports page and the home's setup steps do have a `catch`.
- On a refused token the run stops without calling `targetDone` for that account. If P3-T02 wants `ad_accounts.connection_status = token_expired`, the connector must write it itself.
- I agree with the security report. Its Business Head change (read only) is still open; today the Business Head sees the menu entry and gets the no-access panel.

## Runner with a fake provider

| Case | Result |
|---|---|
| First run; rows already present; run twice | Pass: old value replaced, 3 rows after both runs |
| Resume from a cursor | Pass within a day; Q-1 after a gap |
| Rate limit | Pass for one short wait; Q-7 |
| Expired token | Pass: stops, `token_expired`; Q-1 afterwards |
| One account of several fails | Pass: `partial`, 1 of 3, the others read; Q-8 |
| Empty answer | Pass: `ok`, 0 read; Q-9 for no accounts |
| Duplicate run | Pass: `busy`, in the runner and in SQL |
| Dates (IST) | Pass: at 20:00 UTC on 10 Dec the window ends 11 Dec |
| Database write fails | Pass: `failed connector_error` |

**Adding a connector:** I wrote a Google-Ads-like one from docs/08 only (token exchange, JSON secret, `login-customer-id`, micros to paise) and a registry function. Both worked with no framework change: the job was listed, the connection was ready, and the late rule covered it. Scheduling was checked only up to its refusal outside staging and production. It lived in the scratchpad and a rolled-back transaction; it was run, not type-checked.

## Alert

Opens once, goes to the Portal Admin (`...14`), and to the Digital Marketing Head for ads data after 1 working day (existing test). Clears after a sync, also from `sync_finish`. Exceptions: Q-1, Q-5, Q-6.

## Pages

- **Loading, empty, error:** present on both pages, except the silent health failure (Q-2). Never connected and disconnected both read "Not connected".
- **Refused save:** the typed account and date stay (probe).
- **Labels:** every field has one; errors use `role="alert"`.
- **375 px:** by reading only: runs become cards, long values break, filters wrap.
- **e2e spec:** by reading, selectors and texts match the pages, except Q-4 and Q-13.

## The merge

17 rules run, and the three pinned tests say 17. docs/11 step 9 names both schedule functions, and both exist with callable signatures. `python spec/spec.py` leaves no diff.

## Runs

- **Full pgTAP**, merged tree, `kdb.sh all`: `files=110 tests=11746 failed_files=1`. The failure is the known stand-in gap, `auth/session_check` #10. It ran after my probes (rolled back) and mutant 4 (restored from the migration's text), not on a second fresh database.
- **Function tests** (Node shim): 18 passed, 0 failed.
- **Web:** typecheck printed no errors. Admin pages, home and nav: 22 repository test files passed, 397 tests. My temporary probe file ran beside them; two of its four checks failed, which are Q-12 and the rejected action under Info; it is removed.
- **Mutants:** 4 of 4 caught.

| Mutant | Caught by |
|---|---|
| A resumed run uses a new window | `runner.test.ts`, 1 failure |
| A failed account still ends `ok` | `runner.test.ts`, 3 failures |
| The page ignores late data | `page.test.tsx`, 1 failure |
| A failed run counts as a sync | `10_integration_stale`, 6 failures |

## Not checked

Playwright and real Deno (CI only); the pages in a real browser, so 375 px, contrast and focus order are from code and jsdom; lint, format and build; the full web suite; `pg_cron` and `pg_net` really calling a function; live providers.

FAIL
