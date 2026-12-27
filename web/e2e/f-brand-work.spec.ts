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

// P1-T26 "Work on this brand" (user decision 2026-12-24, "brand lines only";
// docs/04 §3 note 5): the brand's Account Manager sees, per person and day,
// the daily update lines logged to their brand (date, task, hours) with a
// total, and "Update not submitted" for a member's missing day; never the
// rest of the update. Another Account Manager who is only a member of the
// brand gets the no-access panel; an employee on the brand does not get the
// section at all, but logs the hours in their daily update (P5 M-3), on a
// phone. Against local Supabase.
//
// Settings (names only), as f10-updates.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Fixtures of this file (ids e2e26000-...), so the seeded people and brands
// other files use are left alone: an Account Manager who manages the fixture
// brand, a second Account Manager who is an observer on it, and an employee
// of Social media who is an executor on it. Their created_at is moved 20 days
// back so the days before today are due. Identity ids start with "e2e26-".
//
// Cleanup (afterAll, local database only): the fixtures' daily updates and
// brand memberships, the test accounts and the links. Rows named in the
// append-only audit_log stay, unlinked (as f10-updates.spec.ts, G-02, G-17).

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
  role: "account_manager" | "employee";
  department: string;
  name: string;
  display: string;
}

const AM: Person = {
  person: "e2e26000-0000-4000-8000-000000000001",
  email: "e2e26.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E Brand Work AM Fixture",
  display: "E2E Brand Work AM",
};
const OTHER_AM: Person = {
  person: "e2e26000-0000-4000-8000-000000000002",
  email: "e2e26.other@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E Brand Work Other AM Fixture",
  display: "E2E Brand Work Other AM",
};
const WORKER: Person = {
  person: "e2e26000-0000-4000-8000-000000000003",
  email: "e2e26.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  name: "E2E Brand Work Worker Fixture",
  display: "E2E Brand Work Worker",
};
const PEOPLE = [AM, OTHER_AM, WORKER];

const BRAND = {
  id: "e2e26000-0000-4000-8000-0000000000b1",
  slug: "e2e26-brand-work",
  name: "E2E Brand Work Fixture",
};
// Text of the worker's update that must never reach the Account Manager.
const SECRET = "E2E26 private completed text";
const BLOCKER = "E2E26 private blocker text";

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
                                employment_status, created_at)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id,
            'active', now() - interval '20 days'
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
    },
  );
}

/** The fixture brand, managed by AM; the other AM observes it and the worker executes on it. */
function addBrand() {
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id)
     values (:'brand'::uuid, :'slug'::text, :'name'::text, 'client', 'active', :'am'::uuid)
     on conflict (id) do update set account_manager_id = excluded.account_manager_id, status = 'active';
     insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
     values (:'brand'::uuid, :'am'::uuid, 'account_manager'::public.member_role, current_date - 30),
            (:'brand'::uuid, :'other'::uuid, 'observer'::public.member_role, current_date - 30),
            (:'brand'::uuid, :'worker'::uuid, 'executor'::public.member_role, current_date - 30);`,
    {
      brand: BRAND.id,
      slug: BRAND.slug,
      name: BRAND.name,
      am: AM.person,
      other: OTHER_AM.person,
      worker: WORKER.person,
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
     values ('e2e26-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e26-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e26-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person' or record_id = :'person')
       and not exists (select 1 from public.brands where account_manager_id = :'person');`,
    { person: who.person, email: who.email },
  );
}

/** What this file leaves in business tables: the worker's updates and the brand's memberships. */
function removeData() {
  localSql(
    `delete from public.daily_update_items where daily_update_id in (select id from public.daily_updates
       where person_id in (:'am'::uuid, :'other'::uuid, :'worker'::uuid));
     delete from public.daily_updates where person_id in (:'am'::uuid, :'other'::uuid, :'worker'::uuid);
     delete from public.brand_members where brand_id = :'brand'::uuid;`,
    {
      am: AM.person,
      other: OTHER_AM.person,
      worker: WORKER.person,
      brand: BRAND.id,
    },
  );
}

/** The worker's last two working days before today (work.is_working_day, G-09). */
function days(): { logged: string; missing: string } {
  const [logged, missing] = localSql(
    `select string_agg(d::text, ' ' order by d desc) from (
       select d::date as d from generate_series(work.local_date(now()) - 1, work.local_date(now()) - 6, interval '-1 day') d
       where work.is_working_day(d::date, :'person')
       order by d desc limit 2) w;`,
    { person: WORKER.person },
  ).split(" ");
  return { logged, missing };
}

