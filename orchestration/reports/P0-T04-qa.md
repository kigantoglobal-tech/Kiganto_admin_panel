# P0-T04 QA report, round 1

Tester: qa-tester (independent). Date: 2026-12-22. Change under test: `18ae081..95e9f2d` (one commit, `95e9f2d Scaffold the web app (P0-T04)`, parent `18ae081`).
Environment: Windows 10 Pro 19045, Git Bash, Node v26.15.1, pnpm 12.30.1, Python 3.12.10, Playwright Chromium already installed.

How I tested:

- **Working tree** (`C:\Users\ADMIN\Downloads\admin_panel`, `HEAD` = `95e9f2d` when I started). Other sessions committed `aa0eb12` (P0-T03) and `b78e954` (P0-T05) while I was testing. `git diff --name-only 95e9f2d b78e954 -- web` is empty, so `web/` was the same in every run.
- **Clean clone** of the repository at `95e9f2d`, made in my scratchpad with `pnpm install --frozen-lockfile`. This shows the commit is self-contained and reproducible. I ran `python spec/spec.py` only in this clone, so the working tree's `supabase/` was never touched. I did not touch Docker or `supabase/`.
- I did not change any tracked file. I wrote only this report and one screenshot, `orchestration/reports/P0-T04/home.png`. I added no test under `web/e2e/`; probe scripts stayed in my scratchpad.

## 1. Write paths (G-01)

```
$ git diff --name-only 18ae081 95e9f2d
orchestration/reports/P0-T04-build.md
web/.env.example
web/.gitignore
web/.prettierignore
web/.prettierrc.json
web/AGENTS.md
web/README.md
web/components.json
web/e2e/smoke.spec.ts
web/eslint.config.mjs
web/next.config.ts
web/package.json
web/playwright.config.ts
web/pnpm-lock.yaml
web/pnpm-workspace.yaml
web/src/app/favicon.ico
web/src/app/globals.css
web/src/app/layout.tsx
web/src/app/page.test.tsx
web/src/app/page.tsx
web/src/components/ui/button.tsx
web/src/lib/utils.ts
web/tsconfig.json
web/vitest.config.mts
web/vitest.setup.ts

$ git diff --stat 18ae081 95e9f2d -- . ':!web'
 orchestration/reports/P0-T04-build.md | 78 +++++++++++++++++++++++++++++++++++
 1 file changed, 78 insertions(+)
```

Only `web/**` and the build report changed. No build output was committed. `git check-ignore -v` shows that `web/.next`, `web/test-results`, `web/next-env.d.ts`, `web/tsconfig.tsbuildinfo` and `web/node_modules` are all ignored by `web/.gitignore`. Result: **pass**.

I checked the generated config against the cached `create-next-app@16.5.3` template and generator in the pnpm dlx cache:

- The generator writes `cacheComponents: true`, `partialPrefetching: true` and the `@tailwindcss/turbopack` CSS rule into `next.config.ts`, and drops `postcss.config.mjs` when Turbopack is used. These are template defaults, as the builder reported.
- `tsconfig.json` differs from the template only in `@/*` → `./src/*`, because of `--src-dir`.
- `eslint.config.mjs` adds only `eslint-config-prettier/flat` and the Playwright output ignores.

## 2. Packages from the task row: present and installed

```
$ pnpm -C web list --depth 0
kiganto-os-web@0.1.0 C:\Users\ADMIN\Downloads\admin_panel\web (PRIVATE)
│   dependencies:
├── @base-ui/react@1.10.0
├── @hookform/resolvers@7.0.24
├── @supabase/ssr@0.12.7
├── @supabase/supabase-js@2.120.1
├── @tanstack/react-table@9.3.3
├── class-variance-authority@0.7.1
├── cn@0.5.2
├── lucide-react@1.94.0
├── next@16.5.3
├── react@19.3.1
├── react-dom@19.3.1
├── react-hook-form@7.94.0
├── shadcn@4.24.1
├── tw-animate-css@1.5.0
├── zod@4.6.7
│   devDependencies:
├── @playwright/test@1.66.1
├── @tailwindcss/turbopack@4.3.3
├── @testing-library/dom@10.4.2
├── @testing-library/jest-dom@8.0.0
├── @testing-library/react@16.3.3
├── @types/node@26.6.12
├── @types/react@19.3.4
├── @types/react-dom@19.3.0
├── @vitejs/plugin-react@6.3.1
├── eslint@10.17.0
├── eslint-config-next@16.5.3
├── eslint-config-prettier@10.2.0
├── jsdom@31.3.0
├── prettier@3.10.3
├── prettier-plugin-tailwindcss@0.8.1
├── tailwindcss@4.3.3
├── typescript@5.9.3
└── vitest@5.1.2
33 packages
```

