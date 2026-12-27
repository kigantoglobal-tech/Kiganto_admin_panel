#!/usr/bin/env node
// Staging settings, pinned in code and checked after every deploy (P1-T23). The hosted project's Auth,
// Realtime and API settings are dashboard state that supabase/config.jsonc does not drive (and must not:
// config.jsonc is the LOCAL stack, with confirmations off and a 127.0.0.1 site URL; never run
// `supabase config push` against staging). This script owns them instead, through the Supabase
// Management API, so they are not left to whoever last clicked in the dashboard.
//
//   node scripts/staging-settings.mjs plan        what apply would PATCH; no token, no network (dry run)
//   node scripts/staging-settings.mjs preflight   before db push: the environment mark must be 'staging'
//   node scripts/staging-settings.mjs apply       PATCH the pinned Auth and Realtime settings, read them back
//   node scripts/staging-settings.mjs check       read everything and compare; exit 1 on any FAIL
//   node scripts/staging-settings.mjs ban-probe   once a person is linked: a ban ends that person's
//                                                 database access (rolled back; P1-T06s I-3)
//   --fixture <dir>   answer every request from recorded JSON files instead of the network (tests)
//
// Environment: SUPABASE_ACCESS_TOKEN (Management API token; never printed), STAGING_PROJECT_REF,
// STAGING_APP_ORIGIN (the app's exact origin, https://host, no path). Output is one line per check:
// "ok", "WARN" (cannot be confirmed here, or a later human step) or "FAIL". Only setting names and
// non-secret values are printed: never the token, a key, a secret or a digest. No dependencies.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const API = "https://api.supabase.com";
export const HOOK_BEFORE_USER_CREATED = "pg-functions://postgres/auth_hooks/before_user_created";
export const HOOK_SEND_EMAIL = "pg-functions://postgres/auth_hooks/drop_email";
export const PASSWORD_CHARS = "abcdefghijklmnopqrstuvwxyz:ABCDEFGHIJKLMNOPQRSTUVWXYZ:0123456789";
/**
 * The provider that may be on: Google, for staff (the human turns it on: docs/11 step 10, Google sign-in on staging).
 * The email provider stays off until a task adds a staging e2e sign-in and turns it on here (P1-T23 security L-3).
 */
export const PROVIDERS_ON = new Set(["external_google_enabled"]);
const PROVIDER_KEY = /^external_[a-z0-9_]+_enabled$/;
/** The Auth hooks this script turns on; any other hook that is on FAILs the check (security L-4). */
export const HOOKS_ON = new Set(["hook_before_user_created_enabled", "hook_send_email_enabled"]);
const HOOK_KEY = /^hook_[a-z0-9_]+_enabled$/;
const SECRETISH = /secret|password|token|key$|_key_|smtp_pass/i;

/** The staging origin, or an error message: https, a host, no port 443 noise, no path, query or user. */
export function parseOrigin(value) {
  let url;
  try {
    url = new URL(value ?? "");
  } catch {
    return { error: "STAGING_APP_ORIGIN is not a URL (want https://<staging app host>)" };
  }
  if (url.protocol !== "https:") return { error: "STAGING_APP_ORIGIN must be https" };
  if (url.username || url.password) return { error: "STAGING_APP_ORIGIN must not carry a user or password" };
  if (url.origin !== value) return { error: "STAGING_APP_ORIGIN must be the exact origin: https://host, no path, slash, query or default port" };
  if (url.hostname.includes("*")) return { error: "STAGING_APP_ORIGIN must not be a wildcard" };
  if (/(^|\.)supabase\.(co|com|in)$/.test(url.hostname) || /^(localhost|127\.|\[::1\])/.test(url.hostname)) {
    return { error: "STAGING_APP_ORIGIN must be the web app's host, not Supabase or a local address" };
  }
  return { origin: url.origin };
}

/**
 * The pinned Auth settings (BUILD_PLAN P1-T23; P1-T06 security M-1, L-5, R2-I1; P1-T06g L-1, L-3):
 * the site URL is the exact app origin and the allow-list holds only its callback (Supabase Auth accepts
 * any URL on the site URL's host, so nothing else may be served there); confirmations and secure email
 * change on; manual linking, anonymous, phone and email off (Google only); both hooks on and no
 * other; no mail leaves (drop_email); same password and token rules as config.jsonc.
 */
