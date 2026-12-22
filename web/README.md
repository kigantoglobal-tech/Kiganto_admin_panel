# Kiganto OS web app

Next.js (App Router, TypeScript), Tailwind CSS, shadcn/ui and Supabase. Read `../CLAUDE.md` and `../FILE_STRUCTURE.md` first.

| Command          | What it does                                |
| ---------------- | ------------------------------------------- |
| `pnpm dev`       | Development server on http://localhost:3000 |
| `pnpm build`     | Production build                            |
| `pnpm lint`      | ESLint                                      |
| `pnpm typecheck` | Route types, then TypeScript                |
| `pnpm test`      | Unit tests (Vitest)                         |
| `pnpm e2e`       | End-to-end tests (Playwright)               |
| `pnpm format`    | Prettier                                    |

Copy `.env.example` to `.env.local` and fill it in from `supabase status`. Never put the secret service role key in this folder (CLAUDE.md G-05).
