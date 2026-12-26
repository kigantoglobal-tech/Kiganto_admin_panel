# P4-T12 review: the alert window (security and QA, one combined review)

Reviewed: commit `16b7a7f` on the merged head `545dfef` (branch p4-t12, main branch merged in, working tree clean). Private database `t412r`, removed afterwards. Nothing in the worktree was changed except this report.

**Verdict: FAIL.** Nobody can read or act on an alert that is not theirs, and hidden and missing give the same answer. But "Create task" hands billing, contract and joiner text to people who may not see it (M-1), the Alerts tab leaves out alerts that were escalated to the Digital Marketing Head (M-2), and two test files are red on the merged head (M-3, M-4).

File names below: *migration* = `supabase/migrations/20261226220000_10_alert_window.sql`.

## Security

### M-1 (Medium, wrong access). A task from an alert shows restricted text to people who cannot see the alert or its record

Migration :155, :347, :370 refuse a task only for `alerts.record_is_restricted` (person, leave, HR request, review, cost). The reason given at :329 ("alert text ... holds nothing of the record, so the task's readers learn nothing from it") is not true for the rules that exist.

Steps, with the real rules:

1. `invoice_unpaid` raises "Invoice unpaid / Part of it is still unpaid. It was due Wed 16 Dec. Follow up with the client." for the Account Manager. The brand's Team Lead and employee do not see the alert, and `can_see_record` on the invoice is false for them (docs/04 §3: Invoices, no access for TL and Emp).
2. The Account Manager clicks Create task and leaves the form as it is filled in.
3. The Team Lead and the employee read title and text in `tasks`, because the task carries the brand.

The same with `joiner_setup_stale`: the Business Head's task "Joiner sheet waiting for approval: Zoya Newperson / Joins Sat 26 Dec" is read by the department's Team Lead and the Digital Marketing Head. The sheet and its alert are for HR, the Business Head and the Founder.

Measured for 26 record types and three makers (who reads the task but not the alert):

| Record | Extra readers |
|---|---|
| invoice, contract | Team Lead, employee of the brand |
| opportunity, decision, meeting | Account Manager (when not the maker), Team Lead, employee of the brand |
| joiner_setup | Digital Marketing Head, Team Lead |
| handoff | Account Manager |
| the other types | none |

The window does not say who will read the task.

Fix: make a task only when the task's readers can read the record, or make it without the alert's brand, department and text. The simple way is a list of allowed record types (the brand-work types) instead of a list of refused ones, so a new type starts closed. Add a test that compares the readers of both for each type a rule uses.

### L-1 (Low, there before this task). A person covering someone can hand an alert to them although they cannot open its record

`alerts.check_handover` (changed at migration :46) returns early when the new owner is outside the caller's line and says the policy will refuse. The policy's delegate branch (`alerts_update`) lets it pass. Steps: the Account Manager gives the employee cover for alerts; the employee calls `alert_window_act(..., 'hand_over', ..., <Account Manager>)` on their own alert about a leave request: `done: true`. The Account Manager now reads the alert; `can_see_record` is false. Also for access_request, handoff, hr_request, and the other way round for contract and invoice. The window's own list does not offer it, so it needs a direct call. Fix: run the login and record checks whenever the owner changes.

### L-2 (Low). "Told" names who covers whom to people who may not know

Migration :197 returns `covers` to every reader of the alert. Finance and Sales Ops read "Harish T., for Jai T." on a brand alert; both read 0 rows of `delegations` (its readers are the line, HR, Founder, Business Head). Fix: give `covers` only to who may read the delegation.

### L-3 (Low). A task is offered to, and by default given to, a person who left

Migration :163 does not check access. An alert owned by an exited person: `task_for` lists them first, and the task made with the defaults goes to them. Fix: `auth_hooks.person_has_access(p.id)` in :163, and the maker as the default when the owner has left.

### L-4 (Low). One gap in the test

Mutant 4 (below) survives: nothing tests that someone who covers for the owner but cannot open the record is refused a task. `alert_task_open` relies on that condition alone.

### What was tried and held

