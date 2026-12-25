// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hostOf, runsLocally } from "./hosting";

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

describe("runsLocally", () => {
  const LOCAL_URL = "http://127.0.0.1:54321";
  const HOSTED_URL = "https://abcdefghijklmnopqrst.supabase.co";
  const local = (env: Record<string, string>, runtime: unknown = NO_GLOBAL) =>
    runsLocally({ NEXT_PUBLIC_SUPABASE_URL: LOCAL_URL, ...env }, runtime);

  it.each([LOCAL_URL, "http://localhost:54321", ` ${LOCAL_URL}/ `])(
    "is true with Supabase at %s and no host signal",
    (url) => {
      expect(local({ NEXT_PUBLIC_SUPABASE_URL: url })).toBe(true);
    },
  );

  // Security M-1: a host we do not know sets nothing hostOf looks at.
  it.each([
    ["an unknown host", {}],
    ["a container", { HOSTNAME: "3f2a9c1b7d44", PORT: "3000" }],
    ["a VPS", { HOME: "/root", USER: "root", NODE_ENV: "production" }],
    ["Cloudflare Pages", { CF_PAGES: "1" }],
    ["Render", { RENDER: "true" }],
    ["Cloud Run", { K_SERVICE: "web", PORT: "8080" }],
  ])("is false on %s", (_label, env) => {
    expect(hostOf(env, NO_GLOBAL)).toBe("none");
    expect(local({ ...env, NEXT_PUBLIC_SUPABASE_URL: HOSTED_URL })).toBe(false);
  });

  it.each([
    "",
    "not a url",
    "127.0.0.1:54321",
    "file://localhost/x",
    "http://0.0.0.0:54321",
    "http://192.168.1.10:54321",
    "http://kong:8000",
    "http://localhost.example.com",
    "http://127.0.0.1.example.com",
    "http://localhost@example.com",
    "https://example.com/?u=http://localhost",
  ])("is false with Supabase at %j", (url) => {
    expect(local({ NEXT_PUBLIC_SUPABASE_URL: url })).toBe(false);
  });

  it("is false when the Supabase URL is not set", () => {
    expect(runsLocally({}, NO_GLOBAL)).toBe(false);
  });

  it("is false on every known host, whatever the Supabase URL says", () => {
    for (const [name, env] of Object.entries(HOSTS)) {
      expect(local(env), name).toBe(name === "local");
    }
    expect(local({ VERCEL: "1", SITE_ID: "x" })).toBe(false);
    expect(local({}, { Netlify: {} })).toBe(false);
  });

  it("reads the built-in Supabase URL and globalThis by default", () => {
    for (const name of [
      "VERCEL",
      "VERCEL_ENV",
      "NETLIFY",
      "CONTEXT",
      "SITE_ID",
    ]) {
      vi.stubEnv(name, "");
    }
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", LOCAL_URL);
    expect(runsLocally()).toBe(true);
    vi.stubGlobal("Netlify", { env: {} });
    expect(runsLocally()).toBe(false);
    vi.unstubAllGlobals();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", HOSTED_URL);
    expect(runsLocally()).toBe(false);
  });

  it("reads the URL literally, so Next.js can build it in", () => {
    const source = readFileSync(
      fileURLToPath(new URL("./hosting.ts", import.meta.url)),
      "utf8",
    );
    expect(source).toContain("? process.env.NEXT_PUBLIC_SUPABASE_URL");
  });
});