| Task row item | Where | Installed |
|---|---|---|
| Next.js App Router | `next` 16.5.3; `src/app/layout.tsx`, `src/app/page.tsx` | yes |
| TypeScript | `typescript` 5.9.3, `tsconfig.json` (strict) | yes |
| Tailwind | `tailwindcss` 4.3.3 + `@tailwindcss/turbopack`; `globals.css` `@import "tailwindcss"` | yes |
| shadcn/ui init | `components.json` (style `base-nova`, `iconLibrary: lucide`, `utils: @/lib/utils`), `src/lib/utils.ts` (`export { cn } from "cn"`), `src/components/ui/button.tsx`, shadcn tokens in `globals.css` | yes |
| ESLint | `eslint` 10.17.0 + `eslint-config-next` 16.5.3 | yes |
| Prettier | `prettier` 3.10.3 + `prettier-plugin-tailwindcss`, `.prettierrc.json`, `.prettierignore` | yes |
| Vitest | `vitest` 5.1.2, `vitest.config.mts` (jsdom), `vitest.setup.ts` | yes |
| Playwright | `@playwright/test` 1.66.1, `playwright.config.ts`, `e2e/smoke.spec.ts` | yes |
| `@supabase/ssr` | 0.12.7 | yes |
| zod | 4.6.7 | yes |
| react-hook-form | 7.94.0 | yes |
| TanStack Table | `@tanstack/react-table` 9.3.3 | yes |
| lucide | `lucide-react` 1.94.0 | yes |

**`cn` package.** `src/lib/utils.ts` does not use the usual `clsx` + `tailwind-merge`; it re-exports from the npm package `cn`, which `button.tsx` also imports.

- Its `package.json` points to `github.com/shadcn-ui/cn`, says "Drop-in replacement for clsx + tailwind-merge", and has zero dependencies.
- The installed `shadcn@4.24.1` CLI contains the code that writes `moduleSpecifier:"cn"`, so this is what shadcn init now produces.
- Behaviour check: `cn("px-2 py-1","px-4",false&&"x",{"text-white":true},"bg-primary hover:bg-primary/80","bg-muted")` → `"py-1 px-4 text-white hover:bg-primary/80 bg-muted"`. This is correct tailwind-merge behaviour.

Result: **pass**. The builder's report does not explain this package or four others (defect 3).

## 3. Build, lint, typecheck, test, e2e, format: working tree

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
$ vitest run
 RUN  v5.1.2 C:/Users/ADMIN/Downloads/admin_panel/web
 Test Files  1 passed (1)
      Tests  1 passed (1)
   Duration  6.23s
exit: 0

$ pnpm -C web exec vitest run --reporter=verbose
 ✓ src/app/page.test.tsx > home page > shows the product name 95ms
 Test Files  1 passed (1)
      Tests  1 passed (1)

$ pnpm -C web format:check
$ prettier --check .
Checking formatting...
All matched files use Prettier code style!
exit: 0

$ pnpm -C web build
$ next build
▲ Next.js 16.5.3 (Turbopack)
✓ Running next.config.ts took 84ms
- Cache Components enabled
- Partial Prefetching enabled
  Creating an optimized production build ...
✓ Compiled successfully in 3.1s
  Running TypeScript ...
  Finished TypeScript in 4.6s ...
  Collecting page data using 3 workers ...
✓ Generating static pages using 3 workers (4/4) in 369ms
  Finalizing page optimization ...
Route (app)
┌ ○ /
└ ○ /_not-found
○  (Static)  prerendered as static content
exit: 0

$ md5sum web/AGENTS.md            -> 52c86b72e163b3f31eb1ecba5472250d
$ pnpm -C web e2e
$ playwright test
[WebServer] $ next dev --hostname 127.0.0.1 --port 3000
Running 1 test using 1 worker
  ✓  1 [chromium] › e2e\smoke.spec.ts:3:1 › home page loads (3.4s)
  1 passed (17.7s)
