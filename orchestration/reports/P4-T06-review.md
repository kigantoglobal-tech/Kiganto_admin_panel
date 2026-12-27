# P4-T06 combined security and QA review, round 1

Branch p4-t06 at db58c33, `git diff p1-foundation...HEAD` (39 files). Reviewer did not build it and changed nothing except this file.

**Result: PASS by the rule given (no High, no Medium that gives wrong access or wrong data), but do not merge yet.** Q-1 makes both tests of the F21 browser spec fail in CI, so the acceptance criterion "F21 e2e" is not met until it is fixed. It is a two-line fix.

| Severity | Count | Ids |
|---|---|---|
| High | 0 | |
| Medium | 1 | Q-1 |
| Low | 14 | S-1 to S-6, Q-2 to Q-9 |

Paths: `28_people` = `supabase/migrations/20261226060000_28_people.sql`; `documents` = `supabase/migrations/20261226061000_09_alert_rules_documents.sql`; `people/` = `web/src/app/(app)/people/`.

## Security

### What was probed, as each of the 14 seeded roles

| Area | Result |
|---|---|
| Private details | Values are returned to HR only, through `person_private` and `people_private_public`. Direct column reads and filters on a hidden column: 42501 for everyone. Insert and update: HR only. The private helpers cannot be called by anyone signed in. No function here can be run by `anon` |
| Stand-in for HR, HR whose last day has passed | Refused |
| Audit log | Seen masked for the Founder: the four private values and the HR request text. The leave reason is on the masked list pinned in `triggers/audit` (read, not seen in a probe). The Portal Admin reads no row about private details. `documents_complete` is not masked (S-1) |
| Errors | No value is repeated, by the database or the page |
| Leave: kind and reason | Read by the person, their line, HR, the Founder, the Business Head. Nobody else |
| Who decides leave | HR and the line, never one's own. The Founder decides only for direct reports (here the Business Head). The Founder's own leave: HR only. HR's own: the Business Head. No self-approval on insert or update; `person_id` cannot be changed |
| By cover or by changing managers | A Team Lead's stand-in neither reads nor decides. A person cannot change their own manager; HR cannot change its own |
| After the decision | Days, kind, reason and status are fixed, for HR too; only cancelling is left |
| HR requests | Text: the person and HR. The Founder and the Business Head see the row without the text. Only HR answers, never its own. A typed `due_at` or `created_at` is not kept, and `due_at` and `resolved_at` cannot be moved later |
| Policies | HR cannot acknowledge for someone, on insert or update |
| Remarks | `can_see_record`: person = HR; leave = its readers; HR request = the person and HR |
| "Away" | Name and days, never the kind or reason. Someone who has left is not named |
| Definer functions | All set `search_path`; the ones open to signed-in people check the role or the caller |
| Forged form | `savePerson` takes no role, leaving date or "exited"; `askLeave` ignores a typed person. Read and unit-tested |
| Salary, bank, PAN, Aadhaar | No such field in the spec, the forms or the functions |

### Findings

**S-1 Low, for decision. The Founder can read "documents complete".** `20261222143629_03_rls_org.sql:166` (P1-T03), documented in docs/04 §1, §3 and §5.
It is one yes/no, not a private value, and P4-T06 did not add it. It does not match a strict reading of "not the Founder". Closing the policy alone would hide little. The same fact also reaches:
- the Founder and the Business Head through the new alert;
- the joiner, their line, the Founder and the Business Head through the checklist item "Joining documents received", which now ticks itself (`28_people:306-313`);
- the Founder through the audit log.

Judgement: acceptable, it does not block. Smallest fix, tried in a rolled-back transaction: `alter policy people_private_select on public.people_private using ((select public.my_role()) = 'hr');`. After it the table and the view give the Founder nothing; the audit log still does, until `documents_complete` is added to `audit.secret_columns()`. Then update docs/04, spec and the pins in `rls/10_org`.

**S-2 Low. The text of an HR request can be changed after HR has started.** `28_people:148-155`.
Steps: HR sets it to In progress. The person's text change is refused (correct). The person sets the status back to `open` (1 row), then changes the text (1 row). Needs a direct call; the page does not offer it.
Fix: in `guard_hr_requests`, refuse a move from `in_progress` to `open`.

