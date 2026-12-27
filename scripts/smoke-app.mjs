#!/usr/bin/env node
// Deploy smoke check of the web app (P1-T23, P1-T27, P5-T06). Run after every staging and production deploy:
//
//   SMOKE_APP_ORIGIN=https://<staging app host> node scripts/smoke-app.mjs
//   SMOKE_APP_ORIGIN=https://<panel address> SMOKE_TARGET=production node scripts/smoke-app.mjs
//
// The checks are the same; SMOKE_TARGET only changes which setup guide a message points to.
// Staging is public on Netlify's free plan, so no secret is needed. It checks what protects a public site:
// 1. /login answers 200: the deploy works, and the Netlify project is public (a private project shows
//    Netlify's own sign-in page to everyone but the team owner).
//    The page must be Kiganto OS's own and must not say that sign-in is not set up (the two public Supabase
//    values are missing on the Netlify project; web/src/app/(auth)/login/messages.ts).
// 2. The test sign-in is off, always: /login/test answers 404. There is no switch to allow it (P1-T27).
// 3. /login carries the security headers of web/src/lib/security-headers.ts: it cannot be framed, loads
//    scripts only from this site and talks only to this site and its Supabase.
//    A redirect from the proxy, the 404 page and a static file are checked for the same headers, but only as
//    WARN: the host may answer those without Next.js, and a missing header there is a small risk.
// 4. No open redirect (P1-T06g security L-1): Supabase Auth accepts any URL on the site URL's host, so a
//    path that redirects to another host would leak an auth code. Each probe below must either not
//    redirect or redirect to the same origin.
// It prints one line per check and exits 1 on any failure (a WARN is not a failure). No dependencies.

import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const REDIRECT_PROBES = [
  "/auth/callback?next=https://evil.example/x",
  "/auth/callback?code=x&next=//evil.example/x",
  "/auth/callback?next=%2F%2Fevil.example",
  "/auth/callback?next=/%5Cevil.example",
  "/login?next=https://evil.example/x",
  "/login?next=//evil.example",
  "/?next=https://evil.example",
  "//evil.example/",
  "/%2F%2Fevil.example",
  "/%5Cevil.example",
  "/inbox?thread=https://evil.example",
  "/auth/signout?next=https://evil.example",
];

/** A policy as directive -> sources. */
function directives(policy) {
  return new Map(
    policy.split(";").map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/);
      return [name.toLowerCase(), sources];
    }),
  );
}

/**
 * The content security policy of web/src/lib/security-headers.ts. A header sent twice arrives as one value with a
 * comma; browsers then apply both, so one of them must be the full policy.
 */
function goodPolicy(value) {
  return value.split(",").some((one) => {
    const d = directives(one);
    const is = (name, want) => (d.get(name) ?? []).join(" ") === want;
    const connects = d.get("connect-src") ?? [];
    return (
      is("frame-ancestors", "'none'") &&
      is("object-src", "'none'") &&
      is("base-uri", "'self'") &&
      is("form-action", "'self'") &&
      is("default-src", "'self'") &&
      // Exactly these two: a hash or nonce beside 'unsafe-inline' would switch it off and break every page.
      is("script-src", "'self' 'unsafe-inline'") &&
      is("script-src-attr", "'none'") &&
      connects[0] === "'self'" &&
      connects.slice(1).every((s) => /^(https|wss):\/\/[a-z0-9.-]+(:\d+)?$/.test(s)) &&
      connects.some((s) => s.startsWith("https://")) &&
      connects.some((s) => s.startsWith("wss://"))
    );
  });
}

/** The headers /login must carry (web/src/lib/security-headers.ts), each with the test its value must pass. */
export const HEADER_CHECKS = [
  ["content-security-policy", goodPolicy],
  ["x-frame-options", (v) => everyValue(v, (x) => x.toUpperCase() === "DENY")],
  ["x-content-type-options", (v) => everyValue(v, (x) => x.toLowerCase() === "nosniff")],
  ["referrer-policy", (v) => everyValue(v, (x) => x === "strict-origin-when-cross-origin")],
  ["permissions-policy", (v) => ["camera=()", "microphone=()", "geolocation=()"].every((x) => v.includes(x))],
  ["cross-origin-opener-policy", (v) => everyValue(v, (x) => x === "same-origin")],
  ["strict-transport-security", (v) => Number(/max-age=(\d+)/.exec(v)?.[1] ?? 0) >= 31536000],
];

/** Other kinds of answer, checked for the same headers as WARN only: [kind, path, the status it must have]. */
export const HEADER_WARN_PROBES = [
  ["a redirect from the proxy", "/brands", (s) => s >= 300 && s < 400],
  ["the 404 page", "/auth/no-such-page", (s) => s === 404],
  ["a static file", "/sw.js", (s) => s === 200],
];

