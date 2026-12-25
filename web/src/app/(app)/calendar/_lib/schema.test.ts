import { describe, expect, it } from "vitest";
import {
  conflictKey,
  conflictText,
  isoToIstLocal,
  istLocalToIso,
  meetingErrorMessage,
  meetingSchema,
  parsePeople,
  timeRange,
} from "./schema";

const A = "a0000000-0000-4000-8000-000000000001";
const B = "a0000000-0000-4000-8000-000000000002";
const FORM = {
  kind: "internal",
  title: " Plan the week ",
  starts: "2027-01-04T11:00",
  ends: "2027-01-04T11:30",
};

describe("meetingSchema", () => {
  it("fills what was left out and trims", () => {
    const v = meetingSchema.parse(FORM);
    expect(v).toMatchObject({
      id: null,
      title: "Plan the week",
      brand_id: null,
      location: null,
      people: [],
      guests: [],
      conflict_reason: null,
    });
  });

  it.each([
    [{ ends: "2027-01-04T11:00" }, "ends"],
    [{ starts: "" }, "starts"],
    [{ title: "  " }, "title"],
    [{ guests: "someone" }, "guests"],
    [{ kind: "party" }, "kind"],
    [{ kind: "client_call" }, "brand_id"],
    [{ brand_id: "x" }, "brand_id"],
  ])("refuses %j on %s", (over, field) => {
    const parsed = meetingSchema.safeParse({ ...FORM, ...over });
    expect(parsed.error?.issues[0].path[0]).toBe(field);
  });

  it("takes a client call with a brand, and guests in any separator, once", () => {
    const v = meetingSchema.parse({
      ...FORM,
      kind: "client_call",
      brand_id: A,
      guests: "One@client.test\ntwo@client.test, one@client.test",
    });
    expect(v.guests).toEqual(["one@client.test", "two@client.test"]);
  });

  it("reads people, and nobody from anything malformed", () => {
    const list = [{ id: A, required: false }];
    expect(parsePeople(JSON.stringify(list))).toEqual(list);
    for (const bad of [undefined, "", "{", "[1]", '[{"id":"x"}]'])
      expect(parsePeople(bad)).toEqual([]);
  });
});

describe("times", () => {
  it("reads and writes India time (G-09)", () => {
    expect(istLocalToIso("2027-01-04T11:00")).toBe("2027-01-04T05:30:00.000Z");
    expect(isoToIstLocal("2027-01-04T18:45:00+00:00")).toBe("2027-01-05T00:15");
    expect(istLocalToIso("tomorrow")).toBeNull();
  });

  it("names the end day only when it is another one", () => {
    expect(timeRange("2027-01-04T05:30:00Z", "2027-01-04T06:30:00Z")).toBe(
      "11:00 am to 12:00 pm",
    );
    expect(timeRange("2027-01-04T17:30:00Z", "2027-01-04T19:30:00Z")).toContain(
      "5 Jan",
    );
  });
});

describe("conflicts", () => {
  const p = (id: string, required = true) => ({ id, required });
  it("the key changes with the time and the required people only", () => {
    const base = { ...FORM, people: [p(A), p(B)] };
    const key = conflictKey(base);
    expect(conflictKey({ ...base, people: [p(B), p(A)] })).toBe(key);
    expect(conflictKey({ ...base, ends: "2027-01-04T12:00" })).not.toBe(key);
    expect(conflictKey({ ...base, people: [p(A), p(B, false)] })).not.toBe(key);
  });

  it("says busy and the time when the meeting may not be seen", () => {
    const c = {
      person_id: A,
      busy_from: "2027-01-04T05:30:00Z",
      busy_to: "2027-01-04T06:30:00Z",
      meeting_id: null,
      title: null,
    };
    const text = conflictText(c, "Lokesh T.");
    // Over 24 hours the database gives one row for the whole window.
    expect(
      conflictText({ ...c, busy_to: "2027-01-08T05:30:00Z" }, "Lokesh T."),
    ).toMatch(/^Lokesh T\. is busy at some point from .* to .*8 Jan/);
    expect(text).toMatch(/^Lokesh T\. is busy on .*11:00 am to 12:00 pm\.$/);
    expect(conflictText({ ...c, title: "Weekly" }, "Lokesh T.")).toContain(
      'in "Weekly"',
    );
  });
});

describe("meetingErrorMessage", () => {
  it("answers in plain words and never repeats an unknown message", () => {
    expect(
      meetingErrorMessage({
        code: "42501",
        message: "save_meeting: only the organiser changes a meeting",
      }),
    ).toBe("Only the organiser can change this meeting.");
    expect(
      meetingErrorMessage({ code: "XX000", message: "secret detail" }),
    ).toBe("The meeting could not be saved. Try again in a moment.");
  });
});
