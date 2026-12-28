# P5-LIVE build: alerts at once, live pages, latest changes (Q-49)

Branch p5-live, from p5-design, 28 Dec 2026. Nothing committed, nothing remote, no `.env*`, no live API. e2e written, not run.

## How it works

| Step | What | Where |
|---|---|---|
| 1 | A statement trigger notes the **name** of a changed table, once in a transaction. A failure is a warning, never a refused write | `private.live_mark`, table `private.live_marks` |
| 2 | One job, every 5 seconds, runs the alert rules that read those tables, each through `alerts.run`. The three regular runs stay | `private.live_tick`, `alerts.rule_tables` |
| 3 | The same run sends an empty hint on `live:<page>` | `private.live_pages`, `live_topic_select` |
| 4 | It calls `dispatch` for a new message of high or critical priority, or a new alert, at most every 10 seconds | same |
| 5 | An open page of that kind reads itself again | `web/src/components/live`, part of `AppShell` |

pg_cron takes 1 to 59 seconds on hosted Supabase (Cron quickstart, read 28 Dec 2026).

## Decisions taken

1. **New rule `client_issue_raised`** (spec, 47 rules). The brief's example had no alert: `client_issue_sla` speaks only when the answer is late, two working hours after at best. The new one tells whoever answers, the Business Head and the Founder at once, as serious as the issue and at least medium. When the answer is late the other takes its place, without a message. Old issues from a list (raised over 3 days ago, already late) get the late alert only. **For the user:** every issue does this, also a low one; the rule can be switched off or changed under Alert rules.
2. **Rules run whole, not for one record.** An alert closes because its record is no longer in the answer, which part of a rule cannot say.
3. **Hints by kind of page, not by person.** Finding who may read 2,000 changed rows would cost more than the write. A role hears only of the pages in its menu. The hint is empty, so a listener learns that something of that kind changed, not what, who, or whether they may read it. Left out because the time alone would say something: requests to HR, reviews, scores, private details, costs, remarks. What waits for the Founder alone comes on their own channel, which refreshes their Overview.
4. **No storm.** 2,000 writes are one mark. A rule that takes over half a second rests 20 times as long, and a slow one runs by itself. After a file of more than 50 rows the rules wait 30 seconds, 10 minutes at most.
5. **A page is not read again** while a form of it holds unsaved text or a window or menu is open: some forms fill themselves again when their record changes. The line says "changes show when you are done".
6. `alerts.last_seen_at` moves every 10 minutes, not at every run.
7. The history of background jobs is cleared at 04:20 (2 days of good runs, 14 of others). It grows by 17,000 rows a day now, and Supabase never clears it. **G-17: a delete outside business tables, to be recorded in LOG.md.**
8. People, Hiring, Inbox and Admin have no live line.

## Measured

Private database with `supabase/perf/93_volume.sql`, the real pg_cron and pg_net, 8 critical client issues written one after the other:

```
write to alert visible, seconds:        1.8 3.8 2.4 1.1 4.9 3.4 2.2 1.3
message for the Founder's bell:         8 of 8, in the same transaction as the alert, with its Realtime hint
write to the next call of dispatch:     1.8 8.8 2.4 6.2 4.9 8.4 2.2 5.7
```

- So: alert and bell row within 5 seconds, the push asked for within 10. **Not measured:** the way from Realtime to a browser and from the push service to a phone; that needs the hosted project. The addresses in this test lead nowhere on purpose.
- Two earlier tries took up to 9.8 s, because the rest of a rule was too long; hence the half second in decision 4.
- 2,000 tasks in one statement: 690 ms with the mark, 604 and 635 ms without; the first run, on a cold cache, 1,201 ms.
- Rules on the seed: 2 to 25 ms. On the volume the slowest: `qc_skipped` 10.9 s (20,241 open alerts, made up), `deliverables_behind` 10.4 s (714), `access_request_pending` 5.5 s. While such a rule runs, about once in 4 minutes at most, other alerts wait for it.
- The very first full run on that volume raised 25,770 alerts in 7 min 23 s. So do the first big load of real data before the jobs are on, or expect a slow first run.