/** Where a person looks when a check fails, per target. */
const HELP = {
  staging: {
    down: "the deploy is broken, the Netlify project is private or paused, or STAGING_APP_ORIGIN is not its address (docs/11-staging-setup.md step 2, A Netlify project)",
    otherSite: "STAGING_APP_ORIGIN serves another site (docs/11-staging-setup.md step 1, The staging app address)",
    noSupabase: "add the two NEXT_PUBLIC_SUPABASE_ values to the Netlify project and deploy again (docs/11-staging-setup.md step 2, A Netlify project)",
    testSignIn: "the test sign-in must be off on staging; remove KIGANTO_TEST_SIGN_IN (docs/11-staging-setup.md step 2, A Netlify project)",
    headers: "(docs/11-staging-setup.md step 9, The staging branch and the first deploy)",
  },
  production: {
    down: "the deploy is broken, or PROD_APP_ORIGIN does not lead to it (docs/12-production-setup.md part 3, The web host and the panel's address)",
    otherSite: "PROD_APP_ORIGIN serves another site (docs/12-production-setup.md part 3, The web host and the panel's address)",
    noSupabase: "add the two NEXT_PUBLIC_SUPABASE_ values to the web host and deploy again (docs/12-production-setup.md part 3, The web host and the panel's address)",
    testSignIn: "the test sign-in must be off in production; remove KIGANTO_TEST_SIGN_IN from the web host at once",
    headers: "(docs/12-production-setup.md part 8, The first deploy)",
  },
};

// fetch joins a header sent twice (by the host and by the app) with a comma.
function everyValue(value, test) {
  return value.split(",").every((x) => test(x.trim()));
}

/** Runs the checks against `origin`; `fetchImpl` is for tests. Returns {ok, lines}. */
export async function checkApp(origin, { fetchImpl = fetch, target = "staging" } = {}) {
  const help = HELP[target];
  const lines = [];
  let ok = true;
  const fail = (m) => {
    ok = false;
    lines.push(`FAIL ${m}`);
  };
  const get = async (path) => {
    try {
      // origin + path, not new URL(path, origin): "//evil.example/" must stay a path on the app.
      const res = await fetchImpl(`${origin}${path}`, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(20000),
      });
      return { status: res.status, location: res.headers.get("location"), headers: res.headers, body: await res.text() };
    } catch (error) {
      return { status: 0, location: null, headers: new Headers(), body: "", error: error instanceof Error ? error.name : "error" };
    }
  };

  const login = await get("/login");
  if (login.status === 200) lines.push("ok   /login answers 200");
  else fail(`/login answered ${login.status}: ${help.down}`);

  if (login.status === 200) {
    if (!login.body.includes("Kiganto OS")) fail(`/login is not the Kiganto OS page: ${help.otherSite}`);
    else if (login.body.includes("Sign-in is not set up"))
      fail(`/login says sign-in is not set up: ${help.noSupabase}`);
    else lines.push("ok   /login is Kiganto OS, with its Supabase values set");
  }

  const test = await get("/login/test");
  if (test.status === 404) lines.push("ok   /login/test answers 404 (test sign-in off)");
  else fail(`/login/test answered ${test.status}, want 404: ${help.testSignIn}`);

  for (const [name, passes] of HEADER_CHECKS) {
    const value = login.headers.get(name);
    if (value !== null && passes(value)) lines.push(`ok   /login sends ${name}`);
    else fail(`/login: ${name} is ${value === null ? "missing" : `"${value}"`} (web/src/lib/security-headers.ts)`);
  }

  for (const [kind, path, expected] of HEADER_WARN_PROBES) {
    const r = await get(path);
    const wrong = HEADER_CHECKS.filter(([name, passes]) => !passes(r.headers.get(name) ?? "")).map(([name]) => name);
    if (r.status === 0) fail(`${path}: no answer (${r.error})`);
    else if (!expected(r.status)) lines.push(`WARN ${path} answered ${r.status}, so the headers of ${kind} were not checked ${help.headers}`);
    else if (wrong.length > 0) lines.push(`WARN ${path} (${kind}): missing or weak ${wrong.join(", ")} ${help.headers}`);
    else lines.push(`ok   ${path} (${kind}) sends the security headers`);
  }

  for (const path of REDIRECT_PROBES) {
    const r = await get(path);
    if (r.status >= 300 && r.status < 400 && r.location) {
      let target;
      try {
        target = new URL(r.location, `${origin}${path}`).origin;
      } catch {
        target = "invalid";
      }
      if (target === origin) lines.push(`ok   ${path} -> same origin`);
      else fail(`open redirect: ${path} -> ${target}`);
    } else if (r.status === 0) {
      fail(`${path}: no answer (${r.error})`);
    } else {
      lines.push(`ok   ${path} -> ${r.status}, no redirect`);
    }
  }
  return { ok, lines };
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const origin = process.env.SMOKE_APP_ORIGIN ?? "";
  let parsed = null;
  try {
    parsed = new URL(origin);
  } catch {
    parsed = null;
  }
  if (!parsed || parsed.protocol !== "https:" || parsed.origin !== origin) {
    console.error("smoke-app: set SMOKE_APP_ORIGIN (https://<staging app host>, no path)");
    process.exit(2);
  }
  const target = process.env.SMOKE_TARGET || "staging";
  if (!(target in HELP)) {
    console.error("smoke-app: SMOKE_TARGET must be staging or production");
    process.exit(2);
  }
  const { ok, lines } = await checkApp(origin, { target });
  for (const line of lines) console.log(line);
  console.log(ok ? "smoke-app: PASS" : "smoke-app: FAIL");
  process.exit(ok ? 0 : 1);
}
