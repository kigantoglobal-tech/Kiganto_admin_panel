#!/usr/bin/env node
// The questions connect-database.ps1 asks and the settings it makes. Everything goes through the Management API client
// and the functions of prod-settings.mjs, so a panel on one PC and deploy-prod.yml pin and check the same things.
//
//   node scripts/prod/connect.mjs project     the project's name and region, for the person to compare
//   node scripts/prod/connect.mjs ready       changes nothing: the mark, no live panel, an empty or known database, the
//                                             four values a person enters
//   node scripts/prod/connect.mjs jobs-off    switches the background jobs off (docs/12 part 10)
//   node scripts/prod/connect.mjs apply       prod-settings apply, for a panel at THIS_PC
//   node scripts/prod/connect.mjs check       prod-settings check, for a panel at THIS_PC, and that no job is on
//   --rehearsal <dir>   the database of rehearse-connect.sh and settings kept in a file, never the network
//
// Environment: PROD_SUPABASE_ACCESS_TOKEN (never printed), PROD_PROJECT_REF. Prints names and counts, never a secret.
// prod-settings.mjs itself still takes nothing but an https address: only this file knows the address of one PC.

import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  checkProdSecrets,
  runApply,
  runCheck,
  runPreflight,
} from "../prod-settings.mjs";
import { VAULT_QUERY, firstRow, managementApi } from "../staging-settings.mjs";

/** The one address of a panel on this PC: sign-in, uploads and links in messages all use exactly this. */
export const THIS_PC = "http://127.0.0.1:3000";
const MIGRATIONS = fileURLToPath(
  new URL("../../supabase/migrations/", import.meta.url),
);

/** What this folder would install: the version of each migration, and the schemas they make. */
export function ours(dir = MIGRATIONS) {
  const files = readdirSync(dir).filter((f) => /^\d{14}_.+\.sql$/.test(f));
  const schemas = new Set();
  for (const f of files)
    for (const [, name] of readFileSync(resolve(dir, f), "utf8").matchAll(
      /^\s*create schema (?:if not exists )?([a-z_]+)/gim,
    ))
      schemas.add(name.toLowerCase());
  schemas.delete("kiganto_environment"); // written by hand before the first install
  schemas.delete("extensions");
  return { versions: files.map((f) => f.slice(0, 14)), schemas: [...schemas] };
}

/** "Automatic RLS", a box Supabase offers when a project is made, puts this one function into public. */
export const STATE_QUERY = `select json_build_object(
  'has_history', to_regclass('supabase_migrations.schema_migrations') is not null,
  'schemas', (select coalesce(json_agg(n.nspname order by n.nspname), '[]') from pg_namespace n),
  'in_public', (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e'))
    + (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname <> 'rls_auto_enable'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')),
  'accounts', (select count(*) from auth.users)
) as r`;
export const HISTORY_QUERY =
  "select coalesce(json_agg(version order by version), '[]') as r from supabase_migrations.schema_migrations";
export const JOBS_OFF_QUERY =
  "select count(cron.alter_job(jobid, active := false)) as jobs from cron.job where jobname like 'kiganto-%'";
export const JOBS_QUERY =
  "select json_build_object('on', count(*) filter (where active), 'all', count(*)) as r from cron.job where jobname like 'kiganto-%'";

/** Empty, or installed from this same line of versions. Anything else is not ours to touch. */
export function judgeState(state, history, mine) {
  const installed = history ?? [];
  if (installed.length === 0) {
    const there = state.schemas.filter((s) => mine.schemas.includes(s));
    if (Number(state.in_public) > 0 || there.length > 0)
      return "FAIL the database is not empty, and what is in it was not put there by this script. Stop and ask the coordinator";
    if (Number(state.accounts) > 0)
      return "FAIL somebody has signed in to the project already. In Supabase open Authentication, Users, delete that account, then start again";
    return "ok   the database is empty";
  }
  const known = new Set(mine.versions);
  const strange = installed.filter((v) => !known.has(v));
  if (strange.length > 0)
    return `FAIL the database holds a newer version than this folder (${strange.length} files unknown here, the first is ${strange[0]}). Use the newest folder`;
  return `ok   the database holds ${installed.length} of the ${mine.versions.length} files of this folder`;
}

/** A panel people already use is changed by deploy-prod.yml only: this script would send its sign-in to one PC. */
export function judgeLive(auth, secrets) {
  if ((secrets ?? []).some((s) => s?.name === "LIVE_CALLS"))
    return "FAIL the panel is live (LIVE_CALLS is set). From now on only GitHub installs a new version";
  if (String(auth?.site_url ?? "").startsWith("https://"))
    return "FAIL the project already has an address on the internet (Authentication, URL Configuration, Site URL). From now on only GitHub installs a new version";
  return "ok   the panel is not live yet";
}

const answer = (lines) => ({
  ok: lines.every((l) => !l.startsWith("FAIL")),
  lines,
});
const refused = (what, r) =>
  answer([`FAIL ${what}: ${r.status || ""} ${r.error}`.replace(/\s+/g, " ")]);

