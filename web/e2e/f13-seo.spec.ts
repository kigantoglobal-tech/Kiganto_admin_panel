import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// P3-T06 SEO (docs/02 F13), against local Supabase: the SEO Team Lead adds a
// brand's website with its Google properties; the employee adds a keyword and
// an issue; the Team Lead sets the target, the owner and the due date; the
// numbers arrive as the sync writes them (no call to Google); the employee
// fixes the issue; the Account Manager reads it all on the brand's SEO tab.
// Then every page passes axe at desktop and 375 px.
//
// Settings (names only), as f09-f22-registers.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People and brand: fixtures of this file (ids e2e56000-...), because the seed
// has nobody in the SEO department. Each person signs in BEFORE it is
// linked, as in shell.spec.ts. Identity ids start with "e2e56-". Cleanup
// (afterAll, local database only) removes this file's rows only; the
// append-only audit_log names the fixtures, so people it names stay, exited
// and unlinked.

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
  role: "team_lead" | "employee" | "account_manager";
  department: string;
  name: string;
  display: string;
}

const LEAD: Person = {
  person: "e2e56000-0000-4000-8000-000000000001",
  email: "e2e56.lead@kigantoglobal.test",
  role: "team_lead",
  department: "seo",
  name: "E2E56 SEO Lead Fixture",
  display: "E2E56 Lead",
};
const WORKER: Person = {
  person: "e2e56000-0000-4000-8000-000000000002",
  email: "e2e56.worker@kigantoglobal.test",
  role: "employee",
  department: "seo",
  name: "E2E56 SEO Worker Fixture",
  display: "E2E56 Worker",
};
const AM: Person = {
  person: "e2e56000-0000-4000-8000-000000000003",
  email: "e2e56.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E56 Account Fixture",
  display: "E2E56 Account",
};
const EVERYONE = [LEAD, WORKER, AM];
const BRAND = {
  id: "e2e56000-0000-4000-8000-0000000000b1",
  slug: "e2e56-seo",
  name: "E2E56 SEO Brand",
};
const BASE = "/agency/seo";
const SITE = "e2e56-shop.test";
const KEYWORD = "e2e56 festive snacks";
const ISSUE = "E2E56 pages load slowly";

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
                                manager_id, employment_status)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id,
            case when :'role' = 'employee' then :'lead'::uuid end, 'active'
     from public.departments d where d.code = :'dept'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      dept: who.department,
      lead: LEAD.person,
    },
  );
}

/** The fixture brand: managed by AM, with the SEO lead and worker on it. */
function addBrand() {
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id)
     values (:'brand'::uuid, :'slug'::text, :'name'::text, 'client', 'active', :'am'::uuid)
     on conflict (id) do update set account_manager_id = excluded.account_manager_id, status = 'active';
     insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
     values (:'brand'::uuid, :'am'::uuid, 'account_manager'::public.member_role, current_date - 30),
            (:'brand'::uuid, :'lead'::uuid, 'team_lead'::public.member_role, current_date - 30),
            (:'brand'::uuid, :'worker'::uuid, 'executor'::public.member_role, current_date - 30);`,
    {
      brand: BRAND.id,
      slug: BRAND.slug,
      name: BRAND.name,
      am: AM.person,
      lead: LEAD.person,
      worker: WORKER.person,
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
     values ('e2e56-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e56-' || :'user',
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

/** What this file leaves in business tables: only rows of its own brand. */
function removeData() {
  const own = `(select id from public.seo_sites where brand_id = :'brand'::uuid)`;
  localSql(
    `delete from public.seo_issues where site_id in ${own};
     delete from public.seo_keywords where site_id in ${own};
     delete from public.seo_metrics_daily where site_id in ${own};
     delete from public.seo_sites where brand_id = :'brand'::uuid;
     delete from public.brand_members where brand_id = :'brand'::uuid;
     delete from public.brands where id = :'brand'::uuid
       and not exists (select 1 from public.alerts where brand_id = :'brand'::uuid);`,
    { brand: BRAND.id },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e56-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.notifications where recipient_id = :'person'::uuid;
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person' or record_id = :'person')
       and not exists (select 1 from public.brands where account_manager_id = :'person')
       and not exists (select 1 from public.people where manager_id = :'person');
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';`,
    { person: who.person, email: who.email },
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2F");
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

