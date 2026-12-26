# P3-T07 review: Influencer (security and QA together)

Reviewed: branch `p3-t07` at `0b80eb9` against `p1-foundation`. Private database `t307r` (removed afterwards). Nothing in the worktree was changed except this report.

**Verdict: FAIL**, on two Medium QA findings: M-1 (an old form silently overwrites newer data) and M-2 (every list scrolls sideways on a phone, and the task's own browser test will fail on it in CI). Security found no High and no Medium.

Short paths below: `INF` = `web/src/app/(app)/agency/influencers`, `MIG` = `supabase/migrations/20261225170000_30_influencer.sql`.

## 1. Security

### Who reads and writes (own probes, direct table access)

22 people: the 14 roles, an Influencer Team Lead and Employee, an Influencer Employee on no brand, an Influencer Employee who left, an Account Manager of no brand, and three stand-ins (approvals delegation from the Influencer Team Lead) with the roles Finance, Employee and Team Lead.

| Check | Result |
|---|---|
| Person who left; Account Manager of another brand; Sales exec, Sales Ops, HR, Talent, Finance, Portal Admin | read and write nothing in the four tables |
| Creator email and phone | Founder, BH, DMH, Influencer department and its stand-ins only. On the table itself refused to all 22: select, `select *`, `where`, `order by`, `returning` |
| Creators, outreach: write | DMH and Influencer department (Team Lead, Employee) and stand-ins with those roles. Outreach in another person's name: refused to all |
| Campaign on another brand | written only by the DMH, the Influencer Team Lead and stand-ins; an Influencer Employee off the brand gets nothing |
| Moving a campaign to another brand; moving or swapping a creator row; rewriting an id; delete | refused to all 22 on every table tried |
| Fee, approval | Team Leads in scope only (as the older guard and spec `@tl` say) |
| Pipeline, all 110 moves, for Employee, Team Lead, Account Manager, Head of Sales, BH, Founder | writers: exactly the 24 moves in `MIG:201` and `model.ts`. Account Manager: submitted to accepted or rejected, and either back to submitted. The other three: none |
| Client's answer with any other column; the Account Manager's fee or rights | refused |
| Received day, approval, disclosure, link, results or paid before their step | refused; the disclosure falls when the link changes, even when sent as true in the same save |
| `updated_by`, `created_by`, `created_at` forged | ignored |
| Links: `http`, `javascript:`, `data:`, `//`, user and password, backslash, space | refused; the page also shows a non-https link as missing |
| Outreach naming a brand that is not the campaign's | refused |
| Audit log, notifications, alerts, search | contact columns masked in the audit log (own reading and tests); creators are not in search; no notification or alert is written here |
| Error text | only fixed sentences; URLs hold ids and known filter values only |
| `stamp_last_outreach` (the one new definer function) | fixed search path, no caller rights, writes one time column |

**Changed pins:** `rls/02`, `16`, `27`, `28`, `30` to `43`, `qa_p1t04b_probes`. All intended, none weakened. The matrix in `qa_p1t04b_probes` gets stricter in every changed cell. `rls/28` splits one check in two on a realistic state. Flows still work: the Account Manager's answer, creator imports (`imports` 97 of 97), the DMH's and Team Leads' writes.

### Findings

**S-1 (Low). "Do not use" and "campaign over" are bypassed by putting a cancelled creator back.** `MIG:214`, `MIG:253-261`: both checks run on insert only. Steps: cancel a creator in a campaign, mark the creator do not use (or cancel the campaign), then as an Influencer Employee press "Put back on the shortlist". Result: `ok1` in both cases, and no later step checks either of them. The client's answer is also taken on a cancelled campaign. The creator's page in the campaign does not show the "Do not use" mark. Fix: run the same two checks when a row moves from cancelled or rejected to shortlisted or submitted, and show the mark.

**S-2 (Low). Name, city and campaign name take a phone number or email address.** `INF/_lib/schema.ts:96, 115, 199` do not use `openText`, and a number passes as a handle. Everyone who reads the creator sees the name, and it is the remark label. The database accepted `Riya 98765 43210 riya@mail.test` as a name. Fix: the same `holdsContact` check on these fields.

**S-3 (Low, tests). Four of four mutants survived** in `influencers`, `rls/16`, `rls/28` and `qa_p1t04b_probes` (applied, confirmed by function hash, restored). The rules themselves work today (own probes); a later change could break them unnoticed.

| Mutant | Rule | Line |
|---|---|---|
| 1 | live may also go to approved or cancelled | `MIG:212` |
| 2 | a campaign owner may be a person who left | `MIG:186` |
| 3 | the Team Lead may give a received day in the future | `MIG:305` |
| 4 | the Account Manager may move accepted to contracted | `MIG:274` |

Fix: pin the full table of moves for a writer and for the Account Manager, and add one test each for 2 and 3.

**Notes, not findings of this task:**
- A stand-in for the Influencer Team Lead counts as the department whatever their role, so a Finance stand-in can read contact details through the API (the page is closed to them). An Employee stand-in cannot approve content. Both come from P1 rules.
- Any Team Lead in scope of the brand can set the fee and approve (a Social Media Team Lead did). Also a P1 rule.

## 2. QA

### Findings

**M-1 (Medium, wrong data). A form opened earlier overwrites what somebody else saved since, without a word.** Only the pipeline step, going live and the disclosure check compare with what the page showed. `saveProfile`, `saveContact`, `saveAssessment`, `updateOutreach`, `saveCampaign`, `savePlan`, `saveFee`, `saveResults` and `saveRights` (`INF/actions.ts:115, 151, 168, 228, 281, 373, 393, 416, 427`) send every field of the form with only the id. Shown with the same updates these actions send:

| Two people, both with the page open | Result |
|---|---|
| Lead records the reply; employee saves only a follow-up day | reply and its day wiped (feeds KPI INF-02) |
| DMH marks do not use; Team Lead saves a score | creator is back "In use" |
| Lead corrects the live link and confirms the disclosure; employee adds the reach | old link back, disclosure check gone |
| Lead shortens the usage rights to 10 Jan 2027; employee adds the agreement link | rights back to 30 Jun 2027 |
| DMH cancels the campaign; lead edits the objective | campaign live again |

**A plain hidden version field will not fix it.** I rendered `RightsForm` and gave it a newer stored end date, as a refresh after another save on the page does: the untouched date field kept the old value (measured in jsdom, not in a browser). The hidden value would be new while the fields are old.

Fix: send, with each form, the values it was opened with, held with the fields (not refreshed on their own). Then update only the fields the person changed, and only while the stored values still match; otherwise keep what was typed and show the existing "This has changed since you opened the page" message. One row-wide `updated_at` would make the forms on one page refuse each other. Add a test per form that sends an old value.

The three existing checks are right: `DisclosureForm` is remade when the link changes, so an unsaved "Yes" does not pass to a new post (tested).

**M-2 (Medium, blocks CI). Every page with a table scrolls sideways at 375 px.** `INF/_components/parts.tsx:272`: the scrolling frame has no `relative`, so the screen-reader-only text inside it (`:286` "Remarks", `:113` "opens in a new tab") escapes the frame and widens the page. Real pages rendered with the built CSS in headless Chromium at 375 px:

| Page | Page width | Without that text |
|---|---|---|
| Creators | 825 | 375 |
| Campaign | 722 | fits |
| Usage rights | 613 | 375 |
| Campaigns | 550 | 375 |
| Creator | 539 | fits |
| Outreach | 509 | 375 |
| Creator in a campaign, both new pages | fit | fit |

Fix: `relative overflow-x-auto` in `TableFrame` (a static copy of the Creators table went from 780 to 375). Other tables of the panel share this pattern outside this task (for example `TaskList.tsx:67`), but no test measures them.

**L-1 (Low). A reply form that cannot be saved.** An Influencer Employee sees every contact in the log with "Record a reply, follow-up or outcome", but a contact about a brand they are not on is refused (42501) with "You cannot make this change to this outreach." This also hits their own contacts once they leave the brand. Fix: hide the form there, or say why.

**L-2 (Low). The creator's remark badge.**
- It opens the whole Creators page conversation, with every creator's remarks. Judged acceptable for now: the record type does not exist in the spec, handoffs and blockers work the same way, the count is per creator, and every reader of that page may read them. It falls short of G-15 (one chat per record), so `creator` should become a record type later.
- The Account Manager, and Team Leads and Employees of other departments, get the badge too, but may not read that page's remarks (`can_see_page('creators')` is false for them). Fix: hide the badge for them, as `PageRemarksBar` does.

**L-3 (Low). Changes after the approval.** An Employee can rewrite the deliverables of approved content and the approval stays (`MIG:314-319`). Fix: ask the lead side, or drop the approval.

**L-4 (Low). A database error looks like missing rights.** `loadPoolRights`, `loadCampaignRights` and `loadAboutOptions` (`INF/_lib/data.ts`) turn an error into "no", so tabs, forms and choices vanish with no message.

### Acceptance and quality

| Point | Result |
|---|---|
| Creators, 28 draft sectors, outreach, follow-ups | works; 28 seeded, no duplicate |
| F13 steps in order, skipping, going back | exact (110 moves checked); the web and database lists match |
| Usage rights | last day covered; today to 30 days ahead is "ending soon"; ended and missing marked; list filter and chip use the same IST day |
| Money | paise stored, whole numbers only; rupees shown with Indian grouping; a missing fee is counted, never zero |
| Refused save keeps values; double click | kept, dropdowns and tick box included (project tests); double click sent 1 save (own test) |
| Filters in the URL; empty, error, no-access | present; bad values ignored; a hidden and a missing record read the same |
| Missing as missing, IST dates, plain text, names | as required |
| `requireMe()` | in all 6 pages, 16 actions and every loader |
| axe rules (WCAG A and AA) | 0 violations on 9 pages at 1280 and 375 px (static copies, day theme, badges stubbed) |

### The browser test, read against the pages and seeds

`web/e2e/f13-influencers.spec.ts`: labels, headings, button names, table names, exact texts and the 1-form count match the pages. Its fixture and cleanup SQL works on the private database (people simplified, no sign-in). **It will fail at step 10, line 516**, on the Creators list at 375 px, because of M-2. I found nothing else that should fail. No step covers two people with the same form open.

## 3. What was run

```
kdb test: influencers, all of rls/ except 90_perf, schema/   files=47 tests=8566 failed_files=0
kdb test: imports, audit, qa_p1t05, search, seed, threads 01 02  files=7 tests=399 failed_files=0
vitest, influencers folder       Test Files 4 passed (4)   Tests 52 passed (52)
own web probes                   Tests 4 passed (4)
tsc --noEmit, eslint, prettier (influencer files and the e2e spec)   clean
python spec/spec.py in a copy    no diff
mutants                          0 of 4 caught
```

Not checked: the browser test itself, a real browser session, the live remark window for people who may not read the page, `rls/90_perf`, the rest of the pgTAP and web suites, `pnpm build`, the night theme, the 28 sector names, load with many creators.

FAIL
