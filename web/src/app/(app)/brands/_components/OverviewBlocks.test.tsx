import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { listText } from "../[slug]/_components/CompetitorsModel";
import { AdsFigures } from "./OverviewBlocks";

afterEach(cleanup);

describe("the ads of today", () => {
  it("writes the sign of a ROAS once", () => {
    render(
      <AdsFigures
        today={{
          spend: 100,
          notRead: [],
          failed: false,
          at: null,
          capPct: null,
          cap: null,
          noCap: 0,
          capState: null,
          otherCurrency: 0,
          platforms: [
            {
              platform: "meta",
              results: 1,
              cost: 100,
              roas: 341,
              why: null,
              whyRoas: null,
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("ROAS, Meta").parentElement).toHaveTextContent(
      /^3\.41× ROAS, Meta$/,
    );
  });
});

describe("the words of a competitor's week", () => {
  it("are written as the form writes them, whatever the case they were loaded in", () => {
    expect(listText(["reel", "static", "youtube", "Stories"])).toBe(
      "Reels, Static, YouTube, Stories",
    );
  });
});
