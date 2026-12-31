import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/*
 * WCAG 2.2 AA contrast of the theme tokens in app/globals.css (docs/09 §1),
 * measured from the file itself, in day and in night. Every text token is
 * held to 4.5:1 on every surface it can sit on (1.4.3). The focus ring and
 * icons are non-text and need 3:1 (1.4.11); large text would also need only
 * 3:1, but no token is kept for large text alone, so all text is held to 4.5.
 */

const here = dirname(fileURLToPath(import.meta.url));
const srcDir = join(here, "..", "..");
const css = readFileSync(join(srcDir, "app", "globals.css"), "utf8");
const docs = readFileSync(
  join(srcDir, "..", "..", "docs", "09-ui-ux-spec.md"),
  "utf8",
);

type Theme = "day" | "night";
type Rgb = readonly [number, number, number];

/** The custom properties of one top-level rule, such as `:root` or `.dark`. */
function declarations(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const end = css.indexOf("\n}", start);
  if (start < 0 || end < 0)
    throw new Error(`no ${selector} rule in globals.css`);
  const found: Record<string, string> = {};
  for (const match of css
    .slice(start, end)
    .matchAll(/^\s*--([a-z0-9-]+):\s*([^;]+);/gm)) {
    found[match[1]] = match[2].trim();
  }
  return found;
}

const rootRule = declarations(":root");
const THEMES: Record<Theme, Record<string, string>> = {
  day: rootRule,
  // Night overrides the day rule; anything it leaves out is inherited.
  night: { ...rootRule, ...declarations(".dark") },
};

/** A token's colour in a theme, following var(--other) to a hex value. */
function colour(theme: Theme, token: string): string {
  let value = THEMES[theme][token];
  for (let hops = 0; value?.startsWith("var(--") && hops < 5; hops += 1) {
    value = THEMES[theme][value.slice(6, -1)];
  }
  if (!value || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new Error(`--${token} is not a hex colour in ${theme}: ${value}`);
  }
  return value.toLowerCase();
}

function rgb(hex: string): Rgb {
  return [1, 3, 5].map((at) =>
    parseInt(hex.slice(at, at + 2), 16),
  ) as unknown as Rgb;
}

