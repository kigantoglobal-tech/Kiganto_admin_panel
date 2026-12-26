# P3-T07 build report: Influencer

Branch `p3-t07`, from p1-foundation 56beece. Not committed. The e2e spec is written, typechecked and linted, **not run**. Pages were not opened in a browser.

## What was built

- `/agency/influencers`: four lists as tabs, with their filters in the URL.
  - Creators: sector, platform, reach (followers in bands, plus "Not recorded").
  - Outreach: follow-up due, waiting, replied, closed.
  - Campaigns: by status.
  - Usage rights: ended, ending within 30 days, end date not recorded.
- `/creators/new`, `/creators/[id]`: profile, rate card, contact details, campaigns, outreach log with replies, follow-ups and outcomes.
- `/campaigns/new`, `/campaigns/[id]`: details, creators, fees agreed so far (missing fees are counted, never added as zero).
- `/campaigns/[id]/creators/[entry]`: the next step, deliverables and dates, fee, live post with disclosure and results, usage rights.
- 28 draft sectors as reference data, `TODO(Q-16)`. None were seeded before. The names are the prototype's. Edit `SECTORS` in `spec/spec.py`, then run it. The Portal Admin may also write sectors.
- No alert rule: neither the spec nor docs/03 defines one for this module.

## Database

Migration `20261225170000_30_influencer.sql`. No policy was changed.

- New column `creator_outreach.follow_up_on`; a creator is in a campaign once; https-only links; limits on numbers and statuses. Campaign status gains `cancelled`, because nothing is deleted.
- `guard_creators`: one spelling of the handle; the score and "do not use" are not the Employee's; the last contact day comes from the log.
- `guard_creator_outreach`: who, whom and when never change; an outcome ends the follow-up.
- `guard_influencer_campaigns`: a campaign stays on its brand.
- `guard_creator_stage`: the pipeline of docs/02 F13. A contract needs a fee (0 allowed), approval is the Team Lead's, live needs the link. An approval falls when the content goes back; the disclosure check falls when the link changes.
- **Gap closed.** The Account Manager could change every column of a creator in a campaign except the fee and the checks (due day, live link, rights, results). Now only the client's answer, as the spec says.

## Contact details

Email and phone are read only through `creators_public`, after `can_see_creator_contacts()` says yes: the Influencer department, DMH, Business Head, Founder. The others read "Your role does not see contact details". The outcome, deliverables, objective and tag fields refuse text that looks like an email address or phone number (web form only, not the database). pgTAP checks that no audit entry, notification or alert holds them.

## Gates (pasted output)

Fresh `kdb.sh up`, then `all`:

```
FAIL auth/session_check.test.sql plan=41 ok=40 not_ok=1 errors=0
not ok 10 - sign-out: the session's refresh tokens went with it
kdb summary: files=114 tests=12007 failed_files=1
```

The one failure is the known gap of the stand-in database. New file `triggers/influencers`: 81 tests, with all 14 roles plus an Influencer Team Lead and Employee.

Web: typecheck, lint, format:check, test and build exit 0. The build ran before the last test file (`_lib/data.test.ts`) was added; no page code changed after it.

```
 Test Files  111 passed (111)
      Tests  1637 passed (1637)
```

`python spec/spec.py`: no diff on a second run.

Mutants, 4 of 4 caught: the approval kept after content goes back; the Account Manager's answer carrying another column; the Employee backdating received content (database); contact details loaded without asking (web).

## Shared files touched

- `spec/spec.py` and what it generates (docs/05, docs/06, `spec/schema.*`, `supabase/seed/reference.sql`, `schema/00_spec_columns`).
- Pins: `rls/02`, `rls/27` (4 new guard triggers); `rls/30` to `rls/43` (`sectors=all`). P3-T08 changes the same lines.
- Expectations changed on purpose: `rls/16` (the DMH no longer moves a campaign to another brand; accepted follows submitted), `rls/28` and `rls/qa_p1t04b_probes` (steps in order, the Account Manager's columns).
- No shared web file.

**Types must be regenerated** (`creator_outreach.follow_up_on`). The code compiles before that through casts marked in comments.

## Limits found (access not widened)

1. An Influencer **Employee** sees and edits campaigns only on brands they are assigned to (`can_edit_brand_work`), the same as Studio.
2. The **Account Manager** has no Influencers link in the menu (docs/09, pinned in `nav.test`), so they need a link to record the client's answer.
3. The **DMH** cannot set the fee, approve content or confirm the disclosure: the existing guard gives these to Team Leads. P2-T11 must change that guard for the Business Head and the Founder too, and `teamLead` in `_lib/data.ts`.
4. Creators are not a remark record type. Their remarks sit on the Creators page, so opening one creator's badge shows that page's whole conversation. Campaign remarks sit on the brand, anchored to the campaign.
5. The Influencers tab on the brand page is still off (outside this task's paths).
6. A sector dropped from the list stays in databases that already have it.

## Decisions needed

1. Q-16: the real 28 sectors.
2. Creator fees, rate cards and budgets: docs/04 §6 does not list them as hidden, so everyone who reads the campaign or the creator sees them, Employees included. Is that wanted?
3. Should the Account Manager get an Influencers link in the menu, as for Studio?
4. An Employee may also record the client's answer and mark a creator paid (the spec lets Employees fill the status). Keep it?
