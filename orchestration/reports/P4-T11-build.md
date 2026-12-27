# P4-T11 build report, round 1

`/admin/settings`, `/admin/alert-rules`, `/admin/audit`. Branch `p4-t11`, nothing committed.

**Types must be regenerated** after the merge: three new RPCs (`settings_overview`, `alert_rules_state`, `audit_coverage`). Until then the web calls them with `as never` and checks every answer with zod.

**Not run:** the e2e spec (GitHub only), `kdb.sh all` and `pnpm build` (both by order of the brief). The three pages have never been opened in a browser.

## Changed files

| File | What |
|---|---|
| `supabase/migrations/20261226210000_36_admin_pages.sql` | new, everything the database gains |
| `supabase/tests/rls/45_admin_pages.test.sql` | new, 60 tests |
| `web/src/app/(app)/admin/{settings,alert-rules,audit}/**` | new, the pages and their tests |
| `web/e2e/f28-admin-pages.spec.ts` | new, label e2e71 |
| `supabase/tests/rls/23_platform.test.sql` | pin changed: the billing_rules write used the value `"x"`, which is now refused; it writes a real value |
| `supabase/tests/alerts/qa_p1t13_probes.test.sql` | pin changed: the bounds of a threshold in days are 1 and 365, before 1 and 10,000,000 |
| `web/src/app/(app)/brands/_components/Filled.tsx` | shared: `SaveFilled` takes an optional `ariaLabel` |
| `docs/03`, `docs/04` (note ¹⁶), `docs/09` | the behaviour decided here |

## What was done

**Settings.** Every key comes from the database, by subject, with its meaning, a fitting field, limits, effect, last change and earlier changes. A key nobody has written words for shows under Other, with its description and fields made from its value. A value goes to the database with the value the field was filled from, so a newer one is never overwritten (useFilled, SaveFilled).

**Alert rules.** Every rule from the database: what it watches, whether it runs, on or off, severity, thresholds with limits, up to three escalation steps, open alerts, history. The sentence of who is told follows the typing. Only the columns that changed are written, and only while they still hold what was seen. Switching off a high or critical rule is asked once more, by the server too.

**Audit log.** Read only. Search by record (id, KG-1091, a name, a settings key or a rule code), person, table, action and days in India; the search is in the URL. 50 entries on a page, paged in the database by time and id. A record is linked only when this person can read it now. Hidden and unrecorded columns are named, never shown.

**Database.**
- `private.setting_rule` holds the type and limits of a key, `private.setting_problem` says what is wrong in plain words, and the trigger `values_check` on `settings` applies it to signed-in callers.
- `alerts.param_limit`, and `alerts.params_problem` replaced to use it.
- `settings_overview`, `alert_rules_state`, `audit_coverage`: read only. The first two answer the Founder, the Business Head and the Portal Admin; the third answers who reads the log.
- Three indexes on `audit_log`: by record, by person, by action.
- `threads.default_due` replaced: it reads `settings.remark_default_reply_by`.

## Faults found on the way

1. **One typed threshold could stop every alert in the company.** `deal_stuck` accepted 10,000,000 days, and then `alerts.run` failed with `timestamp out of range`. I ran that one rule on the private database before the change; a scheduled run does all its rules in one call, so the whole run would be lost. The limits now fit the unit.
2. **Settings values were not checked**, apart from the time zone. Office hours that end before they start make every SLA function raise.
3. **`remark_default_reply_by` changed a KPI but not the remarks.** BH-04 read the setting, the remarks had fixed times. Now both read it. The seeded values give the same times as before.

## Choices to confirm: TODO(user question, 2026-12-26)

1. The limits: 1 to 365 days, 60 working days, 720 hours, the 28th of the month, 1,000 percent; for settings see `private.setting_rule`.
2. The reminder must be before the cut-off; a more serious issue or defect never gets more time than a less serious one.
3. The Business Head sees the last change of a setting or rule, not the history: that is the audit log, which they get with P2-T11.
4. The Portal Admin sees the number of open alerts for the integration rules only (docs/04 §3).
5. The audit log shows the network address of an entry to its readers.
6. Holidays are listed on the settings page but not changed there; HR writes them.

## Not done

- **Settings that change nothing yet.** The page says "Not used yet" for a key no database function reads. On this branch: `client_daily_report_time`, `internal_brands_in_revenue`, `meta_attribution`, `people_sheets_folder`, `remark_auto_resolve_working_days`, `review_sla_working_days`, `sheet_sync_minutes`. It is worked out from the functions, so the note goes when a reader arrives. A key that only the web or an edge function reads would still carry it.
- `remark_auto_resolve_working_days`: remarks still close after a fixed 3 working days. Connecting it also changes the text of the system line in 07_threads.
- The older index `audit_log_actor_id_idx` is covered by the new one and was left (nothing is dropped).

