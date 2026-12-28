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

// F12 "Performance ads" (P3-T04), against local Supabase in CI: an account is
// entered by its number, waits for access, and is read; its spend raises the
// alerts at 85% and at 100% of the cap; its figures are sum over sum; a change
// and a tracking check are recorded. No ad platform is called (G-12, Q-25):
// what the sync would store is written by SQL, and the link to Ads Manager is
// read, never opened.
//
// Settings (names only), as f07-brands.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Fixtures of this file: three people (ids e2e54000-...) and one brand. Every
// id, slug, email, name and identity starts with "e2e54" ("E2E54" in names),
// the account numbers with 54000, and only those are cleaned up. Brands and
// people named in the append-only audit_log stay (G-02).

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

const person = (n: number, key: string, role: string, name: string) => ({
  person: `e2e54000-0000-4000-8000-00000000000${n}`,
  email: `e2e54.${key}@kigantoglobal.test`,
  role,
  department:
    role === "account_manager" ? "account_management" : "performance_ads",
  name,
});
const AM = person(1, "am", "account_manager", "E2E54 Account Manager");
const LEAD = person(2, "lead", "team_lead", "E2E54 Team Lead");
const WORKER = person(3, "worker", "employee", "E2E54 Ads Owner");
const PEOPLE = [AM, LEAD, WORKER];

const BRAND = "e2e54000-0000-4000-8000-0000000000b1";
const NUMBER = "5400000001";
const LONG_NAME = `E2E54${"w".repeat(90)}`;
const TAB = "/brands/e2e54-foods?tab=ads";

function removeData() {
  localSql(
    `create temp table mine as select id from public.ad_accounts where brand_id = :'brand'::uuid;
     create temp table raised as select id from public.alerts where brand_id = :'brand'::uuid;
     delete from public.notifications where recipient_id::text like 'e2e54000-%' or alert_id in (select id from raised) or record_id = :'brand'::uuid;
     delete from public.alert_events where alert_id in (select id from raised);
     delete from public.alerts where id in (select id from raised);
     delete from public.notifications where record_id in (select id from public.handoffs where brand_id = :'brand'::uuid);
     delete from public.handoffs where brand_id = :'brand'::uuid;
     delete from public.ad_change_log where ad_account_id in (select id from mine);
     delete from public.tracking_checks where ad_account_id in (select id from mine);
     delete from public.ad_creatives where ad_account_id in (select id from mine);
     delete from public.ad_metrics_daily where ad_account_id in (select id from mine);
     delete from public.ad_spend_intraday where ad_account_id in (select id from mine);
     delete from public.ad_campaigns where ad_account_id in (select id from mine);
     delete from public.ad_accounts where id in (select id from mine);
     delete from public.person_setup_steps where person_id::text like 'e2e54000-%';
     delete from public.employee_onboarding_items where person_id::text like 'e2e54000-%';
     delete from public.brand_members where brand_id = :'brand'::uuid;`,
    { brand: BRAND },
  );
}

