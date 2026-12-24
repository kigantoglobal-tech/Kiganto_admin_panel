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

// P1-T21 (docs/09 §8, docs/02 F27), against local Supabase:
// 1. HR opens /people, clicks New joiner and fills the side panel for a Team
//    Lead; the draft saves by itself and survives a reload (the private step
//    does not: it is never in the draft).
// 2. Create stays off until the checks pass (no manager yet), then Create
//    makes, in one go: the person, the private row, the checklist with the
//    tool items, the get-started steps, the intro meeting and a
//    department-lead request to the Business Head.
// 3. The Business Head opens the request in the centred window
//    (/people?setup_request=<id>, the link the bell and alerts use) and
//    approves: the department's lead changes at once.
// 4. The private values never reach joiner_setups.draft (security M1).
//
// Settings (names only), as f27-new-person.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: an HR fixture made for this file (e2e21000-...-01), and the seeded
// Business Head (Bharat T.), the approver docs/04 §7 names. The Team Lead
// leads a department made for this file ("E2E21 desk"), so no seeded
// department changes lead. Each run uses a new joiner email, so a retry
// starts clean. Cleanup (afterAll): both accounts are unlinked and deleted;
// the joiner, the sheet and the request stay until the next
// `supabase db reset` (no delete on business tables, G-17). Fictional data
// only (G-13); never salary, bank, PAN or Aadhaar.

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
}
const HR: Person = {
  id: "e2e21000-0000-4000-8000-000000000001",
  email: "e2e21.hr@kigantoglobal.test",
};
const BHARAT: Person = {
  id: "a0000000-0000-4000-8000-000000000002",
  email: "bharat.test@kigantoglobal.test",
};
const CHITRA = "a0000000-0000-4000-8000-000000000003"; // Digital Marketing Head (seed)
const DESK = { code: "e2e21_desk", name: "E2E21 desk" };

const RUN = Date.now().toString(36);
const JOINER = {
  email: `e2e21.lead.${RUN}@kigantoglobal.test`,
  name: `E2E21 Lead ${RUN}`,
};
// Fictional private values (G-13).
const PRIVATE_PHONE = "+91 00000 21021";
const PRIVATE_CONTACT = "E2E21 Contact +91 00000 21022";

// ---------------------------------------------------------------- database

