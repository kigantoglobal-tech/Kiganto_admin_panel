// The panel around the import function, without a server: who is signed in, the function's own handler with the database
// behind it (as index.ts wires it), and the files of this folder with their dates moved to the present month.
import { readFileSync } from "node:fs";
import { handle } from "../../../functions/import/handler.ts";
import { lit } from "./session.mjs";

/** The month the files were written for. */
const WRITTEN = [2026, 12];

const COLUMNS = "id, sheet, file_name, status, rows_total, rows_ok, rows_error, errors, applied_at, created_at, created_by";

/** "2026-11-30" so many months later, on the last day of the month when it has fewer days. */
export function moved(iso, months) {
  const [y, m, d] = iso.split("-").map(Number);
  const at = y * 12 + (m - 1) + months;
  const last = new Date(Date.UTC(Math.floor(at / 12), (at % 12) + 1, 0)).getUTCDate();
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

export async function panel(db) {
  const today = await db.sql("select work.local_date(now())");
  const months = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - WRITTEN[0] * 12 - WRITTEN[1];

  /** A file as the browser reads it (bytes that are no UTF-8 become U+FFFD), its dates moved to this month. */
  const file = (name) =>
    new TextDecoder("utf-8", { ignoreBOM: true })
      .decode(readFileSync(new URL(name, import.meta.url)))
      .replace(/\b20\d\d-\d\d-\d\d\b/g, (d) => (/-02-30/.test(d) ? d : moved(d, months)));

  /** Signs in with Google for the first time, the way Supabase Auth does it: the hook, the account, the identity, the session. */
  async function signIn(email) {
    const user = lit(JSON.stringify({ user: { email, app_metadata: { provider: "google" }, user_metadata: { email_verified: true } } }));
    const answer = await db.json(`select auth_hooks.before_user_created(${user}::jsonb)`);
    if (answer.error) return null;
    return await db.sql(`with u as (
        insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), ${lit(email)}, '{"provider":"google","providers":["google"]}') returning id
      ), i as (
        insert into auth.identities (provider_id, user_id, provider, identity_data)
        select 'g-' || id, id, 'google', jsonb_build_object('sub', 'g-' || id, 'email', ${lit(email)}, 'email_verified', true) from u returning user_id
      ) select user_id from i;
      insert into auth.sessions (id, user_id) select gen_random_uuid(), id from auth.users where email = ${lit(email)};
      select auth_user_id from public.people where lower(work_email::text) = lower(${lit(email)})`).then((t) => t.split("\n").pop());
  }

  const accounts = new Map();
  /** Runs one statement as that person (work email), as the Data API does. An error comes back as {error}. */
  async function as(email, sql) {
    if (!accounts.has(email)) {
      const id = await db.sql(`select auth_user_id from public.people where lower(work_email::text) = lower(${lit(email)})`);
      accounts.set(email, id || (await signIn(email)));
    }
    const claims = lit(JSON.stringify({ sub: accounts.get(email), role: "authenticated" }));
    await db.sql(`select set_config('golive.sql', ${lit(sql)}, true), set_config('request.jwt.claims', ${claims}, true)`);
    return await db.json(`set local role authenticated; select pg_temp.golive_run(); reset role; select set_config('request.jwt.claims', '', true)`);
  }

  await db.sql(`create or replace function pg_temp.golive_run() returns jsonb language plpgsql as $$
    declare v jsonb;
    begin
      begin
        execute format('select to_jsonb(q.v) from (%s) q(v)', current_setting('golive.sql')) into v;
        return jsonb_build_object('value', v);
      exception when others then
        return jsonb_build_object('error', sqlstate, 'message', sqlerrm);
      end;
    end $$; grant execute on function pg_temp.golive_run() to authenticated`);

  const value = async (email, sql) => {
    const r = await as(email, sql);
    if (r.error) throw new Error(`${email}: ${r.error} ${r.message} (${sql.slice(0, 200)})`);
    return r.value;
  };
  const row = (id) => `select to_jsonb(i) from (select ${COLUMNS} from public.imports where id = ${lit(id)}) i`;

  const deps = {
    personOf: (who) => value(who.slice(7), "select public.current_person_id()"),
    roleOf: (who) => value(who.slice(7), "select public.my_role()"),
    startImport: (who, sheet, name) => value(who.slice(7), `select public.import_start(${lit(sheet)}, ${lit(name)})`),
    readImport: (who, id) => value(who.slice(7), row(id)),
    runRows: async (who, id, headers, rows, apply) => {
      const h = `array(select jsonb_array_elements_text(${lit(JSON.stringify(headers))}::jsonb))`;
      const r = await as(who.slice(7), `select public.import_rows(${lit(id)}, ${h}, ${lit(JSON.stringify(rows))}::jsonb, ${apply})`);
      return r.error ? { kind: "db_error", code: r.error } : { kind: "result", result: r.value };
    },
    record: (id, f) =>
      db.sql(`update public.imports set status = ${lit(f.status)}, rows_total = ${f.rows_total}, rows_ok = ${f.rows_ok}, rows_error = ${f.rows_error},
              errors = ${lit(JSON.stringify(f.errors))}::jsonb where id = ${lit(id)} and status = 'validating' and rows_total is null`).then(() => db.json(row(id))),
    settle: () => Promise.reject(new Error("not used")),
    log: () => {},
  };

  async function send(route, email, body) {
    const req = new Request(`http://localhost/import/${route}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${email}` },
      body: JSON.stringify(body),
    });
    const res = await handle(req, deps);
    return { http: res.status, ...(await res.json()) };
  }

  /** Check file, and Apply when the check passed. {status, ok, problems: ["3 joined_on must be ..."]} */
  async function load(email, sheet, name) {
    const csv = file(name);
    // The limit of 12 uploads in 10 minutes is a person's; here a day of loading takes seconds.
    await db.admin("update public.imports set created_at = created_at - interval '1 hour'");
    let r = await send("validate", email, { sheet, file_name: name.split("/").pop(), csv });
    if (!r.import) return { status: `${r.http} ${r.error}`, ok: 0, total: 0, problems: [r.message] };
    const said = (p) => `${p.row ?? "-"} ${p.column ?? "-"} ${p.message}`;
    const notes = r.import.errors;
    if (r.import.status === "ready") r = await send("apply", email, { import_id: r.import.id, csv });
    if (!r.import) return { status: `${r.http} ${r.error}`, ok: 0, total: 0, problems: [r.message] };
    return { status: r.import.status, ok: r.import.rows_ok, total: r.import.rows_total, problems: (r.import.errors.length ? r.import.errors : notes).map(said) };
  }

  return { today, months, file, signIn, as, value, load };
}
