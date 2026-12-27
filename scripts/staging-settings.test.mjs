// node --test scripts/ : staging-settings.mjs against recorded fixtures and in-memory fakes (no network,
// G-12). The real run is in .github/workflows/deploy-staging.yml.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  BAN_PROBE,
  DB_QUERY,
  MAX_ROWS,
  PREFLIGHT_QUERY,
  VAULT_QUERY,
  authPatch,
  checkAuth,
  checkDatabase,
  checkFunctionSecrets,
  checkPostgrest,
  checkRealtime,
  fixtureFetch,
  managementApi,
  parseOrigin,
  pinnedAuth,
  readBanProbe,
  readDatabase,
  runApply,
  runCheck,
  runBanProbe,
  runPreflight,
} from "./staging-settings.mjs";

const FIXTURES = fileURLToPath(new URL("./fixtures/staging-settings/", import.meta.url));
const SCRIPT = fileURLToPath(new URL("./staging-settings.mjs", import.meta.url));
const ORIGIN = "https://kiganto-staging.example.test";
const REF = "abcdefghijklmnopqrst";
const TOKEN = "fixture-token-not-a-credential-0001";
const fixture = (name) => JSON.parse(readFileSync(`${FIXTURES}${name}.json`, "utf8")).body;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const failures = (r) => r.lines.filter((l) => l.startsWith("FAIL"));

test("parseOrigin accepts only an exact https origin of the app", () => {
  assert.deepEqual(parseOrigin(ORIGIN), { origin: ORIGIN });
  for (const bad of [
    undefined,
    "",
    "http://kiganto-staging.example.test",
    `${ORIGIN}/`,
    `${ORIGIN}/login`,
    `${ORIGIN}?x=1`,
    "https://user@kiganto-staging.example.test",
    "https://kiganto-staging.example.test:443",
    "https://abcdefghijklmnopqrst.supabase.co",
    "https://localhost:3000",
  ]) {
    assert.ok(parseOrigin(bad).error, String(bad));
  }
});

test("the recorded good project passes check, and the output holds no token, secret or digest", async () => {
  const api = managementApi({ token: TOKEN, ref: REF, fetchImpl: fixtureFetch(FIXTURES) });
  const r = await runCheck(api, ORIGIN, REF);
  assert.equal(r.ok, true, r.lines.join("\n"));
  const text = r.lines.join("\n");
  for (const s of fixture("secrets")) assert.ok(!text.includes(s.value), "a digest was printed");
  assert.ok(!text.includes(fixture("db")[0].r.vault_cron_secret_sha256));
  assert.ok(!text.includes(TOKEN) && !text.includes("fixture-hidden-value"));
  assert.deepEqual(r.lines.filter((l) => l.startsWith("WARN")), [], "the finished project gives no WARN");
});

test("the pins: site URL, allow-list, confirmations, secure email change, linking, providers, hooks", () => {
  const p = pinnedAuth(ORIGIN);
  assert.equal(p.site_url, ORIGIN);
  assert.equal(p.uri_allow_list, `${ORIGIN}/auth/callback,${ORIGIN}/auth/callback\\?**`);
  assert.equal(p.mailer_autoconfirm, false);
  assert.equal(p.mailer_secure_email_change_enabled, true);
  assert.equal(p.security_manual_linking_enabled, false);
  assert.equal(p.external_anonymous_users_enabled, false);
  assert.equal(p.external_phone_enabled, false);
  assert.equal(p.external_email_enabled, false, "email sign-ups off until a staging e2e task (security L-3)");
  assert.equal(p.hook_send_email_enabled, true, "drop_email stays on");
  assert.equal(p.hook_before_user_created_uri, "pg-functions://postgres/auth_hooks/before_user_created");
  assert.equal(p.hook_send_email_uri, "pg-functions://postgres/auth_hooks/drop_email");
  assert.ok(!Object.keys(p).some((k) => /secret|client_id/.test(k)), "no credential is ever pinned");
});