/** The worker's submitted update for `day`, with one line on the brand (2.5 h) and one with no brand (3 h). */
function addUpdate(day: string) {
  localSql(
    `with du as (
       insert into public.daily_updates (person_id, work_date, completed, blocker, no_blocker, next_step, submitted_at)
       values (:'worker'::uuid, :'day'::date, :'secret'::text, :'blocker'::text, false, 'E2E26 next',
               now() - interval '1 day')
       returning id)
     insert into public.daily_update_items (daily_update_id, brand_id, hours)
     select id, :'brand'::uuid, 2.5::numeric from du
     union all select id, null::uuid, 3::numeric from du;`,
    {
      worker: WORKER.person,
      day,
      secret: SECRET,
      blocker: BLOCKER,
      brand: BRAND.id,
    },
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Fbrands");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

test.describe("P1-T26 work on this brand", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeData();
    for (const who of PEOPLE) unlink(who);
    for (const who of PEOPLE) addFixture(who);
    // The first sign-in of an Employee is the day the panel was opened: before it no update is missing.
    localSql(
      `update public.people set first_sign_in_at = now() - interval '20 days' where id = :'person';`,
      { person: WORKER.person },
    );
    addBrand();
  });
  test.afterAll(() => {
    removeData();
    for (const who of [...PEOPLE].reverse()) unlink(who);
  });

  test("the AM sees brand lines and missing days, never the update text; others get nothing", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const { logged, missing } = days();
    expect(logged).toMatch(DAY);
    expect(missing).toMatch(DAY);
    addUpdate(logged);
    const url = `/brands/${BRAND.slug}?from=${missing}&to=${logged}`;

    // 1. The brand's Account Manager.
    const am = await newPage(browser);
    await signInAndLink(am, request, AM);
    await am.goto(url);
    const section = am.locator("section#brand-work");
    await expect(
      section.getByRole("heading", { level: 2, name: "Work on this brand" }),
    ).toBeVisible();
    await expect(section).toHaveAttribute("data-brand-work", "ok");
    const worker = section.getByRole("table", {
      name: `${WORKER.display}: lines for this brand by day`,
    });
    await expect(worker.locator("tr[data-work-line]")).toHaveCount(1);
    await expect(worker.locator("tr[data-work-line]")).toContainText("2.5 h");
    await expect(worker.locator("tr[data-work-line]")).toContainText(
      "No task linked",
    );
    const missingRow = worker.locator('tr[data-work-day="missing"]');
    await expect(missingRow).toHaveCount(1);
    await expect(missingRow).toContainText("Update not submitted");
    await expect(missingRow.locator("td").nth(1)).not.toContainText("0");
    await expect(
      section.locator(
        `[data-work-person="${WORKER.display}"] [data-work-total]`,
      ),
    ).toHaveText("2.5 h in 1 line · 1 day not submitted");
    // Never the rest of the update: no text, no line with no brand (3 h).
    await expect(am.getByText(SECRET)).toHaveCount(0);
    await expect(am.getByText(BLOCKER)).toHaveCount(0);
    await expect(section.getByText("3 h")).toHaveCount(0);
    // Who is assigned, with role and dates.
    const members = section.getByRole("table", {
      name: "People assigned to the brand, current and past",
    });
    await expect(members.getByRole("row")).toHaveCount(4);
    await expect(members).toContainText("Executor");
    await expect(
      section.getByRole("heading", { name: "No tasks on this brand yet" }),
    ).toBeVisible();

    // Keyboard: the date range is reachable and labelled.
    const form = section.getByRole("form", {
      name: "Dates for the work on this brand",
    });
    // Chromium's Tab first walks the day, month and year parts inside one
    // type="date" input, so tab until focus leaves it (at most 4 presses per
    // control) and record which control holds focus each time. The order
    // must be From, then To, then Show dates; nothing in the form may jump
    // the order with a positive tabindex. Enter on the button submits.
    await expect(
      form.locator("[tabindex]:not([tabindex='0']):not([tabindex='-1'])"),
    ).toHaveCount(0);
    const focused = () =>
      am.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return el?.getAttribute("name") ?? el?.textContent?.trim() ?? "";
      });
    async function tabUntilLeaving(name: string): Promise<string> {
      for (let i = 0; i < 4; i += 1) {
        await am.keyboard.press("Tab");
        const now = await focused();
        if (now !== name) return now;
      }
      return name;
    }
    await form.getByLabel("From").focus();
    await expect(form.getByLabel("From")).toBeFocused();
    expect(await tabUntilLeaving("from")).toBe("to");
    await expect(form.getByLabel("To")).toBeFocused();
    expect(await tabUntilLeaving("to")).toBe("Show dates");
    await expect(
      form.getByRole("button", { name: "Show dates" }),
    ).toBeFocused();
    await am.keyboard.press("Enter");
    await expect(am).toHaveURL(
      (u) =>
        u.pathname === `/brands/${BRAND.slug}` &&
        u.searchParams.get("from") === missing &&
        u.searchParams.get("to") === logged,
    );
    await expect(section).toHaveAttribute("data-brand-work", "ok");
    await expectNoAxeViolations(am, "/brands/[slug] work on this brand");

    // 2. Another Account Manager, only an observer on the brand: the brand
    //    page opens (brand member), the work section says no access.
    const other = await newPage(browser);
    await signInAndLink(other, request, OTHER_AM);
    await other.goto(url);
    await expect(
      other.getByRole("heading", { level: 1, name: BRAND.name }),
    ).toBeVisible();
    await expect(
      other.getByRole("heading", {
        name: "You do not have access to the work on this brand",
      }),
    ).toBeVisible();
    await expect(other.locator("tr[data-work-line]")).toHaveCount(0);
    await expect(other.getByText(SECRET)).toHaveCount(0);
    await expectNoAxeViolations(other, "/brands/[slug] work no access");

    // 3. The employee on the brand: no section at all.
    const emp = await newPage(browser);
    await signInAndLink(emp, request, WORKER);
    await emp.goto(url);
    await expect(
      emp.getByRole("heading", { level: 1, name: BRAND.name }),
    ).toBeVisible();
    await expect(
      emp.getByRole("heading", { name: "Work on this brand" }),
    ).toHaveCount(0);

    // 4. On a phone they write today's update with hours for the brand, in
    //    one save; an older copy of the form does not overwrite it.
    await emp.setViewportSize({ width: 375, height: 800 });
    await emp.goto("/updates?view=mine");
    const old = await emp.context().newPage();
    await old.goto("/updates?view=mine");
    const oldForm = old.getByRole("form", { name: "My daily update" });
    await oldForm.getByLabel("In progress", { exact: true }).fill("Older tab");

    const update = emp.getByRole("form", { name: "My daily update" });
    await update.getByRole("button", { name: "Add a line" }).click();
    await update
      .getByLabel("Task or client of line 1")
      .selectOption({ label: BRAND.name });
    await update.getByLabel("Hours of line 1").fill("25");
    await update.getByLabel("Completed (required to submit)").fill(SECRET);
    await update.getByLabel("No blocker").check();
    await update.getByLabel("Tomorrow (required to submit)").fill("E2E26 next");
    await update.getByRole("button", { name: "Submit update" }).click();
    await expect(
      update.getByText(/^Give the hours as a number above 0/),
    ).toBeVisible();
    await expect(
      update.getByLabel("Completed (required to submit)"),
    ).toHaveValue(SECRET);
    await update.getByLabel("Hours of line 1").fill("1.5");
    await update.getByRole("button", { name: "Submit update" }).click();
    await expect(update.getByRole("status")).toHaveText("Update submitted.");
    expect(
      await emp.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await emp.reload();
    await expect(update.getByLabel("Hours of line 1")).toHaveValue("1.5");
    await expectNoAxeViolations(emp, "/updates mine with a time line");

    await oldForm.getByRole("button", { name: "Keep as draft" }).click();
    await expect(oldForm.getByRole("alert")).toContainText("Nothing was saved");
    await expect(
      oldForm.getByLabel("In progress", { exact: true }),
    ).toHaveValue("Older tab");

    // The Account Manager sees that line, and nothing else of the update.
    const today = localSql(`select work.local_date(now())::text;`);
    await am.goto(`/brands/${BRAND.slug}?from=${today}&to=${today}`);
    const line = worker.locator("tr[data-work-line]");
    await expect(line).toHaveCount(1);
    await expect(line).toContainText("1.5 h");
    await expect(am.getByText(SECRET)).toHaveCount(0);
  });
});
