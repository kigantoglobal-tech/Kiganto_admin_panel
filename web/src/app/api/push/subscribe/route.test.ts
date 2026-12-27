import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getMe = vi.fn();
const calls: { op: string; args: unknown[] }[] = [];
let updateResult: { data: unknown; error: unknown } = { data: [], error: null };
let insertResult: { error: unknown } = { error: null };

vi.mock("@/lib/auth/me", () => ({
  getMe: () => getMe(),
  MeUnavailableError: class MeUnavailableError extends Error {},
}));

function chain() {
  const builder: Record<string, unknown> = {};
  const record =
    (op: string) =>
    (...args: unknown[]) => {
      calls.push({ op, args });
      return builder;
    };
  for (const op of ["update", "eq", "is", "select"]) builder[op] = record(op);
  builder.insert = (...args: unknown[]) => {
    calls.push({ op: "insert", args });
    return Promise.resolve(insertResult);
  };
  builder.then = (resolve: (v: unknown) => void) => resolve(updateResult);
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push({ op: "from", args: [table] });
      return chain();
    },
  }),
}));

const { POST } = await import("./route");

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123";
const KEYS = { p256dh: "B".padEnd(87, "A"), auth: "a".repeat(22) };

function request(body: unknown, headers: Record<string, string> = {}) {
  return new NextRequest("http://127.0.0.1:3000/api/push/subscribe", {
    method: "POST",
    headers: {
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      "user-agent": "Mozilla/5.0 Chrome/131.0",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  calls.length = 0;
  getMe.mockReset();
  getMe.mockResolvedValue({ person: { id: "p1" }, role: "employee" });
  updateResult = { data: [], error: null };
  insertResult = { error: null };
});

describe("POST /api/push/subscribe", () => {
  it("refuses a request from another site before reading the session", async () => {
    const res = await POST(
      request(
        { action: "subscribe", endpoint: ENDPOINT, keys: KEYS },
        {
          origin: "https://evil.test",
          "sec-fetch-site": "cross-site",
        },
      ),
    );
    expect(res.status).toBe(403);
    expect(getMe).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("refuses a signed-out request", async () => {
    getMe.mockResolvedValue(null);
    const res = await POST(
      request({ action: "subscribe", endpoint: ENDPOINT, keys: KEYS }),
    );
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ["not JSON", "{"],
    ["an unknown action", { action: "delete", endpoint: ENDPOINT }],
    [
      "an http endpoint",
      {
        action: "subscribe",
        endpoint: "http://fcm.googleapis.com/fcm/send/x",
        keys: KEYS,
      },
    ],
    [
      "credentials in the endpoint",
      {
        action: "subscribe",
        endpoint: "https://a:b@fcm.googleapis.com/fcm/send/x",
        keys: KEYS,
      },
    ],
    [
      "a host that is not a push service (M2)",
      {
        action: "subscribe",
        endpoint: "https://push.example.test/send/x",
        keys: KEYS,
      },
    ],
    [
      "an internal address",
      {
        action: "subscribe",
        endpoint: "https://169.254.169.254/latest/meta-data/",
        keys: KEYS,
      },
    ],
    [
      "a look-alike host",
      {
        action: "subscribe",
        endpoint: "https://fcm.googleapis.com.evil.test/send/x",
        keys: KEYS,
      },
    ],
    [
      "bad keys",
      {
        action: "subscribe",
        endpoint: ENDPOINT,
        keys: { p256dh: "<script>", auth: "x" },
      },
    ],
  ])("refuses %s with 400", async (_name, body) => {
    const res = await POST(request(body));
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("refuses a declared body over 4 KiB before reading the session (L2)", async () => {
    const res = await POST(
      request(
        { action: "unsubscribe", endpoint: ENDPOINT },
        { "content-length": "5000" },
      ),
    );
    expect(res.status).toBe(413);
    expect(getMe).not.toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });

  it("stops reading a streamed body once it passes 4 KiB (L2)", async () => {
    let pulled = 0;
    const chunk = new TextEncoder().encode("x".repeat(1024));
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 100) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const req = new NextRequest("http://127.0.0.1:3000/api/push/subscribe", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000",
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: stream,
      // Node's fetch needs this for a streamed body.
      duplex: "half",
    });
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(pulled).toBeLessThan(10);
    expect(calls).toHaveLength(0);
  });

  it("ignores a person id in the body: the row is always the signed-in person's", async () => {
    const res = await POST(
      request({
        action: "subscribe",
        endpoint: ENDPOINT,
        keys: KEYS,
        person_id: "p2",
      }),
    );
    expect(res.status).toBe(200);
    const insert = calls.find((c) => c.op === "insert");
    expect((insert?.args[0] as { person_id: string }).person_id).toBe("p1");
  });

  it("adds a new row for the signed-in person", async () => {
    const res = await POST(
      request({ action: "subscribe", endpoint: ENDPOINT, keys: KEYS }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, state: "on" });
    const insert = calls.find((c) => c.op === "insert");
    expect(insert?.args[0]).toMatchObject({
      person_id: "p1",
      endpoint: ENDPOINT,
      p256dh: KEYS.p256dh,
      auth: KEYS.auth,
      user_agent: "Mozilla/5.0 Chrome/131.0",
    });
  });

  it("renews the person's own row and clears expired_at", async () => {
    updateResult = { data: [{ id: "s1" }], error: null };
    const res = await POST(
      request({ action: "subscribe", endpoint: ENDPOINT, keys: KEYS }),
    );
    expect(res.status).toBe(200);
    const update = calls.find((c) => c.op === "update");
    expect(update?.args[0]).toMatchObject({ expired_at: null });
    expect(calls.some((c) => c.op === "insert")).toBe(false);
  });

  it("never takes over another person's endpoint", async () => {
    insertResult = { error: { code: "23505", message: "duplicate key value" } };
    const res = await POST(
      request({ action: "subscribe", endpoint: ENDPOINT, keys: KEYS }),
    );
    expect(res.status).toBe(409);
    expect(JSON.stringify(await res.json())).not.toMatch(/duplicate/);
  });

  it("unsubscribe marks the row expired and never deletes", async () => {
    const res = await POST(
      request({ action: "unsubscribe", endpoint: ENDPOINT }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, state: "off" });
    const update = calls.find((c) => c.op === "update");
    expect(Object.keys(update?.args[0] as object)).toEqual(["expired_at"]);
    expect(calls.some((c) => c.op === "delete")).toBe(false);
  });

  it("answers database errors without their text", async () => {
    updateResult = {
      data: null,
      error: { message: "relation secret_table does not exist" },
    };
    const res = await POST(
      request({ action: "unsubscribe", endpoint: ENDPOINT }),
    );
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toMatch(/secret_table/);
  });
});
