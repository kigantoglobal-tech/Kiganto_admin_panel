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

// F23 "Competitors and budget planning" (P3-T10), against local Supabase in
// CI: a competitor is added, counted by hand, archived and brought back; the
// Monday job opens empty weeks that read "not counted"; a recommendation is
// tracked to done; a budget plan is drafted, approved as it was seen, and a
// change needs a new approval. No live site is called (G-12): the links to
// the two ad libraries are read, never opened.
//
// Settings (names only), as f07-brands.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Fixtures of this file: three people (ids e2e59000-...) and one brand. Every
// id, slug, email, name and identity starts with "e2e59", and only those are
// cleaned up. Brands and people named in the append-only audit_log stay (G-02).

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
  person: `e2e59000-0000-4000-8000-00000000000${n}`,
  email: `e2e59.${key}@kigantoglobal.test`,
  role,
  department:
    role === "account_manager" ? "account_management" : "social_media",
  name,
});
const AM = person(1, "am", "account_manager", "E2E59 Account Manager");
const LEAD = person(2, "lead", "team_lead", "E2E59 Team Lead");
const WORKER = person(3, "worker", "employee", "E2E59 Worker");
const PEOPLE = [AM, LEAD, WORKER];

const BRAND = "e2e59000-0000-4000-8000-0000000000b1";
const LONG_NAME = `E2E59${"w".repeat(60)}`;
const COMPETITORS = "/brands/e2e59-foods?tab=competitors";
const BUDGET = "/brands/e2e59-foods?tab=budget";

function removeData() {
  localSql(
    `delete from public.budget_plans where brand_id = :'brand'::uuid;
     delete from public.recommendations where brand_id = :'brand'::uuid;
     delete from public.competitor_snapshots where competitor_id in
       (select id from public.competitors where brand_id = :'brand'::uuid);
     delete from public.competitors where brand_id = :'brand'::uuid;
     delete from public.notifications where recipient_id::text like 'e2e59000-%' or record_id = :'brand'::uuid;
     delete from public.person_setup_steps where person_id::text like 'e2e59000-%';
     delete from public.employee_onboarding_items where person_id::text like 'e2e59000-%';
     delete from public.brand_members where brand_id = :'brand'::uuid;`,
    { brand: BRAND },
  );
}

function unlink(who: (typeof PEOPLE)[number]) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e59-%'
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
     values (:'brand', 'e2e59-foods', 'E2E59 Foods', 'client', 'active', :'am'::uuid, null)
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
     values ('e2e59-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e59-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  return { context, page };
}

const open = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).click();
/** "Edit", "Archive" and the like of one competitor. */
const openOf = (row: Locator, label: string) =>
  row.getByText(label, { exact: true }).click();
const form = (page: Page, name: string) =>
  page.getByRole("form", { name, exact: true });
const competitor = (page: Page, name: string) =>
  page
    .locator("[data-competitor]")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
const plan = (page: Page) => page.locator("[data-budget-plan]");

