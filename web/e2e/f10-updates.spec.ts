import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// F10 daily updates (P1-T15): an employee submits today's update and a late
// one for an earlier working day; the Team Lead's team view shows submitted,
// late and "Update not submitted" per working day; HR's view shows the status
// only, never the content (docs/04 §6), against local Supabase.
//
// Settings (names only), as f08-tasks.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: three fixtures of this file (ids e2e15000-...), so the seeded
// people other files sign in as are left alone:
// - a Team Lead of Social media (home department in scope);
// - an employee of Social media who reports to that Team Lead;
// - an HR person in the HR department.
// Their created_at is moved 20 days back so the days before today are due
// (the board treats days before a person existed as not due). Identity ids
// start with "e2e15-".
//
// Cleanup (afterAll, local database only): the fixtures' daily updates, the
// test accounts and the links. Fixtures that wrote anything named in the
// append-only audit_log stay, unlinked (as f08-tasks.spec.ts does, G-02, G-17).

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  TEST_SIGN_IN_ON &&
  isLocalDatabase(DATABASE_URL);

interface Person {
  person: string;
  email: string;
  role: "team_lead" | "employee" | "hr";
  department: string;
  name: string;
  display: string;
}

const LEAD: Person = {
  person: "e2e15000-0000-4000-8000-000000000001",
  email: "e2e15.lead@kigantoglobal.test",
  role: "team_lead",
  department: "social_media",
  name: "E2E Updates Lead Fixture",
  display: "E2E Updates Lead",
};
const WORKER: Person = {
  person: "e2e15000-0000-4000-8000-000000000002",
  email: "e2e15.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  name: "E2E Updates Worker Fixture",
  display: "E2E Updates Worker",
};
const HR: Person = {
  person: "e2e15000-0000-4000-8000-000000000003",
  email: "e2e15.hr@kigantoglobal.test",
  role: "hr",
  department: "hr",
  name: "E2E Updates HR Fixture",
  display: "E2E Updates HR",
};
const PEOPLE = [LEAD, WORKER, HR];

const TODAY_TEXT = "E2E15 finished the caption set for the March calendar";
const LATE_TEXT = "E2E15 caught up on the reel edits from the earlier day";

async function ensureTestAccount(request: APIRequestContext, email: string) {
  const response = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  if (response.ok()) return;
  const body = (await response.json()) as { error_code?: string };
  expect(body.error_code, `sign-up of ${email}`).toBe("user_already_exists");
}

function addFixture(who: Person) {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                                manager_id, employment_status, created_at)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id,
            case when :'role' = 'employee' then :'lead'::uuid end, 'active', now() - interval '20 days'
     from public.departments d where d.code = :'department'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null,
                                    created_at = now() - interval '20 days';`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      department: who.department,
      lead: LEAD.person,
    },
  );
}

function authUser(who: Person): string {
  return localSql(`select id from auth.users where lower(email) = :'email';`, {
    email: who.email,
  });
}

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(who: Person) {
  const user = authUser(who);
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e15-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e15-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  expect(
    localSql(`select auth_user_id from public.people where id = :'person';`, {
      person: who.person,
    }),
  ).toBe(user);
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     update public.people set manager_id = null
       where manager_id = :'person' and id::text like 'e2e15000-%';
     delete from auth.identities where provider_id like 'e2e15-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');`,
    { person: who.person, email: who.email },
  );
}

/** What this file leaves in business tables: the fixtures' daily updates and their remarks. */
function removeUpdateData() {
  localSql(
    `delete from public.daily_updates where person_id in (:'lead', :'worker', :'hr');`,
    { lead: LEAD.person, worker: WORKER.person, hr: HR.person },
  );
}

/**
 * Runs SQL as the signed-in person (role authenticated, their JWT subject),
 * the way PostgREST does, so RLS and the grants apply. Returns the error
 * text, or "" when the statement went through.
 */
function asPerson(who: Person, sql: string): string {
  try {
    localSql(
      `begin;
       set local role authenticated;
       select set_config('request.jwt.claims',
                         json_build_object('sub', :'user', 'role', 'authenticated')::text, true);
       ${sql};
       commit;`,
      { user: authUser(who) },
    );
    return "";
  } catch (error) {
    return (error as { stderr?: string }).stderr ?? String(error);
  }
}

