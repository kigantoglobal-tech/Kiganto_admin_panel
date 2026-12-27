# P5 digest build report (R3-2)

A message that failed for good on every channel is in the person's next 09:00 digest now, once. Branch p5-digest, from p1-foundation at 66f9fc60. Nothing committed. No table, column or index changes, and no function of the API changed, so the types stay as they are.

## What changed

- `supabase/migrations/20261227040000_14_digest_failed.sql`
  - New `delivery.failed_messages(person, now)`: which messages count. Nobody can call it through the API.
  - `delivery.held_back` lists them beside what a send cap held back and the escalations that wait. Marking, retries and "once" are the existing ones: an item counts as listed when the digest that listed it was sent.
  - `delivery.held_back` asks who still sees a remark for held-back items only. See Speed.
- `supabase/tests/delivery/08_digest_failed.test.sql`: 48 tests.
- `docs/03` §6, Delivery guarantees: one line.

## When a message is listed

It failed on at least one channel, was sent on none, and no channel can still send it (waiting, sending, or not looked at yet).

Not listed:

- read or done; snoozed, until the snooze ends;
- muted: every channel that failed is one the person has turned off for that kind, or the remark was muted since. Critical items go out whatever is muted, so they are listed;
- an escalation whose alert is over, as dispatch has it.

## Decisions

- **Bound: 31 days**, a rolling one, the same as for waiting escalations. At go-live nobody gets anything older. What failed within the last 31 days and is unread does come, 10 a digest. A shorter bound would lose messages over a long leave.
- **At most 50 failed ones count at a time**, the newest first; the next follow as these are listed. So after an outage the digest can say 50 when more failed. Reason: each message on a remark costs an access check of about 0.6 ms, and one call makes up to 50 digests within the 8 seconds of the Data API.
- A digest that fails lists the same items again the next day. Nothing is added by the failure, and a digest is never listed itself. An item that waits longer than 31 days drops out and stays in the inbox.
- One channel muted and the other failed: listed, because the person wanted the other one.
- No provider on any channel (`provider_off`) and given up as too late (`expired`) are not "failed" and stay as they were: inbox only.

## Speed

Measured on the private database, in a transaction that was rolled back.

| Case | Time |
|---|---|
| 60,000 unread messages of one person in 31 days, 20,000 of them failed: `held_back` | 77 to 83 ms |
| 49 people with 4,000 messages each over a year, 1 in 10 failed: all 49 | 353 ms |
| 2,000 failed replies on remarks: the whole digest of one person | 38 ms |
| 1 failed and 1,999 unread replies that were sent: `held_back` | 8 ms |

`held_back` in its old form took 1.2 s with the 2,000 replies, although only 50 were held back: it checked access for all 2,000 unread messages (`EXPLAIN ANALYZE`: `Index Scan using threads_pkey ... loops=2000`). The plan was the same for capped items before this task; that case was not timed.

## Tests

Full suite, `kdb.sh all` on a fresh `up` of the final SQL (one phrase in docs/03 was edited while it ran):

```
kdb kdb-dig ready: 159 migrations
ok delivery/08_digest_failed.test.sql plan=48 ok=48 not_ok=0 errors=0
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=188 tests=18330 failed_files=1
```

The one failure is the known gap of the stand-in.

Without the change (`held_back` without `failed_messages`): `# Looks like you failed 25 tests of 48`, among them

```
not ok 6 - Wednesday: listed
not ok 33 - Wednesday: 12, 10 listed; that digest fails for good
not ok 37 - Monday the other two, then nothing
not ok 41 - 65 failed: 10 a day until none is left
not ok 45 - the one that failed is in the digest (the review's case)
```

The other 23 say that something is not listed, or check the fixture, so they pass either way. The mutants cover those rules:

| Mutant | Tests that fail |
|---|---|
| Sent on a channel is not asked | 11, 16 |
| No 31 days | 38, 39, 40 |
| A channel that can still send is not asked | 13, 15 |
| An email muted since is not asked | 29 |

Not run: browser tests, the edge functions (not changed), the real Supabase stack.

## Left

- **The heading in the email is wrong for these.** `supabase/functions/_shared/render.ts:100` says "Notifications held back (too many in an hour)". It was wrong already for escalations that wait. Suggested: "Notifications that did not reach you by push or email". Not changed: outside the paths of this task.
- Failed replies on remarks the person can no longer see are not listed, but take places among the 50 until they are 31 days old.
- LOG.md has no entry; that is the coordinator's.

`git status --short`:

```
 M docs/03-remarks-alerts-notifications.md
?? orchestration/reports/P5-digest-build.md
?? supabase/migrations/20261227040000_14_digest_failed.sql
?? supabase/tests/delivery/08_digest_failed.test.sql
```
