# P4-T12 build report, round 1

The alert window: the web half of P1-T13 that was never built. Branch p4-t12, fast-forwarded to p1-foundation (7103a4c). Nothing committed. The browser spec has not been run: CI runs it.

## What was built

**Database** (`20261226220000_10_alert_window.sql`; no policy, column grant or guard changed)

- `alert_window(id)`: everything the window shows, in one call, as the caller. Null for hidden and missing alike. What the caller may do, the ladder, who was told and the record's name come from a definer step that first checks the caller sees the alert.
- `alert_window_act(...)`: `alert_act`, but only over the alert as the person saw it. If someone else acted, or it cleared itself, nothing is done and the answer is how it is now. This is more than the "read function" of the brief: without it two people overwrite each other.
- `alert_handover_people(id)`, `my_alerts()`, `alert_make_task(...)`.
- **A fault fixed on the way.** An alert on a client issue, a deliverable, a contract, an ad creative and others could be handed to nobody: the check only knew the remark record types. It now asks for any type (`alert_record` in `can_see_thread_record`, both functions changed in place).

**Web** (`web/src/components/alerts`)

- The window: severity in words, what is wrong and since when, the record with Go to for those who may open it, owner, who was told, who is next and when, history, other alerts on the record. Actions: I'm on it, Snooze (only times within the limit), Resolve (rules that need a person), Hand over, Create task, Comment (its own thread), end a snooze, change the note. It takes any record type; there is no list of modules.
- It opens from `?alert=` on every page, the bell (inside its window, with a back arrow), toasts, the Inbox, every alert badge, and the strips on Home, brands and ad accounts.
- Inbox: an Alerts tab (docs/03 §5 names it), also `/inbox?tab=alerts`.
- A task made from an alert links back to it.

**Links that led nowhere**

| Link | Now |
|---|---|
| `/settings/profile` | Small page: what the panel has about me, who changes it. A person may change none of it today (docs/04 §7) |
| `/settings/calendar` | Small page: nothing to connect, the company connects Google once; says whether it is |
| `/settings/access` | Small page: role, units headed, departments led, grants |
| `/people/me` | Goes to my own page; `?tab=policies` to where policies are acknowledged |
| `/tasks?view=blockers` | Goes to `/blockers` |
| `/admin/alert-rules` | Left to P4-T11 |

The paths stay as they are in the spec, so steps people already have work too. `src/internal-links.test.ts` reads every path in the source, the migrations and the Get started seed, and checks that a page exists. Its list of pages still to come: /admin/alert-rules, /admin/audit, /admin/people-roles, /admin/settings, /agency/content, /handover, /reports.

## Commands run and real output

```
kdb t412, fresh database: alerts/, schema/, threads/
kdb summary: files=40 tests=4097 failed_files=0
rls/, access/, notifications/, delivery/, triggers/handoffs*
kdb summary: files=55 tests=6552 failed_files=1
  not ok 52 rls/90_perf: md5 pin of can_see_thread_record (changed on purpose; pin updated)
kdb summary: files=1 tests=53 failed_files=0        (90_perf again)
ok alerts/12_alert_window.test.sql plan=47 ok=47    (final)

pnpm test (once)
 Test Files  1 failed | 175 passed (176)
      Tests  1 failed | 2642 passed (2643)
  theme-contrast.test.ts: timed out in 5000ms (it reads every source file; the PC was busy)
that file again, with alerts, links and tasks:  Test Files  8 passed (8)

pnpm typecheck, lint, format:check   clean
clientserver.py                      found 0
spec/spec.py                         no diff in generated files
```

- `12_alert_window` tries every action as all 14 roles on 10 alerts and compares it with what the window offers.
- Four mutants: two were caught at once, two showed gaps in the test, which are closed; all four are caught now.
- The fixture and cleanup SQL of the browser spec was run on the private database and leaves nothing behind.
- After the last fresh build only a comment of the migration changed.
- Not run: `kdb.sh all`, `pnpm build`, e2e.

## Choices to know about

`TODO(user question, 2026-12-26)`:

1. **Tasks from alerts.** Whoever may act on the alert and files tasks makes one. It goes to the alert's owner or to the maker, is due at the end of the second working day unless a time is picked, and there is one per alert. An alert about a person makes none, because more people read a task.
2. **My profile** is read only. May people change their own phone, location or shown name?

Others:

- Resolve shows only for rules marked manual_resolve. Today that is none, so nobody sees the button until the Founder or the Business Head marks a rule.
- A link with both `thread` and `alert` (the engine writes both for a late remark) used to open nothing. It opens the alert, whose Go to opens the remark.
- The Alerts tab also holds alerts of someone I cover.
- The alert window cannot be pinned; its comments can.
- An open alert is read again every minute, when the tab comes back and when something new arrives for the person. There is no live channel for alerts.

## Shared files touched

`threads/PopoverProvider` (new `visit()`, split out of `goTo`), `threads/Conversation` (back label), `threads/model.ts` (one case), `lib/deeplink.ts`, `notifications/` (provider, bell, Inbox), `layout/AppShell`, `home/parts` and `sections`, `tasks/_shared`, `tasks/[key]`, `tasks/page`, `brands/BrandHeader`, `agency/ads/[id]`, the badge loaders of billing, decisions and issues, docs/03, docs/09, `rls/90_perf` (one pin), `e2e/f14` (badge is a button; the link opens the window first).

