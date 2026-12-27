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

// P2-T06, docs/02 F20 billing, against local Supabase:
//   Finance adds the month's invoice from "To send"; the Account Manager marks
//   it sent (the database stamps who and when); Finance records a part payment
//   and then the rest, and the invoice becomes part paid, then paid with its
//   date. Finance then corrects that payment with TDS, and cancels it. An internal brand's contract is in no list.
//
// Settings (names only), as f09-f22-registers.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People, brands and contracts are this file's own (ids e2e20000-...).
// Cleanup (afterAll, local database only) removes them; people the append-only
// audit log names stay, unlinked and exited.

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
  person: string;
  email: string;
  role: "finance" | "account_manager";
  department: string;
  name: string;
  display: string;
}

const FINANCE: Person = {
  person: "e2e20000-0000-4000-8000-000000000001",
  email: "e2e20.finance@kigantoglobal.test",
  role: "finance",
  department: "finance",
  name: "E2E20 Finance Fixture",
  display: "E2E20 Finance",
};
const AM: Person = {
  person: "e2e20000-0000-4000-8000-000000000002",
  email: "e2e20.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E20 Account Fixture",
  display: "E2E20 Account",
};
const EVERYONE = [FINANCE, AM];
const CLIENT = {
  brand: "e2e20000-0000-4000-8000-000000000011",
  contract: "e2e20000-0000-4000-8000-000000000021",
  name: "E2E20 Demo Client",
};
const INTERNAL = {
  brand: "e2e20000-0000-4000-8000-000000000012",
  contract: "e2e20000-0000-4000-8000-000000000022",
  name: "E2E20 Demo Internal",
};
const NUMBER = "E2E20/001";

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
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id, 'active'
     from public.departments d where d.code = :'dept'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      dept: who.department,
    },
  );
}

function addBrands() {
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id) values
       (:'client', 'e2e20-client', :'client_name', 'client', 'active', :'am'),
       (:'internal', 'e2e20-internal', :'internal_name', 'internal', 'active', :'am');
     insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee, gst_rate, payment_terms_days) values
       (:'client_contract', :'client', 'retainer', 'active', date '2026-01-01', 10000000, 18, 7),
       (:'internal_contract', :'internal', 'retainer', 'active', date '2026-01-01', 10000000, 18, 7);`,
    {
      client: CLIENT.brand,
      client_name: CLIENT.name,
      client_contract: CLIENT.contract,
      internal: INTERNAL.brand,
      internal_name: INTERNAL.name,
      internal_contract: INTERNAL.contract,
      am: AM.person,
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
     values ('e2e20-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e20-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e20-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');
     -- A fixture the audit log keeps must not count as a second Business Head
     -- (threads.page_owner needs exactly one) or as anyone with access.
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';`,
    { person: who.person, email: who.email },
  );
}

