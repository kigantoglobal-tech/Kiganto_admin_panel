# P3-T05 build report, round 1: Social

Branch p3-t05, from p1-foundation at cbd9d1c. Nothing committed, nothing remote, no platform called, no `.env*` read. **The browser test is written, type-checked and linted, not run** (GitHub runs it); its fixture SQL was tried once. Nobody has looked at the pages in a browser.

**No answers were recorded.** No account of any platform is connected. The fixtures were written by hand from the platforms' references; every name, id and number is made up. docs/08 lists what the first real connection must confirm.

## What was built

| Part | Where |
|---|---|
| Posts: statuses, QC gate, reviews, checklists, social accounts | `supabase/migrations/20261226180000_33_content.sql` |
| Alert rules `posts_behind_plan`, `qc_skipped` | `20261226181000_09_alert_rules_social.sql` |
| What the sync writes | `20261226182000_33b_social_sync.sql` |
| Three nightly jobs | `20261226183000_14h_social_cron.sql` |
| `sync-social` | `supabase/functions/sync-social/` (`social.ts`, `meta_social.ts`, `youtube.ts`, `linkedin.ts`) |
| `/agency/content`, `/new`, `/[id]`, `/accounts`, `/checklists` | `web/src/app/(app)/agency/content/` |
| The brand's Content tab | `web/src/app/(app)/brands/_components/BrandContent.tsx` |
| Browser test, label e2e55 | `web/e2e/f11-content.spec.ts` |

**New columns** (spec first): `content_items.asset_url`, `content_version`, `worker_ids`, `qc_late_reason`, `views`, `external_post_id`; `reviews.content_version`; `social_accounts.last_error`.

`/accounts` is beyond the brief: without it nobody could enter a handle or a monthly plan, and both the sync and `posts_behind_plan` need them (the P3-T02 review found the same gap for ad accounts).

## How it behaves

| Subject | Rule |
|---|---|
| The gate | Scheduled and published need a passed QC, for every writer: signed-in people, jobs, service role, inserts, upserts, the table's owner. |
| When QC happens | At internal review. Nothing goes to the client or to approved before it either. |
| Who passes it | A Team Lead who neither owned, designed nor changed what goes out. The page names them. |
| The checklist | One is in use. Every point is yes, or "does not apply" where allowed. The answers are kept with the questions of that day. |
| What clears QC | Another format, caption, account or creative, and new files on the Studio item. The client's approval goes too, and the post returns to internal review. Another planned time or title does not. |
| A post that went out without QC | Its link can be recorded. The status waits, `qc_skipped` opens, and QC afterwards needs a reason; then the post is published and the alert clears. |
| Client's answer | The brand's Account Manager records it as a review, for the version they saw. |
| Live posts | What went out and its planned time stay. The Team Lead takes back a mistake. |
| `posts_behind_plan` | Per account: published this month against the calendar until yesterday, or the monthly plan so far if that is higher. 2 behind opens it. Posts without an account count for their brand. |
| Post figures | Matched by the recorded link, read for 28 days. A post nobody recorded is not brought in. |

## Output

Database, fresh `kdb.sh up` (89 migrations), then alerts/, rls/, schema/, integrations/, imports/, and the studio, content, influencer, tasks, audit and threads files:

```
kdb summary: files=77 tests=10388 failed_files=10
```

All 10 were role files that pin the seeded rows (`rls/30` to `39`): `qc_templates` has a row now. Pins updated, the 10 run again:

```
kdb summary: files=10 tests=3186 failed_files=0
```

`rls/40` to `43` passed in the first run, which reached them after the pins were changed. New files: `triggers/content_items` 140, `alerts/11_social_rules` 33, `integrations/05_social_sync` 44 (43 in the run above; one test was added for a mutant, and the file run again: `plan=44 ok=44`). `kdb.sh all` was not run, as asked.

```
function tests (Node shim)  sync-social 20 passed, 0 failed; _shared/runner 33 passed, 0 failed; strict tsc clean
web test                    Test Files 127 passed (127)   Tests 1912 passed (1912)
typecheck, lint, format     exit 0, 0, 0
python spec/spec.py         second run changes nothing
```

`index.ts` was not type-checked here (needs Deno); the CI step does it. `pnpm build` was not run.

