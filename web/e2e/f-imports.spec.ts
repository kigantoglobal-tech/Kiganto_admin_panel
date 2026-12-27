import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// Imports (P1-T18): /admin/imports against local Supabase and the real
// `import` edge function.
//
// Settings (names only), as shell.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local
// only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
// The app calls the function at NEXT_PUBLIC_SUPABASE_URL/functions/v1/import
// (supabase start serves supabase/functions), or, on a machine where the
// stack serves another worktree's functions, at KIGANTO_IMPORT_FUNCTION_URL
// (local only; read by the app server, not by this file).
// E2E_IMPORTS_SCREENSHOTS=<folder> also saves screenshots.
//
// People:
// - HR is the seeded Kavya (the only HR person). F1 only types her address
//   with a wrong password, so linking her here does not disturb it.
// - Finance and an employee are fixtures of this file (ids e2e18000-...),
//   so the seeded Meera and the others that shell.spec.ts links are left
//   alone when the files run in parallel. They only read, so they write no
//   audit row as actor and can be removed.
// Every account signs in BEFORE it is linked (no sign_in audit row), as in
// shell.spec.ts. Identity ids start with "e2e18-".
//
// Cleanup (afterAll, local database only): the imports Kavya made, the
// people rows the applied file wrote (e2e18.*@kigantoglobal.test), the
// fixtures, the test accounts, and Kavya's link. Kavya's own audit rows
// (imports insert and update, people insert) stay: audit_log is append-only.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const SCREENSHOTS = process.env.E2E_IMPORTS_SCREENSHOTS ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  /** A fixture this file creates and removes (not a seeded person). */
  fixture?: { role: "finance" | "employee"; name: string };
}

const HR: Person = {
  person: "a0000000-0000-4000-8000-000000000011",
  email: "kavya.test@kigantoglobal.test",
};
const FINANCE: Person = {
  person: "e2e18000-0000-4000-8000-000000000001",
  email: "e2e18.finance@kigantoglobal.test",
  fixture: { role: "finance", name: "E2E Finance Fixture" },
};
const EMPLOYEE: Person = {
  person: "e2e18000-0000-4000-8000-000000000002",
  email: "e2e18.employee@kigantoglobal.test",
  fixture: { role: "employee", name: "E2E Employee Fixture" },
};

const HEADER =
  "work_email,full_name,display_name,role,unit_code,department_code,manager_work_email,designation,employee_code,probation_ends_on,employment_status,employment_type,joined_on,exit_on,work_phone,location,daily_update_required,capacity_points_per_week,working_days";
/** A fictional employee under Isha (team lead, social media): within HR's rights (H-1). */
function personRow(n: string, name: string, code: string, joined: string) {
  return `e2e18.${n}@kigantoglobal.test,${name},${name.split(" ")[0]} D.,employee,agency,social_media,isha.test@kigantoglobal.test,Social media executive,${code},2027-06-01,onboarding,full_time,${joined},,,Head office,true,20,1;2;3;4;5;6`;
}
/** people.csv with one bad row: row 3 has joined_on as DD-MM-YYYY. */
const BAD_CSV = `${HEADER}\r\n${personRow("one", "Neha Demo", "KG-E1801", "2026-12-01")}\r\n${personRow("two", "Ravi Demo", "KG-E1802", "01-12-2026")}\r\n`;
const FIXED_CSV = BAD_CSV.replace("01-12-2026", "2026-12-01");
const CANCEL_CSV = `${HEADER}\r\n${personRow("three", "Sara Demo", "KG-E1803", "2026-12-01")}\r\n`;
/** The same rows with one value changed: not the file that was checked (409 file_changed). */
const CHANGED_CSV = CANCEL_CSV.replace("Sara Demo", "Sara Demos");
/** people_private.csv for the two people HR just applied. Fictional contacts only (G-07, G-13). */
const PRIVATE_CSV = [
  "person_work_email,personal_email,personal_phone,date_of_birth,emergency_contact,documents_complete",
  "e2e18.one@kigantoglobal.test,neha.home@kigantoglobal.test,+91 90000 18001,1996-04-02,Parent (+91 90000 18101),true",
  "e2e18.two@kigantoglobal.test,ravi.home@kigantoglobal.test,+91 90000 18002,1995-09-14,Sibling (+91 90000 18102),false",
  "",
].join("\r\n");
/** people_costs.csv: fictional round amounts in rupees (stored as paise). */
const COSTS_HEADER = "person_work_email,monthly_cost_inr,effective_from";
const HR_COSTS_CSV = `${COSTS_HEADER}\r\ne2e18.one@kigantoglobal.test,85000,2026-12-01\r\n`;
const FINANCE_COSTS_CSV = `${COSTS_HEADER}\r\ne2e18.employee@kigantoglobal.test,90000.50,2026-12-01\r\n`;

