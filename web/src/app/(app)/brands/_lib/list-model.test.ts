import { describe, expect, it } from "vitest";
import { ENUM_VALUES } from "@/lib/enums";
import {
  brandFacts,
  brandReference,
  buyers,
  type CatalogueService,
  changesPitch,
  type Contract,
  type ContractLine,
  matrixAccess,
  type Pitch,
  pitchErrorMessage,
  pitchOf,
  underMinimum,
} from "./list-model";

// Fictional (G-13). Amounts in paise.
const TODAY = "2026-12-28";
const service = (
  id: string,
  department: string,
  unit: string,
): CatalogueService => ({
  id,
  code: id,
  name: id,
  active: true,
  department: { id: `d-${department}`, code: department },
  unit,
});
const SERVICES = new Map(
  [
    service("social", "social_media", "agency"),
    service("seo", "seo", "agency"),
    service("video", "studio", "studio"),
    service("chatbots", "ai", "ai_studio"),
  ].map((s) => [s.id, s]),
);
const contract = (more: Partial<Contract> = {}): Contract => ({
  id: "c1",
  brand_id: "b1",
  status: "active",
  start_on: "2026-01-01",
  end_on: null,
  monthly_fee: null,
  one_time_fee: null,
  ...more,
});
const line = (
  service_id: string,
  monthly_fee: number | null,
  more: Partial<ContractLine> = {},
): ContractLine => ({
  contract_id: "c1",
  brand_id: "b1",
  service_id,
  start_on: null,
  end_on: null,
  monthly_fee,
  one_time_fee: null,
  ...more,
});
const facts = (contracts: Contract[], lines: ContractLine[]) =>
  brandFacts("b1", contracts, lines, SERVICES, TODAY);

describe("matrixAccess (docs/04 §3, note 24)", () => {
  it.each(ENUM_VALUES.app_role)("%s", (role) => {
    const access = matrixAccess(role);
    const full = [
      "founder",
      "business_head",
      "sales_head",
      "account_manager",
      "finance",
    ].includes(role);
    expect(access?.sees ?? null).toBe(
      full ? "all" : role === "sales_ops" ? "branches" : null,
    );
    expect(access?.logs ?? false).toBe(full && role !== "finance");
    expect(access?.managed ?? false).toBe(role === "account_manager");
  });
});

describe("what a brand buys and pays", () => {
  it("adds the lines up by branch, and leaves out what has ended", () => {
    const found = facts(
      [contract(), contract({ id: "c2", status: "ended" })],
      [
        line("social", 4_000_000),
        line("video", 2_500_000),
        line("seo", 9_000_000, { end_on: "2026-12-27" }),
        line("chatbots", 9_000_000, { contract_id: "c2" }),
      ],
    );
    expect(found.bought.map((b) => b.service.id)).toEqual(["social", "video"]);
    expect(found.fees).toEqual({
      monthly: 6_500_000,
      missing: 0,
      units: { agency: 4_000_000, studio: 2_500_000 },
    });
    expect(underMinimum(found.fees, 3_500_000)).toEqual([
      { unit: "studio", fee: 2_500_000 },
    ]);
  });

  it("a contract adds up to the higher of its fee and its lines; what no line says belongs to no branch", () => {
    const found = facts(
      [contract({ monthly_fee: 10_000_000 })],
      [line("social", 4_000_000), line("video", null)],
    );
    expect(found.fees).toEqual({
      monthly: 10_000_000,
      missing: 0,
      units: { agency: null, studio: null },
    });
    expect(underMinimum(found.fees, 99_000_000)).toEqual([]);
    // With one branch, all of it is that branch's.
    expect(
      facts([contract({ monthly_fee: 3_000_000 })], [line("social", null)]).fees
        .units,
    ).toEqual({ agency: 3_000_000 });
  });

  it("a fee that is not recorded is null, never 0 (G-10)", () => {
    const found = facts([contract()], [line("social", null)]);
    expect(found.fees).toEqual({
      monthly: null,
      missing: 1,
      units: { agency: null },
    });
    expect(facts([], []).fees).toEqual({
      monthly: null,
      missing: 0,
      units: {},
    });
  });

  it("says why something bought does not run, and counts no fee for it", () => {
    for (const [more, words] of [
      [{ status: "draft" }, "Contract in draft"],
      [{ status: "paused" }, "Paused"],
      [{ start_on: "2027-01-01" }, "Starts later"],
    ] as const) {
      const found = facts([contract(more)], [line("seo", 5_000_000)]);
      expect(found.bought).toMatchObject([{ waits: words }]);
      expect(found.fees.monthly).toBeNull();
      expect(found.fees.units).toEqual({});
    }
  });
});