## After the merge

- **Types must be regenerated** (five new functions). The code compiles without it.
- **P4-T04, P4-T05 and P4-T10** change `can_see_thread_record` too. The migrations fit together; the pin in `rls/90_perf` must then be `7b96d738f1ad6e2774ef577828663bd2`.
- Record badges that use `loadAlertBadges` need nothing. A strip of alerts uses `AlertLink` and gives its row `data-remark-anchor`.
- P4-T11, P3-T05, P3-T09 and the handover task take their page out of the list in `internal-links.test.ts`.

## Not done

- Some Get started links open the right page but not the exact view: `/?tour=1` (there is no tour), `/tasks?tab=templates`, `/kpis?tab=targets`, `/kpis?view=...`, `/people?view=my-team`, `/people?unit=agency`, `/brands?view=mine`, `/sales?view=mine` and `?view=routing`.
- A link that opens a page with a window of its own (`/people?setup_request=…&alert=…`) shows the alert over that window. Not tried in a browser.

# Round 2

Answer to `P4-T12-review.md` and to GitHub's run on b3654f8. On top of b3654f8, not committed. The migration was edited in place, as it is not merged.

## What changed

| Finding | Now |
|---|---|
| M-1 tasks showed restricted text | Only 11 written-out record types make a task (`alerts.task_types()`); any other type is closed and the window says why. A last look compares the readers of the task with those of the alert and refuses if anyone is extra. The task takes the department of whoever does it, not the alert's |
| M-2 Alerts tab | Lists what I was told about as escalated, at level 0 too. Tested with the daily cap and ROAS |
| M-3 link test | Reads doubled quotes. Pages still to come: /admin/alert-rules, /admin/audit, /admin/settings, /reports (none of them exists); the test fails when one appears. It also lists the paths that only a `[param]` page answers (four, all under /tech) |
| M-4 `q-threads-review` | Expects the plain message for `?alert=` and for `?thread=` with `?alert=`. The other specs with `?alert=` were read: only `n-alerts` and `f14` |
| GitHub: name of the Comment button | It is "Comment (2)" and its name starts with the same words. Every button of the window is now checked for this in a test. The Inbox tab, strips and /settings pages were read: no other name differs from its text |
| L-1 | Whoever gets an alert is checked the same way, also when they cover for the one who gives it |
| L-2 | Who covers for whom: only for those two, HR, the Founder and the Business Head |
| L-3 | No task for someone who left; it goes to the maker |
| L-4 | Tested |
| L-5 | A link to a client issue outlines the issue. When a link names an item (`?issue=`, `?line=`), the strip at the top is left alone |
| L-6 | HR may open the person |
| L-7 | Task text is kept like the other forms, so closing loses nothing. The browser asks before the page is left or reloaded with something unsent |
| L-8 | "The task is made" is said even if the read after it fails, and no second one is offered |
| L-9 | Left: the remark window stays open on Back in the same way |
| L-10 | A failed read says so and gives the time of what is shown |
| L-11 | The scrolling part is a named region that takes the focus |
| L-12 | A late handoff links to `/handoffs/<id>`. The same fault for a blocker on no task: `/blockers/<id>`. Open alerts get it at the next run |

## Numbers

```
kdb t412, fresh database, 121 migrations
alerts/ threads/ access/ delivery/ schema/ triggers/handoffs* rls/00-03,20,22,24,90,qa_p1t04b_probes
kdb summary: files=62 tests=5174 failed_files=1
  not ok 8 rls/qa_p1t04b_probes (candidates.consent_on): not from this task, see below
12_alert_window plan=56 ok=56    13_alert_tasks (new) plan=15 ok=15    09_ads_rules plan=68 ok=68

mutants: 4 of 4 caught
  last look at the readers removed, open instead of closed list, cover named to everyone, cover without the record

web, components, lib, settings, tasks, inbox, brands, agency and the three source checks
 Test Files  109 passed (109)
      Tests  1569 passed (1569)
typecheck, lint, format:check clean; clientserver.py 0; clientconst.py 0
```

`13_alert_tasks` makes a task for every open type, three owners and five makers, and compares who of the 14 people reads the task and the alert. The closed types are taken from the content check itself, so a new one is tried without anyone adding it.

## For the coordinator

- **Types:** need not be regenerated. No signature of a public function changed.
- **`rls/qa_p1t04b_probes` test 8 depends on the time of day.** It takes the database's `current_date` (UTC) plus one as "a day in the future"; between 18:30 and 24:00 UTC that is today in India, so the hiring rule accepts it. It came with P4-T07 and will also fail on GitHub in those hours. I left it alone.
- The pin of `can_see_thread_record` did not change in this round.
- `decision_overdue` links to the list of decisions, not to the decision. Not in the review, left as it is.

## Not done

- L-9, as agreed.
- The browser specs were changed and read again against the pages, not run. The alert over a page with a window of its own is still untried.
- In a rare case the window offers a task that is then refused in plain words: when the manager of whoever makes it cannot read the alert.