function unlink(who: (typeof PEOPLE)[number]) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e54-%'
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
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      who,
    );
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id, health)
     values (:'brand', 'e2e54-foods', 'E2E54 Foods', 'client', 'active', :'am'::uuid, null)
     on conflict (id) do nothing;
     insert into public.brand_members (brand_id, person_id, role_on_brand, department_id)
     select :'brand', p.id, 'executor', p.department_id from public.people p
     where p.id in (:'lead'::uuid, :'worker'::uuid);`,
    { brand: BRAND, am: AM.person, lead: LEAD.person, worker: WORKER.person },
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
     values ('e2e54-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e54-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  return { context, page };
}

const open = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).click();
const form = (page: Page, name: string) =>
  page.getByRole("form", { name, exact: true });

/** What the hourly sync stores: the account was read now, and spent this much today. */
function read(spent: number) {
  localSql(
    `update public.ad_accounts set last_synced_at = now(), history_read_at = now(), connection_status = 'connected',
            name = 'E2E54 Foods India'
     where external_id = :'number' and brand_id = :'brand'::uuid;
     insert into public.ad_spend_intraday (ad_account_id, captured_at, spend_today)
     select id, clock_timestamp(), :'spent'::bigint from public.ad_accounts where external_id = :'number' and brand_id = :'brand'::uuid;`,
    { number: NUMBER, brand: BRAND, spent: String(spent) },
  );
}

/** What pg_cron does every hour, for the cap rule only. */
function runCapRule() {
  localSql(`select alerts.run('hourly', now(), 'ad_spend_cap');`, {});
}

/** Yesterday 1,000 spent for 5,000, the day before 9,000 for 9,000; two campaigns; one tired ad. */
function addResults() {
  localSql(
    `create temp table a as select id from public.ad_accounts where external_id = :'number' and brand_id = :'brand'::uuid;
     insert into public.ad_campaigns (ad_account_id, external_id, name, status)
     select a.id, v.x, v.n, v.s from a, (values ('5401', 'E2E54 <b>Winter</b> menu', 'ACTIVE'), ('5402', :'long', 'PAUSED')) v(x, n, s);
     insert into public.ad_metrics_daily (ad_account_id, campaign_id, date, spend, impressions, clicks, results, leads, purchases, revenue)
     select a.id, c.id, (now() at time zone 'Asia/Kolkata')::date - v.ago, v.s, v.i, v.k, v.p, 0, v.p, v.r
     from a cross join (values (1, 100000, 1000, 50, 5, 500000), (2, 900000, 99000, 950, 9, 900000)) v(ago, s, i, k, p, r)
     cross join lateral (select null::uuid as id union all select x.id from public.ad_campaigns x where x.ad_account_id = a.id and x.external_id = '5401') c;
     insert into public.ad_creatives (ad_account_id, external_ad_id, name, format, status, spend_28d, results_28d, ctr_28d, frequency_7d, ctr_change_pct, fatigued)
     select a.id, '5411', 'E2E54 soup reel', 'video', 'active', 500000, 7, 0.9, 3.6, -41, true from a;`,
    { number: NUMBER, brand: BRAND, long: LONG_NAME },
  );
}

const account = (page: Page) => page.locator("tr[data-ad-account]");
const alertsOf = (page: Page) =>
  page.getByRole("region", { name: "Alerts on this account" });

test.describe("F12: performance ads", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  type Session = Awaited<ReturnType<typeof signIn>>;
  let am: Session;
  let lead: Session;
  let worker: Session;
  /** The account's page. */
  let path = "";

  test.beforeAll(async ({ browser, request }) => {
    test.setTimeout(180_000);
    removeData();
    PEOPLE.forEach(unlink);
    addFixtures();
    am = await signIn(browser, request, AM);
    lead = await signIn(browser, request, LEAD);
    worker = await signIn(browser, request, WORKER);
  });

  test.afterAll(async () => {
    for (const session of [am, lead, worker]) await session?.context.close();
    removeData();
    PEOPLE.forEach(unlink);
  });

  test("an account is entered by its digits, and waits for access", async () => {
    const { page } = lead;
    await page.goto(TAB);
    await expect(
      page.getByRole("heading", { name: "No ad accounts" }),
    ).toBeVisible();
    await open(page, "Add an ad account");
    const add = form(page, "Add an ad account");
    await add.getByLabel("Account number").fill(`act_${NUMBER}`);
    await add.getByLabel("Daily cap (₹)").fill("10,000");
    await add.getByLabel("Main objective").selectOption("sales");
    await add.getByRole("button", { name: "Add account" }).click();
    await expect(add).toContainText(
      `Leave out "act_" and enter only the digits: ${NUMBER}.`,
    );
    await expect(add.getByLabel("Daily cap (₹)")).toHaveValue("10,000");
    await add.getByLabel("Account number").fill(NUMBER);
    await add.getByRole("button", { name: "Add account" }).click();
    await expect(page).toHaveURL(/\/agency\/ads\/[0-9a-f-]{36}$/);
    path = new URL(page.url()).pathname;
    await expect(page.locator("[data-last-read]")).toHaveText(
      "Waiting for access. Nothing read yet.",
    );
    await expect(page.locator('[data-now="cap"]')).toContainText(
      "Nothing read yet",
    );
    await expect(page.locator('[data-period="last_7"] td').first()).toHaveText(
      "Nothing read yet",
    );
    await expect(
      page.getByRole("link", { name: /Open in Ads Manager/ }),
    ).toHaveAttribute("href", new RegExp(`act=${NUMBER}$`));

    // The same number again is refused.
    await page.goto(TAB);
    await open(page, "Add an ad account");
    await add.getByLabel("Account number").fill(NUMBER);
    await add.getByRole("button", { name: "Add account" }).click();
    await expect(add.getByRole("alert")).toContainText("already entered");
  });

  test("the Team Lead sets the owner while the sync writes the same row", async () => {
    const { page } = lead;
    await page.goto(path);
    const edit = form(page, "Change the cap, budget and targets");
    await open(page, "Objective, owner and cost targets");
    read(849900);
    await edit.getByLabel("Ads owner").selectOption(WORKER.person);
    await edit.getByRole("button", { name: "Save cap and targets" }).click();
    await expect(edit.getByRole("status").last()).toHaveText("Saved.");
    await expect(page.locator('[data-now="cap"]')).toContainText(
      "₹8,499 of ₹10,000",
    );
    runCapRule();
    await page.reload();
    await expect(alertsOf(page)).toHaveCount(0);
  });

  test("85% of the cap raises an alert, and 100% the next one", async () => {
    const { page } = worker;
    read(850000);
    runCapRule();
    await page.goto(path);
    await expect(page.locator('[data-now="cap"]')).toContainText(
      "85% of the cap",
    );
    await expect(alertsOf(page).getByRole("listitem")).toHaveCount(1);
    await expect(alertsOf(page)).toContainText("Near the daily cap: Meta");
    await expect(alertsOf(page)).toContainText("Medium");

    read(1000000);
    runCapRule();
    await page.reload();
    await expect(page.locator('[data-now="cap"]')).toContainText(
      "100% of the cap: reached",
    );
    await expect(alertsOf(page)).toContainText("Daily cap reached: Meta");
    await expect(alertsOf(page)).toContainText("High");
    // It took the place of the first one: everybody sees one alert.
    await expect(alertsOf(page).getByRole("listitem")).toHaveCount(1);
    await expect(alertsOf(page)).not.toContainText("Near the daily cap");
    // The owner was told of both.
    expect(
      localSql(
        `select count(distinct alert_id) from public.notifications where recipient_id = :'who'::uuid and kind = 'alert_raised';`,
        { who: WORKER.person },
      ),
    ).toBe("2");
    // Its remarks open in the middle of the screen, over this page.
    await alertsOf(page)
      .getByRole("button", { name: /Alert: Daily cap reached: Meta$/ })
      .click();
    await expect(
      page.getByRole("dialog", { name: /Daily cap reached: Meta/ }),
    ).toBeVisible();
    // The Employee does not raise the cap.
    await page.goto(path);
    await expect(form(page, "Change the cap, budget and targets")).toHaveCount(
      0,
    );

    // The Team Lead does, and the alert clears.
    await lead.page.goto(path);
    const edit = form(lead.page, "Change the cap, budget and targets");
    await edit.getByLabel("Daily cap (₹)").fill("20000");
    await edit.getByRole("button", { name: "Save cap and targets" }).click();
    await expect(edit.getByRole("status").last()).toHaveText("Saved.");
    runCapRule();
    await page.goto(path);
    await expect(alertsOf(page)).toHaveCount(0);
  });

  test("results are sum over sum, and a platform's name is only text", async () => {
    addResults();
    const { page } = am;
    await page.goto("/agency/ads");
    // Days of 5.00 and 1.00: together 14,000 for 10,000, so 1.40 and not 3.00.
    await expect(account(page)).toContainText("₹10,000");
    await expect(
      account(page).getByText("1.40×", { exact: true }),
    ).toBeVisible();
    // The brand's line of today, and its accounts below it.
    const line = page.locator(`[data-brand-today="${BRAND}"]`);
    await expect(line).toContainText("₹10,000 / ₹20,000");
    await expect(line).toContainText("Low ROAS");
    await line.getByRole("link", { name: "E2E54 Foods", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`open=${BRAND}#ads-brand$`));
    await expect(
      page
        .getByRole("region", { name: "E2E54 Foods", exact: true })
        .getByRole("img", { name: /^Spend, last 14 days/ }),
    ).toBeVisible();
    // The page of the platform, by the number of the account.
    await page.goto(`/agency/ads/meta?q=${NUMBER}`);
    await expect(page.locator("[data-account-today]")).toHaveCount(1);
    await page.goto(`/agency/ads/google?q=${NUMBER}`);
    await expect(page.locator("[data-account-today]")).toHaveCount(0);
    await page.goto("/agency/ads");
    await expect(page.locator('[data-last-sync="meta"]')).toContainText(
      "last read",
    );
    await page.goto(`${path}?period=yesterday`);
    await expect(page.locator('[data-period="yesterday"]')).toContainText(
      "5.00",
    );
    await expect(page.locator('[data-period="last_7"]')).toContainText("1.40");
    await expect(
      page.getByRole("rowheader", { name: /E2E54 <b>Winter<\/b> menu/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /^Open E2E54 .*Winter.* in Ads Manager/ }),
    ).toHaveAttribute(
      "href",
      new RegExp(`act=${NUMBER}&selected_campaign_ids=5401$`),
    );
    await expect(page.locator("[data-fatigued=true]")).toContainText(
      "Fatigued: seen 3.6 times, CTR down 41%",
    );
    // Two whole days and today; the others did not run or are not known.
    await expect(page.locator("[data-bar]")).toHaveCount(14);
    // The Account Manager changes nothing here, and can ask Studio for a new ad.
    await expect(page.locator("main form")).toHaveCount(1);
  });

  test("Studio is asked once to replace a tired ad", async () => {
    const { page } = am;
    await page.goto(path);
    const ad = page.locator("tr[data-ad]").filter({ hasText: "soup reel" });
    await ad.getByText("Ask Studio to replace").first().click();
    // The agreed day is filled in: the setting, in working days from today.
    await expect(ad.getByLabel("Needed by")).toHaveValue(
      localSql(
        `select private.ad_replacement_day(work.local_date(now()))::text;`,
      ),
    );
    await ad.getByLabel("Needed by").fill("2099-01-05");
    await ad.getByRole("button", { name: "Send to Studio" }).click();
    await expect(ad.locator('[data-asked="requested"]')).toContainText("Asked");
    await expect(ad.getByLabel("Needed by")).toHaveCount(0);
    expect(
      localSql(
        `select count(*) from public.handoffs h join public.ad_creatives c on c.id = h.ad_creative_id
         where h.brand_id = :'brand'::uuid and c.external_ad_id = '5411' and h.status = 'requested';`,
        { brand: BRAND },
      ),
    ).toBe("1");
    // The Team Lead reads the ad, not the Account Manager's handoff: the database refuses a second one.
    await lead.page.goto(path);
    const same = lead.page
      .locator("tr[data-ad]")
      .filter({ hasText: "soup reel" });
    await same.getByText("Ask Studio to replace").first().click();
    await same.getByLabel("Needed by").fill("2099-01-06");
    await same.getByRole("button", { name: "Send to Studio" }).click();
    await expect(same.getByRole("alert")).toContainText("already been asked");
  });

  test("a change, its result, and a tracking check", async () => {
    const { page } = worker;
    await page.goto(path);
    await open(page, "Record a change");
    const add = form(page, "Record a change");
    await add.getByLabel("What was changed").fill("E2E54 budget +10%");
    await add.getByLabel("Why", { exact: true }).fill("ROAS held for a week");
    await add.getByLabel("Expected effect").fill("More orders by Friday");
    await add.getByRole("button", { name: "Record the change" }).click();
    const entry = page.locator("[data-change]");
    await expect(entry).toContainText("E2E54 budget +10%");
    await expect(entry).toContainText(`by ${WORKER.name}`);
    await expect(entry).toContainText("Not written yet");

    // Somebody else adds the result, and cannot rewrite the reason.
    await lead.page.goto(path);
    await open(lead.page, "Write the result");
    const result = form(lead.page, "Write the result");
    await expect(result.getByLabel("Why", { exact: true })).toHaveCount(0);
    await result.getByLabel("Result", { exact: true }).fill("Held at 3.1");
    await result.getByRole("button", { name: "Save entry" }).click();
    await expect(lead.page.locator("[data-change] dl")).toContainText(
      "Held at 3.1",
    );

    await open(page, "Record a tracking check");
    const check = form(page, "Record a tracking check");
    await check.getByRole("button", { name: "Record the check" }).click();
    await expect(check).toContainText("at least one of the three");
    await check.getByLabel("Pixel or tag").selectOption("works");
    await check.getByLabel("Events", { exact: true }).selectOption("broken");
    await check.getByRole("button", { name: "Record the check" }).click();
    const checked = page.locator("[data-check]");
    await expect(checked).toContainText("Does not work");
    await expect(checked).toContainText("Not looked at");

    // A priority campaign makes the next one due a week later.
    await expect(page.locator("[data-next-check]")).toContainText(
      "No check is due",
    );
    await lead.page.goto(path);
    const campaign = lead.page
      .locator("tr[data-campaign]")
      .filter({ hasText: "Winter" });
    await campaign.getByText("Launch plan", { exact: true }).click();
    await campaign.getByLabel(/^Priority campaign/).check();
    await campaign.getByRole("button", { name: "Save plan" }).click();
    await expect(campaign.getByRole("status").last()).toHaveText("Saved.");
    await expect(lead.page.locator("[data-next-check]")).toContainText(
      "The next check is due on",
    );
  });

  test("an archived account leaves the list and comes back", async () => {
    const { page } = lead;
    await page.goto(path);
    await page.getByRole("button", { name: "Archive the account" }).click();
    await expect(page.locator("[data-last-read]")).toContainText("Archived");
    await page.goto(TAB);
    await expect(account(page)).toHaveCount(0);
    await page.getByRole("link", { name: "1 archived account" }).click();
    await expect(account(page)).toHaveCount(1);
    await page.goto(path);
    await page.getByRole("button", { name: "Bring back" }).click();
    await expect(page.locator("[data-last-read]")).toContainText("Read ");
    // Nobody read it meanwhile: no sum until the next night has read it whole.
    await expect(page.locator('[data-period="last_7"] td').first()).toHaveText(
      "The first 35 days are still being read",
    );
  });

  test("the pages pass axe and fit with their forms open, at desktop and 375 px", async () => {
    test.setTimeout(150_000);
    const { page } = lead;
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      for (const [url, ...forms] of [
        ["/agency/ads"],
        ["/agency/ads/meta"],
        ["/agency/ads/new"],
        [TAB, "Add an ad account"],
        [
          path,
          "Objective, owner and cost targets",
          "Spend day by day",
          "Record a change",
          "Write the result",
          "Record a tracking check",
          "Change the brand",
        ],
      ]) {
        await page.goto(url);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        for (const label of forms) await open(page, label);
        await page.waitForLoadState("networkidle");
        await expectNoAxeViolations(page, `${url} at ${viewport.width} px`);
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
          `${url} at ${viewport.width} px scrolls sideways`,
        ).toBeLessThanOrEqual(0);
      }
    }
  });
});
