# P1-T19 review: role home pages v1 and the sidebar (combined QA and security)

- Branch `p1-t19`, worktree `admin_panel-p1-t19`.
- **The verdict is on 940aaa5.** That head merges P1-T14 round 2b (D9) and the P1-T16 fix e11f8a3, which adds `handoffsAccess`.
- I reviewed P1-T19's own code on 7c78b70, then rechecked it against 8f29964 and 940aaa5. P1-T19's own files are the same on all three heads.
- Reviewer: one combined QA and security agent, because the task is frontend-led with one small migration.
- Nothing was committed. No tracked file was changed except this report.

## Verdict in short

- **Security: pass, no findings above Info.** The migration does what R2-L3 asks. The home reads data as the user under RLS. Nothing in the change can redirect off the site.
- **QA: two Medium findings.** Both were opened up by D9 and its follow-up:
  - **M-2:** HR, Talent and Finance homes show "My blockers" and "Handoffs waiting". Those sections link to pages that, since e11f8a3, give these roles the no-access panel.
  - **M-1:** the Head of Sales home shows "Team work" counts that link to views D9 no longer gives that role.
- Both fixes are small, in `PersonalHome.tsx` and `ManagerHome.tsx`.
- No P1-T19 widget or sidebar item used `tasksAccess(...) === "none"`. `components/home`, `lib/nav.ts` and `components/layout` do not call `tasksAccess` at all. The 8f29964 typecheck break was only in the four P1-T16 pages, and e11f8a3 fixes it.

## Evidence

| Check | Head | Result |
|---|---|---|
| CI run 51434132501 | 7c78b70 | **success** (detail below) |
| CI run 51436584441 | 8f29964 | **failure**: the Web job failed at typecheck (TS2367 ×4 in the P1-T16 pages); fixed by e11f8a3 |
| CI run 51440419744 | 940aaa5 | **success** (all jobs) |
| `pnpm typecheck` | 7c78b70: clean. 8f29964: 4 × TS2367. **940aaa5: clean.** | |
| `pnpm lint`, `pnpm format:check` | 7c78b70, 8f29964 | clean. 940aaa5 changes only 5 web files under `blockers`, `handoffs` and `tasks/_lib` (24 lines). |
| vitest: `components/home`, `(app)/page.test.tsx`, `components/layout`, `lib/nav.test.ts` | 7c78b70 | 181 passed |
| vitest: `components/home`, `(app)/page.test.tsx`, `(app)/tasks`, `lib/nav.test.ts` | 8f29964 | 142 passed |
| `kdb.sh all t19r`, fresh `up` | 8f29964 | `kdb summary: files=80 tests=6292 failed_files=1`. The one failure is `auth/session_check.test.sql` (40 of 41), the known stand-in gap. rls/28 (31/31), rls/29 (59/59), schema/19_home_page_check (31/31) and triggers/work_tasks (134/134) all pass. |
| RLS and constraint probes | kdb, rolled back | see the security section |
| Mutants | kdb and vitest | 3 run: 1 killed, 1 equivalent, 1 survived (L-1) |

CI run 51434132501 on 7c78b70 in detail:
- `supabase test db`: Files=80, Tests=6276, PASS.
- e2e: 99 passed and 1 skipped. That includes all 17 `f19-homes` tests and axe on the Founder, Operations Head and HR homes.
- The rls/28, rls/29 and L-4 failures are gone. The run was at 20:45 UTC, which is inside the IST-midnight window the builder named. So those failures were P1-T15 round 1, not the time of day.

On the kdb run:
- The SQL on 940aaa5 is identical to 8f29964, because the diff between them is web only. The kdb result therefore stands for 940aaa5.
- An earlier `all` run, on 7c78b70, was stopped when the head moved. A stray copy of it wrote "connection refused" lines into the same log, and they are ignored. Only the second run, after the fresh `up`, counts.

No local e2e was run (speed rule 1).

## QA

### Acceptance criteria (BUILD_PLAN P1-T19)

