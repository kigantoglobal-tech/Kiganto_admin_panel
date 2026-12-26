# P4-T07 review: Hiring (security and QA together)

Reviewed: commit f8d2b03 as merged in 7007b68 (worktree clean at the start; the merge did not change the hiring files). Independent review, nothing fixed. Private database `kdb-t407r`, removed afterwards.

`M` below is `supabase/migrations/20261226070000_31_hiring.sql`.

## Must be fixed

| # | Severity | Where | What |
|---|---|---|---|
| S-1 | Medium (data lost for good) | M:1046 | The nightly job clears a hired person whose joining was not recorded |
| S-2 | Medium (approval) | M:285, M:339 | The Business Head can approve their own requisition by rewriting someone else's draft |
| S-3 | Medium (privacy) | M:186 | "Where they come from" is cleared after 12 months but stays readable in the audit log for 7 years |
| Q-1 | Medium (acceptance test) | web/e2e/f21-hiring.spec.ts:393 | The F21 spec will very likely fail in CI on this line |

## Security

### S-1. The retention job clears someone who accepted and was hired

Steps: a candidate is moved to Accepted by HR with a joining day; Talent marks the requisition filled; nobody presses "Joined"; 13 months later the job runs.

```
cleared|3
Details cleared|accepted|t|2026-12-26|t        (stage, offer accepted, joining day, cleared)
```

The condition spares only `stage = 'joined'`. The name, email, reasons and feedback are gone for good, and `move_candidate` then refuses to record the joining ("these details were cleared"), so TAL-06 stays wrong too. The brief says the job can never take a hired candidate.

Fix: also spare `accepted` (or `offer_accepted`), which leaves only through "Withdrawn" or "Rejected" and then has its own 12 months. Add a test with a closed requisition: today no test fails when the `joined` condition is removed altogether (mutant 1).

### S-2. Approving one's own requisition by another route

Steps, all allowed: the Team Lead of social media raises "Intern"; the Business Head presses Edit (hiring/[id]/page.tsx:62 offers it) and makes it "Chief of staff", department Management, own reason; the Business Head approves.

```
approved|Chief of staff|raised by 09 (Team Lead)|approved by 02 (Business Head)|management
```

The Founder is never asked, and the record says the Team Lead raised it. The other routes are closed: raising in someone else's name (4 roles tried), a forged `created_by`, changing `requested_by`, a direct status, a change after approval, a stand-in of the Business Head.

Fix: on a draft, only whoever raised it changes department, role and reason; an approver declines with a note. Or remember who last changed these three and refuse that person in `decide_requisition`.

### S-3. The source survives the clearing in the audit log

`source` is free text and is meant to be cleared ("name, email, source, reasons and interview notes"). `audit.secret_columns()` masks the name only, and the clearing itself writes the old source once more:

```
update|[masked]|Profile linkedin.com/in/asha-probe, referred by Meera Das||[masked]
```

Only the Founder reads these rows (`5 0 0 0 0 0 0 0 0 0 0 0 0 0`), so this is retention, not open access. The build report says names and texts are masked from the start; that is not so for this field.

Fix: add `('candidates', 'source')` and the pins in `rls/03`, `triggers/audit`, `triggers/qa_p1t05_probes`.

### Low

- **L-1, salaries (M:220).** Common ways to write one pass: "expects 8 lakhs per annum", "package 12 lakh", "compensation 12 lakhs", "Rs 40,000 per month", "in hand 45k", "CTC around Rs. 6 lakh". Ordinary hiring words are refused as a salary: "Take-home test scored 8/10", "take home assignment: 2 reels", "No salary talk in round 2". An interviewer cannot write about a take-home test with a number. The typed text stays in the form.
- **L-2.** The place of an interview is free text that everyone's managers read. The booking form says not to name the candidate; the calendar's own form for the same meeting does not, and checks neither salary nor identity number. It is also not cleared after 12 months.

### Checked, no fault found

- **14 roles by direct access**, on requisitions, candidates, `candidates_public`, `candidate_stages`, `interviews`, `interview_feedback` and the 15 public functions: only Founder, Business Head, HR, Talent and the department's Team Lead read anything. Nobody inserts or updates the three new tables or reads their texts directly. Anonymous: refused on all tried (2 tables, 2 functions; no anonymous grant on any of the 36 functions).
- **Team Lead who changed department:** 0 requisitions, candidates, stages, interviews, feedback; no history, moves or cancelling. They keep the meeting they booked, which names the role only. **Someone who left:** nothing. **Extra access to a department:** a Team Lead reads the candidates but no email, and nothing once it has ended; another role with the same access reads nothing. **Stand-in for the Business Head:** cannot read or approve.
- **Direct writes** of stage, `stage_at`, `cleared_at`, `closed_at`, offer, joining, approval: refused for all 14.
- **Names:** none in notifications, search, meeting titles, page titles or addresses, and no name or email in the audit log. Remarks and alerts have no candidate records. Error messages repeat no value.
- **Feedback:** an interviewer does not read the others' first, also not by taking themselves off the meeting.
- **Links:** the place and the source are shown as text, never as a link, so `javascript:` does nothing.
- **The job:** not callable by anon, authenticated or service_role; refused outside staging and production; scheduling twice leaves one job (02:45 India time); not a day early; a reopened requisition is not taken; someone brought back while the job runs is not taken (two sessions).
- **Identity numbers:** PAN, a 16-digit card, an account number and valid Aadhaar numbers (three spellings) are refused.
- **`audit.secret_columns()`** against the version it replaces (20261222172926): the six old lines are all there, one added. No migration after it replaces it.
- **Security definer functions:** all set a fixed `search_path`; the three private ones a signed-in person may run check the caller or only check a text.

