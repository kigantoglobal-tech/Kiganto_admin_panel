// node --test scripts/ : connect-database.ps1 does what deploy-prod.yml does, in its order, and nothing it must not.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { THIS_PC, judgeLive, judgeState, ours } from "./prod/connect.mjs";
import { prodOrigin } from "./prod-settings.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (text) => text.replace(/<#[\s\S]*?#>/g, "").split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n");
const script = code(read("scripts/prod/connect-database.ps1"));
const panel = code(read("scripts/prod/panel-on-this-pc.ps1"));

test("the order of the deploy, with the same flags", () => {
  const order = [
    "Invoke-Connect ready",
    "Invoke-Supabase link --project-ref $ref",
    "Invoke-Supabase db push --dry-run $target --skip-vault",
    "-cne 'yes'",
    "Invoke-Supabase db push $target --skip-vault --yes",
    "Invoke-Connect jobs-off",
    "-f scripts/prod/reference-before.sql -f supabase/seed/reference.sql -f scripts/prod/reference-after.sql",
    'Invoke-Supabase functions deploy "--remote=$ref" --use-api --yes',
    "Invoke-Connect apply",
    "Invoke-Connect check",
  ].map((needle) => {
    const i = script.indexOf(needle);
    assert.ok(i >= 0, `not found: ${needle}`);
    return i;
  });
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(script, /--single-transaction --set=ON_ERROR_STOP=1/);
});

test("no seed, no reset, no config push, no secret on a command line, no real project named", () => {
  for (const text of [script, panel]) {
    assert.doesNotMatch(text, /include-seed|db\s+reset|config\s+push|migration\s+repair|seed\.sql|LIVE_CALLS/);
    assert.doesNotMatch(text, /--password|--token|-p \$/);
    assert.doesNotMatch(text, /(Say|Write-Host|Write-Output|Out-File|Set-Content)[^\n]*\$env:(SUPABASE_|PG|PROD_SUPABASE)/);
    assert.doesNotMatch(text, /[a-z0-9]{20}\.supabase\.co/);
  }
});

test("a rehearsal knows only this PC", () => {
  assert.match(script, /\$LocalDb = 'postgresql:\/\/postgres:postgres@127\.0\.0\.1:48322\/postgres'/);
  assert.match(script, /if \(\$Rehearsal\) \{ \$ref = 'rehearsalrehearsalaa' \}/);
  assert.match(script, /\[switch\]\$Rehearsal, \[string\]\$RehearsalDir\)/);
});

test("what is in the database: empty, ours, or a reason to stop", () => {
  const mine = { versions: ["20260101000000", "20260102000000"], schemas: ["private"] };
  const empty = { schemas: ["auth", "public"], in_public: 0, accounts: 0 };
  assert.match(judgeState(empty, null, mine), /^ok/);
  assert.match(judgeState(empty, [], mine), /^ok/);
  assert.match(judgeState({ ...empty, in_public: 1 }, null, mine), /^FAIL.*not empty/);
  assert.match(judgeState({ ...empty, schemas: ["private"] }, null, mine), /^FAIL.*not empty/);
  assert.match(judgeState({ ...empty, accounts: 1 }, null, mine), /^FAIL.*signed in/);
  assert.match(judgeState({ ...empty, in_public: 9, accounts: 4 }, ["20260101000000"], mine), /^ok/);
  assert.match(judgeState(empty, ["20270101000000"], mine), /^FAIL.*newer/);
});

test("a live panel is left alone", () => {
  assert.match(judgeLive({ site_url: "http://localhost:3000" }, []), /^ok/);
  assert.match(judgeLive({ site_url: THIS_PC }, [{ name: "APP_URL" }]), /^ok/);
  assert.match(judgeLive({ site_url: "https://panel.example.test" }, []), /^FAIL/);
  assert.match(judgeLive({ site_url: THIS_PC }, [{ name: "LIVE_CALLS" }]), /^FAIL/);
});

test("the deploy itself still takes no local address", () => {
  assert.ok(prodOrigin(THIS_PC).error);
  assert.ok(prodOrigin("https://127.0.0.1").error);
});

test("every migration and its schemas are found by reading the folder", () => {
  const { versions, schemas } = ours();
  assert.ok(versions.length > 0 && schemas.includes("private"));
  assert.ok(!schemas.includes("kiganto_environment"), "the mark is there before the first install");
});
