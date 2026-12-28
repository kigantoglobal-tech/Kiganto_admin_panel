# P5-B10 build report: People and Hiring

Branch p5-b10, from p5-design ef25849e, 2026-12-28. Package B10 of look-pages.md (sections 15, 16, 21). Not committed. **No database change**, no migration, no new dependency.

## What changed

**/people** (P:1475-1478)
- Page bar with the alerts of the page, title, one line, New joiner, the seven tabs. The first is called **Employee master**; Joiners shows its count.
- Employee master on the left: person with email and phone; role and department, below them designation and unit; manager; status; for HR **Record** (joining papers Complete, Missing, or No checklist). The search takes effect by itself, three filters behind "Filters".
- On the right **Headcount by unit**, always of everybody, and **Leave requests** with Approve and Decline, for who decides them.
- Leave, HR requests and Policies: two columns. Holidays and Reviews: the new look.

**Joiners** (P:1061): status as a chip, "Step 3 of 7" for a draft, what a sheet is under the table.

**New joiner panel** (P:263-291, P:1003-1062)
- Under the top bar. From 1180 px on the page moves aside and the table keeps three columns. On a phone the panel lies over the bottom bar (its foot was under it).
- Numbered steps with a tick, step title with a sentence, two columns of fields, checks in a grey box.
- Job: blue card with what the role sees and fills. Daily work: the KPIs of the role as chips.
- Review: sign-in, sees, fills, KPIs, the checklist as a table with owner and due day, get-started steps, approvals, messages with their time. All from the role profile and the settings; what could not be read is said.
- Create ("Create Rohan", or "Send for approval") in the foot, with the reason while it is off.
- After Create: four figures on top, then checklist, approvals and steps.

**/people/[id]**: title, tabs, two columns.

**/hiring** (P:1479-1482)
- Requisitions with hiring manager, open for n days, Sourced, Shortlisted, Interview, Offer, Joined, status. Below them the candidates with **Move to ...** in the row.
- Tabs Candidate board and Interviews stay. Requisition and candidate pages: two columns.

## Where today's functions went

| Before | Now |
|---|---|
| Department, unit, designation, phone columns | second lines in the row |
| Requisitions: Department, Urgency, Raised | second lines in the row |
| Requisitions: In process | the five columns |
| Tab Candidates (board, list, rejected or withdrawn, requisition filter) | tab Candidate board, same address; the list also on the first page |
| "Back to ..." links on records | the line above the page (L2) |

Old addresses work.

## Different from the prototype on purpose

1. **No percentage in Record**: none is stored. It is read from the checklist item that follows HR's mark; the private details are not read for a list.
2. **No score**, and no Google Sheet step or column.
3. **The whole work email is typed**: more than one domain can be allowed.
4. **No boxes for WhatsApp and for the Google account**: the person turns WhatsApp on; IT ticks the account on the checklist.
5. **A tick needs more than being passed**: nothing red may be left in the step. Private is ticked only while something is typed, because it is not saved with the sheet.
6. **Due days in words** ("2 working days after"), not as dates: the database counts them with the holidays.
7. **Esc does not close the panel**, and there is no "Preview their first sign-in" (docs/01 P11).
8. **Move to ... acts at once only for Screened, Shortlisted, Submitted.** Interview, offer, accepted and joined ask for a day, so the button opens the candidate. After a move the page does not name the candidate, because that line is kept in the browser.
9. **HR reads all of hiring** (docs/04), not only offers and joined.
10. **Hiring manager is the lead of the department**; who raised it stands below. **Open for** counts from the approval.
11. Who joined on a closed requisition is not in the first list; the board has them.

## Access

Server actions, `JoinerApproval*`, `HrRole*`, `SetupRequest*` and `Filled` are not touched. New reads, all as the signed-in person: role profile and KPI names (everyone reads them), the name of the department lead, the documents item (asked by HR only), and waiting leave on the first tab. The row's next step repeats `private.next_stages` to decide which button to show; the database decides again.

## Afterwards: the two points found in the first round (2026-12-28, on p5-design b7b7cda7)

