# P5-SHEETS, fourth look (V-1 to V-5): where the work stands

29 December 2026, finished. Order: `P5-SHEETS-review-4.md` (in the worktree `wt/p5-rev2`) with the decisions of the coordinator. Branch `p5-sheets`, on top of p5-design `7882a6dc`. Nothing pushed.

Everything in the database is in one new migration, `supabase/migrations/20261229050000_55_sheets_fourth_look.sql`. No older migration is changed, and none may be: 208 are installed in the real database. The new one checks by md5 that the functions it replaces are those of the files before it. It is installed nowhere but in the private test database, so it may still be edited.

| | State | Decided, and why |
| --- | --- | --- |
| V-1 | code done, tests pass | `private.sheet_visible` runs with the rights of whoever asks, so row security answers and no rule exists twice. Questions only of a tab that runs and whose person has the role of the take-over. A record out of sight is not named; the Founder or the Business Head can say "another one", so the row is not stuck. Rows of an old tab only go to a tab of the same person. The rows of a tab (`sheet_rows`) are also closed to a person who got another role |
| V-2 | code done, tests pass | "this one" for a record another line has by now is asked again and names that line; never saved as new |
| V-3 | code done, tests pass | money that another connected sheet has nearly the same is asked about. Client and invoice do not count for "nearly": two instalments always share them |
| V-4 | code done, tests pass | new column `sheet_rows.held_text` (hidden from signed-in people). Seed 940009 with 40 steps passes; with only this fix taken out it fails with the words of the review |
| V-5 | done | `fuzz.mjs` notes each line before a look. With an amount lost on purpose in some cases, 17 seeds: the old test noticed 0, the new one all 7 in which an amount was lost. 941005 is excused: the line was copied with its id, then the whole file was copied and connected before any look. The long run passed, see below |

Found besides: just after the panel wrote into a row, a copy with the same id above it took the record. Repaired in `sync-sheets/handler.ts`, with a test that fails without it.

## Tests and next steps

All five are done. Numbers, and the list of all `sheet_*` functions, stand in `P5-SHEETS-build.md` under "Fourth look". Next, for the coordinator:

1. Make `web/src/types/database.ts` again: `sheet_rows.held_text`, and `sheet_questions()` gives `hidden` too.
2. Merge p5-sheets into p5-design and let all groups run on GitHub.
3. Install 20261229040000 and then 20261229050000 on the real database, before the function `sync-sheets` and the page. No workbook and no heading changes.

## Where things are

- Private database: was `kdb-gsh`, taken down (`tools/kdb/kdb.sh up gsh <worktree>` makes it again).
- Background: nothing.
- Helpers, outside the repository: `C:/Users/vasum/AppData/Local/Temp/claude/s/604424612098/scratchpad/gsh/`. `part1-3.sql` are the functions as they should be, `mig.py` makes the migration of them, `a54.sh` applies it, `same.sh` compares the database with the parts, `rep.md` is the draft for the build report, `upg.py`, `w208/`, `last2/` are for the upgrade check. If the folder is gone, the migration itself is the source.