| Criterion | Result |
|---|---|
| Each seeded role lands on its home | **Pass.** `/` reads `role_profiles.home_page`, and `homeLayoutFor` maps it to the leadership, manager, personal or admin home. A missing, malformed or unknown value gives the personal home with a note. The CI e2e passed for all 14 roles (7c78b70). |
| Numbers match a SQL check in the QA report | **Pass.** The builder's per-role script (`P1-T19-build.md`) computes every tile as that person under RLS. I read the loaders against it: same filters, same IST end of day, same finished statuses. The CI e2e compared page and SQL, and they matched, for: the Founder's unit grid and needs-attention numbers, the Operations Head's team work, HR's tasks and everyone board, and every role's `my-open`. |
| R2-L3: the home_page check before any page reads it | **Pass.** `role_profiles_home_page_check` (`^home/[a-z_]+$`) is added NOT VALID, then validated. The page applies the same pattern. |
| get_started_steps link_path refuses javascript: and non-app paths | **Pass.** Details in the security section. My mutant A is killed by 6 assertions. |
| ThreadBadge on every record (G-15) | **Pass.** Every row has one: tasks, alerts, blockers, handoffs, decisions and today's update. A unit card's badge is a page remark on `reviews`, anchored `unit:<code>`. `threads.pages()` gives `reviews` to the Founder and BH only. KPI tiles keep the P1-T10 button. |
| Missing shown as missing (G-10) | **Pass**, with one exception (I-1). The home uses "<X> could not be loaded", "Not loaded", "Not available yet" and "Update not submitted", never 0. The exception: `HomeKpis` hides itself when the scorecard fails, which is what the old home did. |
| Empty, error and no-access states; keyboard; names | **Pass for P1-T19 as built.** Every list has an empty sentence. A role_profiles failure shows the error state with no numbers. The Portal Admin home has no tasks or updates. Tiles are links named by their visible text ("3 Overdue"). Lists carry `aria-label`, sections are labelled by their h2, and everything uses native links. axe passed in CI. **After e11f8a3, see M-2.** |
| Founder and Business Head four-unit grid skeleton | **Pass.** The four cards come in `business_units.sort` order, with real overdue and alert counts. Health, Pipeline, Revenue booked and the unit KPI scorecards are placeholders. |
| Sidebar Inbox dot | **Pending, not a defect.** It is `TODO(P1-T11)` in `Sidebar.tsx`, waiting for P1-T11 round 2's `useUnreadCount()`. |

### D9 and e11f8a3, as the coordinator asked

- **No "New task" on any home.** `components/home` has no `/tasks/new` link and no N shortcut. This holds.
- **No project value.** The home reads no projects, so the TL, DMH and OH see no project value there. This holds.
- **My tasks for the D9 "own" roles works.** Those roles are Sales, HR, Talent, Finance and the Portal Admin. `/tasks?view=mine` and `/tasks/<key>` now open for them.
  - On 7c78b70, the HR, Talent and Finance homes linked task counts to a no-access page. D9 resolves that.
- **`tasksAccess(...) === "none"`:** nothing in P1-T19 relied on it. The only users were the four P1-T16 pages, which now use `handoffsAccess`.
- **The sidebar** still lists Tasks and Projects for `WORK_ROLES` only (`lib/nav.ts`). HR, Talent, Finance and the Portal Admin therefore have a My tasks page that only their home links to. See I-2.

### Findings

**M-2 (Medium, QA; new with e11f8a3). HR, Talent and Finance homes show blocker and handoff sections they cannot open.**
- `PersonalHome.tsx` always renders `BlockersSection scope="mine"` and `HandoffsSection`. These are served to HR, Talent and Finance through the personal layout.
- The tiles and the "All blockers" / "All handoffs" links go to `/blockers?mine=1`, `/handoffs?status=requested` and `/handoffs`.
- Since e11f8a3, `handoffsAccess(role)` is false for exactly these roles, so those pages show them the no-access panel.
- The empty sentence also invites them to "Raise one from a task", which they cannot do.
- This breaks "each role sees only its modules".
- **Fix:** render both sections only when `handoffsAccess(ctx.me.role)` is true. The Portal Admin's `AdminHome` already has neither. Add a unit test for the HR home without these sections.

**M-1 (Medium, QA; new with D9). The Head of Sales home shows team work it can no longer open.**
- `sales_head` maps to the manager layout. `ManagerHome` renders `TeamWorkSection`, whose "Overdue" tile links to `/tasks?view=team` and "Reviews waiting" to `/tasks?view=review`.
- Under D9, `sales_head` is `own`, so `/tasks` gives it only "mine". Both links quietly open My tasks.
- RLS still returns the team rows, so the tiles show numbers: 2 and 2 on the seed, per the builder's table. The role cannot open those lists or act on the review queue.
- **Fix:** render `TeamWorkSection` only when `tasksAccess(role) !== "own"`. The Founder's `read` keeps it.
- The `f19-homes` e2e checks only `my-open` for `sales_head`, so no spec change is forced.

