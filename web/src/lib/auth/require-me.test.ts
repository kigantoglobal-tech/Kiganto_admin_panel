import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { MeUnavailableError } from "./me";
import { NO_ACCESS_PATH, requireMe } from "./require-me";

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
 * Every page under app/(app), and every Server Function module outside the
 * sign-in pages, calls requireMe() itself: the (app) layout's check does not
 * stop the page below it from rendering (P1-T08 security L-1).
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
    .filter((path) => /\.tsx?$/.test(path) && !path.includes(".test."))
    .map((path) => ({
      path: relative(src, path).replaceAll("\\", "/"),
      text: readFileSync(path, "utf8"),
    }));

  const pages = source.filter(({ path }) =>
    /^app\/\(app\)\/(.+\/)?page\.tsx?$/.test(path),
  );
  const serverFunctions = source.filter(
    ({ path, text }) =>
      /^\s*["']use server["'];?/m.test(text) && !path.startsWith("app/(auth)/"),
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
  };
  const routes = source.filter(({ path }) => /(^|\/)route\.tsx?$/.test(path));
  const byPath = new Map(source.map((file) => [file.path, file.text]));
  const callsRequireMe = (text: string) =>
    /await requireMe\(/.test(text) &&
    text.includes('from "@/lib/auth/require-me"');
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
          !callsRequireMe(text) &&
          !importedModules(path, text).some((m) =>
            callsRequireMe(byPath.get(m) ?? ""),
          ),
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
    expect(callsRequireMe(fake.text)).toBe(false);
    expect(importedModules(fake.path, fake.text)).toEqual([]);
    expect(
      importedModules(
        "app/(app)/admin/imports/validate/route.ts",
        byPath.get("app/(app)/admin/imports/validate/route.ts") ?? "",
      ),
    ).toContain("app/(app)/admin/imports/_lib/routes.ts");
  });

  it("all call requireMe()", () => {
    const missing = [...pages, ...serverFunctions]
      .filter(
        ({ text }) =>
          !/await requireMe\(/.test(text) ||
          !text.includes('from "@/lib/auth/require-me"'),
      )
      .map(({ path }) => path);
    expect(missing).toEqual([]);
  });
});
