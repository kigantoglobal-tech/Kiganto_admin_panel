import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { MeUnavailableError } from "./me";
import { NO_ACCESS_PATH, requireMe } from "./require-me";
import {
  callsRequireMe,
  inlineServerFunctions,
  isServerModule,
  looseLoaders,
  parse,
  unchecked,
} from "./require-me-scan";

const getMe = vi.fn();
const getClaims = vi.fn();
const configured = vi.fn();

vi.mock("./me", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./me")>()),
  getMe: () => getMe(),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims } }),
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseEnv: () => ({ configured: configured() }),
}));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
}));

beforeEach(() => {
  getMe.mockReset();
  getClaims.mockReset();
  getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });
  configured.mockReset();
  configured.mockReturnValue(true);
});

describe("requireMe()", () => {
  it("returns the person behind the session", async () => {
    const me = meFor("team_lead", "social_media");
    getMe.mockResolvedValue(me);
    await expect(requireMe()).resolves.toBe(me);
    expect(getClaims).not.toHaveBeenCalled();
  });

  it("sends a session with no person (not linked, exited) to /no-access", async () => {
    getMe.mockResolvedValue(null);
    expect(NO_ACCESS_PATH).toBe("/no-access");
    await expect(requireMe()).rejects.toThrow("NEXT_REDIRECT /no-access");
  });

  it.each([
    ["no claims", { data: null, error: null }],
    ["a claims error", { data: null, error: new Error("bad jwt") }],
    ["claims without a subject", { data: { claims: {} }, error: null }],
  ])("sends a request with %s to /login", async (_case, claims) => {
    getMe.mockResolvedValue(null);
    getClaims.mockResolvedValue(claims);
    await expect(requireMe()).rejects.toThrow("NEXT_REDIRECT /login");
  });

  it("keeps a safe deep link for after sign-in, and drops an unsafe one", async () => {
    getMe.mockResolvedValue(null);
    getClaims.mockResolvedValue({ data: null, error: null });
    await expect(requireMe({ next: "/brands?tab=work" })).rejects.toThrow(
      "NEXT_REDIRECT /login?next=%2Fbrands%3Ftab%3Dwork",
    );
    await expect(requireMe({ next: "//evil.example" })).rejects.toThrow(
      /^NEXT_REDIRECT \/login$/,
    );
  });

  it("sends everyone to /login while sign-in is not set up", async () => {
    getMe.mockResolvedValue(null);
    configured.mockReturnValue(false);
    await expect(requireMe()).rejects.toThrow("NEXT_REDIRECT /login");
    expect(getClaims).not.toHaveBeenCalled();
  });

  it("lets 'the database could not answer' through to the error boundary", async () => {
    getMe.mockImplementation(async () => {
      throw new MeUnavailableError("public.me() failed (XX000).");
    });
    await expect(requireMe()).rejects.toBeInstanceOf(MeUnavailableError);
  });
});

/**
 * Every page (and its generateMetadata) under app/(app), and every exported
 * Server Function outside the sign-in pages, starts with requireMe(): the
 * (app) layout's check does not stop the page below it from rendering
 * (P1-T08 security L-1). Read as a syntax tree (require-me-scan.ts, P2-T01).
 */
