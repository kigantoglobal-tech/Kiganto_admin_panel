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

// F7 "Working a brand", creating and editing (P2-T10), against local Supabase
// in CI: the Head of Sales adds a brand and edits it, a new name keeps the old
// address, contacts and links are archived and brought back, and the people on
// the brand read health and Account Manager changes in History.
//
// Settings (names only), as f07-brands.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Fixtures of this file: four people (ids e2e40000-...) and one brand. Every
// id, slug, email, name and identity starts with "e2e40", and only those are
// cleaned up. The brand the test adds gets a name of its own per run, because
// brands and people named in the append-only audit_log stay (G-02, G-17) and
// the database refuses a second brand with the same name.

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
  person: `e2e40000-0000-4000-8000-00000000000${n}`,
  email: `e2e40.${key}@kigantoglobal.test`,
  role,
  department: role === "employee" ? "social_media" : "account_management",
  name,
});
const SALES = person(1, "sales", "sales_head", "E2E40 Sales Head");
const FIRST = person(2, "first", "account_manager", "E2E40 First AM");
const SECOND = person(3, "second", "account_manager", "E2E40 Second AM");
const WORKER = person(4, "worker", "employee", "E2E40 Worker");
const PEOPLE = [SALES, FIRST, SECOND, WORKER];

const TAKEN = "E2E40 Taken name";
const RUN = Date.now().toString(36);
const NAME = `E2E40 Snacks ${RUN}`;
const RENAMED = `E2E40 Foods ${RUN}`;
const SLUG = `e2e40-snacks-${RUN}`;
/** As long as an Ads Manager address: History must not scroll sideways at 375 px. */
const LONG_URL = `https://drive.example/e2e40?folder=${"a".repeat(300)}`;

function removeData() {
  localSql(
    `create temp table e2e40_brands as select id from public.brands where slug like 'e2e40-%';
     create temp table e2e40_people as select id from public.people where id::text like 'e2e40000-%';
     delete from public.notifications where recipient_id in (select id from e2e40_people)
        or actor_id in (select id from e2e40_people) or record_id in (select id from e2e40_brands)
        or record_id in (select id from e2e40_people)
        or alert_id in (select id from public.alerts where brand_id in (select id from e2e40_brands));
     delete from public.person_setup_steps where person_id in (select id from e2e40_people);
     delete from public.employee_onboarding_items where person_id in (select id from e2e40_people);
     delete from public.alert_events where alert_id in (select id from public.alerts where brand_id in (select id from e2e40_brands));
     delete from public.alerts where brand_id in (select id from e2e40_brands);
     delete from public.brand_contacts where brand_id in (select id from e2e40_brands);
     delete from public.brand_links where brand_id in (select id from e2e40_brands);
     delete from public.brand_members where brand_id in (select id from e2e40_brands);
     update public.brands set health = null, health_reason = null where id in (select id from e2e40_brands);`,
    {},
  );
}

