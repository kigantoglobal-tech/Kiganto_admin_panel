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

// P2-T08, docs/02 F16: an Account Manager books a meeting with a Talent Manager who is in HR's private
// interview. Before anything is saved the panel says the person is busy, with the time and never the
// title; it is saved with a reason. Google Calendar is not connected: the page says so and shows no Meet
// link. The organiser moves it off the clash and back onto it: shown again, saved anyway, and the list is gone
// afterwards. The Talent Manager declines; the organiser cancels, and the meeting stays, readable at 375 px.
// Against local Supabase.
//
// Settings (names only), as f-brand-work.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local only),
// NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD, E2E_DATABASE_URL
// (local only), E2E_PSQL (optional).
//
// Fixtures of this file (ids e2e38000-...). Cleanup (afterAll, local database only): the fixtures' meetings,
// notifications, test accounts and links. Rows named in the append-only audit_log stay, unlinked.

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
  role: "account_manager" | "talent" | "hr";
  department: string;
  name: string;
  display: string;
}

const AM: Person = {
  person: "e2e38000-0000-4000-8000-000000000001",
  email: "e2e38.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E Calendar AM Fixture",
  display: "E2E Calendar AM",
};
const TALENT: Person = {
  person: "e2e38000-0000-4000-8000-000000000002",
  email: "e2e38.talent@kigantoglobal.test",
  role: "talent",
  department: "talent",
  name: "E2E Calendar Talent Fixture",
  display: "E2E Calendar Talent",
};
const HR: Person = {
  person: "e2e38000-0000-4000-8000-000000000003",
  email: "e2e38.hr@kigantoglobal.test",
  role: "hr",
  department: "hr",
  name: "E2E Calendar HR Fixture",
  display: "E2E Calendar HR",
};
const PEOPLE = [AM, TALENT, HR];
const PRIVATE_MEETING = "e2e38000-0000-4000-8000-0000000000a1";
const SECRET = "E2E38 private interview title";
const TITLE = "E2E38 plan the week";