| Mutant | Result |
|---|---|
| The gate binds signed-in people only | caught, 25 tests |
| Someone who worked on the post passes its QC | caught, 13 tests |
| A figure that was not sent again wipes the stored one | **survived first**; test added, now caught |
| A missing figure becomes 0 (connector) | caught, 9 tests |

**Accounts a night can hold** (the real runner, 1.2 s a request, 6 requests an account, 24 runs a night; "good up to" must stay under 30 hours):

| Instagram accounts | today's runner | with `openFirst` (p3-t02) |
|---|---|---|
| 20 | 19.7 h | 18.7 h |
| 30 | 22.3 h | 20.0 h |
| 40 | **43.7 h, stale alert** | 21.3 h |
| 60 | **53.0 h, stale alert** | 23.7 h |

## Merge notes

1. **P3-T02, needed.** In `sync-social/social.ts`, `socialConnector()`: add `openFirst: true` for all three connectors. `Target.awaited` is filled already (`SocialTarget.awaited`), so it works as soon as the runner reads it.
2. **P2-T04, tried together** in a scratch copy (96 migrations; `deliverables` 100, `content_items` 140, alerts 33, sync 44, all pass) with one change: in `triggers/deliverables.test.sql` section 3 the post inserted as `scheduled` needs `qc_passed_by` (`pg_temp.id('tl')`) and `qc_passed_at` (`now()`). `f06-deliverables.spec.ts` gives them already. I did not add `sow_item_id`. To connect afterwards: add it to `LIST` or `DETAIL` in `content/_lib/data.ts`, to `postSchema`, `postStart` and the columns in `savePost`, and offer `rpc("sow_lines_to_link", { p_brand_id })` in `PostForm`.
3. **`private.column_guard_rules()` is not touched**, neither whole nor in a line. The one function replaced whole is `private.guard_content_items` (P1-T04b); no other branch changes it. `alerts.run`, `alerts.targets*`, `call_edge_function`, `schedule_kiganto_jobs` and `audit.excluded_tables` are untouched.
4. **Alert rules:** 24 here (`alerts/01`, `07`, `qa_p1t13_probes`), 2 more than before: add them up.
5. **`alerts/10_integration_stale`:** the real social jobs step aside inside its transaction, as P3-T02 does for its own. The two blocks stand next to each other.
6. **Shared form code:** `agency/_components/saved-form.tsx`, `agency/_lib/save.ts`, `agency/_lib/form-state.ts` and the four thinner influencer files are P3-T06's (not committed there yet), taken over so that both merge. P3-T06 has added two lines to `form-state.ts` since and may change more: take its version.
7. **Rows inserted as scheduled or published** by any other test now need a QC.
8. **Types must be regenerated:** 8 columns, `use_qc_template`, `can_record_content_answer`, `content_item_reviewers`, `social_sync_*`. The code compiles before that through marked casts.

## Shared files touched

`spec/spec.py` and what it generates (docs/03a, 05, 06, `spec/*`, `reference.sql`, `00_spec_columns`); docs/02 F11, docs/04 (note 10), docs/08, docs/09; `ci.yml`, `config.jsonc`; `brands/[slug]/page.tsx`, `brands/_lib/brand.ts` and its test, `tasks/_shared/alert-badges.ts` (two record types), `components/threads/model.ts` (Go to opens the post). Tests of others: `alerts/01`, `07`, `10`, `qa_p1t13_probes`; `rls/02`, `16`, `27`, `28`, `29`, `30` to `43`, `qa_p1t04b_probes`; `triggers/studio_items` (a content review now needs a post at internal review). In `rls/16`, `28` and `qa_p1t04b_probes` the Account Manager's cells get stricter; no cell gets wider.

## For the user to know or decide

1. **TODO(Q-21):** a general 10-point checklist is in use. A Team Lead replaces it at `/agency/content/checklists`.
2. **A Social Team Lead who writes the caption or is the owner cannot pass that post's QC.** With one Social Team Lead, a second Team Lead has to be on the brand, or the lead leaves the writing to others. Same rule as Studio.
3. TODO(user question, 2026-12-26): the client's approval is not required before scheduling, as decided for Studio. The Team Lead goes on without it and the page says it is missing.
4. **The Account Manager no longer edits a post's text or status**, only records the client's answer. docs/04 gives them reading there; the older rule let them write everything.
5. Moving a post to another time keeps its QC.
6. **YouTube:** one Google user reads subscribers and video figures of every channel, but the figures per day only of channels it owns. For clients' channels KPI SOC-04 has no daily reach or views unless each channel owner signs in, which needs one connection per channel.
7. **LinkedIn** needs LinkedIn's approval of the app (company check, then a second review with a screen recording). Built against fixtures only.