export function pinnedAuth(origin) {
  return {
    site_url: origin,
    // Same shape as config.jsonc: "\?" is a literal "?" in Auth's globs, then "**" for the rest.
    uri_allow_list: `${origin}/auth/callback,${origin}/auth/callback\\?**`,
    disable_signup: false, // Google's first sign-in creates the account (the hook decides who)
    mailer_autoconfirm: false, // email confirmations ON (M-1): a sign-up alone never gives a usable account
    mailer_secure_email_change_enabled: true, // secure email change ON (M-1)
    security_manual_linking_enabled: false, // L-3 (P1-T06g)
    external_anonymous_users_enabled: false,
    external_phone_enabled: false,
    // Off until a staging e2e task needs the test sign-in (security L-3): nothing on staging uses it, and
    // while on, anyone with the publishable key could make unconfirmed accounts for seeded .test addresses.
    external_email_enabled: false,
    external_google_skip_nonce_check: false,
    external_google_email_optional: false,
    password_min_length: 12,
    password_required_characters: PASSWORD_CHARS,
    jwt_exp: 3600,
    refresh_token_rotation_enabled: true,
    security_sb_forwarded_for_enabled: false, // needs a secret key in web/, which G-05 forbids
    hook_before_user_created_enabled: true,
    hook_before_user_created_uri: HOOK_BEFORE_USER_CREATED,
    hook_send_email_enabled: true, // L-5, R2-I1: every auth email is dropped (auth_hooks.drop_email)
    hook_send_email_uri: HOOK_SEND_EMAIL,
  };
}

/** Realtime: private channels only ("Allow public access" off; P1-T09). */
export const PINNED_REALTIME = { private_only: true };

/** What apply sends: the pinned settings plus every other provider and Auth hook that is on, turned off. */
export function authPatch(origin, current = {}) {
  const patch = pinnedAuth(origin);
  for (const [k, v] of Object.entries(current)) {
    if (v !== true || k in patch) continue;
    if ((PROVIDER_KEY.test(k) && !PROVIDERS_ON.has(k)) || (HOOK_KEY.test(k) && !HOOKS_ON.has(k))) patch[k] = false;
  }
  return patch;
}

const show = (k, v) => (SECRETISH.test(k) ? "[hidden]" : JSON.stringify(v));

/** Compares Auth settings; returns {lines, ok}. */
export function checkAuth(origin, auth) {
  const lines = [];
  let ok = true;
  const fail = (m) => {
    ok = false;
    lines.push(`FAIL ${m}`);
  };
  // The allow-list is compared as a set of entries (order and spaces do not matter, extras do).
  const same = (k, a, b) =>
    k === "uri_allow_list" && typeof a === "string"
      ? a.split(",").map((e) => e.trim()).filter(Boolean).sort().join(",") === b.split(",").sort().join(",")
      : a === b;
  for (const [k, want] of Object.entries(pinnedAuth(origin))) {
    if (!(k in auth)) fail(`auth ${k} is missing from the Management API answer (field renamed?)`);
    else if (!same(k, auth[k], want)) fail(`auth ${k} is ${show(k, auth[k])}, want ${show(k, want)}`);
    else lines.push(`ok   auth ${k} = ${show(k, want)}`);
  }
  const others = Object.keys(auth).filter((k) => PROVIDER_KEY.test(k) && !PROVIDERS_ON.has(k));
  const on = others.filter((k) => auth[k] === true);
  if (others.length === 0) fail("auth: no provider switches in the answer (field names changed?)");
  else if (on.length > 0) fail(`auth providers on that must be off: ${on.join(", ")}`);
  else lines.push(`ok   auth every other provider is off (${others.length} checked)`);
  if (auth.saml_enabled === true) fail("auth saml_enabled is true, want false");
  const hooks = Object.keys(auth).filter((k) => HOOK_KEY.test(k) && !HOOKS_ON.has(k));
  const hooksOn = hooks.filter((k) => auth[k] === true);
  if (hooksOn.length > 0) fail(`auth hooks on that must be off: ${hooksOn.join(", ")} (Authentication, Hooks; only before_user_created and drop_email)`);
  else lines.push(`ok   auth no other Auth hook is on (${hooks.length} checked)`);
  if (auth.external_google_enabled === true) {
    lines.push("ok   auth Google is on");
  } else {
    lines.push(`WARN auth Google is off: turn it on after the first deploy (docs/11-staging-setup.md step 10, Google sign-in on staging)`);
  }
  // Not pinned: with drop_email on, Auth sends no mail through SMTP, and the hosted email rate limit can
  // be changed only with custom SMTP. Both are WARNs so a change is seen (security L-4, R2-I1).
  if (typeof auth.smtp_host === "string" && auth.smtp_host.trim() !== "") {
    lines.push("WARN auth custom SMTP is configured; staging needs none (all auth mail is dropped): remove it in Authentication, Emails, SMTP");
  }
  const limit = auth.rate_limit_email_sent;
  if (typeof limit === "number" && limit > 30) {
    lines.push(`WARN auth rate_limit_email_sent is ${limit} per hour; keep it at 30 or lower (R2-I1; mail is dropped anyway)`);
  }
  return { ok, lines };
}

