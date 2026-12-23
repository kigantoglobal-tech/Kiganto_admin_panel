import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The schemas PostgREST exposes (supabase/config.jsonc api.schemas) stay
 * exactly public and graphql_public (P1-T04p security I-1, P1-T18 security
 * I-8). private holds definer building blocks (private.reach_*,
 * private.import_record, ...) that must never become RPCs; work, audit,
 * threads, delivery and auth_hooks are not for the Data API either.
 */
const CONFIG = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "supabase",
  "config.jsonc",
);

/** JSON with comments and trailing commas, as the Supabase CLI reads it. */
function parseJsonc(text: string): unknown {
  let out = "";
  let i = 0;
  let inString = false;
  while (i < text.length) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === "\\") {
        out += text[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (c === '"') inString = false;
      i += 1;
    } else if (c === '"') {
      inString = true;
      out += c;
      i += 1;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else {
      out += c;
      i += 1;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

describe("supabase/config.jsonc API schemas", () => {
  const config = parseJsonc(readFileSync(CONFIG, "utf8")) as {
    project_id?: string;
    api?: { schemas?: unknown; extra_search_path?: unknown };
  };

  it("is read (the parse works)", () => {
    expect(config.project_id).toBe("kiganto-os");
  });

  it("exposes exactly public and graphql_public", () => {
    expect(config.api?.schemas).toEqual(["public", "graphql_public"]);
  });

  it("never exposes private or another internal schema", () => {
    const schemas = (config.api?.schemas ?? []) as string[];
    for (const internal of [
      "private",
      "work",
      "audit",
      "threads",
      "delivery",
      "auth_hooks",
      "auth",
      "storage",
      "vault",
      "net",
      "cron",
      "extensions",
    ]) {
      expect(schemas, internal).not.toContain(internal);
    }
    // Nor through the search path PostgREST adds to every request.
    expect(config.api?.extra_search_path).not.toContain("private");
  });

  it("parses comments and trailing commas but keeps // inside strings", () => {
    expect(
      parseJsonc('{\n // a\n "u": "https://x.test", /* b */ "l": [1, 2,],\n}'),
    ).toEqual({ u: "https://x.test", l: [1, 2] });
  });
});