**L-1 (Low, test gap). Nothing pins "my alerts" to alerts I own.**
- Mutant C removed `.eq("owner_id", me.person.id)` from `loadMyAlerts`. The only test that failed was the `requireMe()` source scan, and only because my edit changed the file's line endings. No test checks the filter itself.
- The e2e does not read the `my-alerts-*` tiles either.
- The effect is wrong counts, not a leak: on the seed, the employee can see 2 alerts owned by others, and RLS still bounds the rows.

**L-2 (Low, test gap). Several sections have no unit tests for empty and "could not be loaded".** These are the blockers, handoffs, decisions, team updates and team work sections. CI e2e covers only their numbers.

**I-1 (Info).** `HomeKpis` hides itself when `loadScorecard` returns null. Under G-10 it could say "Your KPIs could not be loaded".

**I-2 (Info, coordinator).** The sidebar's Tasks entry uses `WORK_ROLES`, which leaves out the D9 `own` roles HR, Talent, Finance and the Portal Admin. They now have My tasks. Whether the sidebar shows it to them is a `nav.ts` decision (P1-T08/P1-T14), not P1-T19's.

**I-3 (Info).**
- The Portal Admin home shows no tasks (docs/04 §1). Under D9 a Portal Admin may be assigned a task: the seed has one they can see under RLS.
- The unit card's "Overdue tasks" tile links to the team view, not filtered by unit.
- The `data.ts` header names a test file `home-loaders.test.ts`. The real file is `home.test.tsx`.

## Security

### Migration `20261224100000_19_home_page_check.sql`

The checks are on `public.role_profiles`. `people` has no `home_page` column.
- There are two CHECK constraints. Each is added NOT VALID, then validated, and they bind every writer.
- They use no function and no SECURITY DEFINER, and need no grant change.
- spec.py is unchanged, which is right for a value check (G-03).

**Who may write.** I probed on kdb as the seeded people, rolled back:

| Writer and value | Result |
|---|---|
| Founder, any `home_page` | refused by `private.guard_columns` |
| Portal Admin, `home/leadership` | allowed (spec @admin, pinned by rls/29) |
| Portal Admin, `https://evil.example` | refused by `role_profiles_home_page_check` |
| Portal Admin, `home/x/../y` | refused by `role_profiles_home_page_check` |
| Portal Admin, `get_started_steps` | refused by the guard |

Only the Founder, BH and HR write `get_started_steps`.

`home_page` is never used as a URL: `homeLayoutFor` only picks one of four components.

**link_path probes**

Refused, as well as every case in the pgTAP file:
- U+2028 in the path;
- a full-width "ｅ" (non-ASCII);
- `/x?next=//evil.example`;
- `/x#` followed by a newline.

Accepted:
- `/%2F%2Fevil.example`, `/%5Cevil.example` and `/@evil.example`;
- `/:/evil` and `/..`;
- `/x?a=java%73cript:1` and `/x?next=https:%2F%2Fevil`.

All the accepted values stay same-origin when used as an href:
- browsers do not decode `%2F` into an authority;
- a query string cannot run code;
- `?next=` redirects go through `safeNextPath`.

Nothing reads `get_started_steps` yet (I-5).

**Mutants**

| # | Mutant | Result |
|---|---|---|
| A | get_started_steps check without the `^/[...]*$` clause | **killed** by 19_home_page_check #15, #16, #17, #18, #20 and #21 |
| B | get_started_steps check without `@.type() != "object"` | **equivalent.** In lax mode a non-object step has no `link_path`, so the string-type clause already refuses it. The extra clause is harmless. |
| C | web: `loadMyAlerts` without the `owner_id` filter | **survived** in substance (L-1) |

The builder's 4 mutants were all killed, and I did not repeat them.

### Home widgets read as the user

- Every loader uses `createClient()` from `lib/supabase/server`, which acts as the signed-in user. `components/home` and `page.tsx` contain no service-role key or admin client.
- The only RPC is P1-T15's existing `daily_update_board`. P1-T19 adds no RPC or view.
- Every exported loader and section starts with `await requireMe()`. A source-scan test pins this.
- Probes, rolled back:
  - The employee gets no other person's board cells.
  - The Portal Admin sees 0 alerts, and only their own task and board cell.
  - HR sees 0 blockers.
  - The unit grid counts only what RLS returns.

