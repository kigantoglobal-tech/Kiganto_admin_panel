import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { sniffMime } from "./mime";

/**
 * The attachment-check edge function sniffs with a copy of sniffMime
 * (supabase/functions/_shared/sniff.ts, P1-T07): Deno cannot import from
 * web/. The copy must be the same code, so the browser and the server never
 * disagree about a file.
 */
const here = dirname(fileURLToPath(import.meta.url));
const SERVER = join(
  here,
  "..",
  "..",
  "..",
  "..",
  "supabase",
  "functions",
  "_shared",
  "sniff.ts",
);

/** From `export type AllowedMime` to the end of sniffMime, spacing ignored. */
function sniffCode(text: string): string {
  const start = text.indexOf("export type AllowedMime");
  const fn = text.indexOf("export function sniffMime");
  const end = text.indexOf("\n}\n", fn);
  expect([start, fn, end].every((i) => i >= 0)).toBe(true);
  return text
    .slice(start, end + 2)
    .replace(/\s+/g, " ")
    .replace(/,\s*([)\]}])/g, "$1");
}

describe("sniffMime in the browser and in the attachment-check function", () => {
  it("is the same code", () => {
    const browser = readFileSync(join(here, "mime.ts"), "utf8");
    const server = readFileSync(SERVER, "utf8");
    expect(sniffCode(server)).toBe(sniffCode(browser));
    expect(server).toContain("export const MAX_UPLOAD_BYTES = 26_214_400;");
  });

  it("the comparison is not vacuous: it covers the HTML and SVG refusal", () => {
    const code = sniffCode(readFileSync(join(here, "mime.ts"), "utf8"));
    expect(code).toContain("Web pages and SVG files can't be attached.");
    expect(sniffMime(new TextEncoder().encode("<svg/>"), "a.png").ok).toBe(
      false,
    );
  });
});
