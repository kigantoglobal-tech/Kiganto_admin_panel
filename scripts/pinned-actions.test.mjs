// node --test scripts/ : what the workflows run is fixed (P5-T01 L-1, L-2). They hold the deploy tokens and the
// database password, so code that can change without a commit here must not run beside them.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const at = (path) => new URL(path, import.meta.url);
const FOLDER = "../.github/workflows/";
const workflows = readdirSync(at(FOLDER))
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, text: readFileSync(at(FOLDER + name), "utf8") }));

/** Every `uses:` of a file, comments left out. */
const uses = ({ name, text }) =>
  text.split(/\r?\n/).flatMap((line, i) => {
    const found = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/.exec(line);
    return found ? [{ where: `${name}:${i + 1}`, action: found[1], rest: found[2] }] : [];
  });
const all = workflows.flatMap(uses);

test("every action is pinned by commit, with its release in a comment", () => {
  assert.ok(all.length >= 15, "the workflows are read");
  for (const { where, action, rest } of all) {
    if (action.startsWith("./")) continue;
    assert.match(action, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, where);
    assert.match(rest, /^ # v\d+\.\d+\.\d+$/, where);
  }
});

test("one action, one commit everywhere", () => {
  const seen = new Map();
  for (const { where, action, rest } of all) {
    const [name, commit] = action.split("@");
    if (!commit) continue;
    const pin = commit + rest;
    assert.equal(seen.get(name) ?? pin, pin, where);
    seen.set(name, pin);
  }
});

test("the CLIs have one exact version, and the Netlify CLI's own packages are fixed by date", () => {
  for (const name of ["SUPABASE_CLI_VERSION", "NETLIFY_CLI_VERSION", "NETLIFY_CLI_BEFORE"]) {
    const values = workflows.flatMap(({ text }) => [...text.matchAll(new RegExp(`^  ${name}: "([^"]*)"`, "gm"))].map((m) => m[1]));
    assert.ok(values.length > 0, name);
    assert.equal(new Set(values).size, 1, `${name}: ${values.join(", ")}`);
    assert.match(values[0], name.endsWith("BEFORE") ? /^\d{4}-\d\d-\d\dT00:00:00Z$/ : /^\d+\.\d+\.\d+$/);
  }
  for (const { name, text } of workflows) {
    for (const line of text.split(/\r?\n/)) {
      if (/npm install .*netlify-cli/.test(line)) {
        assert.match(line, /--before="\$NETLIFY_CLI_BEFORE" "netlify-cli@\$\{NETLIFY_CLI_VERSION\}"/, name);
      }
    }
    const setups = text.split("supabase/setup-cli@").slice(1);
    for (const setup of setups) assert.match(setup.split(/\r?\n/).slice(0, 3).join("\n"), /version: \$\{\{ env\.SUPABASE_CLI_VERSION \}\}/, name);
  }
});

test("CI looks for known holes in what the app ships with, in a step of its own", () => {
  const ci = workflows.find((w) => w.name === "ci.yml").text;
  assert.match(ci, /if: \$\{\{ !cancelled\(\) \}\}\r?\n\s+run: pnpm audit --prod --audit-level high\r?\n/);
  // Its exit code counts: nothing after it, and no "carry on".
  assert.doesNotMatch(ci, /continue-on-error|pnpm audit.*\|\|/);
});

test("Dependabot watches the web packages and the actions, weekly and in groups", () => {
  const text = readFileSync(at("../.github/dependabot.yml"), "utf8");
  const updates = text.split(/^  - package-ecosystem: /m).slice(1);
  assert.deepEqual(updates.map((u) => u.split(/\r?\n/)[0]), ["npm", "github-actions"]);
  assert.match(updates[0], /directory: \/web\r?\n/);
  for (const update of updates) {
    assert.match(update, /interval: weekly/);
    assert.match(update, /groups:/);
    assert.ok(Number(/open-pull-requests-limit: (\d+)/.exec(update)[1]) <= 3);
  }
});
