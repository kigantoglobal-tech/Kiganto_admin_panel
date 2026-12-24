// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { hostOf, mayBeHostedProduction, onHostedDeploy } from "./hosting";

const NO_GLOBAL = {};

// What each host sets (P1-T27). Netlify's build has NETLIFY and CONTEXT; its
// serverless functions get only URL, SITE_NAME and SITE_ID at run time.
const HOSTS = {
  local: {},
  "Vercel production": { VERCEL: "1", VERCEL_ENV: "production" },
  "Vercel preview": { VERCEL: "1", VERCEL_ENV: "preview" },
  "Vercel development": { VERCEL: "1", VERCEL_ENV: "development" },
  "Vercel, no VERCEL_ENV": { VERCEL: "1" },
  "Netlify production build": { NETLIFY: "true", CONTEXT: "production" },
  "Netlify deploy-preview build": {
    NETLIFY: "true",
    CONTEXT: "deploy-preview",
  },
  "Netlify branch-deploy build": {
    NETLIFY: "true",
    CONTEXT: "branch-deploy",
  },
  "Netlify function at run time": {
    SITE_ID: "00000000-0000-4000-8000-000000000000",
    SITE_NAME: "kiganto-staging",
    URL: "https://kiganto-staging.netlify.app",
  },
} as const;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("hostOf", () => {
  it.each([
    ["local", "none"],
    ["Vercel production", "vercel"],
    ["Vercel preview", "vercel"],
    ["Vercel, no VERCEL_ENV", "vercel"],
    ["Netlify production build", "netlify"],
    ["Netlify deploy-preview build", "netlify"],
    ["Netlify branch-deploy build", "netlify"],
    ["Netlify function at run time", "netlify"],
  ] as const)("%s is %s", (host, expected) => {
    expect(hostOf(HOSTS[host], NO_GLOBAL)).toBe(expected);
  });

  it("any one Netlify signal is enough", () => {
    expect(hostOf({ NETLIFY: "true" }, NO_GLOBAL)).toBe("netlify");
    expect(hostOf({ CONTEXT: "dev" }, NO_GLOBAL)).toBe("netlify");
    expect(hostOf({ SITE_ID: "x" }, NO_GLOBAL)).toBe("netlify");
    // Netlify's edge functions (the Next.js proxy runs there) have the
    // `Netlify` global and none of the variables.
    expect(hostOf({}, { Netlify: { env: {} } })).toBe("netlify");
  });

  it("any one Vercel signal is enough; a value other than 1 still counts", () => {
    expect(hostOf({ VERCEL_ENV: "preview" }, NO_GLOBAL)).toBe("vercel");
    expect(hostOf({ VERCEL: "true" }, NO_GLOBAL)).toBe("vercel");
  });

  it("is unclear when both hosts' signals are present", () => {
    expect(
      hostOf({ VERCEL: "1", VERCEL_ENV: "preview", SITE_ID: "x" }, NO_GLOBAL),
    ).toBe("unclear");
    expect(hostOf({ VERCEL: "1" }, { Netlify: {} })).toBe("unclear");
  });

  it("ignores empty or blank values and a non-object Netlify global", () => {
    expect(
      hostOf(
        { VERCEL: "", VERCEL_ENV: " ", NETLIFY: "", CONTEXT: "", SITE_ID: "" },
        NO_GLOBAL,
      ),
    ).toBe("none");
    expect(hostOf({}, { Netlify: null })).toBe("none");
    expect(hostOf({}, { Netlify: "yes" })).toBe("none");
    expect(hostOf({}, null)).toBe("none");
  });

  it("reads process.env and globalThis by default", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("NETLIFY", "");
    vi.stubEnv("CONTEXT", "");
    vi.stubEnv("SITE_ID", "");
    expect(hostOf()).toBe("none");
    vi.stubGlobal("Netlify", { env: {} });
    expect(hostOf()).toBe("netlify");
  });
});

describe("onHostedDeploy", () => {
  it("is false only locally", () => {
    for (const [name, env] of Object.entries(HOSTS)) {
      expect(onHostedDeploy(env, NO_GLOBAL), name).toBe(name !== "local");
    }
    expect(onHostedDeploy({ VERCEL: "1", SITE_ID: "x" }, NO_GLOBAL)).toBe(true);
  });
});

describe("mayBeHostedProduction (the host-neutral production flag)", () => {
  it.each([
    ["local", false],
    ["Vercel preview", false],
    ["Vercel development", false],
    ["Vercel production", true],
    ["Vercel, no VERCEL_ENV", true],
    // Netlify: the deploy context cannot be read at run time, so every
    // Netlify deploy counts, previews and branch deploys included.
    ["Netlify production build", true],
    ["Netlify deploy-preview build", true],
    ["Netlify branch-deploy build", true],
    ["Netlify function at run time", true],
  ] as const)("%s: %s", (host, expected) => {
    expect(mayBeHostedProduction(HOSTS[host], NO_GLOBAL)).toBe(expected);
  });

  it("an unknown VERCEL_ENV, a Netlify edge and an unclear host count as production", () => {
    expect(
      mayBeHostedProduction({ VERCEL: "1", VERCEL_ENV: "staging" }, NO_GLOBAL),
    ).toBe(true);
    expect(mayBeHostedProduction({}, { Netlify: {} })).toBe(true);
    expect(
      mayBeHostedProduction(
        { VERCEL: "1", VERCEL_ENV: "preview", CONTEXT: "deploy-preview" },
        NO_GLOBAL,
      ),
    ).toBe(true);
  });
});
