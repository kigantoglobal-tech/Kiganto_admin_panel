// Which browser test files a CI machine runs: `node scripts/e2e-part.mjs 2/3` prints the second of three parts.
// Every *.spec.ts under web/e2e is in exactly one part, so a new file needs no line here. The size of a file stands for its
// time; a11y.spec.ts opens every page and takes longer than its size says.
import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "e2e");
const LONG = { "a11y.spec.ts": 60_000 };

/** The files as { name, weight }, split into `parts` lists of about the same weight: the heaviest first, each to the lightest list. */
export function split(files, parts) {
  const lists = Array.from({ length: parts }, () => ({ weight: 0, names: [] }));
  const sorted = [...files].sort(
    (a, b) => b.weight - a.weight || a.name.localeCompare(b.name, "en"),
  );
  for (const { name, weight } of sorted) {
    const list = lists.reduce((low, l) => (l.weight < low.weight ? l : low));
    list.names.push(name);
    list.weight += weight;
  }
  return lists.map(({ names }) => names.sort());
}

export function specs(dir = DIR) {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => /\.spec\.tsx?$/.test(name))
    .map((name) => ({
      name,
      weight: LONG[name] ?? statSync(join(dir, name)).size,
    }));
}

export function part(text, files = specs()) {
  const [, at, of] = /^([1-9])\/([1-9])$/.exec(text ?? "") ?? [];
  if (!at || Number(at) > Number(of))
    throw new Error(`Say which part, such as 1/3, not "${text}"`);
  return split(files, Number(of))[Number(at) - 1];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  console.log(
    part(process.argv[2])
      .map((name) => `e2e/${name}`)
      .join("\n"),
  );
}