/** What this file leaves in business tables. Local database only. */
function removeData() {
  localSql(
    `create temp table e2e20_invoices as
       select id from public.invoices where brand_id in (:'client', :'internal');
     delete from public.notifications where recipient_id in (:'finance', :'am')
        or alert_id in (select id from public.alerts where brand_id in (:'client', :'internal'));
     delete from public.alert_events where alert_id in
       (select id from public.alerts where brand_id in (:'client', :'internal'));
     delete from public.alerts where brand_id in (:'client', :'internal');
     delete from public.payments where invoice_id in (select id from e2e20_invoices);
     delete from public.invoices where id in (select id from e2e20_invoices);
     delete from public.contracts where brand_id in (:'client', :'internal');
     delete from public.brand_members where brand_id in (:'client', :'internal');
     delete from public.brands where id in (:'client', :'internal');`,
    {
      client: CLIENT.brand,
      internal: INTERNAL.brand,
      finance: FINANCE.person,
      am: AM.person,
    },
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  const linked =
    localSql(
      `select (auth_user_id is not null)::text from public.people where id = :'person';`,
      { person: who.person },
    ) === "true";
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  if (linked) {
    await expect(page).toHaveURL(
      (url) =>
        url.pathname !== "/no-access" && !url.pathname.startsWith("/login"),
    );
    return;
  }
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

/** status|sent_by|has a sent date|paid_on|total of the fixture's invoice, from the database. */
function invoiceState(): string {
  return localSql(
    `select concat_ws('|', status, coalesce(sent_by::text, '-'), (sent_on is not null)::text,
                      coalesce(paid_on::text, '-'), total)
     from public.invoices where number = :'number';`,
    { number: NUMBER },
  );
}

test.describe("F20 billing", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
    for (const who of EVERYONE) addFixture(who);
    addBrands();
  });
  test.afterAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
  });

  test("invoice added, sent, part paid and paid", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const finance = await newPage(browser);
    const am = await newPage(browser);
    await signInAndLink(finance, request, FINANCE);
    await signInAndLink(am, request, AM);

    // 1. Finance adds the month's invoice from "To send".
    await finance.goto("/billing");
    const due = finance.locator(`tr[data-due-contract="${CLIENT.contract}"]`);
    await expect(due).toContainText(CLIENT.name);
    await expect(finance.getByText(INTERNAL.name)).toHaveCount(0);
    await expectNoAxeViolations(finance, "/billing");
    await due.getByRole("link", { name: /^Add the invoice of/ }).click();
    const add = finance.getByRole("form", { name: "Add an invoice" });
    await expect(add.getByLabel("Bill to")).toHaveValue(
      `contract:${CLIENT.contract}`,
    );
    await expect(add.getByLabel(/^Amount before GST/)).toHaveValue(/^100000/);
    await add.getByLabel(/^Invoice number/).fill(NUMBER);
    await expectNoAxeViolations(finance, "/billing/new");
    await add.getByRole("button", { name: "Add invoice" }).click();
    await expect(finance).toHaveURL(/\/billing\/[0-9a-f-]{36}$/);
    const path = new URL(finance.url()).pathname;
    await expect(finance.getByText("₹1,18,000.00").first()).toBeVisible();
    expect(invoiceState()).toBe("not_sent|-|false|-|11800000");

    // 2. The Account Manager marks it sent; they get no payment or edit form.
    await am.goto(path);
    await expect(
      am.getByRole("form", { name: "Record a payment" }),
    ).toHaveCount(0);
    await expect(
      am.getByRole("form", { name: "Edit the invoice" }),
    ).toHaveCount(0);
    await am
      .getByRole("form", { name: "Mark the invoice sent" })
      .getByRole("button", { name: "Mark sent" })
      .click();
    await expect(am.getByText(`marked by ${AM.display}`)).toBeVisible();
    expect(invoiceState()).toBe(`sent|${AM.person}|true|-|11800000`);

    // 3. Finance records a part payment, then the balance the form offers.
    await finance.goto(path);
    await expectNoAxeViolations(finance, "/billing/[id]");
    const pay = finance.getByRole("form", { name: "Record a payment" });
    await pay.getByLabel(/^Amount received/).fill("18,000");
    await pay.getByRole("button", { name: "Record payment" }).click();
    await expect(
      finance.getByRole("table", { name: `Payments on ${NUMBER}` }),
    ).toContainText("₹18,000.00");
    expect(invoiceState()).toMatch(/^partially_paid\|/);

    await finance.goto("/billing?tab=unpaid");
    await expect(
      finance.locator("tr[data-invoice-id]", { hasText: NUMBER }),
    ).toContainText("₹1,00,000.00");

    await finance.goto(path);
    await expect(pay.getByLabel(/^Amount received/)).toHaveValue(/^100000/);
    await pay.getByRole("button", { name: "Record payment" }).click();
    await expect(pay).toHaveCount(0);
    expect(invoiceState()).toMatch(
      /^paid\|[0-9a-f-]{36}\|true\|\d{4}-\d{2}-\d{2}\|11800000$/,
    );

    // 4. Sent, so the contract is no longer waiting this month.
    await finance.goto("/billing");
    await expect(due).toHaveCount(0);

    // 5. Finance corrects the 1,00,000 to 90,000 with 10,000 of TDS: still paid.
    await finance.goto(path);
    const fact = (name: string) =>
      finance.locator("dl > div", {
        has: finance.getByText(name, { exact: true }),
      });
    const payment = (amount: string) =>
      finance.locator("details[data-correct-payment]", {
        hasText: `${amount} of`,
      });
    await payment("₹1,00,000.00").locator("summary").click();
    const correct = payment("₹1,00,000.00").getByRole("form", {
      name: "Correct the payment",
    });
    await correct
      .getByLabel("Amount received, in rupees", { exact: true })
      .fill("90,000");
    await correct
      .getByLabel("TDS withheld, in rupees (optional)", { exact: true })
      .fill("10,000");
    await correct.getByRole("button", { name: "Save payment" }).click();
    await expect(fact("Received")).toContainText("₹1,08,000.00");
    await expect(fact("TDS withheld")).toContainText("₹10,000.00");
    expect(invoiceState()).toMatch(/^paid\|/);

    // 6. Cancelled with a reason: part paid again, and the payment stays listed.
    await finance.reload();
    await payment("₹90,000.00").locator("summary").click();
    const cancel = payment("₹90,000.00").getByRole("form", {
      name: "Cancel the payment",
    });
    await cancel
      .getByLabel("Why it is cancelled", { exact: true })
      .fill("E2E20 typed twice");
    await cancel.getByRole("button", { name: "Cancel payment" }).click();
    await expect(
      finance.locator("tr[data-payment-id]", { hasText: "₹90,000.00" }),
    ).toContainText(/Cancelled .*E2E20 typed twice/);
    await expect(fact("Balance")).toContainText("₹1,00,000.00");
    await expect(payment("₹90,000.00")).toHaveCount(0);
    expect(invoiceState()).toMatch(/^partially_paid\|/);
  });

  // P5: a contract without a deal is corrected on the brand's Billing tab.
  test("Finance corrects the payment terms of a contract without a deal", async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    unlink(FINANCE);
    addFixture(FINANCE);
    const page = await newPage(browser);
    await signInAndLink(page, request, FINANCE);
    await page.goto("/brands/e2e20-client?tab=billing");
    const contract = page
      .locator(`[data-contract="${CLIENT.contract}"]`)
      .filter({ visible: true });
    await expect(contract).toContainText("7 days to pay");
    await contract
      .getByRole("button", { name: "Correct contract without a number" })
      .click();
    const form = page.getByRole("form", {
      name: "Correct contract without a number",
    });
    await expect(form.getByLabel(/^Monthly fee/)).toHaveCount(0);
    await form.getByLabel(/^Days to pay after the invoice/).fill("30");
    await form.getByRole("button", { name: "Save contract" }).click();
    await expect(contract).toContainText("30 days to pay");
    expect(
      localSql(
        `select payment_terms_days from public.contracts where id = :'contract';`,
        { contract: CLIENT.contract },
      ),
    ).toBe("30");
    await page.reload();
    await expect(contract).toContainText("30 days to pay");
    // Finance reads how the contract stands, and may not end or pause it.
    await expect(
      page
        .locator(`[data-life="${CLIENT.contract}"]`)
        .filter({ visible: true }),
    ).toContainText("No end planned.");
    await expect(
      page.getByRole("button", { name: /^End contract/ }),
    ).toHaveCount(0);
    await expectNoAxeViolations(page, "the brand's billing tab");
  });
});