/** Tomorrow in India, YYYY-MM-DD. */
const DAY = new Date(Date.now() + 330 * 60_000 + 86_400_000)
  .toISOString()
  .slice(0, 10);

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
                                employment_status, created_at)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id,
            'active', now() - interval '20 days'
     from public.departments d where d.code = :'department'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null,
                                    created_at = now() - interval '20 days';`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      department: who.department,
    },
  );
}

function authUser(who: Person): string {
  return localSql(`select id from auth.users where lower(email) = :'email';`, {
    email: who.email,
  });
}

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(who: Person) {
  const user = authUser(who);
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e38-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e38-' || :'user',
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

/** The meetings of this file and what they left; then the accounts and the people the audit log does not name. */
function removeAll() {
  localSql(
    `create temp table e2e38 as select id from public.meetings where organizer_id::text like 'e2e38000-%';
     delete from public.notifications where recipient_id::text like 'e2e38000-%';
     delete from public.alert_events where alert_id in (select id from public.alerts where record_id in (select id from e2e38));
     delete from public.alerts where record_id in (select id from e2e38);
     delete from public.meeting_participants where meeting_id in (select id from e2e38);
     delete from public.meetings where id in (select id from e2e38);
     update public.people set auth_user_id = null, first_sign_in_at = null where id::text like 'e2e38000-%';
     delete from auth.identities where provider_id like 'e2e38-%';
     delete from auth.users where lower(email) like 'e2e38.%@kigantoglobal.test';
     delete from public.people p where p.id::text like 'e2e38000-%'
       and not exists (select 1 from public.audit_log a where a.actor_id = p.id or a.record_id = p.id);`,
    {},
  );
}

/** HR's private interview with the Talent Manager: tomorrow, 11:00 to 12:00 in India. */
function addPrivateMeeting() {
  localSql(
    `insert into public.meetings (id, kind, title, starts_at, ends_at, organizer_id)
     values (:'id'::uuid, 'interview', :'title', (:'day' || 'T11:00:00+05:30')::timestamptz,
             (:'day' || 'T12:00:00+05:30')::timestamptz, :'hr'::uuid);
     insert into public.meeting_participants (meeting_id, person_id)
     values (:'id'::uuid, :'hr'::uuid), (:'id'::uuid, :'talent'::uuid);`,
    {
      id: PRIVATE_MEETING,
      title: SECRET,
      day: DAY,
      hr: HR.person,
      talent: TALENT.person,
    },
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Fcalendar");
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

test.describe("P2-T08 calendar (F16)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeAll();
    for (const who of PEOPLE) addFixture(who);
    addPrivateMeeting();
  });
  test.afterAll(() => removeAll());

  test("a clash is shown before saving, as busy and a time; no Meet link is pretended", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);

    // 1. The Account Manager opens the calendar and books.
    const am = await newPage(browser);
    await signInAndLink(am, request, AM);
    await am.goto("/calendar");
    await expect(
      am.getByRole("heading", { level: 1, name: "Calendar" }),
    ).toBeVisible();
    await expect(
      am.getByText("Google Calendar is not connected."),
    ).toBeVisible();
    await expectNoAxeViolations(am, "calendar");
    await am.getByRole("link", { name: "New meeting" }).click();
    await am.getByLabel("Title").fill(TITLE);
    await am.getByLabel("Kind").selectOption("review");
    await am.getByLabel("Starts").fill(`${DAY}T11:30`);
    await am.getByLabel("Ends").fill(`${DAY}T12:30`);
    await am.getByLabel("Add a person").selectOption({ label: TALENT.display });
    await am.getByRole("button", { name: "Book meeting" }).click();

    // 2. Not saved: busy and the time, never what the other meeting is.
    const clash = am.getByRole("alert").filter({ hasText: "Not saved yet" });
    await expect(clash).toContainText(`${TALENT.display} is busy on`);
    await expect(clash).toContainText("11:30 am to 12:00 pm");
    await expect(am.getByText(SECRET)).toHaveCount(0);
    expect(await am.content()).not.toContain(PRIVATE_MEETING);
    expect(
      localSql(`select count(*) from public.meetings where title = :'title';`, {
        title: TITLE,
      }),
    ).toBe("0");
    await expect(am.getByLabel("Kind")).toHaveValue("review");
    await expectNoAxeViolations(am, "meeting clash");

    // 3. Saved with a reason; no Meet link.
    await am.getByLabel("Reason to save it anyway").fill("Only free time");
    await am.getByRole("button", { name: "Save anyway" }).click();
    await expect(
      am.getByRole("heading", { level: 1, name: TITLE }),
    ).toBeVisible();
    await expect(am).toHaveURL(/\/calendar\/[0-9a-f-]{36}$/);
    const url = am.url();
    await expect(
      am.getByText("No Meet link: Google Calendar is not connected"),
    ).toBeVisible();
    await expect(am.locator('a[href*="meet.google.com"]')).toHaveCount(0);
    await expect(am.getByText("Only free time")).toBeVisible();
    await expectNoAxeViolations(am, "meeting");

    // 4. Moved to a free time, then back onto the clash: shown again, saved anyway, and no old clash stays.
    const change = am.getByRole("form", { name: "Change meeting" });
    const save = change.getByRole("button", { name: "Save changes" });
    await change.getByLabel("Starts").fill(`${DAY}T15:00`);
    await change.getByLabel("Ends").fill(`${DAY}T16:00`);
    await save.click();
    await expect(am.getByText("3:00 pm to 4:00 pm")).toBeVisible();
    await expect(clash).toHaveCount(0);
    await change.getByLabel("Starts").fill(`${DAY}T11:15`);
    await change.getByLabel("Ends").fill(`${DAY}T12:15`);
    await save.click();
    await expect(clash).toContainText(`${TALENT.display} is busy on`);
    await expect(clash).toContainText("11:15 am to 12:00 pm");
    await change
      .getByLabel("Reason to save it anyway")
      .fill("Moved with their consent");
    await change.getByRole("button", { name: "Save anyway" }).click();
    await expect(am.getByText("11:15 am to 12:15 pm")).toBeVisible();
    await expect(am.getByText("Moved with their consent")).toBeVisible();
    await expect(clash).toHaveCount(0);
    await expect(save).toBeVisible();

    // The card of the day says the clash, and of the other meeting nothing but that they are busy.
    await am.goto(`/calendar?week=${DAY}`);
    const day = am
      .locator("[data-meeting-id]")
      .filter({ has: am.getByRole("link", { name: TITLE }) });
    await expect(day.getByText("Clash", { exact: true })).toBeVisible();
    await expect(day.locator("[data-clash]")).toHaveText(
      `${TALENT.display} also busy with something else at this time`,
    );
    await expect(am.getByText(SECRET)).toHaveCount(0);

    // 5. HR's meeting does not open for the Account Manager.
    await am.goto(`/calendar/${PRIVATE_MEETING}`);
    await expect(am.getByText("This meeting is not available")).toBeVisible();

    // 6. The Talent Manager answers; they do not get the organiser's form.
    const talent = await newPage(browser);
    await signInAndLink(talent, request, TALENT);
    await talent.goto(url);
    await expect(
      talent.getByRole("heading", { name: "Change this meeting" }),
    ).toHaveCount(0);
    await talent.getByRole("button", { name: "Decline" }).click();
    await expect(
      talent.getByRole("button", { name: "Decline" }),
    ).toHaveAttribute("aria-pressed", "true");

    // 7. The organiser cancels; the meeting stays, marked cancelled.
    await am.goto(url);
    await am.getByRole("button", { name: "Cancel meeting" }).click();
    await expect(am.getByText("Cancelled", { exact: true })).toBeVisible();
    expect(
      localSql(`select status from public.meetings where title = :'title';`, {
        title: TITLE,
      }),
    ).toBe("cancelled");

    // 8. At 375 px the week does not scroll sideways, and the cancelled meeting's title can be read.
    await am.setViewportSize({ width: 375, height: 812 });
    await am.goto(`/calendar?week=${DAY}`);
    const title = am.getByRole("link", { name: TITLE }).first();
    await expect(title).toBeVisible();
    // Cancelled, so it clashes with nothing any more.
    const card = am
      .locator("[data-meeting-id]")
      .filter({ has: am.getByRole("link", { name: TITLE }) })
      .first();
    await expect(card.locator("[data-clash]")).toHaveCount(0);
    const box = await title.locator("xpath=..").boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(150);
    expect(
      await am.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await expectNoAxeViolations(am, "calendar at 375 px");
  });
});
