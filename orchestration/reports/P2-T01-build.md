# P2-T01 build report, round 1 (Brands)

## What was done
- **`/brands`**: health chip, "not reviewed" (over 8 days or never), "Internal", Account Manager, services, status, alert and remark badges, search.
- **`/brands/[slug]`**: header, this brand's alert strip, and tabs by address (`?tab=`): Overview (health review, facts, contacts, members with history), Work, Files and links, History (remarks, decisions, stage changes, SOW versions, member changes, alerts). A failed read is named, never shown as empty; hidden contact details read "Not shown to you", missing ones "Not given".
- **"Work on this brand" (P1-T26)** is on the Work tab with its loader, access and roles unchanged; old links with `from`/`to` still open it. Other roles, who saw nothing there, now get the task list RLS already gives them.
- **Places left for later**: comments in `BrandOverview.tsx` (P2-T04 deliverables, P2-T07 issues) and `BrandList.tsx`; the unbuilt tabs are listed in `_lib/brand.ts` with `built: false`. Billing is `clientOnly`, so an internal brand can never get it.
- **Database** (`20261225010000`, `20261225011000`): amber and red need a reason (CHECK, every writer); new column `brands.health_since`; `set_brand_health()` for the weekly review; memberships cannot end before they start; brand links are https with no sign-in details; rule `brand_health_red`.
- No policy was added or changed.

### Follow-ups in the row
| Follow-up | Done |
|---|---|
| F1 deep-link e2e with a linked person and a real route, account deleted | Yes. The fixture's `people` row stays, unlinked, because the append-only audit log names it |
| requireMe text scan replaced | Yes: syntax-tree scan `web/src/lib/auth/require-me-scan.ts` (TypeScript is already installed, no new dependency), with its own accept and catch cases |
| One home-link name | "K, Kiganto OS home" on desktop, folded and mobile. The sidebar now reads "Kiganto OS", not "Company OS" |
| Sign-out from another device e2e | Yes, in `f1-sign-in.spec.ts` |
| P1-T10's thin pages replaced, badge and requireMe() kept | Yes |

The scan found two pages whose `generateMetadata` did not call `requireMe()` (`projects/[code]`, `tasks/[key]`). Each got that one line.

It accepts three shapes: a direct `await requireMe()`; a `try` starting with it whose `catch` stops the function; and a same-file helper of that kind whose answer is acted on at once. Listed exceptions: `parseReview` and `parseCard` (exported from Server Function modules, but they only check their argument), `(app)/layout.tsx` (its inner component checks), and five older loader files that neither check nor take a `Me`: `import-api.ts`, `scorecard-data.ts`, `JoinerSetupPanel.data.ts`, `JoinersTable.data.ts`, `RequestAccessPanel.tsx`. The older loaders in `brands/_lib/work-data.ts` call requireMe() themselves. "Server-only" rests on importing the server Supabase client; there is no `server-only` import.

## Decisions
1. `health_since` exists because `health_updated_at` moves at every weekly review, so "amber for 14 days" could never be reached by a brand that is reviewed on time.
2. The rule runs every 15 minutes, not in a trigger: the spec says "on change; daily". A red brand alerts within 15 minutes, and the engine cannot block the Account Manager's save.
3. The Business Head and Founder are told when it opens (docs/02 F7) and again after 1 working day if still open. The spec gives no time for the escalation; 1 working day is my choice.
4. Churned brands do not alert; paused and internal ones do.
5. The reason text is not in the alert, only on the brand page.
6. A Founder, Business Head or Head of Sales who sends `health_since` directly is not refused; the value is replaced by the system's. Refusing would mean restating the shared column-guard list.

## Commands and real output
```
kdb.sh up p2t01   -> kdb kdb-p2t01 ready: 73 migrations
kdb.sh all p2t01  -> FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
                     kdb summary: files=108 tests=11622 failed_files=1
python spec/spec.py -> no further diff
pnpm typecheck    -> typecheck=0
pnpm lint         -> lint=0 (no warnings)
pnpm format:check -> format=0
pnpm test         -> Test Files 94 passed (94), Tests 1325 passed (1325)
pnpm build        -> build=0
```
The one failure is #10 "sign-out: the session's refresh tokens went with it" (have 1, want 0), the known gap of the stand-in database. It has not been checked here against real Supabase.

An earlier full run failed four more pins, which I then updated: the rule list and counts (`alerts/01`, `07`, `qa_p1t13_probes`, 15 to 16 rules) and the brands column matrix (`rls/qa_p1t04b_probes`: `health` alone now meets the constraint; `health_since` added).

New pgTAP: `triggers/clients_brands.test.sql` (45, health review for all 14 roles), `alerts/09_client_rules.test.sql` (24).

Mutants, 4 of 4 killed: `set_brand_health` without its access check (11 tests failed); the rule counting from `health_updated_at` (3); Billing without `clientOnly` (1); `saveLink` with requireMe() commented out (1).

**Not run: every e2e** (CI only). `f07-brands.spec.ts` and the new F1 tests are typechecked and linted. The F7 fixture and cleanup SQL was run once in a rolled-back transaction; the F1 fixture SQL was not run. No page was opened in a browser.

## Acceptance criteria
| Criterion | Evidence |
|---|---|
| F7 e2e | Written, not run |
| History lists every event type | Unit test covers all six kinds; the e2e checks each on the page (not run) |
| Internal brand: "Internal", no billing | Unit tests; e2e not run |

## TODO(Q-xx)
- Q-14: internal brands use the default (tracked, alerted, no Billing, no contract line).

## Outside the listed write paths
- `spec/spec.py` and its generated files; four existing pgTAP files (above).
- `web/src/lib/auth/require-me.test.ts`, `require-me-scan.ts`; `Sidebar.tsx`, `AppShell.test.tsx`.
- `projects/[code]/page.tsx`, `tasks/[key]/page.tsx` (one line each); `tasks/_shared/alert-badges.ts` (type accepts `brand`).
- **Needed**: regenerate `web/src/types/database.ts` (`brands.health_since`, `set_brand_health`).

## Known limits
- No form creates a brand or edits its own fields (name, Account Manager, notes, website, dates, contract). The row does not ask for it.
- Contacts and links can be edited but not removed: no archive column, and no deletes (G-02).
- The History tab has no health changes except through alerts: only the audit log has them, and only the Founder reads it. Setting a new Account Manager on the brand also leaves no member event.
- A person who cannot see contracts may still see a service listed whose contract was closed while its line has no end date.
- History reads the latest 200 records of each kind and says so when there are more.