test.describe("F23: competitors and budget plans", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  type Session = Awaited<ReturnType<typeof signIn>>;
  let am: Session;
  let lead: Session;
  let worker: Session;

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

  test("a competitor is added, and an uncounted week never reads 0", async () => {
    const { page } = am;
    await page.goto(COMPETITORS);
    await expect(
      page.getByRole("heading", { name: "No competitors yet" }),
    ).toBeVisible();
    await open(page, "Add a competitor");
    const add = form(page, "Add a competitor");
    await add.getByLabel("Competitor", { exact: true }).fill("E2E59 Rival");
    await add.getByLabel("Meta page id (optional)").fill("rival");
    await add.getByRole("button", { name: "Add competitor" }).click();
    await expect(add).toContainText("Enter the page id");
    await expect(add.getByLabel("Competitor", { exact: true })).toHaveValue(
      "E2E59 Rival",
    );
    await add
      .getByLabel("Meta page id (optional)")
      .fill(
        "https://www.facebook.com/ads/library/?country=IN&view_all_page_id=5900000001",
      );
    await add.getByRole("button", { name: "Add competitor" }).click();

    const rival = competitor(page, "E2E59 Rival");
    await expect(rival.locator("[data-week]")).toContainText("not counted yet");
    await expect(
      rival.getByRole("link", { name: /^Meta Ad Library/ }),
    ).toHaveAttribute("href", /view_all_page_id=5900000001/);
    await expect(
      rival.getByRole("link", { name: /^Google Ads Transparency Center/ }),
    ).toHaveAttribute("href", /^https:\/\/adstransparency\.google\.com\//);
    await expect(
      rival.getByRole("button", { name: /competitor: E2E59 Rival/ }),
    ).toHaveCount(1);
  });

  test("someone on the brand counts this week over the empty row of the job", async () => {
    // As the Monday job leaves it, and an earlier week nobody counted.
    localSql(
      `insert into public.competitor_snapshots (competitor_id, captured_on)
       select c.id, d from public.competitors c,
         unnest(array[private.this_monday(), private.this_monday() - 7]) d
       where c.brand_id = :'brand'::uuid;`,
      { brand: BRAND },
    );
    const { page } = worker;
    await page.goto(COMPETITORS);
    const rival = competitor(page, "E2E59 Rival");
    await expect(rival.locator("[data-week]")).toContainText("not counted yet");
    await expect(
      page.getByText("Add a competitor", { exact: true }),
    ).toHaveCount(0);
    await expect(rival.getByText("Edit", { exact: true })).toHaveCount(0);
    await openOf(rival, "Count this week");
    const counts = form(page, "Count this week for E2E59 Rival");
    await counts.getByLabel("Active Meta ads").fill("0");
    await counts.getByLabel("Reels", { exact: true }).check();
    await counts.getByRole("button", { name: "Save this week" }).click();
    await expect(counts.getByRole("status")).toHaveText("Saved.");
    const week = rival.locator("[data-week]");
    await expect(week).toContainText("Meta: 0");
    await expect(week).toContainText("Google: not counted yet");
    await expect(week).toContainText("Reels");
    await expect(rival.locator("[data-counted]")).toContainText(WORKER.name);
    await openOf(rival, "Earlier weeks");
    await expect(rival.locator("table tbody tr")).toContainText("Not counted");
  });

  test("an archived competitor keeps its counts and comes back", async () => {
    const { page } = lead;
    await page.goto(COMPETITORS);
    await openOf(competitor(page, "E2E59 Rival"), "Archive");
    await form(page, "Archive E2E59 Rival")
      .getByRole("button", { name: "Archive competitor" })
      .click();
    await expect(
      page.getByText(
        "E2E59 Rival is archived. It is listed under Archived competitors.",
        { exact: true },
      ),
    ).toBeVisible();
    await open(page, "Archived competitors");
    await page.getByRole("button", { name: "Bring back E2E59 Rival" }).click();
    await expect(
      competitor(page, "E2E59 Rival").locator("[data-week]"),
    ).toContainText("Meta: 0");
  });

  test("a recommendation is tracked to done", async () => {
    const { page } = lead;
    await page.goto(COMPETITORS);
    const add = form(page, "Add a recommendation");
    await add
      .getByLabel("What should E2E59 Foods change?")
      .fill("E2E59 more reels");
    await add
      .getByLabel("Where it comes from (optional)")
      .selectOption("competitor");
    await add.getByRole("button", { name: "Add recommendation" }).click();
    const openList = page.getByRole("list", { name: "Open recommendations" });
    await expect(openList).toContainText("E2E59 more reels");
    await open(page, "Update: E2E59 more reels");
    const update = form(page, "Update the recommendation");
    await update.getByLabel("Status", { exact: true }).selectOption("done");
    await update.getByRole("button", { name: "Save recommendation" }).click();
    await expect(page.getByText(/^Saved as done\./)).toBeVisible();
    await expect(openList).toHaveCount(0);
    await open(page, "Done and rejected recommendations");
    await expect(
      page.getByRole("list", { name: "Done and rejected recommendations" }),
    ).toContainText("E2E59 more reels");
  });

  test("a plan has to make 100%, and its amounts add up", async () => {
    const { page } = lead;
    await page.goto(BUDGET);
    const add = form(page, "Add a plan");
    await add.getByLabel("Month", { exact: true }).fill("2031-01");
    await add.getByLabel("Budget for the month (₹)").fill("1,00,000");
    const shares = add.getByLabel("Share (%)");
    const reasons = add.getByLabel("Why this share");
    await shares.nth(0).fill("33.33");
    await reasons.nth(0).fill("E2E59 sales");
    await shares.nth(1).fill("60");
    await reasons.nth(1).fill("E2E59 search");
    await add.getByRole("button", { name: "Add plan" }).click();
    await expect(add).toContainText(
      "The shares add up to 93.33%. Make them 100%.",
    );
    await expect(reasons.nth(0)).toHaveValue("E2E59 sales");
    await shares.nth(1).fill("66.67");
    await expect(add).toContainText("₹33,330 for the month");
    await add.getByRole("button", { name: "Add plan" }).click();
    await expect(plan(page)).toContainText("January 2031");
    await expect(plan(page)).toContainText("₹66,670");
    await expect(plan(page)).toHaveAttribute("data-budget-plan", "draft");
    // The Team Lead does not approve.
    await expect(
      page.getByRole("button", { name: /^Approve the plan/ }),
    ).toHaveCount(0);
  });

  test("an approval covers only the plan that was seen, and a change needs a new one", async () => {
    const { page } = am;
    await page.goto(BUDGET);
    const approve = page.getByRole("button", {
      name: "Approve the plan for January 2031",
    });
    await expect(approve).toBeVisible();

    // The Team Lead changes it while the Account Manager's page is open.
    await lead.page.goto(BUDGET);
    await open(lead.page, "Change the plan for January 2031");
    const edit = form(lead.page, "Change the plan");
    await edit.getByLabel("Budget for the month (₹)").fill("200000");
    await edit.getByRole("button", { name: "Save plan" }).click();
    await expect(edit.getByRole("status").last()).toHaveText("Saved.");

    await approve.click();
    await expect(plan(page)).toContainText("changed while this page was open");
    await expect(plan(page)).toContainText("₹2,00,000");
    await expect(plan(page)).toHaveAttribute("data-budget-plan", "draft");
    await page
      .getByRole("button", { name: "I have read the changed plan" })
      .click();
    await approve.click();
    await expect(plan(page)).toHaveAttribute("data-budget-plan", "approved");
    await expect(plan(page)).toContainText(`by ${AM.name}`);

    // The form the Team Lead still has open is older than the approval.
    await edit.getByLabel("Budget for the month (₹)").fill("300000");
    await edit.getByRole("button", { name: "Save plan" }).click();
    await expect(edit.getByRole("alert")).toContainText("Nothing was changed.");
    await edit.getByRole("button", { name: "Load the new values" }).click();
    // The load is a page refresh: wait for the stored total.
    await expect(edit.getByLabel("Budget for the month (₹)")).toHaveValue(
      "200000",
    );
    await edit.getByLabel("Budget for the month (₹)").fill("300000");
    await edit.getByRole("button", { name: "Save plan" }).click();
    await expect(edit.getByRole("status").last()).toHaveText("Saved.");
    await expect(plan(lead.page)).toContainText("₹3,00,000");
    await expect(plan(lead.page)).toHaveAttribute("data-budget-plan", "draft");
    await expect(plan(lead.page)).toContainText("Not approved");
  });

  test("someone on the brand reads the plan and changes nothing", async () => {
    const { page } = worker;
    await page.goto(BUDGET);
    await expect(plan(page)).toContainText("₹3,00,000");
    for (const words of ["Add a plan", "Change the plan for January 2031"])
      await expect(page.getByText(words, { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /^Approve the plan/ }),
    ).toHaveCount(0);
  });

  test("both tabs pass axe and fit with their forms open, at desktop and 375 px", async () => {
    test.setTimeout(120_000);
    // One very long word must not widen the page (review L-4).
    localSql(
      `insert into public.competitors (brand_id, name) values (:'brand'::uuid, :'name');`,
      { brand: BRAND, name: LONG_NAME },
    );
    const { page } = am;
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      for (const [path, ...forms] of [
        [
          COMPETITORS,
          "Add a competitor",
          "Count this week: E2E59 Rival",
          "Earlier weeks: E2E59 Rival",
          "Edit: E2E59 Rival",
          `Edit: ${LONG_NAME}`,
          `Archive: ${LONG_NAME}`,
          `Count this week: ${LONG_NAME}`,
          "Done and rejected recommendations",
        ],
        [BUDGET, "Change the plan for January 2031"],
      ]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        // "Edit: Rival" is the name of a button that shows "Edit".
        for (const label of forms)
          await (
            label.includes(": ")
              ? page.locator(`summary[aria-label="${label}"]`)
              : page.getByText(label, { exact: true })
          ).click();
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
