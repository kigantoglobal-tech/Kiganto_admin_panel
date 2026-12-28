// The background jobs as docs/02 names them and as the migrations schedule them. Read by scheduled-jobs.test.mjs (the two
// must say the same) and by rehearse.mjs (a freshly installed database must have them all). Reads files only.
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
/** The migrations' texts, in order. */
export const migrations = () => {
  const dir = new URL("supabase/migrations/", root);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(new URL(f, dir), "utf8"));
};
/** The page with the table "Scheduled jobs". */
export const doc = () => readFileSync(new URL("docs/02-system-design-flows.md", root), "utf8");

/** SQL without its line comments, so a schedule that stands only in a comment does not count. */
const code = (sql) => sql.replace(/^\s*--.*$/gm, "").replace(/\s--\s.*$/gm, "");

/**
 * A later migration changes a line of a function where it stands: it names the function ('private.schedule_x()') and then
 * gives pairs of texts, the old and the new one. The pairs whose old text is not in the function are about something else.
 */
function edited(file, last) {
  const TEXT = /(?<![\w'])'((?:[^']|'')*)'(\s*,\s*(?='))?/g;
  let name = null;
  let old = null;
  for (const [, raw, pair] of file.matchAll(TEXT)) {
    const text = raw.replaceAll("''", "'");
    const fn = /^private\.(schedule_\w+)\([\w, ]*\)$/.exec(text);
    if (fn) name = fn[1];
    else if (old !== null && last.get(name)?.includes(old)) last.set(name, last.get(name).replace(old, () => text));
    old = pair && !fn ? text : null;
  }
}

/**
 * [{ name, cron, command }] of what the migrations schedule at the end. A function is what its last definition says, with
 * the edits made to it where it stands (edited), and it counts only when a migration also calls it.
 * A job scheduled outside any function counts too, and cron.unschedule('name') takes away what stood before it.
 */
export function scheduled(files) {
  const FN = /create (?:or replace )?function private\.(schedule_\w+|sync_registry_\w+)\s*\([\s\S]*?\bas \$\$([\s\S]*?)\$\$;/g;
  const last = new Map();
  const jobs = new Map();
  // The jobs of one body, in the order of the text.
  const run = (body) => {
    for (const m of body.matchAll(/cron\.(?:schedule\('([^']+)',\s*'([^']+)',\s*(?:\$j\$([\s\S]*?)\$j\$|\$\$([\s\S]*?)\$\$|'((?:[^']|'')*)')|unschedule\('([^']+)')/g))
      if (m[6]) jobs.delete(m[6]);
      else jobs.set(m[1], { name: m[1], cron: m[2], command: m[3] ?? m[4] ?? m[5].replaceAll("''", "'") });
  };
  const registries = () => {
    for (const [name, body] of last)
      // (job, edge function, provider, cadence, cron or null, token)
      if (name.startsWith("sync_registry_"))
        for (const m of body.matchAll(/\('([^']+)',\s*'([^']+)',\s*'[^']+',\s*'[^']+',\s*'([^']+)',\s*'[^']+'\)/g))
          jobs.set(`kiganto-${m[1].replaceAll(".", "-")}`, { name: `kiganto-${m[1].replaceAll(".", "-")}`, cron: m[3], command: m[2] });
  };
  // Which function gave which job: a later version of it without the job takes the job away.
  const gave = new Map();
  for (const file of files.map(code)) {
    for (const m of file.matchAll(FN)) last.set(m[1], m[2]);
    const rest = file.replace(FN, (all, name) => `\n--defined ${name}\n`);
    edited(rest, last);
    for (const line of rest.matchAll(/--defined (\w+)|(?:select|perform) private\.(schedule_\w+)\(|cron\.(?:un)?schedule\([\s\S]*?\)\s*;/g)) {
      if (line[1] || line[2]) {
        const name = line[1] ?? line[2];
        if (line[1] && !gave.has(name)) continue;
        for (const job of gave.get(name) ?? []) jobs.delete(job);
        const before = new Set(jobs.keys());
        if (name === "schedule_sync_jobs") registries();
        else run(last.get(name) ?? "");
        gave.set(name, [...jobs.keys()].filter((job) => !before.has(job)));
      } else run(line[0]);
    }
  }
  return [...jobs.values()];
}

/** [{ jobs: ["alerts.run('15m')"], when, built }] of the table in docs/02. */
export function documented(markdown) {
  const section = markdown.split(/^## Scheduled jobs$/m)[1] ?? "";
  return section
    .split(/\r?\n/)
    .filter((line) => /^\|\s*`/.test(line))
    .map((line) => {
      const [first, when] = line.split("|").slice(1).map((cell) => cell.trim());
      return { jobs: [...first.matchAll(/`([^`]+)`/g)].map((m) => m[1]), when, built: !when.startsWith("—") };
    });
}

/** Does this job start what the table names: a function, or the edge function of that name? */
export const starts = (job, named) =>
  named.includes("(")
    ? job.command.includes(named.replace(/\)$/, ""))
    : job.command === named || job.command.includes(`call_edge_function('${named}')`);

/** "30 18 * * *" (UTC) as India time, for a job that runs once a day or once a week; else null. */
export function indiaTime(cron) {
  const m = /^(\d+) (\d+) \* \* (?:\*|\d)$/.exec(cron);
  if (!m) return null;
  const minutes = (Number(m[2]) * 60 + Number(m[1]) + 330) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** The jobs docs/02 calls built that none of these jobs starts. */
export const missing = (rows, jobs) =>
  rows
    .filter((row) => row.built)
    .flatMap((row) => row.jobs)
    // Named beside the job that calls it, not started by the clock itself.
    .filter((named) => named !== "daily-client-report")
    .filter((named) => !jobs.some((job) => starts(job, named)));

/** The names of the jobs that docs/02 does not name, or calls not built. */
export function unnamed(rows, jobs) {
  const built = rows.filter((row) => row.built).flatMap((row) => row.jobs);
  return jobs.filter((job) => !built.some((named) => starts(job, named))).map((job) => job.name);
}
