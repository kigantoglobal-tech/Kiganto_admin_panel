import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { MeetingRow } from "../_lib/data";
import { meetNote, toRow, viewsFor } from "../_lib/data";
import { MeetingForm } from "./MeetingForm";
import { GoogleNotice, WeekAgenda } from "./WeekAgenda";

let state: Record<string, unknown> = {};
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useActionState: () => [state, "/", false],
}));
vi.mock("../actions", () => ({ saveMeeting: vi.fn() }));
vi.mock("@/app/(app)/blockers/actions", () => ({}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));
afterEach(() => {
  cleanup();
  state = {};
});

const OFF = { connected: false, lastOkAt: null };
const ON = { connected: true, lastOkAt: "2027-01-04T05:30:00Z" };
const LINK = "https://meet.google.com/abc-defg-hij";
const M: MeetingRow = {
  id: "27a00000-0000-4000-8000-000000000001",
  kind: "client_call",
  title: "Demo Foods review",
  starts_at: "2027-01-04T19:00:00Z", // 5 Jan, 12:30 am in India
  ends_at: "2027-01-04T20:00:00Z",
  status: "scheduled",
  location: null,
  meet_url: null,
  gcal_synced_at: null,
  gcal_error: null,
  organizer: { id: "p1", name: "Harish T." },
  brand: { id: "b1", slug: "demo-foods", name: "Demo Foods" },
  participants: [],
};
const agenda = (
  m: Partial<MeetingRow>,
  status = OFF as typeof OFF | typeof ON,
) =>
  render(
    <WeekAgenda
      week="2027-01-04"
      today="2027-01-05"
      rows={[{ ...M, ...m }]}
      alerts={new Map()}
      status={status}
    />,
  );

describe("GoogleNotice", () => {
  it("says plainly that Google Calendar is not connected", () => {
    render(<GoogleNotice status={OFF} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Google Calendar is not connected. Meetings are saved in the panel only",
    );
  });
  it("does not guess when it could not be checked", () => {
    render(<GoogleNotice status={null} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "could not be checked",
    );
  });
});

describe("who is away (P4-T06)", () => {
  it("names the people on each day of their leave, once, and nothing else", () => {
    const away = (person_name: string, from_date: string, to_date: string) => ({
      person_id: person_name,
      person_name,
      from_date,
      to_date,
    });
    const { container } = render(
      <WeekAgenda
        week="2027-01-04"
        today="2027-01-05"
        rows={[]}
        alerts={new Map()}
        status={OFF}
        away={[
          away("Isha T.", "2027-01-01", "2027-01-05"),
          away("Jai T.", "2027-01-05", "2027-01-05"),
        ]}
      />,
    );
    expect(
      [...container.querySelectorAll("[data-away]")].map((p) => [
        p.getAttribute("data-away"),
        p.textContent,
      ]),
    ).toEqual([
      ["2027-01-04", "Away: Isha T."],
      ["2027-01-05", "Away: Isha T., Jai T."],
    ]);
  });
});

describe("WeekAgenda", () => {
  it("puts a meeting on its India day, with its remarks", () => {
    agenda({});
    const day = screen.getByRole("region", { name: /5 Jan.*today/ });
    expect(within(day).getByText("Demo Foods review")).toBeVisible();
    expect(
      within(day).getByRole("button", { name: "Remarks on Demo Foods review" }),
    ).toBeVisible();
    expect(screen.getAllByText("No meetings")).toHaveLength(6);
  });

  it("no link without Google: says why instead", () => {
    agenda({});
    expect(screen.queryByRole("link", { name: /Google Meet/ })).toBeNull();
    expect(
      screen.getByText("No Meet link: Google Calendar is not connected"),
    ).toBeVisible();
  });

  it("links only to a Google Meet address", () => {
    agenda({ meet_url: LINK }, ON);
    expect(screen.getByRole("link", { name: /Google Meet/ })).toHaveAttribute(
      "href",
      LINK,
    );
    cleanup();
    agenda({ meet_url: "javascript:alert(1)" }, ON);
    expect(screen.queryByRole("link", { name: /Google Meet/ })).toBeNull();
  });
});

describe("meetNote", () => {
  it.each([
    [{ gcal_error: "http_400" }, ON, /did not accept/],
    [
      { gcal_error: "organiser_left", meet_url: LINK },
      ON,
      /was not changed: the organiser has left/,
    ],
    [
      { gcal_error: "organiser_left", status: "cancelled" as const },
      ON,
      /^Still in Google Calendar/,
    ],
    [{}, ON, /Waiting/],
    [{ gcal_synced_at: "2027-01-01T00:00:00Z" }, ON, /has not made/],
    [{}, null, /^No Meet link$/],
  ])("%j", (over, status, text) => {
    expect(meetNote({ ...M, ...over }, status)).toMatch(text);
  });
  it("nothing to say for a cancelled meeting or one with a link", () => {
    expect(meetNote({ ...M, status: "cancelled" }, OFF)).toBeNull();
    expect(meetNote({ ...M, meet_url: LINK }, ON)).toBeNull();
  });
});

describe("views and rows", () => {
  it("offers views by role and unit", () => {
    expect(viewsFor(meFor("employee"))).toEqual(["mine"]);
    expect(viewsFor(meFor("team_lead"))).toEqual(["mine", "team"]);
    expect(viewsFor(meFor("talent"))).toEqual(["mine", "interviews"]);
    const studio = meFor("employee");
    studio.unit.code = "studio";
    expect(viewsFor(studio)).toEqual(["mine", "shoots"]);
    expect(viewsFor(meFor("founder"))).toHaveLength(5);
  });
  it("leaves out people taken off the meeting", () => {
    const p = { response: null, required: null, person: null };
    const row = toRow({
      ...M,
      organizer: null,
      participants: [
        { ...p, id: "1", removed_at: null },
        { ...p, id: "2", removed_at: "2027-01-01T00:00:00Z" },
      ],
    });
    expect(row.participants).toEqual([
      { id: "1", person: null, response: "needs_action", required: true },
    ]);
  });
});

describe("MeetingForm", () => {
  const show = () =>
    render(
      <MeetingForm
        me={{ id: "a0000000-0000-4000-8000-000000000001", label: "Asha T." }}
        people={[
          { id: "a0000000-0000-4000-8000-000000000012", label: "Lokesh T." },
        ]}
        brands={[]}
        opportunities={[]}
        initial={{}}
        googleConnected={false}
      />,
    );

  it("asks for no reason until there is a clash", () => {
    show();
    expect(screen.queryByLabelText("Reason to save it anyway")).toBeNull();
    expect(screen.getByRole("button", { name: "Book meeting" })).toBeEnabled();
  });

  it("shows a clash as busy and a time, and offers to save it anyway", () => {
    state = {
      seen: "k",
      conflicts: [
        {
          person_id: "a0000000-0000-4000-8000-000000000012",
          busy_from: "2027-01-04T05:30:00Z",
          busy_to: "2027-01-04T06:30:00Z",
          meeting_id: null,
          title: null,
        },
      ],
    };
    show();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Not saved yet");
    expect(alert).toHaveTextContent(/Lokesh T\. is busy on/);
    expect(screen.getByLabelText("Reason to save it anyway")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save anyway" })).toBeEnabled();
  });
});