test("each drift is a FAIL naming the setting", () => {
  const good = fixture("auth");
  const cases = [
    ["site_url", "https://evil.example"],
    ["uri_allow_list", `${ORIGIN}/auth/callback,https://*.netlify.app/**`],
    ["mailer_autoconfirm", true],
    ["mailer_secure_email_change_enabled", false],
    ["security_manual_linking_enabled", true],
    ["external_anonymous_users_enabled", true],
    ["external_phone_enabled", true],
    ["external_email_enabled", true],
    ["hook_send_email_enabled", false],
    ["hook_before_user_created_uri", "pg-functions://postgres/public/other"],
  ];
  for (const [k, v] of cases) {
    const r = checkAuth(ORIGIN, { ...good, [k]: v });
    assert.equal(r.ok, false, k);
    assert.ok(failures(r).some((l) => l.includes(k)), k);
  }
  const github = checkAuth(ORIGIN, { ...good, external_github_enabled: true });
  assert.ok(failures(github).some((l) => l.includes("external_github_enabled")));
  const { mailer_autoconfirm: _gone, ...renamed } = good;
  assert.ok(failures(checkAuth(ORIGIN, renamed)).some((l) => l.includes("missing")), "a missing field fails closed");
  const reordered = checkAuth(ORIGIN, { ...good, uri_allow_list: `${ORIGIN}/auth/callback\\?**, ${ORIGIN}/auth/callback` });
  assert.equal(reordered.ok, true, "order and spaces in the allow-list do not matter");
});

test("any other Auth hook that is on FAILs, and apply turns it off (security L-4)", () => {
  for (const hook of ["hook_custom_access_token_enabled", "hook_mfa_verification_attempt_enabled", "hook_password_verification_attempt_enabled", "hook_send_sms_enabled", "hook_after_user_created_enabled", "hook_some_new_kind_enabled"]) {
    const r = checkAuth(ORIGIN, { ...fixture("auth"), [hook]: true });
    assert.equal(r.ok, false, hook);
    assert.ok(failures(r).some((l) => l.includes(hook)), hook);
    assert.equal(authPatch(ORIGIN, { ...fixture("auth"), [hook]: true })[hook], false, hook);
  }
  assert.ok(checkAuth(ORIGIN, fixture("auth")).lines.some((l) => l.startsWith("ok   auth no other Auth hook is on (5 checked)")));
});

test("custom SMTP and a high email rate limit are WARNs, not silent (security L-4)", () => {
  const smtp = checkAuth(ORIGIN, { ...fixture("auth"), smtp_host: "smtp.example.test" });
  assert.equal(smtp.ok, true);
  assert.ok(smtp.lines.some((l) => l.startsWith("WARN auth custom SMTP")));
  const rate = checkAuth(ORIGIN, { ...fixture("auth"), rate_limit_email_sent: 100 });
  assert.ok(rate.lines.some((l) => l.startsWith("WARN auth rate_limit_email_sent is 100")));
  assert.ok(!checkAuth(ORIGIN, fixture("auth")).lines.some((l) => l.startsWith("WARN")));
});

test("LIVE_CALLS set on staging is a WARN naming the checklist step", () => {
  const cron = sha("one-value-for-both-places-0123456789abcdef");
  const base = [{ name: "APP_URL", value: sha(ORIGIN) }, { name: "CRON_SECRET", value: cron }];
  const clean = checkFunctionSecrets(ORIGIN, base, { vault_cron_secret_sha256: cron });
  assert.ok(!clean.lines.some((l) => l.includes("LIVE_CALLS")));
  const live = checkFunctionSecrets(ORIGIN, [...base, { name: "LIVE_CALLS", value: sha("1") }], { vault_cron_secret_sha256: cron });
  assert.ok(live.lines.some((l) => l.startsWith("WARN function secret LIVE_CALLS is set") && l.includes("step 6, Edge Function secrets")));
});

test("Google off is a WARN until the human turns it on; the secret is never shown", () => {
  const r = checkAuth(ORIGIN, { ...fixture("auth"), external_google_enabled: false });
  assert.equal(r.ok, true);
  assert.ok(r.lines.some((l) => l.startsWith("WARN auth Google is off")));
});