export function checkRealtime(rt) {
  return rt?.private_only === true
    ? { ok: true, lines: ["ok   realtime private_only = true (public channels refused)"] }
    : { ok: false, lines: [`FAIL realtime private_only is ${JSON.stringify(rt?.private_only)}, want true (Realtime settings, Allow public access off)`] };
}

/** Rows in one answer, as in supabase/config.jsonc. web/src/lib/supabase/read-all.ts reads in parts of this size. */
export const MAX_ROWS = 1000;

export function checkPostgrest(pg) {
  const got = String(pg?.db_schema ?? "").split(",").map((s) => s.trim()).filter(Boolean).sort();
  const schemas = got.join(",") === "graphql_public,public";
  // Fewer: long lists would lose rows without a word. More: one request could take a whole table.
  const rows = pg?.max_rows === MAX_ROWS;
  return {
    ok: schemas && rows,
    lines: [
      schemas
        ? "ok   api exposed schemas are public, graphql_public"
        : `FAIL api exposed schemas are ${JSON.stringify(got)}, want public and graphql_public only (P1-T07 M-2)`,
      rows
        ? `ok   api max_rows = ${MAX_ROWS}`
        : `FAIL api max_rows is ${JSON.stringify(pg?.max_rows)}, want ${MAX_ROWS} (Data API settings, Max rows)`,
    ],
  };
}

const HEX64 = /^[0-9a-f]{64}$/i;
const sha256 = (s) => createHash("sha256").update(s, "utf8").digest("hex");

/**
 * Edge Function secrets: names, and where the API gives SHA-256 digests (it does not return values),
 * the APP_URL and CRON_SECRET / Vault kiganto_cron_secret matches. Never prints a value or digest.
 */
export function checkFunctionSecrets(origin, secrets, db) {
  const lines = [];
  let ok = true;
  const byName = new Map((Array.isArray(secrets) ? secrets : []).map((s) => [s?.name, s?.value]));
  for (const name of ["APP_URL", "CRON_SECRET"]) {
    if (!byName.has(name)) {
      ok = false;
      lines.push(`FAIL function secret ${name} is not set (Edge Functions, Secrets; docs/11-staging-setup.md step 6, Edge Function secrets)`);
    }
  }
  if (byName.has("LIVE_CALLS")) {
    lines.push(`WARN function secret LIVE_CALLS is set: staging must mock every email, push and WhatsApp send; delete it (docs/11-staging-setup.md step 6, Edge Function secrets)`);
  }
  const appUrl = byName.get("APP_URL");
  if (typeof appUrl === "string" && HEX64.test(appUrl)) {
    if (appUrl.toLowerCase() === sha256(origin)) lines.push("ok   function secret APP_URL is the staging origin (digest match)");
    else {
      ok = false;
      lines.push("FAIL function secret APP_URL is not exactly the staging origin (digest differs; attachment-check CORS and mail links use it)");
    }
  } else if (byName.has("APP_URL")) lines.push("WARN function secret APP_URL is set; its value cannot be compared here");
  const cron = byName.get("CRON_SECRET");
  const vault = db?.vault_cron_secret_sha256;
  if (typeof cron === "string" && HEX64.test(cron) && typeof vault === "string" && HEX64.test(vault)) {
    if (cron.toLowerCase() === vault.toLowerCase()) lines.push("ok   function secret CRON_SECRET equals Vault kiganto_cron_secret (digest match)");
    else {
      ok = false;
      lines.push("FAIL function secret CRON_SECRET differs from Vault kiganto_cron_secret: every cron call would get 401");
    }
  } else if (byName.has("CRON_SECRET") && vault) {
    lines.push("WARN CRON_SECRET and Vault kiganto_cron_secret are both set; the match cannot be confirmed here");
  }
  return { ok, lines };
}

