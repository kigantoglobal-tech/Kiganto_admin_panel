import { beforeEach, describe, expect, it, vi } from "vitest";
import { MeUnavailableError } from "@/lib/auth/me";
import { signAttachment } from "./attachment-action";
import { SIGNED_URL_SECONDS } from "./signing";

const requireMe = vi.fn();
const createSignedUrl = vi.fn();
const from = vi.fn(() => ({ createSignedUrl }));

vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ storage: { from } }),
}));

const PATH =
  "thread/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/plan.pdf";

beforeEach(() => {
  requireMe.mockReset();
  requireMe.mockResolvedValue({});
  createSignedUrl.mockReset();
  from.mockClear();
});

describe("signAttachment", () => {
  it("signs on the server as the person, for 60 seconds, as a download", async () => {
    createSignedUrl.mockResolvedValue({
      data: { signedUrl: "https://storage.test/x?token=t" },
      error: null,
    });
    await expect(signAttachment(PATH)).resolves.toEqual({
      status: "ok",
      url: "https://storage.test/x?token=t",
    });
    expect(SIGNED_URL_SECONDS).toBe(60);
    expect(from).toHaveBeenCalledWith("attachments");
    expect(createSignedUrl).toHaveBeenCalledWith(PATH, 60, { download: true });
  });

  it("checks the person first and signs nothing when that redirects", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(signAttachment(PATH)).rejects.toThrow("NEXT_REDIRECT /login");
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it("answers error when the database cannot say who this is", async () => {
    requireMe.mockRejectedValue(new MeUnavailableError());
    await expect(signAttachment(PATH)).resolves.toEqual({ status: "error" });
  });

  it.each([
    ["another bucket path", "brand/x/y.pdf"],
    ["a path that climbs", "thread/../../secret"],
    ["not a string", 42],
  ])("refuses %s without asking Storage", async (_case, path) => {
    await expect(signAttachment(path)).resolves.toEqual({ status: "denied" });
    expect(createSignedUrl).not.toHaveBeenCalled();
  });

  it("answers denied, with no detail, when Storage refuses (RLS)", async () => {
    createSignedUrl.mockResolvedValue({
      data: null,
      error: new Error("Object not found"),
    });
    await expect(signAttachment(PATH)).resolves.toEqual({ status: "denied" });
  });
});
