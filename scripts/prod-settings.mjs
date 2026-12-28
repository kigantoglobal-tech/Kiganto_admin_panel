#!/usr/bin/env node
// Production settings, pinned in code and checked at every production deploy (P5-T06). The production
// counterpart of staging-settings.mjs: the same Management API client, the same shape of output, and the
// opposite guard: every mode that writes refuses unless the target is marked 'production'
// (kiganto_environment.mark; the database setting app.environment does not count).
//
//   node scripts/prod-settings.mjs plan        what apply would change; no token, no network
//   node scripts/prod-settings.mjs preflight   before anything else: the environment mark must be 'production'
//   node scripts/prod-settings.mjs apply       set the pinned Auth and Realtime settings, read them back
//   node scripts/prod-settings.mjs check       read everything and compare; exit 1 on any FAIL
//   --fixture <dir>   answer every request from recorded JSON files instead of the network (tests)
//
// Environment: PROD_SUPABASE_ACCESS_TOKEN (never printed), PROD_PROJECT_REF, PROD_APP_ORIGIN (https://host,
// no path). Output is one line per check: "ok", "WARN" (a later step for a person) or "FAIL". Only setting
// names and non-secret values are printed: never the token, a key, a secret or a digest. No dependencies.
//
// Where production differs from staging:
//   - no Send Email hook: auth_hooks.drop_email answers an error in production on purpose (23_staging_guards).
//     No sign-in mail is sent because Google is the only way in and the email provider is off;
//   - the fictional seed must not be there: kigantoglobal.test as an allowed domain is a FAIL;
//   - LIVE_CALLS belongs here, once the go-live list says so: missing is a WARN, not a FAIL;
//   - Supabase's daily backups are looked at.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  PINNED_REALTIME,
  PREFLIGHT_QUERY,
  PROVIDERS_ON,
  checkPostgrest,
  checkRealtime,
  firstRow,
  managementApi,
  parseOrigin,
  pinnedAuth,
  readDatabase,
} from "./staging-settings.mjs";

export const GUIDE = "docs/12-production-setup.md";
const PROVIDER_KEY = /^external_[a-z0-9_]+_enabled$/;
const HOOK_KEY = /^hook_[a-z0-9_]+_enabled$/;
export const HOOKS_ON = new Set(["hook_before_user_created_enabled"]);
/** What each email service needs besides LIVE_CALLS, EMAIL_PROVIDER and EMAIL_FROM (supabase/functions/_shared/config.ts; Q-03: Brevo). */
export const EMAIL_KEYS = {
  brevo: ["BREVO_API_KEY"],
  gmail: ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"],
  resend: ["RESEND_API_KEY"],
};
export const PUSH_KEYS = [
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
];

export function prodOrigin(value) {
  const r = parseOrigin(value);
  return r.error
    ? {
        error: r.error
          .replaceAll("STAGING_APP_ORIGIN", "PROD_APP_ORIGIN")
          .replace("<staging app host>", "<the panel's address>"),
      }
    : r;
}

/** The staging pins without the hook that drops sign-in mail: production must never have a Send Email hook. */
export function pinnedProdAuth(origin) {
  const { hook_send_email_uri: _uri, ...pins } = pinnedAuth(origin);
  return { ...pins, hook_send_email_enabled: false };
}

/** What apply sends: the pins, plus every other provider and Auth hook that is on, turned off. */
export function prodAuthPatch(origin, current = {}) {
  const patch = pinnedProdAuth(origin);
  for (const [k, v] of Object.entries(current)) {
    if (v !== true || k in patch) continue;
    if (
      (PROVIDER_KEY.test(k) && !PROVIDERS_ON.has(k)) ||
      (HOOK_KEY.test(k) && !HOOKS_ON.has(k))
    )
      patch[k] = false;
  }
  return patch;
}

const entries = (s) =>
  String(s ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean)
    .sort()
    .join(",");
