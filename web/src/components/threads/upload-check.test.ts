import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThreadsError, uploadAttachment } from "./data";

/**
 * uploadAttachment asks the attachment-check function to confirm the file's
 * type after the upload (P1-T07, P1-T10 review L-2) and tells the person
 * plainly when the server refuses it.
 */
const upload = vi.fn();
const insert = vi.fn();
const invoke = vi.fn();

vi.mock("@/lib/supabase/browser", () => ({
  createClient: () => ({
    storage: { from: () => ({ upload }) },
    from: () => ({ insert }),
    functions: { invoke },
  }),
}));

const THREAD = "11111111-1111-4111-8111-111111111111";
const pdf = () =>
  new File([new TextEncoder().encode("%PDF-1.7\n1 0 obj\n")], "plan.pdf", {
    type: "application/pdf",
  });
const refusal = (status: number, body: unknown) => ({
  data: null,
  error: Object.assign(
    new Error("Edge Function returned a non-2xx status code"),
    {
      context: new Response(JSON.stringify(body), { status }),
    },
  ),
});

beforeEach(() => {
  upload.mockReset().mockResolvedValue({ error: null });
  insert.mockReset().mockResolvedValue({ error: null });
  invoke.mockReset().mockResolvedValue({
    data: { checked_mime: "application/pdf" },
    error: null,
  });
});

describe("uploadAttachment and the server's type check", () => {
  it("uploads, records the attachment, then asks attachment-check with the path", async () => {
    const result = await uploadAttachment(THREAD, pdf());
    expect(result.name).toBe("plan.pdf");
    expect(result.path).toMatch(
      new RegExp(`^thread/${THREAD}/[0-9a-f-]{36}/plan\.pdf$`),
    );
    expect(invoke).toHaveBeenCalledWith("attachment-check", {
      body: { path: result.path },
    });
    expect(insert.mock.invocationCallOrder[0]).toBeLessThan(
      invoke.mock.invocationCallOrder[0],
    );
  });

  it("a refused type shows the server's plain reason", async () => {
    invoke.mockResolvedValue(
      refusal(422, {
        error: "type_mismatch",
        message:
          "This file's contents don't match its type, so it was not attached.",
      }),
    );
    const error = await uploadAttachment(THREAD, pdf()).catch((e) => e);
    expect(error).toBeInstanceOf(ThreadsError);
    expect(error.message).toBe(
      "plan.pdf: This file's contents don't match its type, so it was not attached.",
    );
    expect(error.code).toBe("type_mismatch");
  });

  it("a refusal with no usable message still says it was not attached", async () => {
    invoke.mockResolvedValue(refusal(422, { message: "x".repeat(500) }));
    await expect(uploadAttachment(THREAD, pdf())).rejects.toThrow(
      "plan.pdf: its contents don't match its type, so it was not attached.",
    );
  });

  it("the check failing for another reason asks to try again (never a raw error)", async () => {
    invoke.mockResolvedValue(refusal(503, { error: "unavailable" }));
    await expect(uploadAttachment(THREAD, pdf())).rejects.toThrow(
      "plan.pdf could not be checked, so it was not attached. Try again.",
    );
    invoke.mockResolvedValue({
      data: null,
      error: new Error("Failed to fetch"),
    });
    await expect(uploadAttachment(THREAD, pdf())).rejects.toThrow(
      "plan.pdf could not be checked, so it was not attached. Try again.",
    );
  });

  it("a file the browser already refuses never reaches the server", async () => {
    const html = new File(["<!doctype html><p>x</p>"], "x.png", {
      type: "image/png",
    });
    await expect(uploadAttachment(THREAD, html)).rejects.toThrow(
      "Web pages and SVG files can't be attached.",
    );
    expect([upload, insert, invoke].map((f) => f.mock.calls.length)).toEqual([
      0, 0, 0,
    ]);
  });
});
