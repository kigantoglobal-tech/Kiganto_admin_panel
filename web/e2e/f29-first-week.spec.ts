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

// The first week with real people (P5 loose ends C), against local Supabase and
// the real import function in CI: who leads a department, what a client from
// before the panel has signed, a payment by its invoice number, and what the
// Portal Admin is offered.
//
// Settings (names only), as f-imports.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local
// only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Fixtures of this file: people e2e88000-..., the department "E2E88 desk"
// (code e2e88_desk) and the client e2e88-client with its contract E2E88-C1 and
// invoice E2E88-INV-1. What acted stays in the audit log, so people are
// unlinked and marked as left, not deleted.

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

const person = (n: number, role: string, department: string, name: string) => ({
  person: `e2e88000-0000-4000-8000-00000000000${n}`,
  email: `e2e88.${role.replaceAll("_", "-")}${n}@kigantoglobal.test`,
  role,
  department,
  name,
});
const HEAD = person(1, "business_head", "management", "E2E88 Business head");
const SALES = person(2, "sales_head", "sales", "E2E88 Sales head");
const FINANCE = person(3, "finance", "finance", "E2E88 Finance");
const ADMIN = person(4, "portal_admin", "management", "E2E88 Admin");
const LEAD = person(5, "team_lead", "e2e88_desk", "E2E88 Lead");
const MANAGER = person(
  6,
  "account_manager",
  "account_management",
  "E2E88 Manager",
);
const PEOPLE = [HEAD, SALES, FINANCE, ADMIN, LEAD, MANAGER];
const BRAND = "e2e88000-0000-4000-8000-000000000011";
const CONTRACT = "e2e88000-0000-4000-8000-000000000012";
const INVOICE = "e2e88000-0000-4000-8000-000000000013";
const DESK = "e2e88000-0000-4000-8000-000000000014";

function removeData() {
  localSql(
    `delete from public.monthly_deliverables where brand_id = :'brand';
     delete from public.sow_items where sow_id in (select id from public.sows where brand_id = :'brand');
     delete from public.sows where brand_id = :'brand';
     delete from public.payments where invoice_id = :'invoice';
     delete from public.invoices where id = :'invoice';
     delete from public.contract_services where contract_id = :'contract';
     delete from public.contracts where id = :'contract';
     delete from public.brands where id = :'brand';
     delete from public.imports where created_by::text like 'e2e88000-%';
     delete from public.notifications where recipient_id::text like 'e2e88000-%';
     delete from public.person_setup_steps where person_id::text like 'e2e88000-%';
     delete from public.employee_onboarding_items where person_id::text like 'e2e88000-%';
     update public.departments set lead_person_id = null, active = false where id = :'desk';`,
    { brand: BRAND, contract: CONTRACT, invoice: INVOICE, desk: DESK },
  );
}

function unlink(who: (typeof PEOPLE)[number]) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null, employment_status = 'exited' where id = :'person';
     delete from auth.identities where provider_id like 'e2e88-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
}