## QA

### Q-1. The browser test will fail on its own check

Line 393: Talent loads the candidate's page (`goto`), then clicks "Open in the calendar", which changes page without a reload, then the test expects that `page.content()` nowhere contains the candidate's name. The data of the first page stays in the document as an inline script, and `cacheComponents: true` (next.config, line 31) also keeps the page before in the document, hidden. A small run of React 19.3.1 in jsdom shows the first part:

```
<body><script>(self.__next_f=...).push([1,"CANDNAME"])</script><section>MEETING</section></body>
```

Not run in a browser here (rule). No person sees the name: the fault is in the test. Fix: load the meeting's address again (`goto`) before reading the content. The rest of the spec was read line by line against the pages, labels and fixtures; no other mismatch found.

### Low

| # | Where | What |
|---|---|---|
| Q-2 | calendar/[id]/page.tsx:141 | The dot is stored twice encoded: an interview reads "Interview Â· Open the candidate and feedback" |
| Q-3 | M:954 | Two interviewers send at the same moment: both are saved, nobody hears "All interview feedback is in" (0 messages) |
| Q-4 | M:417, M:525 | "Mark filled" leaves the others' booked interviews standing and tells nobody (cancelling does call them off). Their page still offers "Offer", which is then refused. It can also be marked filled with nobody hired |
| Q-5 | M:834, M:917 | Whoever booked an interview and named themselves cannot untick themselves: the box comes back ticked, they still owe feedback, and "all feedback is in" never comes |
| Q-6 | M:493 | The same email added by two people at once is saved twice (one at a time it is refused) |
| Q-7 | candidates/[id]/page.tsx:312 | "Booked. Tell the candidate yourself." is never seen when a waiting interview is booked: the form goes away with its message |
| Q-8 | book_interview | If the person who booked has moved or left, nobody else can move or cancel the interview; Talent can only book another beside it. An interviewer on approved leave is booked without a warning (as for every meeting) |

### Checked, works

- **Requisitions:** raising, declining with a reason, withdrawing, hold, cancel, reopen, stale versions; cancelling calls off the interviews and leaves the stages; two people joined on one requisition; from a capacity alert with the number and usual role, no name.
- **Candidates:** steps cannot be jumped; back, out and in again; an offer declined and taken up again; "did not come" and then came: dates and answers right each time. A duplicate email is refused for Talent and not revealed to the Team Lead.
- **Interviews:** 23:30 to 01:00 India time (told as "28 Dec 23:30 to 29 Dec 01:00"), two at once (clash shown first), moved, cancelled, past, longer than 7 days, end before start.
- **Two real sessions:** approval against withdrawal, and booking twice at once: one wins, the other is told.
- **Joining:** HR gets the link to the joiner sheet; no name in the address.
- **Pages by reading:** `requireMe()` in every page, loader and action; empty, error and no-access states; values kept after a refusal; old forms refused; buttons off while sending; long words break and tables scroll in their own frame. 375 px and axe were not run.

### Commands and numbers

```
kdb up from the merged tree: 96 migrations applied on an empty database, no failure
kdb test, 20 files (hiring, rls 01 02 03 21 27 28 29 qa_p1t04b, schema/00, audit x3, delivery r3, threads/08,
  calendar, imports, search):   files=20 tests=3809 failed_files=0
spec/spec.py on a copy:         ok: 117 tables, 1688 columns; 0 files changed
vitest (hiring, calendar, client-values, enums):  Test Files 11 passed, Tests 116 passed
pnpm typecheck: no error    eslint (hiring, calendar, the spec): no message
clientconst.py: found 0     linkscan.py: 3 in hiring, all false alarms (TEXT_LINK is underlined)
```

The first run of vitest, typecheck and eslint is the only one; nothing was repeated until it passed.

Mutants (4), against `triggers/hiring`:

| Mutant | Result |
|---|---|
| The audit log no longer masks the name | caught |
| The job takes people who joined | **not caught** (see S-1) |
| `decide_requisition` ignores `created_by` | not caught; harmless today, since nobody can raise for someone else |
| An interview's outcome may be written on the meeting | **not caught**: add one line to the test |

Changed pins in the other test files: read one by one. They add the three tables, the new guards and stage moves through the function; none is weaker.

### Not checked

- `kdb.sh all`, `pnpm build`, the browser test, axe and 375 px in a browser: GitHub's.
- The real cron and email digest on staging. Digests carry the notification texts, which hold the role only.
- Import of requisitions was read, not tried: it writes as the person, so the same guards apply.

FAIL
