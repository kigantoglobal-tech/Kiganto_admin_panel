import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  axeLine,
  report,
  sideways,
  type State,
  stateFaults,
} from "../e2e/helpers/faults";

// What e2e/a11y.spec.ts calls a fault (P5-T02); the browser part runs on GitHub.
const FINE: State = {
  headings: 1,
  noAccess: null,
  error: null,
  at: "/x",
  refused: [],
  badgeCalls: 1,
};

describe("the state of a page", () => {
  it("a page that is right has no faults, with a badge call or without", () => {
    expect(stateFaults({ path: "/x" }, FINE)).toEqual([]);
    expect(stateFaults({ path: "/x" }, { ...FINE, badgeCalls: 0 })).toEqual([]);
  });

  it.each<[Partial<State>, RegExp]>([
    [{ badgeCalls: 2 }, /^2 calls for the remark badges, not 1/],
    [{ headings: 0 }, /^0 visible level 1 headings/],
    [{ headings: 2 }, /^2 visible level 1 headings/],
    [{ noAccess: "No" }, /^shows no access: "No"/],
    [{ error: "Broken" }, /^shows an error: "Broken"/],
    [{ at: "/login" }, /^opened [/]login instead/],
    [
      { refused: ["script-src: inline", "script-src: inline"] },
      /policy refused/,
    ],
  ])("%o is one fault", (change, words) => {
    expect(stateFaults({ path: "/x" }, { ...FINE, ...change })).toEqual([
      expect.stringMatching(words),
    ]);
  });

  it("a page that sends on, and the no-access page itself, are right as they are", () => {
    expect(stateFaults({ path: "/people/me", sendsOn: true }, FINE)).toEqual(
      [],
    );
    expect(
      stateFaults({ path: "/x", noAccess: true }, { ...FINE, noAccess: "No" }),
    ).toEqual([]);
  });
});

describe("the report", () => {
  it("names every fault of every page, and is empty when there is none", () => {
    expect(report([{ as: "hr", path: "/a", faults: [] }])).toBe("");
    expect(
      report([
        { as: "hr", path: "/a", faults: ["one", "two"] },
        { as: "hr", path: "/b", faults: [] },
        { as: "finance", path: "/c", faults: ["three"] },
      ]),
    ).toBe(
      "3 faults on 2 of 3 pages:\n/a (hr)\n  - one\n  - two\n/c (finance)\n  - three",
    );
  });

  it("an axe finding in one line, cut to three places", () => {
    const line = axeLine(
      {
        rule: "image-alt",
        impact: "critical",
        help: "Images need text",
        targets: ["a", "b", "c", "d", "e"],
        reasons: ["no alt"],
      },
      375,
    );
    expect(line).toBe(
      "axe at 375 px: image-alt (Images need text) on a | b | c and 2 more. no alt",
    );
  });
});

describe("what makes a page scroll sideways", () => {
  const right: Record<string, number> = {};
  let full = 375;
  beforeEach(() => {
    full = 375;
    for (const key of Object.keys(right)) delete right[key];
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const edge = right[this.id] ?? 100;
        return { width: edge, right: edge } as DOMRect;
      },
    );
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(
      375,
    );
    vi.spyOn(document.documentElement, "scrollWidth", "get").mockImplementation(
      () => full,
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("nothing, when the page fits: a wide table in its frame is no fault", () => {
    right.table = 900;
    render(
      <div style={{ overflowX: "auto" }}>
        <table id="table" />
      </div>,
    );
    expect(sideways()).toEqual([]);
  });

  it("names the outermost element that sticks out, not what a frame holds", () => {
    full = 640;
    Object.assign(right, { bad: 640, inside: 640, table: 900 });
    render(
      <main>
        <div id="bad" className="flex">
          <span id="inside">E2E long name</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table id="table" />
        </div>
      </main>,
    );
    expect(sideways()).toEqual([
      "640 px wide on a screen of 375 px",
      '<div class="flex"> "E2E long name"',
    ]);
  });
});
