import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyImport,
  importFunctionUrl,
  loadTemplates,
  validateImport,
} from "./import-api";

// The route-handler boundary: the function itself is mocked (fetch), so
// these run without a stack. The e2e (web/e2e/f-imports.spec.ts) calls the
// real function.

const getSession = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getSession } }),
}));
vi.mock("@/lib/supabase/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/supabase/env")>()),
  requireSupabaseEnv: () => ({
    url: "http://127.0.0.1:54321",
    publishableKey: "sb_publishable_test",
  }),
}));

const fetchMock = vi.fn();
const IMPORT = {
  id: "d0000000-0000-4000-8000-000000000001",
  sheet: "people",
  file_name: "people.csv",
  status: "ready",
  rows_total: 2,
  rows_ok: 2,
  rows_error: 0,
  errors: [],
  applied_at: null,
  created_at: "2026-12-23T05:00:00Z",
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  getSession.mockReset();
  getSession.mockResolvedValue({
    data: { session: { access_token: "user-access-token" } },
  });
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("KIGANTO_IMPORT_FUNCTION_URL", "");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("calling the import function", () => {
  it("sends the person's own access token and the publishable key, server to server", async () => {
    fetchMock.mockResolvedValue(json(200, { import: IMPORT }));
    const outcome = await validateImport({
      sheet: "people",
      file_name: "people.csv",
      csv: "work_email\r\na@kigantoglobal.test\r\n",
    });
    expect(outcome).toEqual({ ok: true, import: IMPORT });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:54321/functions/v1/import/validate");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      Authorization: "Bearer user-access-token",
      apikey: "sb_publishable_test",
      "Content-Type": "application/json",
    });
    // Security I-1: a redirect is never followed with the token.
    expect(init.redirect).toBe("error");
    expect(init.cache).toBe("no-store");
    expect(JSON.parse(init.body as string)).toEqual({
      sheet: "people",
      file_name: "people.csv",
      csv: "work_email\r\na@kigantoglobal.test\r\n",
    });
  });

  it("applies with the import id and the same file", async () => {
    fetchMock.mockResolvedValue(
      json(409, { error: "import_not_ready", status: "failed", message: "x" }),
    );
    expect(await applyImport({ import_id: IMPORT.id, csv: "a\r\n" })).toEqual({
      ok: false,
      error: "import_not_ready",
      status: "failed",
    });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://127.0.0.1:54321/functions/v1/import/apply",
    );
  });

  it("does not call the function without a session", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    expect(
      await validateImport({ sheet: "people", file_name: "p.csv", csv: "a" }),
    ).toEqual({ ok: false, error: "signed_out" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a timeout and an unreachable function apart", async () => {
    fetchMock.mockRejectedValueOnce(
      Object.assign(new Error("t"), { name: "TimeoutError" }),
    );
    expect(await applyImport({ import_id: IMPORT.id, csv: "a" })).toEqual({
      ok: false,
      error: "timeout",
    });
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(
      await validateImport({ sheet: "people", file_name: "p.csv", csv: "a" }),
    ).toEqual({ ok: false, error: "unreachable" });
  });

  it("reads a body that is not JSON as no answer", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 502 }));
    expect(await applyImport({ import_id: IMPORT.id, csv: "a" })).toEqual({
      ok: false,
      error: "internal",
    });
  });

  it("loads the templates with a GET, or null when the function cannot answer", async () => {
    fetchMock.mockResolvedValueOnce(
      json(200, {
        sheets: [
          {
            sheet: "people",
            order: 7,
            columns: ["work_email"],
            may_upload: true,
          },
        ],
        max_rows: 2000,
        max_csv_chars: 2000000,
      }),
    );
    expect(await loadTemplates()).toEqual([
      { sheet: "people", order: 7, columns: ["work_email"], may_upload: true },
    ]);
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("GET");
    fetchMock.mockResolvedValueOnce(json(503, { error: "try_again" }));
    expect(await loadTemplates()).toBeNull();
  });
});

