import { describe, expect, it } from "vitest";
import { type Ranked, ranked, rating, topOfSectors } from "./rank";

const creator = (id: string, change: Partial<Ranked> = {}): Ranked => ({
  id,
  name: id,
  handle: `@${id}`,
  platform: "instagram",
  sector_id: "food",
  city: null,
  followers: 100_000,
  avg_views: 50_000,
  engagement_rate: 5,
  internal_score: 4,
  status: "active",
  campaigns: [],
  ...change,
});

describe("the order of the creators", () => {
  it("adds up as the page says", () => {
    // 0.5 × 40 + 5 × 4 + 4 × 6 + 1 campaign that was not turned down
    expect(
      rating(
        creator("a", {
          campaigns: [{ status: "paid" }, { status: "rejected" }],
        }),
      ),
    ).toBe(65);
  });

  it.each([
    { followers: null },
    { followers: 0 },
    { avg_views: null },
    { engagement_rate: null },
    { internal_score: null },
  ])("does not rate a creator with %o", (missing) => {
    expect(rating(creator("a", missing))).toBeNull();
  });

  it("puts who is not rated after the rated, by followers, and do not use last", () => {
    const list = [
      creator("blocked", { status: "do_not_use", internal_score: 5 }),
      creator("unknown", { followers: null }),
      creator("big", { followers: 9_000_000, internal_score: null }),
      creator("weak", { engagement_rate: 0 }),
      creator("good"),
    ];
    expect(ranked(list).map((c) => c.id)).toEqual([
      "good",
      "weak",
      "big",
      "unknown",
      "blocked",
    ]);
  });

  it("names a best only among three rated creators that may be used", () => {
    const three = [
      creator("a"),
      creator("b", { internal_score: 5 }),
      creator("c"),
    ];
    expect(topOfSectors(three)).toEqual(new Set(["b"]));
    expect(topOfSectors(three.slice(0, 2)).size).toBe(0);
    expect(
      topOfSectors([
        ...three.slice(0, 2),
        creator("c", { status: "do_not_use" }),
        creator("d", { avg_views: null }),
      ]).size,
    ).toBe(0);
  });
});
