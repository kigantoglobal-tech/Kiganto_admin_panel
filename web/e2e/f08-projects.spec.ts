import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// P5 Projects (S-6, S-12, S-13, S-18; Q-33), docs/02 F8, against local Supabase:
//   an SEO Team Lead adds a project of their department with the five steps,
//   whose days come from its start and target end, moves it, reviews its health
//   and adds a member. The brand's Account Manager has the way to New project,
//   must choose a brand, and finds the Influencers and Studio tabs. Someone from
//   Tech who may not see the project can ask for access. Axe and 375 px.
//
// Settings (names only), as f26-tech.spec.ts. People, brand and projects are
// this file's own (ids e2e73000-..., names E2E73); afterAll removes them.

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
  role: "account_manager" | "team_lead" | "employee";
  department: string;
  name: string;
  display: string;
}
const fixture = (
  n: number,
  role: Person["role"],
  department: string,
  word: string,
): Person => ({
  person: `e2e73000-0000-4000-8000-00000000000${n}`,
  email: `e2e73.${word.toLowerCase()}@kigantoglobal.test`,
  role,
  department,
  name: `E2E73 ${word} Fixture`,
  display: `E2E73 ${word}`,
});
const LEAD = fixture(1, "team_lead", "seo", "Lead");
const WRITER = fixture(2, "employee", "seo", "Writer");
const AM = fixture(3, "account_manager", "account_management", "Account");
const OUTSIDER = fixture(4, "employee", "tech", "Outsider");
const EVERYONE = [LEAD, WRITER, AM, OUTSIDER];
const BRAND = {
  id: "e2e73000-0000-4000-8000-0000000000b1",
  slug: "e2e73-brand",
  name: "E2E73 Brand",
};
const PROJECT = "E2E73 Search growth";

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

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e73-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e73-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e73-%'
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
    `create temp table e2e73_projects as
       select id from public.projects where name like 'E2E73 %';
     delete from public.notifications where recipient_id::text like 'e2e73000-%'
        or record_id in (select id from e2e73_projects);
     delete from public.access_requests where person_id::text like 'e2e73000-%';
     delete from public.milestones where project_id in (select id from e2e73_projects);
     delete from public.project_members where project_id in (select id from e2e73_projects);
     delete from public.projects where id in (select id from e2e73_projects);
     delete from public.brands where id = :'brand'::uuid
       and not exists (select 1 from public.alerts where brand_id = :'brand'::uuid);`,
    { brand: BRAND.id },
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

const form = (page: Page, name: string) =>
  page.getByRole("form", { name, exact: true });

/** At 375 px only a table's own box may scroll sideways, never the page. */
async function expectFitsPhone(page: Page, path: string) {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const wider = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(wider, `${path} scrolls sideways at 375 px`).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page, `${path} at 375 px`);
  await page.setViewportSize({ width: 1280, height: 900 });
}

const projectState = () =>
  localSql(
    `select concat_ws('|', d.code, p.status, p.health, p.health_reason, (select string_agg(m.name || ' ' || to_char(m.due_on, 'DD'), ', ' order by m.due_on, m.created_at)
                                                       from public.milestones m where m.project_id = p.id))
     from public.projects p join public.departments d on d.id = p.department_id where p.name = :'name';`,
    { name: PROJECT },
  );