- **All rights, all record types.** 160 alerts on 32 record rows (30 record types; remarks on a task and on a person; a connection with and without a record), 5 owners, levels 0 to 3, open / snoozed / acknowledged, some handed over, 6 delegations (one expired, one for approvals only, one to the Portal Admin), 14 roles: 20,160 comparisons of "offered" with "what the database then does". Result: I'm on it, Snooze, End, Note, Resolve, Comment and Create task agree everywhere; the hand-over list differs only by L-1 (6 pairs).
- **Reading.** The window opens exactly for who passes `alerts_select` (2,240 pairs, 0 differences). No record name and no text of a hidden record in any answer (marked records, whole answer searched). A record's name is given without `can_see_record` only for a person, as in the directory.
- **Same answer.** Hidden, missing and null ids give the same answer in all five functions, in the private steps and in `can_see_thread_record('alert_record' / 'alert_row')`.
- **Somebody else's alert.** Refused with "You cannot act on this alert", also when it can be read.
- **Hand-over.** Never to someone who left, whose last day has passed or who has no login. Never outside the reach (L-1 apart). To oneself only by a manager who can open the record. The change opens client issues, deliverables, contracts, creatives, SEO, social and others only to people who pass `can_see_record` for that record.
- **Snooze.** Past, null, minus infinity, infinity, 25 hours, 24 hours and one second: refused. Renewing gives no extra time. Someone outside the line cannot end it; the Team Lead can.
- **Seen value.** Null, empty, invented, other hash: `done: false`, nothing written.
- **Two sessions at the same moment.** Second action: `done: false` with the new state. Two tasks: one is made, the second caller gets the same one. The engine waits for someone who is snoozing, then clears the alert; an action over the old state is then `done: false`.
- **Pseudo type.** A remark cannot be started on `alert_record` or `alert_row`.
- **anon:** permission denied on all five. **People who left:** null, 0 rows, refused.
- **Tasks as a way in.** An employee cannot assign to others; the Founder gets none; `tasks_insert` runs as the caller. An API caller may name any assignee they could name on a normal task: no new right.
- **Security definer functions.** `search_path` set, no grant to anon, claims restored after asking for others.
- **`can_see_thread_record`.** Differs from before only by the one new branch. The new pin fits; no pin was weakened.
- **`?alert=`.** Not a uuid, given twice, 100,000 characters, `javascript:`, `%00`: opens nothing, asks nothing. A foreign id: the plain message.

## QA

### M-2 (Medium, wrong data). The Alerts tab leaves out alerts escalated to the Digital Marketing Head

Migration :258 asks for `escalation_level > 0` before it looks at the notification. `ad_spend_cap` at 100% and `roas_below_floor` after two days have no ladder: `alerts.tell_ads_head` tells the Digital Marketing Head with `alert_escalated` at level 0. Steps: raise "Daily cap reached: Meta"; the Digital Marketing Head gets the `alert_escalated` notification and can open the window; `my_alerts()` does not list it. With nothing else open the tab says "No open alerts". docs/03 §5: "Everything I own or that was escalated to me". Fix: the level belongs only to the `can_see_alert_reached` half of the condition. Add a test with one of these alerts.

### M-3 (Medium, gate). `internal-links.test.ts` fails on the merged head

`/tech/projects/`, `/agency/influencers/campaigns/`, `/tech/defects/` in `20261226090500_32_handover.sql` (lines 137, 172, 193) are parts of SQL kept in a string: `'''/tech/projects/'' || r.code'`. The search at `web/src/internal-links.test.ts:94` does not know doubled quotes and takes them for whole links. The pages exist; the test is wrong. Fix: `''` before the `||` counts as the closing quote.

In the same file: `ELSEWHERE` (:12) still names `/handover`, `/agency/content` and `/admin/people-roles`, which exist now, so a dead link below them passes (tried: `/handover/dead`, `/agency/content/dead/dead`). Take them out, and let the test fail when a listed page exists.

Does it find a dead link? Yes for `/settings/profil`, `/brands/x/y`, `/hiring/candidate/1`. No for a wrong last part beside a `[param]` page: `/people/mee`, `/tasks/blockers`, `/tech/project/1`. The test should list the few plain paths that match only a `[param]`.

### M-4 (Medium, gate). `e2e/q-threads-review.spec.ts` still says that `?alert=` opens nothing

Line 566 (`?thread=X&alert=X`) and lines 584 to 588 (`/brands?alert=<id>`) expect no dialog. Both now open "No access to this alert", as intended. The browser run in CI will fail. Found by reading; not run. Fix: expect the plain message there.

