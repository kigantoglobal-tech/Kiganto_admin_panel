import { beforeEach, expect, it, vi } from "vitest";
import { loadBusy } from "./clashes";
import type { MeetingRow } from "./data";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));
beforeEach(() => rpc.mockReset());

const meeting = (starts_at: string, ends_at: string, people: string[]) =>
  ({
    id: starts_at,
    status: "scheduled",
    starts_at,
    ends_at,
    participants: people.map((id) => ({
      id: `mp-${id}`,
      person: { id, name: id },
      response: "accepted",
      required: true,
    })),
  }) as unknown as MeetingRow;

it("asks once for each day from today on, for the people of that day", async () => {
  rpc.mockResolvedValue({ data: [], error: null });
  const rows = [
    meeting("2027-01-04T05:30:00Z", "2027-01-04T06:30:00Z", ["old"]),
    // 6 Jan 11 pm to 7 Jan 1 am in India: on both days.
    meeting("2027-01-06T17:30:00Z", "2027-01-06T19:30:00Z", ["a", "b"]),
    meeting("2027-01-06T05:30:00Z", "2027-01-06T06:30:00Z", ["b", "c"]),
  ];
  expect(await loadBusy("2027-01-04", "2027-01-05", rows)).toEqual([]);
  expect(rpc.mock.calls).toEqual([
    [
      "meeting_conflicts",
      {
        p_starts_at: "2027-01-06T00:00:00+05:30",
        p_ends_at: "2027-01-07T00:00:00+05:30",
        p_person_ids: ["a", "b", "c"],
      },
    ],
    [
      "meeting_conflicts",
      {
        p_starts_at: "2027-01-07T00:00:00+05:30",
        p_ends_at: "2027-01-08T00:00:00+05:30",
        p_person_ids: ["a", "b"],
      },
    ],
  ]);
});

it("asks for at most 50 people at a time, and one failure is a failure", async () => {
  rpc
    .mockResolvedValueOnce({ data: [], error: null })
    .mockResolvedValueOnce({ data: null, error: { message: "no" } });
  const many = Array.from({ length: 51 }, (_, i) => `p${i}`);
  const rows = [meeting("2027-01-06T05:30:00Z", "2027-01-06T06:30:00Z", many)];
  expect(await loadBusy("2027-01-04", "2027-01-05", rows)).toBeNull();
  expect(rpc.mock.calls.map(([, ask]) => ask.p_person_ids.length)).toEqual([
    50, 1,
  ]);
});