exit: 0
$ md5sum web/AGENTS.md            -> 52c86b72e163b3f31eb1ecba5472250d   (unchanged)
$ git status --short web          -> (empty)
```

Port 3000 was free before the e2e run, so Playwright started its own dev server rather than reusing another one. `next dev` did **not** rewrite `web/AGENTS.md`, so it did not need restoring.

## 4. Same checks on a clean clone at `95e9f2d`

```
$ git clone -q --branch p0-setup <repo> clone && git checkout -q 95e9f2d
95e9f2d Scaffold the web app (P0-T04)
$ pnpm -C web install --frozen-lockfile
Packages: +601 (100% reused)
✓ Lockfile passes supply-chain policies
· Lockfile is up to date, resolution step is skipped
Packages awaiting approval:
  @tanstack/react-table  skills
Run "pnpm approve" to review the packages awaiting approval.
Done in 58s using pnpm v12.30.1
exit: 0
(also with CI=true: same output, exit: 0)

$ pnpm -C web lint            -> exit: 0
$ pnpm -C web typecheck       -> ✓ Types generated successfully, exit: 0
$ pnpm -C web test            -> Test Files 1 passed (1), Tests 1 passed (1), exit: 0
$ pnpm -C web build           -> ✓ Compiled successfully in 11.2s ... Route (app) ┌ ○ / └ ○ /_not-found, exit: 0

$ pnpm -C web format:check
$ prettier --check .
Checking formatting...
[warn] .prettierrc.json
[warn] AGENTS.md
[warn] components.json
[warn] e2e/smoke.spec.ts
[warn] eslint.config.mjs
[warn] next.config.ts
[warn] package.json
[warn] playwright.config.ts
[warn] pnpm-workspace.yaml
[warn] README.md
[warn] src/app/globals.css
[warn] src/app/layout.tsx
[warn] src/app/page.test.tsx
[warn] src/app/page.tsx
[warn] src/lib/utils.ts
[warn] tsconfig.json
[warn] vitest.config.mts
[warn] vitest.setup.ts
[warn] Code style issues found in 18 files. Run Prettier with --write to fix.
[ELIFECYCLE] Command failed with exit code 1.
exit: 1

$ git config --show-origin --get-all core.autocrlf      (in the main repository)
file:C:/Program Files/Git/etc/gitconfig	true
file:.git/config	false
$ ls .gitattributes web/.gitattributes   -> neither exists
$ git ls-files --eol web/src/app/page.tsx  (main repository) -> i/lf  w/lf
$ git ls-files --eol web/src/app/page.tsx  (clone)           -> i/lf  w/crlf

$ pnpm -C web exec prettier --check . --end-of-line auto     (clone)
All matched files use Prettier code style!
exit: 0
```

The only cause is CRLF line endings, which Git for Windows creates by default when it checks the files out. The main repository passes only because its own `.git/config` sets `core.autocrlf=false` (defect 2).

```
$ CI=1 pnpm -C web e2e        (clone; CI path: next build && next start)
$ playwright test
[WebServer] $ [WebServer] next build
[WebServer] $ next start --hostname 127.0.0.1 --port 3000
Running 1 test using 1 worker
  ✓  1 [chromium] › e2e\smoke.spec.ts:3:1 › home page loads (2.6s)
  1 passed (25.1s)
