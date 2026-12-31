import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { flattenNav, navForRole } from "@/lib/nav";
import { FILLED, NAV_COLOURS, TINT } from "./NavMark";

/*
 * The squares of the menu as they are painted (WCAG 1.4.11, 3:1 for an icon):
 * --icp of the colour, the rest black, on a 16 % tint of the colour itself, and
 * the filled square of the current page. The tokens come from globals.css.
 */
const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../app/globals.css"),
  "utf8",
);
type Rgb = number[];
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const mix = (a: Rgb, share: number, b: Rgb): Rgb =>
  a.map((c, i) => share * c + (1 - share) * b[i]);
function contrast(a: Rgb, b: Rgb): number {
  const light = (colour: Rgb) => {
    const [r, g, bl] = colour.map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}
function token(selector: string, name: string): string {
  const start = css.indexOf(`\n${selector} {`);
  const rule = css.slice(start, css.indexOf("\n}", start));
  return new RegExp(`--${name}: ([^;]+);`).exec(rule)![1];
}

describe("the squares of the menu", () => {
  const entries = flattenNav(navForRole("founder", { without: [] }));

  it("every entry has a colour of its own; the branches have theirs in the theme", () => {
    const plain = entries.filter((link) => !link.branch).map((link) => link.id);
    expect(Object.keys(NAV_COLOURS).sort()).toEqual([...plain].sort());
    expect(new Set(Object.values(NAV_COLOURS)).size).toBe(plain.length);
  });

  it("are painted as measured here", () => {
    expect(TINT).toBe(
      "bg-[color-mix(in_srgb,var(--c)_16%,transparent)] text-[color-mix(in_srgb,var(--c)_var(--icp),#000)]",
    );
    expect(FILLED).toBe(
      "bg-[color-mix(in_srgb,var(--c)_var(--icp),#000)] text-sidebar",
    );
  });

  it.each([
    // By day the menu is white (--s1), by night the canvas; the phone's list is
    // a card. Pointed at: --s2 and --s3. On --accs, the current page, it is filled.
    ["day", ":root", ["s1", "s2", "s3"], "s1"],
    ["night", ".dark", ["bg", "s1", "s2", "s3"], "bg"],
  ])("%s: icon and filled square reach 3:1", (_, theme, grounds, menu) => {
    const share = parseInt(token(theme, "icp"), 10) / 100;
    const failures: string[] = [];
    for (const [id, look] of Object.entries(NAV_COLOURS)) {
      const [day, night = day] = look.match(/#[0-9a-f]{6}/g)!;
      const raw = rgb(theme === ".dark" ? night : day);
      const ink = mix(raw, share, [0, 0, 0]);
      const check = (what: string, a: Rgb, b: Rgb) => {
        const ratio = contrast(a, b);
        if (ratio < 3) failures.push(`${id} ${what}: ${ratio.toFixed(2)}`);
      };
      for (const ground of grounds) {
        const below = rgb(token(theme, ground));
        check(`tint on --${ground}`, ink, mix(raw, 0.16, below));
      }
      check("filled on --accs", ink, rgb(token(theme, "accs")));
      check("icon on the filled square", rgb(token(theme, menu)), ink);
    }
    expect(failures).toEqual([]);
  });
});