/** The database facts, asked read-only (only booleans, counts and the environment mark come back). */
export const DB_QUERY = `select json_build_object(
  'app_environment', coalesce((select m.name from kiganto_environment.mark m), ''),
  'jwt_secret_set', coalesce(current_setting('app.settings.jwt_secret', true), '') <> '',
  'cron_jobs', (select count(*) from cron.job j where j.jobname like 'kiganto-%' and j.active),
  'owner_reads_auth', (select has_table_privilege(pg_get_userbyid(p.proowner), 'auth.users', 'select') and has_table_privilege(pg_get_userbyid(p.proowner), 'auth.sessions', 'select') from pg_proc p where p.oid = 'public.current_person_id()'::regprocedure),
  'hooks_callable', has_function_privilege('supabase_auth_admin', 'auth_hooks.before_user_created(jsonb)', 'execute') and has_function_privilege('supabase_auth_admin', 'auth_hooks.drop_email(jsonb)', 'execute'),
  'reference_loaded', (select count(*) from public.business_units) > 0,
  'test_domain_allowed', exists (select 1 from public.allowed_email_domains d where d.domain = 'kigantoglobal.test'),
  'linked_people', (select count(*) from public.people p where p.auth_user_id is not null)
) as r`;

/**
 * What is in Vault, as booleans and one digest. A query of its own that is not sent as read-only: Supabase runs those
 * as a role that may not call the function that decrypts (only postgres and service_role may). It changes nothing.
 */
export const VAULT_QUERY = `select json_build_object(
  'vault_functions_url_ok', (select bool_or(s.decrypted_secret = 'https://' || $1 || '.supabase.co/functions/v1') from vault.decrypted_secrets s where s.name = 'kiganto_functions_url'),
  'vault_cron_secret_long', (select bool_or(length(s.decrypted_secret) >= 32) from vault.decrypted_secrets s where s.name = 'kiganto_cron_secret'),
  'vault_cron_secret_sha256', (select encode(sha256(convert_to(s.decrypted_secret, 'UTF8')), 'hex') from vault.decrypted_secrets s where s.name = 'kiganto_cron_secret' limit 1)
) as r`;

/** Both queries as one object: { ok, db }, or the first refusal. */
export async function readDatabase(api, ref) {
  const facts = await api.query(DB_QUERY);
  if (!facts.ok) return facts;
  const secrets = await api.query(VAULT_QUERY, { readOnly: false, parameters: [ref] });
  if (!secrets.ok) return secrets;
  return { ok: true, db: { ...firstRow(facts.data), ...firstRow(secrets.data) } };
}

/**
 * The environment mark: the one row of kiganto_environment.mark, written by hand before the first deploy
 * (migration 42_environment_mark). The preflight runs on an empty database too, so a missing table and a table
 * without a row both answer '' instead of an error: the table is named only inside a text, which is run only when
 * it exists. The database setting app.environment is never asked: whoever connects can set it for the own session.
 */
export const PREFLIGHT_QUERY = `select coalesce(case when to_regclass('kiganto_environment.mark') is not null
  then (xpath('//name/text()', query_to_xml('select name from kiganto_environment.mark', false, false, '')))[1]::text
end, '') as app_environment`;