export async function runProject(api) {
  const p = await api.get("");
  if (!p.ok) return refused("this project cannot be read with your sign-in", p);
  return answer([
    `ok   project "${p.data?.name}", region ${p.data?.region}`,
    p.data?.status === "ACTIVE_HEALTHY"
      ? "ok   the project is running"
      : `FAIL the project is not running (${p.data?.status}). Open it in Supabase, wait until it is ready, start again`,
  ]);
}

export async function runReady(api, ref, mine = ours()) {
  const mark = await runPreflight(api);
  if (!mark.ok) return mark;
  const lines = [...mark.lines];
  const auth = await api.get("/config/auth");
  if (!auth.ok) return refused("reading the sign-in settings", auth);
  const secrets = await api.get("/secrets");
  if (!secrets.ok) return refused("reading the function secrets", secrets);
  lines.push(judgeLive(auth.data, secrets.data));
  const s = await api.query(STATE_QUERY);
  if (!s.ok) return refused("looking into the database", s);
  const state = firstRow(s.data);
  let history = null;
  if (state.has_history) {
    const h = await api.query(HISTORY_QUERY);
    if (!h.ok) return refused("reading what is installed", h);
    history = firstRow(h.data);
  }
  lines.push(judgeState(state, history, mine));
  const v = await api.query(VAULT_QUERY, { readOnly: false, parameters: [ref] });
  if (!v.ok) return refused("reading the names in Vault", v);
  const vault = firstRow(v.data);
  const good = checkProdSecrets(THIS_PC, secrets.data, vault);
  lines.push(...good.lines.filter((l) => l.startsWith("FAIL")));
  if (vault.vault_functions_url_ok !== true)
    lines.push("FAIL Vault: kiganto_functions_url is missing or not this project's address");
  if (vault.vault_cron_secret_long !== true)
    lines.push("FAIL Vault: kiganto_cron_secret is missing or too short");
  if (lines.every((l) => l.startsWith("ok")))
    lines.push("ok   the four values you entered are there");
  return answer(lines);
}

export async function runJobsOff(api) {
  const pre = await runPreflight(api);
  if (!pre.ok) return pre;
  const off = await api.query(JOBS_OFF_QUERY, { readOnly: false });
  if (!off.ok) return refused("switching the background jobs off", off);
  const now = await api.query(JOBS_QUERY);
  if (!now.ok) return refused("reading the background jobs", now);
  const jobs = firstRow(now.data);
  return answer([
    Number(jobs.on) === 0 && Number(jobs.all) > 0
      ? `ok   ${jobs.all} background jobs are installed, all switched off`
      : `FAIL background jobs: ${jobs.on} of ${jobs.all} are on, want all there and none on`,
  ]);
}

export async function runLastCheck(api, ref) {
  const r = await runCheck(api, THIS_PC, ref);
  const jobs = await api.query(JOBS_QUERY);
  if (!jobs.ok) return refused("reading the background jobs", jobs);
  const on = Number(firstRow(jobs.data).on);
  return answer([
    ...r.lines.filter((l) => !/background jobs? /.test(l)),
    on === 0
      ? "ok   db no background job is on"
      : `FAIL db ${on} background jobs are on, want none before go-live`,
  ]);
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const [mode, flag, dir] = process.argv.slice(2);
  const rehearsal = flag === "--rehearsal" && Boolean(dir);
  const token = rehearsal
    ? "rehearsal-token-not-a-credential"
    : (process.env.PROD_SUPABASE_ACCESS_TOKEN ?? "");
  const ref = process.env.PROD_PROJECT_REF ?? "";
  const runs = {
    project: (api) => runProject(api),
    ready: (api) => runReady(api, ref),
    "jobs-off": (api) => runJobsOff(api),
    apply: (api) => runApply(api, THIS_PC),
    check: (api) => runLastCheck(api, ref),
  };
  if (!runs[mode] || (flag && !rehearsal) || token.length < 20 || !/^[a-z0-9]{20}$/.test(ref)) {
    console.error(`usage: node scripts/prod/connect.mjs ${Object.keys(runs).join("|")} (started by connect-database.ps1)`);
    process.exit(2);
  }
  const fetchImpl = rehearsal
    ? (await import("./rehearsal-api.mjs")).rehearsalFetch(dir)
    : fetch;
  const { ok, lines } = await runs[mode](managementApi({ token, ref, fetchImpl }));
  // Forty lines of "ok" hide the one that matters: they are counted, unless there are few.
  const fine = lines.filter((l) => l.startsWith("ok"));
  for (const l of lines)
    if (!l.startsWith("ok") || fine.length < 6)
      console.log(`  ${l.replace(/^ok +/, "OK     ").replace(/^FAIL /, "WRONG  ").replace(/^WARN /, "LATER  ")}`);
  if (fine.length >= 6) console.log(`  OK     ${fine.length} settings are right`);
  process.exit(ok ? 0 : 1);
}
