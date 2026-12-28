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

// P4-T06 (docs/02 F21, docs/04 §3 and §5), against local Supabase:
// 1. An employee finds their manager in the directory and asks for leave; a request that overlaps is
//    refused and keeps what was typed. The manager approves it. A colleague sees "Away" on the calendar,
//    and neither the kind nor the reason.
// 2. The employee asks HR; HR starts and answers it.
// 3. HR assigns a policy to the employee, who acknowledges it; HR sees who has not yet, then nobody.
// 4. HR fills the private details. The employee, the Business Head and the Founder see no tab, and the
//    address says it is for HR only; the page they get holds no value.
// 5. Directory, profile, leave and private details pass axe, and do not scroll sideways at 375 px.
//
// Settings (names only), as f27-joiner-panel.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local only),
// NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD, E2E_DATABASE_URL
// (local only), E2E_PSQL (optional).
//
// People: six fixtures made for this file (e2e66000-...), in their own department. Cleanup: the accounts
// are unlinked and deleted, the people marked as left and their leave cancelled; nothing is deleted from a
// business table (G-17). Fictional data only (G-13); never salary, bank, PAN or Aadhaar.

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
  id: `e2e66000-0000-4000-8000-00000000000${n}`,
  email: `e2e66.${key}@kigantoglobal.test`,
  name: `E2E66 ${key}`,
  role,
});
const FOUNDER = fixture(1, "founder", "founder");
const HEAD = fixture(2, "head", "business_head");
const HR = fixture(3, "hr", "hr");
const LEAD = fixture(4, "lead", "team_lead");
const EMPLOYEE = fixture(5, "employee", "employee");
const COLLEAGUE = fixture(6, "colleague", "employee");
const PEOPLE = [FOUNDER, HEAD, HR, LEAD, EMPLOYEE, COLLEAGUE];
const DESK = { code: "e2e66_desk", name: "E2E66 desk" };

const RUN = Date.now().toString(36);
const REASON = `E2E66 family reason ${RUN}`;
const REQUEST = `E2E66 needs a letter ${RUN}`;
const POLICY = `E2E66 policy ${RUN}`;
// Fictional private values (G-13).
const PHONE = "+91 00000 66066";
const CONTACT = `E2E66 Contact ${RUN}`;

/** The Monday of the week after next, in India, and the days after it. */
function dayOf(offset: number): string {
  const now = new Date(Date.now() + 330 * 60_000);
  const monday =
    now.getTime() + (15 - ((now.getUTCDay() + 6) % 7) - 1) * 86_400_000;
  return new Date(monday + offset * 86_400_000).toISOString().slice(0, 10);
}
const MONDAY = dayOf(0);
const WEDNESDAY = dayOf(2);

// ---------------------------------------------------------------- database

function makeFixtures() {
  localSql(
    `insert into public.departments (unit_id, code, name)
     select u.id, :'code', :'name' from public.business_units u where u.code = 'agency'
     on conflict (code) do nothing;`,
    DESK,
  );
  const manager: Record<string, string> = {
    [HEAD.id]: FOUNDER.id,
    [HR.id]: HEAD.id,
    [LEAD.id]: HEAD.id,
    [EMPLOYEE.id]: LEAD.id,
    [COLLEAGUE.id]: LEAD.id,
  };
  for (const who of PEOPLE)
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                                  manager_id, employment_status, working_days)
       select :'id', :'email', :'name', :'name', :'role', d.unit_id, d.id, nullif(:'manager', '')::uuid,
              'active', '{1,2,3,4,5,6}'
       from public.departments d where d.code = :'code'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      { ...who, manager: manager[who.id] ?? "", code: DESK.code },
    );
}

