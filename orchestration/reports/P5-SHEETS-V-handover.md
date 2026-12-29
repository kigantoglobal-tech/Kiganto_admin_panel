# P5-SHEETS, fourth look (V-1 to V-5): where the work stands

29 December 2026, second checkpoint. Order: `P5-SHEETS-review-4.md` (in the worktree `wt/p5-rev2`) with the decisions of the coordinator. Branch `p5-sheets`, on top of p5-design `7882a6dc`. Nothing pushed.

Everything in the database is in one new migration, `supabase/migrations/20261229050000_55_sheets_fourth_look.sql`. No older migration is changed, and none may be: 208 are installed in the real database. The new one checks by md5 that the functions it replaces are those of the files before it. It is installed nowhere but in the private test database, so it may still be edited.

| | State | Decided, and why |
| --- | --- | --- |
| V-1 | code done, tests pass | `private.sheet_visible` runs with the rights of whoever asks, so row security answers and no rule exists twice. Questions only of a tab that runs and whose person has the role of the take-over. A record out of sight is not named; the Founder or the Business Head can say "another one", so the row is not stuck. Rows of an old tab only go to a tab of the same person. The rows of a tab (`sheet_rows`) are also closed to a person who got another role |
| V-2 | code done, tests pass | "this one" for a record another line has by now is asked again and names that line; never saved as new |
| V-3 | code done, tests pass | money that another connected sheet has nearly the same is asked about. Client and invoice do not count for "nearly": two instalments always share them |
| V-4 | code done, tests pass | new column `sheet_rows.held_text` (hidden from signed-in people). Seed 940009 with 40 steps passes; with only this fix taken out it fails with the words of the review |
| V-5 | done | `fuzz.mjs` notes each line before a look. With an amount lost on purpose in some cases, 17 seeds: the old test noticed 0, the new one all 7 in which an amount was lost. 941005 is excused: the line was copied with its id, then the whole file was copied and connected before any look. The long run passed, see below |

Found besides: just after the panel wrote into a row, a copy with the same id above it took the record. Repaired in `sync-sheets/handler.ts`, with a test that fails without it.

## Tests that passed

On the private database with 208 migrations and the functions of the new one applied over them:

- `sheets/04_rights` (new) 48. Before the change 26 of its then 41 cases failed; some of those for faults of the test itself, corrected since.
- `sheets/01_live` 131 seen as passed and none failed, `02_all_kinds` 53, `03_review` 181. These ran before the last two changes of `sheet_rows_take` (exact match on a record out of sight; an answer "this one" about such a record) and have to run again.
- sync-sheets 27 (Node shim, not Deno). The page 21; typecheck, lint and format clean.
- Random test: seeds 1-100 and 940009 with 40 steps, 930001-930040 with 60, 941001-941040 with 50, 970001-970003 with 150 rows: 184 seeds, each for payments and tasks, none failed. After it only `sheet_questions` and `private.sheet_texts` were changed (read once for each question).
- Upgrade: a database with 208 files and committed rows, a question and a held line in it; 040000 and 050000 on top. The answer given in between counts, the held line keeps its words. 050000 without 040000 refuses.

## Next three steps

1. A fresh database with all files: the affected pgTAP files (`sheets/*`, `schema/00`, `schema/03`, `rls/*` with the pin of 57 hidden columns, `triggers`, `alerts`, `imports`, `delivery/10`).
2. A few seeds of the random test and 5,000 payments with the last form of `sheet_questions`.
3. The section "Fourth look" with the list of all `sheet_*` functions in `P5-SHEETS-build.md` (draft: `rep.md`, see below); then remove this file or keep it as the coordinator likes.

`web/src/types/database.ts` has to be made again by the coordinator: `sheet_rows.held_text`, and `sheet_questions()` gives `hidden` too. No workbook and no heading changes.

## Where things are

- Private database: container `kdb-gsh` (`tools/kdb/kdb.sh up gsh <worktree>`, `down gsh`). Nothing else may be stopped.
- Background: nothing.
- Helpers, outside the repository: `C:/Users/vasum/AppData/Local/Temp/claude/s/604424612098/scratchpad/gsh/`. `part1-3.sql` are the functions as they should be, `mig.py` makes the migration of them, `a54.sh` applies it, `same.sh` compares the database with the parts, `rep.md` is the draft for the build report, `upg.py`, `w208/`, `last2/` are for the upgrade check. If the folder is gone, the migration itself is the source.
