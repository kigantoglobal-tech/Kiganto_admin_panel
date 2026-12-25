# P2-T08 build report: Calendar

Builder: database, edge function and web. Worktree `admin_panel-p2-t08`, branch p2-t08, from p1-foundation e33f5a5. Not committed. pgTAP ran on the private `kdb-p2t08` (removed at the end); the shared stack was not used. No `.env*` file was read. No Google or other outside call was made. Fixtures are fictional.

## 1. What was built

| Scope | Where |
|---|---|
| Columns `meetings.conflict_reason`, `gcal_synced_at`, `gcal_error`; `meeting_participants.removed_at`; table `calendar_busy` (times only) | `spec/spec.py`, `20261225080000_27_calendar.sql` |
| Conflicts shown before saving | `public.meeting_conflicts()`, `public.save_meeting()`: with a clash and no reason nothing is saved and the clashes come back; with a reason it is saved and the reason kept |
| Privacy of the check | another meeting's id and title only if the caller passes `can_see_meeting`; otherwise a busy time. A Google busy time never has a title, for anyone |
| Change, answer, cancel | `save_meeting` (organiser only, by RLS), `meeting_respond` (own answer only), status `cancelled` (final; nothing is deleted) |
| Alert `meeting_conflict` | `20261225081000_09_alert_rules_calendar.sql`, in the 15-minute run |
| Sync | `supabase/functions/sync-calendar`, `_shared/gcal.ts`, cron every 15 minutes (`20261225082000_14d_calendar_cron.sql`); once connected, saving a meeting also asks for a run at once |
| Pages | `/calendar` (week; views by role), `/calendar/new`, `/calendar/[id]` |

Without credentials the function calls nothing, meetings save as normal, and the pages say "Google Calendar is not connected" and "No Meet link". `meet_url` is only ever written from Google's answer.

## 2. Decisions taken

1. **Q-20 default A** (domain-wide delegation), marked `TODO(Q-20)` in `gcal.ts` and the migration. Option B changes only how the token is obtained.
2. **Busy times are read by the 15-minute sync**, not by a live free/busy call while saving. A clash made in Google in the last 15 minutes can be missed at save time; the alert catches it afterwards. docs/08 says so.
3. **`calendar_busy` is not audited** (private appointments would be copied into a seven-year log). It is readable only by its own person.
4. **Alert recipients:** the person and each organiser get their own alert, on a meeting they can see; the text names the person and the time only. The Head of Sales gets one for client calls still clashing after 1 working day (the spec gives no time). This is a hit of the rule, not a ladder step, because a ladder step cannot be limited to client calls.
5. **"On create or change"** in the spec is met by the check before saving; the alert itself comes with the next 15-minute run.
6. **The agenda is not sent to Google when a guest from outside is invited.**
7. **The Shoots and Interviews views only filter** what a person may already read. Access was not widened, so a Studio employee sees only the shoots they are on.
8. **People are told** (`meeting_invite`) when added, and when a meeting moves or is cancelled.

## 3. Limits

- The Google answers in the tests are **written from the shapes in Google's API reference, not recorded**: there is no connected account to record from. They need checking against a real answer when Google is connected.
- `events.watch` push channels are not built.
- An answer given in the panel reaches Google only with the next change to the meeting.
- If two sync runs overlap, the same event may be sent twice (never made twice); guests could get a second email.
- The function files were type-checked with `tsc` and tested under the Node shim; Deno runs in CI only.
- `web/e2e/f16-calendar.spec.ts` is written, typechecked and linted, **not run**.

## 4. For the coordinator

- **Regenerate `web/src/types/database.ts`** (new table, columns and RPCs). The web code compiles without it.
- **Merge hazard:** `20261225082000` redefines whole `private.call_edge_function` and `private.schedule_kiganto_jobs`. Another branch that adds a job or function redefines the same two; the last one to sort must carry every branch's lines. `20261225080000` does the same to `audit.excluded_tables()`.
- **LOG.md:** the audit exclusion of `calendar_busy` belongs in the decision list there.
- **Shared files touched:** `spec/spec.py` and its generated files, `supabase/config.jsonc`, `.github/workflows/ci.yml`, `docs/08-integrations.md`, `web/src/app/(app)/tasks/_shared/alert-badges.ts` (one type).
- **Pinned tests updated:** `alerts/01`, `alerts/07`, `alerts/qa_p1t13`, `delivery/01`, `delivery/qa_p1t12`, `rls/03`, `rls/qa_p1t04b`, `triggers/audit`, `triggers/audit_hardening`, `triggers/qa_p1t05`. Each is a count or list that the new table, columns, rule or job changes. Two are more than a count: `alerts/01` now allows an empty ladder for `meeting_conflict` only (decision 4), and in `rls/qa_p1t04b` the organiser's `ends_at` and `status` probes went from `+` to `C`, because an end before the start and an unknown status are now refused.

