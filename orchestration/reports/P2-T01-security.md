# P2-T01 security review, round 1 (Brands)

Reviewed `git diff e33f5a5...HEAD` at ef2ca70. HEAD moved to 9bee981 meanwhile (regenerated types and one test assertion); I read that diff too. **The verdict covers 9bee981 only**: from about 12:50 IST the worktree also had uncommitted edits to `actions.ts`, `brand-data.ts`, several brand components and `alerts/09_client_rules.test.sql`, which I did not review. The full database run took its test files from that worktree while it was being edited. Database checks ran on a private kdb (stand-in auth, not real Supabase), signed in as each of the 14 seeded roles plus another Account Manager and an observer member. No page was opened in a browser and no e2e was run; the web findings come from reading the code and from unit tests.

**Result: no High, no Medium, 4 Low.**

## Findings

### L-1 A reason of only line breaks or tabs is accepted
`btrim()` removes spaces only. As the Account Manager, both `set_brand_health(brand, 'red', E'\n\t')` and a direct update with that reason succeeded, so a brand can be red with a reason nobody can read. The page's own form trims it, so this needs a direct API call by someone who may edit the brand.
Fix: require a visible character, for example `health_reason ~ '[^[:space:]]'`, in the constraint and the function.

### L-2 A direct update can skip parts of the review
By people who may already edit the brand (a plain `brands` update through the API):
- amber to red with the old amber reason left in place (accepted);
- a 5,000 character reason (accepted; the function stops at 500);
- green with a reason (stored; the page hides it).

The colour, `health_since`, the actor and the review time stay honest, and red or amber never has an empty reason. Fix, if wanted: put the length and "a new colour needs a new reason" in the `health_call` trigger.

### L-3 No test pins a forged `health_since` on insert
Mutant 2 removed that protection and all 69 tests in the two new files still passed. The code itself is right: a Head of Sales inserting `2020-01-01` got `now()`. Fix: add one test.

### L-4 The requireMe scan can still be got round by unusual code
I ran 14 snippets through it. It accepted these, each of which can do work without the check:
- work in a parameter default: `a(x = await go())`;
- work in the arguments: `requireMe(go())`;
- a parameter named `requireMe` that shadows the real one;
- work in a `finally`, or in the `catch` before it returns;
- an inline `"use server"` in an object method (not found at all).

By reading: pages outside `app/(app)` are not scanned (today: login, its test page and `/no-access`), and a new loader added to one of the five listed files passes. I saw none of these shapes in the code this task changed. RLS still decides what is read, so this is a safety net with holes, not an open door.

## Focus points

| Point | Result |
|---|---|
| Who sets health | Founder, Business Head, Head of Sales and the brand's own Account Manager. The other 10 roles, another Account Manager, an observer, an exited Account Manager and a signed-out caller all got 42501. An unknown brand gives the same answer as a forbidden one |
| Forged reviewer or dates | `updated_by` is always the caller, also through the function. `health_updated_at` is refused for the Account Manager and the Founder. `health_since` is refused for the Account Manager and replaced for the Founder |
| Direct write with no reason | Refused (23514); see L-1 and L-2 for what remains. Finance is refused on health |
| Policies | None added, changed or dropped. The only new grant is execute on `set_brand_health` to `authenticated`. RLS is on for every public table and there are no delete policies (G-02) |
| Work tab for other roles | Rows come from `tasks` and `task_events` with the person's own session, so each is one they could already read. Sales executive, Sales Ops, HR, Talent and Portal Admin read no brand tasks in the seed; Finance reads one. The seed has no task events, so the events part rests on the policy (`visible_tasks`) |
| "Work on this brand" | `brand_work_lines` is not touched; only the Founder, Business Head and Account Manager got lines, the other 11 roles 42501. The loader change only moves the task read into its own function |
| Contact email and phone | Seen by the Founder, Business Head, Head of Sales, the brand's Account Manager and members who are not observers. Sales Ops, Finance and the observer got the name without them. The base table's email column is not readable by any of the four people tried. Not in History, the alert text or the search function; masked in the audit trigger. Hidden values arrive as null, so they are not in the page source. The edit form, which carries them, is rendered only for people who may edit |
| History | Six reads under RLS. Team Lead and employee members got no stage changes (so no deal notes), no decisions they do not own, and no contract. No fee column is selected. Remarks show type, record label and who, never the message. Health reasons are not events |
| `brand_health_red` | Told on opening: Account Manager, Business Head, Founder. Anyone who can open the brand can also read the alert, which is the existing alerts policy. The text has the brand name, colour, date and Account Manager's name, not the reason |
| Listed scan exceptions | Safe. Three route handlers: the sign-in callback has no session yet (reason read, handler not re-reviewed), sign-out is POST from our own pages only, push subscribe checks `getMe()` and the origin. `parseReview` and `parseCard` read nothing. The five older loader files use the person's session; the pages and home section that call the four data loaders all check first |
| Links | The database accepts only https with no `@` in the host part; `javascript:`, `data:`, http, sign-in details and line breaks were refused. The page links only http and https, with `noopener noreferrer`. The new pages redirect nowhere from user input; `mailto:` is encoded |
| G-04, G-05 | Access is decided in Postgres; UI role checks only choose which forms to offer. No service key in the web changes |

## Notes, not findings
- Everyone who can open a brand, observers included, reads its health reason and the "Read first" notes. RLS already allowed this and docs/04 sets no limit; the page now makes it visible, so Account Managers should know.
- The three new constraints check existing rows. If staging holds an amber brand with no reason, an http link or a membership that ends before it starts, the migration stops there. Check before deploying.

## Mutants (4, on the two new test files)
| # | Change | Result |
|---|---|---|
| 1 | Founder's own `health_since` kept on update | killed (1 test) |
| 2 | Caller's `health_since` kept on insert | **survived** (L-3) |
| 3 | Reason added to the alert text | killed (2 tests) |
| 4 | `@` allowed in a link's host | killed (1 test) |

All were reverted; both files passed again (69 of 69).

## Test output
```
vitest: require-me.test.ts and app/(app)/brands -> Test Files 8 passed (8), Tests 123 passed (123)
kdb.sh all -> FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
              kdb summary: files=108 tests=11623 failed_files=1
```
The one failure is #10 (sign-out and refresh tokens), the known gap of the stand-in database.

PASS
