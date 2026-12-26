# P3-T10 review, round 1 (security and QA together)

Head reviewed: `b64794d` against `p1-foundation`. Database results come from the private stand-in database (kdb `t310r`, 82 migrations), not from the real stack.

**Verdict: PASS, with one fix needed before CI: M-1, the browser test will fail as written.** No High. No finding gives anyone wrong access.

| # | Severity | Where | What |
|---|---|---|---|
| M-1 | Medium (test only) | `web/e2e/f23-competitors-budget.spec.ts:365-367` | The test saves before the new values have loaded, so CI fails |
| L-1 | Low | `20261226030000_31_competitors_budget.sql:106` (`private.snapshot_week`) | A past week's counts can be moved to another competitor through the API |
| L-2 | Low | same file, `:148` (`save_competitor_snapshot`) | An empty list written through the API blocks the week's form |
| L-3 | Low | `CompetitorsActions.ts`, `saveCounts` | A form opened last week and saved after Monday is filed under the new week |
| L-4 | Low | `Competitors.tsx`, `Disclosure` labels | One very long word in a name scrolls the page sideways at 375 px |
| I-1 | Info | same migration, `:32` | "Nike" and "nike" are two competitors of one brand |

## Security

**Reads, direct table access, 14 roles on brand b6.** Seen: Digital Marketing Head, Head of Sales, Sales Ops, Account Manager, Team Lead, employee on the brand, Finance. The Founder and the Business Head also read it, shown by `rls/19_insight` (their lines were cut off in my own output). Not seen: Operations Head without a brand there, Sales executive, HR, Talent, Portal Admin, another Account Manager, an employee not on the brand. A person who left reads 0 rows and all three write functions refuse them. `anon` has no grant.

**Budget amounts.** docs/04 §6 limits contract and proposal fees; the spec gives `budget_plans` "Brand visibility", and the policy does that. No amount appears in a remark label, anchor or link. No view or search function reads the table. The Portal Admin reads 0 `budget_plans` rows in the audit log. This task adds no notification.

**Writes.** The task's own file covers the 14 roles for archive, count, recommend, draft and approve; `rls/19_insight` covers adding and editing a competitor. Both pass here. Own probes:

| Probe | Result |
|---|---|
| Another Account Manager with an active delegation covering everything | reads 0 plans, approval refused (42501) |
| Team Lead sends a false `updated_at` with a changed total | ignored, stamped with now; approval with the old version refused |
| Approved plan changed by insert ... on conflict do update | draft again, approver cleared |
| Digital Marketing Head moves a plan to a brand they cannot open | refused by the policy |
| Account Manager or Team Lead moves a row between two brands they both write | allowed, as before this task; a plan becomes a draft |
| `delete` | refused |
| `service_role` or a signed-in person runs the Monday job | refused, no execute right |

**Two real sessions.** (1) A Team Lead's edit is not committed yet while the Account Manager approves the version they saw: the approval waits, then is refused. (2) An approval is not committed yet while the Team Lead saves over the old version: 0 rows, the approval stays. (3) Two first counts at once: the second is refused. (4) A count during an archive: refused.

**Links.** Page id and advertiser id have fixed forms in the database. Names and ids with `&`, `#`, quotes, `../` and `<script>` stay encoded, and the host stays facebook.com or adstransparency.google.com. A website is a link only when it is http or https. All open with `noopener noreferrer`.

**Functions.** All security definer functions set `search_path` and check the right themselves. A missing record and a forbidden one get the same answer. `private.archive_columns` differs from its P2-T10 version (`20261225100000`) only in one message and its comment; `triggers/brand_edit` passes (296).

**Monday job.** Owner only. Skips archived competitors and churned brands, includes onboarding, paused and notice, does nothing for a brand without competitors, and adds nothing on a second run.

### L-1 A past week's counts can be moved to another competitor
- **Steps:** as an employee on the brand, `update competitor_snapshots set competitor_id = <other competitor> where id = <a past week>`. Answer: 1 row. The old competitor loses the week, the other gets it. An Account Manager can also move it to a competitor of another brand they manage.
- **Why it matters:** the migration says a past week stays as it was. The guard freezes the date and counts, not whose they are. Formats and notes of an archived competitor's past week can also still be changed.
- **Why Low:** API only, by someone who may already count that competitor, and it is in the audit log.
- **Fix:** in `private.snapshot_week`, for `authenticated` updates, refuse a changed `competitor_id`, and refuse any change when the competitor is archived.

