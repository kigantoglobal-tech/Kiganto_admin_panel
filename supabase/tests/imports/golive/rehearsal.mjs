// The first load of a whole company, as docs/12 part 10 has it, on a database without fictional people (P5 go-live).
//
//   node supabase/tests/imports/golive/rehearsal.mjs            against the running local stack (CI, "database tests")
//   node supabase/tests/imports/golive/rehearsal.mjs --write    writes messages.txt anew: read the difference
//
//   sent/*.csv   the sheets as people send them: capitals, "₹1,25,000.50", 31/12/2026, semicolons, a phone number as 9.19E+11
//   *.csv        the same sheets after they were corrected by what the panel said
//   messages.txt what the panel says about the first ones, for a person who is no developer
//
// Every file goes through the import function's own handler and through public.import_start and public.import_rows, as the
// person docs/12 names. Then the jobs of the first nights, the first Monday, the 1st and the 5th run, and somebody looks at
// every alert. All of it is one transaction that is rolled back; the dates in the files move with the calendar. Needs
// Docker (session.mjs) and Node 22.18 or later, which reads handler.ts as it is. Everybody here is fictional.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { panel } from "./panel.mjs";
import { lit, open } from "./session.mjs";

const at = "@kigantoglobal.test";
const FOUNDER = `uma.founder${at}`;
const HEAD = `devika.rane${at}`;
const HR = `nandini.kulkarni${at}`;
const IT = `imran.it${at}`;
const FINANCE = `meenakshi.pillai${at}`;

/** docs/12 part 10: who loads what, in which order. Contacts and deals are typed there; the templates have sheets for them. */
const LOADS = [
  [HR, "holidays", "01_holidays", 5],
  [FOUNDER, "people", "02_people", 35],
  [HR, "people_private", "03_people_private", 5],
  [HEAD, "brands", "04_brands", 25],
  [HEAD, "brand_members", "05_brand_members", 55],
  [HEAD, "contracts", "06_contracts", 22],
  [HEAD, "contract_services", "07_contract_services", 29],
  [HEAD, "sows", "08_sows", 19],
  [HEAD, "sow_items", "09_sow_items", 24],
  [HEAD, "brand_contacts", "10_brand_contacts", 3],
  [HEAD, "opportunities", "11_opportunities", 2],
  [FINANCE, "invoices", "12_invoices", 8],
  [FINANCE, "payments", "13_payments", 3],
  [FINANCE, "people_costs", "14_people_costs", 3],
];
/** A second try with the same mistakes, where the first one stopped at the header or at the letters. */
const MORE = { "04_brands": ["04_brands_ansi"], "03_people_private": ["03_people_private_2"], "14_people_costs": ["14_people_costs_2"] };

let passed = 0;
function is(have, want, what) {
  assert.deepEqual(have, want, what);
  passed += 1;
  console.log(`ok ${passed} - ${what}`);
}

const db = open();
const rows = async (text) => (await db.sql(text)).split("\n").filter(Boolean);

/** The local database without the fictional people of supabase/seed.sql: what the migrations and reference.sql write stays. */
async function empty() {
  await db.sql("begin; set local lock_timeout = '10s'; set session authorization postgres");
  await db.admin(`do $$
    declare
      r record;
      c_keep constant text[] := '{alert_rules,allowed_email_domains,business_units,departments,kpi_definitions,qc_templates,role_profiles,sectors,services,settings,sheet_template_columns,sheet_templates,studio_categories}';
    begin
      for r in select n.nspname, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where c.relkind = 'r' and ((pg_get_userbyid(n.nspowner) in ('postgres', 'pg_database_owner') and n.nspname not in ('kiganto_environment', 'extensions') and n.nspname !~ '^supabase')
                                          or (n.nspname = 'auth' and c.relname in ('users', 'identities', 'sessions', 'refresh_tokens')))
                 and not (n.nspname = 'public' and c.relname = any (c_keep)) loop
        execute format('delete from %I.%I', r.nspname, r.relname);
      end loop;
      for r in select c.conrelid::regclass as t, a.attname from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
               where c.contype = 'f' and c.confrelid = 'public.people'::regclass and c.conrelid in (select to_regclass('public.' || k) from unnest(c_keep) k) loop
        execute format('update %s set %2$I = null where %2$I is not null', r.t, r.attname);
      end loop;
    end $$`);
  await db.sql(`update public.settings set value = '""' where key = 'panel_opened_on'`);  // as reference.sql leaves it
  await db.sql(`insert into kiganto_environment.mark (name) values ('production') on conflict (only_one) do update set name = excluded.name;
    insert into public.allowed_email_domains (domain) values ('kigantoglobal.test') on conflict (domain) do nothing`);
}