### Nav hiding is cosmetic

The sidebar (`lib/nav.ts`) and the page checks (`tasksAccess`, `handoffsAccess`) are UI only, and Postgres decides. The 8f29964 interlude showed this in practice: the blocker and handoff page guard was dead code for a moment, and RLS still bounded every row.

### Open redirects

- **home_page:** not a URL.
- **`?next=`:** P1-T19 does not touch it. `safeNextPath` requires one leading "/" and refuses "//", unsafe characters and auth paths. It then re-parses against a placeholder origin and compares the origins.
- **Alert links:** `alertHref` follows `alerts.link_path` only if it is an app path:
  - it starts with "/", but not "//" or "/\";
  - it contains no white space, no backslash and no "//";
  - its query characters are on an allow-list.
  Anything else opens "/". This is covered by `model.test.ts` and was mutant-killed by the builder.
- **Hrefs built in code:** task keys go through `encodeURIComponent`; blocker, handoff and decision links use uuids.

### The rls/29 edit

It is right.
- The old write, `home_page || '?v=2'`, now fails the new check (23514) for the Portal Admin, who is the one writer the guard allows. That would have broken the row.
- The new value, `'home/employee_alt'`, passes `^home/[a-z_]+$`. The row therefore still tests only the column guard.
- The other 13 roles get 42501 or 0 from the guard and policy before the check is reached.
- The assertion text and the expected matrix are unchanged.
- rls/29 passed in CI on 7c78b70 and in my kdb run.

### Security findings

**No High, Medium or Low.**

- **I-4.** A Portal Admin can point any role at any layout, for example `home/leadership` for employees. This is cosmetic: RLS decides every number, and the `reviews` page remarks stay Founder- and BH-only.
- **I-5.** link_path allows percent-encoded and `@` forms, which are same-origin as hrefs. When P1-T20 copies steps into `person_setup_steps`, it should render them only as `<Link href>`. It should never pass them to `redirect()` without `safeNextPath`.

## Decisions needed (coordinator)

1. **M-2 and M-1** go back to the P1-T19 builder: gate the home sections on `handoffsAccess` and on `tasksAccess !== "own"`.
2. **I-2:** decide whether the sidebar shows Tasks to the D9 `own` roles.

## Cleanup

- `kdb.sh down t19r` was run, and no review container is left.
- Scratch files are `C:\Users\ADMIN\AppData\Local\Temp\claude\s\665062145251\scratchpad\t19r_*`.
- The worktree has no change other than this report.

FAIL

## Round 2 re-check

- **Head:** a17ecfb. That is P1-T19 round 2 on top of merge 6d3efe5 (p1-foundation with P1-T11).
- **Reviewer:** one combined QA and security agent.
- **What I read:** `## Round 2` in `P1-T19-build.md` and the diff 4589758..a17ecfb (19 files).
- **Decided by the coordinator, not re-raised here:**
  - HR and Talent get no page remarks on `/tasks` (`threads.pages()`).
  - The unit "Overdue tasks" tile stays unlinked until `/tasks?unit=` exists (P1-T14 follow-up).

### Evidence

| Check | Result |
|---|---|
| **CI on a17ecfb** (run 51453626569) | **success**, all 4 jobs. `supabase test db`: Files=82, Tests=6355, Result: PASS. e2e: 105 passed, 1 skipped, including all 17 `f19-homes` tests, which now check every role's `my-open` against SQL and the team-work, handoff and blocker gating. Web: Test Files 69, Tests 1027 passed. |
| `kdb.sh all t19r` on a fresh `up t19r` (48 migrations, a17ecfb) | `kdb summary: files=82 tests=6355 failed_files=1`. The one failure is `auth/session_check.test.sql`, 40 of 41: the known stand-in gap. These pass: rls/21_people 83/83, rls/28 31/31, rls/29 59/59, schema/19_home_page_check 31/31, triggers/work_tasks 134/134. |
| `pnpm typecheck`, `pnpm lint`, `pnpm format:check` (local) | clean |
| vitest: `components/home`, `(app)/page.test.tsx`, `components/layout`, `lib/nav.test.ts` (local) | 17 files, 221 tests passed |
| Mutants (mine: 2, both one-line, restored, `git status` clean) | M5: `ManagerHome` `handoffs = true` → **killed** (`homes.test.tsx`, "a role pointed at another layout still gets only what it can open"). M6: `Sidebar` dot shown at `unread >= 0` → **killed** (`Sidebar.test.tsx`, "shows nothing when the count is 0"). The builder's 4 were not repeated. |

