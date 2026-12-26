# P2-T10 review: security and QA together (create and edit a brand, archive, fuller History)

Reviewed: `git diff p1-foundation...HEAD` at `f48f890`. During the review the coordinator committed the types (`7c2a78a`) and a fix to the e2e spec (`f48f890`); both are included.

**Result: FAIL, for one Medium (M-1): the edit form can silently undo another person's change.** No High is open. The access rules hold. There are 8 Low.

| Finding | Severity | State |
|---|---|---|
| H-1 e2e test 2 could not pass | High | Fixed in `f48f890` during the review |
| M-1 The edit form loses its protection when the page refreshes | Medium, wrong data | Open |
| L-1 Any signed-in person can test whether a brand name exists | Low | Open |
| L-2 N-1 can be passed in two saves | Low | Open |
| L-3 A typed slug is not checked and can never be corrected | Low | Open |
| L-4 A rename can give two brands the same name | Low | Open |
| L-5 Archiving and "Bring back" give no message, and focus is lost | Low | Open |
| L-6 A long link address may scroll History sideways at 375 px | Low, by reading | Open |
| L-7 Two e2e checks cannot fail | Low | Open |
| L-8 Three rules have no test | Low | Open |

# Security

## Who can do what
I tried every write as all 14 roles, through the functions and directly on the tables, on a brand none of them manages.

| Action | Result |
|---|---|
| Create a brand | Founder, Business Head, Head of Sales only |
| Set the Account Manager | The same three; the brand's own AM gets 42501 |
| Edit; archive a contact or a link | Those three and the brand's AM; everyone else 42501 or 0 rows |
| Write `archived_at` or `archived_by` directly | Nobody |
| Delete a contact | Nobody |
| `brand_changes()` | Whoever `can_see_brand` allows; everyone else 42501 |

These could write nothing: another brand's AM, a delegate of the AM (as employee and as AM), a delegate of the Head of Sales, an observer, a past member, a person with a brand grant, the previous AM, an AM whose role changed, one marked exited, and one whose `exit_on` has passed. Of these only the observer and the person with the grant can read `brand_changes`, because they can open the brand.

## `brand_changes()`
- An observer got only the health change with its reason, the AM change and the contact's name. No email, phone, legal name, GSTIN or notes.
- A null id, an unknown id and another brand's id give the same 42501. Limits of null, 0, -1 and the largest integer are handled.
- Showing the health reason in History widens nothing: the same people could read it while it was current.

## Functions, system columns, privacy
- All 12 functions have `search_path = public, pg_temp`; `anon` can run none. The two archive functions, `set_brand_health` and `brand_changes` check access inside.
- By hand, `slug`, `next_review_on` and `health_updated_at` are refused; `health_since` and `updated_at` are replaced; an AM cannot change `kind`.
- The audit log has email and phone as `[masked]` when a contact is archived. No notification is sent. The page shows fixed sentences, never the database's own text.
- **The two changed pins are not weakened.** `qa_p1t04b_probes` still compares the whole matrix and expects one more refusal (slug). `brand_uploads` D21 lists one more trigger.

## Two real sessions
| Case | Result |
|---|---|
| Each archives one of the two day-to-day contacts | The second is refused |
| One archives, the other unticks the last one | The second is refused |
| Each archives one and names the other as successor | The second is refused, no deadlock |
| Two saves with the same version | The second changes 0 rows |
| Two brands added with one name | The second is refused |

## Findings
**L-1 A brand name can be tested by anyone signed in.** `20261225100000_06b_brand_edit.sql:125` and `:164`. The slug trigger runs before the insert policy and reads all brands.
Steps: as an employee, HR, Talent or Portal Admin, run `insert into brands (name, slug) values ('demo foods', '')`. It answers "There is already a brand with this name"; a free name gives the RLS error. 11 roles that cannot create a brand get this answer, and nothing is logged.
P1-T17 rated the same kind of leak Low (its L-3) and closed it, so I rate it Low too. It is still an answer docs/04 does not give, so fix it with M-1.
Fix: for `authenticated`, raise 42501 in `brand_name_and_slug()` unless `my_role()` is one of the three, before `new_brand_slug()` is called. Add a test for the other 11 roles.

**L-2 N-1 can be passed in two saves.** `:305` and `BrandForms.tsx:328`. A last day 30 days ago is refused for a future date. But moved to today (allowed) and then cleared or moved on (allowed, today has not passed), it gives access back and History shows one unbroken membership. The form allows the first step and then a future date; clearing needs a direct write.
Only people who could add the person again can do it, and the audit log keeps each step. The row's own wording ("today or earlier") allows the first step.
Fix: allow a passed day to move only to a day before today. If "today" must stay, accept this in LOG.md.

**L-3 A typed slug is not checked, and is now permanent.** `:163-166`. The three roles, by API or `brands.csv`, can store `Demo-Foods`, `demo-foods ` (with a space), `a/b`, `../tasks` or a slug with an invisible character. The list links to it unencoded (`BrandList.tsx:65`), so `../tasks` opens Tasks. Before this task a signed-in writer could correct a slug; now nobody in the panel can. A typing mistake in the go-live file would stay.
Fix: on insert accept only `^[a-z0-9]+(-[a-z0-9]+)*$`.

