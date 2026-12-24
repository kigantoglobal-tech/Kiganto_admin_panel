import { describe, expect, it } from "vitest";
import {
  parseTestEmail,
  parseTestPassword,
  TEST_PASSWORD_MAX,
  TEST_PASSWORD_MIN,
  testSignInEnabled,
} from "./gate";

const ON = { KIGANTO_TEST_SIGN_IN: "on" } as const;
const NO_GLOBAL = {};

describe("testSignInEnabled", () => {
  it("is on with KIGANTO_TEST_SIGN_IN=on locally and on Vercel preview or development", () => {
    expect(testSignInEnabled(ON, NO_GLOBAL)).toBe(true);
    expect(
      testSignInEnabled(
        { ...ON, VERCEL: "1", VERCEL_ENV: "preview" },
        NO_GLOBAL,
      ),
    ).toBe(true);
    expect(
      testSignInEnabled(
        { ...ON, VERCEL: "1", VERCEL_ENV: "development" },
        NO_GLOBAL,
      ),
    ).toBe(true);
  });

  it.each([
    ["unset", {}],
    ["empty", { KIGANTO_TEST_SIGN_IN: "" }],
    ["true", { KIGANTO_TEST_SIGN_IN: "true" }],
    ["1", { KIGANTO_TEST_SIGN_IN: "1" }],
    ["ON", { KIGANTO_TEST_SIGN_IN: "ON" }],
    ["on with a space", { KIGANTO_TEST_SIGN_IN: "on " }],
  ])("is off when the setting is %s", (_label, env) => {
    expect(testSignInEnabled(env, NO_GLOBAL)).toBe(false);
  });

  // P1-T27: the test sign-in never runs in production on any host. On
  // Netlify every deploy is refused: CONTEXT exists only during the build, so
  // a function cannot tell production from a preview.
  it.each([
    ["Vercel production", { VERCEL: "1", VERCEL_ENV: "production" }],
    ["Vercel production, VERCEL_ENV only", { VERCEL_ENV: "production" }],
    ["Vercel without VERCEL_ENV", { VERCEL: "1" }],
    ["Vercel with an unknown VERCEL_ENV", { VERCEL: "1", VERCEL_ENV: "x" }],
    [
      "the Netlify production build",
      { NETLIFY: "true", CONTEXT: "production" },
    ],
    [
      "a Netlify deploy-preview build",
      { NETLIFY: "true", CONTEXT: "deploy-preview" },
    ],
    [
      "a Netlify branch-deploy build",
      { NETLIFY: "true", CONTEXT: "branch-deploy" },
    ],
    [
      "a Netlify function at run time (no CONTEXT)",
      { SITE_ID: "00000000-0000-4000-8000-000000000000", SITE_NAME: "s" },
    ],
    [
      "both hosts' signals at once",
      { VERCEL: "1", VERCEL_ENV: "preview", CONTEXT: "deploy-preview" },
    ],
  ])("is off on %s even with the setting on", (_label, host) => {
    expect(testSignInEnabled({ ...ON, ...host }, NO_GLOBAL)).toBe(false);
  });

  it("is off in a Netlify edge function (the proxy), which has only the Netlify global", () => {
    expect(testSignInEnabled(ON, { Netlify: { env: {} } })).toBe(false);
  });

  it("does not use a NEXT_PUBLIC_ setting (it must never reach the browser)", () => {
    expect(
      testSignInEnabled({ NEXT_PUBLIC_KIGANTO_TEST_SIGN_IN: "on" }, NO_GLOBAL),
    ).toBe(false);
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