/** An earlier try's leave would overlap this one's. */
function cancelLeave() {
  localSql(
    `update public.leave_requests set status = 'cancelled'
     where person_id::text like 'e2e66000-%' and status <> 'cancelled';`,
    {},
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e66-%'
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
     values ('e2e66-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e66-' || :'user',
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

test.describe("P4-T06 people (F21)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    makeFixtures();
    cancelLeave();
  });
  test.afterAll(() => {
    for (const who of PEOPLE) unlink(who);
    cancelLeave();
    localSql(
      `update public.people set employment_status = 'exited' where id::text like 'e2e66000-%';`,
      {},
    );
  });

  test("leave: asked, approved by the manager, and away on the calendar without the reason", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const employee = await signInAs(browser, EMPLOYEE);

    // The directory, with its search in the address.
    await employee.goto("/people");
    await expect(
      employee.getByRole("heading", { level: 1, name: "People" }),
    ).toBeVisible();
    const find = employee.getByRole("form", { name: "Find people" });
    // Takes effect by itself; Enter at once. Filled again if the page was still waking up.
    const search = find.getByRole("searchbox");
    await expect(async () => {
      await search.fill(LEAD.name);
      await search.press("Enter");
      await expect(employee).toHaveURL(/[?&]q=E2E66/, { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    // Everybody sees how many work where; what waits for a decision is for who decides.
    await expect(
      employee.getByRole("heading", { name: "Headcount by unit", exact: true }),
    ).toBeVisible();
    await expect(
      employee.getByRole("heading", { name: "Leave requests", exact: true }),
    ).toHaveCount(0);
    await expect(employee).toHaveURL(/[?&]q=E2E66/);
    const table = employee.getByRole("table", { name: "People directory" });
    await expect(
      table.getByRole("link", { name: LEAD.name, exact: true }),
    ).toBeVisible();
    await expect(table.getByRole("row")).toHaveCount(2);
    await expectNoAxeViolations(employee, "people directory");
    await fitsPhone(employee, "people directory");

    // Asking.
    await employee
      .getByRole("navigation", { name: "People tabs" })
      .getByRole("link", { name: "Leave", exact: true })
      .click();
    const ask = employee.getByRole("form", { name: "Ask for leave" });
    const fill = async (from: string, to: string) => {
      await ask.getByLabel("Kind of leave").selectOption("sick");
      await ask.getByLabel("First day").fill(from);
      await ask.getByLabel("Last day").fill(to);
      await ask.getByLabel("Reason (optional)").fill(REASON);
      await ask.getByRole("button", { name: "Ask for leave" }).click();
    };
    await fill(MONDAY, WEDNESDAY);
    await expect(
      ask.getByText("Sent for a decision.", { exact: true }),
    ).toBeVisible();
    await expect(
      employee.locator('[data-leave][data-status="pending"]'),
    ).toHaveCount(1);
    await expect(
      employee.getByRole("button", { name: /^Approve/ }),
    ).toHaveCount(0);

    // A day already asked for: refused, and everything typed is still there.
    await fill(WEDNESDAY, WEDNESDAY);
    await expect(
      ask.getByText("These dates overlap another request of yours.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(ask.getByLabel("Kind of leave")).toHaveValue("sick");
    await expect(ask.getByLabel("First day")).toHaveValue(WEDNESDAY);
    await expect(ask.getByLabel("Reason (optional)")).toHaveValue(REASON);
    await expectNoAxeViolations(employee, "leave");
    await fitsPhone(employee, "leave");

    // The manager was told, without the reason, and approves.
    expect(
      localSql(
        `select count(*) || ' ' || count(*) filter (where concat_ws(' ', title, body) like '%family%')
         from public.notifications where recipient_id = :'lead' and kind = 'decision_needed' and done_at is null
           and title = :'title';`,
        { lead: LEAD.id, title: `${EMPLOYEE.name} asked for leave` },
      ),
    ).toMatch(/^[1-9]\d* 0$/);
    const lead = await signInAs(browser, LEAD);
    await lead.goto("/people");
    await expect(
      lead
        .getByRole("region", { name: "Leave requests" })
        .getByRole("button", { name: `Approve, ${EMPLOYEE.name}` }),
    ).toBeVisible();
    await fitsPhone(lead, "people with leave to decide");
    await lead.goto("/people?tab=leave");
    const row = lead
      .locator('[data-leave][data-status="pending"]')
      .filter({ hasText: EMPLOYEE.name });
    await expect(row.getByText(REASON, { exact: true })).toBeVisible();
    await row
      .getByRole("button", { name: `Approve, ${EMPLOYEE.name}` })
      .click();
    await expect(
      lead
        .locator('[data-leave][data-status="approved"]')
        .filter({ hasText: REASON }),
    ).toBeVisible();

    // A colleague: who and when, never why.
    const colleague = await signInAs(browser, COLLEAGUE);
    await colleague.goto(`/calendar?week=${MONDAY}`);
    await expect(colleague.locator(`[data-away="${MONDAY}"]`)).toHaveText(
      `Away: ${EMPLOYEE.name}`,
    );
    await expect(colleague.locator("[data-away]")).toHaveCount(3);
    const html = await colleague.content();
    expect(html).not.toContain(REASON);
    expect(html).not.toContain("Sick leave");
    await expectNoAxeViolations(colleague, "calendar with someone away");
    await colleague.goto(`/people/${EMPLOYEE.id}?tab=leave`);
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
    expect(await colleague.content()).not.toContain(REASON);
  });

  test("HR: a request with its response time, a policy, and private details nobody else reads", async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const employee = await signInAs(browser, EMPLOYEE);
    const hr = await signInAs(browser, HR);

    // An HR request.
    await employee.goto("/people?tab=hr-requests");
    await employee.getByLabel("What do you need?").fill(REQUEST);
    await employee.getByRole("button", { name: "Send to HR" }).click();
    await expect(
      employee.getByText("Sent to HR.", { exact: true }),
    ).toBeVisible();
    await hr.goto("/people?tab=hr-requests");
    const asked = hr.locator("[data-hr-request]").filter({ hasText: REQUEST });
    await expect(asked).toContainText("Answer due");
    await expectNoAxeViolations(hr, "HR requests");
    await asked
      .getByRole("button", { name: `Start, request of ${EMPLOYEE.name}` })
      .click();
    await expect(asked).toHaveAttribute("data-status", "in_progress");
    await asked
      .getByRole("button", {
        name: `Mark answered, request of ${EMPLOYEE.name}`,
      })
      .click();
    await expect(asked).toHaveAttribute("data-status", "resolved");
    await expect(asked).toContainText("Answered in time");

    // A policy.
    await hr.goto("/people?tab=policies");
    const assign = hr.getByRole("form", { name: "Assign a policy" });
    await assign.getByLabel("Policy or training").fill(POLICY);
    await assign
      .getByLabel("Who it is for")
      .selectOption({ label: EMPLOYEE.name });
    await assign.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(
      assign.getByText("Assigned to 1 person.", { exact: true }),
    ).toBeVisible();
    const line = hr.locator("[data-policy-line]").filter({ hasText: POLICY });
    await expect(line).toContainText("0 of 1 acknowledged");
    await line.getByText(/^1 not yet/).click();
    await expect(
      line.getByRole("link", { name: EMPLOYEE.name, exact: true }),
    ).toBeVisible();
    await expectNoAxeViolations(hr, "policies");
    await employee.goto("/people?tab=policies");
    await employee
      .getByRole("button", { name: `I have read it: ${POLICY}` })
      .click();
    await expect(
      employee.locator("[data-policy]").filter({ hasText: POLICY }),
    ).toContainText("· acknowledged");
    await expect(
      employee.getByRole("button", { name: `I have read it: ${POLICY}` }),
    ).toHaveCount(0);
    await hr.reload();
    await expect(line).toContainText("1 of 1 acknowledged");

    // The record: a changed field, without touching the others.
    await hr.goto(`/people/${EMPLOYEE.id}`);
    const record = hr.getByRole("form", { name: "Edit the record" });
    await record.getByLabel("Designation").fill(`E2E66 designer ${RUN}`);
    await record.getByRole("button", { name: "Save the record" }).click();
    await expect(record.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(record.getByLabel("Designation")).toHaveValue(
      `E2E66 designer ${RUN}`,
    );
    await expectNoAxeViolations(hr, "profile for HR");
    await fitsPhone(hr, "profile for HR");

    // Private details.
    await hr
      .getByRole("navigation", { name: "Profile tabs" })
      .getByRole("link", { name: "Private details", exact: true })
      .click();
    const secret = hr.getByRole("form", { name: "Private details" });
    await secret.getByLabel("Personal phone").fill(PHONE);
    await secret.getByLabel(/^Emergency contact/).fill(CONTACT);
    await secret
      .getByRole("button", { name: "Save the private details" })
      .click();
    await expect(secret.getByText("Saved.", { exact: true })).toBeVisible();
    expect(hr.url()).not.toContain("66066");
    await expectNoAxeViolations(hr, "private details");
    await fitsPhone(hr, "private details");
    await hr.reload();
    await expect(secret.getByLabel("Personal phone")).toHaveValue(PHONE);
    expect(
      localSql(
        `select count(*) filter (where concat_ws(' ', a.before::text, a.after::text) ~ '66066|E2E66 Contact')
         from public.audit_log a where a.table_name = 'people_private';`,
        {},
      ),
    ).toBe("0");

    // Nobody else: the person, the Business Head and the Founder.
    const readers: Page[] = [
      employee,
      await signInAs(browser, HEAD),
      await signInAs(browser, FOUNDER),
    ];
    for (const page of readers) {
      await page.goto(`/people/${EMPLOYEE.id}?tab=private`);
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: "Private details are for HR only",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Private details", exact: true }),
      ).toHaveCount(0);
      const html = await page.content();
      expect(html).not.toContain("66066");
      expect(html).not.toContain(CONTACT);
      await page.goto("/people?q=66066");
      await expect(
        page.getByRole("heading", { name: "Nobody matches", exact: true }),
      ).toBeVisible();
    }
  });
});