### L-2 An empty list blocks the week's form
- **Steps:** this week's row is empty; through the API set `main_formats = '{}'`. The page says "Not counted yet", but every save answers "changed after this page was opened", and loading the new values finds nothing.
- **Fix:** treat `{}` and blank text as empty in `private.snapshot_week` (`nullif(new.main_formats, '{}')`, the same for `channels` and `differentiators`).

## QA

**Acceptance (F23 e2e):** the test exists and covers the flow, but fails as written (M-1).

### M-1 The browser test saves before the new values are there
- **Where:** lines 365 to 367 click "Load the new values", then fill and press "Save plan" at once. The load is a page refresh, and "Save plan" stays enabled meanwhile.
- **Reproduced** in a component test with a 200 ms refresh: the second save sent the old version (`v1`, `v1`) and was refused.
- **In CI:** lines 368 and 369 can still pass, because the Team Lead's page shows "draft" from before the approval. Then line 375 expects ₹3,00,000, finds ₹2,00,000 and fails. The file runs in series, so the axe and 375 px test is skipped too.
- **Fix:** after line 365 add `await expect(edit.getByLabel("Budget for the month (₹)")).toHaveValue("200000");`, as `f07-brand-edit.spec.ts:282` does. After line 367 wait for "Saved.", so lines 368 and 369 cannot pass on the old page.

The rest of the spec was read line by line against the pages, labels, heading levels, exact texts and seeds. Nothing else found that would fail.

### Checked and in order
- **Shares:** 1,000 random plans of 1 to 20 channels in the database and 2,000 in the page's own maths: every one adds up to the paisa, each amount less than one paisa off. One channel at 100%, and 0.01% of one paisa, work. 0%, 100.01%, three decimals, a comma and text are refused.
- **Month and week edges:** a date inside a month becomes its first day, also with a Los Angeles session. The week changes at Monday 00:00 IST (Sunday 18:29 and 18:31 UTC checked).
- **Missing is never 0:** the empty row, an uncounted past week and a counted 0 all read correctly.
- **Forms:** refused saves keep text, ticks, dropdowns and rows. A double click sends one save (counts and a new plan). After an own save, the next one uses the new version. Old forms are refused.
- **Approval on screen:** a changed plan hides the button until the person says they have read it.
- **Pages, by reading:** `requireMe()` in all 6 actions and both loaders, tabs in the URL, empty, error and no-access states, IST dates, Indian grouping, accessible names, headings h1, h2, h3 in order, table frames `relative`, ThreadBadge and "Go to" on competitors, recommendations and plans.
- **Changed tests** (`rls/19`, `24`, `28`, `qa_p1t04b_probes`): intended, not weakened. Fixtures have the new form of `splits`. "Nobody writes the approval directly" is stricter than before, and the approval rule is tested in the new file. The `splits` column in the QA matrix now shows a refusal for a wrong form; real writes of it are covered in the new file.

### Smaller findings
- **L-3:** `p_seen` is empty while nothing is counted, so numbers typed on Friday and saved after Monday 00:00 become the new week's. Fix: send the Monday the form shows and refuse another week.
- **L-4:** the labels "Edit ...", "Archive ...", "Count this week for ..." and "Update: ..." do not break inside a word. A 50-letter word gave a 503 px wide page at 375 px (static copy of the styles in Edge). A long web address broke normally. Fix: `break-words` and `max-w-full` on the summary in `Disclosure`.
- **I-1:** the name key is case-sensitive and does not trim. The page trims.

## Numbers
- pgTAP: 13 files, 3,549 tests, 0 failed: `triggers/competitors_budget` (193), `triggers/brand_edit`, `rls/01`, `02`, `03`, `19`, `24`, `27`, `28`, `qa_p1t04b_probes`, `schema/00_spec_columns` (2,553), `delivery/01_cron`, `delivery/qa_p1t12_probes`.
- Unit tests: 27 files, 268 tests, 0 failed (`brands` and `components/threads`), plus 4 of my own.
- Mutants, 4 of 4 caught: the job includes churned brands (2 failed), an approver on any brand (1), counting an archived competitor (1), left-over paise by order only (1).
- `tsc --noEmit` and ESLint on the brand pages, `threads/model.ts` and the e2e file: no messages. Prettier: only the e2e file checked.
- `python spec/spec.py` on a copy: no difference.

## Not checked
- `kdb.sh all`, the browser tests and `pnpm build` (CI). No page was opened in a browser, so axe and the real 375 px layout are unproven.
- The page's nested reads through the real API. The foreign key names they use exist in the database.
- The schedule in real pg_cron.

PASS
