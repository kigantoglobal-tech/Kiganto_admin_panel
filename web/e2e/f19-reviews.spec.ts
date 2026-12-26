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

// P4-T05 (docs/02 F19 step 5, docs/04 §3 note 20 and §6), against local Supabase:
// 1. HR starts the review of one person for the last quarter. The Team Lead finds it under "To write", writes it, leaves
//    the page and comes back to what was typed. The person sees nothing of it.
// 2. HR changes the text while the Team Lead has the page open: the Team Lead's text is not saved over it, stays on the
//    page, and the new text is loaded when asked.
// 3. The Team Lead shares it. The person reads it with the KPI numbers and acknowledges it with a comment; HR is not shown
//    the KPI made of money. The numbers in it stay when the measurements change.
// 4. The Team Lead corrects it: the person reads version 2 and version 1 as it was. A colleague has no Reviews tab.
// 5. The pages pass axe, and do not scroll sideways at 375 px.
//
// Settings (names only), as f21-people.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
// KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: four fixtures made for this file (e2e65000-...), in their own department. Cleanup: the accounts are unlinked and
// deleted, the people marked as left, their reviews cancelled (nothing is deleted from a business table, G-17) and the
// measurements of this file removed. Fictional data only (G-13).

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
  name: string;
  role: string;
}
const fixture = (n: number, key: string, role: string): Person => ({
  id: `e2e65000-0000-4000-8000-00000000000${n}`,
  email: `e2e65.${key}@kigantoglobal.test`,
  name: `E2E65 ${key}`,
  role,
});
const HR = fixture(1, "hr", "hr");
const LEAD = fixture(2, "lead", "team_lead");
const EMPLOYEE = fixture(3, "employee", "employee");
const COLLEAGUE = fixture(4, "colleague", "employee");
const PEOPLE = [HR, LEAD, EMPLOYEE, COLLEAGUE];
const DESK = { code: "e2e65_desk", name: "E2E65 desk" };

const RUN = Date.now().toString(36);
const WELL = `E2E65 kept every launch ${RUN}`;
const IMPROVE = `E2E65 ask for the brief earlier ${RUN}`;
const GOAL = `E2E65 two launches ${RUN}`;
const COMMENT = `E2E65 thank you ${RUN}`;
const REASON = `E2E65 one launch was missing ${RUN}`;

/** The quarter that ended last, in India: "2026-Q4" and the words the pages use. */
function lastQuarter() {
  const now = new Date(Date.now() + 330 * 60_000);
  const first = new Date(
    Date.UTC(now.getUTCFullYear(), Math.floor(now.getUTCMonth() / 3) * 3 - 3),
  );
  const end = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 3, 0),
  );
  const quarter = first.getUTCMonth() / 3 + 1;
  return {
    cycle: `${first.getUTCFullYear()}-Q${quarter}`,
    label: new RegExp(`^Q${quarter} ${first.getUTCFullYear()} `),
    // The last month and the first week of it, for the measurements.
    monthStart: new Date(
      Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 2, 1),
    )
      .toISOString()
      .slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}
const QUARTER = lastQuarter();
const DUE = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
const NEXT = new Date(Date.now() + 80 * 86_400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- database

function makeFixtures() {
  localSql(
    `insert into public.departments (unit_id, code, name)
     select u.id, :'code', :'name' from public.business_units u where u.code = 'agency'
     on conflict (code) do nothing;`,
    DESK,
  );
  for (const who of PEOPLE)
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                                  manager_id, employment_status, joined_on, working_days)
       select :'id', :'email', :'name', :'name', :'role', d.unit_id, d.id,
              coalesce(nullif(:'manager', '')::uuid,
                       (select b.id from public.people b where b.role = 'business_head' and b.employment_status = 'active'
                        order by b.id limit 1)),
              'active', '2024-01-08', '{1,2,3,4,5,6}'
       from public.departments d where d.code = :'code'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      {
        ...who,
        manager: who === EMPLOYEE || who === COLLEAGUE ? LEAD.id : "",
        code: DESK.code,
      },
    );
}

/** The numbers of the last month: one KPI of an employee, and one made of money from an earlier role. */
function measure(value: number) {
  localSql(
    `insert into public.kpi_measurements (kpi_code, subject_type, subject_id, period_start, period_end, numerator,
                                          denominator, actual_value, data_complete)
     values ('EMP-02', 'person', :'person', :'from', :'to', :'value'::numeric / 10, 10, :'value', true),
            ('ADS-03', 'person', :'person', :'from', :'to', 654321, 1, 654321, true)
     on conflict (kpi_code, subject_type, subject_id, period_start, period_end)
       do update set numerator = excluded.numerator, actual_value = excluded.actual_value;`,
    {
      person: EMPLOYEE.id,
      from: QUARTER.monthStart,
      to: QUARTER.end,
      value: String(value),
    },
  );
}

