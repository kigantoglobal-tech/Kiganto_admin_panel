# P0-T04 build report, round 1

Builder: frontend-engineer role (run by the orchestrating Claude Code session). Date: 2026-12-22.

## Changed files

All under `web/` (the task's write path, scaffold only):

- From `create-next-app@16.5.3` (`--ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm --disable-git --no-agent-feedback --yes`): `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `AGENTS.md`, `.gitignore`, `src/app/favicon.ico`, `src/app/globals.css`.
- From `shadcn@4.24.1 init -d --no-monorepo`: `components.json`, `src/components/ui/button.tsx`, `src/lib/utils.ts`, `globals.css` tokens.
- Written: `src/app/layout.tsx` (Inter as `--font-sans`, title "Kiganto OS", `robots: noindex`), `src/app/page.tsx` (empty home page), `src/app/page.test.tsx`, `vitest.config.mts`, `vitest.setup.ts`, `playwright.config.ts`, `e2e/smoke.spec.ts`, `.prettierrc.json`, `.prettierignore`, `.env.example` (names only), `README.md`.
- Edited: `package.json` (name `kiganto-os-web`; scripts `typecheck`, `test`, `test:watch`, `e2e`, `format`, `format:check`), `eslint.config.mjs` (adds `eslint-config-prettier/flat`, ignores Playwright output), `.gitignore` (`!.env.example`, Playwright output).
- Removed: the five template SVGs in `public/` (unused).

## What was done (short)

Next.js 16.5.3 App Router app with TypeScript, Tailwind 4.3, shadcn/ui (base-nova preset, lucide icons), ESLint 10, Prettier with the Tailwind plugin, Vitest 5 with Testing Library and jsdom, and Playwright 1.66 (Chromium installed). Runtime packages: `@supabase/ssr` 0.12.7, `@supabase/supabase-js` 2.120.1, `zod` 4.6.7, `react-hook-form` 7.94.0, `@hookform/resolvers` 7.0.24, `@tanstack/react-table` 9.3.3, `lucide-react` 1.94.0. No Supabase client code yet (P1-T06 writes `src/lib/supabase/**`).

Why each dependency (G-18): all are named in the task row, except `@supabase/supabase-js` (peer of `@supabase/ssr`), `@hookform/resolvers` (zod schemas in react-hook-form), `@vitejs/plugin-react`, `jsdom`, `@testing-library/{react,dom,jest-dom}` (Vitest for React components), `eslint-config-prettier` (stops ESLint and Prettier disagreeing), `prettier-plugin-tailwindcss` (class order) and `@types/node@^26` (matches Node 26 on the build machine).

## Commands run and real output

```
$ pnpm -C web lint
$ eslint
exit: 0

$ pnpm -C web typecheck
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
exit: 0

$ pnpm -C web test
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel/web
 Test Files  1 passed (1)
      Tests  1 passed (1)

$ pnpm -C web build
✓ Compiled successfully in 12.6s
  Finished TypeScript in 9.0s ...
✓ Generating static pages using 3 workers (4/4) in 561ms
Route (app)
┌ ○ /
└ ○ /_not-found
build exit: 0

$ pnpm -C web exec playwright install chromium     (Chrome for Testing 161.0.8219.4)
$ pnpm -C web e2e
[WebServer] $ next dev --hostname 127.0.0.1 --port 3000
  ✓  1 [chromium] › e2e\smoke.spec.ts:3:1 › home page loads (1.7s)
  1 passed (28.6s)
e2e exit: 0
```

`supabase test db` and the spec check: not run for this task (no database or spec change; `supabase test db` is skipped in P0 per BUILD_PLAN rule 7).

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| Scaffold with Next.js App Router, TypeScript, Tailwind, shadcn/ui, ESLint, Prettier, Vitest, Playwright, `@supabase/ssr`, zod, react-hook-form, TanStack Table, lucide | `web/package.json` dependencies and devDependencies; `components.json`; `vitest.config.mts`; `playwright.config.ts` |
| `pnpm -C web build` passes on an empty home page | build exit 0, route `/` static |
| `lint` passes | exit 0 |
| `typecheck` passes | exit 0 |
| `test` passes | 1 file, 1 test passed |

## TODO(Q-xx) defaults used

- `TODO(Q-22)` in `src/app/layout.tsx`: Inter until the brand font is decided (docs/09 §1 default).

## Notes and anything outside the write paths that is needed

- `pnpm peers check` reports ESLint 10.17.0 above the declared range of `eslint-plugin-import`, `eslint-plugin-jsx-a11y` and `eslint-plugin-react` (all pulled in by `eslint-config-next` 16.5.3, Next's own template). Lint runs clean; revisit when those plugins publish ESLint 10 ranges.
- shadcn base: the docs do not name one, so the CLI default (`base-nova`, Base UI) was used.
- `pnpm-workspace.yaml` from the template keeps build scripts off for `sharp` and `unrs-resolver` (`allowBuilds: false`); the build and lint do not need them.
- `next.config.ts` from the template enables `cacheComponents` and `partialPrefetching` (Next 16.5 defaults); kept.
- Nothing outside `web/` was needed.

---

# P0-T04 build report, round 2

## Changed files

- `web/.env.example`, `web/README.md`: the prose no longer names the key literally ("the secret service role key"), so `.claude/commands/verify.md` step 5 (`git grep -nE "service_role|SUPABASE_SERVICE_ROLE" -- web`) returns nothing (QA defect 1).
- Root `.gitattributes` (`* text=auto eol=lf`), added by the architect outside `web/**` (LOG.md): every clone gets LF, so `format:check` passes on Windows clones with `core.autocrlf=true` (QA defect 2).
- This report: dependency reasons completed (QA defect 3).

## Dependency reasons not listed in round 1 (G-18)

All six come from the two generators named in the task (`create-next-app`, `shadcn init`); none was added by hand.

| Package | From | Why it stays |
|---|---|---|
| `@tailwindcss/turbopack` | create-next-app 16.5 | Tailwind 4's loader for Turbopack; replaces a PostCSS config |
| `shadcn` | shadcn init | Its `shadcn/tailwind.css` is imported by `globals.css`; also the CLI for adding components |
| `@base-ui/react` | shadcn init (base-nova preset) | The headless primitives under the generated components |
| `class-variance-authority` | shadcn init | Variant classes in generated components (`button.tsx`) |
| `tw-animate-css` | shadcn init | Animations imported by `globals.css` |
| `cn` | shadcn init | Class merging used by `src/lib/utils.ts` (replaces `clsx` + `tailwind-merge`) |

## Commands run and real output

```
$ git grep -nE "service_role|SUPABASE_SERVICE_ROLE" -- web
nothing (passes)
```
The round 2 build did not paste the other checks (QA round 2 defect 1); they are in the round 3 section below.

---

# P0-T04 build report, round 3

QA round 2: FAIL on one Low defect in this report: the round 2 section gave no evidence for lint, format check, typecheck, unit tests and build, and lacked the acceptance and TODO sections. No code or config changed in round 3; only this report.

## Changed files

- `orchestration/reports/P0-T04-build.md` (this section; the round 2 sentence that pointed to missing output is corrected above)

## Commands run and real output

Run by the architect on branch `p0-setup` at 7ddc8ad (web/ unchanged since e9a38af). Output trimmed to the last lines of each command; exit codes are real.

```
$ pnpm -C web lint
exit 0
$ eslint
$ pnpm -C web format:check
exit 0
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
$ pnpm -C web typecheck
exit 0
$ next typegen && tsc --noEmit
Generating route types...
✓ Types generated successfully
$ pnpm -C web test
exit 0
$ vitest run
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel/web
 Test Files  1 passed (1)
      Tests  1 passed (1)
   Start at  18:40:41
   Duration  7.20s (environment 74%, setup 22%, tests 2%, import 1%, transform 1%)
$ pnpm -C web build
exit 0
✓ Generating static pages using 3 workers (4/4) in 557ms
  Finalizing page optimization ...
Route (app)
┌ ○ /
└ ○ /_not-found
○  (Static)  prerendered as static content
$ git grep -nE "service_role|SUPABASE_SERVICE_ROLE" -- web
exit 1 (1 = no match)
$ git grep -nE (CI key guard) -- web
exit 1 (1 = no match)
```

The fresh Windows-default clone (core.autocrlf=true) was checked by QA round 2: LF checkout, byte-identical CSV templates and docs/sources, and install, format check, lint, typecheck, test, build and e2e all exit 0.

## Acceptance criteria: each one with evidence

| Criterion | Evidence |
|---|---|
| Next.js App Router, TypeScript, Tailwind, shadcn/ui, ESLint, Prettier, Vitest, Playwright, `@supabase/ssr`, zod, react-hook-form, TanStack Table, lucide installed | `web/package.json`; dependency table in rounds 1 and 2 |
| `pnpm -C web build` passes on an empty home page | exit 0 above; route `/` static |
| `lint` passes | exit 0 above |
| `typecheck` passes | exit 0 above |
| `test` passes | 1 file, 1 test passed above |
| No service key or its variable in `web/` (G-05, verify.md step 5) | both greps exit 1 (no match) |

## TODO(Q-xx) defaults used

- `TODO(Q-22)`: Inter as the UI font until the brand font is chosen (`web/src/app/layout.tsx`).

## Anything outside the write paths that is needed

None.