function csvFile(name: string, text: string) {
  return { name, mimeType: "text/csv", buffer: Buffer.from(text, "utf8") };
}

function e2ePeople(): string {
  return localSql(
    `select count(*) from public.people where work_email::text like 'e2e18.%' and work_email::text not in (:'f', :'e');`,
    { f: FINANCE.email, e: EMPLOYEE.email },
  );
}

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
  if (!who.fixture) return;
  localSql(
    `insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
     select :'person', :'email', :'name', :'role'::public.app_role, u.id, 'active'
     from public.business_units u where u.code = 'shared'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.fixture.name,
      role: who.fixture.role,
    },
  );
}

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e18-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e18-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e18-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
  if (who.fixture) {
    // A fixture that has acted (Finance applying people_costs) is named as
    // actor in the append-only audit_log, so it stays, unlinked (G-02, G-17).
    localSql(
      `delete from public.people_costs where person_id = :'person';
       delete from public.people where id = :'person'
         and not exists (select 1 from public.audit_log where actor_id = :'person');`,
      { person: who.person },
    );
  }
}

/** What this file leaves behind in business tables: the imports and the applied rows. */
function removeImportData() {
  localSql(
    `delete from public.imports where created_by in (:'hr', :'f');
     delete from public.people_costs where person_id in (
       select id from public.people where work_email::text like 'e2e18.%');
     delete from public.people_private where person_id in (
       select id from public.people where work_email::text like 'e2e18.%');
     -- P1-T20: onboarding people get get-started steps, a joiner checklist and a welcome.
     delete from public.person_setup_steps where person_id in (
       select id from public.people where work_email::text like 'e2e18.%' and id not in (:'f', :'e'));
     delete from public.employee_onboarding_items where person_id in (
       select id from public.people where work_email::text like 'e2e18.%' and id not in (:'f', :'e'));
     delete from public.notifications where recipient_id in (
       select id from public.people where work_email::text like 'e2e18.%' and id not in (:'f', :'e'));
     delete from public.people where work_email::text like 'e2e18.%'
       and id not in (:'f', :'e');`,
    { hr: HR.person, f: FINANCE.person, e: EMPLOYEE.person },
  );
}

/** Checks a file of the chosen sheet and applies it; expects every row to pass. */
async function checkAndApply(
  page: Page,
  sheetName: string,
  fileName: string,
  text: string,
  rows: number,
) {
  await page
    .getByLabel("Sheet")
    .filter({ visible: true })
    .selectOption(sheetName);
  await page
    .getByLabel("CSV file")
    .filter({ visible: true })
    .setInputFiles(csvFile(fileName, text));
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(
    page.getByRole("heading", {
      name: `${fileName}: every row passed the check`,
    }),
  ).toBeVisible({ timeout: 60_000 });
  const label = rows === 1 ? "Apply 1 row" : `Apply ${rows} rows`;
  await page.getByRole("button", { name: label }).click();
  await expect(
    page.getByRole("heading", {
      name: `${fileName}: ${rows === 1 ? "1 row" : `${rows} rows`} written`,
    }),
  ).toBeVisible({ timeout: 60_000 });
}

async function openImportsAs(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  unlink(who); // a run that stopped half-way leaves nothing behind
  addFixture(who);
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Fadmin%2Fimports");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  await page.goto("/admin/imports");
  await expect(
    page.getByRole("heading", { level: 1, name: "Imports" }),
  ).toBeVisible();
}

async function screenshot(page: Page, name: string) {
  if (SCREENSHOTS === "") return;
  mkdirSync(SCREENSHOTS, { recursive: true });
  await page.screenshot({
    path: join(SCREENSHOTS, `${name}.png`),
    fullPage: true,
  });
}

/** The history's table row for the newest import of this file name (desktop view). */
function historyRow(page: Page, fileName: string) {
  return page
    .getByRole("table", { name: "Imports, newest first" })
    .locator("tbody tr[data-import-id]")
    .filter({ hasText: fileName })
    .first();
}

test.describe("imports", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => removeImportData());
  test.afterAll(() => {
    removeImportData();
    for (const who of [HR, FINANCE, EMPLOYEE]) unlink(who);
  });

  test("HR: a people.csv with 1 bad row shows the row and column and writes nothing; the fixed file applies; history and cancel", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await openImportsAs(page, request, HR);

    // HR may load holidays, people, people_private and people_costs (round 2,
    // may_upload mirroring RLS). Never a finance sheet.
    const sheet = page.getByLabel("Sheet").filter({ visible: true });
    await expect(sheet.locator("option")).toHaveText([
      "Holidays (holidays.csv)",
      "People (people.csv)",
      "People private (people_private.csv)",
      "People costs (people_costs.csv)",
    ]);
    await sheet.selectOption("people");
    const template = page.getByRole("link", {
      name: "Download the people.csv template",
    });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      template.click(),
    ]);
    expect(download.suggestedFilename()).toBe("people.csv");

    // 1. One bad row: its row and column, and nothing written.
    await page
      .getByLabel("CSV file")
      .filter({ visible: true })
      .setInputFiles(csvFile("people_bad.csv", BAD_CSV));
    await page.getByRole("button", { name: "Check file" }).click();
    await expect(
      page.getByRole("heading", {
        name: "people_bad.csv: nothing was written",
      }),
    ).toBeVisible({ timeout: 60_000 });
    await expect(
      page.getByText("2 rows checked: 1 passed, 1 with problems."),
    ).toBeVisible();
    const problems = page
      .getByRole("table", { name: "Problems in people_bad.csv" })
      .first();
    await expect(problems.locator("tbody tr")).toHaveCount(1);
    await expect(problems.locator("tbody tr td")).toHaveText([
      "3",
      "joined_on",
      "must be a date as YYYY-MM-DD, the year first, e.g. 2026-12-31",
    ]);
    await expect(page.getByRole("button", { name: /^Apply/ })).toHaveCount(0);
    expect(e2ePeople()).toBe("0");
    await screenshot(page, "1-hr-bad-row");

    // 2. The fixed file passes; nothing is written until Apply; then 2 rows.
    await page
      .getByLabel("CSV file")
      .filter({ visible: true })
      .setInputFiles(csvFile("people_fixed.csv", FIXED_CSV));
    await page.getByRole("button", { name: "Check file" }).click();
    await expect(
      page.getByRole("heading", {
        name: "people_fixed.csv: every row passed the check",
      }),
    ).toBeVisible({ timeout: 60_000 });
    expect(e2ePeople()).toBe("0");
    await screenshot(page, "2-hr-ready");
    await page.getByRole("button", { name: "Apply 2 rows" }).click();
    await expect(
      page.getByRole("heading", { name: "people_fixed.csv: 2 rows written" }),
    ).toBeVisible({ timeout: 60_000 });
    expect(e2ePeople()).toBe("2");
    expect(
      localSql(
        `select string_agg(p.role::text || ' ' || m.work_email::text || ' ' || coalesce(p.created_by::text, '-'), ',' order by p.work_email)
         from public.people p join public.people m on m.id = p.manager_id
         where p.work_email::text in ('e2e18.one@kigantoglobal.test', 'e2e18.two@kigantoglobal.test');`,
      ),
    ).toBe(
      `employee isha.test@kigantoglobal.test ${HR.person},employee isha.test@kigantoglobal.test ${HR.person}`,
    );
    const imports = localSql(
      `select string_agg(file_name || ':' || status || ':' || coalesce(rows_ok::text, '-') || ':' || (applied_at is not null)::text, ',' order by created_at)
       from public.imports where created_by = :'hr';`,
      { hr: HR.person },
    );
    expect(imports).toBe(
      "people_bad.csv:failed:1:false,people_fixed.csv:applied:2:true",
    );

    // 3. History: status, counts, applied_at.
    const applied = historyRow(page, "people_fixed.csv");
    await expect(applied).toContainText("Applied");
    await expect(applied).toContainText("2 rows · 2 passed · 0 with problems");
    await expect(applied).toContainText("by you");
    await expect(applied.locator("td").nth(4)).not.toHaveText("Not applied");
    const failed = historyRow(page, "people_bad.csv");
    await expect(failed).toContainText("Failed");
    await failed
      .getByRole("button", { name: "Show problems of people_bad.csv" })
      .click();
    await expect(
      page
        .locator("tbody tr")
        .filter({ hasText: "must be a date as YYYY-MM-DD" })
        .first(),
    ).toBeVisible();
    await screenshot(page, "3-hr-history");

    // 4. HR loads people_private.csv for the two new people (round 2: the
    // pii columns are importable) and people_costs.csv (round 2: HR too).
    await checkAndApply(
      page,
      "people_private",
      "people_private.csv",
      PRIVATE_CSV,
      2,
    );
    expect(
      localSql(
        `select string_agg(p.work_email::text || ' ' || pp.personal_email::text || ' ' || pp.date_of_birth::text || ' ' || pp.documents_complete::text, ',' order by p.work_email)
         from public.people_private pp join public.people p on p.id = pp.person_id
         where p.work_email::text like 'e2e18.%';`,
      ),
    ).toBe(
      "e2e18.one@kigantoglobal.test neha.home@kigantoglobal.test 1996-04-02 true,e2e18.two@kigantoglobal.test ravi.home@kigantoglobal.test 1995-09-14 false",
    );
    await checkAndApply(
      page,
      "people_costs",
      "people_costs_hr.csv",
      HR_COSTS_CSV,
      1,
    );
    // Rupees in the file, paise in the table (G-08).
    expect(
      localSql(
        `select string_agg(p.work_email::text || ' ' || c.monthly_cost::text || ' ' || c.effective_from::text || ' ' || c.created_by::text, ',')
         from public.people_costs c join public.people p on p.id = c.person_id
         where p.work_email::text like 'e2e18.%';`,
      ),
    ).toBe(`e2e18.one@kigantoglobal.test 8500000 2026-12-01 ${HR.person}`);
    await page
      .getByLabel("Sheet")
      .filter({ visible: true })
      .selectOption("people");

    // 5. A ready import applied after a reload with a different file:
    // 409 file_changed, nothing written. Then cancel it.
    await page
      .getByLabel("CSV file")
      .filter({ visible: true })
      .setInputFiles(csvFile("people_cancel.csv", CANCEL_CSV));
    await page.getByRole("button", { name: "Check file" }).click();
    await expect(
      page.getByRole("heading", {
        name: "people_cancel.csv: every row passed the check",
      }),
    ).toBeVisible({ timeout: 60_000 });
    // After a reload the page no longer holds the checked text, so Apply
    // asks for the file again; the person picks a changed copy.
    await page.goto("/admin/imports");
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      historyRow(page, "people_cancel.csv")
        .getByRole("button", { name: "Apply people_cancel.csv" })
        .click(),
    ]);
    await chooser.setFiles(csvFile("people_cancel.csv", CHANGED_CSV));
    const changed = page.getByRole("alert").filter({
      hasText: "This file is not the one you checked",
    });
    await expect(changed).toBeVisible({ timeout: 60_000 });
    await expect(changed).toContainText("Check it again before applying.");
    await expect(changed).toContainText("Nothing was written.");
    expect(e2ePeople()).toBe("2");
    await screenshot(page, "6-hr-file-changed");

    const ready = historyRow(page, "people_cancel.csv");
    await expect(ready).toContainText("Ready");
    await ready
      .getByRole("button", { name: "Cancel people_cancel.csv" })
      .click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "people_cancel.csv was cancelled" }),
    ).toBeVisible();
    await expect(historyRow(page, "people_cancel.csv")).toContainText(
      "Cancelled",
    );
    await expect(
      historyRow(page, "people_cancel.csv").getByRole("button", {
        name: /Cancel|Apply/,
      }),
    ).toHaveCount(0);
    expect(
      localSql(
        `select status from public.imports where created_by = :'hr' and file_name = 'people_cancel.csv';`,
        { hr: HR.person },
      ),
    ).toBe("cancelled");
    expect(e2ePeople()).toBe("2");

    // 6. Accessibility of the page in this state (docs/09 §7), at desktop
    // and 375 px, by day and by night.
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto("/admin/imports");
        await expect(
          page.getByRole("heading", { level: 1, name: "Imports" }),
        ).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "History" }),
        ).toBeVisible();
        await expectNoAxeViolations(
          page,
          `/admin/imports at ${viewport.width} px by ${scheme === "dark" ? "night" : "day"}`,
        );
        if (viewport.width === 375 && scheme === "light")
          await screenshot(page, "4-hr-mobile");
      }
    }
  });

  test("Finance can pick finance sheets, never people, and loads people_costs", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await openImportsAs(page, request, FINANCE);
    // people_costs (round 2), invoices and payments, in load order; never people.
    const sheet = page.getByLabel("Sheet").filter({ visible: true });
    await expect(sheet.locator("option")).toHaveText([
      "People costs (people_costs.csv)",
      "Invoices (invoices.csv)",
      "Payments (payments.csv)",
    ]);
    await expect(
      page.getByRole("heading", { name: "No imports yet" }),
    ).toBeVisible();
    await screenshot(page, "5-finance");

    // Round 2: Finance loads people_costs.csv too; the page explains the
    // rupee column with format.ts, and the table holds paise (G-08).
    addFixture(EMPLOYEE); // the person the cost is for
    await sheet.selectOption("people_costs");
    await expect(
      page.getByText(/monthly_cost_inr is the full monthly cost/),
    ).toContainText("85000 is ₹85,000");
    await checkAndApply(
      page,
      "people_costs",
      "people_costs_finance.csv",
      FINANCE_COSTS_CSV,
      1,
    );
    expect(
      localSql(
        `select c.monthly_cost::text || ' ' || c.effective_from::text || ' ' || c.created_by::text
         from public.people_costs c where c.person_id = :'e';`,
        { e: EMPLOYEE.person },
      ),
    ).toBe(`9000050 2026-12-01 ${FINANCE.person}`);
    await expect(historyRow(page, "people_costs_finance.csv")).toContainText(
      "Applied",
    );
    await screenshot(page, "7-finance-costs");
  });

  test("an employee gets the no-access panel", async ({ page, request }) => {
    test.setTimeout(90_000);
    await openImportsAs(page, request, EMPLOYEE);
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "You do not have access to this",
      }),
    ).toBeVisible();
    await expect(page.getByLabel("Sheet")).toHaveCount(0);
  });
});
