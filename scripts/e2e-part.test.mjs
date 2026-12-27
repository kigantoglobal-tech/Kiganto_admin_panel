import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { part, specs, split } from "./e2e-part.mjs";

const root = join(import.meta.dirname, "..");
const all = readdirSync(join(root, "web/e2e"), {
  recursive: true,
  encoding: "utf8",
})
  .map((name) => name.replaceAll("\\", "/"))
  .filter((name) => /\.(spec|test)\.[cm]?[jt]sx?$/.test(name))
  .sort();

test("every browser test file is in exactly one part", () => {
  for (const of of [1, 2, 3, 4]) {
    const parts = Array.from({ length: of }, (_, i) => part(`${i + 1}/${of}`));
    assert.deepEqual(parts.flat().sort(), all);
    assert.ok(all.includes("helpers/axe.spec.ts"), "folders are read too");
  }
});

test("the parts are about the same", () => {
  const weight = new Map(specs().map(({ name, weight }) => [name, weight]));
  const sums = split(specs(), 3).map((names) =>
    names.reduce((sum, name) => sum + weight.get(name), 0),
  );
  assert.ok(Math.max(...sums) < 1.15 * Math.min(...sums), String(sums));
});

test("a wrong part stops the run instead of running nothing", () => {
  for (const wrong of [undefined, "", "0/3", "4/3", "x", "1/3 "])
    assert.throws(() => part(wrong), /Say which part/);
});

test("CI runs every part of the same split", () => {
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const found = [...ci.matchAll(/e2e ([1-9])\/([1-9])/g)].map(
    ([, at, of]) => `${at}/${of}`,
  );
  const of = found[0].split("/")[1];
  assert.deepEqual(
    found,
    Array.from({ length: Number(of) }, (_, i) => `${i + 1}/${of}`),
  );
  assert.match(ci, /node scripts\/e2e-part\.mjs/);
});
