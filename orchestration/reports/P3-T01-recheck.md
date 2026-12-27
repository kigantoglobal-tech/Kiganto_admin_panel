# P3-T01 re-check, round 2: security and QA

Worktree `wt/p3-t01`, branch p3-t01 at 6ec35a6 (round 2 = 56a6751, merge 08f6491, regenerated types). Nothing changed except this file, nothing committed or remote, no provider called, no `.env*` read, shared stack not started. Database results are from the private `kdb-t01r` (81 migrations, removed), not the real stack. Runner results are from the real `runner.ts` in Node with a fake provider, store and clock.

## Verdict: FAIL

One open Medium, **R-1**: one slow account still keeps all other accounts unread, run after run, while the connection says "Connected". It is what is left of security M-3. Every other finding of both reviews is closed. Nothing gives wrong access and no token gets out. Four new Lows; none has to be fixed in this round.

| # | Severity | Finding |
|---|---|---|
| R-1 | Medium, wrong data | A resumed run reads only the slow account and still counts as a fresh sync |
| R-2 | Low | A saved cursor that is refused once and then met again fails the account as `page_repeats` |
| R-3 | Low | One rate limit while catching up drops that account's older days |
| R-4 | Low | The connector guide: the build report's version is out of date, docs/08 misses three things |
| R-5 | Low | The free-form account box of Kiganto CRM and Finance Invoice (known limit) |

## Security

### R-1. One slow account starves the others (M-3, not fully closed)

`runner.ts:352` gives an account half of the time only `othersWait`. In a resumed run nobody "waits": the others are already read in the saved window, so the slow account gets all 40 seconds (`runner.ts:402-405`), and today's new pass (`:408`) is never reached. If the saved window still ends today, its pages count as fresh (`:315`, `:221`), so `sync_finish` moves the last good sync.

Steps: hourly job, 6 accounts, account a has 20 pages of 14 s each and ends normally; the others need one page of 0.4 s.

```
hour 0 partial time_limit counts as fresh: true read: abcdef
hour 1 partial time_limit counts as fresh: true read: a | b-f last read 1 h ago
...
hour 5 partial time_limit counts as fresh: true read: a | b-f last read 5 h ago
hour 6 ok      null       counts as fresh: true read: a | b-f last read 6 h ago
hour 7 partial time_limit counts as fresh: true read: bcdefa
hour 8 partial time_limit counts as fresh: true read: a
```

It repeats for ever: b to f are read every 7 hours. With 90 pages of 2 s it is every 4 hours. An account that never ends (1 s a page) kept the others unread for 25 hours: counted as fresh until midnight in India, then honestly `catching_up`. As a **daily** job it kept them unread for 25 days; reported as `catching_up` throughout.

What the database makes of it (9 runs that read only a, reported as the runner does):

```
status=connected  last_ok 00:00:00  last_error=time_limit
stale rows: 0     source_stale=false     alerts=0
```

So the page says "Connected", the alert stays silent, and rules on the data run. For Meta and Google Ads the per-account check in `stale_sources` would raise the alert after 3 hours if the connector writes `last_synced_at`, but `alerts.source_stale` still says the data is good. `runner.test.ts` misses it: it checks that the others are read in the first run only.

**Fix:** begin a new pass over every account in every run, and let accounts begun earlier go on with what time is left:
- each open place keeps its own window, so today's pass does not have to wait for the old one;
- an account with an open place is not begun a second time;
- `up_to_date` only when this run began, or finished, today's pass for the accounts that are not open.

Test: the case above over 9 runs; b to f must be read in each.

### First-review findings

