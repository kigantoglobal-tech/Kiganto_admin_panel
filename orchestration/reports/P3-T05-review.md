# P3-T05 review: security and QA, round 1

Independent review of commit 05120f8 (89 migrations), from an exported copy, because the main branch was merged into the worktree meanwhile. `33_content.sql` is the same file at the merged head f82b5d7. No code was changed. Private database `kdb-t305r`, removed at the end. No call to a platform, no account, no `.env*` file. Lines are those of 05120f8. "Content SQL" is `supabase/migrations/20261226180000_33_content.sql`.

**Result: FAIL.** The gate holds on all routes but one. A Team Lead can put unchecked words behind an old QC (M-1). People who made what goes out can pass its QC (M-2). A QC record can hold a yes to a question nobody was asked (M-3). `posts_behind_plan` gives wrong counts in two normal situations (M-4). `openFirst` is still missing, so 40 accounts do not work (M-5). All five are small to repair.

## 1. Security

### Medium

**M-1. New words go out with the old QC.** Content SQL:288 and :337.
Steps, as the Team Lead (the Digital Marketing Head too) by direct API access:
1. Take a published post with a passed QC.
2. In one update: `status = 'scheduled', published_at = null, caption = 'UNCHECKED WORDS', format = 'carousel'`.
3. Result: `scheduled`, QC still there, passed by the other lead, for the old words. The version went up to 2.
4. The employee marks it as published. Result: `published`, QC passed, and no `qc_skipped` alert is possible, because that rule looks for an empty `qc_passed_at`.

A changed `asset_url` (as the Digital Marketing Head) and a job with the service role gave the same result.
Cause: the "live post" rule stops only when the new `published_at` is still filled, and the clearing block runs only when the old one was empty. The page does not offer this; the database allows it.
*Fix:* refuse `v_changed` whenever `old.published_at` is not null, for signed-in people, or clear on `v_changed` when the new `published_at` is null. Do the second for every writer. Add the case as a test.

**M-2. People who made what goes out pass its QC.** Content SQL:278-285, :318; `content_item_reviewers`:653.
- *The Studio item.* A Team Lead owns a film in Studio with its files. An employee puts it on a post. The same Team Lead passes the post's QC. Tried with the Social Team Lead and with a Studio Team Lead who is on the brand: both `done 1`. The page names them as able to do it. Files changed after the link is made do count.
- *Format and account.* A Team Lead changes the format and the account, then passes QC. The spec says `worker_ids` holds everyone who "changed what goes out", and `content_version` counts both as that.

docs/02 F11 and docs/04 note 10 say someone who worked on it does not check it.
*Fix:* also refuse the Studio item's owners since production began and whoever put in its files (Studio keeps them already for its own rule), and add the person to `worker_ids` on every `v_changed`. The same in `content_item_reviewers`.

**M-3. A checklist changed after it was ticked stores answers to other questions.** Content SQL:127-151; `web/.../content/_lib/model.ts:185`; `_components/forms.tsx:382`.
The answers are compared by the point's code and the checklist's id, never by the questions. Tried: lead A opens the form, lead B changes the question of `spelling` to "Client gave written consent for the faces shown", A presses Pass QC. Stored: that new question, answer yes.
The panel's own editor can do this too. A code is the first 34 characters, so "The client gave written consent for the faces" and "... for the prices and the offer" have one code. Questions in Hindi get `point`, `point_2`, so another order or a new line gives an old code to a new question. In a web test the open form also kept its tick while the question above it changed.
*Fix:* send the checklist's `updated_at` (or the questions) and refuse when it moved; put it in the form's `key`; never reuse a code for other words.

### Checked and right

