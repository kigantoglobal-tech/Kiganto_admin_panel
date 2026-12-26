# P4-T08 review, round 1: security and QA

Head reviewed: branch `p4-t08`, 7d0000a (66171e7 on top changes only the generated `database.ts`). Database results come from a private kdb (`t408r`), web results from vitest and tsc. The browser test was read, not run. Nothing was changed except this file; the container is removed.

People in the steps: 91 = Tech Team Lead (TL), 92 = developer, 4 = Operations Head (OH), 8 = the brand's Account Manager (AM), 2 = Business Head (BH).
`30_tech.sql` = `supabase/migrations/20261226080000_30_tech.sql`.

# Security

## Findings

**S-1 (Medium). The owner of a project can approve its own proposal by giving the ownership away first.**
Where: `30_tech.sql:318-326` (the approver check in `tech_projects_flow`) and `:336` (`can_decide_proposal`). Both compare only with the owner of this moment.
Steps, all done through direct table access, and each one also has a form on the page:

| Step | Who | Answer |
|---|---|---|
| Owner is the TL; OH sends the proposal for approval by the BH | 4 | done |
| `decide_project_proposal(…, true)` | 91 | 42501, right |
| `owner_id` = the developer | 91 | done |
| `approver_id` = himself (he takes the BH's place) | 91 | done |
| `decide_project_proposal(…, true)` | 91 | **done**: `approved_by` 91 |

Doc 02 F26 says the project's owner never approves it. One statement with both columns is refused; two statements pass. It needs someone else to have asked: if he asks himself, he is refused.
Fix: when `owner_id` or `approver_id` changes while the proposal waits, make the person who changed it the asker (`approval_requested_by`) and start the wait again. Or keep the owner at the time of asking and refuse that person too. Add the steps above as a test.

**S-2 (Medium). An approval can cover a proposal the approver never saw.**
Where: `30_tech.sql:349` (`decide_project_proposal` takes no "what I saw"); `tech/projects/[code]/page.tsx:283` "Decide on the proposal" sends only the id.
Steps: OH opens the project, scope "v1". TL changes the scope to "v2 not seen", AM changes the value from ₹50,000 to ₹9,99,000. OH clicks approve on the old page: **done**, approved for v2 and the new value. OH got one notification, from the first request; a change while it waits tells nobody and does not restart the wait.
The build's own rule is "the approval is for the proposal the approver saw", and it holds only for changes after the approval. P2-T02 already refuses this for SOWs (`stale_approval`).
Fix: send what the page showed (name, kind, brand, scope, and a version mark that also moves with the value) and refuse when it differs.
The value itself must not be put in the message: OH and TL may not read it (docs/04 §6).

**S-3 (Low). A Team Lead or head approves without being told that there is a value they cannot see.**
The page says a change of value needs a new approval, but OH, DMH and TL read `value` as null (correct by docs/04 §6). Fix: one sentence on the decision form.

**S-4 (Low). The secrets filter misses common forms.** `30_tech.sql:84`. Passed: `Password (admin): Admin@123`, `login: admin / Admin@123`, `pass: Kiganto@123`, `pw=…`, `password - Kiganto@123`, `PASSWORD => …`, `OTP 483920`, `Authorization: Bearer …`, `?key=abc123def456`, a Meta token (`EAAB…`), `SG.…`, `whsec_…`, a 12-digit Aadhaar number. Refused though harmless: `OTP: 6-digit code is not sent`, `token: v2-rotation`, `API key is SHA-256 hashed now`. Add at least Bearer, `EAA…`, "pass/pw", a bracket between the word and the colon, and the word Aadhaar with 12 digits.

**S-5 (Low). `project_members.role` is free text without the filter.** `admin password: Hunter2!!x` is stored; `tech/_lib/schema.ts:150` does not check it either. Every reader of the project sees it.

## Checked and right

| Subject | Result |
|---|---|
| Read, 7 tables, 14 roles + TL, developer, member, AI lead | same as the project on every table: Founder, BH, OH, AM, the b1 social team, TL, owner, member; 0 for the rest |
| Insert defects, releases, incidents, evaluations | BH, OH, AM, TL, owner, member; 42501 for the rest |
| Insert milestones and members | BH, OH, AM, TL only |
| Delete, 7 tables | 42501 for all |
| Severity, target, cause, release, rolled back, documentation | lead side only; AM and developer 42501 |
| A release of another project on an incident | 42501 |
| People who left | read 0 rows; both functions answer 0 rows; a left approver cannot decide |
| Cover of the approver | decides only if they can open the project; the owner, whoever asked, and a cover for alerts only are refused |
| Adding oneself | an employee or member cannot; BH, OH, AM, TL can and already have the project |
| Reach of a new member | only that project and its records (114 tables compared before and after); brand, contracts and tasks unchanged. HR added as a member reads nothing |
| Project value | seen by Founder, BH, AM; null for the other readers; a TL write is 42501; not on /tech |
| Typed `id`, `code`, `created_at`, `created_by`, `due_on`, `approved_*`, `waiting_since`, `caused_incident` | ignored or refused |
| `settings.defect_sla_hours` | written by the Founder and BH only; of 14 values tried, everything that is not a number from 0.5 to 5000 falls back to the default (null, list, text, negative, 1e30) |
| Functions | all have `search_path = public, pg_temp`; `anon` executes none; the four public ones check inside |
| Refused text | not in the error, the detail or the audit log |
| Alert and approval notice | code only, no name, client or value; the alert is read only by those who open the project; an approver who cannot open it is replaced by the BH |

The BH may ask, own and approve alone. Doc 02 F26 states this as an exception; it is a decision, not a defect.

FAIL for security: S-1 gives wrong access.

# QA

## Findings

**Q-1 (Medium). An old form silently undoes a newer change.**
Where: `tech/actions.ts:63` `update()` and `saveProject`, `saveDefect`, `saveRelease`, `saveIncident`, `saveEvaluation`. No version is sent at all, and every field of the form is written.
Steps: AM opens "Change the details". TL saves a new scope, target end 1 June and health red "API late". AM then corrects only the name and saves. Result: scope "old scope", target end 1 January, health green, reason gone. Both saw "Saved.".
The same on a defect: an old form puts the severity back and so moves the due day.
Fix: send the row's version as it was when the fields were filled, update only when it still matches, and otherwise say that someone changed it. The version must come back with `state.values` after a refusal and not refresh on its own, or the old text passes with a new version. Writing only changed fields is the smaller fix.

**Q-2 (Medium). The browser test will fail in CI.** `web/e2e/f26-tech.spec.ts:397`, step 5: `lead.getByText("Caused an incident")` on the release page. `getByText` ignores case and matches parts of a text, so for the lead it finds two elements: the outcome, and the tick box hint "Whether it caused an incident comes from the incidents that name it." (`tech/_components/record-fields.ts:134`). Playwright refuses two matches. Fix: `{ exact: true }`.

**Q-3 (Low). Someone who asks can name themselves approver.** Accepted, then nobody but the BH can decide, and the alert goes first to the person who may not act. Reproduced: TL asks with approver TL, then 42501 on approve. Refuse it in the trigger, and leave the person out of the list.

**Q-4 (Low). Two buttons skip the approval.** Proposal drafting, on hold, live: both steps pass, with no approval and no "sent". `30_tech.sql:208`. The page offers these steps. Remember the step before the hold, or lead back to drafting only when it came from there.

**Q-5 (Low). A Team Lead who owns the project can accept its milestone** after giving the ownership away. Same cause as S-1.

**Q-6 (Low). The page of a project hides some limits and errors.**
- Releases and incidents show the newest 10 and open defects the first 10, without saying so.
- "Latest evaluations" reads the newest 200 runs, so a metric last run before those is missing (`page.tsx:140`).
- If the rights or the people cannot be loaded, the buttons just disappear or the approver list is empty; no error is shown (`data.ts:360`, `:378`).

**Q-7 (Low). Tests that are missing.** Two of my four mutants survived (table below).

## Acceptance (docs/02 F26)

| Point | Result |
|---|---|
| Steps drafting to live, milestones with acceptance | works; see Q-4, Q-5 |
| Approval before sending, return with a reason, a change afterwards asks again | works; see S-1, S-2 |
| Defects with a due day by severity | works |
| Releases, incidents with time to restore, evaluations against targets | works |
| `docs_complete` | the lead side confirms it |
| `proposal_approval_waiting` | raises at 3 days, no second alert on the next run, clears on approve, return and cancel, escalates to the BH, follows a new approver (escalation and the 3-day edge: from the build's own test file, run again; the rest by my probes) |

## Working hours (office 09:30 to 18:30)

| Case | Due |
|---|---|
| Critical, reported and written 1 March 2027 at 09:30:00 / 09:30:01 / 18:30 | 1 March / 2 March / 2 March |
| Critical, reported Sunday 7 March | 8 March |
| High, reported 28 February (Sunday), written 20:00 UTC, which is 1 March in India | 2 March |
| Low filed 1 December 10:00, then critical, then low again | 12, then 2, then 12 December: the clock keeps its start |
| Reopened | due day unchanged, fixed day emptied |

## Pages and tests

- `requireMe()` is in every action, loader and page. HR gets the no-access panel; a hidden project and a missing one look the same.
- Refused saves keep text, dropdowns and tick boxes; buttons are disabled while saving; a repeated "Mark fixed" changes nothing.
- Missing values read "Not set", "Not confirmed", "Not recorded". Dates are India dates. Text is sentence case. Every row has its remark badge, anchored to the project. Tables scroll in their own box (by reading; 375 px was not measured).
- Browser test, other lines: headings are h1 then h2, labels and seeds fit the pages. I ran its people, its 14 writes and its cleanup SQL on the database: all pass, 0 projects left, 3 people kept as exited, as its comment says. Only Q-2 will fail.
- `rls/15_work` and `rls/18_tech`: the narrowed lines follow the spec's "filled by". Developers still file, fix and submit; no flow I tried is broken.

## Numbers

| Run | Result |
|---|---|
| The 9 changed or new pgTAP files | 3,100 tests, 0 files failed |
| 18 more files (rls 00 to 03, 24 to 29, 33, 37, 38, 39; alerts 06, 90; schema 01; threads 01), and `triggers/tech` again | 2,089 tests, 0 files failed |
| vitest: tech, projects, threads model | 79 of 79 |
| tsc and eslint on the new head | clean |

| Mutant | Result |
|---|---|
| The owner check taken out of `can_decide_proposal` | **survived**: no test has an owner who covers the approver |
| A change of value no longer clears the approval | **survived**: only the scope is tested |
| The due day always counts from the time of writing | caught (2 tests) |
| An unlinked incident keeps `caused_incident` true | caught (1 test) |

## Not checked

The browser test and 375 px in a real browser, axe, the full pgTAP suite and the full web suite and build (CI), the join with P2-T02, real Supabase (auth, realtime), and two saves at the same moment (read, not raced).

FAIL