const show = (k, v) =>
  /secret|password|token|key$|smtp_pass/i.test(k)
    ? "[hidden]"
    : JSON.stringify(v);

export function checkProdAuth(origin, auth) {
  const lines = [];
  let ok = true;
  const fail = (m) => {
    ok = false;
    lines.push(`FAIL ${m}`);
  };
  for (const [k, want] of Object.entries(pinnedProdAuth(origin))) {
    const same =
      k === "uri_allow_list"
        ? entries(auth[k]) === entries(want)
        : auth[k] === want;
    if (!(k in auth))
      fail(`auth ${k} is missing from the answer (field renamed?)`);
    else if (!same)
      fail(`auth ${k} is ${show(k, auth[k])}, want ${show(k, want)}`);
    else lines.push(`ok   auth ${k} = ${show(k, want)}`);
  }
  const providers = Object.keys(auth).filter(
    (k) => PROVIDER_KEY.test(k) && !PROVIDERS_ON.has(k),
  );
  const on = providers.filter((k) => auth[k] === true);
  if (providers.length === 0)
    fail("auth: no provider switches in the answer (field names changed?)");
  else if (on.length > 0)
    fail(`auth ways to sign in that must be off: ${on.join(", ")}`);
  else
    lines.push(
      `ok   auth every other way to sign in is off (${providers.length} checked)`,
    );
  if (auth.saml_enabled === true) fail("auth saml_enabled is true, want false");
  const hooksOn = Object.keys(auth).filter(
    (k) => HOOK_KEY.test(k) && !HOOKS_ON.has(k) && auth[k] === true,
  );
  if (hooksOn.length > 0)
    fail(`auth hooks on that must be off: ${hooksOn.join(", ")}`);
  if (auth.external_google_enabled === true)
    lines.push("ok   auth Google is on");
  else
    lines.push(
      `WARN auth Google is off: turn it on after the first deploy (${GUIDE} part 9, The first people and the first sign-in)`,
    );
  return { ok, lines };
}

export function checkProdDatabase(db) {
  const lines = [];
  let ok = true;
  const rule = (good, okLine, badLine, level = "FAIL") => {
    if (!good && level === "FAIL") ok = false;
    lines.push(good ? `ok   ${okLine}` : `${level} ${badLine}`);
  };
  rule(
    db.app_environment === "production",
    "db the environment mark says production",
    `db the environment mark is ${JSON.stringify(db.app_environment)}, want "production" (${GUIDE} part 2, The production database)`,
  );
  rule(
    db.test_domain_allowed === false,
    "db the fictional test domain is not allowed",
    "db kigantoglobal.test is an allowed sign-in domain: the fictional seed was loaded here. Stop and tell the coordinator",
  );
  rule(
    db.jwt_secret_set === false,
    "db app.settings.jwt_secret is not set at database level",
    "db app.settings.jwt_secret is set at database level: any SQL role can read it; stop and tell the coordinator",
  );
  rule(
    db.owner_reads_auth === true,
    "db the access check reads bans and sessions",
    "db the owner of public.current_person_id() cannot read auth.users or auth.sessions: bans would not work",
  );
  rule(
    db.hooks_callable === true,
    "db Supabase Auth may call the sign-in hook",
    "db supabase_auth_admin cannot call auth_hooks.before_user_created (migrations not applied?)",
  );
  rule(
    db.reference_loaded === true,
    "db reference data loaded",
    "db no business units: supabase/seed/reference.sql did not load",
  );
  rule(
    db.vault_functions_url_ok === true,
    "db Vault kiganto_functions_url is this project's address",
    `db Vault kiganto_functions_url is missing or wrong: no job can reach a function (${GUIDE} part 5, Keys for the server part)`,
  );
  rule(
    db.vault_cron_secret_long === true,
    "db Vault kiganto_cron_secret is set (32 characters or more)",
    `db Vault kiganto_cron_secret is missing or too short (${GUIDE} part 5, Keys for the server part)`,
  );
  rule(
    Number(db.cron_jobs) > 0,
    `db ${db.cron_jobs} background jobs on`,
    `db no background job is on: expected while data is loaded, wrong after go-live (${GUIDE} part 12, Go-live day)`,
    "WARN",
  );
  rule(
    Number(db.linked_people) > 0,
    `db ${db.linked_people} people have signed in`,
    `db nobody has signed in yet (${GUIDE} part 9, The first people and the first sign-in)`,
    "WARN",
  );
  return { ok, lines };
}