test("apply turns every other provider off and sends no credential", async () => {
  const current = { ...fixture("auth"), external_github_enabled: true, external_x_enabled: true, external_google_enabled: true };
  const patch = authPatch(ORIGIN, current);
  assert.equal(patch.external_github_enabled, false);
  assert.equal(patch.external_x_enabled, false);
  assert.ok(!("external_google_enabled" in patch), "Google stays the human's switch");
  assert.ok(!Object.keys(patch).some((k) => /secret|client_id/.test(k)));
  const sent = [];
  const api = managementApi({ token: TOKEN, ref: REF, fetchImpl: fixtureFetch(FIXTURES, sent) });
  const r = await runApply(api, ORIGIN);
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.deepEqual(sent.map((s) => s.path), ["/config/auth", "/config/realtime"]);
  assert.ok(!r.lines.some((l) => l.includes(" db ")), "apply does not run the database check");
  assert.deepEqual(sent[1].body, { private_only: true });
});

test("realtime and API checks", () => {
  assert.equal(checkRealtime({ private_only: true }).ok, true);
  assert.equal(checkRealtime({ private_only: false }).ok, false);
  assert.equal(checkRealtime({}).ok, false);
  const at = (db_schema) => checkPostgrest({ db_schema, max_rows: 1000 });
  assert.equal(at("public,graphql_public").ok, true);
  assert.equal(at("public, graphql_public, private").ok, false);
  assert.equal(at("public").ok, false);
});

test("the API gives 1,000 rows an answer, as the local stack and the app expect (P5-T01 L-3)", () => {
  for (const max_rows of [500, 100000, "1000", null, undefined]) {
    const got = checkPostgrest({ db_schema: "public,graphql_public", max_rows });
    assert.equal(got.ok, false, String(max_rows));
    assert.deepEqual(failures(got), [`FAIL api max_rows is ${JSON.stringify(max_rows)}, want 1000 (Data API settings, Max rows)`]);
  }
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  assert.match(read("../supabase/config.jsonc"), new RegExp(`"max_rows": ${MAX_ROWS},`));
  assert.match(read("../web/src/lib/supabase/read-all.ts"), new RegExp(`API_ROWS = ${MAX_ROWS};`));
});

test("function secrets: names, APP_URL and the CRON_SECRET / Vault match", () => {
  const cron = sha("one-value-for-both-places-0123456789abcdef");
  const good = [{ name: "APP_URL", value: sha(ORIGIN) }, { name: "CRON_SECRET", value: cron }];
  assert.equal(checkFunctionSecrets(ORIGIN, good, { vault_cron_secret_sha256: cron }).ok, true);
  const differs = checkFunctionSecrets(ORIGIN, good, { vault_cron_secret_sha256: sha("another") });
  assert.ok(failures(differs).some((l) => l.includes("CRON_SECRET differs")));
  const wrongUrl = checkFunctionSecrets(ORIGIN, [{ name: "APP_URL", value: sha(`${ORIGIN}/`) }, good[1]], { vault_cron_secret_sha256: cron });
  assert.ok(failures(wrongUrl).some((l) => l.includes("APP_URL is not exactly")));
  const missing = checkFunctionSecrets(ORIGIN, [], {});
  assert.equal(failures(missing).length, 2);
  const opaque = checkFunctionSecrets(ORIGIN, [{ name: "APP_URL", value: "?" }, { name: "CRON_SECRET", value: "?" }], { vault_cron_secret_sha256: cron });
  assert.equal(opaque.ok, true);
  assert.equal(opaque.lines.filter((l) => l.startsWith("WARN")).length, 2, "unknown digest format: WARN, never a guess");
});

test("database: the environment mark must be staging and jwt_secret unset; later human steps are WARN", () => {
  const good = fixture("db")[0].r;
  assert.equal(checkDatabase(good).ok, true);
  for (const [k, v] of [["app_environment", ""], ["app_environment", "production"], ["jwt_secret_set", true], ["owner_reads_auth", false], ["hooks_callable", false], ["reference_loaded", false]]) {
    assert.equal(checkDatabase({ ...good, [k]: v }).ok, false, `${k}=${v}`);
  }
  const early = checkDatabase({ ...good, cron_jobs: 0, linked_people: 0, vault_cron_secret_long: null, vault_functions_url_ok: null });
  assert.equal(early.ok, true);
  assert.equal(early.lines.filter((l) => l.startsWith("WARN")).length, 4);
});