| Checked | Result |
|---|---|
| Gate by status, insert, upsert, typed QC time, service role, table owner, new words with a move forward | Refused |
| Two people: QC while the caption is being saved; the client's answer while it is being saved (two real sessions) | Both refused, nothing half done |
| QC by someone who left | 0 rows, not named |
| QC by a stand-in for the Team Lead: employee, Digital Marketing Head, Account Manager; by Founder, Business Head | Refused |
| 14 roles, read, insert and update on posts, accounts, daily figures, checklists | As docs/04. Delete: refused for all 14 on all four |
| Columns the database fills (9 tried by 14 roles) | Refused or ignored |
| Account Manager | Reads, records the client's answer, changes nothing else. Matches docs/04 ("S" is read). Nothing in the pages used the wider right |
| Checklists | Only Team Leads write, of any department, as the spec says |
| Account or Studio item of another brand on a post | Held by the untouched policy (`can_link_content`); read, not tried |
| New functions | `search_path` fixed on all; `social_sync_*` only for the service role, refused to all 14; anon reads nothing |

**`private.guard_content_items` compared line by line with P1-T04b's:** the insert rule for owner and "wrong post" is kept word for word, but now runs after `can_edit_brand_work`; whoever fails that is refused by the policy. The two lines that stamped `qc_passed_at` became a refusal on insert and the QC step on update. The early return for jobs is gone, on purpose, for the gate. Nothing else was in the old one, so nothing is lost.

**sync-social**

