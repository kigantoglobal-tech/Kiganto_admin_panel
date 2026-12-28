# P5-A1 build report: small database additions for the pages

Branch p5-a1, from p5-design 3b9dc5fe, 28 December 2026. Package A1 of look-pages.md (section 22, rows 1 to 4). Not committed. One migration, `20261228060000_51_page_data.sql`. No page, no `private.home_*`, no `kpi.*`, no `brand_members`.

**The coordinator first:** regenerate `web/src/types/database.ts`. Until then `web/src/lib/enums.test.ts` fails, because the spec has a new enum (`pitch_outcome`) and the generated types do not. Web checks were not run: nothing in `web/` changed.

## 1. What there is and which block it feeds

| New | Prototype block | Package |
|---|---|---|
| table `service_pitches`, enum `pitch_outcome` | Pitch buttons in the cross-sell matrix P:1302, pitch log P:1303 | B1 |
| column `handoffs.ad_creative_id` | "Ask Studio to replace" and "Asked 3 Jan" per ad P:1344 | B4 |
| `ad_replacements(p_brand_id, p_open)` | Creative replacement requests P:1395 | B6 |
| `department_deliverables(p_department, p_month)` | Planned against published P:1372; Output by service P:1394; Packages by brand P:1396 | B5, B6 |
| `sales_funnel(p_from)` | Where clients drop P:1415 | B3 |

Service catalogue, "Not taken" and the billing rules need nothing new: `services`, `contract_services_public` and `settings` are readable. Results by hour and place: C1. Refused sign-ins: not built (default of question 3).

The example rows below are real output on fictional rows.

## 2. `service_pitches` (read and written directly, RLS)

```
{"id":"a1a1...0001","brand_id":"b000...0001","department_id":"d6878ff3-...","service_id":null,"pitched_by":"a000...0008",
 "pitched_on":"2026-12-28","outcome":"declined","outcome_by":"a000...0002","outcome_at":"2026-12-28T06:05:33+00:00","note":"Next quarter",
 "created_at":...,"created_by":...,"updated_at":...,"updated_by":...}
```

| Column | |
|---|---|
| `department_id` | Required. The seven columns of the matrix are seven departments: social_media, performance_ads, seo, influencer, studio, ai, tech |
| `service_id` | Optional: one service of that department. Empty = its work in general |
| `outcome` | waiting (default), accepted, declined, cancelled |
| `outcome_by`, `outcome_at` | Written by the database. Do not send them |
| `note` | At most 2,000 characters |

- To log: send `brand_id`, `department_id`, `pitched_by` = the signed-in person, and if wanted `service_id`, `pitched_on`, `note`. To answer: update `outcome`.
- One waiting pitch per brand and department (without a service), and one per brand and service. A second gives **23505** (`service_pitches_brand_id_department_id_idx`, `service_pitches_brand_id_service_id_idx`): say "Already pitched, no answer yet".
- 22023 with detail `pitched_on` (a day after today) or `service_id` (not a service of that team, or a team that sells nothing): the message can be shown.
- Brand, department, service and author never change. A cancelled pitch does not change. Accepted and declined can be corrected, also back to waiting.

| | Founder, Business Head | Head of Sales | the brand's Account Manager | Finance | everybody else, Sales Ops too |
|---|---|---|---|---|---|
| read | all | all | own brands | all | none |
| log | yes | yes | own brands | no | no |
| change | all | own pitches | own pitches, while the brand is theirs | no | no |

Nobody deletes one: there is no policy and no right.

## 3. `handoffs.ad_creative_id`

Sent when the handoff is filed, together with `brand_id` and `to_department_id` = Studio. Who may file is as before.

- Refused (42501): an ad of another brand, an ad the person cannot read, another receiving team, an ad added or changed later, the brand or Studio changed later.
- One open request per ad, whoever asks: **23505** `handoffs_ad_creative_id_idx`. After a decline or done, the ad can be asked for again.
- "Asked 3 Jan" on the ads page: `handoffs` by `ad_creative_id`, under RLS. Somebody who reads the ad but not the handoff (an Account Manager, for example) does not see that Studio was asked, and gets the 23505 when they ask too. Say "Studio has already been asked".

## 4. `ad_replacements(p_brand_id uuid = null, p_open boolean = true)`

Handoffs that name an ad, soonest due first. `p_open` true: requested and accepted; false: all.

```
{"handoff_id":"a1a1...0032","status":"requested","asked_at":"2026-12-28T06:05:33+00:00","due_on":"2026-12-31","asked_by":"Isha T.",
 "from_department":"Social media","brand_id":"b000...0002","brand_slug":"test-threads","brand_name":"Test Threads",
 "ad_creative_id":"a1a1...0022","ad_name":"Ad 9002","format":null,"platform":"google","thumbnail_url":null}
```

- Rows: exactly the handoffs the caller reads, compared for the 14 roles.
- `ad_name`: the ad's name, or "Ad" and its number when the platform gave none. `format` and `thumbnail_url` can be null.
- `brand_slug`, `brand_name`: null when the caller cannot open the brand, as on the handoff page. Say so, do not leave it blank.
- No spend, no results. Accept and Done stay `accept_handoff` and the update of the handoff.

## 5. `department_deliverables(p_department text, p_month date = this month)`

One row per SOW line that this team delivers in that month, for every brand the caller can open. `p_department` is the code (`studio`, `social_media`, ...); any day of the month will do.