| Finding | Result |
|---|---|
| M-1 hosts | **Closed.** 21 more addresses: trailing dot, `%2e`, `%00`, tab, IP literals in three spellings, user names and `\@` tricks to another host are refused. Upper case, `:443`, full-width letters and `\@`, `#@`, `?@` after the right host go to the listed host only. A connector cannot turn redirects on. `//`, `/\` and link cursors are refused; `https:evil.test` as a cursor passes the text check, and the host check still decides |
| M-2 names | **Closed.** Refused in the guard and on every read: another provider's name, `integ_metafoo`, `kiganto_cron_secret`, capitals, a trailing space or line break. A row written as the owner with LinkedIn naming `integ_meta` is not ready, does not start, and `sync_secret` gives null even for a hand-made running run. No provider's name is the beginning of another's |
| M-3 pages | **Partly.** Repeats, empty next page, 1,000 pages and 5 MB work. Fair sharing works in the first run only: R-1 |
| L-1 pasted secrets | **Closed**, except the known limit (R-5). `scopes` cannot be written |
| L-2 blind check | **Closed.** Old and new token and nested values are found; the place is refused |
| L-3 change during a run | **Closed.** After a rename: no token, `progress` false, run `failed token_changed`, `finish` false, the connection untouched. After a disconnect the connection is not touched either |
| L-4 codes | **Closed.** Accounts, tokens, long numbers, `http_999` and a code with a line break become `unspecified_error` |
| L-5 `resume` | **Closed.** 42501 for selecting, `*`, filtering, ordering and whole-row reads. `sync_runs` is not audited, so no copy exists |

### Access

- **Business Head:** reads connections, health and runs. Insert is 42501, update changes 0 rows, delete is 42501. The 14-role checks in `01_framework` and `rls/23` pass; no other role gained anything.
- **`private.can_read_record_content`:** with the one line put back, the md5 is exactly the old pin (`1759a9a7...`), so nothing else changed; owner-only rights, definer, stable and search_path are as before. The set-form copies have no branch for connections and ask it per id. **The new pin is right.**
- **Two runs at once:** four real sessions on an expired lease: one `started` with the saved place, three `busy`, the dead run closed once.
- **Token in outputs:** none in pages, health, run records, errors or log lines. The refusal of a pasted token never repeats it, and `secret_ref` is masked in the audit log.

### R-5. The account box of Kiganto CRM and Finance Invoice

`summer2026` and `hunter2` are accepted (`20261225110000:138`), and the audit log keeps them. **Acceptable:** only the Portal Admin types there, the form warns, and long or mixed-case secrets are refused. **Cheap improvement:** nothing uses the field yet, so refuse any value for these two (`else false`) and hide the box until Q-07 and Q-08 are answered.

## QA

| Finding | Result |
|---|---|
| Q-1 old window | **Closed.** 30 days after a refused token: the rest of the old window, then every day since. An old-days-only run left the alert open and the last good sync at 12 days; the next good run closed it. A `complete_at` in the future is cut to now. See R-3 |
| Q-2 states | **Closed.** Late, failing, not known and no accounts are states, in the right order |
| Q-3 home tiles | **Closed.** Same data and words as the pages, with links; "Not loaded" on an error |
| Q-4 "Saved." | **Closed.** The key no longer changes |
| Q-5, Q-6 | **Closed** |
| Q-7 rate limit | **Closed** |
| Q-8, Q-9 | **Closed** |
| Q-10 to Q-13 | **Closed** |

### New Lows

- **R-2.** `runner.ts:280` and `:290-294`: `seen` keeps the refused cursor when the account starts again, so meeting it on the way (`p1`, `p2`) ends as `page_repeats`. In today's window the same run reads the account again; in an older window those days are lost. Fix: empty `seen` when starting again.
- **R-3.** `runner.ts:364`: in an older window a single rate limit fails the account at once, and `completeAt` still moves. After an outage longer than the window, that account's days between are not read again (probe: b never read its old window). The run does say `partial rate_limited`. The fix of R-1, a window for each place, closes this too.
- **R-4.** "How to add a connector", for the next builder:
  - docs/08 can be followed. Section 4 of the build report cannot: no `hosts` (required), an old `window(now)`, nothing on the code list. Replace it with a pointer to docs/08.
  - docs/08 should also say that two jobs on one connection answer `busy`, so they need different minutes (Meta ads and social share the Meta connection); that a job with more than 40 seconds of work a day needs more than one cron time; and to revoke execute on the registry function.

**Info:** ten open accounts with cursors near 2,000 characters that need escaping can pass the 30,000 limit of `check_resume`; real cursors are far shorter. An open form saves over a change made meanwhile by another Portal Admin (last one wins).

### Pages and e2e, by reading

- `requireMe()` is in both pages, both loaders, both actions and the home tiles.
- Refused saves and a server that does not answer keep what was typed. There is no hidden version value.
- Every field and button has a name; focus goes to the question, back, or to the result.
- 375 px: runs become cards, long values break, buttons and filters wrap.
- `f-integrations.spec.ts`: every selector and text matches the pages. Headings are h1 then h2, also in the no-access panel. The seeds hold no connection, so the unique index does not get in the way. No mismatch found.

## Numbers

- **Database:** 17 affected files, 3,570 tests, 0 failed files: `integrations/01`; `alerts/01, 07, 10, qa_p1t13`; `rls/01, 02, 03, 23, 24, 27, 90`; `schema/00`; `calendar/02`; `triggers/audit`; `threads/01, 02`.
- **Function tests** (Node shim): 27 passed, 0 failed.
- **Web:** typecheck exit 0; admin pages, home and nav: 22 files, 416 tests passed.
- **Mutants:** 3 of 3 caught, outside the worktree, the database ones undone and both files green again.

| Mutant | Caught by |
|---|---|
| No share of the time (one account may use all of it) | `runner.test.ts`, 3 failures |
| The token is still given after a rename | `01_framework` #88 |
| Older days count as a sync | `10_integration_stale` #29 |

## Not checked

The full database suite, real Deno and Playwright (CI); the pages in a real browser; lint, format, build, the full web suite and the `spec.py` diff; `pg_cron` and `pg_net` really calling a function; live providers. In R-1 the runner and the SQL were tested one after the other, not joined in one run.

FAIL