exit: 0
$ git status --short web      -> (empty)
```

**BUILD_PLAN rule 7** (in the clone; `supabase test db` skipped in P0 as rule 7 allows, because there are no migrations yet):

```
$ python spec/spec.py
ok: 113 tables, 1560 columns, 73 enums, 117 KPIs, 45 alert rules, 28 notification kinds, 41 import templates, 2460 schema tests
exit: 0
$ git diff --exit-code -- spec docs/*.generated.md templates supabase/seed/reference.sql supabase/tests/schema
(only "LF will be replaced by CRLF" warnings, no content diff)
exit: 0
```

## 5. Home page (empty page, G-14)

`src/app/page.tsx` contains only `<main>` with an `<h1>Kiganto OS</h1>` and one `<p>`. I probed it with a scratch Playwright script against `next start` on port 3100 (production build):

```
status: 200
{
  "lang": "en",
  "title": "Kiganto OS",
  "robots": "noindex, nofollow",
  "description": "Internal admin panel of Kiganto Global",
  "mainChildren": [
    "h1: Kiganto OS",
    "p: The admin panel is being built. Sign-in comes in phase 1."
  ],
  "headings": ["H1: Kiganto OS"],
  "links": 0, "images": 0, "buttons": 0,
  "bodyText": "Kiganto OS\n\nThe admin panel is being built. Sign-in comes in phase 1.",
  "emoji": false,
  "bodyFont": "Inter, \"Inter Fallback\"",
  "pColor": "lab(48.496 0 0)",
  "bg": "lab(100 0 0)"
}
console messages: []
unknown route status: 404 | text: "404\nThis page could not be found."
```

- Screenshot: `orchestration/reports/P0-T04/home.png`. It shows a centred heading and one grey line on white, with no template logos, links or images. The five template SVGs were removed from `public/`.
- G-14: the line is in sentence case, and "Kiganto OS" is the product name. There is no emoji. A scan of all 22 committed text files in `web/` (lockfile excluded) for `\p{Extended_Pictographic}` found 0 lines.
- WCAG AA contrast: the paragraph is L\* 48.5, about #737373, on white, which works out to roughly 4.7:1 and passes AA (4.5:1).
- Structure: `<html lang="en">`, a `<main>` landmark and a single `h1`. The page has no controls, so there is nothing to name or reach by keyboard.
- Inter resolves through the shadcn `--font-sans: var(--font-sans)` token. The console was clean.

Result: **pass**.

## 6. Secrets and env files (G-05, G-06)

```
$ git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|sbp_" 95e9f2d -- web
95e9f2d:web/.env.example:3:# Only the publishable (anon) key belongs here; the service_role key never goes in web/ (G-05).
95e9f2d:web/README.md:15:Copy `.env.example` to `.env.local` and fill it in from `supabase status`. Never put the `service_role` key in this folder.
exit: 0

$ git grep -nIiE "(secret|password|passwd|token|api[_-]?key|private[_-]?key|eyJhbGci|sb_secret_|sb_publishable_)" 95e9f2d -- web ":!web/pnpm-lock.yaml"
exit: 1   (no match)

$ git grep -nE "eyJhbGci|sb_secret_|sb_publishable_|service_role" 95e9f2d -- orchestration/reports/P0-T04-build.md
exit: 1   (no match)

$ git grep -nE "service_role|SUPABASE_SERVICE_ROLE" -- web          (.claude/commands/verify.md step 5: "must return nothing")
web/.env.example:3:# Only the publishable (anon) key belongs here; the service_role key never goes in web/ (G-05).
web/README.md:15:Copy `.env.example` to `.env.local` and fill it in from `supabase status`. Never put the `service_role` key in this folder.
exit: 0
```

The commit contains no key, token or private key. The only hits are two lines of prose that warn against the `service_role` key. Even so, the brief's grep is expected to find nothing, and `.claude/commands/verify.md` step 5 says this grep "must return nothing". Both find these two lines (defect 1). The P0-T05 CI step (`b78e954`, `ci.yml` line 66) greps the upper-case `SERVICE_ROLE` and base64 forms, so CI itself would not trip on them.

```
$ git ls-tree -r --name-only 95e9f2d -- web | grep -i "\.env"
web/.env.example

$ git check-ignore -v web/.env.local web/.env.example web/.env web/.env.production
web/.gitignore:34:.env*	web/.env.local
web/.gitignore:34:.env*	web/.env
web/.gitignore:34:.env*	web/.env.production
exit: 0        (web/.env.example is not ignored)

$ git check-ignore -v --no-index web/.env.example; git ls-files web/.env.example
web/.gitignore:35:!.env.example	web/.env.example
web/.env.example

$ grep -nE "=." web/.env.example | grep -v "^[0-9]*:#"
exit: 1   (no variable has a value)
```

`web/.env.example` is tracked and holds names only: `NEXT_PUBLIC_SUPABASE_URL=` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=`. Every other `.env*` file is ignored. Result: **pass, apart from defect 1**.

## 7. Dependency health

```
$ pnpm -C web audit --audit-level high
No known vulnerabilities found
exit: 0
$ pnpm -C web audit
No known vulnerabilities found
exit: 0

$ pnpm -C web peers check
Issues with peer dependencies found
✕ unmet peer eslint
  Installed: 10.17.0
  Wanted:
    "^2 || ^3 || ^4 || ^5 || ^6 || ^7.2.0 || ^8 || ^9": eslint-plugin-import@2.32.0
    "^3 || ^4 || ^5 || ^6 || ^7 || ^8 || ^9":          eslint-plugin-jsx-a11y@6.10.2
    "^3 || ^4 || ^5 || ^6 || ^7 || ^8 || ^9.7":        eslint-plugin-react@7.37.5
exit: 1
```

The builder reported this. I checked that these plugins really run under ESLint 10 by linting a scratch file through stdin (nothing was written to `web/`):

```
$ pnpm -C web exec eslint --stdin --stdin-filename src/app/qa-probe.tsx < lint-probe.tsx
  5:17  error    React Hook "useState" is called conditionally ...  react-hooks/rules-of-hooks
  6:17  warning  aria-foo: This attribute is an invalid ARIA attribute  jsx-a11y/aria-props
  8:10  warning  Using `<img>` could result in slower LCP ...  @next/next/no-img-element
  8:10  warning  img elements must have an alt prop ...  jsx-a11y/alt-text
✖ 4 problems (1 error, 3 warnings)
exit: 1
```

The a11y and hooks rules are active, so the peer warning is low risk.

Production licences (`pnpm -C web licenses list --prod`): MIT 209, ISC 12, Apache-2.0 9, BSD-3-Clause 6, BSD-2-Clause 4, BlueOak-1.0.0 4, 0BSD 1, (MIT OR CC0-1.0) 1, CC-BY-4.0 1 (`caniuse-lite`), and Apache-2.0 AND LGPL-3.0-or-later 1 (`@img/sharp-win32-x64`, the optional libvips binary pulled in by `next`). Nothing unusual for a Next.js app.

## 8. Acceptance criteria

| Criterion (BUILD_PLAN P0-T04) | Evidence | Result |
|---|---|---|
| Scaffold with Next.js App Router, TypeScript, Tailwind, shadcn/ui init, ESLint, Prettier, Vitest, Playwright, `@supabase/ssr`, zod, react-hook-form, TanStack Table, lucide | Section 2: all in `package.json` and installed; `components.json` and `src/lib/utils.ts` present | pass |
| `pnpm -C web build` passes on an empty home page | Sections 3 and 4: exit 0 in the working tree and the clean clone; `/` is static; section 5 shows the page holds only a heading and one line | pass |
| `pnpm -C web lint` passes | exit 0 (working tree and clean clone) | pass |
| `pnpm -C web typecheck` passes | exit 0 (working tree and clean clone) | pass |
| `pnpm -C web test` passes | 1 file, 1 test passed (working tree and clean clone) | pass |
| Extra, from the brief: `pnpm -C web e2e` | passed in dev mode (working tree) and in CI mode with build and start (clean clone) | pass |
| Extra, from the brief: `pnpm -C web format:check` | passes in the working tree; **fails on 18 files in a default Windows clone** | fail (defect 2) |
| Extra, from the brief: no secrets, `.env*` rules | no secrets, `.env.example` tracked and names only, other `.env*` ignored; **the brief's grep finds 2 prose lines** | fail (defect 1) |
| Extra, from the brief: `pnpm -C web audit --audit-level high` | No known vulnerabilities | pass |

## 9. CLAUDE.md rules that apply to a scaffold

- **G-01:** pass (section 1).
- **G-05 and G-06:** no key or secret anywhere in the commit or the report, but see defect 1.
- **G-12:** tests make no live calls. The unit test renders in jsdom, and e2e hits only 127.0.0.1. (`next/font/google` downloads Inter when it builds, so the build needs internet access; see observation 4.)
- **G-13:** no personal or client data.
- **G-14:** pass (section 5). `iconLibrary: lucide`, and `lucide-react` is installed.
- **G-18:** partly met (defect 3).
- **G-19:** I reproduced the builder's command output. The report matches what I saw, apart from the incomplete dependency list.
- **G-20:** `TODO(Q-22)` in `layout.tsx` uses Inter, which is the default QUESTIONS.md gives for Q-22.
- **Not applicable to this scaffold:** G-02, G-03, G-04, G-07 to G-11, G-15 to G-17. There are no tables, data, money, times, threads or alerts yet, so the role's RLS, missing-data, money/IST, deep-link and idempotency probes have nothing to run against.

## Defects

1. **The project's `service_role` grep gate returns two lines from this commit.** Severity: low. It is not a leak, but it is a gate failure.
   - Steps: `git grep -nE "service_role|SUPABASE_SERVICE_ROLE" -- web` (`.claude/commands/verify.md` step 5), or the brief's `git grep -nE "service_role|sk_live|EAAG|ya29\.|AIza|-----BEGIN|sbp_" 95e9f2d -- web`.
   - Expected: no output ("must return nothing"; FILE_STRUCTURE.md line 154: "CI greps for it and fails").
   - Actual: `web/.env.example:3` (`# Only the publishable (anon) key belongs here; the service_role key never goes in web/ (G-05).`) and `web/README.md:15` (`... Never put the `service_role` key in this folder.`).
   - Fix options: reword both lines so they do not contain the literal token (for example "the secret server key" or "server-only Supabase keys"), which is inside `web/**`. Alternatively the architect aligns `verify.md` step 5 with the narrower pattern P0-T05 used in `ci.yml` line 66.

2. **`pnpm -C web format:check` fails on every file in a default Windows clone.** Severity: low to medium. The repository is developed on Windows, and CI (P0-T05) now runs `pnpm format:check`.
   - Steps: on this machine (Git for Windows system default `core.autocrlf=true`), `git clone` the repository, check out `95e9f2d`, run `pnpm -C web install --frozen-lockfile`, then `pnpm -C web format:check`.
   - Expected: "All matched files use Prettier code style!", exit 0.
   - Actual: `Code style issues found in 18 files`, exit 1. Files are checked out as CRLF (`w/crlf`), and Prettier's default `endOfLine: "lf"` rejects them. `prettier --check . --end-of-line auto` passes, which proves line endings are the only cause. The main working copy passes only because its `.git/config` has `core.autocrlf=false`. Linux CI checks out LF and will not see this.
   - Files: there is no `.gitattributes` at the root or in `web/`; `web/.prettierrc.json` has no `endOfLine`.
   - Fix options (inside `web/**`): add `web/.gitattributes` with `* text=auto eol=lf` (and `*.ico binary`), or set `"endOfLine": "auto"` in `web/.prettierrc.json`. A root `.gitattributes` would be outside this task's write path (architect).

3. **The build report does not justify every new dependency (G-18).** Severity: low; documentation only.
   - Steps: compare `web/package.json` with "Why each dependency" in `orchestration/reports/P0-T04-build.md` line 19.
   - Expected: every dependency is either named in the task row or explained.
   - Actual: the report says all are named in the task row except a listed few. Six it does not mention are neither in the row nor explained:
     - `cn`, which replaces `clsx` + `tailwind-merge` in `src/lib/utils.ts` and `button.tsx`;
     - `@base-ui/react`;
     - `class-variance-authority`;
     - `tw-animate-css`;
     - `shadcn`, as a runtime dependency because `globals.css` imports `shadcn/tailwind.css`;
     - `@tailwindcss/turbopack`.
   - All come from `create-next-app` or `shadcn init` and are legitimate (section 2), but the report should say so, especially for `cn`, which differs from the usual shadcn setup that later tasks may expect.

## Observations (not defects; for the architect)

1. **FILE_STRUCTURE.md is out of date.** It lists `web/postcss.config.mjs` and `web/vitest.config.ts`. The scaffold has no PostCSS config (Tailwind runs through the Turbopack loader in `next.config.ts`, which is the create-next-app 16.5 default) and uses `vitest.config.mts`. Both work. If `next build --webpack` is ever used, Tailwind would not be processed without a PostCSS config. FILE_STRUCTURE.md may want updating.
2. **Peer ranges.** ESLint 10 is above the declared peer range of `eslint-plugin-import`, `eslint-plugin-jsx-a11y` and `eslint-plugin-react`. I verified the a11y and hooks rules still fire (section 7).
3. **`@tanstack/react-table` agent skills.** pnpm 12 reports `@tanstack/react-table  skills` as awaiting approval. The install still exits 0, also with `CI=true`. Leaving them unapproved is the safe default.
4. **Builds need the internet.** `next/font/google` downloads Inter when it builds, so `pnpm build` needs internet access. It is fine on GitHub runners and Vercel.
5. **`web/AGENTS.md`.** This file is generated by Next.js and tells agents to follow Next's upgrade reminders. CLAUDE.md G-01 and G-18 still govern, so it is worth keeping in mind when briefing builders.
6. **No `web/AGENTS.md` rewrite.** No run in this session rewrote `web/AGENTS.md`.

FAIL