```
{"id":"a1a1...0062","brand_id":"b000...0001","brand_slug":"demo-foods","brand_name":"Demo Foods","service_code":"video_production",
 "service":"Video production","deliverable":"Reels","unit":"videos","planned_qty":8,"delivered_qty":8,"correction_qty":1,"total_qty":9,
 "expected_qty":0.3,"behind":false,"in_force":false,"replaced":true}
```

- `id` is the `monthly_deliverables` row (badges, alerts). `total_qty` = counted plus correction, not below 0; **null when nothing is counted yet: "Not counted yet", not 0**. `expected_qty`, `behind`: as on the brand page.
- **How to add up:** delivered = sum of `total_qty` of all rows; planned = sum of `planned_qty` of the rows with `replaced = false`. In a month in which a new version of the scope takes over, the old and the new line both carry the plan of a full month (docs/02 F6); adding both would double it.
- Studio's output: group by `service_code`. Packages: group by `brand_id`. Content: `social_media`, group by `brand_id`; look at `unit` first, a report is not a post.
- Sales Ops and somebody without a role: 42501. An unknown department: 22023. No rows: no planned line on a brand the caller opens, or a month that has not come.
- Scheduled posts and the fallback `social_accounts.posts_per_month_target` are read by B5 as they are.

## 6. `sales_funnel(p_from date = null)`

Always 12 rows, lead to active. `p_from`: deals added since that day (India); empty: all.

```
{"step":3,"stage":"c1","optional":false,"reached":6,"open_here":1,"parked_here":1,"lost_here":1,"lost_pct":25.0,"deals":7,"left_out":1}
```

| Column | |
|---|---|
| `reached` | Deals that came at least this far: the bar |
| `open_here`, `parked_here`, `lost_here` | Deals whose furthest step is this one: still going, in nurture, lost |
| `lost_pct` | lost here / (lost here + went further). Null when no deal is decided there, and at the last step |
| `deals`, `left_out` | The same on every row: deals counted, and deals left out because their history does not start at lead |
| `optional` | true for negotiation: a deal that went past it without stopping counts as having come through |

- Weakest step = the row with the highest `lost_pct`; the brief shows the sentence from 10 deals (`deals`).
- It runs as the caller, so RLS picks the deals. Duplicates are left out, and deals of Kiganto's own brands for whoever reads the brand (a Sales executive reads no brands).
- A deal that was moved back counts up to the furthest step it reached.
- Digital Marketing Head, Operations Head, Team Lead, Employee, HR, Talent, Portal Admin: 42501, not 0.

## 7. Decisions

1. **The commercial side of a brand is the row "Contracts and fees" of docs/04 §3.** So pitches are read by the rule of `can_see_brand_fees`: the four who log them, and Finance. **Sales Operations read none**, though the prototype shows them the log; their matrix shows "On" or nothing. Written as note 24, a default until the user answers.
2. The Head of Sales does not change a pitch an Account Manager logged (the task: only its author or the first two).
3. A pitch hangs on a department with an optional service, not on "service or unit": Agency has four columns in the matrix, and each of the seven columns is one department.
4. Studio does not read every ad account, so the function the brief asks for (the name of the ad) is `ad_replacements`, which gives the whole list in one read. It gives name, form, platform and picture only.
5. The share lost counts lost deals only, not parked ones and not those still going. The prototype's number took everything that had not moved on as lost.

## 8. Checks

Fresh `kdb up` of the final migration, 27 affected files, not the full suite:

```
kdb summary: files=27 tests=4959 failed_files=0
```

look/01_additions (new, 49), rls 00, 01, 02, 03, 12, 13, 15, 16, 17, 25, 26, 27, 90, 91, 92, access 03, 04, schema 00, helpers 00, triggers audit, audit_hardening, t07_attach_and_config, handoffs_blockers_decisions, tasks_handoffs_p5, studio_items, deliverables. The perf files (below) were edited after this run; the migration and the tests were not.

Mutants, 4 of 4 caught by look/01_additions:

```
update by whoever may log        not ok 12
ad of any brand                  not ok 23
deliverables of every brand      not ok 37, 38, 39
deals with an unknown start      not ok 41
```

Speed on the volume of `supabase/perf/93_volume.sql` (46 brands, 23 lines each, 6 months), worst of the 14 roles, goal 300 ms:

```
page pitch log                 7 ms
page deliverables of a team  204 ms
page ads to replace           35 ms
page sales funnel             72 ms
```

`python spec/spec.py`: `ok: 123 tables, 1827 columns, 75 enums, 117 KPIs, 46 alert rules, 30 notification kinds, 41 import templates, 2842 schema tests`.

## 9. Files others touch too

- `spec/spec.py` and what it generates (L5 rebases on this).
- Pinned counts and lists: rls/02, 03, 27, 90, triggers/audit, triggers/audit_hardening, access/03 (two lines more). 122 tables became 123, 366 policies 369. C1 will change the same numbers.
- `supabase/perf/93_volume.sql` (rows for the new reads) and `94_page_statements.sql` (4 statements, `\set part page`). L3 edits 94 as well.
- docs/02 F3, F6, F9; docs/04 §3 (row Pitches, note 24). docs/09 and the training pages say nothing yet: the pages are not built.

## 10. Open

- `department_deliverables` calls `private.home_brands()` (read only). If L3 renames it, this breaks; look/01_additions shows it.
- Look-pages wants "Done (needs the item)" for a replacement. The database does not ask Studio to name the item that replaced the ad. B6 can hand it over the usual way (F13), or it needs one more column.