export function checkDatabase(db) {
  const lines = [];
  let ok = true;
  const rule = (good, okLine, failLine, level = "FAIL") => {
    if (good) lines.push(`ok   ${okLine}`);
    else {
      if (level === "FAIL") ok = false;
      lines.push(`${level} ${failLine}`);
    }
  };
  rule(db.app_environment === "staging", "db the environment mark says staging", `db the environment mark is ${JSON.stringify(db.app_environment)}, want "staging" (docs/11-staging-setup.md step 5, The environment mark)`);
  rule(db.jwt_secret_set === false, "db app.settings.jwt_secret is not set at database level", `db app.settings.jwt_secret is set at database level: any SQL role can read it (P1-T05b note); stop and tell the coordinator (docs/11-staging-setup.md step 5, The environment mark)`);
  rule(db.owner_reads_auth === true, "db the access check's owner reads auth.users and auth.sessions (bans and sign-outs end access)", "db the owner of public.current_person_id() cannot read auth.users or auth.sessions on this host (P1-T06s I-3)");
  rule(db.hooks_callable === true, "db supabase_auth_admin may call both Auth hooks", "db supabase_auth_admin cannot call auth_hooks.before_user_created or drop_email (migrations not applied?)");
  rule(db.reference_loaded === true, "db reference data loaded (seed/reference.sql)", "db no business units: the seeds did not load (db push --include-seed)");
  rule(db.test_domain_allowed === true, "db kigantoglobal.test is an allowed domain (fictional seed)", "db the fictional domain is missing: seed.sql did not load", "WARN");
  rule(db.vault_functions_url_ok === true, "db Vault kiganto_functions_url is this project's functions URL", `db Vault kiganto_functions_url is missing or not https://<ref>.supabase.co/functions/v1 (docs/11-staging-setup.md step 7, Vault secrets)`, "WARN");
  rule(db.vault_cron_secret_long === true, "db Vault kiganto_cron_secret is set (32 characters or more)", `db Vault kiganto_cron_secret is missing or shorter than 32 characters (docs/11-staging-setup.md step 7, Vault secrets)`, "WARN");
  rule(Number(db.cron_jobs) > 0, `db ${db.cron_jobs} kiganto cron jobs active`, `db no kiganto cron jobs: look at the environment mark, then run the block of docs/runbook.md, Background jobs (docs/11-staging-setup.md step 9, the first deploy)`, "WARN");
  rule(Number(db.linked_people) > 0, `db ${db.linked_people} linked person(s)`, `db nobody linked yet: the Founder's Google sign-in comes later (docs/11-staging-setup.md step 11, The Founder on staging)`, "WARN");
  return { ok, lines };
}

/** The rolled-back ban probe: a DO block that always raises, carrying its result in the message. */
export const BAN_PROBE = `do $probe$
declare v_uid uuid; v_before uuid; v_after uuid;
begin
  select p.auth_user_id into v_uid from public.people p
  where p.auth_user_id is not null and auth_hooks.person_has_access(p.id)
    and exists (select 1 from auth.users u where u.id = p.auth_user_id and (u.banned_until is null or u.banned_until <= now()))
  order by p.employee_code limit 1;
  if v_uid is null then raise exception 'kiganto-ban-probe: no-linked-person'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_before := public.current_person_id();
  reset role;
  update auth.users set banned_until = now() + interval '1 hour' where id = v_uid;
  set local role authenticated;
  v_after := public.current_person_id();
  reset role;
  raise exception 'kiganto-ban-probe: before=% after=%', (v_before is not null)::text, (v_after is not null)::text;
end $probe$`;

export function readBanProbe(message) {
  const m = /kiganto-ban-probe: (no-linked-person|before=(true|false) after=(true|false))/.exec(String(message ?? ""));
  if (!m) return { ok: false, lines: ["FAIL ban probe: unexpected answer (it must end in its own exception; nothing was kept)"] };
  if (m[1] === "no-linked-person") return { ok: true, lines: [`WARN ban probe skipped: nobody is linked yet (run it after docs/11-staging-setup.md step 11, The Founder on staging)`] };
  if (m[2] === "true" && m[3] === "false") return { ok: true, lines: ["ok   ban probe: a linked person reads as themselves, and as nobody once banned (rolled back)"] };
  return { ok: false, lines: [`FAIL ban probe: before ban ${m[2] === "true" ? "linked" : "not linked"}, after ban ${m[3] === "true" ? "STILL a person" : "nobody"}`] };
}