describe("importFunctionUrl", () => {
  const LOCAL = { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" };

  it("is the project's functions URL by default", () => {
    expect(importFunctionUrl({})).toBe(
      "http://127.0.0.1:54321/functions/v1/import",
    );
  });

  it("takes a local override for test runs only", () => {
    expect(
      importFunctionUrl({
        ...LOCAL,
        KIGANTO_IMPORT_FUNCTION_URL: "http://127.0.0.1:54398/import/",
      }),
    ).toBe("http://127.0.0.1:54398/import");
    for (const bad of [
      "https://example.com/import",
      "http://evil.example/import",
      "http://user@127.0.0.1:54398/import",
      "http://127.0.0.1.example.com/import",
      "http://127.0.0.1:54398/import?x=1",
      "file:///etc/passwd",
    ]) {
      expect(
        () => importFunctionUrl({ ...LOCAL, KIGANTO_IMPORT_FUNCTION_URL: bad }),
        bad,
      ).toThrow(/local test runs only/);
    }
  });

  // P1-T27: ignored on every hosted deploy, whatever the host or context.
  it.each([
    ["Vercel production", { VERCEL: "1", VERCEL_ENV: "production" }],
    ["Vercel preview", { VERCEL: "1", VERCEL_ENV: "preview" }],
    ["Vercel development", { VERCEL: "1", VERCEL_ENV: "development" }],
    ["Vercel, VERCEL_ENV only", { VERCEL_ENV: "preview" }],
    ["Vercel, VERCEL only", { VERCEL: "1" }],
    [
      "the Netlify production build",
      { NETLIFY: "true", CONTEXT: "production" },
    ],
    [
      "a Netlify deploy-preview build",
      { NETLIFY: "true", CONTEXT: "deploy-preview" },
    ],
    [
      "a Netlify branch-deploy build",
      { NETLIFY: "true", CONTEXT: "branch-deploy" },
    ],
    ["Netlify, NETLIFY only", { NETLIFY: "true" }],
    ["Netlify, CONTEXT only", { CONTEXT: "production" }],
    [
      "a Netlify function at run time (SITE_ID, no CONTEXT)",
      { SITE_ID: "00000000-0000-4000-8000-000000000000" },
    ],
    ["both hosts' signals", { VERCEL: "1", SITE_ID: "x" }],
  ])(
    "ignores the override on %s (security L-1, frontend I-5)",
    (_label, host) => {
      expect(
        importFunctionUrl({
          ...LOCAL,
          ...host,
          KIGANTO_IMPORT_FUNCTION_URL: "http://127.0.0.1:54398/import",
        }),
      ).toBe("http://127.0.0.1:54321/functions/v1/import");
      // Not even a bad value is looked at there.
      expect(
        importFunctionUrl({
          ...LOCAL,
          ...host,
          KIGANTO_IMPORT_FUNCTION_URL: "https://evil.example/import",
        }),
      ).toBe("http://127.0.0.1:54321/functions/v1/import");
    },
  );

  // Security M-1: no signal we know, but not a local Supabase either.
  it.each([
    ["an unknown host", {}],
    ["a container", { HOSTNAME: "3f2a9c1b7d44", PORT: "3000" }],
    ["a VPS", { HOME: "/root", NODE_ENV: "production" }],
  ])("ignores the override on %s", (_label, host) => {
    for (const url of ["https://abcdefghijklmnopqrst.supabase.co", ""]) {
      expect(
        importFunctionUrl({
          ...host,
          NEXT_PUBLIC_SUPABASE_URL: url,
          KIGANTO_IMPORT_FUNCTION_URL: "http://127.0.0.1:54398/import",
        }),
      ).toBe("http://127.0.0.1:54321/functions/v1/import");
    }
  });

  it("keeps the local-only override only on a local run (no host signal set)", () => {
    expect(
      importFunctionUrl({
        ...LOCAL,
        VERCEL: "",
        VERCEL_ENV: "",
        NETLIFY: "",
        CONTEXT: "",
        SITE_ID: "",
        KIGANTO_IMPORT_FUNCTION_URL: "http://127.0.0.1:54398/import",
      }),
    ).toBe("http://127.0.0.1:54398/import");
  });

  it("the server fetch refuses redirects in the source too (I-1)", () => {
    const text = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "import-api.ts"),
      "utf8",
    );
    expect(text).toMatch(/redirect: "error"/);
  });
});

describe("source guard (G-05)", () => {
  const folder = join(dirname(fileURLToPath(import.meta.url)), "..");
  function files(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? files(join(dir, entry.name))
        : [join(dir, entry.name)],
    );
  }

  it("no file of /admin/imports names the service role or reads a secret", () => {
    for (const path of files(folder).filter(
      (file) => /\.tsx?$/.test(file) && !file.includes(".test."),
    )) {
      const text = readFileSync(path, "utf8");
      // Built from parts so this test file does not itself trip the CI key guard (G-05).
      const forbidden = new RegExp(
        ["service_role", "SERVICE" + "_ROLE", "SECRET", "sb" + "_secret_"].join(
          "|",
        ),
      );
      expect(text, path).not.toMatch(forbidden);
    }
  });

  it("the browser code never calls the function directly", () => {
    for (const path of files(join(folder, "_components"))) {
      const text = readFileSync(path, "utf8");
      expect(text, path).not.toMatch(
        /functions\/v1|import-api|supabase\/server/,
      );
    }
  });
});
