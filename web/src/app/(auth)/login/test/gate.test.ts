import { describe, expect, it } from "vitest";
import {
  parseTestEmail,
  parseTestPassword,
  TEST_PASSWORD_MAX,
  TEST_PASSWORD_MIN,
  testSignInEnabled,
} from "./gate";

describe("testSignInEnabled", () => {
  it("is on only with KIGANTO_TEST_SIGN_IN=on outside Vercel production", () => {
    expect(testSignInEnabled({ KIGANTO_TEST_SIGN_IN: "on" })).toBe(true);
    expect(
      testSignInEnabled({ KIGANTO_TEST_SIGN_IN: "on", VERCEL_ENV: "preview" }),
    ).toBe(true);
  });

  it.each([
    ["unset", {}],
    ["empty", { KIGANTO_TEST_SIGN_IN: "" }],
    ["true", { KIGANTO_TEST_SIGN_IN: "true" }],
    ["1", { KIGANTO_TEST_SIGN_IN: "1" }],
    ["ON", { KIGANTO_TEST_SIGN_IN: "ON" }],
    ["on with a space", { KIGANTO_TEST_SIGN_IN: "on " }],
    [
      "on in Vercel production",
      { KIGANTO_TEST_SIGN_IN: "on", VERCEL_ENV: "production" },
    ],
  ])("is off when the setting is %s", (_label, env) => {
    expect(testSignInEnabled(env)).toBe(false);
  });

  it("does not use a NEXT_PUBLIC_ setting (it must never reach the browser)", () => {
    expect(testSignInEnabled({ NEXT_PUBLIC_KIGANTO_TEST_SIGN_IN: "on" })).toBe(
      false,
    );
  });
});

describe("parseTestEmail", () => {
  it.each([
    ["jai.test@kigantoglobal.test", "jai.test@kigantoglobal.test"],
    ["Jai.Test@KigantoGlobal.TEST", "jai.test@kigantoglobal.test"],
    ["  jai.test@kigantoglobal.test  ", "jai.test@kigantoglobal.test"],
    ["e2e_runner-1@kigantoglobal.test", "e2e_runner-1@kigantoglobal.test"],
  ])("accepts %s", (input, expected) => {
    expect(parseTestEmail(input)).toBe(expected);
  });

  it.each([
    "jai.test@kigantoglobal.com",
    "jai.test@sub.kigantoglobal.test",
    "jai.test@kigantoglobal.test.",
    "jai.test@evilkigantoglobal.test",
    "jai.test@kigantoglobal.test.example.com",
    "jai.test+x@kigantoglobal.test",
    '"jai.test"@kigantoglobal.test',
    "jai..test@kigantoglobal.test",
    ".jai@kigantoglobal.test",
    "jai.test@kigantoglobal.test@example.com",
    "jai.test@kigantoglobal.tеst", // Cyrillic e
    "@kigantoglobal.test",
    "",
  ])("refuses %s", (input) => {
    expect(parseTestEmail(input)).toBeNull();
  });

  it("refuses values that are not text", () => {
    expect(parseTestEmail(null)).toBeNull();
    expect(parseTestEmail(new File([], "x"))).toBeNull();
  });
});

describe("parseTestPassword", () => {
  it("accepts the allowed lengths, unchanged", () => {
    const min = "a".repeat(TEST_PASSWORD_MIN);
    const max = "b".repeat(TEST_PASSWORD_MAX);
    expect(parseTestPassword(min)).toBe(min);
    expect(parseTestPassword(max)).toBe(max);
    expect(parseTestPassword(` ${min} `)).toBe(` ${min} `);
  });

  it("refuses too short, too long and non-text values", () => {
    expect(parseTestPassword("a".repeat(TEST_PASSWORD_MIN - 1))).toBeNull();
    expect(parseTestPassword("a".repeat(TEST_PASSWORD_MAX + 1))).toBeNull();
    expect(parseTestPassword(null)).toBeNull();
  });
});