/** Management API client. `fetchImpl` is for tests and --fixture. Errors never carry the token. */
export function managementApi({ token, ref, fetchImpl = fetch }) {
  const scrub = (s) => (token ? String(s).split(token).join("[token]") : String(s));
  const call = async (method, path, body) => {
    let res;
    try {
      res = await fetchImpl(`${API}/v1/projects/${ref}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      return { ok: false, status: 0, error: scrub(error instanceof Error ? error.name : "network error") };
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) return { ok: false, status: res.status, error: scrub(data?.message ?? data?.error ?? `HTTP ${res.status}`).slice(0, 300) };
    return { ok: true, status: res.status, data };
  };
  return {
    get: (path) => call("GET", path),
    patch: (path, body) => call("PATCH", path, body),
    query: (query, { readOnly = true, parameters } = {}) =>
      call("POST", "/database/query", { query, read_only: readOnly, ...(parameters ? { parameters } : {}) }),
  };
}

/** The first row's `r` (or the row itself) from a database/query answer. */
export function firstRow(data) {
  const row = Array.isArray(data) ? data[0] : data;
  const r = row && typeof row === "object" && "r" in row ? row.r : row;
  return typeof r === "string" ? JSON.parse(r) : (r ?? {});
}

export async function runCheck(api, origin, ref) {
  const out = { ok: true, lines: [] };
  const add = (r) => {
    out.ok &&= r.ok;
    out.lines.push(...r.lines);
  };
  const failed = (what, r) => add({ ok: false, lines: [`FAIL ${what}: ${r.status} ${r.error}`] });
  const auth = await api.get("/config/auth");
  auth.ok ? add(checkAuth(origin, auth.data ?? {})) : failed("reading the Auth settings", auth);
  const rt = await api.get("/config/realtime");
  rt.ok ? add(checkRealtime(rt.data)) : failed("reading the Realtime settings", rt);
  const pg = await api.get("/postgrest");
  pg.ok ? add(checkPostgrest(pg.data)) : failed("reading the API settings", pg);
  const q = await readDatabase(api, ref);
  const db = q.ok ? q.db : {};
  q.ok ? add(checkDatabase(db)) : failed("the database check query", q);
  const sec = await api.get("/secrets");
  sec.ok ? add(checkFunctionSecrets(origin, sec.data, db)) : failed("listing the Edge Function secrets", sec);
  return out;
}

/**
 * apply and ban-probe write to the project, so each checks its own target first (security M-2): the
 * database must carry the environment mark 'staging', whoever runs it and from wherever. Null means go on.
 */
async function refuseUnlessStaging(api, what) {
  const pre = await runPreflight(api);
  if (pre.ok) return null;
  return { ok: false, lines: [...pre.lines, `FAIL ${what} refused: the target is not the staging database; nothing was changed`] };
}

export async function runApply(api, origin) {
  const refused = await refuseUnlessStaging(api, "apply");
  if (refused) return refused;
  const lines = [];
  const current = await api.get("/config/auth");
  if (!current.ok) return { ok: false, lines: [`FAIL reading the Auth settings: ${current.status} ${current.error}`] };
  const patch = authPatch(origin, current.data ?? {});
  const a = await api.patch("/config/auth", patch);
  if (!a.ok) return { ok: false, lines: [`FAIL updating the Auth settings: ${a.status} ${a.error}`] };
  lines.push(`ok   auth pinned (${Object.keys(patch).length} settings sent)`);
  const r = await api.patch("/config/realtime", PINNED_REALTIME);
  if (!r.ok) return { ok: false, lines: [...lines, `FAIL updating the Realtime settings: ${r.status} ${r.error}`] };
  lines.push("ok   realtime pinned (private_only)");
  // Read back what was pinned. The full check (database, function secrets) runs after the web deploy.
  const out = { ok: true, lines };
  const after = await api.get("/config/auth");
  const auth = after.ok ? checkAuth(origin, after.data ?? {}) : { ok: false, lines: [`FAIL reading the Auth settings back: ${after.status} ${after.error}`] };
  const rt = await api.get("/config/realtime");
  const realtime = rt.ok ? checkRealtime(rt.data) : { ok: false, lines: [`FAIL reading the Realtime settings back: ${rt.status} ${rt.error}`] };
  for (const r of [auth, realtime]) {
    out.ok &&= r.ok;
    out.lines.push(...r.lines);
  }
  return out;
}

export async function runPreflight(api) {
  const q = await api.query(PREFLIGHT_QUERY);
  if (!q.ok) return { ok: false, lines: [`FAIL preflight query: ${q.status} ${q.error}`] };
  const env = firstRow(q.data).app_environment;
  return env === "staging"
    ? { ok: true, lines: ["ok   preflight: the target database is marked staging"] }
    : { ok: false, lines: [`FAIL preflight: the target database is marked ${JSON.stringify(env)}; nothing is changed unless it is "staging" (docs/11-staging-setup.md step 5, The environment mark)`] };
}

export async function runBanProbe(api) {
  const refused = await refuseUnlessStaging(api, "ban probe");
  if (refused) return refused;
  const q = await api.query(BAN_PROBE, { readOnly: false });
  if (q.ok) return { ok: false, lines: ["FAIL ban probe: the probe did not raise (it must; check the database)"] };
  return readBanProbe(q.error);
}

export function planLines(origin) {
  const lines = ["plan: PATCH /v1/projects/<ref>/config/auth with these settings, plus every other provider and Auth hook that is on set to false:"];
  for (const [k, v] of Object.entries(pinnedAuth(origin))) lines.push(`  ${k} = ${show(k, v)}`);
  lines.push("plan: PATCH /v1/projects/<ref>/config/realtime with private_only = true");
  lines.push("plan: nothing else is changed; Google's client ID and secret stay a dashboard step (never in code)");
  return lines;
}

/**
 * A fake fetch that answers from <dir>/{auth,realtime,postgrest,secrets,db,preflight,ban-probe}.json.
 * `files` swaps one answer for another file, e.g. { preflight: "preflight-production" }.
 */
export function fixtureFetch(dir, sent = [], files = {}) {
  const load = (name) => JSON.parse(readFileSync(join(dir, `${files[name] ?? name}.json`), "utf8"));
  return async (url, init) => {
    const path = new URL(url).pathname.replace(/^\/v1\/projects\/[^/]+/, "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (init.method === "PATCH") {
      sent.push({ path, body });
      return new Response(JSON.stringify(body), { status: 200 });
    }
    const name =
      path === "/database/query"
        ? body.query === PREFLIGHT_QUERY ? "preflight" : body.query === BAN_PROBE ? "ban-probe" : "db"
        : { "/config/auth": "auth", "/config/realtime": "realtime", "/postgrest": "postgrest", "/secrets": "secrets" }[path];
    const answer = load(name);
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  };
}

// Run as a program only (not when imported by a test or by `node -e`).
const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const mode = args[0] === "--dry-run" ? "plan" : args[0];
  const fixtureAt = args.indexOf("--fixture");
  const fixture = fixtureAt >= 0 ? args[fixtureAt + 1] : null;
  const modes = ["plan", "preflight", "apply", "check", "ban-probe"];
  if (!modes.includes(mode)) {
    console.error(`usage: node scripts/staging-settings.mjs ${modes.join("|")} [--fixture <dir>]`);
    process.exit(2);
  }
  const parsed = parseOrigin(process.env.STAGING_APP_ORIGIN);
  if (mode !== "preflight" && mode !== "ban-probe" && parsed.error) {
    console.error(`staging-settings: ${parsed.error}`);
    process.exit(2);
  }
  if (mode === "plan") {
    for (const line of planLines(parsed.origin)) console.log(line);
    process.exit(0);
  }
  const token = fixture ? "fixture-token-not-a-credential" : (process.env.SUPABASE_ACCESS_TOKEN ?? "");
  const ref = process.env.STAGING_PROJECT_REF ?? "";
  if (token.length < 20 || !/^[a-z0-9]{20}$/.test(ref)) {
    console.error(`staging-settings: set SUPABASE_ACCESS_TOKEN and STAGING_PROJECT_REF, the project reference: exactly 20 lower-case letters and digits (docs/11-staging-setup.md step 3, Supabase values for CI)`);
    process.exit(2);
  }
  const api = managementApi({ token, ref, fetchImpl: fixture ? fixtureFetch(fixture) : fetch });
  const run = { preflight: () => runPreflight(api), apply: () => runApply(api, parsed.origin), check: () => runCheck(api, parsed.origin, ref), "ban-probe": () => runBanProbe(api) }[mode];
  const { ok, lines } = await run();
  for (const line of lines) console.log(line);
  console.log(`staging-settings ${mode}: ${ok ? "PASS" : "FAIL"}`);
  process.exit(ok ? 0 : 1);
}
