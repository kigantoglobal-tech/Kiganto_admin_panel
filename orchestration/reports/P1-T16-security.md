# P1-T16 security review, round 1

Scope:
- migration `20261223176000_08_handoffs_blockers_decisions.sql` (`public.promote_thread`, `private.promote_open`, `private.promote_close`, `private.work_blockers_stamp`);
- the `/blockers`, `/handoffs` and `/decisions` Server Functions and pages;
- `PromotePanel.tsx`, and the `Conversation.tsx` and `model.ts` changes.

Head **90593b1**. The uncommitted edits that appeared in the worktree at 23:39 IST (spec,
Conversation, PromotePanel) are not reviewed here.

All database evidence comes from my private kdb (`kdb-t16r`), with each probe in a rolled-back
transaction. I ran the probes on the head SQL and again on the composed tree: P1-T14 round 2 plus
P1-T04b round 3 (`git show p1-t04b:…05c`, byte-identical to the copy in P1-T14's worktree), plus T16.
`kdb.sh all` on head gave `files=59 tests=5022 failed_files=1`; the only failure is the known stand-in
gap `auth/session_check` #10.

## Findings

### M-1 (Medium): the leak check fails open for people who have never signed in

- **What happens:** `promote_close` compares two reader lists built by `threads.record_readers`. Both lists contain only people with `auth_user_id is not null`. Anyone who has never signed in is in neither list, so they are never checked.
- **Evidence:** probe P9, on head and on the composed tree.
  - Sales staff (03 to 08) have no auth user. The BH promotes the TL's message on KG-1001 into a task for the sales executive in Sales: `task KG-1041 true`.
  - Then the sales executive signs in for the first time. They read the task description, which is the remark's text (`QA secret line one`), and they read 0 of the remark's messages.
  - The builder's own leak test refuses the same call only because the sales executive is already signed in there.
- **Impact:** text from a remark reaches people who cannot read that remark. Exposure is widest at go-live, when most staff have not signed in.
- **Why not High:**
  - The caller already reads the remark and could type the text into a task by hand. The check guards against accidental exposure; it is not a privilege boundary.
  - It only triggers when the caller picks an assignee or department outside the remark's readers.
  - The new task is still filed under the tasks rules, as the caller.
  - The same limit applies to decisions (Founder and BH people without an auth user are skipped). Those people read nearly everything, so the risk there is small.
- **Fix, one of:**
  - Evaluate every person with access, whether or not they have signed in. This needs a `person_sees` variant keyed on the person rather than the auth user.
  - Refuse when anyone who would read the new task has no auth user.
  - Compare scope structurally: the task's department and brand must be inside the remark record's readership.

  Then add a pgTAP test where the reader has never signed in.

### L-1 (Low): the private steps can be called directly from SQL, but not through the API

- `authenticated` has USAGE on schema `private` (P1) and EXECUTE on `promote_open` and `promote_close`. This is needed because the invoker RPC calls them as the caller.
- They cannot be reached through the Data API, which exposes only `public` and `graphql_public` (`supabase/config.jsonc`).
- If they were reached, they would still hold:
  - `promote_open` returns the message body only after `can_see_message`. HR on a remark it cannot read gets 42501 (P2).
  - `promote_close` links only a record the caller filed in the same transaction (`created_by = me`, `created_at = now()`, still `manual` with no `source_ref`). The builder's test pins this.
- No action needed. Keep `private` out of the exposed schemas.

### L-2 (Low): the advisory lock key, and whether a collision matters

- **The key:** `hashtextextended('promote_thread:' || message || ':' || kind, 0)`, a 64-bit hash of a namespaced string. The task and decision keys of the same message differ (P12).
- **Other users of the same single-bigint key space:** `import_start`, `import_rows`, `alerts.run` and `private.next_task_key` (P12b).
- **Effect of a collision:** a collision, about 2^-64 per pair, only makes one transaction wait for an unrelated one. It cannot merge two promotions.
- **Why the result stays correct:** idempotency rests on the system line read after the lock, which is a new snapshot per statement in READ COMMITTED.
  - Race test: session A promotes and holds its transaction 6 s. Session B blocks, then returns the same `KG-1041` with `created=false`. Result: one task and one line.
- **Residual:** the guarantee assumes READ COMMITTED. Under REPEATABLE READ, B would not see A's line. PostgREST uses read committed.
- **Optional hardening:** use the two-int form with a fixed class id, `pg_advisory_xact_lock(<class>, hashtext(…))`, so promote locks cannot collide with the other lock users.

### L-3 (Low): the "use server" check is a regex

- The round 1 fix holds: `blockers/actions.ts`, `handoffs/actions.ts` and `decisions/actions.ts` export only async functions and one `interface`. The schemas moved to `decisions/_lib/schema.ts`, which has no `"use server"`.
- The unit test matches `^export\s+(\w+…)`. It catches `export const`, but it would miss `export { x }` and re-exports.
- Next's build would still fail on those, so this is acceptable as is.

### Info: checks that passed

- **Reading a remark the caller cannot read:** blocked. Both definer steps check `can_see_message`, which is a definer function keyed on `current_person_id()` and not on RLS. A hidden message and a missing one give the same 42501 text, so existence does not leak.
  - Promoting a removed message is refused (P6b), and so is a cancelled remark (P6c) and a system line (P5b).
- **Promoting another person's message:** allowed by design to any reader of the remark (docs/03 §3). The record is filed in the caller's name, under the target table's rules, and the system line names the caller. There is no escalation:
  - an employee cannot file a task for the TL (P4c, RLS);
  - an employee cannot raise a decision (P8e);
  - a non-Founder, non-BH decider is refused (builder test, and P1-T04b's `guard_decisions` when composed).
- **Creating a record in a unit or brand the caller cannot write:** not possible. The insert runs as the caller (invoker), so `tasks_insert`, `can_write_task_columns`, guard_tasks (05c) and P1-T14's flow apply.
  - A TL filing into Sales is refused (P11).
  - The Founder is refused (P3: RLS on head; F6 "do not file tasks" when composed).
  - The definer step adds only `source`, `source_ref` and the system line. Values copied from the thread (brand, project, department) are re-checked by the insert policy.
- **Forging the system line:** not possible.
  - A person inserting `kind='system'` is refused by the policy ("Only plain messages can be written…", P5c).
  - Editing a system line, flipping a message's kind, or adding link-shaped attachments: permission denied (P5d to P5f).
  - The idempotency lookup reads only `kind='system'` and `system_event='promoted_<kind>'` lines.
  - The UI renders a link only for system lines, and only for `^/(tasks|decisions)/[A-Za-z0-9-]{1,64}$` (`systemLinkOf`). `/decisions` finds a decision's remark only through promoted lines read under RLS.
- **The record is the caller's (G-05):**
  - Every page and Server Function calls `requireMe()` and the cookie client `@/lib/supabase/server`.
  - `PromotePanel` calls the RPC through the browser client as the user.
  - No `service_role` string or admin client is in `web/src`. The secret grep over the new files is clean.
- **XSS:** the new files render text only. They have no `dangerouslySetInnerHTML`. Record links are `encodeURIComponent(key)` or a UUID. Decision context (which includes the remark's link path) is shown as `whitespace-pre-wrap` text and is not turned into links.
  - Error text shows only fixed sentences mapped from the database's fixed messages (`promoteErrorMessage`, `registerErrorMessage`; G-06).
- **`blockers.resolved_at`:**
  - The trigger is invoker and acts for `authenticated` only. Typed values are replaced on insert and update (P10a to P10c; M4 killed).
  - The owner path (seed, import) keeps its explicit value (P10d).
  - The trigger's EXECUTE is revoked from public, anon and authenticated.
- **Definer hygiene:**
  - Both definer steps pin `search_path = public, pg_temp` and qualify names.
  - Grants: anon has nothing; authenticated can run `promote_thread` (builder's test #39 and #40).
  - Error messages carry fixed text only.
- **Decision readers:** the leak check's decision side (signed-in Founder and BH, plus the caller) matches `can_see_decision_row` (Founder, BH, the raiser in a raiser role). Apart from M-1, there is no other reader.
- **G-02, G-17:** no table, no policy and no delete. The only DDL is functions and one trigger.

Mutants (4, all killed by the builder's file): leak check disabled, a decision from any remark, the
idempotency lookup disabled, a typed `resolved_at` kept. Details are in P1-T16-qa.md section 3.

No High findings. M-1 should be fixed in round 2, or accepted by the coordinator with a test that
pins the chosen behaviour.

PASS
