import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NOTIFICATION_KINDS } from "./kinds";

const specFile = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "spec",
  "notification_kinds.json",
);

describe("notification kinds", () => {
  it("are exactly spec/notification_kinds.json (in order, every field)", () => {
    const spec = JSON.parse(readFileSync(specFile, "utf8")) as unknown[];
    const ours = NOTIFICATION_KINDS.map((k) => {
      const copy: Partial<typeof k> = { ...k };
      delete copy.label;
      return copy;
    });
    expect(ours).toEqual(spec);
  });

  it("each has a sentence-case label with no emoji", () => {
    for (const k of NOTIFICATION_KINDS) {
      expect(k.label[0]).toBe(k.label[0].toUpperCase());
      // Product names keep their capitals; nothing else after the first letter does.
      const rest = k.label.replace(/WhatsApp/g, "x").slice(1);
      expect(rest).not.toMatch(/\b[A-Z][a-z]/);
      expect(k.label).not.toMatch(/\p{Extended_Pictographic}/u);
      // Panel only (P1-T25): no kind promises a Google Sheet.
      expect(`${k.label} ${k.text}`).not.toMatch(/google sheet/i);
    }
  });
});