**S-3 Low. Some Aadhaar numbers pass, and some phone numbers are refused.** `28_people:51-52`.
Accepted in a leave reason: `2345.6789.0123` and `2345  6789  0123` (two spaces). Refused as a card number: `0091 98765 43210`.
Fix: allow any one to three separators, as `has_account_number` does, and let a leading `00` count as `+`.

**S-4 Low, for decision. Everyone can see who is on notice.** `people/_components/PeopleParts.tsx:184` and the status chip.
The directory now shows "Notice" and "On leave" to all 14 roles and offers them as a filter. By direct access any employee can also read `exit_on`, `probation_ends_on` and `employee_code`, which the profile hides from colleagues. The rows were already readable (P1-T04, docs/04 "People directory: R"); the page makes them visible.
Smallest fix: show and filter these two statuses for HR, the Founder and the Business Head only.

**S-5 Low. "Away" reaches back without limit.** `28_people`, `team_away`.
It gives exact first and last days, 63 days at a time, for any past period, so a colleague can collect someone's history of absences by calling it. Also docs/04 §6 says "the line above and below", but only the direct manager above is shown (the employee does not see the Digital Marketing Head).
Fix: refuse a start more than about a month back; correct the sentence in docs/04.

**S-6 Low. HR ticks its own "documents complete".** `save_person_private` works on HR's own row, while HR's own record is otherwise closed to them.
Fix, if wanted: another HR person or nobody.

## QA

### Findings

**Q-1 Medium, fix before merge. Both tests of `web/e2e/f21-people.spec.ts` will fail in CI.** `people/_components/PeopleForms.tsx:150` and `:272`; spec lines 304, 358, 363, 389.
The buttons put the rest of their name in a separate screen-reader span: `Approve<span class="sr-only">, E2E66 employee…</span>`. `sr-only` is absolutely positioned, so the browser treats it as a block and Playwright adds a space: the name is "Approve , E2E66 employee". The spec looks for "Approve, E2E66 employee".
Checked with the repository's Playwright 1.66.1 on a static snippet with the same markup and styles (not the app, not an e2e run):

```
"Approve, E2E66 employee" 0
"Approve , E2E66 employee" 1
"I have read it: E2E66 policy x" 0
"I have read it : E2E66 policy x" 1
"Start, request of E2E66 employee" 0
```

The unit tests pass because jsdom has no Tailwind styles. Line 395 (`toHaveCount(0)`) would pass for the wrong reason.
Fix: one `aria-label` on each button (`${m.label}, ${about}` and `I have read it: ${policy}`) instead of the span, as `DelegationList.tsx:141` and `GetStartedStep.tsx:64` do. The spec then stays as it is.

**Q-2 Low. The documents alert clears with an untrue reason.** `documents:20`, `:36`.
Steps: a welcomed joiner has an open alert; HR sets the status to Notice or On leave; the next daily run closes the alert with "the joining documents were received, or the person left". Neither happened, and HR is no longer reminded.
Fix: add `on_leave` and `notice` for people who were welcomed.

**Q-3 Low. A new manager is not told about a waiting leave request.** `28_people:453`.
Steps: the employee asks; HR changes the manager. The old manager keeps "Approve or decline it" and can no longer read the request; the new manager gets nothing, though the Leave tab lists it.
Fix: on a manager change, close the old message and tell the new manager.

**Q-4 Low. The profile sends people to pages that do not exist.** `people/[id]/page.tsx:323` (HR: `/handover`) and `:334` (Founder, Business Head: `/admin/people-roles`).
There is no route and no not-found page in the app, so by reading, a person gets the framework's plain "page could not be found". The text says "Start on Handover", but nobody can. The menu already has the same two links.
Fix: until P4-T09, say it is not available yet, without the link.

**Q-5 Low. Leave dates are not checked against joining and leaving.** `28_people:101`.
Accepted: 1990; 5 to 20 July for someone whose last day is 7 July; a period wholly after the last day; HR filing for someone who has left. Leave already taken can still be cancelled by the person afterwards.
Fix: refuse days before `joined_on` or after `exit_on`; let only HR cancel leave that has started.

