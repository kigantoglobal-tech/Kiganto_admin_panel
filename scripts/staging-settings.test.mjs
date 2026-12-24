// node --test scripts/ : staging-settings.mjs against recorded fixtures and in-memory fakes (no network,
// G-12). The real run is in .github/workflows/deploy-staging.yml.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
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
  runApply,
  runCheck,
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
  assert.equal(p.hook_before_user_created_uri, "pg-functions://postgres/auth_hooks/before_user_created");
  assert.equal(p.hook_send_email_uri, "pg-functions://postgres/auth_hooks/drop_email");
  assert.ok(!Object.keys(p).some((k) => /secret|client_id/.test(k)), "no credential is ever pinned");
});

test("each drift is a FAIL naming the setting", () => {
  const good = fixture("auth");
  const cases = [
    ["site_url", "https://evil.example"],
    ["uri_allow_list", `${ORIGIN}/auth/callback,https://*.vercel.app/**`],
    ["mailer_autoconfirm", true],
    ["mailer_secure_email_change_enabled", false],
    ["security_manual_linking_enabled", true],
    ["external_anonymous_users_enabled", true],
    ["external_phone_enabled", true],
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
  assert.equal(checkPostgrest({ db_schema: "public,graphql_public" }).ok, true);
  assert.equal(checkPostgrest({ db_schema: "public, graphql_public, private" }).ok, false);
  assert.equal(checkPostgrest({ db_schema: "public" }).ok, false);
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

test("database: app.environment must be staging and jwt_secret unset; later human steps are WARN", () => {
  const good = fixture("db")[0].r;
  assert.equal(checkDatabase(good).ok, true);
  for (const [k, v] of [["app_environment", ""], ["app_environment", "production"], ["jwt_secret_set", true], ["owner_reads_auth", false], ["hooks_callable", false], ["reference_loaded", false]]) {
    assert.equal(checkDatabase({ ...good, [k]: v }).ok, false, `${k}=${v}`);
  }
  const early = checkDatabase({ ...good, cron_jobs: 0, linked_people: 0, vault_cron_secret_long: null, vault_functions_url_ok: null });
  assert.equal(early.ok, true);
  assert.equal(early.lines.filter((l) => l.startsWith("WARN")).length, 4);
});

test("preflight refuses anything but app.environment = staging", async () => {
  for (const [env, ok] of [["staging", true], ["", false], ["production", false], ["local", false], ["Staging", false]]) {
    const fetchImpl = async () => new Response(JSON.stringify([{ app_environment: env }]), { status: 200 });
    const r = await runPreflight(managementApi({ token: TOKEN, ref: REF, fetchImpl }));
    assert.equal(r.ok, ok, env);
  }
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