**1. Version check of the joiner sheet.** There was none. Now every save of an existing draft, Create and Cancel name the version the form was filled from (`updated_at`, as the database wrote it).
- Save and Cancel compare it in the UPDATE itself, through RLS. No migration.
- Changed meanwhile: nothing is written, what was typed stays, saving by itself stops, and the panel says for example "Isha T. changed this sheet on Thu 24 Dec, 11:30 am, after it was opened here ...", with **Load the new values**. If it was sent, created or cancelled meanwhile, it says that.
- A save gives back the new version, so the person's own next save is no conflict. A refresh does not move the version. If a save got no answer, the next one may go on from the person's own change, never from somebody else's.
- **Create has a small gap left.** `create_joiner` takes no version, so an UPDATE that changes nothing checks it just before. A change in the instant between the two is not seen. Closing it needs a parameter in the function (a migration).

**2. Typed private details.** Reproduced first: `joiner-live.test.tsx` failed ("Expected +91 00000 11111, Received: nothing") when the page was read again after the first save. The panel had the sheet's id as its key. Now it decides itself when to start anew: only for another joiner. The details also stay when one read fails, and when somebody else sends or creates the sheet meanwhile (they then stand in the private step of the progress view). They are in the memory of the open panel only.
This also corrects that **New joiner**, pressed right after a first save, went on in the sheet before.

New tests: `joiner-live.test.tsx` (4, the real page with the real panel), 4 in `JoinerSetupPanel.test.tsx`, 5 in `JoinerSetupPanel.actions.test.ts`; a step in `f27-joiner-panel.spec.ts`, not run here. Mutants, 2 of 2 found: the UPDATE without its version (3 tests fail); the first save's id not recognised (3 tests fail).

```
people, hiring, admin/people-roles, long-lists, lib/auth, components/forms and the source guards
                Test Files  35 passed (35)
                Tests  678 passed (678)
typecheck       ✓ Types generated successfully
lint            ✖ 6 problems (0 errors, 6 warnings)
format:check    All matched files use Prettier code style!
```

The full `pnpm test` was not run again, and the version check was not tried on a real database (the e2e step does that on GitHub).

**Seen, not changed:** the approval window sends no version either (`decide_joiner_setup` takes none). If a sheet is declined, changed and sent again while an old window is open, that window approves the new text. It needs a migration.

## For the merge

- `DirectoryFilterForm` stays for `/admin/people-roles` only (B9). When B9 no longer uses it, it can go.
- Outside `people/**` and `hiring/**`: e2e `f21-people`, `f21-hiring`, `f27-joiner-panel`, `helpers/routes.ts` (4 more visits), docs/09 §4 and §8, docs/training HR and Talent.

## Checks

```
pnpm test --maxWorkers=2 (all, once)   Test Files  2 failed | 266 passed (268)
                                       Tests  2 failed | 4249 passed (4251)
typecheck       ✓ Types generated successfully
lint            ✖ 6 problems (0 errors, 6 warnings)
format:check    All matched files use Prettier code style!
```

The two failures:
- `src/lib/enums.test.ts`: `pitch_outcome` is in the spec and not in `database.ts`. Known from P5-A1 and P5-B3; it goes when the types are regenerated.
- `src/lib/auth/require-me.test.ts`: `countJoiners`, new here, did not start with `requireMe()`. Corrected in the code. Then again, with lib/auth, the client guards, long-lists, hiring and people: `Test Files 24 passed (24), Tests 444 passed (444)`. The full run was not repeated.

One undo step of the mutant script failed and left the first mutant in `hiring/_lib/model.ts`. Seen at once, restored, and the full run above started after that.

Mutants, 4 of 4 found: Talent offered "joined"; who left counted in the headcount; Private always ticked; leave shown to a manager who may not decide it.

axe on the rendered markup of the unit tests of both pages and the panel (contrast and page regions off, jsdom has no layout): only a best-practice note about equal names of a section and its table; the tables of /hiring have their own names now. The classes used for the moving aside and the hidden columns were run through the project's Tailwind compiler.

## Not checked

- **Nobody has seen these pages in a browser.** Look first at: the panel at 1180, 1440 and 375 px, the employee master at 1024 px, the requisitions table (9 columns) at 1024 px, all by night too.
- The new reads were not run against a real database (the lead inside the requisition read above all).
- Speed: the first tab of /people makes 1 to 3 reads more, and 2 to 4 for the joiner count for HR, the Founder and the Business Head. Not measured.
- The e2e steps are written, linted and type-checked, not run.