**Q-6 Low. Unticking "documents complete" leaves the checklist item done.** `28_people:306-313`.
The Joining tab then says "not all received yet" above a ticked "Joining documents received".

**Q-7 Low. The New joiner panel shows a database name.** `28_people:284-285`.
`joinerMessage` passes 22023 texts through, so HR would read "people_private.emergency_contact: this looks like a card…". By reading.
Fix: use plain words as the prefix.

**Q-8 Low. Small gaps on the pages.** By reading.
- An item's owner who is neither in the line nor the Portal Admin gets no Joining tab link, though the address works (`[id]/page.tsx:120`).
- Several own HR requests all have the button name "Withdraw, your request" (`PeopleParts.tsx:433`).
- A sole HR person can send an HR request; nobody is told and nobody can answer it.
- A manager covering for the employee cannot decide (P1-T04 rule), yet is asked to, and no text says why there is no button.
- An employment type that is missing shows as "Full time" in HR's form and is saved so.

**Q-9 Low. Three rules work but no test holds them** (mutants below).

### Acceptance and quality points

| Point | Result |
|---|---|
| Non-HR cannot read private fields, RLS and UI | Met |
| F21 e2e | **Not met until Q-1 is fixed** |
| Weekends, holidays, own working days, overlaps | Right (own probes and `triggers/people`) |
| Past dates, an exit in the middle | Accepted without a check (Q-5). After the exit the person is no longer named as away |
| Response time | Right: Sat 17:00 gives Tue 17:00; Sun 12:00 gives Tue 18:30; Mon 18:00 before a holiday gives Thu 18:00; Mon 23:00 gives Wed 18:30 |
| Alert: raise, dedupe, resolve, escalate | Right (`alerts/09_document_rules`), except Q-2 |
| Switch for HRMS | Right. Only the Founder and the Business Head change it |
| New joiner panel, Joiners tab, get-started | Their pgTAP and web tests pass |
| Refused saves, old forms, double submit, filters in the URL, empty, error and no-access states, IST dates, `requireMe()` | Read; tests pass. No fault found beyond the above |
| 375 px and axe | Table frame has `relative`. Only CI can prove the rest |
| Changed pins | Intended. `rls/21_people` is stricter (HR cannot acknowledge, nobody moves the due time); the others are counts and lists |

### The browser specs, read against pages and seeds

- `f21-people.spec.ts`: Q-1 fails both tests. No other failure found. Its fixtures, leave, overlap, approval, "Away" and private save were replayed in SQL on the private database and gave what the spec expects, also on a second run.
- `f27-joiner-panel.spec.ts`: still fits. New joiner is on every tab for HR; `?joiner=` opens the Joiners tab; `?joiner_approval=` opens over the directory; the phone it uses passes the new check.
- `shell.spec.ts`: the person record link now opens a real page; it checks only the path.
- `n-inbox.spec.ts`: only stores `/people` as a link. Not affected.
- No spec looks for the old text "The people directory is not open yet".

### Commands and numbers

```
kdb (t406r), affected files: rls/, alerts/, delivery/, schema/, calendar/,
  triggers/people, joiner_setup, person_setup, work_updates
kdb summary: files=77 tests=10280 failed_files=0
vitest people, calendar, lib/nav: Test Files 14 passed (14), Tests 228 passed (228)
typecheck: ok    eslint on people, calendar and the F21 spec: no output, ok
```

Four mutants, on the private database only, each run against `triggers/people`, `rls/21_people`, `rls/10_org`:

| Mutant | Caught |
|---|---|
| The Founder may read `person_private` | Yes, people 69 |
| The emergency contact is not checked for identity numbers | **No** |
| `team_away` names people who have left | **No** |
| HR may rename a policy already acknowledged | **No** |

The three rules that no test holds were probed on the real code and work. After the mutants the original functions were put back and `triggers/people` passed 74 of 74. The container is removed.

### Not checked

- The browser specs, axe and 375 px in a real browser; the full pgTAP suite; `pnpm build`; the full web tests. CI runs these.
- Q-4, Q-7, Q-8 and the page states are from reading and unit tests, not from a running app.
- Two saves at the same moment (the locks were read, not raced).
- Realtime delivery and emails of the new messages.

PASS