/** WCAG 2.2 relative luminance. */
function luminance([r, g, b]: Rgb): number {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** A translucent colour laid over a surface, as `bg-red/5` on a card is painted. */
function over(top: Rgb, alpha: number, below: Rgb): Rgb {
  return top.map((c, i) =>
    Math.round(alpha * c + (1 - alpha) * below[i]),
  ) as unknown as Rgb;
}

/**
 * The surfaces text can sit on: the page canvas, cards, popovers and the day
 * sidebar (s1), muted panels and the chat canvas (s2), hover and secondary
 * fills (s3), and the accent tint of selected rows, the current nav item and
 * the open conversation row (accs). The night sidebar is the canvas.
 */
const SURFACES = ["bg", "s1", "s2", "s3", "accs"] as const;

interface Pair {
  what: string;
  fg: string;
  on: readonly string[];
  min: 4.5 | 3;
}

/** The squares of the branches (BranchMark.tsx): an icon, not text, and a word always beside it. */
const BRANCHES = ["agency", "studio", "ai", "tech"] as const;
const BRANCH_TINT = 0.16;
const CRITICAL_TINT = 0.13;
const DESTRUCTIVE_TINT = 0.08;

const PAIRS: readonly Pair[] = [
  { what: "main text", fg: "ink", on: SURFACES, min: 4.5 },
  { what: "sidebar links", fg: "ink2", on: SURFACES, min: 4.5 },
  { what: "secondary text", fg: "sub", on: SURFACES, min: 4.5 },
  {
    what: "tertiary text: group labels, times, counts",
    fg: "ter",
    on: SURFACES,
    min: 4.5,
  },
  { what: "accent text and links", fg: "acc2", on: SURFACES, min: 4.5 },
  { what: "status text, on track", fg: "ok", on: SURFACES, min: 4.5 },
  { what: "status text, critical", fg: "red", on: SURFACES, min: 4.5 },
  { what: "status text, attention", fg: "orn", on: SURFACES, min: 4.5 },
  { what: "status text, yellow", fg: "yel", on: SURFACES, min: 4.5 },
  { what: "status text, info", fg: "blu", on: SURFACES, min: 4.5 },
  {
    what: "text on the accent",
    fg: "primary-foreground",
    on: ["primary"],
    min: 4.5,
  },
  {
    what: "text on the accent, pointed at",
    fg: "primary-foreground",
    on: ["acch"],
    min: 4.5,
  },
  // components/ui/button.tsx, destructive: red words without a tint of their own.
  { what: "a button that takes away", fg: "redt", on: SURFACES, min: 4.5 },
  { what: "focus ring", fg: "ring", on: SURFACES, min: 3 },
];

function measure(theme: Theme) {
  const rows = PAIRS.flatMap((pair) =>
    pair.on.map((surface) => ({
      pair: `${pair.what} (--${pair.fg}) on --${surface}`,
      ratio: contrast(rgb(colour(theme, pair.fg)), rgb(colour(theme, surface))),
      min: pair.min,
    })),
  );
  // The sign-in alert's icon (login-alert.tsx): red on a 5 % red tint over the card.
  const red = rgb(colour(theme, "destructive"));
  rows.push({
    pair: "alert icon (--destructive) on the 5 % destructive tint over --card",
    ratio: contrast(red, over(red, 0.05, rgb(colour(theme, "card")))),
    min: 3,
  });
  // The word "Critical" on its red pill (components/data/Chip.tsx), and the
  // button that takes away while the pointer is on it: a red tint over the surface.
  for (const surface of SURFACES) {
    const below = rgb(colour(theme, surface));
    for (const [what, tint] of [
      ["critical pill", CRITICAL_TINT],
      ["destructive button, pointed at", DESTRUCTIVE_TINT],
    ] as const)
      rows.push({
        pair: `${what} (--redt) on --${surface}`,
        ratio: contrast(rgb(colour(theme, "redt")), over(red, tint, below)),
        min: 4.5,
      });
  }
  for (const branch of BRANCHES) {
    const mark = rgb(colour(theme, branch));
    for (const surface of SURFACES) {
      const below = rgb(colour(theme, surface));
      rows.push({
        pair: `icon of --${branch} on its tint over --${surface}`,
        ratio: contrast(mark, over(mark, BRANCH_TINT, below)),
        min: 3,
      });
      rows.push({
        pair: `filled square of --${branch} on --${surface}`,
        ratio: contrast(mark, below),
        min: 3,
      });
    }
    rows.push({
      pair: `icon (--sidebar) on the filled square of --${branch}`,
      ratio: contrast(rgb(colour(theme, "sidebar")), mark),
      min: 3,
    });
  }
  return rows;
}

describe("theme contrast (WCAG 2.2 AA)", () => {
  it("measures as WCAG does", () => {
    expect(contrast(rgb("#000000"), rgb("#ffffff"))).toBeCloseTo(21, 5);
    expect(contrast(rgb("#767676"), rgb("#ffffff"))).toBeCloseTo(4.54, 2);
    expect(contrast(rgb("#ffffff"), rgb("#ffffff"))).toBe(1);
  });

  it("reads every token and surface from globals.css in both themes", () => {
    for (const theme of ["day", "night"] as const) {
      for (const pair of PAIRS) {
        expect(colour(theme, pair.fg)).toMatch(/^#[0-9a-f]{6}$/);
        for (const surface of pair.on) {
          expect(colour(theme, surface)).toMatch(/^#[0-9a-f]{6}$/);
        }
      }
    }
    // Night really is another palette, not the day one inherited.
    expect(colour("night", "bg")).not.toBe(colour("day", "bg"));
  });

  it.each(["day", "night"] as const)(
    "%s: every text token reaches 4.5:1, and the focus ring and icons 3:1, on every surface",
    (theme) => {
      const rows = measure(theme);
      expect(rows).toHaveLength(57 + 6 + 10 + 44);
      const failures = rows
        .filter((row) => row.ratio < row.min)
        .map((row) => `${row.pair}: ${row.ratio.toFixed(2)} < ${row.min}`);
      expect(failures).toEqual([]);
    },
  );

  it("measures the branch squares as BranchMark paints them", () => {
    const mark = readFileSync(join(here, "BranchMark.tsx"), "utf8");
    for (const branch of BRANCHES) {
      expect(mark).toContain(
        `"bg-branch-${branch}/${BRANCH_TINT * 100} text-branch-${branch}"`,
      );
      expect(mark).toContain(`"bg-branch-${branch} text-sidebar"`);
      expect(css).toContain(`--color-branch-${branch}: var(--${branch});`);
    }
  });

  it("match the docs/09 §1 token table", () => {
    const section = docs.slice(
      docs.indexOf("## 1. Visual language"),
      docs.indexOf("## 2. Layout"),
    );
    const listed = new Map<string, [string, string]>();
    for (const line of section.split("\n")) {
      if (!line.trimStart().startsWith("| `--")) continue;
      const [, names, day, night] = line.split("|");
      const tokens = [...names.matchAll(/`--([a-z0-9]+)`/g)].map((m) => m[1]);
      const days = [...day.matchAll(/`(#[0-9a-f]{6})`/gi)].map((m) => m[1]);
      const nights = [...night.matchAll(/`(#[0-9a-f]{6})`/gi)].map((m) => m[1]);
      tokens.forEach((token, i) => listed.set(token, [days[i], nights[i]]));
    }
    const ter = /`--ter` is `(#[0-9a-f]{6})` \/ `(#[0-9a-f]{6})`/i.exec(
      section,
    );
    if (ter) listed.set("ter", [ter[1], ter[2]]);

    expect([...listed.keys()]).toEqual(
      expect.arrayContaining([
        "bg",
        "s1",
        "ink",
        "sub",
        "ter",
        "acc",
        "acc2",
        "accs",
        "red",
        ...BRANCHES,
      ]),
    );
    for (const [token, [day, night]] of listed) {
      expect([token, day?.toLowerCase(), night?.toLowerCase()]).toEqual([
        token,
        colour("day", token),
        colour("night", token),
      ]);
    }
  });

  it("measures the red pill and the destructive button as they are painted", () => {
    const chip = readFileSync(join(srcDir, "components/data/Chip.tsx"), "utf8");
    expect(chip).toContain(
      `"bg-status-critical/${CRITICAL_TINT * 100} border-status-critical/40 text-status-critical-text"`,
    );
    const button = readFileSync(
      join(srcDir, "components/ui/button.tsx"),
      "utf8",
    );
    expect(button).toContain(
      `bg-transparent text-status-critical-text hover:bg-destructive/${DESTRUCTIVE_TINT * 100}"`,
    );
    expect(css).toContain("--color-status-critical-text: var(--redt);");
  });
});