### Low

| # | Where | What happens | Fix |
|---|---|---|---|
| L-5 | `alerts/model.ts:135`, `Issues.tsx:201` | A link to a client issue (`/brands/<id>?issue=…&alert=…`) no longer ends at the issue. The issue's row is marked `brand…client_issue:<id>`, the window looks for `client_issue|<id>`, finds the alert strip at the top and scrolls there. Shown in a web test (strip outlined, issue not). `e2e/f14` line 283 (`toBeInViewport`) may fail because of it. Deliverables (`?line=`) are marked the same way | Do not outline when the link names its own item (issue, line), or add the brand anchor to the targets |
| L-6 | migration :121 | HR opens an alert about a person and reads "The page it is about is not shared with you", though HR may open the person | `v_line or can_see_record(...)` |
| L-7 | `AlertForms.tsx:433` | Escape, Cancel or opening another alert loses the text typed in Create task. The three word forms keep theirs (G-15) | Keep it as they do |
| L-8 | `AlertForms.tsx:155` | The task is made, but if the read after it fails the form says "This alert could not be loaded". A second click then says "Someone had already made a task" | Tell the two apart |
| L-9 | `AlertsProvider.tsx:110` | Back from a page opened with `?alert=` leaves the window open over the previous page (shown in a web test; the remark window does the same) | Close it when the address no longer names it |
| L-10 | `AlertView.tsx:103` | A failed minute-by-minute read says nothing; the alert stays as it was | Say how old it is |
| L-11 | `AlertView.tsx:332` | The scrolling part has no focusable element for someone who only reads and has no task or other alert. The e2e run of axe always has the task link, so it does not see this | `role="region"`, a name and `tabIndex={0}` |
| L-12 | `09_alert_rules_work.sql:282` (older) | "Go to handoff" opens `/tasks`; the handoff is on `/handoffs/<id>` | New link path in a later migration |

### What was checked and is right

- **Against the engine.** The time under "Told next" was compared with `alerts.run` one minute before and one minute after, for open and acknowledged alerts of two owners: right. A snoozed alert whose severity rises to high opens and escalates earlier, as docs/03 says. One open episode per key after every action. A rule switched off during a snooze: cleared, no action left, the history says why.
- **Task due time.** Second working day, 18:30 IST; weekend skipped.
- **Badges.** All four badge loaders give the alert id, so every badge opens the window, also on the merged content pages. No button sits inside a link.
- **Web, by reading and tests.** Old forms (the version is the one from opening the form), double click sends once, text stays after a refusal, focus on the message, Escape first closes the form, one window for bell, toast, Inbox and link. Empty, loading, error and no-access states exist. Severity and state are in words.
- **`requireMe()`** on all four new pages. `/settings/*` and `/people/me` show only the person's own data.
- **e2e `n-alerts`** read line by line against pages and seeds; its fixtures were replayed on the private database (title, High, task name, rights of worker and lead as the spec expects). No fault found. The change in `e2e/f14` fits the new behaviour (L-5 is the risk).

## Numbers

```
kdb t412r, head 545dfef, 121 migrations
alerts/* threads/* rls/01,02,03_t04,90_perf schema/00_spec_columns
kdb summary: files=42 tests=4243 failed_files=0      (12_alert_window plan=47 ok=47)

mutants on alerts/12_alert_window: 3 of 4 caught
  1 seen value not compared             caught (27, 28, 29, 33)
  2 hand-over record check always true  caught (37 to 40)
  3 record name without the right       caught (11)
  4 cover without can_see_record        NOT caught (L-4)

web, related files: Test Files 1 failed | 45 passed (46); Tests 1 failed | 467 passed (468)
  failed: internal-links.test.ts (M-3)
typecheck clean; eslint and prettier clean on the new files
clientconst.py 0; clientserver.py 0; linkscan.py 13, none a fault in the new pages (class kept in a constant)
```

## Not checked

- `kdb.sh all`, `pnpm build`, the browser tests, the whole web suite (GitHub runs them).
- 375 px, contrast and a screen reader in a real browser.
- The alert over a page that opens a window of its own (`/people?setup_request=…&alert=…`), which the builder also did not try.
- Load: `alert_window` took about 65 ms and the hand-over list 46 ms with 17 people; not measured with many alerts.

FAIL
