// node --test scripts/ : backup-check.mjs and backup-prune.mjs on made-up files (no database, no network).
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  DATA_SCHEMAS,
  MUST_EXIST,
  NEVER_EMPTY,
  NOT_COPIED,
  checkDump,
  compare,
  readData,
} from "./backup-check.mjs";
import { KEEP_NEWEST, madeAt, toDelete } from "./backup-prune.mjs";

const TABLES = [
  ...new Set([
    ...MUST_EXIST,
    ...NEVER_EMPTY,
    "private.deal_amounts",
    "kpi.runs",
    "deliverables.brand_stops",
  ]),
];
const quoted = (t) =>
  t
    .split(".")
    .map((p) => `"${p}"`)
    .join(".");
const schema = (tables = TABLES) =>
  tables
    .map(
      (t) => `CREATE TABLE IF NOT EXISTS ${quoted(t)} (\n    "id" "uuid"\n);\n`,
    )
    .join("\n");
const data = (tables = TABLES) =>
  `SET session_replication_role = replica;\n${tables.map((t) => `COPY ${quoted(t)} ("id", "note") FROM stdin;\n1\tFictional value\n2\t\\N\n\\.\n`).join("\n")}\nRESET ALL;\n`;

function dump(files) {
  const dir = mkdtempSync(join(tmpdir(), "kiganto-backup-test-"));
  for (const [name, text] of Object.entries({
    "roles.sql": "RESET ALL;\n",
    "schema.sql": schema(),
    "data.sql": data(),
    ...files,
  }))
    writeFileSync(join(dir, name), text);
  return dir;
}
async function check(files, options = {}) {
  const dir = dump(files);
  try {
    return await checkDump(dir, {
      target: "production",
      commit: "0".repeat(40),
      lastMigration: "20261227000000",
      ...options,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a whole dump passes; the manifest holds names and numbers, never a value", async () => {
  const r = await check({});
  assert.deepEqual(r.problems, []);
  assert.equal(r.manifest.tables["public.people"], 2);
  assert.equal(r.manifest.total_rows, TABLES.length * 2);
  assert.ok(!JSON.stringify(r.manifest).includes("Fictional value"));
});

test("a file that is cut off, empty or garbled fails", async () => {
  const whole = data();
  const cases = [
    [
      { "data.sql": whole.slice(0, whole.indexOf("\\.") - 3) },
      /stops in the middle of public\.people/,
    ],
    [{ "data.sql": whole.replace("\nRESET ALL;\n", "") }, /no end mark/],
    [
      { "data.sql": whole.replace("1\tFictional value", "1") },
      /public\.people: row 1 does not have 2 values/,
    ],
    [{ "data.sql": "" }, /data\.sql is empty/],
    [{ "schema.sql": "-- nothing\n" }, /creates no table/],
  ];
  for (const [files, expected] of cases) {
    const r = await check(files);
    assert.equal(r.ok, false);
    assert.match(r.problems.join("\n"), expected);
  }
});

test("a table without rows section, an empty settings table and a wrong target fail", async () => {
  assert.match(
    (
      await check({
        "data.sql": data(TABLES.filter((t) => t !== "public.invoices")),
      })
    ).problems.join("\n"),
    /no rows section for: public\.invoices/,
  );
  assert.match(
    compare(TABLES, {
      problems: [],
      tables: {
        ...Object.fromEntries(TABLES.map((t) => [t, 1])),
        "public.settings": 0,
      },
    }).join("\n"),
    /public\.settings is empty/,
  );
  assert.equal((await check({}, { target: "prod" })).ok, false);
  assert.equal((await check({}, { lastMigration: "" })).ok, false);
});

test("a table in a schema nobody listed fails, so a new schema cannot be forgotten", async () => {
  const r = await check({
    "schema.sql": schema([...TABLES, "newthing.notes"]),
  });
  assert.match(
    r.problems.join("\n"),
    /outside the dumped schemas: newthing\.notes/,
  );
});

test("the environment mark is left out on purpose: its table may be in the copy, its row never", async () => {
  const mark = "kiganto_environment.mark";
  const r = await check({ "schema.sql": schema([...TABLES, mark]) });
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.leftOut, [mark]);
  assert.ok(!(mark in r.manifest.tables));
  const copied = await check({
    "schema.sql": schema([...TABLES, mark]),
    "data.sql": data([...TABLES, mark]),
  });
  assert.equal(copied.ok, false);
  assert.match(
    copied.problems.join("\n"),
    /kiganto_environment\.mark must never be copied: a copy of production/,
  );
});

test("every schema that is not copied has a reason, is not dumped, and the runbook names it", () => {
  const holds = readFileSync(
    new URL("../docs/runbook.md", import.meta.url),
    "utf8",
  )
    .split("### What the nightly copy holds")[1]
    .split("\n## ")[0];
  assert.deepEqual(Object.keys(NOT_COPIED), ["kiganto_environment"]);
  for (const [name, reason] of Object.entries(NOT_COPIED)) {
    assert.ok(reason.length > 20, name);
    assert.ok(!DATA_SCHEMAS.includes(name), name);
    assert.ok(holds.includes(name), `the runbook does not name ${name}`);
  }
});

test("every schema with tables is copied or left out with a reason, and the restore script empties the copied ones", () => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const found = new Set();
  for (const file of readdirSync(dir)) {
    for (const m of readFileSync(new URL(file, dir), "utf8").matchAll(
      /^create (?:unlogged )?table (?:if not exists )?([a-z_]+)\.[a-z_]+/gim,
    ))
      found.add(m[1].toLowerCase());
  }
  assert.deepEqual(
    [...found].filter((s) => !DATA_SCHEMAS.includes(s) && !(s in NOT_COPIED)),
    [],
  );
  const restore = readFileSync(
    new URL("./prod/restore-empty.sql", import.meta.url),
    "utf8",
  );
  assert.ok(
    restore.includes(`in (${DATA_SCHEMAS.map((s) => `'${s}'`).join(", ")})`),
  );
  assert.ok(
    restore.indexOf("from public.people") < restore.indexOf("truncate table"),
    "it looks for people before it empties anything",
  );
});

