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

// P1-T21 (docs/09 §8, docs/02 F27; round 2: approval first), against local
// Supabase:
// 1. HR opens /people, clicks New joiner and fills every step of the side
//    panel for a Team Lead. A work email on a domain that is not allowed is
//    never saved (security L-1). The draft saves by itself, and after a
//    reload every saved field is back (QA L-8). The private step is not
//    asked for: a Team Lead is approved first, and HR adds it afterwards.
//    Create stays off until the checks pass (no manager yet), then it sends
//    the sheet to the Business Head: nothing is created yet (security H-1).
// 2. The Business Head opens the sheet in the centred window
//    (/people?joiner_approval=<id>, the link the bell uses) and approves: in
//    one go the person, the private row, the checklist with the tool items,
//    the get-started steps, the intro meeting and the department-lead post
//    (approved with the sheet) exist, and the department's lead changes.
// 3. HR is told, opens the joiner and adds the private step, which goes
//    straight to people_private; no private value reaches
//    joiner_setups.draft or the audit log (security M1).
//
// Settings (names only), as f27-new-person.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: an HR fixture made for this file (e2e21000-...-01), and the seeded
// Business Head (Bharat T.), the approver of a Team Lead's sheet. The Team
// Lead leads a department made for this file ("E2E21 desk"), so no seeded
// department changes lead. Each run uses a new joiner email, so a retry
// starts clean. Cleanup (afterAll): both accounts are unlinked and deleted;
// the joiner and the sheet stay until the next `supabase db reset` (no
// delete on business tables, G-17). Fictional data only (G-13); never
// salary, bank, PAN or Aadhaar.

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
  homeEmail: `e2e21.lead.${RUN}@example.test`,
  name: `E2E21 Lead ${RUN}`,
  code: `E21-${RUN}`.slice(0, 20),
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

  test.beforeAll(() => {
    makeFixtures();
  });
  test.afterAll(() => {
    unlink(HR);
    unlink(BHARAT);
  });

  test("HR fills every step; a reload keeps every field; Create sends a Team Lead for approval", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const page = await signInAs(browser, HR);
    await page.goto("/people");
    await expect(
      page.getByRole("heading", { level: 1, name: "People" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "New joiner" }).click();
    const panel = page.getByRole("complementary", { name: /New joiner/ });
    await expect(panel).toBeVisible();

    // ① Person. Security L-1: a personal address is not saved.
    await panel.getByLabel(/^Work email/).fill(JOINER.homeEmail);
    await panel.getByLabel(/^Full name/).fill(JOINER.name);
    await expect(page.locator('[data-save-state="held"]')).toBeVisible({
      timeout: 20_000,
    });
    expect(
      localSql(
        `select count(*) from public.joiner_setups where lower(work_email) = lower(:'email');`,
        { email: JOINER.homeEmail },
      ),
    ).toBe("0");
    await panel.getByLabel(/^Work email/).fill(JOINER.email);
    await saved(page);
    await expect(page).toHaveURL(/\?joiner=[0-9a-f-]{36}$/);
    sheetId = new URL(page.url()).searchParams.get("joiner") ?? "";
    expect(sheetId).toMatch(UUID);
    await panel.getByLabel("Employee code").fill(JOINER.code);
    await panel.getByLabel("Location").fill("Pune");
    await panel.getByLabel("Work phone").fill("+91 00000 21000");

    // ③ Job: a Team Lead of the E2E21 desk, joining in 10 days, no manager yet.
    await step(page, /^3 Job/);
    await panel.getByLabel(/^Role/).selectOption("team_lead");
    await panel.getByLabel(/^Department/).selectOption(deskId());
    await panel.getByLabel("Designation").fill("Desk lead");
    await panel.getByLabel("Employment type").selectOption("contract");
    await panel.getByLabel(/^Joining date/).fill(istDate(10));
    await panel.getByLabel("Probation ends").fill(istDate(100));
    await panel.getByRole("checkbox", { name: "Sat" }).uncheck();
    // ② Private: a Team Lead is approved first, so nothing is asked here.
    await step(page, /^2 Private/);
    await expect(
      panel.getByText(/You add these after the approval/),
    ).toBeVisible();
    await expect(panel.getByLabel("Personal phone")).toHaveCount(0);
    // ④ Work setup: lead the desk (approved with the sheet).
    await step(page, /^4 Work setup/);
    await panel
      .getByRole("checkbox", {
        name: new RegExp(`Make them the lead of ${DESK.name}`),
      })
      .check();
    // Panel only (P1-T25): seven steps, no Google Sheet step.
    const steps = panel.getByRole("navigation", { name: "Joiner sheet steps" });
    await expect(steps.getByRole("button")).toHaveCount(7);
    await expect(
      steps.getByRole("button", { name: /Google Sheet/ }),
    ).toHaveCount(0);
    // ⑤ daily work, ⑥ first week.
    await step(page, /^5 Daily work/);
    await panel.getByLabel("Capacity points per week").fill("15");
    await step(page, /^6 First week/);
    await panel.getByRole("checkbox", { name: "Laptop" }).check();
    await panel.getByLabel("Intro meeting (IST)").fill(`${istDate(10)}T10:30`);
    await panel.getByLabel("Add a policy").fill("E2E21 desk handbook");
    await panel.getByRole("button", { name: "Add policy" }).click();
    await panel.getByLabel("Welcome note").fill("Welcome to the desk.");
    await saved(page);
    await expectNoAxeViolations(page, "New joiner panel");
    // Under the top bar, and the page moves aside for it.
    const box = async (part: Locator) => {
      const found = await part.boundingBox();
      if (!found) throw new Error("not on the page");
      return found;
    };
    await page.setViewportSize({ width: 1440, height: 900 });
    const side = await box(panel);
    expect(side.y).toBeGreaterThanOrEqual(56);
    const title = await box(page.getByRole("table", { name: "Joiners" }));
    expect(title.x + title.width).toBeLessThanOrEqual(side.x);
    // On a phone it is as wide as the screen, with its foot over the bottom bar.
    await page.setViewportSize({ width: 375, height: 812 });
    expect((await box(panel)).width).toBe(375);
    await panel.getByRole("button", { name: "Next" }).click({ trial: true });
    await expectNoAxeViolations(page, "New joiner panel at 375 px");
    await page.setViewportSize({ width: 1280, height: 800 });

    // Somebody else saved this draft since: nothing is written over it, and the typed text stays until the new values are loaded.
    localSql(
      `update public.joiner_setups set welcome_note = 'Changed elsewhere.', updated_at = now(), updated_by = :'other'
       where id = :'id';`,
      { id: sheetId, other: BHARAT.id },
    );
    await panel.getByLabel("Welcome note").fill("Typed over it.");
    const conflict = panel.locator("[data-conflict]");
    await expect(conflict).toContainText("Bharat T. changed this sheet on", {
      timeout: 20_000,
    });
    await expect(panel.getByLabel("Welcome note")).toHaveValue(
      "Typed over it.",
    );
    expect(
      localSql(
        `select welcome_note from public.joiner_setups where id = :'id';`,
        { id: sheetId },
      ),
    ).toBe("Changed elsewhere.");
    await expectNoAxeViolations(page, "a joiner sheet changed elsewhere");
    await conflict.getByRole("button", { name: "Load the new values" }).click();
    await expect(panel.getByLabel("Welcome note")).toHaveValue(
      "Changed elsewhere.",
    );
    await expect(conflict).toHaveCount(0);
    await panel.getByLabel("Welcome note").fill("Welcome to the desk.");
    await expect(page.locator('[data-save-state="waiting"]')).toBeVisible();
    await saved(page);

    // QA L-8: after a reload, every saved field is back.
    await page.reload();
    const again = page.getByRole("complementary", { name: /New joiner/ });
    await step(page, /^1 Person/);
    await expect(again.getByLabel(/^Work email/)).toHaveValue(JOINER.email);
    await expect(again.getByLabel(/^Full name/)).toHaveValue(JOINER.name);
    await expect(again.getByLabel("Display name")).toHaveValue(
      `E2E21 ${RUN.charAt(0).toUpperCase()}.`,
    );
    await expect(again.getByLabel("Employee code")).toHaveValue(JOINER.code);
    await expect(again.getByLabel("Location")).toHaveValue("Pune");
    await expect(again.getByLabel("Work phone")).toHaveValue("+91 00000 21000");
    await step(page, /^3 Job/);
    await expect(again.getByLabel(/^Role/)).toHaveValue("team_lead");
    await expect(again.getByLabel(/^Department/)).toHaveValue(deskId());
    await expect(again.getByLabel(/^Unit/)).toHaveValue(
      localSql(`select unit_id from public.departments where code = :'code';`, {
        code: DESK.code,
      }),
    );
    await expect(again.getByLabel("Designation")).toHaveValue("Desk lead");
    await expect(again.getByLabel("Employment type")).toHaveValue("contract");
    await expect(again.getByLabel(/^Joining date/)).toHaveValue(istDate(10));
    await expect(again.getByLabel("Probation ends")).toHaveValue(istDate(100));
    await expect(
      again.getByRole("checkbox", { name: "Sat" }),
    ).not.toBeChecked();
    await expect(again.getByRole("checkbox", { name: "Fri" })).toBeChecked();
    await step(page, /^4 Work setup/);
    await expect(
      again.getByRole("checkbox", {
        name: new RegExp(`Make them the lead of ${DESK.name}`),
      }),
    ).toBeChecked();
    await step(page, /^5 Daily work/);
    await expect(again.getByLabel("Daily update on")).toBeChecked();
    await expect(again.getByLabel("Capacity points per week")).toHaveValue(
      "15",
    );
    await step(page, /^6 First week/);
    await expect(again.getByRole("checkbox", { name: "Laptop" })).toBeChecked();
    await expect(again.getByLabel("Intro meeting (IST)")).toHaveValue(
      `${istDate(10)}T10:30`,
    );
    await expect(
      again.getByRole("checkbox", { name: "E2E21 desk handbook" }),
    ).toBeChecked();
    await expect(again.getByLabel("Welcome note")).toHaveValue(
      "Welcome to the desk.",
    );

    // ⑦ Review: what the approval will make, then Create waits for the checks (no manager).
    await step(page, /^7 Review/);
    await expect(
      again
        .getByRole("table", { name: "Joiner checklist" })
        .getByText("Access: Laptop", { exact: true }),
    ).toBeVisible();
    await expectNoAxeViolations(page, "the review of a joiner sheet");
    await expect(again.getByText(/Google Sheet/)).toHaveCount(0);
    await saved(page);
    const send = again.getByRole("button", { name: "Send for approval" });
    await expect(send).toBeDisabled();
    await expect(again.getByText(/^Fix \d+ checks? first$/)).toBeVisible();
    await expect(again.getByText("Pick a manager")).toBeVisible();

    // The manager; then Create sends the sheet to the Business Head.
    await step(page, /^3 Job/);
    await again.getByLabel(/^Manager/).selectOption(CHITRA);
    await step(page, /^7 Review/);
    await saved(page);
    await expect(again.locator("#create-blocked")).toHaveText(
      /Create sends this sheet to Bharat T\. to approve/,
    );
    await expect(send).toBeEnabled();
    await send.click();
    await expect(page.locator("[data-submitted]")).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByText(/Sent to Bharat T\. for approval/),
    ).toBeVisible();

    // H-1: sent, nothing made, no lead reach.
    expect(
      localSql(
        `select status || ' ' || (approver_id = :'bh')::text || ' ' || (person_id is null)::text
         from public.joiner_setups where id = :'id';`,
        { id: sheetId, bh: BHARAT.id },
      ),
    ).toBe("submitted true true");
    // Panel only (P1-T25): the sheet carries no Google Sheet choice (the column keeps its default).
    expect(
      localSql(
        `select sheet_setup_by from public.joiner_setups where id = :'id';`,
        { id: sheetId },
      ),
    ).toBe("none");
    expect(
      localSql(
        `select count(*) from public.people where lower(work_email) = lower(:'email');`,
        { email: JOINER.email },
      ),
    ).toBe("0");
    expect(
      localSql(
        `select link_query from public.notifications
         where recipient_id = :'bh' and record_type = 'joiner_setup' and record_id = :'id' and done_at is null;`,
        { id: sheetId, bh: BHARAT.id },
      ),
    ).toBe(`joiner_approval=${sheetId}`);
    await page.context().close();
  });

  test("the Business Head approves in the centred window; the person and everything exist, and the lead changes", async ({
    browser,
  }) => {
    test.skip(sheetId === "", "needs the sheet from the first test");
    test.setTimeout(120_000);
    const page = await signInAs(browser, BHARAT);
    await page.goto(`/people?joiner_approval=${sheetId}`);
    const dialog = page.getByRole("dialog", { name: "Approve a new joiner" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(`${JOINER.name}, Team Lead`)).toBeVisible();
    await expect(dialog.getByText(DESK.name).first()).toBeVisible();
    await expect(
      dialog.getByText("HR adds them after your approval"),
    ).toBeVisible();
    // Panel only (P1-T25): nothing to approve about a Google Sheet.
    await expect(dialog.getByText(/Google Sheet/)).toHaveCount(0);
    await expectNoAxeViolations(page, "Joiner approval window");
    // The sheet is another one since this window was opened: nothing is approved, and the new one is there to read.
    localSql(
      `update public.joiner_setups set welcome_note = 'Sent again.', updated_at = now() where id = :'id';`,
      { id: sheetId },
    );
    const approve = dialog.getByRole("button", { name: "Approve and create" });
    await approve.click();
    await expect(dialog.locator("[data-changed]")).toContainText(
      "This sheet was changed after you opened it",
      { timeout: 30_000 },
    );
    await expect(
      dialog.getByText("Sent again.", { exact: true }),
    ).toBeVisible();
    expect(
      localSql(`select status from public.joiner_setups where id = :'id';`, {
        id: sheetId,
      }),
    ).toBe("submitted");
    await expectNoAxeViolations(page, "a joiner sheet changed before approval");
    await approve.click();
    await expect(dialog.getByRole("status")).toHaveText(/^Approved: /, {
      timeout: 30_000,
    });

    const person = localSql(
      `select person_id from public.joiner_setups where id = :'id' and status = 'created';`,
      { id: sheetId },
    );
    expect(person).toMatch(UUID);
    expect(
      localSql(
        `select role || ' ' || employment_status || ' ' || (manager_id = :'chitra')::text || ' '
                || coalesce(employee_code, '-') || ' ' || capacity_points_per_week
         from public.people where id = :'p';`,
        { p: person, chitra: CHITRA },
      ),
    ).toBe(`team_lead onboarding true ${JOINER.code} 15`);
    expect(
      localSql(
        `select count(*) from public.people_private where person_id = :'p';`,
        { p: person },
      ),
    ).toBe("1");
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
    expect(
      localSql(
        `select status || ' ' || (approver_id = :'bh')::text from public.setup_requests
         where person_id = :'p' and kind = 'department_lead';`,
        { p: person, bh: BHARAT.id },
      ),
    ).toBe("approved true");
    expect(
      localSql(
        `select (lead_person_id = :'p')::text from public.departments where code = :'code';`,
        { p: person, code: DESK.code },
      ),
    ).toBe("true");
    await page.context().close();
  });

  test("HR adds the private step after the approval; it never reaches the sheet or the audit log", async ({
    browser,
  }) => {
    test.skip(sheetId === "", "needs the sheet from the first test");
    const page = await signInAs(browser, HR);
    await page.goto(`/people?joiner=${sheetId}`);
    const details = page.locator("[data-private-details]");
    await expect(details).toBeVisible({ timeout: 20_000 });
    await expect(details.getByText(/Not filled yet/)).toBeVisible();
    await details.getByLabel("Personal phone").fill(PRIVATE_PHONE);
    await details.getByLabel("Emergency contact").fill(PRIVATE_CONTACT);
    await details
      .getByRole("button", { name: "Save the private details" })
      .click();
    await expect(details.getByRole("status")).toHaveText(
      "Saved to the private record.",
    );
    const person = localSql(
      `select person_id from public.joiner_setups where id = :'id';`,
      { id: sheetId },
    );
    expect(
      localSql(
        `select personal_phone || ' | ' || emergency_contact from public.people_private where person_id = :'p';`,
        { p: person },
      ),
    ).toBe(`${PRIVATE_PHONE} | ${PRIVATE_CONTACT}`);
    // M1: neither the draft nor any audit row holds a private value.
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
});