## 5. Setting up Google Calendar later (docs/08)

1. Google Cloud: enable the Google Calendar API, create a service account and one JSON key.
2. Workspace super admin: Domain-wide delegation for its client ID, scope `https://www.googleapis.com/auth/calendar.events` only.
3. Supabase function secrets: `GOOGLE_CALENDAR_SA_EMAIL`, `GOOGLE_CALENDAR_SA_KEY`, `LIVE_CALLS=1` (this also turns on email and push where their secrets are set), then delete the key file.
4. `CRON_SECRET` and the two Vault secrets, as docs/11 steps 6 and 7.

## 6. Gates

```
pgTAP, fresh kdb up then all, final files:
ok alerts/09_meeting_conflict.test.sql plan=17 ok=17 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
ok calendar/01_meetings.test.sql plan=47 ok=47 not_ok=0 errors=0
ok calendar/02_sync.test.sql plan=30 ok=30 not_ok=0 errors=0
kdb summary: files=109 tests=11669 failed_files=1

spec.py:
ok: 114 tables, 1601 columns, 74 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2530 schema tests
(re-run: git diff unchanged)

functions (Node shim): _shared gcal+gmail: 20 passed, 0 failed (20 tests)
functions (Node shim): sync-calendar: 7 passed, 0 failed (7 tests)
tsc on the function files: exit 0

web, final files:
build exit 0
tsc exit 0
lint exit 0
format exit 0
vitest, whole suite:
 Test Files  93 passed (93)
      Tests  1296 passed (1296)
vitest, calendar + nav, after the last edit (Date.now moved to a helper for lint):
 Test Files  4 passed (4)
      Tests  82 passed (82)
```

The one failing pgTAP test, `auth/session_check` #10, is the known gap of the kdb stand-in; CI runs it on the real stack. The first full run also failed in six pinned files; those pins were updated (section 4) and the whole suite was run again.

Mutants (4, all killed): the conflict check gives titles to everyone (3 tests fail); a clash without a reason is saved (3); a sync report ignores that the meeting changed meanwhile (1); the web action sends a reason for clashes the person was not shown (1).

`git status --short`:
```
 M .github/workflows/ci.yml
 M docs/05-data-model.generated.md
 M docs/06-role-data-sheets-and-kpis.generated.md
 M docs/08-integrations.md
 M spec/schema.json
 M spec/schema.sql
 M spec/spec.py
 M supabase/config.jsonc
 M supabase/tests/alerts/01_engine_shape.test.sql
 M supabase/tests/alerts/07_rule_values.test.sql
 M supabase/tests/alerts/qa_p1t13_probes.test.sql
 M supabase/tests/delivery/01_cron.test.sql
 M supabase/tests/delivery/qa_p1t12_probes.test.sql
 M supabase/tests/rls/03_policy_shape_t04.test.sql
 M supabase/tests/rls/qa_p1t04b_probes.test.sql
 M supabase/tests/schema/00_spec_columns.test.sql
 M supabase/tests/triggers/audit.test.sql
 M supabase/tests/triggers/audit_hardening.test.sql
 M supabase/tests/triggers/qa_p1t05_probes.test.sql
 M web/src/app/(app)/tasks/_shared/alert-badges.ts
?? orchestration/reports/P2-T08-build.md
?? supabase/functions/_shared/gcal.test.ts
?? supabase/functions/_shared/gcal.ts
?? supabase/functions/sync-calendar/
?? supabase/migrations/20261225080000_27_calendar.sql
?? supabase/migrations/20261225081000_09_alert_rules_calendar.sql
?? supabase/migrations/20261225082000_14d_calendar_cron.sql
?? supabase/tests/alerts/09_meeting_conflict.test.sql
?? supabase/tests/calendar/
?? web/e2e/f16-calendar.spec.ts
?? web/src/app/(app)/calendar/
```
