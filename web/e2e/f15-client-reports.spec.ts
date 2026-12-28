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

// F15 "Client reporting" (P3-T09), against local Supabase in CI: a daily report
// waits for late numbers, then says what would have been sent while sending is
// off, on WhatsApp only to the contact with a recorded opt-in; a STOP closes
// WhatsApp; the monthly summary saves by itself, an old page does not write
// over it, approving fixes the numbers, and the report goes out once. Nothing
// is sent (G-12): the edge function is not called, its two database functions are.
//
// Settings (names only), as f07-brands.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Fixtures of this file: four people (ids e2e53000-...) and one brand. Every
// id, slug, email, name and identity starts with "e2e53", and only those are
// cleaned up. Brands and people named in the append-only audit_log stay (G-02).
// The reports are made here for this brand only, never by the two jobs' opening
// step, which would open reports of every brand in the shared database.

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

const person = (
  n: number,
  key: string,
  role: string,
  department: string,
  name: string,
) => ({
  person: `e2e53000-0000-4000-8000-00000000000${n}`,
  email: `e2e53.${key}@kigantoglobal.test`,
  role,
  department,
  name,
});
const AM = person(
  1,
  "am",
  "account_manager",
  "account_management",
  "E2E53 Account Manager",
);
const LEAD = person(
  2,
  "lead",
  "team_lead",
  "performance_ads",
  "E2E53 Team Lead",
);
const WORKER = person(
  3,
  "worker",
  "employee",
  "performance_ads",
  "E2E53 Worker",
);
const OUTSIDER = person(
  4,
  "outsider",
  "employee",
  "performance_ads",
  "E2E53 Outsider",
);
const PEOPLE = [AM, LEAD, WORKER, OUTSIDER];

const id = (n: string) => `e2e53000-0000-4000-8000-0000000000${n}`;
const BRAND = id("b1");
const ACCOUNT = id("a1");
const [AGREED, NOT_AGREED] = [id("c1"), id("c2")];
const [DAILY, MONTHLY] = [id("d1"), id("d2")];
const LONG_NAME = `E2E53${"w".repeat(60)}`;
const TAB = "/brands/e2e53-foods?tab=reports";

const all = { brand: BRAND };

function removeData() {
  localSql(
    `delete from public.alert_events where alert_id in (select id from public.alerts where brand_id = :'brand'::uuid);
     delete from public.notifications where alert_id in (select id from public.alerts where brand_id = :'brand'::uuid)
       or recipient_id::text like 'e2e53000-%';
     delete from public.alerts where brand_id = :'brand'::uuid;
     delete from public.client_report_deliveries where brand_id = :'brand'::uuid;
     delete from public.client_reports where brand_id = :'brand'::uuid;
     delete from public.ad_metrics_daily where ad_account_id in (select id from public.ad_accounts where brand_id = :'brand'::uuid);
     delete from public.ad_creatives where ad_account_id in (select id from public.ad_accounts where brand_id = :'brand'::uuid);
     delete from public.ad_accounts where brand_id = :'brand'::uuid;
     delete from public.brand_contacts where brand_id = :'brand'::uuid;
     delete from public.whatsapp_stops where number_key = encode(sha256('919876505301'), 'hex');
     delete from public.person_setup_steps where person_id::text like 'e2e53000-%';
     delete from public.employee_onboarding_items where person_id::text like 'e2e53000-%';
     delete from public.brand_members where brand_id = :'brand'::uuid;`,
    all,
  );
}

function unlink(who: (typeof PEOPLE)[number]) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e53-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
}

