// node --test scripts/ : prod-settings.mjs against made-up answers (no network, G-12).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkBackups,
  checkProdAuth,
  checkProdDatabase,
  checkProdSecrets,
  fixtureFetch,
  pinnedProdAuth,
  prodAuthPatch,
  prodOrigin,
  runApply,
  runCheck,
  runPreflight,
} from "./prod-settings.mjs";
import { managementApi } from "./staging-settings.mjs";

const DIR = fileURLToPath(
  new URL("./fixtures/staging-settings/", import.meta.url),
);
const ORIGIN = "https://panel.example.test";
const REF = "abcdefghijklmnopqrst";
const TOKEN = "fixture-token-not-a-credential-0001";
const NOW = Date.UTC(2027, 0, 20, 12);
const sha = (s) => createHash("sha256").update(s).digest("hex");
const staging = (name) =>
  JSON.parse(readFileSync(`${DIR}${name}.json`, "utf8")).body;

const auth = {
  ...staging("auth"),
  site_url: ORIGIN,
  uri_allow_list: `${ORIGIN}/auth/callback,${ORIGIN}/auth/callback\\?**`,
  hook_send_email_enabled: false,
  hook_send_email_uri: null,
};
const db = {
  ...staging("db")[0].r,
  app_environment: "production",
  test_domain_allowed: false,
  cron_jobs: 14,
};
const secrets = [
  { name: "APP_URL", value: sha(ORIGIN) },
  { name: "CRON_SECRET", value: db.vault_cron_secret_sha256 },
  { name: "LIVE_CALLS", value: sha("1") },
  { name: "EMAIL_PROVIDER", value: sha("brevo") },
  ...[
    "EMAIL_FROM",
    "BREVO_API_KEY",
    "BREVO_WEBHOOK_SECRET",
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
  ].map((name) => ({ name, value: sha(name) })),
];
const answers = (over = {}) => ({
  auth: { body: auth },
  db: { body: [{ r: db }] },
  secrets: { body: secrets },
  preflight: { body: [{ app_environment: "production" }] },
  backups: {
    body: {
      pitr_enabled: false,
      backups: [
        {
          status: "COMPLETED",
          inserted_at: new Date(NOW - 10 * 3600 * 1000).toISOString(),
        },
      ],
    },
  },
  ...over,
});
const api = (over, sent = []) =>
  managementApi({
    token: TOKEN,
    ref: REF,
    fetchImpl: fixtureFetch(DIR, sent, answers(over)),
  });
const fails = (r) => r.lines.filter((l) => l.startsWith("FAIL"));

test("a finished production project passes with no WARN and prints no digest or token", async () => {
  const r = await runCheck(api(), ORIGIN, REF, NOW);
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.deepEqual(
    r.lines.filter((l) => l.startsWith("WARN")),
    [],
  );
  const text = r.lines.join("\n");
  for (const s of secrets) assert.ok(!text.includes(s.value));
  assert.ok(!text.includes(TOKEN) && !text.includes("fixture-hidden-value"));
});

test("preflight passes only for production; staging, not set and no answer stop everything", async () => {
  assert.equal((await runPreflight(api())).ok, true);
  for (const app_environment of ["staging", "", "local", null, "Production"]) {
    const sent = [];
    const a = api({ preflight: { body: [{ app_environment }] } }, sent);
    assert.equal((await runPreflight(a)).ok, false);
    const applied = await runApply(a, ORIGIN);
    assert.equal(applied.ok, false);
    assert.match(applied.lines.at(-1), /nothing was changed/);
    assert.deepEqual(sent, [], "nothing may be sent");
  }
  assert.equal(
    (
      await runPreflight(
        api({ preflight: { status: 500, body: { message: "down" } } }),
      )
    ).ok,
    false,
  );
});

test("apply pins sign-in and Realtime, and turns other providers and hooks off", async () => {
  const sent = [];
  const r = await runApply(
    api(
      {
        auth: {
          body: {
            ...auth,
            external_github_enabled: true,
            hook_send_sms_enabled: true,
            hook_send_email_enabled: true,
          },
        },
      },
      sent,
    ),
    ORIGIN,
  );
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.deepEqual(
    sent.map((s) => s.path),
    ["/config/auth", "/config/realtime"],
  );
  assert.equal(sent[0].body.external_github_enabled, false);
  assert.equal(sent[0].body.hook_send_sms_enabled, false);
  assert.equal(sent[0].body.hook_send_email_enabled, false);
  assert.ok(!Object.keys(sent[0].body).some((k) => /secret|client_id/.test(k)));
  assert.equal(
    prodAuthPatch(ORIGIN, auth).external_google_enabled,
    undefined,
    "Google stays as a person set it",
  );
});

test("the hook that drops sign-in mail is for staging: on in production it is a FAIL", () => {
  assert.equal(pinnedProdAuth(ORIGIN).hook_send_email_uri, undefined);
  const r = checkProdAuth(ORIGIN, { ...auth, hook_send_email_enabled: true });
  assert.equal(r.ok, false);
  assert.match(fails(r).join("\n"), /hook_send_email_enabled/);
});