test("preflight refuses anything but the mark staging", async () => {
  for (const [env, ok] of [["staging", true], ["", false], ["production", false], ["local", false], ["Staging", false]]) {
    const fetchImpl = async () => new Response(JSON.stringify([{ app_environment: env }]), { status: 200 });
    const r = await runPreflight(managementApi({ token: TOKEN, ref: REF, fetchImpl }));
    assert.equal(r.ok, ok, env);
  }
});

test("the old database setting counts nowhere: the mark is asked, and the preflight can answer without the table", () => {
  const text = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  for (const file of ["staging-settings.mjs", "prod-settings.mjs", "prod/reference-before.sql", "../.github/workflows/backup.yml", "../.github/workflows/deploy-staging.yml", "../.github/workflows/deploy-prod.yml"]) {
    assert.doesNotMatch(text(file), /current_setting\(\s*'app\.environment'|set app\.environment|private\.environment\(\)/, file);
  }
  for (const guide of ["11-staging-setup.md", "12-production-setup.md", "runbook.md"]) {
    assert.doesNotMatch(text(`../docs/${guide}`), /alter database|current_setting\('app\.environment'/, guide);
  }
  assert.match(DB_QUERY, /select m\.name from kiganto_environment\.mark m/);
  // Outside a text literal the table would be looked up before the case is decided, and an empty database has none.
  assert.match(PREFLIGHT_QUERY, /to_regclass\('kiganto_environment\.mark'\) is not null/);
  assert.doesNotMatch(PREFLIGHT_QUERY.replace(/'[^']*'/g, "''"), /kiganto_environment/);
});

test("Vault is read in a query of its own, because the read-only role may not decrypt", async () => {
  assert.doesNotMatch(DB_QUERY, /vault\./);
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify([{ r: sent.length === 1 ? { cron_jobs: 3 } : { vault_functions_url_ok: true } }]), { status: 200 });
  };
  const r = await readDatabase(managementApi({ token: TOKEN, ref: REF, fetchImpl }), REF);
  assert.deepEqual(r, { ok: true, db: { cron_jobs: 3, vault_functions_url_ok: true } });
  assert.deepEqual(sent, [
    { query: DB_QUERY, read_only: true },
    { query: VAULT_QUERY, read_only: false, parameters: [REF] },
  ]);
  assert.match(VAULT_QUERY, /^select /);
  assert.doesNotMatch(VAULT_QUERY, /;|\b(insert|update|delete|alter|create|drop)\b/i);
});

/** Records every request a fixture-backed client makes: [{method, path, query}]. */
function recording(files) {
  const requests = [];
  const sent = [];
  const inner = fixtureFetch(FIXTURES, sent, files);
  const fetchImpl = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : {};
    requests.push({ method: init.method, path: new URL(url).pathname.replace(/^\/v1\/projects\/[^/]+/, ""), query: body.query });
    return inner(url, init);
  };
  return { api: managementApi({ token: TOKEN, ref: REF, fetchImpl }), requests, sent };
}

test("apply checks its own target first and changes nothing unless it says staging (security M-2)", async () => {
  const prod = recording({ preflight: "preflight-production" });
  const r = await runApply(prod.api, ORIGIN);
  assert.equal(r.ok, false);
  assert.ok(r.lines.some((l) => l.includes('is marked "production"')), r.lines.join("\n"));
  assert.ok(r.lines.some((l) => l.startsWith("FAIL apply refused")));
  assert.deepEqual(prod.sent, [], "nothing was PATCHed");
  assert.deepEqual(prod.requests.map((q) => q.query), [PREFLIGHT_QUERY], "only the preflight query ran");
  const ok = recording();
  assert.equal((await runApply(ok.api, ORIGIN)).ok, true);
  assert.equal(ok.requests[0].query, PREFLIGHT_QUERY, "the preflight runs before anything else");
  assert.equal(ok.sent.length, 2);
});

test("ban-probe checks its own target first and never runs the probe unless it says staging (security M-2)", async () => {
  const prod = recording({ preflight: "preflight-production" });
  const r = await runBanProbe(prod.api);
  assert.equal(r.ok, false);
  assert.ok(r.lines.some((l) => l.startsWith("FAIL ban probe refused")));
  assert.ok(!prod.requests.some((q) => q.query === BAN_PROBE), "the probe was not sent");
  const ok = recording();
  const good = await runBanProbe(ok.api);
  assert.equal(good.ok, true, good.lines.join("\n"));
  assert.deepEqual(ok.requests.map((q) => q.query), [PREFLIGHT_QUERY, BAN_PROBE]);
});

