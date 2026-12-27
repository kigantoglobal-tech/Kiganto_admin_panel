// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Next.js gives a server file a client reference for everything it imports from a "use client" file. A component or a
// type is fine; a class string or a helper is not: it turns into the text of an error function on the page.
const SRC = resolve(__dirname);
const ENTRIES = new Set([
  "page",
  "layout",
  "loading",
  "not-found",
  "template",
  "default",
  "route",
]);

const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !/\.(test|d)\.tsx?$/.test(file))
  .map((file) => join(SRC, file));
const text = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));
const isClient = (file: string) =>
  /^\s*(?:(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*["']use client["']/.test(
    text.get(file) ?? "",
  );

function target(from: string, spec: string): string | undefined {
  const base = spec.startsWith("@/")
    ? join(SRC, spec.slice(2))
    : resolve(dirname(from), spec);
  return [
    `${base}.tsx`,
    `${base}.ts`,
    join(base, "index.ts"),
    join(base, "index.tsx"),
  ].find((file) => existsSync(file));
}

function plainValues(from: string): string[] {
  const found: string[] = [];
  for (const [, type, names, spec] of (text.get(from) ?? "").matchAll(
    /import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']((?:@\/|\.)[^"']+)["']/g,
  )) {
    const file = target(from, spec);
    if (type || !file || !isClient(file)) continue;
    for (const part of names.split(",")) {
      const name = part.trim().split(/\s+as\s+/)[0];
      if (!name || name.startsWith("type ")) continue;
      if (!/^[A-Z](?:$|[A-Za-z0-9]*[a-z])/.test(name)) found.push(name);
    }
  }
  return found;
}

describe("server files and client files", () => {
  it("reads the source tree", () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.some(isClient)).toBe(true);
  });

  it("no server file imports a plain value from a client file", () => {
    // A file without "use client" that only client files use is a client file too, so only pages, layouts and what they
    // import directly or through other server files are checked.
    const seen = new Set<string>();
    const queue = files.filter((file) =>
      ENTRIES.has(basename(file).replace(/[.]tsx?$/, "")),
    );
    expect(queue.length).toBeGreaterThan(20);
    const wrong: string[] = [];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file) || isClient(file)) continue;
      seen.add(file);
      for (const name of plainValues(file))
        wrong.push(`${file.slice(SRC.length + 1)}: ${name}`);
      for (const [, spec] of (text.get(file) ?? "").matchAll(
        /from\s+["']((?:@\/|\.)[^"']+)["']/g,
      )) {
        const next = target(file, spec);
        if (next) queue.push(next);
      }
    }
    expect(wrong).toEqual([]);
  });
});