## For the merge

- Written for 46 rules and more keys: nothing pins a number, and `tracking_check_due` already has its words. A rule or key added later shows without a change here.
- One test is strict on purpose: `MONEY` in `audit/_lib/words.ts` must hold every money column of the spec, or its paise would show as a plain number.
- P2-T11: add `business_head` in `web/src/app/(app)/admin/audit/_lib/access.ts` and to the audit link in `nav.ts`, and change the role list in `audit/page.test.tsx`. The SQL functions here follow its changes to `can_see_audit_row`.

## Commands and real output

Private database `t411`, all migrations of this branch, removed afterwards:

```
kdb summary: files=93 tests=10623 failed_files=0
```

That is all of `alerts/`, `rls/`, `schema/`, `threads/`, `helpers/`, the audit files, and `work_updates`, `t07_attach_and_config`, `joiner_setup` and `kpis/02`.

Mutants on 45_admin_pages, in the private database only, each caught, then restored (60 of 60 pass):

| Mutant | Fails |
|---|---|
| office hours may end before they start | 1 |
| anyone counts as a reader of the page functions | 2 |
| the Portal Admin gets every open count | 1 |
| days without a sensible limit | 2 |

Web:

```
pnpm typecheck       no errors
pnpm lint            no errors
pnpm format:check    All matched files use Prettier code style!
clientserver.py      found 0
pnpm test            Test Files 166 passed (166), Tests 2528 passed (2528)
python spec/spec.py  no change in git
```

After the full web test only two type casts in test mocks changed; those two files were run again (30 of 30).

The real answers of the three functions and 700 real log rows were read with the web code: every value survives the way through its field, and no masked text comes out.

Speed with 400,611 log rows (`explain analyze`, 51 rows, as the signed-in person):

| Search | Before | After |
|---|---|---|
| newest | 10 ms | 7 ms |
| a page 150 days back | 21 ms | 23 ms |
| one record | 133 ms | 4 ms |
| a person with few entries | 4 ms | 2 ms |
| deletions | 351 ms | 2 ms |
| sign-ins | 121 ms | 1 ms |
| person, table and action together | 54 ms | 0.1 ms |
| the Portal Admin's tables | 3 ms | 2 ms |

Single runs on this PC. `settings_overview` took 2.1 s at first and 69 ms after it was rewritten (the second with a small log).

## git status

```
 M docs/03-remarks-alerts-notifications.md
 M docs/04-roles-permissions.md
 M docs/09-ui-ux-spec.md
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/rls/23_platform.test.sql
 M web/src/app/(app)/brands/_components/Filled.tsx
?? orchestration/reports/P4-T11-build.md
?? supabase/migrations/20261226210000_36_admin_pages.sql
?? supabase/tests/rls/45_admin_pages.test.sql
?? web/e2e/f28-admin-pages.spec.ts
?? web/src/app/(app)/admin/alert-rules/
?? web/src/app/(app)/admin/audit/
?? web/src/app/(app)/admin/settings/
```

---

# Round 2 (2026-12-27)

On head `e03826a`, nothing committed. Answers the review (`P4-T11-review.md`) and GitHub's run on that head: all 15,505 database tests and 165 browser tests passed, two tests of `f28-admin-pages.spec.ts` failed.

**Types must be regenerated again:** two more RPCs, `audit_images` and `config_changes`, are called with `as never` until then. The three of round 1 are typed now.

**Not run:** the browser. The e2e spec is changed and has not run since; GitHub does that. `kdb.sh all` and `pnpm build` were not run either.

## Findings