const HEX64 = /^[0-9a-f]{64}$/i;
const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");

/** Edge Function secrets: names, and digests where the API gives them. Never prints a value or a digest. */
export function checkProdSecrets(origin, secrets, db) {
  const lines = [];
  let ok = true;
  const fail = (m) => {
    ok = false;
    lines.push(`FAIL ${m}`);
  };
  const byName = new Map(
    (Array.isArray(secrets) ? secrets : []).map((s) => [s?.name, s?.value]),
  );
  const where = `(${GUIDE} part 5, Keys for the server part)`;
  for (const name of ["APP_URL", "CRON_SECRET"])
    if (!byName.has(name)) fail(`function secret ${name} is not set ${where}`);
  const app = byName.get("APP_URL");
  if (typeof app === "string" && HEX64.test(app)) {
    if (app.toLowerCase() === sha256(origin))
      lines.push("ok   function secret APP_URL is the panel's address");
    else
      fail(
        `function secret APP_URL is not exactly the panel's address ${where}`,
      );
  } else if (byName.has("APP_URL"))
    lines.push(
      "WARN function secret APP_URL is set; its value cannot be compared here",
    );
  const cron = byName.get("CRON_SECRET");
  const vault = db?.vault_cron_secret_sha256;
  if (
    typeof cron === "string" &&
    HEX64.test(cron) &&
    typeof vault === "string" &&
    HEX64.test(vault)
  ) {
    if (cron.toLowerCase() === vault.toLowerCase())
      lines.push(
        "ok   function secret CRON_SECRET equals Vault kiganto_cron_secret",
      );
    else
      fail(
        `function secret CRON_SECRET differs from Vault kiganto_cron_secret: every background call would be refused ${where}`,
      );
  } else if (byName.has("CRON_SECRET") && vault)
    lines.push(
      "WARN CRON_SECRET and Vault kiganto_cron_secret are set; the match cannot be confirmed here",
    );
  const step = `(${GUIDE} part 11, Email, phone notifications and connections)`;
  if (!byName.has("LIVE_CALLS"))
    lines.push(
      `WARN function secret LIVE_CALLS is not set: no email, phone notification or sync leaves the panel; right before go-live, wrong after ${step}`,
    );
  // The API gives a digest of EMAIL_PROVIDER, which says which service it names. Without one: Brevo, the chosen one.
  const named = byName.get("EMAIL_PROVIDER");
  const known = typeof named === "string" && HEX64.test(named);
  const service = known
    ? Object.keys(EMAIL_KEYS).find((n) => sha256(n) === named.toLowerCase())
    : "brevo";
  if (service === undefined)
    lines.push(
      `WARN email is off: EMAIL_PROVIDER is none of ${Object.keys(EMAIL_KEYS).join(", ")} (small letters, no spaces) ${step}`,
    );
  const needs = {
    ...(service === undefined
      ? {}
      : { email: ["EMAIL_PROVIDER", "EMAIL_FROM", ...EMAIL_KEYS[service]] }),
    push: PUSH_KEYS,
  };
  if (
    service === "brevo" &&
    byName.has("BREVO_API_KEY") &&
    !byName.has("BREVO_WEBHOOK_SECRET")
  )
    lines.push(
      `WARN BREVO_WEBHOOK_SECRET is not set: nobody is told when an email comes back ${step}`,
    );
  for (const [what, names] of Object.entries(needs)) {
    const missing = names.filter((n) => !byName.has(n));
    if (missing.length === 0)
      lines.push(`ok   function secrets for ${what} are all set`);
    else
      lines.push(`WARN ${what} is off, not set: ${missing.join(", ")} ${step}`);
  }
  return { ok, lines };
}

