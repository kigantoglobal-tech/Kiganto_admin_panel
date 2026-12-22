---
description: Change the Kiganto OS data model, KPIs or alert rules safely through spec/spec.py
argument-hint: "<what to change, e.g. add column brands.instagram_handle filled by AM>"
---

Requested change: `$ARGUMENTS`

1. Edit `spec/spec.py`: the table line (`name: type flags @who -- meaning`), the KPI (`K(...)`) or the alert rule (`A(...)`). Keep the `@who` filler accurate. Add `imp` if the column belongs in the CSV template, and `pii` if it is personal.
2. Run `python spec/spec.py`. It must print `ok`. Fix any `SPEC CHECK FAILED` lines.
3. If a table or column changed, create a **new** migration with `supabase migration new <nn>_<topic>` that makes the same change, including RLS for new tables. Never edit an old migration.
4. Run `supabase db reset` and `supabase test db` (the `00_spec_columns` test must pass), then regenerate the types.
5. Report:
   - what changed in the spec;
   - the generated files that changed (`git diff --stat`);
   - the migration file;
   - the real test output.