test("a line that looks like an end mark inside a value does not end a table", async () => {
  const lines = [
    'COPY "public"."people" ("id", "note") FROM stdin;',
    "1\tline one\\nline two",
    "2\t\\\\.",
    "\\.",
    "RESET ALL;",
  ];
  const r = await readData(lines);
  assert.deepEqual(r, { tables: { "public.people": 2 }, problems: [] });
});

const DAY = 86400000;
const NOW = Date.UTC(2027, 2, 1, 21, 20);
const key = (daysAgo, target = "production") =>
  `kiganto-os/${target}/${new Date(NOW - daysAgo * DAY).toISOString().slice(0, 16).replace(/:/, "")}Z-abcdef0.tar.gz.age`;
const listing = (keys) => ({ Contents: keys.map((Key) => ({ Key })) });

test("copies older than eight weeks go, newer ones stay", () => {
  const keys = Array.from({ length: 70 }, (_, i) => key(i));
  assert.deepEqual(
    toDelete(listing(keys), "production", { now: NOW }).sort(),
    keys.slice(57).sort(),
  );
});

test("the newest copies stay however old they are, so a stopped backup never empties the store", () => {
  const old = Array.from({ length: 10 }, (_, i) => key(200 + i));
  assert.equal(
    toDelete(listing(old), "production", { now: NOW }).length,
    10 - KEEP_NEWEST,
  );
  assert.deepEqual(toDelete({}, "production", { now: NOW }), []);
});

test("nothing that is not ours is ever named, and a wrong setting is refused", () => {
  const old = Array.from({ length: 8 }, (_, i) => key(100 + i));
  const strange = [
    key(300, "staging"),
    "kiganto-os/production/notes.txt",
    `other/${key(300)}`,
    "kiganto-os/production/2020-01-01T0000Z-abcdef0.tar.gz.age.bak",
    `${key(300)}\nrm`,
    key(300).replace("abcdef0", "../../x"),
  ];
  assert.deepEqual(
    toDelete(listing([...old, ...strange]), "production", { now: NOW }),
    [key(107)],
  );
  assert.equal(madeAt("anything", "production"), null);
  for (const days of [0, 6, -1, 1.5, NaN, 401])
    assert.throws(() =>
      toDelete(listing(old), "production", { days, now: NOW }),
    );
  assert.throws(() => toDelete(listing(old), "prod", { now: NOW }));
});
