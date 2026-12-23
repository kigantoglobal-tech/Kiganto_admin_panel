import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { MeUnavailableError } from "@/lib/auth/me";
import { MAX_CSV_CHARS } from "./contract";
import { handleApply, handleValidate } from "./routes";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const validateImport = vi.fn();
const applyImport = vi.fn();
vi.mock("./import-api", () => ({
  validateImport: (input: unknown) => validateImport(input),
  applyImport: (input: unknown) => applyImport(input),
  logOutcome: () => undefined,
}));

const ORIGIN = "http://127.0.0.1:3000";
const ID = "d0000000-0000-4000-8000-000000000001";

function post(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new NextRequest(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      host: "127.0.0.1:3000",
      origin: ORIGIN,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("hr", "hr"));
  validateImport.mockReset();
  applyImport.mockReset();
});

describe("POST /admin/imports/validate", () => {
  it("passes the file on as the person and answers the outcome", async () => {
    const outcome = { ok: true, import: { id: ID, status: "failed" } };
    validateImport.mockResolvedValue(outcome);
    const response = await handleValidate(
      post("/admin/imports/validate", {
        sheet: "people",
        file_name: "people.csv",
        csv: "work_email\r\n",
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(outcome);
    expect(validateImport).toHaveBeenCalledWith({
      sheet: "people",
      file_name: "people.csv",
      csv: "work_email\r\n",
    });
    expect(requireMe).toHaveBeenCalledTimes(1);
  });

  it("refuses a request from another site before anything else", async () => {
    const response = await handleValidate(
      post(
        "/admin/imports/validate",
        {},
        {
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
        },
      ),
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      ok: false,
      error: "forbidden_origin",
    });
    expect(requireMe).not.toHaveBeenCalled();
  });

  it("answers 401 signed_out as JSON when requireMe redirects", async () => {
    requireMe.mockRejectedValue(
      Object.assign(new Error("NEXT_REDIRECT"), {
        digest: "NEXT_REDIRECT;replace;/login;307;",
      }),
    );
    const response = await handleValidate(
      post("/admin/imports/validate", {
        sheet: "people",
        file_name: "a",
        csv: "a",
      }),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: "signed_out" });
    expect(validateImport).not.toHaveBeenCalled();
  });

  it("answers 503 try_again when the database cannot say who this is", async () => {
    requireMe.mockRejectedValue(new MeUnavailableError("x"));
    const response = await handleValidate(post("/admin/imports/validate", {}));
    expect(response.status).toBe(503);
  });

  it.each([
    ["not JSON", "{", "bad_request", 400],
    ["no csv", { sheet: "people", file_name: "a.csv" }, "bad_request", 400],
    [
      "a sheet that is no template name",
      { sheet: "People; drop", file_name: "a.csv", csv: "a" },
      "unknown_sheet",
      400,
    ],
    [
      "too many characters",
      {
        sheet: "people",
        file_name: "a.csv",
        csv: "a".repeat(MAX_CSV_CHARS + 1),
      },
      "file_too_large",
      413,
    ],
  ] as const)(
    "refuses %s without calling the function",
    async (_case, body, error, status) => {
      const response = await handleValidate(
        post("/admin/imports/validate", body),
      );
      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ ok: false, error });
      expect(validateImport).not.toHaveBeenCalled();
    },
  );

  it("refuses a body over 4 MiB by its declared length", async () => {
    const response = await handleValidate(
      post("/admin/imports/validate", "{}", {
        "content-length": String(4 * 1024 * 1024 + 1),
      }),
    );
    expect(response.status).toBe(413);
  });

  it("stops a streamed body without Content-Length past 4 MiB (security L-2)", async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(0x61);
    let sent = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        // Endless: only the cap can stop it.
        sent += 1;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new NextRequest(`${ORIGIN}/admin/imports/validate`, {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: ORIGIN,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: stream,
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]);
    expect(request.headers.get("content-length")).toBeNull();
    const response = await handleValidate(request);
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      ok: false,
      error: "file_too_large",
    });
    expect(sent).toBeLessThanOrEqual(7);
    expect(cancelled).toBe(true);
    expect(validateImport).not.toHaveBeenCalled();
  });

  it("reads a streamed body without Content-Length under the cap", async () => {
    validateImport.mockResolvedValue({ ok: false, error: "rate_limited" });
    const bytes = new TextEncoder().encode(
      JSON.stringify({ sheet: "people", file_name: "p.csv", csv: "a\r\n" }),
    );
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 10));
        controller.enqueue(bytes.slice(10));
        controller.close();
      },
    });
    const request = new NextRequest(`${ORIGIN}/admin/imports/validate`, {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: ORIGIN,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: stream,
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]);
    await handleValidate(request);
    expect(validateImport).toHaveBeenCalledWith({
      sheet: "people",
      file_name: "p.csv",
      csv: "a\r\n",
    });
  });

  it("refuses a body that is not UTF-8", async () => {
    const request = new NextRequest(`${ORIGIN}/admin/imports/validate`, {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: ORIGIN,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]),
    });
    const response = await handleValidate(request);
    expect(response.status).toBe(400);
    expect(validateImport).not.toHaveBeenCalled();
  });

  it.each([
    [{ ok: false, error: "sheet_not_allowed" }, 403],
    [{ ok: false, error: "rate_limited", retryAfterSeconds: 598 }, 429],
    [{ ok: false, error: "unauthorized" }, 401],
    [{ ok: false, error: "unreachable" }, 502],
    [{ ok: false, error: "timeout" }, 504],
    [{ ok: false, error: "try_again" }, 503],
  ])("answers %j with HTTP %i", async (outcome, status) => {
    validateImport.mockResolvedValue(outcome);
    const response = await handleValidate(
      post("/admin/imports/validate", {
        sheet: "payments",
        file_name: "p.csv",
        csv: "a",
      }),
    );
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(outcome);
    if (status === 429) expect(response.headers.get("retry-after")).toBe("598");
  });
});