## Limits

- A late or failing social job makes Meta count as out of date, and `alerts.source_stale('meta')` then also holds back the ads rules of P3-T04: the function asks per provider, not per job. The fix belongs in P3-T01's function.
- An `activity` link of LinkedIn is not matched to its post. Stories are not read.
- `content_items` is audited: a post writes one audit row a night while its figures change, for 28 days.
- Who can do the QC is worked out from who reads the post and the brand; a person with only a delegated department is not named, though the database would let them.
- A remark's notification opens the calendar, not the post (the link in P1's `threads` function); Go to in the window opens the post.

## Git status

```
 M .github/workflows/ci.yml
 M docs/02-system-design-flows.md
 M docs/03a-alert-rules.generated.md
 M docs/04-roles-permissions.md
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/08-integrations.md
 M docs/09-ui-ux-spec.md
 M spec/alert_rules.json
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/config.jsonc
 M supabase/seed/reference.sql
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/10_integration_stale.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/rls/02_policy_shape.test.sql
 M supabase/tests/rls/16_agency.test.sql
 M supabase/tests/rls/27_column_guards.test.sql
 M supabase/tests/rls/28_column_guards.test.sql
 M supabase/tests/rls/29_column_guards.test.sql
 M supabase/tests/rls/30_role_founder.test.sql
 M supabase/tests/rls/31_role_business_head.test.sql
 M supabase/tests/rls/32_role_digital_marketing_head.test.sql
 M supabase/tests/rls/33_role_operations_head.test.sql
 M supabase/tests/rls/34_role_sales_head.test.sql
 M supabase/tests/rls/35_role_sales_exec.test.sql
 M supabase/tests/rls/36_role_sales_ops.test.sql
 M supabase/tests/rls/37_role_account_manager.test.sql
 M supabase/tests/rls/38_role_team_lead.test.sql
 M supabase/tests/rls/39_role_employee.test.sql
 M supabase/tests/rls/40_role_hr.test.sql
 M supabase/tests/rls/41_role_talent.test.sql
 M supabase/tests/rls/42_role_finance.test.sql
 M supabase/tests/rls/43_role_portal_admin.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/triggers/studio_items.test.sql
 M web/src/app/(app)/agency/influencers/_components/forms.tsx
 M web/src/app/(app)/agency/influencers/_lib/form-state.ts
 M web/src/app/(app)/agency/influencers/_lib/save.ts
 M web/src/app/(app)/agency/influencers/_lib/start.ts
 M web/src/app/(app)/brands/[slug]/page.tsx
 M web/src/app/(app)/brands/_lib/brand.test.ts
 M web/src/app/(app)/brands/_lib/brand.ts
 M web/src/app/(app)/tasks/_shared/alert-badges.ts
 M web/src/components/threads/model.ts
?? orchestration/reports/P3-T05-build.md
?? supabase/functions/sync-social/
?? supabase/migrations/20261226180000_33_content.sql
?? supabase/migrations/20261226181000_09_alert_rules_social.sql
?? supabase/migrations/20261226182000_33b_social_sync.sql
?? supabase/migrations/20261226183000_14h_social_cron.sql
?? supabase/tests/alerts/11_social_rules.test.sql
?? supabase/tests/integrations/05_social_sync.test.sql
?? supabase/tests/triggers/content_items.test.sql
?? web/e2e/f11-content.spec.ts
?? web/src/app/(app)/agency/_components/
?? web/src/app/(app)/agency/_lib/
?? web/src/app/(app)/agency/content/
?? web/src/app/(app)/brands/_components/BrandContent.tsx
```

# Round 2, 2026-12-26: the combined review (5 Medium, 10 Low)

All points are fixed, each with a test. The migrations of round 1 are not merged and were changed in place.

## Medium