/** docs/12 part 9: the first four people, by SQL. */
async function firstPeople() {
  await db.sql(`insert into public.people (work_email, full_name, display_name, role, unit_id, department_id, employment_status)
    select v.email, v.full_name, v.short_name, v.role::public.app_role, u.id, d.id, 'active'
    from (values (${lit(FOUNDER)}, 'Uma Founder', 'Uma', 'founder', 'management', 'management'),
                 (${lit(HEAD)}, 'Devika Rane', 'Devika', 'business_head', 'management', 'management'),
                 (${lit(HR)}, 'Nandini Kulkarni', 'Nandini', 'hr', 'shared', 'hr'),
                 (${lit(IT)}, 'Imran Shaikh', 'Imran', 'portal_admin', 'shared', null)) as v(email, full_name, short_name, role, unit, department)
    join public.business_units u on u.code = v.unit left join public.departments d on d.code = v.department;
    update public.people p set manager_id = m.id from public.people m
    where (p.role = 'business_head' and m.role = 'founder') or (p.role in ('hr', 'portal_admin') and m.role = 'business_head')`);
}

const counts = () => rows(`select string_agg(q, E'\\n') from (select s || ' ' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', s), false, true, '')))[1] as q
  from unnest(${lit(`{${LOADS.map((l) => l[1]).join(",")}}`)}::text[]) s) x`);

