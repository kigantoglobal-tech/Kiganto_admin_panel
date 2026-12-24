#!/usr/bin/env node
// Deploy smoke check of the staging web app (P1-T23). Run after every staging deploy:
//
//   SMOKE_APP_ORIGIN=https://<staging app host> SMOKE_BYPASS_SECRET=<Vercel automation bypass> \
//     node scripts/smoke-app.mjs
//
// 1. Deployment protection is on (P1-T06 security L-6): without the bypass, /login answers 401 or 403,
//    so outsiders cannot reach the app (or use up the shared Supabase Auth rate limit through it).
// 2. With Vercel's "Protection Bypass for Automation" header, /login answers 200.
// 3. The test sign-in is off unless SMOKE_TEST_SIGN_IN=on: /login/test answers 404.
// 4. No open redirect (P1-T06g security L-1): Supabase Auth accepts any URL on the site URL's host, so a
//    path that redirects to another host would leak an auth code. Each probe below must either not
//    redirect or redirect to the same origin.
// It prints one line per check, never the bypass secret, and exits 1 on any failure. No dependencies.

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

/** Runs the checks against `origin`; `fetchImpl` is for tests. Returns {ok, lines}. */
export async function checkApp(origin, bypass, { testSignIn = false, fetchImpl = fetch } = {}) {
  const lines = [];
  let ok = true;
  const fail = (m) => {
    ok = false;
    lines.push(`FAIL ${m}`);
  };
  const get = async (path, withBypass) => {
    try {
      // origin + path, not new URL(path, origin): "//evil.example/" must stay a path on the app.
      const res = await fetchImpl(`${origin}${path}`, {
        method: "GET",
        redirect: "manual",
        headers: withBypass ? { "x-vercel-protection-bypass": bypass } : {},
        signal: AbortSignal.timeout(20000),
      });
      return { status: res.status, location: res.headers.get("location") };
    } catch (error) {
      return { status: 0, location: null, error: error instanceof Error ? error.name : "error" };
    }
  };

  const open = await get("/login", false);
  if (open.status === 401 || open.status === 403) lines.push(`ok   deployment protection on (/login without the bypass: ${open.status})`);
  else fail(`/login without the bypass answered ${open.status}: staging is public; turn on Vercel Authentication (Settings, Deployment Protection)`);

  const login = await get("/login", true);
  if (login.status === 200) lines.push("ok   /login answers 200 with the bypass");
  else fail(`/login with the bypass answered ${login.status} (bypass secret wrong, or the deploy is broken)`);

  const test = await get("/login/test", true);
  const want = testSignIn ? 200 : 404;
  if (test.status === want) lines.push(`ok   /login/test answers ${want} (test sign-in ${testSignIn ? "on" : "off"})`);
  else fail(`/login/test answered ${test.status}, want ${want} (KIGANTO_TEST_SIGN_IN on Vercel)`);

  for (const path of REDIRECT_PROBES) {
    const r = await get(path, true);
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
  const bypass = process.env.SMOKE_BYPASS_SECRET ?? "";
  let parsed = null;
  try {
    parsed = new URL(origin);
  } catch {
    parsed = null;
  }
  if (!parsed || parsed.protocol !== "https:" || parsed.origin !== origin || bypass.length < 16) {
    console.error("smoke-app: set SMOKE_APP_ORIGIN (https://<staging app host>, no path) and SMOKE_BYPASS_SECRET (Vercel automation bypass)");
    process.exit(2);
  }
  const { ok, lines } = await checkApp(origin, bypass, { testSignIn: process.env.SMOKE_TEST_SIGN_IN === "on" });
  for (const line of lines) console.log(line.split(bypass).join("[bypass]"));
  console.log(ok ? "smoke-app: PASS" : "smoke-app: FAIL");
  process.exit(ok ? 0 : 1);
}