**L-4 Two brands with the same name.** Renaming Demo Foods to "Test Threads" succeeds. So does adding "Demo  Foods" (two blanks), or the name with an invisible character in the middle.
Fix: run the same check on a rename, and compare with blanks joined and invisible characters removed.

# QA

## M-1 The edit form can silently undo another person's change
`BrandEditForms.tsx:193`, with the fields at `:42-125`.

The form sends `brand.updated_at` as the version the person saw. Every other form on the Overview refreshes the page (`revalidatePath`). The hidden version then becomes the new one, but the fields keep the old text, because React does not refresh a field after it was first shown. This happens even while "Edit the brand" is closed.

Steps:
1. The Account Manager opens the brand.
2. The Head of Sales changes the name and the notes.
3. Without reloading, the Account Manager adds a contact or reviews health. The page now shows the new notes above the form.
4. They open "Edit the brand", set "Client since" and save.

The save is accepted, and the old notes, and the old name, replace the new ones without a word. My component probe sent this (nothing typed but the date):
```
hydrated {"seen":"v2","name":"THEIR NAME","account_manager_id":"p9","client_since":"2026-01-05","notes":"old notes"}
client   {"seen":"v2","name":"Old","account_manager_id":"p9","client_since":"2026-01-05","notes":"old notes"}
```
"Client" is a page reached by a link, the usual way. After a refused save it is worse: the next refresh lets the same form through, and it also puts the **old Account Manager** back (`account_manager_id: p8`, `seen: v2`).

Fix: keep the version from when the fields were filled, for example `useState(brand.updated_at)`, and change it only after the person's own successful save (let `saveBrand` return the new `updated_at`). Then a refresh makes the save refused, as intended. Test both cases by re-rendering with a newer brand.

## H-1 (fixed) e2e test 2
At `fd09149` the spec looked for "You do not have access to this brand" as a level 1 heading. A brand page shows it at level 2 (my render: 0 at level 1, 1 at level 2). The test would have failed on every try, and the four after it, axe included, would have been skipped. `f48f890` no longer asks for a level.

## The e2e spec, line by line
I compared every locator with the pages, the fixtures and the other specs. With `f48f890` I found nothing else that should fail. Labels are unique (`e2e40`), a retry gets new names, and no other spec relies on there being one Head of Sales.

**L-7** Lines 312 and 331 (lines 310 and 329 before `f48f890`) expect "Day-to-day contact" in the contact list. The closed edit form in the same row always contains those words, so they cannot fail. Check the line of marks instead. pgTAP does cover the rule.

## Acceptance points
| Point | Result |
|---|---|
| Create and edit in the panel | Works by tests and reading; M-1 on editing |
| An archived contact leaves the lists and stays in History | Yes, and can be brought back; links too |
| No access beyond docs/04 | No policy changed; L-1 is a yes/no answer |
| Never silently without a day-to-day contact | Holds, also for direct writes and two sessions. When only an unmarked contact is left, the page says so |
| N-1 | A direct move to the future is refused; see L-2 |
| N-2 | Closed for the characters named and 28 more. U+FFFC, U+1BCA0, U+1D159, U+1D173 and a lone accent still count; I would leave them |
| N-3 | The query in docs/11 runs in a read-only transaction and gives 0, 0, 0, 0 on the seed |

## The pages
- `requireMe()` is in both pages and every action, and every loader takes its result. `require-me.test.ts` passes.
- Refused saves keep every value, dropdowns included. The button is off while saving.
- The Account Manager list has only AMs who still work here; one who has left stays shown until replaced.
- No-access, empty and failed-load states are there, and the text is plain and in sentence case. All fields and buttons have names.

**L-5** After "Archive contact", "Archive link" and "Bring back", the form disappears with its row. "Saved." never shows, a screen reader hears nothing, and keyboard focus is lost. Fix: move focus to the panel heading and announce the result there.

**L-6** `BrandHistory.tsx:97`: an archived link's address (up to 2000 characters) has no `break-words`, so a long Ads Manager address would make the page scroll sideways at 375 px. The spec uses a short one. Not seen in a browser.

**L-8** Three of four mutants survived, see below. My probes show that the first rule works; the other two I only read. Add one test for each.

## Commands
```
kdb.sh test (53 files: imports/, rls/, schema/, triggers/brand_edit, clients_brands, audit,
             alerts/09_client_rules) -> files=53 tests=9064 failed_files=0
vitest (brands folder, require-me.test.ts) -> Test Files 12 passed (12), Tests 177 passed (177)
pnpm typecheck, with the new types         -> 0
python spec/spec.py on a copy              -> no difference in spec, docs, schema tests
```

| Mutant | Result |
|---|---|
| `brand_changes` with links of every brand | Killed (1 test) |
| `can_hold_brand` ignores a passed `exit_on` | Survived |
| The last-day rule also binds the owner and jobs | Survived |
| The Account Manager field offered to the brand's AM (web) | Survived; the e2e covers it |

## Not checked
- Any e2e: nothing was opened in a browser, so axe, colours, real sizes and 375 px are by reading only. M-1 was shown with component tests.
- The full pgTAP and web suites, lint, format and build (CI).
- Real Supabase: the database results come from the private stand-in, now removed.
- The e2e fixture SQL: read, not run again.

FAIL