describe("POST /admin/imports/apply", () => {
  it("sends the import id and the same file again", async () => {
    applyImport.mockResolvedValue({
      ok: false,
      error: "outcome_unknown",
      import: { id: ID },
    });
    const response = await handleApply(
      post("/admin/imports/apply", { import_id: ID, csv: "work_email\r\n" }),
    );
    expect(response.status).toBe(502);
    expect(applyImport).toHaveBeenCalledWith({
      import_id: ID,
      csv: "work_email\r\n",
    });
  });

  it("refuses an id that is not a uuid", async () => {
    const response = await handleApply(
      post("/admin/imports/apply", { import_id: "1 or 1=1", csv: "a" }),
    );
    expect(response.status).toBe(400);
    expect(applyImport).not.toHaveBeenCalled();
  });

  it("answers 409 with the status", async () => {
    applyImport.mockResolvedValue({
      ok: false,
      error: "import_not_ready",
      status: "applied",
    });
    const response = await handleApply(
      post("/admin/imports/apply", { import_id: ID, csv: "a" }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      ok: false,
      error: "import_not_ready",
      status: "applied",
    });
  });
});

describe("apply: file_changed", () => {
  it("answers 409 file_changed", async () => {
    applyImport.mockResolvedValue({ ok: false, error: "file_changed" });
    const response = await handleApply(
      post("/admin/imports/apply", { import_id: ID, csv: "a" }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ ok: false, error: "file_changed" });
  });
});

describe("every server entry of /admin/imports checks the session first", () => {
  const folder = join(dirname(fileURLToPath(import.meta.url)), "..");
  it.each(["page.tsx", "actions.ts", "_lib/history.ts", "_lib/routes.ts"])(
    "%s calls requireMe()",
    (file) => {
      const text = readFileSync(join(folder, file), "utf8");
      expect(text).toMatch(/await requireMe\(/);
      expect(text).toContain('from "@/lib/auth/require-me"');
    },
  );

  it.each(["validate/route.ts", "apply/route.ts"])(
    "%s goes through the guarded handler, POST only",
    (file) => {
      const text = readFileSync(join(folder, file), "utf8");
      expect(text).toMatch(/return handle(Validate|Apply)\(request\)/);
      expect(text).not.toMatch(
        /export (async )?function (GET|PUT|PATCH|DELETE)/,
      );
    },
  );
});