function addFixtures() {
  for (const who of PEOPLE)
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
       select :'person', :'email', :'name', :'name', :'role'::public.app_role, d.unit_id, d.id, 'active'
       from public.departments d where d.code = :'department'
       on conflict (id) do update set role = excluded.role, unit_id = excluded.unit_id, department_id = excluded.department_id,
         employment_status = 'active', exit_on = null, auth_user_id = null;`,
      who,
    );
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id, health)
     values (:'brand', 'e2e53-foods', 'E2E53 Foods', 'client', 'active', :'am'::uuid, null)
     on conflict (id) do update set account_manager_id = excluded.account_manager_id, status = 'active';
     insert into public.brand_members (brand_id, person_id, role_on_brand, department_id)
     select :'brand', p.id, 'executor', p.department_id from public.people p
     where p.id in (:'lead'::uuid, :'worker'::uuid);
     insert into public.brand_contacts (id, brand_id, name, email, phone, is_primary, receives_daily_report, whatsapp_opt_in, whatsapp_opt_in_at)
     values (:'agreed', :'brand', 'E2E53 Agreed', 'e2e53.agreed@client.test', '98765 05301', true, true, true, now() - interval '30 days'),
            (:'other', :'brand', 'E2E53 Not agreed', 'e2e53.other@client.test', '98765 05302', false, true, false, null);
     insert into public.ad_accounts (id, brand_id, platform, external_id, currency, connection_status, objective, last_synced_at, history_read_at)
     values (:'account', :'brand', 'meta', '530000000053', 'INR', 'connected', 'leads', now() - interval '3 days', now() - interval '30 days');
     insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions, clicks, results, leads, purchases, revenue)
     select :'account', null, d, 100000, 1000, 10, 2, 2, 0, 0
     from generate_series((date_trunc('month', private.today()) - interval '2 months')::date, private.today() - 1, '1 day') d;
     insert into public.ad_creatives (ad_account_id, external_ad_id, name, spend_28d, results_28d)
     values (:'account', '58', 'E2E53 summer reel', 500000, 12);`,
    {
      brand: BRAND,
      am: AM.person,
      lead: LEAD.person,
      worker: WORKER.person,
      agreed: AGREED,
      other: NOT_AGREED,
      account: ACCOUNT,
    },
  );
  // As the two jobs open them, for this brand only.
  localSql(
    `insert into public.client_reports (id, brand_id, kind, service_code, period_start, period_end, due_at, status)
     values (:'daily', :'brand', 'daily', 'ads', private.today() - 1, private.today() - 1,
             (private.today() + time '10:30') at time zone 'Asia/Kolkata', 'waiting'),
            (:'monthly', :'brand', 'monthly', 'all', (date_trunc('month', private.today()) - interval '1 month')::date,
             date_trunc('month', private.today())::date - 1, now() + interval '2 days', 'draft');`,
    { brand: BRAND, daily: DAILY, monthly: MONTHLY },
  );
}

/** The daily job at 09:45 India time: past its opening hours, so it opens nothing for other brands. */
const dailyJob = () =>
  localSql(
    `select private.client_reports_tick((private.today() + time '09:45') at time zone 'Asia/Kolkata');`,
    {},
  );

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
  await page.goto("/login/test?next=%2Fbrands");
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
     values ('e2e53-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e53-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  return { context, page };
}

const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();
const box = (page: Page) =>
  page.getByLabel("What this means and what comes next", { exact: true });
const saveState = (page: Page) => page.locator("[data-summary-state]");
const status = (page: Page) =>
  page.getByRole("main").locator("[data-report-status]");