const form = (page: Page, name: string): Locator =>
  page.getByRole("form", { name, exact: true });

async function save(target: Locator, button: string) {
  await target.getByRole("button", { name: button, exact: true }).click();
  await expect(
    target.getByRole("status").filter({ hasText: "Saved." }),
  ).toBeVisible();
}

/**
 * What a night's run of sync-seo stores, through its own functions: 60 days
 * to three days ago, the position better in the last 28; the keyword at 8;
 * no visits yet.
 */
function syncSearchConsole() {
  localSql(
    `select public.seo_sync_write(s.id, 'search_console', s.gsc_property, s.domain,
              (select jsonb_agg(jsonb_build_object('kind', 'day', 'date', d.day, 'clicks', 100, 'impressions', 1000,
                                                   'position', case when d.n < 28 then 3 else 8 end))
               from (select n, work.local_date(now()) - 3 - n as day from generate_series(0, 59) n) d)
              || jsonb_build_object('kind', 'keyword', 'keyword', :'keyword'::text, 'position', 8.25,
                                    'checked_on', work.local_date(now()) - 3))
     from public.seo_sites s where s.domain = :'site'::text;
     select public.seo_sync_done(id, 'search_console', gsc_property, domain, now()) from public.seo_sites where domain = :'site'::text;`,
    { keyword: KEYWORD, site: SITE },
  );
}

async function fitsTheScreen(page: Page, path: string) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
    `${path} scrolls sideways`,
  ).toBe(true);
}