function addData() {
  localSql(
    `insert into public.departments (id, unit_id, code, name)
     select :'desk', u.id, 'e2e88_desk', 'E2E88 desk' from public.business_units u where u.code = 'shared'
     on conflict (id) do update set active = true, lead_person_id = null;`,
    { desk: DESK },
  );
  for (const who of PEOPLE)
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
       select :'person', :'email', :'name', :'name', :'role'::public.app_role, d.unit_id, d.id, 'active'
       from public.departments d where d.code = :'department'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      who,
    );
  // The client, its contract as a file left it, and an invoice that is open.
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id) values (:'brand', 'e2e88-client', 'E2E88 Client', 'client', 'active', :'manager');
     insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, imported_on)
     values (:'contract', :'brand', 'E2E88-C1', 'retainer', 'active', '2024-04-01', current_date);
     insert into public.contract_services (contract_id, service_id) select :'contract', id from public.services where code = 'performance_marketing';
     insert into public.invoices (id, brand_id, contract_id, kind, number, period_month, issued_on, due_on, amount, gst, total, status, sent_on)
     values (:'invoice', :'brand', :'contract', 'tax_invoice', 'E2E88-INV-1', '2026-01-01', '2026-01-02', '2026-01-09', 1000000, 180000, 1180000, 'sent', '2026-01-02');`,
    {
      brand: BRAND,
      contract: CONTRACT,
      invoice: INVOICE,
      manager: MANAGER.person,
    },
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
     values ('e2e88-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e88-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  return { context, page };
}

/** Checks a file of the chosen sheet and applies it. */
async function loadFile(page: Page, sheet: string, text: string, rows: string) {
  await page.goto("/admin/imports");
  await page
    .getByLabel("Sheet", { exact: true })
    .filter({ visible: true })
    .selectOption(sheet);
  await page
    .getByLabel("CSV file")
    .filter({ visible: true })
    .setInputFiles({
      name: `${sheet}.csv`,
      mimeType: "text/csv",
      buffer: Buffer.from(text, "utf8"),
    });
  await page.getByRole("button", { name: "Check file" }).click();
  await expect(
    page.getByRole("heading", {
      name: `${sheet}.csv: every row passed the check`,
    }),
  ).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: `Apply ${rows}` }).click();
  await expect(
    page.getByRole("heading", { name: `${sheet}.csv: ${rows} written` }),
  ).toBeVisible({ timeout: 60_000 });
}

async function expectFits(page: Page, what: string) {
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expectNoAxeViolations(page, `${what} at ${width} px`);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
      `${what} at ${width} px scrolls sideways`,
    ).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test.describe("the first week with real people", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // One after another, and each on its own: after a failure the next one starts
  // with fresh data, and a person signs in when a test first needs them.
  test.describe.configure({ mode: "default" });

  const sessions = new Map<string, Awaited<ReturnType<typeof signIn>>>();
  interface From {
    browser: Browser;
    request: APIRequestContext;
  }
  async function as(who: (typeof PEOPLE)[number], from: From) {
    const open =
      sessions.get(who.person) ??
      (await signIn(from.browser, from.request, who));
    sessions.set(who.person, open);
    return open.page;
  }

  test.beforeAll(() => {
    removeData();
    PEOPLE.forEach(unlink);
    addData();
  });

  test.afterAll(async () => {
    for (const { context } of sessions.values()) await context.close();
    removeData();
    PEOPLE.forEach(unlink);
  });

  test("a department without a lead is a problem in words; the Business Head sets one", async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const page = await as(HEAD, { browser, request });
    await page.goto("/admin/people-roles");
    await page.getByRole("link", { name: /^Who leads what/ }).click();
    const row = page.locator(`[data-post="${DESK}"]`);
    await expect(row).toContainText("Nobody leads it.");
    await expectFits(page, "who leads what");

    await row
      .getByRole("link", { name: "Change who leads E2E88 desk" })
      .click();
    await expect(
      page.getByRole("heading", { level: 2, name: "E2E88 desk" }),
    ).toBeVisible();
    const form = page.getByRole("form", { name: "Who leads E2E88 desk" });
    await form.getByLabel("Lead", { exact: true }).selectOption(LEAD.person);
    await form.getByRole("button", { name: "Save the lead" }).click();
    await expect(form).toContainText("Saved. They are told.");
    await expectFits(page, "one department");

    await page.goto("/admin/people-roles?view=leads");
    await expect(row).toContainText("E2E88 Lead");
    await expect(row).toContainText("has not signed in yet");
    await expect(row).toContainText("E2E88 Business head");
    await expect(row).not.toContainText("Nobody leads it");
  });

  test("the Portal Admin reads it, and is offered the basic lists only", async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const page = await as(ADMIN, { browser, request });
    await page.goto("/admin/people-roles?view=leads");
    await expect(page.locator(`[data-post="${DESK}"]`)).toContainText(
      "E2E88 desk",
    );
    await expect(page.getByRole("link", { name: /^Change who/ })).toHaveCount(
      0,
    );
    await page.goto("/admin/imports");
    await expect(
      page
        .getByLabel("Sheet", { exact: true })
        .filter({ visible: true })
        .locator("option"),
    ).toHaveText([
      "Business units (business_units.csv)",
      "Departments (departments.csv)",
      "Allowed email domains (allowed_email_domains.csv)",
      "Sectors (sectors.csv)",
      "Services (services.csv)",
    ]);
  });

  test("what a client signed before the panel is loaded, planned this month, and taken back", async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const page = await as(HEAD, { browser, request });
    await loadFile(
      page,
      "sows",
      "contract_number,start_on,end_on,signed_on\r\nE2E88-C1,2024-04-01,,2024-03-20\r\n",
      "1 row",
    );
    await loadFile(
      page,
      "sow_items",
      "sow_contract_number,service_code,deliverable,quantity_per_month,unit\r\nE2E88-C1,performance_marketing,E2E88 creatives,12,creatives\r\n",
      "1 row",
    );
    await page.goto("/brands/e2e88-client?tab=scope");
    const month = page.locator("#deliverables");
    await expect(month).toContainText("E2E88 creatives");
    await expect(month).toContainText("0 of 12 delivered");
    await expect(month).toContainText("contract E2E88-C1 covers was signed on");
    await expectFits(page, "the client's page");

    // The Head of Sales reads it and ends nothing: that takes who approves a SOW.
    const sales = await as(SALES, { browser, request });
    await sales.goto("/brands/e2e88-client?tab=scope");
    await expect(sales.locator("#deliverables")).toContainText(
      "contract E2E88-C1 covers was signed on",
    );
    await expect(sales.getByText("End it or take it back")).toHaveCount(0);

    await month.getByText("End it or take it back").click();
    const form = month.getByRole("form", {
      name: "End what contract E2E88-C1 covers",
    });
    await form.getByRole("checkbox").check();
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(month).toContainText("No signed SOW yet");
  });

  test("Finance loads a payment by the invoice number; the same file again is refused", async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const page = await as(FINANCE, { browser, request });
    const file =
      "brand_slug,invoice_number,amount_inr,received_on,method,reference,tds_inr\r\ne2e88-client,E2E88-INV-1,11800,2026-01-10,bank_transfer,E2E88-UTR-1,\r\n";
    await loadFile(page, "payments", file, "1 row");
    await page.goto(`/billing/${INVOICE}`);
    await expect(
      page.getByText("E2E88-UTR-1").filter({ visible: true }).first(),
    ).toBeVisible();
    await page.goto("/admin/imports");
    await page
      .getByLabel("Sheet", { exact: true })
      .filter({ visible: true })
      .selectOption("payments");
    await page
      .getByLabel("CSV file")
      .filter({ visible: true })
      .setInputFiles({
        name: "again.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(file, "utf8"),
      });
    await page.getByRole("button", { name: "Check file" }).click();
    await expect(
      page.getByText(/this payment is recorded already/).first(),
    ).toBeVisible({ timeout: 60_000 });
  });
});