## Cost

Realtime: a hint is one message, plus one for each page that gets it. Pro includes 5 million a month, then US$2.50 per million (Supabase docs, read 28 Dec 2026). A visible page gets at most one in 15 seconds (overview of the heads 5), half as many after 1,500 in a day; a tab hidden for a minute gets none.

| | Estimate, a day | a month (22 days) | The most possible, a month |
|---|---|---|---|
| 50 people | 18,000 | 0.4 million | 2.1 million |
| 200 people | 72,000 | 1.6 million | 8.6 million, US$10 more |

Estimate: 2.5 hours of visible panel a day for each person, a change in 6 of 10 intervals, before the bell's own messages. The most: every page in front of somebody for 10 hours, changes without a pause. `private.live_sent` counts the hints of the day.
Edge functions: at most 8,640 more calls of dispatch a day, 0.26 million a month of 2 million included. Web host: each hint loads each open page once more; on Netlify's free staging plan that uses credits.

## Tests

- Every pgTAP file on a fresh `up` (192 migrations), in 2 parts at the same time: 216 files, 19,512 tests. Failed: `auth/session_check` #10 (known gap); two deadlocks between the parts (`rls/qa_p1t04b_probes`, `alerts/09_onboarding_rule`), alone 36 of 36 and 22 of 22; two pins of mine, corrected: `rls/22_collab` (47 rules, then 53 of 53) and `imports/brand_uploads` (the new trigger).
- Then on another fresh `up`: `imports/brand_uploads` 44 of 44, `alerts/01_engine_shape` 27 of 27, `look/02_latest_changes` 21 of 21. After the big run only tests changed, no migration.
- New: `alerts/15_live` 55, `alerts/16_client_issue_raised` 26, `look/02_latest_changes` 21. `15_live` reads the text of every rule and fails when a table is missing in the list.
- Mutants:

```
1 every role may listen to every page        not ok 40, 41, 43, 44
2 a table missing in alerts.rule_tables      not ok 2
3 the new alert does not make way            not ok 12, 14
4 latest_changes without its role check      not caught: can_read_audit_content refuses the same people
4b the same, without that second guard too    not ok 15
```

- Web: typecheck 0, lint 0 errors (6 warnings in files I did not touch), prettier clean. Full `vitest run --maxWorkers=1`: 4,212 passed, 1 failed of 4,213: `src/lib/enums.test.ts`, because the enum `pitch_outcome` is in the spec of p5-design but not in the generated types yet. Not from this branch; it goes with the next `supabase gen types`. No build was run.
- `node --test scripts/`: 102 of 103 passed, 1 skipped. `python spec/spec.py`: no diff.
- e2e: `web/e2e/live.spec.ts`: a second person's issue shows on an open page without a reload, its alert is there within 15 s, typed text stays, the alert closes on the answer. It schedules the job itself, because a local database has none. Written, linted, not run.

## For the coordinator

- Place `<LatestChanges now={now} />` (`web/src/components/live/LatestChanges.tsx`) in a `<Slot>` on the Overview of the Founder and the Business Head. It is not on any page yet.
- Regenerate the types: `latest_changes` is called with a cast until then.
- The two jobs start with the deploy (`private.schedule_live_jobs`).
- p5-sheets: rows written through `import_rows` start alerts at once up to 50 rows a run; more, and they wait 30 seconds. If it writes another way there is no wait. A new alert rule needs its lines in `alerts.rule_tables`.
- Files outside my own: `AppShell.tsx` (the line, and `relative` on `main`), `app-layout.test.tsx`, `alert-rules/_lib/rules.ts`, docs 02, 03, 04, 07, 09, runbook, training (founder, business_head, account_manager), pins in `alerts/01`, `alerts/07`, `alerts/qa_p1t13_probes`, `rls/22`, `imports/brand_uploads`.

## Left or uncertain

- A hint sent in the second between loading a page and joining its channel is missed until the next change.
- Safari does not hold the scroll place when something is added above it; Chrome does.
- If the job stands still, a page says "Live" but shows changes only when it is loaded again (runbook: `private.live_state`).