test.describe("F8 projects of every department", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
    for (const who of EVERYONE) addFixture(who);
    localSql(
      `insert into public.brands (id, slug, name, kind, status, account_manager_id)
       values (:'brand'::uuid, :'slug', :'name', 'client', 'active', :'am'::uuid)
       on conflict (id) do update set account_manager_id = excluded.account_manager_id, status = 'active';`,
      {
        brand: BRAND.id,
        slug: BRAND.slug,
        name: BRAND.name,
        am: AM.person,
      },
    );
  });
  test.afterAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
  });

  test("a Team Lead adds one with the five steps and runs it; the Account Manager may add one; others ask for access", async ({
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    const lead = await newPage(browser);
    const am = await newPage(browser);
    const outsider = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(am, request, AM);
    await signInAndLink(outsider, request, OUTSIDER);

    // 1. The five steps are ticked, and their days follow the start and the end.
    await lead.goto("/projects");
    await lead.getByRole("link", { name: "New project", exact: true }).click();
    await expect(lead).toHaveURL("/projects/new");
    const add = form(lead, "New project");
    await expect(add.getByLabel("Department", { exact: true })).toHaveValue(
      "seo",
    );
    await add.getByLabel("Project name", { exact: true }).fill(PROJECT);
    await add
      .getByLabel("What it is", { exact: true })
      .selectOption({ label: "Campaign" });
    await add
      .getByLabel("Project owner", { exact: true })
      .selectOption({ label: LEAD.display });
    await expect(
      add.getByRole("checkbox", { name: "Start with the five steps" }),
    ).toBeChecked();
    await add
      .getByLabel("Start (optional)", { exact: true })
      .fill("2030-01-01");
    await add
      .getByLabel("Target end (optional)", { exact: true })
      .fill("2030-01-10");
    await expect(add.getByLabel("5. Reporting, due")).toHaveValue("2030-01-10");
    await expectNoAxeViolations(lead, "/projects/new");
    // A refused save keeps the steps and a day that was changed.
    await add.getByLabel("2. Strategy, due").fill("2030-01-05");
    await add
      .getByLabel("Scope (optional)", { exact: true })
      .fill("Admin password: Fictional-1234");
    await add.getByRole("button", { name: "Add project" }).click();
    await expect(add.getByRole("alert")).toContainText("password, key, login");
    expect(projectState()).toBe("");
    await expect(add.getByLabel("2. Strategy, due")).toHaveValue("2030-01-05");
    await add
      .getByLabel("Scope (optional)", { exact: true })
      .fill("Twenty pages.");
    await add.getByRole("button", { name: "Add project" }).click();
    await expect(lead).toHaveURL(/\/projects\/PRJ-\d{4,}$/);
    const path = new URL(lead.url()).pathname;
    expect(projectState()).toBe(
      "seo|planning|green|Research 02, Strategy 05, Planning 06, Execution 08, Reporting 10",
    );
    await expect(
      lead.getByRole("table", { name: "Milestones, earliest first" }),
    ).toContainText("Reporting");
    await expectNoAxeViolations(lead, "/projects/[code]");

    // A day that turns out wrong is moved.
    await lead
      .getByRole("table", { name: "Milestones, earliest first" })
      .getByText("Change the milestone Execution")
      .click();
    const step = form(lead, "Change the milestone Execution");
    await step.getByLabel("Due", { exact: true }).fill("2030-01-09");
    await expectNoAxeViolations(lead, "/projects/[code] changing a milestone");
    await step.getByRole("button", { name: "Save milestone" }).click();
    await expect.poll(projectState).toContain("Execution 09, Reporting 10");

    // 2. It moves, gets a colour with a reason, and a member.
    await form(lead, "Move the project")
      .getByRole("button", { name: "Move to active" })
      .click();
    await expect.poll(projectState).toMatch(/^seo\|active\|/);
    const details = form(lead, "Change the details");
    await details
      .getByLabel("Health", { exact: true })
      .selectOption({ label: "Amber" });
    await details.getByRole("button", { name: "Save changes" }).click();
    await expect(details).toContainText("Say why the project is amber or red.");
    await expect(details.getByLabel("Health", { exact: true })).toHaveValue(
      "amber",
    );
    await details
      .getByLabel("Why it is amber or red", { exact: true })
      .fill("Waiting for the client's texts");
    await details.getByRole("button", { name: "Save changes" }).click();
    await expect
      .poll(projectState)
      .toMatch(/^seo\|active\|amber\|Waiting for the client's texts\|/);
    await lead.getByText("Add a member", { exact: true }).first().click();
    const member = form(lead, "Add a member");
    await member
      .getByLabel("Person", { exact: true })
      .selectOption({ label: WRITER.display });
    await member.getByRole("button", { name: "Add member" }).click();
    await expect(
      lead.getByRole("listitem").filter({ hasText: WRITER.display }),
    ).toBeVisible();
    await expectFitsPhone(lead, path);
    await expectFitsPhone(lead, "/projects/new");

    // 3. The Account Manager: the way to New project (S-18), for a brand of
    //    theirs, and the brand's Influencers and Studio tabs (S-13).
    await am.goto("/projects");
    await am.getByRole("link", { name: "New project", exact: true }).click();
    const theirs = form(am, "New project");
    // toHaveText waits for the form; allTextContents() read the page while it
    // was still loading.
    await expect(
      theirs.getByLabel("Brand", { exact: true }).getByRole("option"),
    ).toHaveText(["Choose a brand", BRAND.name]);
    for (const [tab, list] of [
      ["Influencers", "Open the campaigns"],
      ["Studio", "Open the board"],
    ]) {
      await am.goto(`/brands/${BRAND.slug}?tab=${tab.toLowerCase()}`);
      const to = am.getByRole("link", { name: list, exact: true });
      await expect(to).toBeVisible();
      await expectNoAxeViolations(am, `/brands/[slug]?tab=${tab}`);
      await to.click();
      await expect(am).toHaveURL(new RegExp(`brand=${BRAND.id}`));
    }

    // 4. Someone who may not see the project asks for access (S-12).
    //    What is not there is looked for once the page is.
    await outsider.goto(path);
    const ask = form(outsider, "Request access to this project");
    await expect(ask).toBeVisible();
    await expect(outsider.getByText(PROJECT)).toHaveCount(0);
    await ask.getByLabel("Why do you need it?").fill("To help with the texts");
    await expectNoAxeViolations(outsider, "/projects/[code] closed");
    await ask.getByRole("button", { name: "Request access" }).click();
    await expect(outsider.getByText(/Request sent\./)).toBeVisible();
    await outsider.goto("/projects");
    await expect(
      outsider.getByRole("heading", { level: 1, name: "Projects" }),
    ).toBeVisible();
    await expect(
      outsider.getByRole("link", { name: "New project", exact: true }),
    ).toHaveCount(0);

    for (const page of [lead, am, outsider]) await page.context().close();
  });
});