/** Supabase's own daily backups. A new project has none until its first night, so this never fails a deploy. */
export function checkBackups(answer, now = Date.now()) {
  if (answer?.pitr_enabled === true)
    return { ok: true, lines: ["ok   backups: point-in-time recovery is on"] };
  const done = (answer?.backups ?? [])
    .filter((b) => b?.status === "COMPLETED")
    .map((b) => Date.parse(b.inserted_at))
    .filter(Number.isFinite);
  const last = Math.max(0, ...done);
  if (last > 0 && now - last < 48 * 3600 * 1000)
    return {
      ok: true,
      lines: [
        `ok   backups: ${done.length} daily backups, the newest is less than two days old`,
      ],
    };
  const why =
    last > 0
      ? "the newest daily backup is more than two days old"
      : "no daily backup yet (normal on the first day)";
  return {
    ok: true,
    lines: [
      `WARN backups: ${why}; look at Database, Backups in Supabase (docs/runbook.md, Backups)`,
    ],
  };
}

export async function runPreflight(api) {
  const q = await api.query(PREFLIGHT_QUERY);
  if (!q.ok)
    return {
      ok: false,
      lines: [`FAIL preflight query: ${q.status} ${q.error}`],
    };
  const env = firstRow(q.data).app_environment;
  return env === "production"
    ? {
        ok: true,
        lines: ["ok   preflight: the target database is marked production"],
      }
    : {
        ok: false,
        lines: [
          `FAIL preflight: the target database is marked ${JSON.stringify(env)}; nothing is changed unless it is "production" (${GUIDE} part 2, The production database)`,
        ],
      };
}

export async function runApply(api, origin) {
  const pre = await runPreflight(api);
  if (!pre.ok)
    return {
      ok: false,
      lines: [
        ...pre.lines,
        "FAIL apply refused: the target is not the production database; nothing was changed",
      ],
    };
  const lines = [];
  const current = await api.get("/config/auth");
  if (!current.ok)
    return {
      ok: false,
      lines: [
        `FAIL reading the Auth settings: ${current.status} ${current.error}`,
      ],
    };
  const patch = prodAuthPatch(origin, current.data ?? {});
  const a = await api.patch("/config/auth", patch);
  if (!a.ok)
    return {
      ok: false,
      lines: [`FAIL updating the Auth settings: ${a.status} ${a.error}`],
    };
  lines.push(`ok   auth pinned (${Object.keys(patch).length} settings sent)`);
  const r = await api.patch("/config/realtime", PINNED_REALTIME);
  if (!r.ok)
    return {
      ok: false,
      lines: [
        ...lines,
        `FAIL updating the Realtime settings: ${r.status} ${r.error}`,
      ],
    };
  lines.push("ok   realtime pinned (private_only)");
  return { ok: true, lines };
}

export async function runCheck(api, origin, ref, now = Date.now()) {
  const out = { ok: true, lines: [] };
  const add = (r) => {
    out.ok &&= r.ok;
    out.lines.push(...r.lines);
  };
  const failed = (what, r) =>
    add({ ok: false, lines: [`FAIL ${what}: ${r.status} ${r.error}`] });
  const read = async (path, what, check) => {
    const r = await api.get(path);
    r.ok ? add(check(r.data)) : failed(what, r);
  };
  await read("/config/auth", "reading the Auth settings", (d) =>
    checkProdAuth(origin, d ?? {}),
  );
  await read(
    "/config/realtime",
    "reading the Realtime settings",
    checkRealtime,
  );
  await read("/postgrest", "reading the API settings", checkPostgrest);
  const q = await readDatabase(api, ref);
  const db = q.ok ? q.db : {};
  q.ok ? add(checkProdDatabase(db)) : failed("the database check query", q);
  await read("/secrets", "listing the Edge Function secrets", (d) =>
    checkProdSecrets(origin, d, db),
  );
  const b = await api.get("/database/backups");
  add(
    b.ok
      ? checkBackups(b.data, now)
      : {
          ok: true,
          lines: [
            `WARN backups could not be read here (${b.status}); look at Database, Backups in Supabase (docs/runbook.md, Backups)`,
          ],
        },
  );
  return out;
}

