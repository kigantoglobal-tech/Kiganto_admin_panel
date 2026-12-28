// templates/starter/task_templates.csv: the regular work of every role, to be loaded under Admin, Imports (docs/02 F8).
// It must fit the import, hold no names, give every role enough for a score (docs/02 F19: 5 tasks due in 30 days, 3 of
// them checked) and stay light. The page offers the same file from web/public.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const STARTER = read("templates/starter/task_templates.csv");

function parse(text) {
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    const row = rows.at(-1);
    if (quoted && c === '"' && text[i + 1] === '"') row[row.length - 1] += text[(i += 1)];
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === ",") row.push("");
    else if (!quoted && c === "\n") rows.push([""]);
    else row[row.length - 1] += c;
  }
  return rows.filter((row) => row.length > 1);
}
const [header, ...cells] = parse(STARTER);
const rows = cells.map((row) => Object.fromEntries(header.map((name, i) => [name, row[i]])));
const schema = JSON.parse(read("spec/schema.json"));

test("it has the columns of the import, and the page offers the same file", () => {
  assert.equal(STARTER.split("\n")[0], read("templates/import/task_templates.csv").trim());
  assert.equal(read("web/public/starter/task_templates.csv"), STARTER);
  for (const row of cells) assert.equal(row.length, header.length, row[0]);
});

test("every row is one the job understands, and names nobody", () => {
  const roles = schema.enums.app_role.values;
  const seen = new Set();
  for (const row of rows) {
    const [item, ...more] = JSON.parse(row.items);
    assert.deepEqual([item.title, more.length], [row.name, 0], row.name);
    assert.ok(schema.enums.effort.values.includes(item.effort), row.name);
    assert.match(row.recurrence, /^FREQ=(WEEKLY;BYDAY=(MO|TU|WE|TH|FR)|MONTHLY;BYMONTHDAY=([1-9]|1[0-9]|2[0-8]))$/, row.name);
    assert.ok(row.instructions, row.name);
    if (row.gives_to === "role") assert.ok(roles.includes(row.for_role), row.name);
    else assert.deepEqual([row.gives_to, row.for_role], ["brand_managers", ""], row.name);
    assert.deepEqual([row.person_work_email, row.brand_slug], ["", ""], row.name);
    const key = `${row.name}|${row.department_code}`;
    assert.ok(!seen.has(key), `twice: ${key}`);
    seen.add(key);
  }
  assert.doesNotMatch(STARTER, /@/);
});

test("every role has 5 to 10 tasks in any 30 days, an Account Manager 1 to 3 and 4 to 7 for each client", () => {
  // The days of a rule, without the days off: a task due on one moves to the next working day.
  const start = Date.UTC(2027, 0, 1);
  const days = Array.from({ length: 365 }, (_, i) => new Date(start + i * 86_400_000));
  const falls = (rule, day) =>
    rule.startsWith("FREQ=WEEKLY")
      ? rule.endsWith(["SU", "MO", "TU", "WE", "TH", "FR", "SA"][day.getUTCDay()])
      : Number(rule.split("=").at(-1)) === day.getUTCDate();
  const groups = new Map();
  for (const row of rows) {
    const who = row.for_role === "employee" ? `employee ${row.department_code}` : row.for_role || row.gives_to;
    groups.set(who, [...(groups.get(who) ?? []), row.recurrence]);
  }
  const scored = schema.enums.app_role.values.filter((role) => !["founder", "business_head", "portal_admin", "employee"].includes(role));
  const departments = ["social_media", "performance_ads", "seo", "influencer", "studio", "ai", "tech"];
  assert.deepEqual(
    [...groups.keys()].sort(),
    [...scored, "brand_managers", ...departments.map((code) => `employee ${code}`)].sort(),
  );
  for (const [who, rules] of groups) {
    const due = days.map((day) => rules.filter((rule) => falls(rule, day)).length);
    const sums = due.slice(0, 336).map((_, i) => due.slice(i, i + 30).reduce((a, b) => a + b, 0));
    const [low, high] = [Math.min(...sums), Math.max(...sums)];
    const [least, most] = who === "account_manager" ? [1, 3] : who === "brand_managers" ? [4, 7] : [5, 10];
    assert.ok(low >= least && high <= most, `${who}: ${low} to ${high} in 30 days`);
  }
});