function makeFixtures() {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, employment_status)
     select :'id', :'email', 'E2E21 HR Fixture', 'E2E21 HR', 'hr', u.id, 'active'
     from public.business_units u where u.code = 'shared'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;
     insert into public.departments (unit_id, code, name)
     select u.id, :'code', :'name' from public.business_units u where u.code = 'agency'
     on conflict (code) do nothing;`,
    { id: HR.id, email: HR.email, code: DESK.code, name: DESK.name },
  );
}

function deskId(): string {
  return localSql(`select id from public.departments where code = :'code';`, {
    code: DESK.code,
  });
}

function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e21-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e21-' || :'user',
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

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e21-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.id, email: who.email },
  );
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

async function saved(page: Page) {
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible({
    timeout: 20_000,
  });
}

async function step(page: Page, name: RegExp) {
  await page
    .getByRole("navigation", { name: "Joiner sheet steps" })
    .getByRole("button", { name })
    .click();
}

function istDate(daysAhead: number): string {
  const now = new Date(Date.now() + 330 * 60_000 + daysAhead * 86_400_000);
  return now.toISOString().slice(0, 10);
}

test.describe("P1-T21 the New joiner panel", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  let sheetId = "";
  let requestId = "";

  test.beforeAll(() => {
    makeFixtures();
  });
  test.afterAll(() => {
    unlink(HR);
    unlink(BHARAT);
  });

  test("HR fills the panel; the draft survives a reload; Create waits for the checks, then makes everything", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const page = await signInAs(browser, HR);
    await page.goto("/people");
    await expect(
      page.getByRole("heading", { level: 1, name: "People" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "New joiner" }).click();
    const panel = page.getByRole("complementary", { name: /New joiner/ });
    await expect(panel).toBeVisible();

    // ① Person: the draft saves itself once the email and name are in.
    await panel.getByLabel("Work email").fill(JOINER.email);
    await panel.getByLabel("Full name").fill(JOINER.name);
    await saved(page);
    await expect(page).toHaveURL(/\?joiner=[0-9a-f-]{36}$/);
    sheetId = new URL(page.url()).searchParams.get("joiner") ?? "";
    expect(sheetId).toMatch(UUID);

    // ② Private: typed, but never saved in the draft.
    await step(page, /^2 Private/);
    await expect(
      panel.getByText(
        "HR only. Never enter salary, bank, PAN or Aadhaar here.",
      ),
    ).toBeVisible();
    await panel.getByLabel("Personal phone").fill(PRIVATE_PHONE);

    // ③ Job: a Team Lead of the E2E21 desk, joining in 10 days, no manager yet.
    await step(page, /^3 Job/);
    await panel.getByLabel("Role").selectOption("team_lead");
    await panel.getByLabel("Department").selectOption(deskId());
    await panel.getByLabel("Joining date").fill(istDate(10));
    // ④ Work setup: lead the desk (a request to the Business Head).
    await step(page, /^4 Work setup/);
    await panel
      .getByRole("checkbox", {
        name: new RegExp(`Make them the lead of ${DESK.name}`),
      })
      .check();
    // ⑦ First week: a tool and the intro meeting.
    await step(page, /^7 First week/);
    await panel.getByRole("checkbox", { name: "Laptop" }).check();
    await panel.getByLabel("Intro meeting (IST)").fill(`${istDate(10)}T10:30`);
    await saved(page);
    await expectNoAxeViolations(page, "New joiner panel");

    // M1: the draft holds none of the private step.
    expect(
      localSql(
        `select (draft::text like '%' || :'phone' || '%')::text from public.joiner_setups where id = :'id';`,
        { id: sheetId, phone: PRIVATE_PHONE },
      ),
    ).toBe("false");

    // The draft survives a reload (the private step does not).
    await page.reload();
    const again = page.getByRole("complementary", { name: /New joiner/ });
    await step(page, /^1 Person/);
    await expect(again.getByLabel("Work email")).toHaveValue(JOINER.email);
    await expect(again.getByLabel("Full name")).toHaveValue(JOINER.name);
    await step(page, /^2 Private/);
    await expect(again.getByLabel("Personal phone")).toHaveValue("");

    // ⑧ Review: Create waits for the checks (no manager).
    await step(page, /^8 Review/);
    await saved(page);
    const create = again.getByRole("button", { name: "Create" });
    await expect(create).toBeDisabled();
    await expect(again.getByText(/^Fix \d+ checks? first$/)).toBeVisible();
    await expect(again.getByText("Pick a manager")).toBeVisible();

    // The manager, and the private step typed again.
    await step(page, /^3 Job/);
    await again.getByLabel("Manager").selectOption(CHITRA);
    await step(page, /^2 Private/);
    await again.getByLabel("Personal phone").fill(PRIVATE_PHONE);
    await again.getByLabel("Emergency contact").fill(PRIVATE_CONTACT);
    await step(page, /^8 Review/);
    await saved(page);
    await expect(create).toBeEnabled();
    await create.click();
    await expect(page.locator("[data-progress]")).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByRole("heading", { name: /Joiner checklist/ }),
    ).toBeVisible();

    // What Create made.
    const person = localSql(
      `select person_id from public.joiner_setups where id = :'id' and status = 'created';`,
      { id: sheetId },
    );
    expect(person).toMatch(UUID);
    expect(
      localSql(
        `select role || ' ' || employment_status || ' ' || (manager_id = :'chitra')::text
         from public.people where id = :'p';`,
        { p: person, chitra: CHITRA },
      ),
    ).toBe("team_lead onboarding true");
    expect(
      localSql(
        `select personal_phone from public.people_private where person_id = :'p';`,
        { p: person },
      ),
    ).toBe(PRIVATE_PHONE);
    expect(
      localSql(
        `select count(*) from public.employee_onboarding_items where person_id = :'p' and item = 'Access: Laptop';`,
        { p: person },
      ),
    ).toBe("1");
    expect(
      Number(
        localSql(
          `select count(*) from public.person_setup_steps where person_id = :'p';`,
          { p: person },
        ),
      ),
    ).toBeGreaterThan(0);
    expect(
      localSql(
        `select count(*) from public.meeting_participants where person_id = :'p';`,
        { p: person },
      ),
    ).toBe("1");
    requestId = localSql(
      `select id from public.setup_requests
       where person_id = :'p' and kind = 'department_lead' and status = 'pending' and approver_id = :'bh';`,
      { p: person, bh: BHARAT.id },
    );
    expect(requestId).toMatch(UUID);
    // M1, after Create: neither the draft nor any audit row holds a private value.
    expect(
      localSql(
        `select count(*) from public.joiner_setups
         where id = :'id' and (draft::text like '%00000 2102%' or draft::text like '%E2E21 Contact%');`,
        { id: sheetId },
      ),
    ).toBe("0");
    expect(
      localSql(
        `select count(*) from public.audit_log
         where coalesce(before::text, '') || coalesce(after::text, '') like '%00000 2102%'
            or coalesce(before::text, '') || coalesce(after::text, '') like '%E2E21 Contact%';`,
      ),
    ).toBe("0");
    await page.context().close();
  });

  test("the Business Head approves in the centred window; the lead changes", async ({
    browser,
  }) => {
    test.skip(requestId === "", "needs the request from the first test");
    const page = await signInAs(browser, BHARAT);
    await page.goto(`/people?setup_request=${requestId}`);
    const dialog = page.getByRole("dialog", { name: "Setup request" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(new RegExp(DESK.name)).first()).toBeVisible();
    await expectNoAxeViolations(page, "Setup request window");
    await dialog.getByRole("button", { name: "Approve" }).click();
    await expect(dialog.getByRole("status")).toHaveText(/^Approved/);
    expect(
      localSql(
        `select (d.lead_person_id = r.person_id)::text
         from public.setup_requests r, public.departments d
         where r.id = :'r' and d.code = :'code' and r.status = 'approved';`,
        { r: requestId, code: DESK.code },
      ),
    ).toBe("true");
    await page.context().close();
  });
});