| # | Done |
|---|---|
| H-1 search | `search_records` gets `p_query` and `p_limit`. A unit test pins both and compares them with the function in the migrations. e2e71 searches a seeded task by its number. |
| M-1 reminder | New migration `20261226211000_14j_reminder_cron.sql`: the job runs every 15 minutes all day. Only its two lines in `private.schedule_kiganto_jobs` are changed, in place. `send_update_reminders` is untouched. The reminder must be at least 15 minutes before the cut-off, so a run always falls between them. Test: 19:30 with a cut-off of 20:30, all 96 runs of a day: sent in one run, to nobody twice. |
| M-2 office hours | At least 4 hours, with the reason in the refusal. |
| M-3 sentence | The five rules have an `also` text; for onboarding it follows the time of the first step. It cannot come from the database: these people are named inside the rule functions and one trigger. So the test reads the engine from the migrations: every running rule needs its own words, and a rule whose function names several people, or that a trigger on `alerts` tells more people about, must say so. A new one without it fails. |
| M-4 own save | The saved row goes through the same schema as the page's. Tested by saving, rendering again without a notice, and then with someone else's change, which is still noticed. |
| L-1 renaming | A signed-in person cannot change the key of a setting, or the code, name or schedule of a rule (42501). The pin in `23_platform` follows. |
| L-2 old entries | `public.audit_images` returns what entries held with every column that is hidden today masked. The page reads that, and no longer `before` and `after` from the table. See "Left open". |
| L-3 weekly summary | On a Sunday 23:30 is the latest. The test shows the run at 23:30 finds the missing one. |
| L-4 time zone | Asked once more, by the server too. Only places: no Factory, posix/, EST, UTC or Etc/. |
| L-5 numbers | Digits only, also for choices, keys without a rule, and `30.0` over a stored `30`. |
| L-6 words | The lead clocks, the times of the daily run, the joiner sheet that waits for its approver. |
| L-7 history | `public.config_changes`: the newest five of each key, only changes of the value. The link to all changes stays. |
| L-8 search | Says what it knows and what to do for the rest. It offers 10 of a kind and says that there may be more. |
| Scrolling frames | None on these three pages. |

## GitHub's three

1. **Two fields of one name.** In the page as rendered in the web test, one field has that name. My reading: the second is the hidden copy that can be in the document while a page streams in, as `f-integrations.spec.ts` already notes. I could not confirm it without a browser. The spec now takes the visible card and finds the field by role. The old values are put back after every test, and a run that was broken off no longer leaves its own values as "the old ones".
2. **Two search buttons.** The form is a landmark, `role="search"`, "Search the audit log", and the spec searches inside it.
3. **Names that do not hold the visible text.** Both history links, on the settings page too, now read "All changes in the audit log: ...". `SaveFilled` had the same while it saves (shown "Saving", named "Save ..."); fixed for the brand forms too. I read every `aria-label` on the other admin pages: no other case. The web tests now run axe on the three pages, without colours and sizes, and check this rule by hand.

## Changed outside the three pages

`docs/02` (the reminder, the job table), `docs/03`, `docs/04` note ¹⁶; pins in `rls/23_platform` and `delivery/01_cron`; `brands/_components/Filled.tsx`; `alerts.check_rule_values` replaced (its text plus the check of L-1); new test helper `web/src/app/(app)/admin/axe-testing.ts`.

## Left open

- **L-2, outside the page:** the Founder can still read the old values straight from the `audit_log` table through the API, as before this task. Closing it means taking the columns `before` and `after` away from signed-in people, which the policy tests and other branches may rely on. A decision for the coordinator.
- The defaults of round 1 are still to be confirmed; new ones are the 4 hours, the 15 minutes and 23:30 on a Sunday.

## Commands and real output

Private database `t411`, fresh, 122 migrations, removed afterwards:

```
kdb summary: files=99 tests=8388 failed_files=1
FAIL rls/qa_p1t04b_probes.test.sql plan=36 ok=35 not_ok=1
```

**The one failure is not from this task, and it depends on the hour.** `rls/qa_p1t04b_probes` #8 (P4-T07's candidates) sets `consent_on` to `current_date + 1`, a UTC date, and expects "in the future"; `31_hiring` compares with today in India. From 18:30 to 24:00 UTC that is the same day. It ran at 18:40 UTC. This is read from the two texts; I did not run it again at another hour. GitHub fails in the same hours. Left alone, because it is another task's test: `+ 2` in its line 142 would do.

All of `alerts/`, `rls/`, `delivery/`, `threads/`, `helpers/`, the audit files, `work_updates`, `t07_attach_and_config`, `people` and `kpis/02`. `45_admin_pages` has 91 tests (60 in round 1).

Four mutants, in the private database only, each caught, then restored (91 of 91 pass):

| Mutant | Fails |
|---|---|
| no shortest working day | 3 |
| old values not masked in `before` | 1 |
| `audit_images` answers everyone | 3 |
| the name and schedule of a rule may change | 1 |

Web:

```
pnpm typecheck       no errors
pnpm lint            no errors
pnpm format:check    All matched files use Prettier code style!
clientserver.py      found 0
vitest (admin, brands, lib, client-values, client-server)
                     Test Files 70 passed (70), Tests 1293 passed (1293)
python spec/spec.py  no change in git
```

In the first of these runs one new test timed out, because it read all migrations; it now reads the one file it needs. After that run typecheck was run again, and lint and format on the changed folders.

`audit_images` for 50 entries took 29 ms on the small log of the seed.