- **M-1.** What goes out cannot change while a post is live, for any writer, jobs included. A post that is taken back loses its QC and the client's approval and goes to internal review (before: scheduled). A job that only clears the time ends there too.
- **M-2.** `private.content_workers` is the one answer to "who worked on this post": its own list, owner and designer, plus the Studio item's `worker_ids` and its owner once production has begun. QC, reviews, the client's answer by a stand-in, the names on the page and the page itself use it. Whoever changes anything that goes out (format and account too) joins the post's list.
- **M-3.** The form sends the questions the person read; the database takes the answers for those words only. A point's code is made from the whole question (a hash), so two questions never share one, in any script. An existing point keeps its code while its words stay. The form starts again when the list changes.
- **M-4.** The plan counts from the day the account was entered. An account is needed before a post is scheduled or recorded as live. A blog post, a page and a newsletter are exempt: they have none.
- **M-5.** `openFirst: true` for all three connectors. Simulated: 60 accounts at 1.2 s a request, three nights, all read, never older than 30 hours.

## Low

- **L-1.** A Studio item without files, or a cancelled one, is nothing to check.
- **L-2.** Facebook addresses with a number (`profile.php?id=`, `/people/`, `/pages/`, `/p/name-number`), `fb.com`, LinkedIn school and showcase pages give the right handle. An address that is not a profile of that platform is refused.
- **L-3.** A post counts for the month it was planned for. A month is looked at for 7 more days, so its last day alerts too. The key of the alert now ends with the month, and the title names it.
- **L-4.** When Meta refuses a request over a figure (`graph.100`), the figures are asked one by one; the ones left are read, and the refused one is noted: `unusable_rows` on the run and on the account, which still counts as read. If every figure is refused the account fails as before. The same for the day figures of YouTube (`http_400`), as a whole.
- **L-5.** LinkedIn: only a 403 on the first request marks the account as lost.
- **L-6.** docs/08: how each token is made, the panel step for LinkedIn, `LIVE_CALLS`, and the app that is assigned to Meta's system user.
- **L-7, L-8.** Remark and alert badges in the month and week table; the caption field has 6 lines, the checklist 12.
- **L-9.** The checklist in use goes out only when another one comes in (`use_qc_template`, now security definer with its own Team Lead check).
- **L-10.** Both rules have a test: a stand-in who worked on the post, and new Studio files behind a live post.

## Also

- **SOW line** (P2-T04): on the post's page and in its form, over `loadSowLines`.
- **`qa_p1t04b_probes`:** one expected matrix for `content_items`, worked out from docs/04 note 12 and the guards before the run. It matched at the first run.
- **F11 browser test** reread from the first step to the last: folded parts are opened through a visible-only helper, the QC names are looked up in their section, and pages are waited for before something is said to be absent. The steps fit the changed pages. **It has not been run** (CI).
- docs/04: the note is ¹² at the row and in the text.

## Output

```
kdb up: every migration of this tree applied
7 changed database files: 527 tests, 2 failed (both faults of the new tests, corrected; then 170 and 42 pass)
kdb test (studio_items, deliverables, alerts/, integrations/, rls/, schema/): files=76 tests=10092 failed_files=0
content_items 170, alerts/11 42, integrations/05 46, deliverables 100, qa_p1t04b_probes 36
social.test.ts 21 passed, 0 failed; runner.test.ts 35 passed, 0 failed; strict tsc clean
web: typecheck clean; format:check clean; pnpm lint clean, and again on the changed folders after the last edit
vitest agency + brands: 33 files, 452 tests, 1 failed (a test that used 41 equal lines, which are one point now); corrected, then content/ 53 of 53
clientserver 0, clientconst 0, linkscan 0; spec.py ok
```

Two mutants, neither survives: without `openFirst` the 60-account test fails; without clearing QC on taking back, `content_items` fails.

A first build of the database stopped at a real fault of mine (a `case` in a PL/pgSQL `if` without brackets), found and corrected before any test ran. After the last build only one comment line of that migration was changed.

## For the merge

- **Types must be regenerated:** `social_sync_done` has a fifth argument, `p_note`. No new columns. The casts in `content/` are gone, since the types are there.
- `triggers/deliverables.test.sql` (P2-T04) changed in one place: its live post is taken back before its Studio item changes.
- Changed for others: posts inserted as scheduled by a signed-in person need an account; a published post is not changed by a job.

## Not done

- The whole database suite and the full web suite were not run here (as agreed: CI).
- YouTube leaves out all day figures when one of them is retired, not only that one.
- A Facebook Page without a name is found when the number in its address is the Page id. Whether Meta always shows that number there can only be seen on a real Page.