test.describe("F13 SEO", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeData();
    for (const who of [...EVERYONE].reverse()) unlink(who);
    for (const who of EVERYONE) addFixture(who);
    addBrand();
  });
  test.afterAll(() => {
    removeData();
    for (const who of [...EVERYONE].reverse()) unlink(who);
  });

  test("from a new website to its numbers and a fixed issue", async ({
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    const lead = await newPage(browser);
    const worker = await newPage(browser);
    const am = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(worker, request, WORKER);
    await signInAndLink(am, request, AM);
    const [yesterday, month] = localSql(
      `select concat_ws(' ', work.local_date(now()) - 1, to_char(work.local_date(now()), 'YYYY-MM'));`,
    ).split(" ");

    // 1. The Team Lead adds the website. Another website's property is
    // refused, and what was chosen stays.
    await lead.goto(BASE);
    await lead.getByRole("link", { name: "Add website", exact: true }).click();
    const adding = form(lead, "Add website");
    const brand = adding.getByLabel("Brand", { exact: true });
    await brand.selectOption({ label: BRAND.name });
    await adding
      .getByLabel("Website", { exact: true })
      .fill(`https://www.${SITE}/`);
    const property = adding.getByLabel("Search Console property (optional)", {
      exact: true,
    });
    await property.fill("sc-domain:e2e56-other.test");
    await adding
      .getByLabel("Google Analytics property ID (optional)", { exact: true })
      .fill("560000001");
    await adding
      .getByRole("button", { name: "Add website", exact: true })
      .click();
    await expect(
      adding.getByText("This property belongs to another website.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(brand).toHaveValue(BRAND.id);
    await property.fill(`sc-domain:${SITE}`);
    await adding
      .getByRole("button", { name: "Add website", exact: true })
      .click();
    await expect(lead).toHaveURL(/\/agency\/seo\/sites\/[0-9a-f-]{36}$/);
    const sitePath = new URL(lead.url()).pathname;
    await expect(
      lead.getByRole("heading", { level: 1, name: SITE, exact: true }),
    ).toBeVisible();
    await expect(lead.getByText("Not read yet", { exact: true })).toHaveCount(
      2,
    );
    await expect(
      lead.getByText("No data yet", { exact: true }).first(),
    ).toBeVisible();

    // 2. The employee adds a keyword and an issue, without the Team Lead's fields.
    await worker.goto(sitePath);
    await expect(form(worker, "Change the website")).toHaveCount(0);
    const keyword = form(worker, "Add a keyword");
    await expect(
      keyword.getByLabel("Target position", { exact: true }),
    ).toHaveCount(0);
    await keyword
      .getByLabel("Keyword", { exact: true })
      .fill("  E2E56  Festive Snacks ");
    await save(keyword, "Add keyword");
    const issue = form(worker, "Add an issue");
    await issue.getByLabel("What is wrong", { exact: true }).fill(ISSUE);
    await save(issue, "Add issue");
    await worker.reload();
    await expect(
      worker.getByRole("link", { name: KEYWORD, exact: true }),
    ).toBeVisible();

    // 3. The Team Lead sets the target, and who fixes the issue by when.
    await lead.reload();
    await lead.getByRole("link", { name: KEYWORD, exact: true }).click();
    await expect(lead).toHaveURL(/\/agency\/seo\/keywords\/[0-9a-f-]{36}$/);
    const keywordPath = new URL(lead.url()).pathname;
    const target = form(lead, "Change the keyword");
    await target.getByLabel("Target position", { exact: true }).fill("5");
    await save(target, "Save keyword");
    await lead.goto(sitePath);
    await lead.getByRole("link", { name: ISSUE, exact: true }).click();
    await expect(lead).toHaveURL(/\/agency\/seo\/issues\/[0-9a-f-]{36}$/);
    const issuePath = new URL(lead.url()).pathname;
    const plan = form(lead, "Change the issue");
    await plan
      .getByLabel("Owner (optional)", { exact: true })
      .selectOption({ label: WORKER.display });
    await plan.getByLabel("Due (optional)", { exact: true }).fill(yesterday);
    await plan
      .getByLabel("Agreed for the month (optional)", { exact: true })
      .fill(month);
    await plan.getByLabel("Priority for that month", { exact: true }).check();
    await save(plan, "Save issue");

    // 4. A night later: the numbers with their date. 3 is better than 8.
    syncSearchConsole();
    await lead.goto(BASE);
    const row = lead
      .getByRole("table", { name: "Websites, the last 28 days with data" })
      .getByRole("row")
      .filter({ hasText: SITE });
    await expect(row.getByText("2,800", { exact: true })).toBeVisible();
    await expect(
      row.getByText("average position 3.0", { exact: true }),
    ).toBeVisible();
    await expect(row.locator('[data-change="same"]')).toHaveText(
      "The same, was 2,800",
    );
    await expect(row.getByText("1 overdue", { exact: true })).toBeVisible();
    // The issue the month is about is the next action; the tools open from the row.
    await expect(
      row.getByRole("link", { name: ISSUE, exact: true }),
    ).toBeVisible();
    await expect(
      row.getByRole("link", { name: /^Search Console/ }),
    ).toHaveAttribute("href", /resource_id=sc-domain%3A/);
    // The website's own page has the other numbers, and a bar for each day.
    await row.getByRole("link", { name: SITE, exact: true }).click();
    const numbers = lead.getByRole("region", {
      name: "Last 28 days",
      exact: true,
    });
    await expect(
      numbers.getByText("Better, was 8.0", { exact: true }),
    ).toBeVisible();
    // Google Analytics was not read: no data, not 0.
    await expect(numbers.getByText("No data yet", { exact: true })).toHaveCount(
      3,
    );
    await expect(
      lead.getByRole("region", { name: "Clicks, day by day", exact: true }),
    ).toBeVisible();
    await lead.goto(`${BASE}?tab=keywords&state=below`);
    await expect(
      lead
        .getByRole("row")
        .filter({ hasText: KEYWORD })
        .getByText("Below target", { exact: true }),
    ).toBeVisible();

    // 5. Overdue, on the employee's own list, until it is fixed.
    await worker.goto(`${BASE}?tab=issues&state=overdue`);
    await worker.getByRole("link", { name: ISSUE, exact: true }).click();
    const fixing = form(worker, "Change the issue");
    await fixing.getByLabel("Status", { exact: true }).selectOption("fixed");
    await save(fixing, "Save issue");
    await worker.goto(`${BASE}?tab=issues&state=overdue`);
    await expect(
      worker.getByRole("link", { name: ISSUE, exact: true }),
    ).toHaveCount(0);
    await worker.goto(`${BASE}?tab=issues&state=closed`);
    await expect(
      worker.getByRole("link", { name: ISSUE, exact: true }),
    ).toBeVisible();

    // 6. A page opened before a change: the save is refused, what was typed
    // stays, and the new values can be loaded.
    const second = await lead.context().newPage();
    await second.goto(keywordPath);
    await lead.goto(keywordPath);
    const now = form(lead, "Change the keyword");
    await now.getByLabel("Target position", { exact: true }).fill("10");
    await save(now, "Save keyword");
    const old = form(second, "Change the keyword");
    const oldTarget = old.getByLabel("Target position", { exact: true });
    await oldTarget.fill("1");
    await old
      .getByRole("button", { name: "Save keyword", exact: true })
      .click();
    await expect(old.getByRole("alert")).toContainText(
      "Somebody changed this since you opened the form",
    );
    await expect(oldTarget).toHaveValue("1");
    await old
      .getByRole("button", { name: "Load the new values", exact: true })
      .click();
    await expect(oldTarget).toHaveValue("10");
    await second.close();

    // 7. The Account Manager reads the brand's SEO tab, and changes nothing.
    await am.goto(`/brands/${BRAND.slug}?tab=seo`);
    await expect(
      am.getByRole("heading", { level: 2, name: "SEO", exact: true }),
    ).toBeVisible();
    await am.getByRole("link", { name: SITE, exact: true }).click();
    await expect(am).toHaveURL(sitePath);
    // By role: the brand's page stays in the document, hidden, with the same number.
    await expect(
      am
        .getByRole("region", { name: "Last 28 days", exact: true })
        .getByText("2,800", { exact: true }),
    ).toBeVisible();
    await expect(form(am, "Add a keyword")).toHaveCount(0);
    await expect(form(am, "Change the website")).toHaveCount(0);

    // A property that is taken off takes its numbers along; the page asks first.
    await lead.goto(sitePath);
    const change = form(lead, "Change the website");
    await change
      .getByLabel("Google Analytics property ID (optional)", { exact: true })
      .fill("");
    await change
      .getByRole("button", { name: "Save website", exact: true })
      .click();
    await expect(change.getByRole("alert")).toContainText(
      "Empty Google Analytics' numbers for this website?",
    );
    await change
      .getByRole("button", { name: "Yes, empty them and save", exact: true })
      .click();
    await expect(
      change.getByRole("status").filter({ hasText: "Saved." }),
    ).toBeVisible();

    // 8. axe on every page, and no sideways scroll at 375 px.
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await lead.setViewportSize(viewport);
      for (const path of [
        ...["sites", "keywords", "issues&state=closed"].map(
          (tab) => `${BASE}?tab=${tab}`,
        ),
        `${BASE}/sites/new`,
        sitePath,
        keywordPath,
        issuePath,
        `/brands/${BRAND.slug}?tab=seo`,
      ]) {
        await lead.goto(path);
        await expect(lead.getByRole("heading", { level: 1 })).toBeVisible();
        await lead.waitForLoadState("networkidle");
        await expectNoAxeViolations(lead, `${path} at ${viewport.width} px`);
        if (viewport.width === 375) await fitsTheScreen(lead, path);
      }
    }
  });
});
