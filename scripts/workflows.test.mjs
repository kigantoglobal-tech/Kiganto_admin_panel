// node --test scripts/ : the rules every deploy and backup workflow must keep (P5-T03, P5-T06; G-06, G-17).
// The workflows are read as text: no YAML package, nothing is run and nothing is called.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const workflow = (name) => read(`.github/workflows/${name}.yml`);
const prod = workflow("deploy-prod");
const backup = workflow("backup");

/** The lines that do something: comments are left out, so a rule may be explained in one. */
const code = (text) =>
  text
    .split(/\r?\n/)
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");
/** The jobs of a workflow: name -> its text. */
function jobs(text) {
  const out = {};
  let name = null;
  for (const line of code(text).split("\njobs:\n")[1].split("\n")) {
    const m = /^ {2}([a-z]+):$/.exec(line);
    if (m) out[(name = m[1])] = "";
    else if (name) out[name] += `${line}\n`;
  }
  return out;
}
const steps = (job) => job.split(/^ {6}- /m).slice(1);
const at = (text, needle) => {
  const i = text.indexOf(needle);
  assert.ok(i >= 0, `not found: ${needle}`);
  return i;
};
/** The fictional seed or a reset, in any spelling a person might add. */
export const SEED =
  /--include-seed|db\s+reset|config\s+push|(?<!reference-before|reference-after|reference)(?<=[\s/"'=])seed\.sql|--linked\s+reset|migration\s+repair/;

test("production never loads the seed and never resets a database", () => {
  for (const text of [prod, backup]) assert.doesNotMatch(code(text), SEED);
  assert.match(code(prod), /-f supabase\/seed\/reference\.sql/);
  for (const bad of [
    "supabase db push --include-seed",
    "supabase db reset --remote",
    "psql -f supabase/seed.sql",
    "supabase config push",
    "supabase  db   reset",
  ]) {
    assert.match(bad, SEED, "the rule itself must catch this");
  }
  assert.doesNotMatch("psql -f supabase/seed/reference.sql", SEED);
  assert.match(
    code(workflow("deploy-staging")),
    SEED,
    "staging does load the seed, so the rule sees real commands",
  );
});

test("only the CI job and the deploy workflows may push migrations", () => {
  for (const file of readdirSync(new URL(".github/workflows/", root))) {
    if (/db push/.test(code(read(`.github/workflows/${file}`))))
      assert.match(file, /^deploy-(staging|prod)\.yml$/);
  }
});

test("no workflow prints a secret, turns on tracing or puts a secret into a script", () => {
  for (const file of readdirSync(new URL(".github/workflows/", root))) {
    const text = code(read(`.github/workflows/${file}`));
    assert.doesNotMatch(
      text,
      /set -[a-z]*x|bash -x|\bprintenv\b|(^|\s)env\s*$|toJSON\((secrets|env|vars)\)|secrets:\s*inherit/m,
      file,
    );
    for (const line of text.split("\n").filter((l) => l.includes("secrets."))) {
      assert.match(
        line,
        /^\s{10,}[A-Z_]+: \$\{\{ .*secrets\.[A-Z_]+.* \}\}$/,
        `${file}: a secret belongs in a step's env, not here: ${line.trim()}`,
      );
    }
    const names = [...text.matchAll(/^\s+([A-Z_]+): \$\{\{ .*secrets\./gm)].map(
      (m) => m[1],
    );
    for (const line of text
      .split("\n")
      .filter(
        (l) =>
          /\b(echo|printf|cat|tee)\b/.test(l) && !l.includes("::add-mask::"),
      )) {
      for (const n of names)
        assert.doesNotMatch(
          line,
          new RegExp(`\\$\\{?${n}\\b(?!\\[)`),
          `${file} prints ${n}`,
        );
    }
  }
});

test("a production deploy waits for a person, and the check for that comes first", () => {
  const j = jobs(prod);
  assert.deepEqual(Object.keys(j), ["ci", "gate", "deploy", "verify"]);
  assert.match(j.ci, /uses: \.\/\.github\/workflows\/ci\.yml/);
  assert.match(j.ci, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(j.gate, /needs: ci/);
  assert.match(j.gate, /if: vars\.PROD_DEPLOY == 'on'/);
  assert.match(j.gate, /node scripts\/approval-check\.mjs production/);
  assert.match(j.deploy, /needs: gate/);
  assert.match(j.deploy, /environment:\n\s+name: production/);
  assert.match(j.verify, /needs: deploy/);
  for (const name of ["ci", "gate", "verify"]) {
    assert.ok(!j[name].includes("secrets."), `${name} must not see a secret`);
    assert.ok(
      !j[name].includes("environment:"),
      `${name} would ask for a second approval`,
    );
  }
  assert.doesNotMatch(code(prod), /continue-on-error|always\(\)/);
  assert.match(code(prod), /cancel-in-progress: false/);
});

test("the order: the right database, migrations, reference data, functions, settings, then the app", () => {
  const d = jobs(prod).deploy;
  const order = [
    "node scripts/prod-settings.mjs preflight",
    "supabase link",
    "supabase db push --dry-run",
    'supabase db push "${flags[@]}"',
    "-f scripts/prod/reference-before.sql",
    "-f supabase/seed/reference.sql",
    "-f scripts/prod/reference-after.sql",
    "supabase functions deploy",
    "node scripts/prod-settings.mjs apply",
    "node scripts/prod-settings.mjs check",
    "npm install --global",
    "vercel deploy --prebuilt --prod",
    "netlify deploy --prod",
  ].map((needle) => at(d, needle));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  assert.match(d, /--single-transaction --set=ON_ERROR_STOP=1/);
  assert.match(
    read("scripts/prod/reference-before.sql"),
    /<> 'production' then\s+raise exception/,
  );
});

test("the build of the app does not see a deploy token", () => {
  const build = steps(jobs(prod).deploy).find((s) =>
    s.includes("vercel build"),
  );
  assert.ok(
    !build.includes("secrets."),
    "vercel build runs web/'s packages, so it gets no secret",
  );
  assert.match(
    read("web/netlify.toml"),
    /env -u NETLIFY_AUTH_TOKEN pnpm run build/,
  );
});

test("the backup is off until it is set up, encrypted before it leaves, and proven before old ones go", () => {
  const j = jobs(backup).backup;
  assert.match(
    j,
    /github\.event_name != 'schedule' \|\| vars\.BACKUPS == 'on'/,
  );
  assert.match(j, /environment: backup/);
  const order = [
    "this database says".replace("this", "This"),
    "supabase db dump",
    "node scripts/backup-check.mjs check",
    'age -r "$BACKUP_AGE_RECIPIENT"',
    'aws s3 cp "$RUNNER_TEMP/copy.age"',
    "age -d -i proof.key",
    "cmp plain.tar.gz back.tar.gz",
    "node scripts/backup-prune.mjs",
    "rm -rf",
  ].map((n) => at(j, n));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  assert.doesNotMatch(
    j,
    /upload-artifact|actions\/cache/,
    "a dump never becomes a GitHub artifact",
  );
  assert.doesNotMatch(
    j,
    /s3 cp "\$RUNNER_TEMP\/(plain|dump)/,
    "only the encrypted file is stored",
  );
  assert.match(j, /if: always\(\)\n\s+run: rm -rf/);
  assert.match(j, /::add-mask::\$encoded/);
});

test("every script and file the workflows name exists", () => {
  for (const file of ["deploy-prod", "deploy-staging", "backup"]) {
    for (const m of workflow(file).matchAll(
      /(?:node|-f) ((?:scripts|supabase)\/[A-Za-z0-9_./-]+)/g,
    ))
      assert.ok(existsSync(new URL(m[1], root)), `${file}: ${m[1]}`);
  }
});

test("every part of docs/12 the code cites exists with that heading", () => {
  const headings = new Map(
    [
      ...read("docs/12-production-setup.md").matchAll(
        /^## Part (\d+)\. (.+)$/gm,
      ),
    ].map((m) => [Number(m[1]), m[2].trim()]),
  );
  assert.deepEqual(
    [...headings.keys()],
    Array.from({ length: headings.size }, (_, i) => i + 1),
    "the parts are numbered in order",
  );
  const runbook = [
    ...read("docs/runbook.md").matchAll(/^#{2,3} (?:\d+\. )?(.+)$/gm),
  ].map((m) => m[1].trim());
  let cited = 0;
  for (const file of [
    ".github/workflows/deploy-prod.yml",
    ".github/workflows/backup.yml",
    "scripts/prod-settings.mjs",
    "scripts/approval-check.mjs",
    "scripts/smoke-app.mjs",
  ]) {
    for (const m of read(file).matchAll(
      /(?:docs\/12-production-setup\.md|\$\{GUIDE\}) part (\d+)(?:, ([^)"`\n]+)| \(([^)]+)\))/g,
    )) {
      assert.equal(
        headings.get(Number(m[1])),
        (m[2] ?? m[3]).trim(),
        `${file} cites part ${m[1]}`,
      );
      cited += 1;
    }
    for (const m of read(file).matchAll(/docs\/runbook\.md, "?([^")\n.]+)/g))
      assert.ok(
        runbook.includes(m[1].trim()),
        `${file} cites the runbook's "${m[1]}"`,
      );
  }
  assert.ok(cited >= 20, `only ${cited} citations found`);
});