describe("how many brands buy a service", () => {
  const cards = [
    { id: "b1", kind: "client" as const, units: ["agency"] },
    { id: "b2", kind: "client" as const, units: [] },
    { id: "b3", kind: "internal" as const, units: ["agency"] },
  ];
  const lines = [
    line("social", null),
    line("social", null, { contract_id: "c9" }),
    line("social", null, { brand_id: "b2", contract_id: "c2" }),
    line("social", null, { brand_id: "b3", contract_id: "c3" }),
  ];

  it("counts brands once, clients only, and without contracts only where the branch works today", () => {
    expect(buyers(cards, lines, SERVICES, null, TODAY)).toEqual(
      new Map([["social", 1]]),
    );
  });

  it("with contracts, by what runs", () => {
    const read = new Map([
      ["b1", facts([contract({ status: "paused" })], lines)],
    ]);
    expect(buyers(cards, lines, SERVICES, read, TODAY)).toEqual(new Map());
  });
});

const pitch = (more: Partial<Pitch> = {}): Pitch => ({
  id: "p1",
  brand_id: "b1",
  brand: { name: "Demo Foods", slug: "demo-foods" },
  department: "seo",
  service: null,
  pitched_by: "me",
  pitcher: "Harish T.",
  pitched_on: "2026-12-01",
  outcome: "waiting",
  answered_by: null,
  outcome_at: null,
  note: null,
  ...more,
});

describe("pitches", () => {
  it("the matrix shows the one that waits, else the newest, never a cancelled one", () => {
    const newest = pitch({ id: "a", outcome: "declined" });
    const waiting = pitch({ id: "b" });
    const cancelled = pitch({ id: "c", outcome: "cancelled" });
    expect(pitchOf([newest, waiting], "b1", "seo")?.id).toBe("b");
    expect(pitchOf([cancelled, newest], "b1", "seo")?.id).toBe("a");
    expect(pitchOf([cancelled], "b1", "seo")).toBeNull();
    expect(pitchOf([waiting], "b1", "ai")).toBeNull();
    expect(pitchOf([waiting], "b2", "seo")).toBeNull();
  });

  it.each(ENUM_VALUES.app_role)("who changes one: %s", (role) => {
    const top = role === "founder" || role === "business_head";
    const logs = top || role === "sales_head" || role === "account_manager";
    const me = { role, personId: "me" };
    expect(changesPitch(me, pitch())).toBe(logs);
    expect(changesPitch(me, pitch({ pitched_by: "other" }))).toBe(top);
    expect(changesPitch(me, pitch({ outcome: "cancelled" }))).toBe(false);
  });

  it("says a refusal in plain words", () => {
    expect(pitchErrorMessage({ code: "23505", message: "x" })).toMatch(
      /^Already pitched, no answer yet/,
    );
    expect(
      pitchErrorMessage({
        code: "23505",
        message:
          'duplicate key value violates unique constraint "service_pitches_pkey"',
      }),
    ).toMatch(/already saved/);
    expect(pitchErrorMessage({ code: "42501", message: "policy x" })).toMatch(
      /^You cannot do this/,
    );
    expect(pitchErrorMessage(null)).toMatch(/could not be saved/);
  });
});

it.each([
  ["Demo Foods", "demo-foods"],
  ["  Café d'Été & Co. ", "cafe-dete-co"],
  ["https://panel.example/brands/demo-foods?tab=scope", "demo-foods"],
  ["!!", ""],
])("the brand asked for: %s", (typed, reference) => {
  expect(brandReference(typed)).toBe(reference);
});