const started = Date.now();
try {
  await empty();
  is(await db.sql("select count(*) from public.people"), "0", "a database as production is before anybody is in it");
  is(await db.sql("select private.environment()"), "production", "and marked as production");
  await firstPeople();
  const p = await panel(db);
  is(await p.signIn(`somebody.else${at}`), null, "a company account that is not in the panel is refused");

  // ---- 1. The files as people send them, then corrected ------------------------------------------------------------------
  const said = [];
  const tell = (name, r) => said.push(`${name}: ${r.ok} of ${r.total} rows pass`, ...r.problems.map((x) => `  ${x.replace(/(?<!e\.g\. )\b20\d\d-\d\d-\d\d\b/g, "<day>")}`), "");
  for (const [who, sheet, name, n] of LOADS) {
    for (const file of [...(MORE[name] ?? []), name]) {
      const r = await p.load(who, sheet, `sent/${file}.csv`);
      assert.equal(r.status, "failed", `sent/${file}.csv is not taken as it is`);
      tell(file, r);
    }
    const r = await p.load(who, sheet, `${name}.csv`);
    is([r.status, r.ok, r.problems], ["applied", n, []], `${name}.csv: ${n} rows, loaded by ${who.split("@")[0]}`);
  }
  const messages = new URL("messages.txt", import.meta.url);
  if (process.argv.includes("--write")) writeFileSync(messages, said.join("\n"));
  is(said.join("\n").split("\n"), readFileSync(messages, "utf8").split(/\r?\n/), "what the panel says about the files as they were sent: messages.txt");
  is(said.filter((l) => /docs\/|breaks the rule|violates|_check\b|row-level|\b[a-z_]+\.[a-z_]+:/.test(l)), [], "and none of it is written for developers");

  // ---- 2. The same files again ---------------------------------------------------------------------------------------------
  const before = await counts();
  const again = [];
  for (const [who, sheet, name] of LOADS) {
    const r = await p.load(who, sheet, `${name}.csv`);
    if (r.status !== "failed" || r.ok !== 0 || !/^- - This same file was loaded on \S+ already\.$/.test(r.problems[0])) again.push([name, r.status, r.ok, r.problems[0]]);
  }
  is(again, [], "every file a second time: each says that it was loaded before, and no row of it passes");
  is(await counts(), before, "and nothing is there twice");

  // ---- 3. The people ---------------------------------------------------------------------------------------------------------
  for (const [department, who] of Object.entries({ social_media: "asha.rawat", performance_ads: "vikram.rao", seo: "sana.sheikh", studio: "kabir.das", tech: "manish.gupta", sales: "arjun.sethi", finance: "meenakshi.pillai", hr: "nandini.kulkarni", talent: "farhan.ali", sales_ops: "deepa.nair", account_management: "renee.dsouza", management: "devika.rane" })) {
    await p.value(HEAD, `select to_jsonb(public.set_lead('department', (select id from public.departments where code = ${lit(department)}), (select id from public.people where work_email = ${lit(who + at)}), null))`);
  }
  const late = [`jatin.arora${at}`, `priya.saxena${at}`]; // never open the panel in these weeks
  const people = await rows("select lower(work_email::text) from public.people order by 1");
  const locked = [];
  for (const email of people.filter((e) => !late.includes(e))) {
    const me = await p.as(email, "select public.me()");
    if (!me.value?.role && !me.value?.person?.role) locked.push([email, me]);
  }
  is([people.length, locked], [39, []], "39 people; everybody who signs in with Google is known by the email address");
  is(await rows("select work_email from public.people where manager_id is null"), [FOUNDER], "only the Founder has no manager");
  is(await rows("select role || ' ' || count(*) from public.people where role in ('hr', 'team_lead', 'account_manager') group by role order by role::text"), ["account_manager 3", "hr 2", "team_lead 5"], "roles as the file has them: whoever the Founder loads as HR is HR");
  const guide = /select 'holidays still to come[\s\S]*?;/.exec(readFileSync(new URL("../../../../docs/12-production-setup.md", import.meta.url), "utf8"))[0];
  const check = Object.fromEntries((await rows(guide)).map((l) => l.split("|")));
  is(Object.entries(check).filter(([, n]) => n !== "0"), [["holidays still to come: this one should not be 0", "5"], ["department without a lead", "2"], ["running loaded contract without what the client signed", "2"]], "the check of docs/12: two departments without a lead and two contracts without a scope, as the files have it");

  // ---- 4. The jobs, switched on a week later ----------------------------------------------------------------------------------
  const day = (n, from = p.today) => new Date(Date.parse(`${from}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const go = day(8);
  // Everybody but two signed in on the day of the load, Employees too: the first of them wrote that day down as the opening.
  // That was too early, so the Founder enters go-live day, as docs/12 says.
  is(await db.sql("select work.panel_opened_on()"), p.today, "the first sign-in of an Employee wrote down that the panel is open");
  await db.sql(`create function pg_temp.correct() returns jsonb language plpgsql as $$
    declare v jsonb;
    begin
      update public.settings set value = '"${go}"' where key = 'panel_opened_on' returning value into v;
      return v;
    end $$; grant execute on function pg_temp.correct() to authenticated`);
  const correct = "select pg_temp.correct()";
  is(await p.value(HR, correct), null, "HR cannot correct it");
  is(await p.value(FOUNDER, correct), go, "the Founder can, in the settings");
  await db.admin(`update public.people set first_sign_in_at = case when role = 'employee' then timestamptz '${go} 09:30+05:30' else timestamptz '${p.today} 09:30+05:30' end where auth_user_id is not null`);
  is(await db.sql("select work.panel_opened_on()"), go, "and the first sign-ins that are recorded later leave it");
  const monthOf = (d, n) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 10);
  const loaded = monthOf(p.today, 0);
  const next = monthOf(loaded, 1);
  const monday = [4, 5, 6, 7, 8, 9, 10].map((n) => day(n, go)).find((d) => new Date(d).getUTCDay() === 1);
  const first = monthOf(go, 1);
  const days = [...new Set([0, 1, 2, 3].map((n) => day(n, go)).concat(monday, first, day(4, first), day(5, first)))].sort();
  is(await db.sql(`select kpi.compute_all('${p.today}') is not null`), "t", "the KPIs of the day of the load are worked out");
  // A true 0: nobody has called the two new deals yet, none is there twice, and no contract was signed this month. No request
  // for access waits (they are made in the panel), and no client has the SaaS product: every contract line is loaded.
  const NEW_WORK = ["SAL-01", "SAL-02", "SAL-06", "SAL-07", "SAL-08", "SOP-02", "SOP-03", "ADM-02", "TEC-07"];
  is((await rows("select distinct kpi_code from public.kpi_measurements where actual_value = 0 order by 1")).filter((k) => !NEW_WORK.includes(k)), [], "a KPI without data says so and is not 0");
  for (const d of days) {
    const t = (time) => `timestamptz '${d} ${time}+05:30'`;
    await db.sql(`select private.end_due_contracts(${t("00:05")}); select tasks.create_recurring('${d}'); select deliverables.open_month('${d}'); select kpi.delivery_late_ads('${d}');
      select private.monthly_reports_tick(${t("06:11")}); select setup.send_due_welcomes(${t("09:00")}); select private.open_competitor_snapshots();
      ${["08:00", "09:00", "10:00"].map((x) => `select alerts.run('daily', ${t(x)});`).join(" ")}
      ${["09:05", "15:05"].map((x) => `select alerts.run('hourly', ${t(x)});`).join(" ")}
      ${["08:15", "11:00", "12:30", "18:45"].map((x) => `select alerts.run('15m', ${t(x)}); select private.send_update_reminders(${t(x)});`).join(" ")}
      select threads.auto_resolve(); select count(*) from public.revoke_exited_sessions(); select private.run_client_reports()`);
  }
  const last = days.at(-1);
  const alerts = async (rule, what) => await rows(`select ${what} from public.alerts a left join public.people o on o.id = a.owner_id left join public.brands b on b.id = a.brand_id where a.rule_code = '${rule}' order by 1`);
  // Loaded late in a month, the days looked at reach past the 15th of the next one: the scopes are loaded and nothing is
  // delivered on them, so that this is said is right. Before the 15th it never may be.
  const pastMid = days.some((d) => +d.slice(8, 10) > 15) ? ", 'deliverables_behind'" : "";
  is(await rows("select distinct rule_code from public.alerts where rule_code not in ('daily_update_missing', 'weekly_summary_missing', 'invoice_unpaid', 'invoice_not_sent', 'client_report_not_sent', 'brand_health_red', 'deal_stuck', 'setup_incomplete', 'renewal_due', 'call_unclaimed'" + pastMid + ")"), [], "no kind of alert that has nothing to do with what was loaded");
  is(await rows(`select a.dedupe_key from public.alerts a where a.rule_code = 'daily_update_missing' and split_part(a.dedupe_key, ':', 3) < '${go}'`), [], "no daily update is asked for a day before the opening");
  const owed = (await rows(`select d::date from generate_series(date '${go}', date '${last}', interval '1 day') d where work.is_working_day(d::date) order by 1`))[0];
  is(await rows(`select lower(o.work_email::text) from public.alerts a join public.people o on o.id = a.record_id where a.rule_code = 'daily_update_missing' and o.first_sign_in_at is null and split_part(a.dedupe_key, ':', 3) = '${owed}' order by 1`), late, "on the first working day from the opening on it is, also from the two who never signed in");
  is(await rows(`select distinct lower(o.work_email::text) from public.notifications n join public.people o on o.id = n.recipient_id where n.kind = 'daily_update_reminder' and o.first_sign_in_at is null order by 1`), late, "and they are reminded too");
  is(await db.sql("select count(distinct record_id) from public.alerts where rule_code = 'daily_update_missing'") !== "0", true, "from then on it is, because nobody here writes one");
  is(await rows(`select dedupe_key from public.alerts where rule_code = 'weekly_summary_missing' and split_part(dedupe_key, ':', 3)::date - 7 < '${go}'`), [], "no weekly summary for a week in which the panel was not open from Monday on");
  is(await alerts("invoice_unpaid", "b.slug || ' ' || (select i.number from public.invoices i where i.id = a.record_id)"),
    await rows(`select b.slug || ' ' || i.number from public.invoices i join public.brands b on b.id = i.brand_id where i.number in ('INV/26-27/203', 'INV/26-27/170', 'INV/25-26/031', 'INV/26-27/221', 'INV/26-27/222', 'INV/26-27/223') and i.due_on < '${last}' order by 1`),
    "every loaded invoice that is over its day and not paid is followed up, and no paid one");
  is(await rows(`select dedupe_key from public.alerts where rule_code = 'invoice_not_sent' and dedupe_key like '%:${loaded.slice(0, 7)}'`), [], "nobody is asked for the invoices of the month of the load");
  is(await rows(`select r.period_start from public.client_reports r join public.contracts c on c.brand_id = r.brand_id where c.imported_on > r.period_start + 14`), [], "no monthly report for a month the panel knows nothing about");
  is((await alerts("brand_health_red", "b.slug")).filter((s) => !["healio-clinics", "chai-junction", "sundar-wellness", "tarang-events"].includes(s)), [], "a brand is named for its health only when the file says amber or red");

  // ---- 5. What is planned and what is asked for ---------------------------------------------------------------------------------
  await db.sql(`select deliverables.open_month('${next}'); select deliverables.open_month('${monthOf(loaded, 2)}')`);
  const planned = (month) => rows(`select b.slug || ' ' || i.deliverable || ' ' || m.planned_qty from public.monthly_deliverables m join public.sow_items i on i.id = m.sow_item_id join public.brands b on b.id = m.brand_id where m.month = '${month}' order by 1`);
  const full = await rows(`select b.slug || ' ' || i.deliverable || ' ' || i.quantity_per_month from public.sow_items i join public.sows s on s.id = i.sow_id join public.brands b on b.id = s.brand_id join public.contracts c on c.id = s.contract_id where c.status = 'active' order by 1`);
  const begins = (l) => l.startsWith("vastra-studio");
  is(await planned(loaded), full.filter((l) => !begins(l)), "the month of the load: 22 lines, none for the paused client and none for the one that starts later");
  is(await planned(monthOf(loaded, 2)), full, "the month in which that one starts: 23 lines, each with its full number");
  const end = day(-1, next);
  is(await rows(`select b.slug from deliverables.standing('${end}', '${loaded}', null) x join public.brands b on b.id = x.brand_id
      where x.month = '${loaded}' and (x.behind or x.expected_qty > x.planned_qty * ('${end}'::date - '${p.today}'::date + 1)::numeric / ('${next}'::date - '${loaded}'::date) + 0.01)`), [], "in the month of the load only the days from the load on count, and nobody is behind");
  is(await db.sql(`select count(*) from public.invoices_to_send('${loaded}') where due_by is not null`), "0", "to send in the month of the load: nothing");
  is(await db.sql(`select count(*) from public.invoices_to_send('${next}')`), "17", "to send in the next month: the 17 active contracts with a monthly fee");
  is(await rows("select distinct status::text || ' ' || (sent_on = issued_on) from public.invoices order by 1"), ["paid true", "partially_paid true", "sent true"], "a loaded invoice was sent on the day it was issued, and the payments count");

  // ---- 6. The home pages ----------------------------------------------------------------------------------------------------------
  const broken = [];
  const homes = {};
  for (const who of ["uma.founder", "devika.rane", "rohan.mehra", "kavita.iyer", "arjun.sethi", "asha.rawat", "zoya.khan", "nandini.kulkarni", "meenakshi.pillai", "pooja.shah", "farhan.ali", "deepa.nair", "nikhil.joshi", "imran.it"]) {
    const tiles = await db.sql(`select array_agg(t.tile)::text from private.home_tiles() t join public.people q on q.work_email = ${lit(who + at)} and q.role::text = any (t.roles) where t.later is null`);
    const home = await p.as(who + at, `select public.home_section(${lit(tiles)}::text[])`);
    if (home.error) broken.push([who, home.message]);
    else homes[who] = Object.fromEntries(Object.entries(home.value.tiles).map(([k, v]) => [k, Object.fromEntries(Object.entries(v.keys ?? {}).map(([a, b]) => [a, b.n]))]));
  }
  is(broken, [], "the home page of 14 people in 14 roles opens");
  is(homes["zoya.khan"]["brands-health"], { amber: 1, green: 6 }, "an Account Manager sees the health of the own clients");
  is(homes["meenakshi.pillai"]["invoices-to-send"], {}, "Finance has no invoice to send yet");
  is(homes["nandini.kulkarni"]["people-changes"], { on_leave: 1, on_notice: 1 }, "HR sees who is on leave and who leaves");
  is(homes["imran.it"]["people-setup"].not_signed_in, 2, "IT sees who has not signed in yet");
  console.log(`1..${passed}\n# ${((Date.now() - started) / 1000).toFixed(1)} s`);
} catch (e) {
  console.error(`not ok ${passed + 1} - ${e.message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