describe("pages and Server Functions under (app)", () => {
  const src = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

  function files(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? files(join(dir, entry.name))
        : [join(dir, entry.name)],
    );
  }
  const source = files(src)
    .filter((path) => /\.[cm]?[jt]sx?$/.test(path) && !path.includes(".test."))
    .map((path) => {
      const name = relative(src, path).replaceAll("\\", "/");
      const text = readFileSync(path, "utf8");
      return { path: name, text, file: parse(name, text) };
    });

  /** Files Next renders with a request's data: pages, and what can wrap or stand in for them. */
  const special = (kind: string) =>
    source.filter(({ path }) =>
      new RegExp(`^app/\\(app\\)/(.+/)?(${kind})\\.[cm]?[jt]sx?$`).test(path),
    );
  const pages = special("page");
  const wrappers = special("layout|template|default");
  const serverFunctions = source.filter(
    ({ path, file }) => isServerModule(file) && !path.startsWith("app/(auth)/"),
  );
  const list = (
    files: typeof source,
    names?: string[],
    except: Record<string, string> = {},
  ) =>
    files.flatMap(({ path, file }) =>
      unchecked(file, names)
        .map((name) => `${path} ${name}`)
        .filter((key) => !(key in except)),
    );

  it("are found (the scan works)", () => {
    expect(pages.map(({ path }) => path)).toContain("app/(app)/page.tsx");
    expect(serverFunctions.map(({ path }) => path)).toContain(
      "components/layout/search-action.ts",
    );
  });

  /**
   * Route handlers (P1-T18 frontend security I-3): one under app/(app) calls
   * requireMe() itself or hands the request to a module it imports that does
   * (for example _lib/routes.ts, whose own tests pin the order). Handlers
   * outside (app) are listed here with the reason they need no person.
   */
  const routeExceptions: Record<string, string> = {
    "app/auth/callback/route.ts":
      "Google sign-in returns here before there is a session to check",
    "app/auth/signout/route.ts":
      "signing out needs no person; it refuses posts from other origins",
    "app/api/push/subscribe/route.ts":
      "P1-T11: a JSON API, not a page: it answers 401 signed_out (getMe) instead of redirecting, and RLS on push_subscriptions decides",
    "app/api/session/route.ts":
      "P5: an empty 204 that reads nothing; the proxy sends signed-out requests to /login before it",
  };
  const routes = source.filter(({ path }) =>
    /(^|\/)route\.[cm]?[jt]sx?$/.test(path),
  );
  const byPath = new Map(source.map((file) => [file.path, file.text]));
  const checks = (path: string) =>
    callsRequireMe(parse(path, byPath.get(path) ?? ""));
  function importedModules(path: string, text: string): string[] {
    const dir = path.split("/").slice(0, -1);
    return [...text.matchAll(/from "((?:\.{1,2}\/|@\/)[^"]+)"/g)].flatMap(
      ([, spec]) => {
        const parts = spec.startsWith("@/")
          ? spec.slice(2).split("/")
          : [...dir, ...spec.split("/")];
        const out: string[] = [];
        for (const part of parts) {
          if (part === "..") out.pop();
          else if (part !== ".") out.push(part);
        }
        const base = out.join("/");
        return [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`].filter((p) =>
          byPath.has(p),
        );
      },
    );
  }

  it("finds the route handlers (the scan works)", () => {
    expect(routes.map(({ path }) => path)).toEqual(
      expect.arrayContaining([
        "app/(app)/admin/imports/validate/route.ts",
        "app/(app)/admin/imports/apply/route.ts",
        ...Object.keys(routeExceptions),
      ]),
    );
  });

  it("route handlers under (app) call requireMe() or delegate to a module that does", () => {
    const missing = routes
      .filter(({ path }) => path.startsWith("app/(app)/"))
      .filter(
        ({ path, text }) =>
          !checks(path) && !importedModules(path, text).some(checks),
      )
      .map(({ path }) => path);
    expect(missing).toEqual([]);
  });

  it("route handlers outside (app) are exactly the listed exceptions", () => {
    const outside = routes
      .map(({ path }) => path)
      .filter((path) => !path.startsWith("app/(app)/"))
      .sort();
    expect(outside).toEqual(Object.keys(routeExceptions).sort());
  });

  it("the push subscribe route checks the person itself (getMe, 401 when signed out)", () => {
    const text = byPath.get("app/api/push/subscribe/route.ts") ?? "";
    expect(text).toMatch(/await getMe\(/);
    expect(text).toContain('from "@/lib/auth/me"');
    expect(text).toMatch(
      /if \(!me\) return answer\(\{ ok: false, error: "signed_out" \}\)/,
    );
  });

  it("the delegation check is not vacuous: a handler importing nothing is caught", () => {
    const fake = {
      path: "app/(app)/x/route.ts",
      text: "export async function GET() {}",
    };
    expect(callsRequireMe(parse(fake.path, fake.text))).toBe(false);
    expect(importedModules(fake.path, fake.text)).toEqual([]);
    expect(
      importedModules(
        "app/(app)/admin/imports/validate/route.ts",
        byPath.get("app/(app)/admin/imports/validate/route.ts") ?? "",
      ),
    ).toContain("app/(app)/admin/imports/_lib/routes.ts");
  });

  it("every page and its generateMetadata start with requireMe()", () => {
    expect(list(pages, ["default", "generateMetadata"])).toEqual([]);
  });

  /** Exported by a Server Function module, so callable, but they only check the shape of what they are given. */
  const functionExceptions: Record<string, string> = {
    "app/(app)/people/_components/JoinerApproval.actions.ts parseReview":
      "reads nothing: zod over its argument",
    "app/(app)/people/_components/SetupRequestCard.actions.ts parseCard":
      "reads nothing: zod over its argument",
  };

  it("every exported Server Function starts with requireMe()", () => {
    expect(list(serverFunctions, undefined, functionExceptions)).toEqual([]);
  });

  it("no Server Function is written inline, where this scan has no name for it", () => {
    expect(
      source
        .filter(
          ({ file }) =>
            !isServerModule(file) && inlineServerFunctions(file).length > 0,
        )
        .map(({ path }) => path),
    ).toEqual([]);
  });

  it("layouts, templates and defaults start with requireMe(), or are listed", () => {
    expect(
      list(wrappers, ["default", "generateMetadata"], {
        "app/(app)/layout.tsx default":
          "only wraps SignedInShell, which calls it behind Suspense",
      }),
    ).toEqual([]);
    expect(checks("app/(app)/layout.tsx")).toBe(true);
  });

  /**
   * A module that reads the database as the person: each exported loader
   * starts with requireMe() or takes the caller's `me: Me` first, so it
   * cannot be called before the check. The ones listed are older than this
   * rule (P2-T01) and say in their comments that the caller has checked.
   */
  const olderLoaders = [
    "app/(app)/admin/imports/_lib/import-api.ts applyImport",
    "app/(app)/admin/imports/_lib/import-api.ts loadTemplates",
    "app/(app)/admin/imports/_lib/import-api.ts validateImport",
    "app/(app)/people/_components/JoinerSetupPanel.data.ts loadJoinerProgress",
    "app/(app)/people/_components/JoinerSetupPanel.data.ts loadJoinerSheet",
    "app/(app)/people/_components/JoinerSetupPanel.data.ts loadPanelOptions",
    "app/(app)/people/_components/JoinersTable.data.ts loadJoiners",
    "components/access/RequestAccessPanel.tsx RequestAccessPanel",
  ];

  it("pages outside (app) are exactly the ones that need no person", () => {
    expect(
      source
        .map(({ path }) => path)
        .filter(
          (path) =>
            /^app\/(.+\/)?page\.[cm]?[jt]sx?$/.test(path) &&
            !path.startsWith("app/(app)/"),
        )
        .sort(),
    ).toEqual([
      "app/(auth)/login/page.tsx",
      "app/(auth)/login/test/page.tsx",
      "app/no-access/page.tsx",
    ]);
  });

  it("data loaders start with requireMe() or take a Me", () => {
    const loose = source
      .filter(
        ({ path, text, file }) =>
          /^(app\/\(app\)|components)\//.test(path) &&
          text.includes("lib/supabase/server") &&
          !isServerModule(file) &&
          looseLoaders(file).length > 0,
      )
      .flatMap(({ path, file }) =>
        looseLoaders(file).map((name) => `${path} ${name}`),
      )
      .sort();
    expect(loose).toEqual(olderLoaders);
  });
});

describe("the requireMe() scan itself", () => {
  const IMPORT = 'import { requireMe } from "@/lib/auth/require-me";\n';
  const scan = (text: string, head = IMPORT) =>
    unchecked(parse("a.tsx", head + text));

  it.each([
    ["direct", "export async function a() { await requireMe(); go(); }"],
    [
      "kept",
      "export default async function P() { const me = await requireMe(); }",
    ],
    ["arrow", "export const a = async () => { await requireMe(); };"],
    [
      "exported later",
      "async function a() { await requireMe(); }\nexport { a };",
    ],
    [
      "default later",
      "async function P() { await requireMe(); }\nexport default P;",
    ],
    [
      "try with a stopping catch",
      "export async function a() { let me; try { me = await requireMe(); } catch { return null; } go(me); }",
    ],
    [
      "a helper it stops on",
      "async function denied() { try { await requireMe(); } catch { return 1; } return null; }\nexport async function a() { const d = await denied(); if (d) return d; go(); }",
    ],
    ["types only", "export type A = string; export interface B { c: 1 }"],
  ])("accepts: %s", (_name, text) => {
    expect(scan(text)).toEqual([]);
  });

  it.each([
    ["a comment", "export async function a() { // await requireMe()\n go(); }"],
    ["a string", 'export async function a() { log("await requireMe()"); }'],
    [
      "after a read",
      "export async function a() { await go(); await requireMe(); }",
    ],
    ["not awaited", "export async function a() { requireMe(); go(); }"],
    [
      "a branch",
      "export async function a() { if (x) await requireMe(); go(); }",
    ],
    [
      "work beside it",
      "export async function a() { await Promise.all([requireMe(), go()]); }",
    ],
    [
      "a catch that goes on",
      "export async function a() { try { await requireMe(); } catch {} go(); }",
    ],
    [
      "a helper whose answer is dropped",
      "async function denied() { try { await requireMe(); } catch { return 1; } return null; }\nexport async function a() { const d = await denied(); go(d); }",
    ],
    [
      "work in a parameter default",
      "export async function a(x = await go()) { await requireMe(); }",
    ],
    [
      "work in the arguments",
      "export async function a() { await requireMe(go()); }",
    ],
    [
      "a parameter that shadows it",
      "export async function a(requireMe: () => void) { await requireMe(); go(); }",
    ],
    [
      "work in a finally",
      "export async function a() { try { await requireMe(); } finally { await go(); } }",
    ],
    [
      "a catch that awaits before it stops",
      "export async function a() { try { await requireMe(); } catch { await go(); return; } }",
    ],
    ["a re-export", 'export { a } from "./b";'],
  ])("catches: %s", (_name, text) => {
    expect(scan(text)).toEqual(["a"]);
  });

  it("catches the one unchecked function in a file with a checked one", () => {
    expect(
      scan(
        "export async function a() { await requireMe(); }\nexport async function b() { go(); }",
      ),
    ).toEqual(["b"]);
  });

  it("catches a requireMe that is not ours, and a wrapped or starred export", () => {
    const own = "export async function a() { await requireMe(); }";
    expect(scan(own, "")).toEqual(["a"]);
    expect(scan(own, 'import { requireMe } from "./fake";\n')).toEqual(["a"]);
    expect(scan("export const a = wrap(async () => { go(); });")).toEqual([
      "a",
    ]);
    expect(scan('export * from "./b";')).toEqual(["*"]);
  });

  it("knows Server Function modules by the directive, not by a comment", () => {
    expect(isServerModule(parse("a.ts", '// "use server"\nlet a;'))).toBe(
      false,
    );
    expect(isServerModule(parse("a.ts", '/* x */ "use server";\nlet a;'))).toBe(
      true,
    );
    expect(
      inlineServerFunctions(
        parse("a.tsx", 'const f = async () => { "use server"; go(); };'),
      ),
    ).toHaveLength(1);
  });

  it("finds an inline Server Function in an object method", () => {
    expect(
      inlineServerFunctions(
        parse("a.tsx", 'const o = { async f() { "use server"; go(); } };'),
      ),
    ).toHaveLength(1);
  });

  it("asks a loader for a Me", () => {
    const loose = (text: string) => looseLoaders(parse("a.ts", text));
    expect(loose("export async function l(me: Me, id: string) {}")).toEqual([]);
    expect(loose("export async function l(id: string) {}")).toEqual(["l"]);
    expect(loose("export function sync(id: string) {}")).toEqual([]);
  });
});