test("sign-in settings that drifted are FAILs", () => {
  for (const [k, v] of [
    ["site_url", "https://evil.example"],
    ["uri_allow_list", "https://*.example.test/**"],
    ["external_email_enabled", true],
    ["external_anonymous_users_enabled", true],
    ["jwt_exp", 86400],
    ["hook_before_user_created_enabled", false],
    ["external_github_enabled", true],
    ["hook_custom_access_token_enabled", true],
  ]) {
    const r = checkProdAuth(ORIGIN, { ...auth, [k]: v });
    assert.equal(r.ok, false, k);
    assert.ok(
      fails(r).some((l) => l.includes(k)),
      k,
    );
  }
});

test("the seed in production, staging's mark, or missing reference data are FAILs", () => {
  for (const [k, v] of [
    ["test_domain_allowed", true],
    ["app_environment", "staging"],
    ["reference_loaded", false],
    ["vault_functions_url_ok", null],
    ["owner_reads_auth", false],
    ["jwt_secret_set", true],
  ]) {
    assert.equal(checkProdDatabase({ ...db, [k]: v }).ok, false, k);
  }
  const fresh = checkProdDatabase({ ...db, cron_jobs: 0, linked_people: 0 });
  assert.equal(
    fresh.ok,
    true,
    "background jobs off and nobody signed in are WARNs before go-live",
  );
  assert.equal(fresh.lines.filter((l) => l.startsWith("WARN")).length, 2);
});

test("function secrets: a wrong address or a different cron secret FAILs; no email or push yet is a WARN", () => {
  const without = (...names) => secrets.filter((s) => !names.includes(s.name));
  assert.equal(checkProdSecrets(ORIGIN, without("APP_URL"), db).ok, false);
  assert.equal(
    checkProdSecrets(
      ORIGIN,
      [
        ...without("APP_URL"),
        { name: "APP_URL", value: sha("https://other.example") },
      ],
      db,
    ).ok,
    false,
  );
  assert.equal(
    checkProdSecrets(
      ORIGIN,
      [...without("CRON_SECRET"), { name: "CRON_SECRET", value: sha("other") }],
      db,
    ).ok,
    false,
  );
  const early = checkProdSecrets(
    ORIGIN,
    without("LIVE_CALLS", "BREVO_API_KEY", "VAPID_PRIVATE_KEY"),
    db,
  );
  assert.equal(early.ok, true);
  assert.equal(early.lines.filter((l) => l.startsWith("WARN")).length, 3);
});

test("email: the keys of the service that EMAIL_PROVIDER names", () => {
  const without = (...names) => secrets.filter((s) => !names.includes(s.name));
  const warned = (...list) =>
    checkProdSecrets(ORIGIN, list, db).lines.filter((l) =>
      l.startsWith("WARN"),
    );
  assert.deepEqual(warned(...secrets), []);
  const gmail = [
    ...without("EMAIL_PROVIDER", "BREVO_API_KEY", "BREVO_WEBHOOK_SECRET"),
    { name: "EMAIL_PROVIDER", value: sha("gmail") },
  ];
  assert.match(
    warned(...gmail).join(),
    /^WARN email is off, not set: GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN /,
  );
  assert.match(
    warned(...without("EMAIL_PROVIDER"), {
      name: "EMAIL_PROVIDER",
      value: sha("Brevo"),
    }).join(),
    /^WARN email is off: EMAIL_PROVIDER is none of brevo, gmail, resend/,
  );
  assert.match(
    warned(...without("BREVO_WEBHOOK_SECRET")).join(),
    /^WARN BREVO_WEBHOOK_SECRET is not set/,
  );
});

test("daily backups: fresh is ok, none or an old one is a WARN, never a FAIL", () => {
  const at = (h) => ({
    backups: [
      {
        status: "COMPLETED",
        inserted_at: new Date(NOW - h * 3600 * 1000).toISOString(),
      },
    ],
  });
  assert.match(checkBackups(at(20), NOW).lines[0], /^ok/);
  assert.match(
    checkBackups(at(80), NOW).lines[0],
    /^WARN .*more than two days old/,
  );
  assert.match(
    checkBackups(
      {
        backups: [
          { status: "FAILED", inserted_at: new Date(NOW).toISOString() },
        ],
      },
      NOW,
    ).lines[0],
    /^WARN .*no daily backup/,
  );
  assert.match(checkBackups({ pitr_enabled: true }, NOW).lines[0], /^ok/);
});

test("the panel's address must be the exact https origin, and the message names the production value", () => {
  assert.deepEqual(prodOrigin(ORIGIN), { origin: ORIGIN });
  for (const bad of [
    "",
    `${ORIGIN}/`,
    "http://panel.example.test",
    "https://*.example.test",
    `https://${REF}.supabase.co`,
  ])
    assert.match(prodOrigin(bad).error, /^PROD_APP_ORIGIN/);
});