test.describe("F15: client reports", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  type Session = Awaited<ReturnType<typeof signIn>>;
  let am: Session;
  let lead: Session;
  let worker: Session;
  let outsider: Session;

  test.beforeAll(async ({ browser, request }) => {
    test.setTimeout(240_000);
    removeData();
    PEOPLE.forEach(unlink);
    addFixtures();
    am = await signIn(browser, request, AM);
    lead = await signIn(browser, request, LEAD);
    worker = await signIn(browser, request, WORKER);
    outsider = await signIn(browser, request, OUTSIDER);
  });

  test.afterAll(async () => {
    for (const session of [am, lead, worker, outsider])
      await session?.context.close();
    removeData();
    PEOPLE.forEach(unlink);
  });

  test("a daily report waits while Meta's numbers are late, and shows no number", async () => {
    dailyJob();
    const { page } = am;
    await page.goto(`/reports/${DAILY}`);
    await expect(status(page)).toHaveAttribute("data-report-status", "waiting");
    await expect(
      page.getByText(
        /numbers from Meta are late|time zone of an ad account is not known/,
      ),
    ).toBeVisible();
    await expect(page.locator("[data-client-report]")).toHaveCount(0);
  });

  test("the numbers come: with sending off, the page shows what would have been sent, and to whom", async () => {
    // Read after the day was over, in whatever time zone the account has.
    localSql(
      `update public.ad_accounts set last_synced_at = now() + interval '2 days' where id = :'account';`,
      { account: ACCOUNT },
    );
    dailyJob();
    // The edge function without a live channel (LIVE_CALLS off).
    const handedOut = localSql(
      `select count(*) from private.claim_client_reports('{}', 100, (private.today() + time '09:45') at time zone 'Asia/Kolkata');`,
      {},
    );
    expect(handedOut).toBe("0");
    const { page } = am;
    await page.goto(`/reports/${DAILY}`);
    await expect(status(page)).toHaveAttribute(
      "data-report-status",
      "not_sent",
    );
    await expect(page.getByText(/sending is switched off/)).toBeVisible();
    const report = page.locator("[data-client-report]");
    await expect(report).toContainText("₹1,000");
    await expect(report).toContainText("Cost per lead");
    await expect(report).toContainText("E2E53 summer reel");
    // One line each: email for both, WhatsApp only for the one who agreed.
    const messages = page.getByRole("list", { name: "Messages" });
    await expect(messages.locator("li")).toHaveCount(3);
    await expect(
      messages.locator("li").filter({ hasText: "WhatsApp" }),
    ).toHaveCount(1);
    await expect(
      messages.locator("li").filter({ hasText: "WhatsApp" }),
    ).toContainText("E2E53 Agreed");
    await expect(
      messages.locator('[data-delivery="provider_off"]'),
    ).toHaveCount(3);
  });

  test("a STOP closes WhatsApp, and the brand page says so", async () => {
    localSql(
      `select public.whatsapp_stop(jsonb_build_array(jsonb_build_object('number', '919876505301', 'at', floor(extract(epoch from now()))::text)));`,
      {},
    );
    const { page } = am;
    await page.goto(TAB);
    const contacts = page.getByRole("list", {
      name: "Contacts of the daily report",
    });
    await expect(contacts.locator("li")).toHaveCount(2);
    await expect(contacts).not.toContainText("WhatsApp");
    await page.goto("/brands/e2e53-foods");
    await expect(page.getByText(/Said STOP on WhatsApp on/)).toBeVisible();
  });

  test("the summary saves by itself, and an old page does not write over it", async () => {
    // The Team Lead opens the draft first.
    await lead.page.goto(`/reports/${MONTHLY}`);
    await expect(box(lead.page)).toBeVisible();
    await expect(
      lead.page.getByRole("button", { name: "Approve", exact: true }),
    ).toHaveCount(0);

    const { page } = am;
    await page.goto("/reports");
    await page
      .locator(`[data-report-id="${MONTHLY}"]`)
      .getByRole("link", { name: /^Monthly report/ })
      .click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Monthly report",
    );
    await press(page, "Read the numbers again");
    await expect(page.locator("[data-client-report]")).toContainText(
      "Meta Ads",
    );
    await box(page).pressSequentially("E2E53 leads grew.");
    // Without leaving the field: within 5 seconds, and what the server needs.
    await expect(saveState(page)).toHaveAttribute(
      "data-summary-state",
      "saved",
      {
        timeout: 8_000,
      },
    );
    expect(
      localSql(`select summary from public.client_reports where id = :'id';`, {
        id: MONTHLY,
      }),
    ).toBe("E2E53 leads grew.");

    await box(lead.page).fill("E2E53 old page");
    const newer = lead.page.getByRole("region", { name: "The newer text" });
    await expect(newer).toContainText("E2E53 leads grew.");
    await expect(box(lead.page)).toHaveValue("E2E53 old page");
    await press(lead.page, "Use the newer text");
    await expect(box(lead.page)).toHaveValue("E2E53 leads grew.");
  });

  test("approving fixes the numbers; the report goes out once, and can be corrected", async () => {
    const { page } = am;
    await page.goto(`/reports/${MONTHLY}`);
    await press(page, "Approve");
    await expect(status(page)).toHaveAttribute(
      "data-report-status",
      "approved",
    );
    const spend = await page
      .locator('[data-report-section="meta"] dd')
      .first()
      .innerText();
    localSql(
      `update public.ad_metrics_daily set spend = 1 where ad_account_id = :'account';`,
      { account: ACCOUNT },
    );
    await page.reload();
    await expect(
      page.locator('[data-report-section="meta"] dd').first(),
    ).toHaveText(spend, { useInnerText: true });

    await press(page, "Send to the client");
    await expect(status(page)).toHaveAttribute("data-report-status", "sending");
    // Two runs of the edge function: the first gets the messages, the second nothing. By email, as Brevo would answer.
    const run = () =>
      localSql(
        `with got as materialized (select * from private.claim_client_reports('{email,whatsapp}', 100, now() + interval '1 day'))
         select count(*) || ' ' || coalesce(string_agg(distinct channel, ','), '-') || ' ' || coalesce(min(contact_name), '-') from got;`,
        {},
      );
    expect(run()).toBe("2 email E2E53 Agreed");
    expect(run()).toBe("0 - -");
    localSql(
      `select private.record_client_reports((select jsonb_agg(jsonb_build_object('delivery_id', id, 'attempt', attempts, 'ok', true, 'provider', 'brevo'))
         from public.client_report_deliveries where report_id = :'id'), now());`,
      { id: MONTHLY },
    );
    await page.reload();
    await expect(status(page)).toHaveAttribute("data-report-status", "sent");
    await expect(
      page
        .getByRole("list", { name: "Messages" })
        .locator('[data-delivery="sent"]'),
    ).toHaveCount(2);

    // One of the two comes back (edge function email-webhook): the page says whose, and the report stays sent.
    localSql(
      `select private.record_email_failures((select jsonb_agg(jsonb_build_object('kind', 'client-report', 'id', d.id, 'outcome', 'bounced', 'email', c.email))
         from (select * from public.client_report_deliveries where report_id = :'id' and state = 'sent' order by id limit 1) d
         join public.brand_contacts c on c.id = d.contact_id), now());`,
      { id: MONTHLY },
    );
    await page.reload();
    await expect(status(page)).toHaveAttribute("data-report-status", "sent");
    await expect(
      page
        .getByRole("list", { name: "Messages" })
        .locator('[data-delivery="failed"]'),
    ).toContainText("The email came back");

    await press(page, "Correct this report");
    await expect(status(page)).toHaveAttribute("data-report-status", "draft");
    await expect(box(page)).toHaveValue("E2E53 leads grew.");
    await expect(
      page.getByText(/goes out as a corrected report/),
    ).toBeVisible();
  });

  test("who works on the brand reads the reports there; nobody else sees one", async () => {
    const { page } = worker;
    await page.goto("/reports");
    await expect(
      page.getByText(/This list is for the Account Managers/),
    ).toBeVisible();
    await page.goto(TAB);
    await page.getByRole("link", { name: /^Monthly report/ }).click();
    await expect(page.locator("[data-client-report]")).toContainText(
      "Meta Ads",
    );
    await expect(
      page.getByRole("textbox", { name: /What this means/ }),
    ).toHaveCount(0);
    for (const name of ["Approve", "Send to the client", "Correct this report"])
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
        0,
      );

    await outsider.page.goto(`/reports/${MONTHLY}`);
    await expect(
      outsider.page.getByText(/This report does not exist/),
    ).toBeVisible();
    await expect(outsider.page.getByText("E2E53 Foods")).toHaveCount(0);
  });

  test("the pages pass axe and fit, at desktop and 375 px, also with one very long word", async () => {
    test.setTimeout(120_000);
    localSql(
      `update public.ad_creatives set name = :'name' where ad_account_id = :'account';
       insert into public.brand_contacts (brand_id, name, email, receives_daily_report) values (:'brand', :'name', 'e2e53.long@client.test', true);
       update public.client_reports set summary = :'name' where id = :'monthly';
       update public.client_reports set status = 'draft', data = private.daily_report(brand_id, period_start) -> 'data' where id = :'daily';
       update public.client_reports set status = 'not_sent' where id = :'daily';`,
      {
        name: LONG_NAME,
        account: ACCOUNT,
        brand: BRAND,
        monthly: MONTHLY,
        daily: DAILY,
      },
    );
    const { page } = am;
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      for (const path of [
        "/reports",
        `/reports?brand=${BRAND}&state=open`,
        `/reports/${MONTHLY}`,
        `/reports/${DAILY}`,
        TAB,
      ]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        await expectNoAxeViolations(page, `${path} at ${viewport.width} px`);
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
          `${path} at ${viewport.width} px scrolls sideways`,
        ).toBeLessThanOrEqual(0);
      }
    }
  });
});