### Round 1 items

| Item | Status |
|---|---|
| **M-1** Head of Sales team work | **Fixed.** `ManagerHome` and `LeadershipHome` render `TeamWorkSection` only when `tasksAccess(role) !== "own"`. The Founder (read), BH, DMH, OH and TL keep it. Pinned by `homes.test.tsx` and the CI e2e. |
| **M-2** blockers and handoffs on HR, Talent and Finance homes | **Fixed.** `PersonalHome` shows them only when `handoffsAccess(role)` is true. `ManagerHome` and `LeadershipHome` gate them too, in case a Portal Admin points a role at another layout (my M5 kills that gate). |
| **L-1** alerts owner filter unpinned | **Fixed.** `data.test.ts` records the query: `alerts`, `eq owner_id = me`, the 3 open states, no other `eq`, and null on error. The builder's mutant 2 was killed. |
| **L-2** section states untested | **Fixed.** `sections.test.tsx` adds 16 tests for the "could not be loaded" and empty states of blockers, handoffs, decisions, team updates and team work, and for the KPIs. |
| **I-1** KPIs vanished on failure | **Fixed.** The KPI section always renders. A null scorecard says "Your KPIs could not be loaded"; no definitions gives an empty sentence (G-10). |
| **I-2** sidebar Tasks for the D9 "own" roles | **Fixed** (coordinator decision). `nav.ts` shows Tasks to `ALL` roles; every role now has a `tasksAccess` value, and "own" opens My tasks only. Projects stays on `WORK_ROLES`. The sidebar, nav and MobileNav tests are updated. |
| **I-3** | **Fixed.** The Portal Admin home lists their own tasks: D9 "own", seed 1, CI e2e `my-open` matches SQL. The unit overdue tile is no longer a link, with a `TODO(P1-T14)`. The test-file name in the `data.ts` comment is corrected. |
| Sidebar unread dot (P1-T11 `useUnreadCount`) | **Done.** Details below. |

The unread dot:
- It shows only when the count is above 0; null and 0 show nothing (G-10). The hook's 100 cap reads "100+".
- The accessible name is "Inbox 3 unread": the visible number is aria-hidden and followed by sr-only text. When the sidebar is folded, it is a dot on the icon and the title reads "Inbox, 3 unread".
- `Sidebar.test.tsx` covers null, 0, 3, 100 and folded.
- The count comes from P1-T11's `NotificationsProvider` rows, which already passed review there. P1-T19 only reads the hook.

### D9 checks, again

- No home has "New task" or N.
- The home reads no projects, so no project value appears for the TL, DMH or OH.
- No P1-T19 code compares `tasksAccess` with `"none"`. The home now uses `tasksAccess(...) !== "own"` and `handoffsAccess(...)`, both from `tasks/_lib/access.ts`.

### Security (round 2)

- No SQL, migration or policy changed in round 2: the diff is web only, plus the spec check with no diff.
- **New UI gates are cosmetic, and RLS still decides.** This applies to the sections and to Tasks in the sidebar for every role, the Portal Admin included. Round 1 probes showed the Portal Admin reads only their own task and no alerts beyond their own, and `/tasks` "own" shows My tasks only.
- **No new data paths:**
  - `AdminHome` reuses `MyTasksSection` (`assignee_id = me`, user client, `requireMe()` first; the source-scan test still covers every loader).
  - The sidebar dot reads a client hook with no new query.
  - No service role, no new RPC, no new link built from data.
- **Redirects:** `alertHref`, `safeNextPath` and `home_page` handling are unchanged.

### New findings

None at Low or above.

- **I-6 (Info).** On a narrow screen the unread count shows only in the sidebar, not in MobileNav's bottom bar. docs/09 §2 shows the dot on the sidebar, so the coordinator asked only for that. Optional later.

### Verdict

- QA: all round 1 findings are fixed and pinned. CI is green on a17ecfb, and the full kdb suite passes apart from the known stand-in gap.
- Security: no change to the round 1 verdict.
- `kdb.sh down t19r` was run, and no review container is left. Nothing was committed; this report is the only working-tree change.

PASS
