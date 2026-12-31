import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { APP_ROLES, type AppRole, ENUM_VALUES } from "@/lib/enums";
import { daysWaiting } from "./model";
import {
  amountText,
  DECIDES,
  isTile,
  keyWords,
  readKey,
  recordHref,
  ROLE_FIGURES,
  ROLE_SECTIONS,
  sectionOf,
  TILES,
  tileHref,
  type TileId,
  wordsOf,
} from "./tiles";

const migration = (name: string) =>
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      `../../../../supabase/migrations/${name}.sql`,
    ),
    "utf8",
  );

/** private.home_tiles() as its migrations write it: which roles the database answers a tile to. */
function databaseTiles(): Map<string, AppRole[]> {
  const first = migration("20261226100000_33_home");
  const figures = migration("20261228030000_50_home_figures");
  const checks = migration("20261229031000_06_who_checks");
  const text =
    first.slice(
      first.indexOf("create function private.home_tiles()"),
      first.indexOf("comment on function private.home_tiles()"),
    ) +
    figures.slice(
      figures.indexOf("patch_l3('private.home_tiles()'"),
      figures.indexOf("create function private.home_task_reviews()"),
    ) +
    // Who reviews (Q-48): the last line of a group counts. In a patch every quote is doubled.
    checks
      .slice(
        checks.indexOf("patch_who_checks('private.home_tiles()'"),
        checks.indexOf("-- D. Who the nightly job names"),
      )
      .replaceAll("''", "'");
  const groups = new Map(
    [...text.matchAll(/\('([a-z_]+)', '\{([a-z_,]+)\}'/g)].map((m) => [
      m[1],
      m[2].split(",") as AppRole[],
    ]),
  );
  return new Map(
    [...text.matchAll(/\('([a-z0-9-]+)', '([a-z_]+)', (?:null|'[a-z_]+')/g)]
      .filter((m) => groups.has(m[2]))
      .map((m) => [m[1], groups.get(m[2])!] as const),
  );
}

describe("the tiles of the home pages", () => {
  const database = databaseTiles();

  it("are the ones the database counts, neither more nor fewer", () => {
    expect(database.size).toBeGreaterThan(50);
    expect(Object.keys(TILES).sort()).toEqual([...database.keys()].sort());
  });

  it.each(APP_ROLES)(
    "%s: every tile of the role's sections is one the database gives them",
    (role) => {
      const missing = ROLE_SECTIONS[role].flatMap((id) =>
        sectionOf(id).tiles.filter((t) => !database.get(t)?.includes(role)),
      );
      expect(missing).toEqual([]);
    },
  );

  it("reach every role the database gives them to, in some section, the figures or a table", () => {
    // The branch cards and the two tables (UnitCards.tsx, MoreForYou.tsx);
    // what I can review is a part of "Waiting for my decision", and "Alerts"
    // is a block of every home (Blocks.tsx), as "Decisions" is (DecisionCards.tsx).
    const elsewhere = /^(unit-|dept-|(my-review|scope-alerts|decisions-open)$)/;
    for (const [tile, roles] of database) {
      if (elsewhere.test(tile)) continue;
      const without = roles.filter(
        (role) =>
          !ROLE_SECTIONS[role].some((id) =>
            sectionOf(id).tiles.includes(tile as TileId),
          ) && !ROLE_FIGURES[role].some((figure) => figure.tile === tile),
      );
      expect(without, tile).toEqual([]);
    }
  });

  it.each(APP_ROLES)(
    "%s: every figure is a number the database gives the role, of a key and an amount it has",
    (role) => {
      for (const { label, tile, key, money } of ROLE_FIGURES[role]) {
        expect(database.get(tile), `${label} (${tile})`).toContain(role);
        if (key) expect(wordsOf(tile).keys).toHaveProperty(key);
        if (money) expect(wordsOf(tile).amount).toBe("inr");
      }
    },
  );

  it("are of one number with parts, and named in full, where a section stands with its list", () => {
    for (const id of DECIDES) {
      const { tiles, listTitle } = sectionOf(id);
      expect(tiles, id).toHaveLength(1);
      expect(wordsOf(tiles[0]).keys, id).toBeDefined();
      expect(listTitle, id).toBeTruthy();
    }
  });

  it("know every stage and status their key can be", () => {
    const keys = (tile: TileId) => Object.keys(wordsOf(tile).keys ?? {});
    const stages = ENUM_VALUES.opp_stage;
    expect(keys("pipeline")).toEqual(
      stages.slice(0, stages.indexOf("onboarding") + 1),
    );
    expect(keys("my-alerts").sort()).toEqual([...ENUM_VALUES.severity].sort());
    const candidate = ENUM_VALUES.candidate_stage;
    expect(keys("candidates")).toEqual(
      candidate.slice(0, candidate.indexOf("accepted") + 1),
    );
  });

  it("name a part of a unit, and a key they do not know, in words", () => {
    expect(keyWords("unit-alerts", "ai_studio:high")).toEqual({
      label: "Kiganto AI, high",
      tone: "critical",
    });
    expect(keyWords("unit-brands", "agency:not_reviewed").label).toBe(
      "Kiganto Agency, not reviewed",
    );
    expect(
      keyWords("dept-overdue", "social_media", {
        social_media: "Social and content",
      }).label,
    ).toBe("Social and content");
    expect(keyWords("approvals", "something_new").label).toBe("something new");
    // What every object has is not a word of ours (Q-10).
    expect(keyWords("unit-alerts", "constructor").label).toBe("constructor");
    expect(keyWords("unit-alerts", "agency:constructor").label).toBe(
      "Kiganto Agency, constructor",
    );
    expect(keyWords("my-alerts", "valueOf").label).toBe("valueOf");
  });
});

describe("addresses", () => {
  it("lead to the list of a number, of a part and of a later page", () => {
    expect(tileHref("my-overdue")).toBe("/home/my-overdue");
    expect(tileHref("unit-alerts", "agency:high")).toBe(
      "/home/unit-alerts?key=agency%3Ahigh",
    );
    expect(tileHref("board", "missing", 25)).toBe(
      "/home/board?key=missing&from=25",
    );
  });

  it("take only a plain key and a known tile", () => {
    expect(readKey("agency:high")).toBe("agency:high");
    for (const bad of [
      undefined,
      "",
      "a:b:c",
      "%",
      "A",
      "x'--",
      "a".repeat(41),
    ])
      expect(readKey(bad)).toBeNull();
    expect(isTile("toString")).toBe(false);
    expect(isTile("my-open")).toBe(true);
  });

  it("open a record only inside the app, and only on a page that exists", () => {
    expect(recordHref("/tasks/KG-1?tab=remarks")).toBe(
      "/tasks/KG-1?tab=remarks",
    );
    for (const bad of [
      null,
      "",
      "tasks",
      "//evil.example",
      "/a//b",
      "/\\x",
      "/a b",
      "javascript:x",
    ])
      expect(recordHref(bad)).toBeNull();
    expect(recordHref("/reports/1")).toBe("/reports/1");
  });
});

describe("amounts and days", () => {
  it("are short on a tile and whole on a list", () => {
    expect(amountText(12_345_678_00, "inr", true)).toBe("₹1.23Cr");
    expect(amountText(12_345_678_00, "inr")).toBe("₹1,23,45,678");
    expect(amountText(125, "pct")).toBe("125%");
  });

  it("count whole days in India", () => {
    const now = new Date("2026-12-24T19:00:00Z"); // 25 Dec, 00:30 in India
    expect(daysWaiting("2026-12-24T18:40:00Z", now)).toBe("since today");
    expect(daysWaiting("2026-12-24T18:20:00Z", now)).toBe("1 day");
    expect(daysWaiting("2026-12-12T10:00:00Z", now)).toBe("13 days");
  });
});
