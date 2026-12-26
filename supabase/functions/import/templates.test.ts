// Drift checks, reading files in this repository (deno test --allow-read=../../../templates,../../migrations,.).
// No network.
//   * templates.ts is exactly what templates.gen.ts makes from templates/import (spec/spec.py output);
//   * the database's list of sheets, public.import_sheets() in the P1-T18 migration, is the same list in
//     the same order;
//   * index.ts uses the service-role client for the imports bookkeeping only, and every business call goes
//     through the caller's client.
import { assert, assertEquals } from "@std/assert";
import { readTemplateFiles, renderTemplates, TEMPLATE_DIR } from "./templates.gen.ts";
import { TEMPLATES } from "./templates.ts";

Deno.test("templates.ts matches templates/import (regenerate with templates.gen.ts)", async () => {
  const expected = renderTemplates(await readTemplateFiles(TEMPLATE_DIR));
  const actual = await Deno.readTextFile(new URL("./templates.ts", import.meta.url));
  assertEquals(actual.replace(/\r\n/g, "\n"), expected);
  assertEquals(Object.keys(TEMPLATES).length, 41);
});

Deno.test("public.import_sheets() lists the same sheets in the same order", async () => {
  const dir = new URL("../../migrations/", import.meta.url);
  let sql = "";
  for await (const entry of Deno.readDir(dir)) {
    if (entry.name.endsWith("_18_imports.sql")) sql = await Deno.readTextFile(new URL(entry.name, dir));
  }
  const body = /function public\.import_sheets\(\)[\s\S]*?array\[([\s\S]*?)\]::text\[\]/.exec(sql);
  assert(body, "import_sheets() not found in the P1-T18 migration");
  const sheets = [...body[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const byOrder = Object.entries(TEMPLATES).sort((a, b) => a[1].order - b[1].order).map(([s]) => s);
  assertEquals(sheets, byOrder);
});

Deno.test("index.ts: the service-role client touches the imports table only, and never import_rows", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  // every use of the service client is followed by .from("imports")
  const uses = [...code.matchAll(/asService\(\)\s*([\s\S]{0,40})/g)].map((m) => m[1]);
  assert(uses.length >= 2, "expected the record and the settle");
  for (const after of uses) {
    assert(/^(\.from\("imports"\)|;)/.test(after.trim()), `service client used for: ${after.trim().slice(0, 30)}`);
  }
  const serviceVar = [...code.matchAll(/const (\w+) = asService\(\);/g)].map((m) => m[1]);
  for (const v of serviceVar) {
    for (const m of code.matchAll(new RegExp(`\\b${v}\\b\\s*([\\s\\S]{0,30})`, "g"))) {
      const after = m[1].trim();
      assert(after.startsWith("=") || after.startsWith('.from("imports")'), `${v} used for: ${after}`);
    }
  }
  // the writes of rows and the upload go through the caller's client
  assert(/asCaller\(authorization\)\s*\.rpc\("import_rows"/.test(code));
  assert(/asCaller\(authorization\)\s*\.rpc\("import_start"/.test(code));
  assertEquals((code.match(/rpc\("import_rows"/g) ?? []).length, 1);
});
