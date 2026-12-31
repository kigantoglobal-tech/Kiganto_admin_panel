// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Every exported loader in components/home calls requireMe() first (P1-T08:
 * data loaders under (app) do; require-me.test.ts scans pages and Server
 * Functions, this scans the home's own loader and section modules).
 */
describe("home loaders and sections call requireMe()", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const modules = readdirSync(dir).filter(
    (f) =>
      /\.tsx?$/.test(f) &&
      !f.includes(".test.") &&
      !["model.ts", "tiles.ts", "parts.tsx", "testing.ts"].includes(f),
  );

  it("finds the modules", () => {
    expect(modules).toEqual(
      expect.arrayContaining(["data.ts", "Blocks.tsx", "MoreForYou.tsx"]),
    );
  });

  it.each(modules)(
    "%s: every exported async function starts with await requireMe()",
    (file) => {
      const lines = readFileSync(join(dir, file), "utf8").split("\n");
      const bodies: [string, string][] = [];
      lines.forEach((line, i) => {
        const name = /^export async function (\w+)/.exec(line)?.[1];
        if (!name) return;
        // The signature ends on the first column-0 line ending in ") {" or "> {".
        let j = i;
        while (j < lines.length && !/^\S.*[)>] \{$/.test(lines[j])) j += 1;
        let k = j + 1;
        while (k < lines.length && lines[k].trim() === "") k += 1;
        bodies.push([name, lines[k] ?? ""]);
      });
      for (const [name, first] of bodies) {
        expect(
          /^ {2}(const me = )?await requireMe\(\);$/.test(first),
          `${file} ${name}: ${first}`,
        ).toBe(true);
      }
      if (bodies.length > 0) {
        expect(lines.join("\n")).toContain('from "@/lib/auth/require-me"');
      }
    },
  );
});

/**
 * A grid without a column of its own on a phone is as wide as its longest
 * line, also one that is cut short: the page then scrolls sideways
 * (P4-T10 round 2, found at 375 px with long task titles).
 */
it("gives every grid of the home a column that can shrink on a phone", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const loose = readdirSync(dir)
    .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
    .flatMap((f) =>
      [
        ...readFileSync(join(dir, f), "utf8").matchAll(
          /"(?:[^"\n]* )?grid [^"\n]*"/g,
        ),
      ]
        .map((m) => m[0])
        .filter((c) => !c.includes(" grid-cols-1"))
        .map((c) => `${f}: ${c}`),
    );
  expect(loose).toEqual([]);
});
