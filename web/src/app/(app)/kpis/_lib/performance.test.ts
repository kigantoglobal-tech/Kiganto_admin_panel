import { describe, expect, it } from "vitest";
import {
  columnsOf,
  figuresOf,
  lacksText,
  percentText,
  type PersonScore,
  rate,
  reviewText,
  scoreFigures,
  type Scores,
  sortPeople,
  trendOf,
} from "./performance";
import { personWork } from "./testing";

const rule: Scores["rule"] = {
  closure: 30,
  on_time: 30,
  updates: 20,
  quality: 20,
  min_tasks: 5,
  min_updates: 5,
  min_reviews: 3,
  low: 75,
};
const score = (id: string, value: number | null): PersonScore => ({
  id,
  score: value,
  before: null,
  lacks: value === null ? ["tasks"] : [],
});

describe("performance", () => {
  it("works out the figures as sums over sums, not as an average of rates (G-11)", () => {
    const people = [
      personWork({ person_id: "a", tasks_due: 1, on_time_num: 1 }),
      personWork({ person_id: "b", tasks_due: 99, on_time_num: 0 }),
    ];
    expect(figuresOf(people).onTime).toBe(1);
  });

  it("has no rate when nothing was due or counted (G-10)", () => {
    expect([rate(0, 0), rate(null, null), rate(0, 4)]).toEqual([null, null, 0]);
    expect(figuresOf([]).onTime).toBeNull();
    // Nobody whose work is read: not 0 overdue.
    const hidden = personWork({ overdue_now: null, open_now: null });
    expect(figuresOf([hidden]).overdue).toBeNull();
    expect(
      figuresOf([hidden, personWork({ overdue_now: 2, open_now: 3 })]),
    ).toMatchObject({ overdue: 2, open: 3 });
  });

  it("never rounds up to 100%", () => {
    expect([99.6, 100, 89.6, 0.4].map(percentText)).toEqual([
      "99%",
      "100%",
      "90%",
      "1%",
    ]);
  });

  it("averages the scores there are of the people listed, and says of how many", () => {
    const listed = ["a", "b", "c"].map((id) => personWork({ person_id: id }));
    const scores: Scores = {
      rule,
      people: [
        score("a", 90),
        score("b", 74),
        score("c", null),
        score("elsewhere", 10),
      ],
    };
    expect(scoreFigures(listed, scores)).toEqual({
      average: 82,
      scored: 2,
      low: 1,
    });
    expect(scoreFigures(listed, { rule, people: [] }).average).toBeNull();
  });

  it("sorts by score only when there are scores, and puts who has none last", () => {
    // Nor by a rate the score is made of.
    expect(columnsOf(null)).toEqual([
      "name",
      "open",
      "overdue",
      "today",
      "review",
    ]);
    const people = ["a", "b", "c"].map((id) =>
      personWork({ person_id: id, name: id }),
    );
    const scores = new Map(
      [score("a", null), score("b", 60), score("c", 90)].map((s) => [s.id, s]),
    );
    const order = (down: boolean) =>
      sortPeople(people, { key: "score", down }, scores).map((p) => p.name);
    expect([order(true), order(false)]).toEqual([
      ["c", "b", "a"],
      ["b", "c", "a"],
    ]);
  });

  it("says the trend in words, and nothing without two scores", () => {
    expect(trendOf({ score: 80, before: 81 })?.text).toBe("Down 1 point");
    expect(trendOf({ score: 80, before: 80 })?.text).toBe("Same as before");
    expect(trendOf({ score: 80, before: null })).toBeNull();
  });

  it("says what is missing for a score", () => {
    expect(lacksText(["tasks", "updates", "reviews"])).toBe(
      "Too few tasks due, daily updates due and first reviews",
    );
    expect(lacksText(["reviews"])).toBe("Too few first reviews");
  });

  it("says how the review stands", () => {
    const at = (review_due_on: string) =>
      reviewText({ review_state: "draft", review_due_on }, "2026-12-28").tone;
    expect([at("2026-12-27"), at("2026-12-28")]).toEqual([
      "attention",
      "neutral",
    ]);
    expect(
      reviewText({ review_state: null, review_due_on: null }, "2026-12-28")
        .label,
    ).toBe("Not planned");
  });
});