| Checked | Result |
|---|---|
| Tokens (7 made-up ones) in addresses, logs, saved places, errors, rows, answers: 462 runs, 3 connectors, 11 kinds of failure | Not found |
| Requests | Only to the five named hosts, always with redirects refused |
| Paging | A `next` to another host is never followed. A cursor that is a link, or holds the system user's or the Page's token: refused |
| `LIVE_CALLS` off | 0 requests (builder's test, run again) |
| One account's numbers under another brand | A post of another account or brand, and one without an account, stay untouched. Ids inside a row are ignored. One platform id on two accounts: 23505 |
| Text and links of platforms | Shown as text; only https links become links |

## 2. QA

### Medium

**M-4. `posts_behind_plan` counts wrongly in two normal situations.** `20261226181000_09_alert_rules_social.sql:63` and :68.
- *An account entered during the month.* Entered on 20 March with 30 posts a month: the same day "Posts behind plan: 18 behind on Instagram. 18 planned this month until yesterday, 0 published." docs/08 step 5 has the team enter every account at once, so the first days bring one such alert for each account with a plan. A brand that starts mid-month gets it too. It lasts until the next month.
- *Posts without an account.* The account is optional, the new post form does not ask for it, and a post can be published without one. Five posts planned, five out, no account chosen: the brand is 5 of 5, and Instagram is "4 planned, 0 published". Such posts never get figures either, and the page says they come the next night.

*Fix:* count the plan from the day the account was entered (or a start date through the spec); ask for the account before a post is scheduled.

**M-5. 40 accounts do not fit, and the merge did not bring the remedy.** `supabase/functions/sync-social/social.ts`, `socialConnector()`.
Real runner, 1.2 s a request, 24 runs a night, six nights, half Instagram and half Facebook, all new:

| Accounts | This commit, oldest "good up to" | With P3-T02's runner and `openFirst` |
|---|---|---|
| 20 | 20.3 h | 18.0 h |
| 30 | 20.3 h | 19.0 h |
| 40 | never good in six nights | 20.0 h |

The limit is 30 h. A late social job also makes Meta count as out of date, which holds back the ads rules. The builder said `openFirst: true` is needed (merge note 1). P3-T02 is merged into this branch now and the line is still not there.
*Fix:* add it for the three connectors, and correct the comment in `14h_social_cron.sql`.

### Low

- **L-1.** An empty post can pass QC: no caption and a Studio item without files (even a cancelled one) went on to the client. The check asks only for a linked item. Files added later clear the QC. Content SQL:321.
- **L-2.** Pasted addresses become wrong handles: `facebook.com/profile.php?id=...` gives `profile.php`, `facebook.com/people/Name/...` gives `people`, `fb.com/name` gives `fb.com`. Take the id or refuse. Content SQL:55-60, :606.
- **L-3.** What was planned for the last day of a month and did not go out never raises an alert, because the new month starts from nothing at 10:00. A post of June that goes out in July counts for July and hides one that is missing.
- **L-4.** A metric that Meta retires stops the account at that step: followers go on, days and posts do not. It is said ("The last sync failed"), but since such an account holds back "good up to", one of them makes all of Meta out of date.
- **L-5.** LinkedIn 403 on a later request marks the account "Access was taken away" (L-3 of the P3-T02 review, there for Meta).
- **L-6.** docs/08 for someone who is not a developer: YouTube step 2 and LinkedIn step 3 say "sign in and allow" but not where or how a refresh token is made. LinkedIn has no step for setting up the connection in the panel. None of the three says that `LIVE_CALLS` must be on. Meta step 3 does not say that the app has to be assigned to the system user. The rest is clear and in the right order.
- **L-7.** The month and week table has no remark and alert badges (G-15); the list and the post have them.
- **L-8.** Caption and checklist fields are 2 lines high (`saved-form.tsx:164`); ten points cannot be read in that.
- **L-9.** A Team Lead can take the last checklist out of use by direct access. No QC can pass then; the pages say so.
- **L-10.** Two rules have no test (see mutants).

### Acceptance

| Criterion | Result |
|---|---|
| F11 e2e: cannot schedule without QC | Spec read line by line against pages, form names, fixtures and the database: no mismatch found. Not run (GitHub does). The rule itself: M-1 |
| Calendar, `qc_templates`, gate trigger, two alerts, `sync-social` | Built; findings above |
| Q-21 | Default used: 10 general points, marked `TODO(Q-21)` |

### Other checks

- **Calendar:** month, week and list for the end of February in 2026 and 2028, the change of year, and months of 5 and 6 weeks; 00:00 and 23:59 in India fall on the right day.
- **Moving and copying:** another time keeps QC and approval. There is no drag and drop and no copying; no document asks for them.
- **Planned counts:** the day changes at 10:00, midnight posts count for the right day, a February with 12 a month, paused brands ask nothing. Holidays are not looked at: the plan is per month, by calendar days. docs/02 says the same.
- **Alerts:** raise, dedupe, escalate and clear by the builder's 33 tests, run here.
- **Figures:** not sent stays as it was, 0 stays 0, a corrected lower number replaces, a second run writes nothing, a deleted post keeps its last figures, a renamed profile keeps its id and gets the new handle unless that is taken.
- **One platform failing:** three separate jobs; in the Meta job the other account was read each time.
- **Platform pages read** (documentation only): the six Instagram metrics are still listed for a day; LinkedIn says a post missing from the answer has 0, so that 0 is right.
- **Pages:** 5 forms refused with every field kept; a second press sends nothing; empty, failed and no-access states; `requireMe()` in every page, read and action. Everything in the calendar is a link, a native field or a button, so the keyboard reaches all of it. Long words break by their classes; 375 px was judged by reading.
- **Changed pins:** all intended. The Account Manager's cells got stricter, none got wider. `alerts/10` replaces the real jobs inside a rolled-back transaction.
- **The P3-T02 review's faults:** the first read is judged by a finished read (right); one account in two spellings is refused (right); 40 accounts: M-5; the false alert while access is awaited is gone with P3-T02's runner (tried: `no_accounts`).

### Numbers

- pgTAP, the builder's files: 20 files, 4902 tests, 0 failed (`triggers/content_items` 140, `alerts/11` 33, `integrations/05` 44, `rls/16` 81, `alerts/10` 38, and 15 files with changed pins or shapes, 4566).
- Function tests, Node shim: sync-social 20 passed, `_shared/runner` 33 passed, 0 failed.
- Web: 128 files, 1916 tests passed (1912 and 4 of mine); typecheck clean. `clientconst.py`, `linkscan.py`, `clientserver.py`: 0 found. `python spec/spec.py`: no change.
- Mutants, 4, none in the worktree: figures matched without the account: caught, 2 tests. A move without the status the page showed: caught, 1 test. A stand-in who worked on the post answers for the client: **survived**. New Studio files also touch posts that are live: **survived**. The code is right in both; the tests do not hold it (L-10).

### Not checked

- The merged head, except that `33_content.sql` is unchanged and `openFirst` is missing. The full pgTAP suite, `pnpm build`, lint, Deno's own check and the browser test (GitHub).
- Pages in a real browser: real 375 px, axe.
- Anything against a real platform. M-5's times rest on 1.2 s a request.
- The CSV import of posts and accounts, which has no page for it here.

FAIL