test("every checklist step the code cites exists in docs/11 with that topic (QA Q-1)", () => {
  const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
  const headings = new Map();
  for (const m of read("../docs/11-staging-setup.md").matchAll(/^### (\d+)\. (.+)$/gm)) headings.set(Number(m[1]), m[2].replaceAll("`", "").toLowerCase());
  assert.equal(headings.size, 12);
  assert.deepEqual([...headings.keys()], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "the steps are numbered in order");
  const files = ["../.github/workflows/deploy-staging.yml", "./staging-settings.mjs", "./smoke-app.mjs", "./smoke-realtime.mjs", "./smoke-exposed-schemas.mjs", "./README.md"];
  let cited = 0;
  for (const file of files) {
    const text = read(file);
    for (const m of text.matchAll(/\bsteps? \d+/g)) {
      const at = text.slice(m.index);
      const c = /^step (\d+)(?:\.\d+)*, ([^)\n]+)\)/.exec(at);
      const where = `${file}: "${at.slice(0, 70).split("\n")[0]}"`;
      assert.ok(c, `a step must be cited as "step N, <its heading>)": ${where}`);
      const heading = headings.get(Number(c[1]));
      assert.ok(heading, `docs/11 has no step ${c[1]}: ${where}`);
      assert.ok(heading.includes(c[2].trim().toLowerCase()), `docs/11 step ${c[1]} is "${heading}", not "${c[2]}": ${where}`);
      cited += 1;
    }
  }
  assert.ok(cited >= 15, `only ${cited} citations found`);
});

test("ban probe: only before=true after=false passes; no linked person is a WARN", () => {
  assert.equal(readBanProbe("ERROR: P0001: kiganto-ban-probe: before=true after=false").ok, true);
  assert.equal(readBanProbe("kiganto-ban-probe: before=true after=true").ok, false);
  assert.equal(readBanProbe("kiganto-ban-probe: before=false after=false").ok, false);
  assert.equal(readBanProbe("permission denied for table users").ok, false);
  const none = readBanProbe("kiganto-ban-probe: no-linked-person");
  assert.equal(none.ok, true);
  assert.ok(none.lines[0].startsWith("WARN"));
});

test("API errors never carry the token", async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ message: `bad token ${TOKEN}` }), { status: 401 });
  const r = await managementApi({ token: TOKEN, ref: REF, fetchImpl }).get("/config/auth");
  assert.equal(r.ok, false);
  assert.ok(!r.error.includes(TOKEN) && r.error.includes("[token]"));
});

test("CLI: --dry-run needs no token and makes no request; check --fixture passes", () => {
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, STAGING_APP_ORIGIN: ORIGIN };
  const plan = execFileSync(process.execPath, [SCRIPT, "--dry-run"], { env, encoding: "utf8" });
  assert.match(plan, /site_url = "https:\/\/kiganto-staging\.example\.test"/);
  assert.match(plan, /hook_send_email_uri = "pg-functions:\/\/postgres\/auth_hooks\/drop_email"/);
  const out = execFileSync(process.execPath, [SCRIPT, "check", "--fixture", FIXTURES], {
    env: { ...env, STAGING_PROJECT_REF: REF },
    encoding: "utf8",
  });
  assert.match(out, /staging-settings check: PASS/);
});

test("CLI refuses a bad origin and a missing token with exit 2", () => {
  const run = (env, args) => {
    try {
      execFileSync(process.execPath, [SCRIPT, ...args], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8", stdio: "pipe" });
      return 0;
    } catch (error) {
      return error.status;
    }
  };
  assert.equal(run({ STAGING_APP_ORIGIN: `${ORIGIN}/` }, ["plan"]), 2);
  assert.equal(run({ STAGING_APP_ORIGIN: ORIGIN, STAGING_PROJECT_REF: REF }, ["check"]), 2);
  assert.equal(run({}, ["nonsense"]), 2);
});
