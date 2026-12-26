// A small connector for tests, and the pattern to copy (docs/08 "How to add a connector"). It reads daily
// views of three made-up channels from a made-up API whose answers are below. No network (G-12, G-13).

import { type Connector, lastDays, SyncError, type Target, type TargetOutcome } from "../connector.ts";
import type { FetchLike } from "../http.ts";

export const FIXTURE_TOKEN = "Fixture-Token-Not-A-Credential-0001";
export const API = "https://api.fixture.test/v1";

export interface FixtureTarget extends Target {
  channel: string;
}
interface Raw {
  day: string;
  views: string;
}
export interface Row {
  target_id: string;
  day: string;
  views: number;
}

export const TARGETS: FixtureTarget[] = [
  { id: "f1000000-0000-4000-8000-000000000003", channel: "gamma" },
  { id: "f1000000-0000-4000-8000-000000000001", channel: "alpha" },
  { id: "f1000000-0000-4000-8000-000000000002", channel: "beta" },
];

/** channel -> cursor ("" is the first page) -> answer. */
export const PAGES: Record<string, Record<string, unknown>> = {
  alpha: {
    "": { data: [{ day: "2026-12-24", views: "120" }, { day: "2026-12-23", views: "98" }], paging: { after: "p2" } },
    p2: { data: [{ day: "2026-12-22", views: "101" }], paging: { after: "p3" } },
    p3: { data: [{ day: "2026-12-21", views: "77" }], paging: {} },
  },
  beta: { "": { data: [{ day: "2026-12-24", views: "15" }], paging: {} } },
  gamma: { "": { data: [{ day: "2026-12-24", views: "40" }, { day: "2026-12-23", views: "n/a" }], paging: {} } },
};

export interface FixtureOptions {
  job?: string;
  days?: number;
  targets?: FixtureTarget[];
  alertRules?: string[];
}

/** rows: what was written, by natural key. done: what each target was told. */
export function createFixtureConnector(options: FixtureOptions = {}) {
  const rows = new Map<string, Row>();
  const done: { target: string; outcome: TargetOutcome }[] = [];
  const connector: Connector<FixtureTarget, Raw, Row> = {
    provider: "youtube",
    job: options.job ?? "fixture.views.daily",
    alertRules: options.alertRules,
    hosts: ["api.fixture.test"],
    window: (now, lastComplete) => lastDays(now, options.days ?? 7, lastComplete),
    listTargets: () => Promise.resolve([...(options.targets ?? TARGETS)]),
    async fetchPage(ctx, target, window, cursor) {
      const query = new URLSearchParams({ from: window.from, to: window.to, ...(cursor ? { after: cursor } : {}) });
      const { body, headers } = await ctx.call(
        `${API}/${target.channel}/daily?${query}`,
        { headers: { Authorization: `Bearer ${ctx.secret.reveal()}` } },
        // The provider's own error codes come before the HTTP status.
        (_status, answer) =>
          (answer as { error?: { code?: number } } | null)?.error?.code === 190 ? new SyncError("auth", "graph.190") : null,
      );
      const page = body as { data: Raw[]; paging: { after?: string } };
      return {
        records: page.data,
        next: page.paging.after ?? null,
        pauseMs: Number(headers.get("x-usage") ?? 0) > 75 ? 2_000 : undefined,
      };
    },
    map(raw, target) {
      const views = Number(raw.views);
      if (!Number.isInteger(views)) throw new Error("views is not a number");
      return { target_id: target.id, day: raw.day, views };
    },
    upsert(batch) {
      for (const row of batch) rows.set(`${row.target_id}/${row.day}`, row);
      return Promise.resolve(batch.length);
    },
    targetDone(target, outcome) {
      done.push({ target: target.id, outcome });
      return Promise.resolve();
    },
  };
  return { connector, rows, done };
}

export type Answer = { status: number; body?: unknown; headers?: Record<string, string> } | Error;

/** Answers from PAGES; `override` may answer first (null: the page). calls: "channel/cursor" in order. */
export function fixtureFetch(override: (channel: string, cursor: string, n: number) => Answer | null = () => null) {
  const calls: string[] = [];
  const inits: RequestInit[] = [];
  const fetch: FetchLike = (input, init) => {
    const url = new URL(input);
    const channel = url.pathname.split("/")[2];
    const cursor = url.searchParams.get("after") ?? "";
    calls.push(`${channel}/${cursor}`);
    inits.push(init);
    const page = PAGES[channel]?.[cursor];
    const answer = override(channel, cursor, calls.length) ?? (page ? { status: 200, body: page } : { status: 400, body: { error: { code: 100 } } });
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(new Response(JSON.stringify(answer.body ?? {}), { status: answer.status, headers: answer.headers }));
  };
  return { fetch, calls, inits };
}