/** Today in IST, and the last two working days before it for the worker (work.is_working_day, G-09). */
function days(): { today: string; late: string; missing: string } {
  const today = localSql(`select work.local_date(now())::text;`);
  const [late, missing] = localSql(
    `select string_agg(d::text, ' ' order by d desc) from (
       select d::date as d from generate_series(work.local_date(now()) - 1, work.local_date(now()) - 6, interval '-1 day') d
       where work.is_working_day(d::date, :'person')
       order by d desc limit 2) w;`,
    { person: WORKER.person },
  ).split(" ");
  return { today, late, missing };
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Fupdates");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  await page.goto("/updates");
  await expect(
    page.getByRole("heading", { level: 1, name: "Daily update", exact: true }),
  ).toBeVisible();
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

async function submitUpdate(page: Page, text: string) {
  const form = page.getByRole("form", { name: "My daily update" });
  await form.getByLabel("Completed (required to submit)").fill(text);
  await form.getByLabel("No blocker").check();
  await form
    .getByLabel("Tomorrow (required to submit)")
    .fill("Start the April calendar draft.");
  await form.getByRole("button", { name: "Submit update" }).click();
  await expect(form.getByRole("status")).toHaveText("Update submitted.");
}

test.describe("F10 daily updates", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeUpdateData();
    for (const who of PEOPLE) unlink(who);
    for (const who of PEOPLE) addFixture(who);
  });
  test.afterAll(() => {
    removeUpdateData();
    for (const who of [...PEOPLE].reverse()) unlink(who);
  });

  test("submit today and late; the team view shows submitted, late and missing; HR sees status only", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { today, late, missing } = days();
    expect(today).toMatch(DAY);
    expect(late).toMatch(DAY);
    expect(missing).toMatch(DAY);

    const worker = await newPage(browser);
    const lead = await newPage(browser);
    const hr = await newPage(browser);
    await signInAndLink(worker, request, WORKER);

    // 1. The employee submits today's update (docs/02 F10). The database
    //    writes submitted_at and is_late against the cut-off (G-09).
    await expect(
      worker.getByRole("heading", { level: 2, name: "Today" }),
    ).toBeVisible();
    await expectNoAxeViolations(worker, "/updates mine");
    // On a phone, the connection drops first: the banner says so, the text
    // stays, and the same form saves once the connection is back (P5, S-1).
    await worker.setViewportSize({ width: 375, height: 800 });
    const form = worker.getByRole("form", { name: "My daily update" });
    const completed = form.getByLabel("Completed (required to submit)");
    await completed.fill(TODAY_TEXT);
    await form.getByLabel("No blocker").check();
    await form.getByLabel("Tomorrow (required to submit)").fill("April draft.");
    await worker.context().setOffline(true);
    const banner = worker.locator("[data-connection]");
    await expect(banner).toContainText("You are offline.");
    // A click checks that nothing lies over the button.
    await form.getByRole("button", { name: "Submit update" }).click();
    await expect(form.getByRole("alert")).toContainText(
      "Nothing you typed is lost.",
    );
    await expect(completed).toHaveValue(TODAY_TEXT);
    await expect(form.getByLabel("No blocker")).toBeChecked();
    await expect(form.getByLabel("Tomorrow (required to submit)")).toHaveValue(
      "April draft.",
    );
    // The banner stands between the top bar and the page.
    const bar = await worker.getByRole("banner").boundingBox();
    const line = await banner.boundingBox();
    expect(line!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height - 1);
    expect(line!.width).toBeLessThanOrEqual(375);
    await expectNoAxeViolations(worker, "/updates offline at 375 px");
    await worker.context().setOffline(false);
    await expect(banner).toBeEmpty();
    await worker.setViewportSize({ width: 1280, height: 900 });
    await submitUpdate(worker, TODAY_TEXT);
    // One update with two times, from the settings (Q-11), and the green word once it is in.
    await worker.reload();
    await expect(worker.getByText("Submitted today.")).toBeVisible();
    await expect(
      worker.getByText(/The reminder comes at .+; the update is due by /),
    ).toBeVisible();
    await expect(
      worker.getByRole("region", { name: "Your open tasks" }),
    ).toBeVisible();
    expect(
      localSql(
        `select (submitted_at is not null)::text || ' ' ||
                (is_late = (submitted_at > work.daily_update_due(work_date)
                            and work.daily_update_owed(work_date, person_id)))::text
         from public.daily_updates where person_id = :'person' and work_date = :'day';`,
        { person: WORKER.person, day: today },
      ),
    ).toBe("true true");

    // 2. A late update for an earlier working day: the database marks it late.
    await worker.goto(`/updates?view=mine&date=${late}`);
    await submitUpdate(worker, LATE_TEXT);
    await worker.reload();
    await expect(worker.locator("[data-my-status]")).toHaveAttribute(
      "data-my-status",
      "late",
    );
    expect(
      localSql(
        `select is_late::text from public.daily_updates where person_id = :'person' and work_date = :'day';`,
        { person: WORKER.person, day: late },
      ),
    ).toBe("true");
    // The author cannot submit for a future day (a draft for one is allowed).
    expect(
      asPerson(
        WORKER,
        `insert into public.daily_updates (person_id, work_date, submitted_at) values ('${WORKER.person}', work.local_date(now()) + 1, now())`,
      ),
    ).toContain("submitted for today or an earlier day");

    // 3. The Team Lead's team view: submitted (or late after the cut-off)
    //    today, late on the earlier day, "Update not submitted" on the day
    //    before it.
    await signInAndLink(lead, request, LEAD);
    const fresh = lead.getByRole("region", { name: "Team freshness" });
    await expect(
      fresh.getByRole("listitem").filter({ hasText: WORKER.display }),
    ).toContainText(/^E2E Updates WorkerSubmitted/);
    await lead.goto("/updates?view=team");
    await expect(
      lead.getByRole("heading", { level: 2, name: "Team updates" }),
    ).toBeVisible();
    const row = lead.locator(`tr[data-person="${WORKER.person}"]`);
    await expect(row).toContainText(WORKER.display);
    await expect(row.locator(`td[data-day="${today}"]`)).toHaveAttribute(
      "data-status",
      /^(submitted|late)$/,
    );
    await expect(row.locator(`td[data-day="${late}"]`)).toHaveAttribute(
      "data-status",
      "late",
    );
    const missingCell = row.locator(`td[data-day="${missing}"]`);
    await expect(missingCell).toHaveAttribute("data-status", "missing");
    await expect(missingCell).toContainText("Update not submitted");
    await expect(missingCell).not.toContainText("0");
    await expectNoAxeViolations(lead, "/updates team");

    // The Team Lead opens the late update: its content and its own remark.
    await row
      .locator(`td[data-day="${late}"]`)
      .getByRole("link", { name: /^Open the update:/ })
      .click();
    await expect(lead.getByText(LATE_TEXT)).toBeVisible();
    await expect(
      lead.locator("section[data-remark-anchor]").getByRole("button", {
        name: /^Remarks on E2E Updates Worker · daily update/,
      }),
    ).toBeVisible();

    // 4. HR's view: the status of every person, never the content.
    await signInAndLink(hr, request, HR);
    await hr.goto("/updates?view=status");
    await expect(
      hr.getByRole("heading", { level: 2, name: "Submitted or missing" }),
    ).toBeVisible();
    const hrRow = hr.locator(`tr[data-person="${WORKER.person}"]`);
    await expect(hrRow.locator(`td[data-day="${late}"]`)).toHaveAttribute(
      "data-status",
      "late",
    );
    await expect(hrRow.locator(`td[data-day="${missing}"]`)).toContainText(
      "Update not submitted",
    );
    await expect(hrRow.getByRole("link")).toHaveCount(0);
    await expect(hrRow.getByRole("button")).toHaveCount(0);
    await expect(hr.getByText(LATE_TEXT)).toHaveCount(0);
    await expectNoAxeViolations(hr, "/updates status");

    // Opening the update directly gives HR no content either.
    const lateId = localSql(
      `select id from public.daily_updates where person_id = :'person' and work_date = :'day';`,
      { person: WORKER.person, day: late },
    );
    expect(lateId).toMatch(UUID);
    await hr.goto(`/updates?update=${lateId}`);
    await expect(
      hr.getByRole("heading", { name: "This update is not available" }),
    ).toBeVisible();
    await expect(hr.getByText(LATE_TEXT)).toHaveCount(0);
    // And in the database: no content column for HR (docs/04 §6).
    expect(
      asPerson(HR, `select completed from public.daily_updates limit 1`),
    ).toContain("permission denied");
    expect(
      localSql(
        `begin; set local role authenticated;
         select set_config('request.jwt.claims', json_build_object('sub', :'user', 'role', 'authenticated')::text, true);
         select count(*) filter (where completed is not null)::text || ' ' || count(*)::text
         from public.daily_updates_public where person_id = :'person';
         commit;`,
        { user: authUser(HR), person: WORKER.person },
      )
        .split("\n")
        .find((line) => /^\d+ \d+$/.test(line)),
    ).toBe("0 2");
  });
});
