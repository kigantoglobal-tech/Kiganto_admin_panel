// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Every place that scrolls sideways uses components/data/ScrollRegion.tsx: the
// keyboard can reach and scroll it, and it never widens the page (axe:
// scrollable-region-focusable; P5-T02).
const SRC = join(process.cwd(), "src");
const FRAME = "components/data/ScrollRegion.tsx";
const SCROLLS = /(?<![\w-])overflow-(?:x-)?(?:auto|scroll)(?![\w-])/;

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

/** The opening tags in `text` whose own classes scroll sideways, but for those that need no frame. */
export function bareScrollers(text: string): string[] {
  const found: string[] = [];
  text.split("\n").forEach((line, i, lines) => {
    if (!SCROLLS.test(line)) return;
    let start = i;
    while (start > 0 && !/<[A-Za-z]/.test(lines[start])) start -= 1;
    const tag = lines.slice(start, i + 1).join("\n");
    // A row of links is reached link by link; it needs a name of its own.
    if (/<nav\b[^>]*\baria-label=/.test(tag)) return;
    // A short list that scrolls up and down inside a pop-up.
    if (/<ul\b/.test(tag) && /\bmax-h-/.test(tag)) return;
    if (/\bmax-h-\d+ w-\d+ overflow-auto\b/.test(line)) return;
    found.push(`${i + 1}: ${line.trim()}`);
  });
  return found;
}

describe("places that scroll sideways", () => {
  it("all use ScrollRegion", () => {
    const bare = sources(SRC)
      .filter((path) => relative(SRC, path).replaceAll("\\", "/") !== FRAME)
      .flatMap((path) =>
        bareScrollers(readFileSync(path, "utf8")).map(
          (hit) => `${relative(SRC, path)}:${hit}`,
        ),
      );
    expect(bare).toEqual([]);
    // Reads every file of src: more than 5 seconds on a busy PC.
  }, 60_000);

  it.each([
    ['<div className="overflow-x-auto rounded-xl border">', 1],
    ['<div\n  role="region"\n  className="relative md:overflow-x-auto"\n>', 1],
    ['<div className="flex overflow-x-scroll">', 1],
    ['<div className="overflow-auto">', 1],
    ['<nav className="overflow-x-auto">', 1],
    ['<nav aria-label="Brand pages" className="overflow-x-auto border-b">', 0],
    ['<div className="overflow-y-auto">', 0],
    ['<div className="overflow-hidden">', 0],
  ])("%s", (markup, hits) => {
    expect(bareScrollers(markup)).toHaveLength(hits);
  });
});
