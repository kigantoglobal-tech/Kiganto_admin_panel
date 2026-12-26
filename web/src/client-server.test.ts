// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// `next build` refuses a "use client" file that reaches server-only code through its imports. No unit test notices, so
// this one follows the imports. A "use server" file ends the way: the browser only gets a reference to its actions.
const SRC = resolve(__dirname);
const SERVER_ONLY = new Set(["next/headers", "next/server", "server-only"]);

const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => /[.]tsx?$/.test(file) && !/[.](test|d)[.]tsx?$/.test(file))
  .map((file) => join(SRC, file));
const text = new Map(files.map((file) => [file, readFileSync(file, "utf8")]));

function starts(file: string, directive: string): boolean {
  const code = (text.get(file) ?? "")
    .replace(/^(?:\s*(?:[/][/][^\n]*\n|[/][*][\s\S]*?[*][/]))+/, "")
    .trimStart();
  return code.startsWith(`"${directive}"`) || code.startsWith(`'${directive}'`);
}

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

/** What a file really loads: not `import type`, nor braces that hold types only. */
function imports(file: string): string[] {
  const found: string[] = [];
  for (const [, names, spec, bare] of (text.get(file) ?? "").matchAll(
    /(?:import|export)\s+(?!type\s)([^;"']*?)\s*from\s+["']([^"']+)["']|import\s+["']([^"']+)["']/g,
  )) {
    const parts = /^[{]([^}]*)[}]$/.exec(names?.trim() ?? "")?.[1];
    const typesOnly =
      parts !== undefined &&
      parts
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
        .every((part) => part.startsWith("type "));
    if (!typesOnly) found.push(spec ?? bare);
  }
  return found;
}

function wayToServer(start: string): string | null {
  const seen = new Set([start]);
  const queue = [[start]];
  for (let way = queue.shift(); way; way = queue.shift()) {
    const file = way[way.length - 1];
    for (const spec of imports(file)) {
      if (SERVER_ONLY.has(spec))
        return [...way.map((step) => step.slice(SRC.length + 1)), spec].join(
          " -> ",
        );
      if (!/^(@[/]|[.])/.test(spec)) continue;
      const next = target(file, spec);
      if (!next || seen.has(next) || starts(next, "use server")) continue;
      seen.add(next);
      queue.push([...way, next]);
    }
  }
  return null;
}

describe("client files", () => {
  const client = files.filter((file) => starts(file, "use client"));

  it("are found, and a server file does reach the server", () => {
    expect(client.length).toBeGreaterThan(50);
    expect(wayToServer(join(SRC, "lib", "supabase", "server.ts"))).toContain(
      "next/headers",
    );
  });

  it("reach no server-only code", () => {
    expect(client.map(wayToServer).filter((way) => way !== null)).toEqual([]);
  });
});
