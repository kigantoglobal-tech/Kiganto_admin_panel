// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { STILL_TO_COME } from "./lib/nav";

// No link in the panel leads to a missing page (P4-T12). The links are the paths written in the source, and those the
// database puts in front of people: Get started (spec role profiles), pages of remarks, alert rules and notifications.
const SRC = resolve(__dirname);
const ROOT = resolve(SRC, "../..");

/**
 * Pages that are being built on other branches. The test fails once one of them is here: take its line out in lib/nav.ts,
 * and the menu shows it.
 */
const ELSEWHERE: readonly string[] = STILL_TO_COME;

/**
 * Paths written out in full that only a page with a [param] answers: a wrong last word ("/people/mee") looks the same.
 * Each is right; a new one is added here after a look.
 */
const NAMED_BY_PARAM: readonly string[] = [
  "/tech/defects/*",
  "/tech/evaluations/*",
  "/tech/incidents/*",
  "/tech/releases/*",
];

const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).map(
  (file) => file.replaceAll("\\", "/"),
);

/** "/brands/[slug]" for app/(app)/brands/[slug]/page.tsx; route handlers and files in public/ count too. */
const routes = files
  .filter((file) => /^app[/](?:.*[/])?(?:page[.]tsx|route[.]ts)$/.test(file))
  .map(
    (file) =>
      `/${dirname(file)
        .split("/")
        .slice(1)
        .filter((part) => !/^[(].*[)]$/.test(part))
        .join("/")}`,
  );

/** A path of the source, "/tasks/${key}", as segments; "*" stands for anything filled in at run time. */
function segments(path: string): string[] {
  return path
    .replace(/[$][{][^}]*(?:[}]|$)/g, "*")
    .split(/[?#]/)[0]
    .split("/")
    .filter(Boolean);
}

function exists(path: string, plain = false): boolean {
  const want = segments(path);
  return routes.some((route) => {
    const have = route.split("/").filter(Boolean);
    // [[...rest]] answers with nothing after it, and with any number of parts.
    if (have.at(-1)?.startsWith("[[...")) {
      have.pop();
      while (have.length < want.length) have.push("[rest]");
    }
    return (
      have.length === want.length &&
      have.every(
        (part, i) =>
          part === want[i] ||
          want[i].includes("*") ||
          (part.startsWith("[") && !plain),
      )
    );
  });
}

function linesOf(path: string): string {
  return readFileSync(path, "utf8");
}

/**
 * Every path written in the source, wherever it stands: a href, a redirect, a map of pages, a prefix. Comments are left
 * out. A template that has quotes of its own ends there: "/tasks/${encode(" is "/tasks/*".
 */
function sourceLinks(): Map<string, string> {
  const found = new Map<string, string>();
  for (const file of files) {
    if (!/[.]tsx?$/.test(file) || /[.](test|d)[.]tsx?$/.test(file)) continue;
    const text = linesOf(join(SRC, file)).replace(
      /^\s*(?:[*]|[/][/]|[/][*]).*$/gm,
      "",
    );
    for (const [, path] of text.matchAll(
      /["'`]([/](?:[a-z][^"'`\s\\]*|[$][{][^"'`]*)?)/g,
    ))
      if (!found.has(path)) found.set(path, file);
  }
  return found;
}

/**
 * The paths the database gives: 'x/' || id is "/x/*", also in SQL kept in a string, where each quote is doubled. A part
 * after || is the middle of a path, not one of its own.
 */
function databaseLinks(): Map<string, string> {
  const found = new Map<string, string>();
  const seed = linesOf(join(ROOT, "supabase/seed/reference.sql"));
  for (const [, path] of seed.matchAll(/"link_path": "([/][^"]*)"/g))
    found.set(path, "reference.sql, Get started");
  const dir = join(ROOT, "supabase/migrations");
  for (const file of readdirSync(dir)) {
    const text = linesOf(join(dir, file)).replace(/--.*$/gm, "");
    for (const [, path, more] of text.matchAll(
      /(?<![|]{2}\s*'?)'([/][a-z][a-z/_-]*(?:[?][^']*)?)''?(\s*[|]{2})?/g,
    )) {
      const whole = more ? (path.endsWith("/") ? `${path}*` : path) : path;
      if (!found.has(whole)) found.set(whole, file);
    }
  }
  return found;
}

/** Not pages: what the server and the browser fetch, and prefixes of those in proxy rules. */
const NOT_PAGES =
  /^[/](?:api|auth)(?:[/]|$)|^[/](?:sw|manifest|robots|sitemap|favicon|icons|starter)\b/;

describe("internal links", () => {
  const source = sourceLinks();
  const database = databaseLinks();

  it("reads the routes and the links", () => {
    expect(routes).toEqual(
      expect.arrayContaining(["/", "/inbox", "/tasks/[key]", "/people/me"]),
    );
    for (const path of ["/settings/delegation", "/calendar/new", "/no-access"])
      expect([...source.keys()], path).toContain(path);
    for (const path of ["/settings/profile", "/people/me?tab=policies"])
      expect([...database.keys()], path).toContain(path);
    expect([...database.keys()]).toContain("/tasks/*");
    expect(source.size).toBeGreaterThan(150);
    expect(database.size).toBeGreaterThan(30);
    expect(exists("/no-such-page")).toBe(false);
    expect(exists("/tasks/KG-1/more")).toBe(false);
  });

  it("each lead to a page that exists", () => {
    const missing = [...source, ...database]
      .filter(([path]) => !NOT_PAGES.test(path))
      .filter(
        ([path]) =>
          !exists(path) &&
          !ELSEWHERE.includes(`/${segments(path).join("/")}`) &&
          !ELSEWHERE.some((page) =>
            `/${segments(path).join("/")}`.startsWith(`${page}/`),
          ),
      )
      .map(([path, where]) => `${path} (${where})`);
    expect(missing).toEqual([]);
  });

  it("the pages still to come are not here yet", () => {
    // A page of its own: /agency/ads/[id] would answer /agency/ads/meta too.
    expect(ELSEWHERE.filter((page) => exists(page, true))).toEqual([]);
  });

  it("a path written out in full names a page of its own, not just any [param]", () => {
    const loose = [...source.keys(), ...database.keys()]
      .filter(
        (path) =>
          !NOT_PAGES.test(path) &&
          !path.includes("[") &&
          !ELSEWHERE.includes(path) &&
          exists(path) &&
          !exists(path, true),
      )
      .map((path) => `/${segments(path).join("/")}`);
    expect([...new Set(loose)].sort()).toEqual(NAMED_BY_PARAM);
  });
});
