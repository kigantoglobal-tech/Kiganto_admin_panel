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

// F21 holidays (P5 loose ends A), against local Supabase in CI: HR adds a
// holiday, moves it and takes it off the list; an employee reads the same
// list and changes nothing. The days are two years ahead, so that no due time
// of another spec, which share the database, counts them.
//
// Settings (names only), as f23-competitors-budget.spec.ts:
// NEXT_PUBLIC_SUPABASE_URL (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
// KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only),
// E2E_PSQL (optional).
//
// Fixtures of this file: two people (ids e2e87000-...) and holidays whose name
// starts with "E2E87"; only those are cleaned up.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  TEST_SIGN_IN_ON &&
  isLocalDatabase(DATABASE_URL);

const HR = {
  person: "e2e87000-0000-4000-8000-000000000001",
  email: "e2e87.hr@kigantoglobal.test",
  role: "hr",
  department: "hr",
  name: "E2E87 HR",
};
const WORKER = {
  person: "e2e87000-0000-4000-8000-000000000002",
  email: "e2e87.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  name: "E2E87 Worker",
};
const PEOPLE = [HR, WORKER];

// Two years ahead, in India.
const YEAR = String(
  Number(
    new Intl.DateTimeFormat("en", {
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }).format(new Date()),
  ) + 2,
);
const PAGE = `/people/holidays?year=${YEAR}`;

function removeData() {
  localSql(
    `delete from public.holidays where name like 'E2E87%';
     delete from public.notifications where recipient_id::text like 'e2e87000-%';
     delete from public.person_setup_steps where person_id::text like 'e2e87000-%';
     delete from public.employee_onboarding_items where person_id::text like 'e2e87000-%';`,
    {},
  );
}

function unlink(who: (typeof PEOPLE)[number]) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e87-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
}

function addPeople() {
  for (const who of PEOPLE)
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
       select :'person', :'email', :'name', :'name', :'role'::public.app_role, d.unit_id, d.id, 'active'
       from public.departments d where d.code = :'department'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      who,
    );
}

async function signIn(
  browser: Browser,
  request: APIRequestContext,
  who: (typeof PEOPLE)[number],
) {
  const signUp = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: who.email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  if (!signUp.ok())
    expect(((await signUp.json()) as { error_code?: string }).error_code).toBe(
      "user_already_exists",
    );
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    bypassCSP: true,
  });
  const page = await context.newPage();
  await page.goto("/login/test?next=%2Fpeople");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e87-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e87-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  return { context, page };
}

const holiday = (page: Page, day: string) =>
  page.locator(`[data-holiday="${YEAR}-${day}"]`).filter({ visible: true });

test.describe("F21: holidays", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  type Session = Awaited<ReturnType<typeof signIn>>;
  let hr: Session;
  let worker: Session;

  test.beforeAll(async ({ browser, request }) => {
    test.setTimeout(120_000);
    removeData();
    PEOPLE.forEach(unlink);
    addPeople();
    // So that the year is on the page, whoever else has holidays.
    localSql(
      `insert into public.holidays (day, name) values ((:'year' || '-12-13')::date, 'E2E87 Founding day')
       on conflict (day) do nothing;`,
      { year: YEAR },
    );
    hr = await signIn(browser, request, HR);
    worker = await signIn(browser, request, WORKER);
  });

  test.afterAll(async () => {
    for (const session of [hr, worker]) await session?.context.close();
    removeData();
    PEOPLE.forEach(unlink);
  });

  test("HR adds a holiday, moves it and takes it off the list", async () => {
    const { page } = hr;
    await page.goto("/people");
    await page
      .getByRole("navigation", { name: "People tabs" })
      .getByRole("link", { name: "Holidays", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Holidays" }),
    ).toBeVisible();
    await page.goto(PAGE);

    const add = page.getByRole("form", { name: "Add a holiday", exact: true });
    await add.getByLabel("Day", { exact: true }).fill(`${YEAR}-12-14`);
    await add.getByLabel("Name", { exact: true }).fill("E2E87 Picnic");
    await add.getByRole("button", { name: "Add holiday" }).click();
    await expect(add).toContainText("Added E2E87 Picnic.");
    await expect(holiday(page, "12-14")).toContainText("E2E87 Picnic");

    await holiday(page, "12-14").getByText("Change or remove").click();
    const change = page.getByRole("form", {
      name: "Change E2E87 Picnic",
      exact: true,
    });
    await change.getByLabel("Day", { exact: true }).fill(`${YEAR}-12-15`);
    await change.getByRole("button", { name: "Save", exact: true }).click();
    await expect(holiday(page, "12-15")).toContainText("E2E87 Picnic");
    await expect(holiday(page, "12-14")).toHaveCount(0);

    await page.goto(PAGE);
    await holiday(page, "12-15").getByText("Change or remove").click();
    await page
      .getByRole("button", { name: "Remove from the list: E2E87 Picnic" })
      .click();
    await expect(
      page.getByText("Removed E2E87 Picnic. It counts as a working day again."),
    ).toBeVisible();
    await expect(holiday(page, "12-15")).toHaveCount(0);
    // Marked, not deleted (G-02).
    expect(
      localSql(
        `select removed_at is not null from public.holidays where name = 'E2E87 Picnic';`,
        {},
      ),
    ).toBe("t");
  });

  test("an employee reads the list and changes nothing", async () => {
    const { page } = worker;
    await page.goto(PAGE);
    await expect(holiday(page, "12-13")).toContainText("E2E87 Founding day");
    await expect(page.getByText("Change or remove")).toHaveCount(0);
    await expect(
      page.getByRole("form", { name: "Add a holiday", exact: true }),
    ).toHaveCount(0);
  });

  test("the page passes axe and fits with a form open, at desktop and 375 px", async () => {
    const { page } = hr;
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(PAGE);
      await holiday(page, "12-13").getByText("Change or remove").click();
      await page.waitForLoadState("networkidle");
      await expectNoAxeViolations(page, `${PAGE} at ${viewport.width} px`);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `${PAGE} at ${viewport.width} px scrolls sideways`,
      ).toBeLessThanOrEqual(0);
    }
  });
});
