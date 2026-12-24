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

// P1-T22 (docs/02 F28, docs/09 §8 step 5), against local Supabase and the
// Google fixtures: no Google call is made. sheets-make and sync-sheets are
// stood in for by their database calls (public.sheets_make_done and
// public.sheets_ingest, as postgres) with the answers the edge tests use.
// 1. HR creates an Ads employee with "HR, now": step 5 shows the template's
//    11 columns and the header preview; after Create a sheet record with 11
//    columns exists and the make is asked for.
// 2. A read with one row "4,2k" in Spend: the person sees 1 red cell on Home;
//    the good row fills that day's daily update, submitted_at the run's time.
// 3. HR sees the same red cell in the progress panel, adds a column, and the
//    next run writes it (column M).
//
// Settings (names only), as f27-joiner-panel.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: an HR fixture made for this file (e2e22000-...-01) and the joiner it
// creates (a new email each run). Cleanup (afterAll): both accounts are
// unlinked and deleted; the joiner, its sheet and rows stay until the next
// `supabase db reset` (no delete on business tables, G-17). Fictional data
// only (G-13); never salary, bank, PAN or Aadhaar.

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

interface Person {
  id: string;
  email: string;
}
const HR: Person = {
  id: "e2e22000-0000-4000-8000-000000000001",
  email: "e2e22.hr@kigantoglobal.test",
};
const CHITRA = "a0000000-0000-4000-8000-000000000003"; // Digital Marketing Head (seed)
const DEMO_FOODS = "b0000000-0000-4000-8000-000000000001"; // seed brand

const RUN = Date.now().toString(36);
const JOINER = {
  email: `e2e22.ads.${RUN}@kigantoglobal.test`,
  name: `E2E22 Ads ${RUN}`,
};
const FILE_ID = `e2e22FixtureFile${RUN}`.padEnd(30, "0");
// Fictional private values (G-13).
const PRIVATE_PHONE = "+91 00000 22022";
const PRIVATE_CONTACT = "E2E22 Contact +91 00000 22023";

// ---------------------------------------------------------------- database

function makeFixtures() {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, employment_status)
     select :'id', :'email', 'E2E22 HR Fixture', 'E2E22 HR', 'hr', u.id, 'active'
     from public.business_units u where u.code = 'shared'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    { id: HR.id, email: HR.email },
  );
}

function adsDepartment(): string {
  return localSql(
    `select id from public.departments where code = 'performance_ads';`,
  );
}

function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e22-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e22-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  expect(
    localSql(`select auth_user_id from public.people where id = :'person';`, {
      person: who.id,
    }),
  ).toBe(user);
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e22-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.id, email: who.email },
  );
}

/** What sync-sheets hands the database for one read (the edge tests use the same shape). */
function rowsJson(day: string, spend3: string): string {
  const row = (n: number, id: string, spend: string, work: string) => ({
    row: n,
    id,
    cells: {
      date: day,
      brand: "Demo Foods",
      work,
      hours: "6",
      blockers: "",
      platform: "Meta",
      campaign: "Winter",
      spend,
      results: "35",
      cpr: "",
      changes: "",
    },
  });
  return JSON.stringify([
    row(
      2,
      "11111111-1111-4111-8111-111111111111",
      "4200",
      "Launched the winter campaign",
    ),
    row(
      3,
      "22222222-2222-4222-8222-222222222222",
      spend3,
      "Paused two ad sets",
    ),
  ]);
}

// ---------------------------------------------------------------- browser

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

async function signInAs(browser: Browser, who: Person): Promise<Page> {
  unlink(who);
  const context = await browser.newContext();
  const page = await context.newPage();
  await ensureTestAccount(context.request, who.email);
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  return page;
}

async function saved(page: Page) {
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible({
    timeout: 20_000,
  });
}

async function step(page: Page, name: RegExp) {
  await page
    .getByRole("navigation", { name: "Joiner sheet steps" })
    .getByRole("button", { name })
    .click();
}