function unlink(who: (typeof PEOPLE)[number]) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e40-%'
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
     values ('e2e40000-0000-4000-8000-0000000000b1', 'e2e40-taken', :'taken', 'client', 'active', :'am'::uuid, null)
     on conflict (id) do nothing;`,
    { taken: TAKEN, am: FIRST.person },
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
     values ('e2e40-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e40-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  return { context, page };
}

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name });
const open = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).click();
const history = (page: Page) =>
  page.getByRole("list", { name: "History, newest first" });

test.describe("F7: adding and editing a brand", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  type Session = Awaited<ReturnType<typeof signIn>>;
  let sales: Session;
  let first: Session;
  let second: Session;
  let worker: Session;

  test.beforeAll(async ({ browser, request }) => {
    test.setTimeout(180_000);
    removeData();
    PEOPLE.forEach(unlink);
    addFixtures();
    sales = await signIn(browser, request, SALES);
    first = await signIn(browser, request, FIRST);
    second = await signIn(browser, request, SECOND);
    worker = await signIn(browser, request, WORKER);
  });

  test.afterAll(async () => {
    for (const session of [sales, first, second, worker])
      await session?.context.close();
    removeData();
    PEOPLE.forEach(unlink);
  });

  test("the Head of Sales adds a brand; an Account Manager cannot", async () => {
    await first.page.goto("/brands");
    await expect(heading(first.page, "Brands")).toBeVisible();
    await expect(
      first.page.getByText("Add a brand", { exact: true }),
    ).toHaveCount(0);

    const { page } = sales;
    await page.goto("/brands");
    await open(page, "Add a brand");
    const form = page.getByRole("form", { name: "Add a brand" });
    const manager = form.getByLabel("Account Manager", { exact: true });
    // Only people who can hold a brand are offered.
    await expect(
      manager.locator("option", { hasText: SALES.name }),
    ).toHaveCount(0);
    await form.getByLabel("Brand name", { exact: true }).fill(TAKEN);
    await manager.selectOption({ label: FIRST.name });
    await form.getByLabel("Read first (optional)").fill("E2E40 background");
    await form.getByRole("button", { name: "Add brand" }).click();
    await expect(form.getByRole("alert")).toContainText(
      "There is already a brand with this name",
    );
    // What was chosen and typed is still there.
    await expect(manager).toHaveValue(FIRST.person);
    await form.getByLabel("Brand name", { exact: true }).fill(NAME);
    await form.getByRole("button", { name: "Add brand" }).click();
    await form.getByRole("link", { name: `Open ${NAME}` }).click();
    await expect(page).toHaveURL((url) => url.pathname === `/brands/${SLUG}`);
    await expect(heading(page, NAME)).toBeVisible();
    const main = page.getByRole("main");
    await expect(main).toContainText(`Account Manager ${FIRST.name}`);
    await expect(main).toContainText("E2E40 background");
    await expect(main).toContainText("Health not reviewed", {
      ignoreCase: true,
    });
  });

  test("a new name keeps the address, and a new Account Manager takes over", async () => {
    await first.page.goto(`/brands/${SLUG}`);
    await open(first.page, "Edit the brand");
    const own = first.page.getByRole("form", { name: "Edit the brand" });
    await expect(own.getByLabel("Brand name", { exact: true })).toHaveValue(
      NAME,
    );
    await expect(
      own.getByLabel("Account Manager", { exact: true }),
    ).toHaveCount(0);

    const { page } = sales;
    await page.goto(`/brands/${SLUG}`);
    await open(page, "Edit the brand");
    const form = page.getByRole("form", { name: "Edit the brand" });
    await form.getByLabel("Brand name", { exact: true }).fill(RENAMED);
    await form.getByRole("button", { name: "Save brand" }).click();
    await expect(form.getByRole("status")).toHaveText("Saved.");
    await expect(heading(page, RENAMED)).toBeVisible();
    // A second save from the same open form.
    await form
      .getByLabel("Account Manager", { exact: true })
      .selectOption({ label: SECOND.name });
    await form.getByLabel("Client since (optional)").fill("2026-01-05");
    await form.getByRole("button", { name: "Save brand" }).click();
    await expect(page.getByRole("main")).toContainText(
      `Account Manager ${SECOND.name}`,
    );
    await expect(
      form.getByLabel("Account Manager", { exact: true }),
    ).toHaveValue(SECOND.person);

    // Someone else's change arrives while the form is open: nothing is
    // overwritten, and the new values can be loaded (review M-1).
    // (Only a signed-in person's change moves updated_at by itself.)
    localSql(
      `update public.brands set notes = 'E2E40 their notes', updated_at = clock_timestamp() where slug = :'slug';`,
      { slug: SLUG },
    );
    const notes = form.getByLabel("Read first (optional)");
    await notes.fill("E2E40 my notes");
    await form.getByRole("button", { name: "Save brand" }).click();
    await expect(form.getByRole("alert")).toContainText("Nothing was changed.");
    await expect(notes).toHaveValue("E2E40 my notes");
    await form.getByRole("button", { name: "Load the new values" }).click();
    await expect(notes).toHaveValue("E2E40 their notes");
    await notes.fill("E2E40 my notes");
    await form.getByRole("button", { name: "Save brand" }).click();
    await expect(form.getByRole("status")).toHaveText("Saved.");
    await expect(page.locator("#brand-about dl")).toContainText(
      "E2E40 my notes",
    );

    // The first one had the form open: the brand is no longer theirs.
    await own.getByLabel("Read first (optional)").fill("Too late");
    await own.getByRole("button", { name: "Save brand" }).click();
    await expect(own.getByRole("alert")).toContainText("Nothing was changed.");
    await first.page.goto(`/brands/${SLUG}`);
    await expect(
      first.page.getByRole("heading", {
        name: "You do not have access to this brand",
      }),
    ).toBeVisible();

    // The old address still opens it, for the new one.
    await second.page.goto(`/brands/${SLUG}`);
    await expect(heading(second.page, RENAMED)).toBeVisible();
  });

  test("contacts are archived with a successor and brought back from History", async () => {
    const { page } = second;
    await page.goto(`/brands/${SLUG}`);
    const list = page.getByRole("list", { name: "Client contacts" });
    for (const [name, primary] of [
      ["E2E40 Ravi", true],
      ["E2E40 Meera", false],
    ] as const) {
      await page.reload();
      await open(page, "Add a contact");
      const add = page.getByRole("form", { name: "Add a contact" });
      // The first contact of a brand starts as its day-to-day contact.
      await expect(add.getByLabel("Day-to-day contact")).toBeChecked({
        checked: primary,
      });
      await add.getByLabel("Name", { exact: true }).fill(name);
      await add.getByRole("button", { name: "Add contact" }).click();
      await expect(list).toContainText(name);
    }

    await open(page, "Archive E2E40 Ravi");
    const archive = page.getByRole("form", { name: "Archive E2E40 Ravi" });
    await archive
      .getByLabel("New day-to-day contact")
      .selectOption({ label: "E2E40 Meera" });
    await archive.getByRole("button", { name: "Archive contact" }).click();
    await expect(list).not.toContainText("E2E40 Ravi");
    // The result is said in the panel, which has the focus (the form is gone).
    await expect(
      page.locator("#brand-contacts [data-panel-result]"),
    ).toHaveText("E2E40 Ravi is archived and listed in History.");
    await expect(page.locator("#brand-contacts-heading")).toBeFocused();
    // The line of marks: the closed edit form has the words too.
    await expect(
      list
        .getByRole("listitem")
        .filter({ hasText: "E2E40 Meera" })
        .locator("[data-contact-marks]"),
    ).toContainText("Day-to-day contact");

    await open(page, "Archive E2E40 Meera");
    const last = page.getByRole("form", { name: "Archive E2E40 Meera" });
    await last.getByLabel("The brand will have no client contact").check();
    await last.getByRole("button", { name: "Archive contact" }).click();
    await expect(page.getByText("No client contacts yet")).toBeVisible();

    await page.goto(`/brands/${SLUG}?tab=history`);
    await expect(history(page)).toContainText("Contact archived: E2E40 Ravi");
    await page.getByRole("button", { name: "Bring back E2E40 Meera" }).click();
    await expect(history(page)).toContainText(
      "Contact brought back: E2E40 Meera",
    );
    await expect(
      page.getByRole("button", { name: "Bring back E2E40 Meera" }),
    ).toHaveCount(0);
    await page.goto(`/brands/${SLUG}`);
    await expect(list).toContainText("E2E40 Meera");
    await expect(list.locator("[data-contact-marks]")).toContainText(
      "Day-to-day contact",
    );
    await expect(list).not.toContainText("E2E40 Ravi");
  });

  test("an archived link leaves the list and stays in History", async () => {
    const { page } = second;
    await page.goto(`/brands/${SLUG}?tab=links`);
    await open(page, "Add a link");
    const add = page.getByRole("form", { name: "Add a link" });
    await add.getByLabel("Name (optional)").fill("E2E40 creatives");
    await add.getByLabel("Address").fill(LONG_URL);
    await add.getByRole("button", { name: "Add link" }).click();
    const link = page
      .getByRole("list", { name: /^Links of / })
      .getByRole("link", { name: /E2E40 creatives/ });
    await expect(link).toBeVisible();
    await open(page, "Archive E2E40 creatives");
    await page.getByRole("button", { name: "Archive link" }).click();
    await expect(link).toHaveCount(0);
    await page.goto(`/brands/${SLUG}?tab=history`);
    await expect(history(page)).toContainText("Link archived: E2E40 creatives");
    await expect(history(page)).toContainText(LONG_URL);
  });

  test("someone on the brand reads its changes in History and changes nothing", async () => {
    const { page: am } = second;
    await am.goto(`/brands/${SLUG}`);
    await open(am, "Review health");
    const review = am.getByRole("form", { name: "Review the brand's health" });
    await review.getByRole("radio", { name: "Amber" }).check();
    await review.getByLabel("Reason").fill("E2E40 late approvals");
    await review.getByRole("button", { name: "Save review" }).click();
    await expect(review.getByRole("status")).toHaveText("Saved.");
    localSql(
      `insert into public.brand_members (brand_id, person_id, role_on_brand, department_id)
       select b.id, p.id, 'executor', p.department_id
       from public.brands b, public.people p where b.slug = :'slug' and p.id = :'worker'::uuid;`,
      { slug: SLUG, worker: WORKER.person },
    );

    const { page } = worker;
    await page.goto(`/brands/${SLUG}?tab=history`);
    const list = history(page);
    await expect(list.locator('[data-history="health"]')).toContainText(
      "Health changed from not set to amber",
    );
    await expect(list.locator('[data-history="health"]')).toContainText(
      "E2E40 late approvals",
    );
    await expect(list.locator('[data-history="manager"]')).toContainText(
      `Account Manager changed from ${FIRST.name} to ${SECOND.name}`,
    );
    await expect(list).toContainText("Contact archived: E2E40 Ravi");
    await expect(page.getByRole("button", { name: /^Bring back/ })).toHaveCount(
      0,
    );
    // Nothing else of the audit log: the changed notes and name are not events.
    await expect(list).not.toContainText("E2E40 background");
    await page.goto(`/brands/${SLUG}`);
    await expect(heading(page, RENAMED)).toBeVisible();
    for (const words of ["Edit the brand", "Archive E2E40 Meera"])
      await expect(page.getByText(words, { exact: true })).toHaveCount(0);
  });

  test("the open forms pass axe and fit, at desktop and 375 px", async () => {
    test.setTimeout(120_000);
    const { page } = sales;
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      for (const [path, ...forms] of [
        ["/brands", "Add a brand"],
        [`/brands/${SLUG}`, "Edit the brand", "Archive E2E40 Meera"],
        [`/brands/${SLUG}?tab=history`],
      ]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        for (const label of forms) await open(page, label);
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