/** What an earlier try left would be in the way of this one. */
function clearReviews() {
  localSql(
    `update public.performance_reviews set status = 'cancelled'
     where person_id::text like 'e2e65000-%' and status <> 'cancelled';
     delete from public.kpi_measurements where subject_id::text like 'e2e65000-%';`,
    {},
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e65-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.id, email: who.email },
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
     values ('e2e65-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e65-' || :'user',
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

/** Signs in before the link exists, then links (as a first Google sign-in would). */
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

async function fitsPhone(page: Page, where: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      { message: `${where} does not scroll sideways at 375 px` },
    )
    .toBe(true);
  await expectNoAxeViolations(page, `${where} at 375 px`);
  await page.setViewportSize({ width: 1280, height: 800 });
}

/** Opens a review from a table, by its person and period. */
async function openReview(page: Page, table: string) {
  await page
    .getByRole("table", { name: table })
    .filter({ visible: true })
    .getByRole("link", { name: `Review of ${EMPLOYEE.name}`, exact: false })
    .first()
    .click();
  await expect(page).toHaveURL(/[?&]review=/);
  await expect(
    page
      .getByRole("heading", { level: 2, name: `Review of ${EMPLOYEE.name}` })
      .filter({ visible: true }),
  ).toBeVisible();
}
const editor = (page: Page) =>
  page
    .getByRole("group", { name: `Write the review of ${EMPLOYEE.name}` })
    .filter({ visible: true });
const kpi = (page: Page, code: string) =>
  page.locator(`[data-review-kpi="${code}"]`).filter({ visible: true });

test.describe("P4-T05 performance reviews (F19)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    clearReviews();
    makeFixtures();
    measure(80);
  });
  test.afterAll(() => {
    for (const who of PEOPLE) unlink(who);
    clearReviews();
    localSql(
      `update public.people set employment_status = 'exited' where id::text like 'e2e65000-%';`,
      {},
    );
  });

  test("a review is started, written, shared, acknowledged and corrected", async ({
    browser,
  }) => {
    test.setTimeout(420_000);
    const hr = await signInAs(browser, HR);
    const lead = await signInAs(browser, LEAD);
    const employee = await signInAs(browser, EMPLOYEE);

    // HR starts one review.
    await hr.goto("/people?tab=reviews");
    const start = hr.getByRole("form", { name: "Start reviews" });
    await start.getByLabel("Period").selectOption(QUARTER.cycle);
    await start.getByLabel("To be shared by").fill(DUE);
    await start
      .getByLabel("Whose review")
      .selectOption({ label: EMPLOYEE.name });
    await start.getByRole("button", { name: "Start the reviews" }).click();
    await expect(start.getByText(/^Started 1 review\./)).toBeVisible();

    // The Team Lead writes it, leaves in the middle, and finds it again.
    await lead.goto("/people?tab=reviews");
    await openReview(lead, "Reviews to write");
    await expect(kpi(lead, "EMP-02")).toContainText("80%");
    await editor(lead).getByLabel("Score").selectOption("4.5");
    await editor(lead).getByLabel("What went well").fill(WELL);
    await lead
      .getByRole("navigation", { name: "Profile tabs" })
      .getByRole("link", { name: "About", exact: true })
      .click();
    await expect(
      lead.getByRole("heading", { level: 2, name: "Details" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        localSql(
          `select strengths from public.performance_reviews where person_id = :'person' and status = 'draft';`,
          { person: EMPLOYEE.id },
        ),
      )
      .toBe(WELL);
    await lead.goto("/people?tab=reviews");
    await openReview(lead, "Reviews to write");
    await expect(editor(lead).getByLabel("What went well")).toHaveValue(WELL);

    // The person sees nothing of a draft.
    await employee.goto("/people?tab=reviews");
    await expect(
      employee.getByText("No review was shared with you yet.", { exact: true }),
    ).toBeVisible();
    expect(await employee.content()).not.toContain(WELL);
    await employee.goto(lead.url());
    await expect(
      employee.getByRole("heading", {
        level: 2,
        name: "This review is not open to you",
      }),
    ).toBeVisible();

    // HR adds to the text while the Team Lead has the page open.
    await hr.goto(lead.url());
    await expect(kpi(hr, "ADS-03")).toContainText("Not shown to you");
    expect(await hr.content()).not.toMatch(/6,543|654321/);
    await expect(
      editor(hr).getByText(`${LEAD.name} is the reviewer and shares it.`, {
        exact: true,
      }),
    ).toBeVisible();
    await editor(hr).getByLabel("What to improve").fill(IMPROVE);
    await expect(editor(hr).getByText(/^Saved at/)).toBeVisible({
      timeout: 15_000,
    });
    await expectNoAxeViolations(hr, "a draft review for HR");
    await editor(lead).getByLabel("What went well").fill(`${WELL} typed`);
    await expect(editor(lead).getByRole("alert")).toContainText(
      "Somebody else changed this review",
      { timeout: 15_000 },
    );
    await expect(editor(lead).getByLabel("What went well")).toHaveValue(
      `${WELL} typed`,
    );
    await editor(lead)
      .getByRole("button", { name: "Load the new text" })
      .click();
    await expect(editor(lead).getByLabel("What to improve")).toHaveValue(
      IMPROVE,
    );
    await expect(editor(lead).getByLabel("What went well")).toHaveValue(WELL);

    // A goal, then sharing.
    await editor(lead).getByRole("button", { name: "Add a goal" }).click();
    await editor(lead).getByLabel("Goal 1", { exact: true }).fill(GOAL);
    await editor(lead).getByLabel("Goal 1, by when").fill(NEXT);
    await expect(editor(lead).getByText(/^Saved at/)).toBeVisible({
      timeout: 15_000,
    });
    await expectNoAxeViolations(lead, "writing a review");
    await fitsPhone(lead, "writing a review");
    await editor(lead)
      .getByRole("button", { name: "Share the review" })
      .click();
    await editor(lead)
      .getByRole("button", { name: `Share with ${EMPLOYEE.name}` })
      .click();
    await expect(
      lead
        .getByRole("form", { name: "Correct the review" })
        .filter({ visible: true }),
    ).toBeVisible();
    await expect(editor(lead)).toHaveCount(0);

    // The numbers move on; the review does not. The person reads and acknowledges it.
    measure(20);
    await employee.goto("/people?tab=reviews");
    await openReview(employee, "My reviews");
    await expect(kpi(employee, "EMP-02")).toContainText("80%");
    await expect(kpi(employee, "ADS-03")).toContainText("6,543.21");
    await expect(employee.getByText(WELL, { exact: true })).toBeVisible();
    await expect(employee.getByText(IMPROVE, { exact: true })).toBeVisible();
    await expect(
      employee.getByRole("listitem").filter({ hasText: GOAL }),
    ).toBeVisible();
    await expectNoAxeViolations(employee, "a shared review");
    await fitsPhone(employee, "a shared review");
    const said = employee.getByRole("form", { name: "Acknowledge the review" });
    await said.getByLabel("Your comment (optional)").fill(COMMENT);
    await employee.reload();
    await expect(said.getByLabel("Your comment (optional)")).toHaveValue(
      COMMENT,
    );
    await said.getByRole("button", { name: "I have read this review" }).click();
    await expect(
      employee.getByRole("heading", { level: 2, name: "Your comment" }),
    ).toBeVisible();
    await expect(employee.getByText(COMMENT, { exact: true })).toBeVisible();
    const first = employee.url();

    // A correction is a new version.
    await lead.reload();
    const fix = lead
      .getByRole("form", { name: "Correct the review" })
      .filter({ visible: true });
    await fix.getByLabel("Why it needs a correction").fill(REASON);
    await fix.getByRole("button", { name: "Start a correction" }).click();
    await expect(editor(lead)).toBeVisible();
    await expect(editor(lead).getByLabel("Why it is corrected")).toHaveValue(
      REASON,
    );
    await editor(lead).getByLabel("Score").selectOption("5");
    await editor(lead)
      .getByRole("button", { name: "Share the review" })
      .click();
    await editor(lead)
      .getByRole("button", { name: `Share with ${EMPLOYEE.name}` })
      .click();
    await expect(editor(lead)).toHaveCount(0);

    await employee.goto(first);
    await expect(
      employee.getByText(/This version was replaced by/),
    ).toBeVisible();
    await expect(employee.getByText("4.5 of 5", { exact: true })).toBeVisible();
    await expect(kpi(employee, "EMP-02")).toContainText("80%");
    await employee
      .getByRole("status")
      .getByRole("link", { name: "version 2", exact: true })
      .click();
    await expect(
      employee.getByText(REASON).filter({ visible: true }),
    ).toBeVisible();
    await expect(
      employee.getByText("5 of 5", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(
      employee
        .getByRole("button", { name: "I have read this review" })
        .filter({ visible: true }),
    ).toBeVisible();

    // HR sees how far it is; the list passes too.
    await hr.goto("/people?tab=reviews");
    await expect(
      hr
        .getByRole("table", { name: "Reviews of other people" })
        .getByRole("row")
        .filter({ hasText: EMPLOYEE.name }),
    ).toContainText("Shared");
    await expect(
      hr.getByText(QUARTER.label).filter({ visible: true }).first(),
    ).toBeVisible();
    await expectNoAxeViolations(hr, "the reviews of everybody");
    await fitsPhone(hr, "the reviews of everybody");

    // A colleague: no tab, and nothing behind the address.
    const colleague = await signInAs(browser, COLLEAGUE);
    await colleague.goto(first);
    await expect(
      colleague.getByRole("heading", {
        level: 1,
        name: EMPLOYEE.name,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      colleague
        .getByRole("navigation", { name: "Profile tabs" })
        .getByRole("link"),
    ).toHaveText(["About", "Work"]);
    expect(await colleague.content()).not.toContain(WELL);

    // The audit log says that it changed, never what it says.
    expect(
      localSql(
        `select count(*) filter (where concat_ws(' ', a.before::text, a.after::text) ~ 'E2E65 (kept|ask|two|thank|one)')
           || ' ' || (count(*) > 0)
         from public.audit_log a where a.table_name = 'performance_reviews' and a.actor_id::text like 'e2e65000-%';`,
        {},
      ),
    ).toBe("0 true");
  });
});