export function planLines(origin) {
  const lines = [
    "plan: these Auth settings, plus every other provider and Auth hook that is on set to false:",
  ];
  for (const [k, v] of Object.entries(pinnedProdAuth(origin)))
    lines.push(`  ${k} = ${show(k, v)}`);
  lines.push(
    "plan: Realtime private_only = true; nothing else is changed (Google's client stays a dashboard step)",
  );
  return lines;
}

/** A fake fetch that answers from <dir>/{auth,realtime,postgrest,secrets,db,preflight,backups}.json (tests). */
export function fixtureFetch(dir, sent = [], files = {}) {
  const load = (name) =>
    files[name] ?? JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"));
  const names = {
    "/config/auth": "auth",
    "/config/realtime": "realtime",
    "/postgrest": "postgrest",
    "/secrets": "secrets",
    "/database/backups": "backups",
  };
  return async (url, init) => {
    const path = new URL(url).pathname.replace(/^\/v1\/projects\/[^/]+/, "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (init.method === "PATCH") {
      sent.push({ path, body });
      return new Response(JSON.stringify(body), { status: 200 });
    }
    const answer = load(
      path === "/database/query"
        ? body.query === PREFLIGHT_QUERY
          ? "preflight"
          : "db"
        : names[path],
    );
    return new Response(JSON.stringify(answer.body), {
      status: answer.status ?? 200,
    });
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const [mode, ...rest] = process.argv.slice(2);
  const fixture = rest[0] === "--fixture" ? rest[1] : null;
  const modes = ["plan", "preflight", "apply", "check"];
  if (!modes.includes(mode)) {
    console.error(`usage: node scripts/prod-settings.mjs ${modes.join("|")}`);
    process.exit(2);
  }
  const parsed = prodOrigin(process.env.PROD_APP_ORIGIN);
  if (mode !== "preflight" && parsed.error) {
    console.error(
      `prod-settings: ${parsed.error} (${GUIDE} part 3, The web host and the panel's address)`,
    );
    process.exit(2);
  }
  if (mode === "plan") {
    for (const line of planLines(parsed.origin)) console.log(line);
    process.exit(0);
  }
  const token = fixture
    ? "fixture-token-not-a-credential"
    : (process.env.PROD_SUPABASE_ACCESS_TOKEN ?? "");
  const ref = process.env.PROD_PROJECT_REF ?? "";
  if (token.length < 20 || !/^[a-z0-9]{20}$/.test(ref)) {
    console.error(
      `prod-settings: set PROD_SUPABASE_ACCESS_TOKEN and PROD_PROJECT_REF, exactly 20 lower-case letters and digits (${GUIDE} part 6, GitHub)`,
    );
    process.exit(2);
  }
  const api = managementApi({
    token,
    ref,
    fetchImpl: fixture ? fixtureFetch(fixture) : fetch,
  });
  const run = {
    preflight: () => runPreflight(api),
    apply: () => runApply(api, parsed.origin),
    check: () => runCheck(api, parsed.origin, ref),
  }[mode];
  const { ok, lines } = await run();
  for (const line of lines) console.log(line);
  console.log(`prod-settings ${mode}: ${ok ? "PASS" : "FAIL"}`);
  process.exit(ok ? 0 : 1);
}