function istDate(daysAhead: number): string {
  const now = new Date(Date.now() + 330 * 60_000 + daysAhead * 86_400_000);
  return now.toISOString().slice(0, 10);
}

test.describe("P1-T22 each person's Google Sheet", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  let setupId = "";
  let personId = "";
  let sheetId = "";
  let day = "";

  test.beforeAll(() => {
    makeFixtures();
  });
  test.afterAll(() => {
    unlink(HR);
    if (personId) unlink({ id: personId, email: JOINER.email });
  });

  test("HR, now: step 5 shows the 11 columns; Create makes the sheet record and asks for the make", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const page = await signInAs(browser, HR);
    await page.goto("/people");
    await page.getByRole("link", { name: "New joiner" }).click();
    const panel = page.getByRole("complementary", { name: /New joiner/ });
    await panel.getByLabel(/^Work email/).fill(JOINER.email);
    await panel.getByLabel(/^Full name/).fill(JOINER.name);
    await saved(page);
    setupId = new URL(page.url()).searchParams.get("joiner") ?? "";
    expect(setupId).toMatch(UUID);

    await step(page, /^2 Private/);
    await panel.getByLabel("Personal phone").fill(PRIVATE_PHONE);
    await panel.getByLabel("Emergency contact").fill(PRIVATE_CONTACT);
    await step(page, /^3 Job/);
    await panel.getByLabel(/^Role/).selectOption("employee");
    await panel.getByLabel(/^Department/).selectOption(adsDepartment());
    await panel.getByLabel(/^Manager/).selectOption(CHITRA);
    await panel.getByLabel("Joining date", { exact: true }).fill(istDate(5));
    await saved(page);

    // ⑤ Google Sheet: HR, now; the Ads template's 11 columns; required ones locked on.
    await step(page, /^5 Google Sheet/);
    await panel.getByRole("radio", { name: /^HR makes it/ }).check();
    const preview = panel.getByRole("figure", { name: "Header row preview" });
    await expect(preview.getByRole("columnheader")).toHaveCount(11);
    await expect(
      panel.getByRole("checkbox", { name: /^Spend/ }),
    ).toBeDisabled();
    await expect(panel.getByText(/The header row is locked/)).toBeVisible();
    await expectNoAxeViolations(page, "Joiner panel step 5");
    await saved(page);

    await step(page, /^8 Review/);
    await saved(page);
    const create = panel.getByRole("button", { name: "Create" });
    await expect(create).toBeEnabled({ timeout: 20_000 });
    await create.click();
    await expect(page.locator("[data-progress]")).toBeVisible({
      timeout: 30_000,
    });

    personId = localSql(
      `select person_id from public.joiner_setups where id = :'id' and status = 'created';`,
      { id: setupId },
    );
    expect(personId).toMatch(UUID);
    sheetId = localSql(
      `select id from public.work_sheets where person_id = :'p' and status = 'pending'
         and setup_by = 'hr' and make_requested_at is not null;`,
      { p: personId },
    );
    expect(sheetId, "a sheet record, and the make asked for").toMatch(UUID);
    expect(
      localSql(
        `select count(*) from public.work_sheet_columns where work_sheet_id = :'w' and archived_at is null;`,
        { w: sheetId },
      ),
    ).toBe("11");
    await page.context().close();
  });

  test('a read with "4,2k" in Spend: 1 good row fills the daily update, 1 red cell on Home', async ({
    browser,
  }) => {
    test.skip(sheetId === "", "needs the sheet from the first test");
    test.setTimeout(120_000);
    // The joiner started 20 days ago and works on Demo Foods (fixtures).
    localSql(
      `update public.people set employment_status = 'active', joined_on = work.local_date(now()) - 20
       where id = :'p';
       insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
       values (:'b', :'p', 'executor', work.local_date(now()) - 20) on conflict do nothing;`,
      { p: personId, b: DEMO_FOODS },
    );
    day = localSql(
      `select max(x::date)::text from generate_series(work.local_date(now()) - 10, work.local_date(now()) - 1, interval '1 day') x
       where work.daily_update_owed(x::date, :'p');`,
      { p: personId },
    );
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // sheets-make's answer (fixture), then sync-sheets' read.
    expect(
      localSql(
        `select public.sheets_make_done(:'w', :'f', 'https://docs.google.com/spreadsheets/d/' || :'f' || '/edit', 12,
           (select jsonb_agg(jsonb_build_object('id', c.id, 'sheet_col', c.col_order))
            from public.work_sheet_columns c where c.work_sheet_id = :'w'));`,
        { w: sheetId, f: FILE_ID },
      ),
    ).toBe("made");
    const out = localSql(
      `select public.sheets_ingest(:'w', :'rows'::jsonb) ->> 'invalid';`,
      { w: sheetId, rows: rowsJson(day, "4,2k") },
    );
    expect(out).toBe("1");
    expect(
      localSql(
        `select (submitted_at > now() - interval '5 minutes')::text || ' ' || (dept_fields ->> 'spend')
         from public.daily_updates where person_id = :'p' and work_date = :'d'::date;`,
        { p: personId, d: day },
      ),
    ).toBe("true 420000");

    const page = await signInAs(browser, { id: personId, email: JOINER.email });
    await page.goto("/");
    const card = page.getByRole("region", { name: "My Google Sheet" });
    await expect(card).toBeVisible();
    await expect(
      card.getByRole("link", { name: /Open my Google Sheet/ }),
    ).toBeVisible();
    await expect(card.getByText(/1 row has a red cell/)).toBeVisible();
    await expect(
      card.getByText(/Spend: Not an amount in rupees.*you typed "4,2k"/),
    ).toBeVisible();
    await expectNoAxeViolations(page, "Home with My Google Sheet");
    await page.context().close();
  });

  test("HR sees the red cell, adds a column, and the next run writes it", async ({
    browser,
  }) => {
    test.skip(
      sheetId === "" || day === "",
      "needs the read from the second test",
    );
    test.setTimeout(120_000);
    const page = await signInAs(browser, HR);
    await page.goto(`/people?joiner=${setupId}`);
    await expect(page.locator("[data-progress]")).toBeVisible({
      timeout: 30_000,
    });
    const rows = page.getByRole("table", { name: /Rows read/ });
    await expect(rows.locator("[data-cell-error]")).toHaveCount(1);
    await expect(rows.locator("[data-cell-error]")).toContainText("4,2k");

    await page.getByRole("button", { name: "Add a column" }).click();
    const form = page.getByRole("form", { name: "Add a column" });
    await form.getByLabel("Column name").fill("Leads");
    await form.getByLabel("Type").selectOption("number");
    await form.getByRole("button", { name: "Add the column" }).click();
    const columns = page.getByRole("table", { name: /Columns/ });
    await expect(columns.getByRole("row", { name: /Leads/ })).toContainText(
      "Written by the next read",
    );

    // The next run (sync-sheets): the column goes to M, and the fixed Spend reads clean.
    localSql(
      `select public.sheets_ingest(:'w', :'rows'::jsonb,
         (select jsonb_agg(jsonb_build_object('id', c.id, 'sheet_col', 13))
          from public.work_sheet_columns c where c.work_sheet_id = :'w' and c.label = 'Leads'));`,
      { w: sheetId, rows: rowsJson(day, "4200") },
    );
    expect(
      localSql(
        `select sheet_col from public.work_sheet_columns where work_sheet_id = :'w' and label = 'Leads';`,
        { w: sheetId },
      ),
    ).toBe("13");
    await page.reload();
    await expect(page.locator("[data-progress]")).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page
        .getByRole("table", { name: /Columns/ })
        .getByRole("row", { name: /Leads/ }),
    ).toContainText("M");
    await expect(
      page
        .getByRole("table", { name: /Rows read/ })
        .locator("[data-cell-error]"),
    ).toHaveCount(0);
    await page.context().close();
  });
});
