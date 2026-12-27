import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  type Browser,
  type BrowserContext,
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

// F17 access requests and delegation (P1-T17), against local Supabase:
// request -> the Team Lead approves -> the brand is visible -> the grant
// expires -> no access again; then cover set up and ended on
// /settings/delegation, and a remark assigned to the person away reaches the
// cover. axe runs on the panel, the queue and the delegation page.
//
// Then Tara is on leave and nobody stands in (Q-19): the Business Head or HR
// decides, and HR does so without seeing the brand.
//
// People: four fictional people made for this file only, so no other
// spec's seeded people are touched (the files run in parallel): Tara T17,
// Team Lead of SEO; Uday T17, SEO employee under her; and Vikram T17, Team
// Lead of Influencer and Tara's manager, who never signs in (he acts
// through the database API with claims only); and Hema T17, an employee of the
// HR department who has the role HR only during her test, so that no other
// spec finds one more HR person. They are inserted as the
// database owner (on conflict do nothing). Tara and Uday sign in once
// through the test sign-in (KIGANTO_TEST_SIGN_IN=on, never in production)
// before their account is linked, then are linked through a verified Google
// identity. Identity ids start with "e2e17-".
//
// Expiry is set through SQL (the grant's expires_at moved into the past):
// the reach functions read expires_at > now(), so the next page load shows
// no access, with no job involved.
//
// Cleanup: the three people are unlinked and their test accounts deleted. The
// people rows, the request, grant, delegation and notifications stay until
// the next `supabase db reset` (no delete on business tables, G-17).

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const SCREENSHOTS = process.env.E2E_ACCESS_SCREENSHOTS ?? "";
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
}

const TARA: Person = {
  id: "a1700000-0000-4000-8000-000000000001",
  email: "tara.t17@kigantoglobal.test",
  name: "Tara T.",
};
const UDAY: Person = {
  id: "a1700000-0000-4000-8000-000000000002",
  email: "uday.t17@kigantoglobal.test",
  name: "Uday T.",
};
const VIKRAM: Person = {
  id: "a1700000-0000-4000-8000-000000000003",
  email: "vikram.t17@kigantoglobal.test",
  name: "Vikram T.",
};
const HEMA: Person = {
  id: "a1700000-0000-4000-8000-000000000004",
  email: "hema.t17@kigantoglobal.test",
  name: "Hema T.",
};
const PEOPLE = [TARA, UDAY, HEMA];
const BHARAT_ID = "a0000000-0000-4000-8000-000000000002"; // Business Head
const LEAVE_ID = "e1700000-0000-4000-8000-000000000001";
const CHITRA_ID = "a0000000-0000-4000-8000-000000000003"; // Digital Marketing Head

const BRAND = {
  id: "b0000000-0000-4000-8000-000000000004",
  slug: "mock-motors",
  name: "Mock Motors",
};
const REASON = "F17 check: covering the Mock Motors SEO audit this week";

// ---------------------------------------------------------------- database

function makePeople() {
  // Vikram first (Tara's manager). His auth_user_id is a value no auth user has, so claims with it
  // as sub act as him; nobody can sign in as him.
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                                designation, employment_status, employment_type, joined_on, location,
                                daily_update_required, capacity_points_per_week, auth_user_id)
     select :'id'::uuid, :'email', :'full', :'display', 'team_lead', u.id, d.id, :'manager'::uuid,
            'Team Lead, Influencer', 'active', 'full_time', current_date - 500, 'Head office',
            rp.daily_update_required, rp.capacity_points_per_week, :'id'::uuid
     from public.business_units u, public.departments d, public.role_profiles rp
     where u.code = 'agency' and d.code = 'influencer' and rp.role = 'team_lead'
     on conflict (id) do nothing;`,
    {
      id: VIKRAM.id,
      email: VIKRAM.email,
      full: "Vikram T17",
      display: VIKRAM.name,
      manager: CHITRA_ID,
    },
  );
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                                designation, employment_status, employment_type, joined_on, location,
                                daily_update_required, capacity_points_per_week)
     select :'id'::uuid, :'email', :'full', :'display', 'team_lead', u.id, d.id, :'manager'::uuid,
            'Team Lead, SEO', 'active', 'full_time', current_date - 400, 'Head office',
            rp.daily_update_required, rp.capacity_points_per_week
     from public.business_units u, public.departments d, public.role_profiles rp
     where u.code = 'agency' and d.code = 'seo' and rp.role = 'team_lead'
     on conflict (id) do nothing;`,
    {
      id: TARA.id,
      email: TARA.email,
      full: "Tara T17",
      display: TARA.name,
      manager: VIKRAM.id,
    },
  );
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                                designation, employment_status, employment_type, joined_on, location,
                                daily_update_required, capacity_points_per_week)
     select :'id'::uuid, :'email', :'full', :'display', 'employee', u.id, d.id, :'manager'::uuid,
            'SEO Executive', 'active', 'full_time', current_date - 200, 'Head office',
            rp.daily_update_required, rp.capacity_points_per_week
     from public.business_units u, public.departments d, public.role_profiles rp
     where u.code = 'agency' and d.code = 'seo' and rp.role = 'employee'
     on conflict (id) do nothing;`,
    {
      id: UDAY.id,
      email: UDAY.email,
      full: "Uday T17",
      display: UDAY.name,
      manager: TARA.id,
    },
  );
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                                designation, employment_status, employment_type, joined_on, location,
                                daily_update_required, capacity_points_per_week)
     select :'id'::uuid, :'email', :'full', :'display', 'employee', d.unit_id, d.id, :'manager'::uuid,
            'HR Executive', 'active', 'full_time', current_date - 200, 'Head office',
            rp.daily_update_required, rp.capacity_points_per_week
     from public.departments d, public.role_profiles rp
     where d.code = 'hr' and rp.role = 'employee'
     on conflict (id) do nothing;`,
    {
      id: HEMA.id,
      email: HEMA.email,
      full: "Hema T17",
      display: HEMA.name,
      manager: BHARAT_ID,
    },
  );
}

/**
 * A rerun (a worker restart, a CI retry) starts clean: Uday's waiting
 * requests are withdrawn, his grants ended and Tara's cover ended, as the
 * owner (the triggers act only for signed-in callers).
 */
function resetState() {
  localSql(
    `update public.access_requests set status = 'withdrawn' where person_id = :'uday'::uuid and status = 'pending';
     update public.access_grants set expires_at = now() - interval '1 minute'
       where person_id = :'uday'::uuid and (expires_at is null or expires_at > now());
     update public.delegations set starts_on = least(starts_on, current_date - 1), ends_on = current_date - 1
       where from_person_id = :'tara'::uuid and ends_on >= work.local_date(now());
     update public.leave_requests set status = 'cancelled' where id = :'leave'::uuid;
     update public.people set role = 'employee' where id = :'hema'::uuid and role = 'hr';`,
    { uday: UDAY.id, tara: TARA.id, hema: HEMA.id, leave: LEAVE_ID },
  );
}

function sqlAs(
  who: Person,
  sql: string,
  vars: Record<string, string> = {},
): string {
  const out = localSql(
    `begin;
     \\o /dev/null
     select set_config('request.jwt.claims',
       json_build_object('sub', (select auth_user_id from public.people where id = :'as_person'), 'role', 'authenticated')::text, true);
     \\o
     set local role authenticated;
     ${sql}
     commit;`,
    { ...vars, as_person: who.id },
  );
  return out.split("\n").filter(Boolean).pop() ?? "";
}

// ---------------------------------------------------------------- sessions

const sessions = new Map<string, string>();

async function ensureTestAccount(browser: Browser, email: string) {
  const context = await browser.newContext();
  const response = await context.request.post(
    `${SUPABASE_URL}/auth/v1/signup`,
    {
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: `Bearer ${PUBLISHABLE_KEY}`,
        "Content-Type": "application/json",
      },
      data: { email, password: TEST_PASSWORD },
      failOnStatusCode: false,
    },
  );
  if (!response.ok()) {
    const body = (await response.json()) as { error_code?: string };
    expect(body.error_code, `sign-up of ${email}`).toBe("user_already_exists");
  }
  await context.close();
}

function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    {
      email: who.email,
    },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e17-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e17-' || :'user',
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
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e17-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.id, email: who.email },
  );
}

async function prepareSession(browser: Browser, who: Person, folder: string) {
  unlink(who);
  await ensureTestAccount(browser, who.email);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  const file = join(folder, `${who.email}.json`);
  await context.storageState({ path: file });
  await context.close();
  sessions.set(who.id, file);
}

async function as(
  browser: Browser,
  who: Person,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    storageState: sessions.get(who.id),
  });
  const page = await context.newPage();
  return { context, page };
}

async function screenshot(page: Page, name: string) {
  if (!SCREENSHOTS) return;
  mkdirSync(SCREENSHOTS, { recursive: true });
  await page.screenshot({
    path: join(SCREENSHOTS, `${name}.png`),
    fullPage: true,
  });
}

// ---------------------------------------------------------------- the tests

test.describe("access requests and delegation (F17, P1-T17)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(180_000);
    makePeople();
    resetState();
    const folder = info.outputPath("sessions");
    mkdirSync(folder, { recursive: true });
    for (const who of PEOPLE) await prepareSession(browser, who, folder);
  });

  test.afterAll(() => {
    for (const who of PEOPLE) unlink(who);
  });

  test("F17: request -> the Team Lead approves -> visible -> the grant expires -> no access again", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    expect(
      sqlAs(UDAY, `select count(*) from public.brands where id = :'b'::uuid;`, {
        b: BRAND.id,
      }),
    ).toBe("0");

    // 1. Uday opens the brand: the no-access panel with Request access, no brand name sent.
    const uday = await as(browser, UDAY);
    const bodies: Promise<string>[] = [];
    uday.page.on("response", (response) => {
      bodies.push(response.text().catch(() => ""));
    });
    await uday.page.goto(`/brands/${BRAND.slug}`);
    await expect(
      uday.page.getByRole("heading", {
        name: "You do not have access to this brand",
      }),
    ).toBeVisible();
    const form = uday.page.getByRole("form", {
      name: "Request access to this brand",
    });
    await expect(form).toBeVisible();
    await expect(
      form.getByText(`${TARA.name} decides.`, { exact: false }),
    ).toBeVisible();
    await expectNoAxeViolations(
      uday.page,
      "the no-access panel with Request access",
    );
    await screenshot(uday.page, "f17-1-no-access");

    // An empty reason is refused in the browser; a real one is sent.
    await form.getByRole("button", { name: "Request access" }).click();
    await expect(form.getByRole("status")).toHaveText(
      "Say why you need access.",
    );
    await form.getByLabel("Why do you need it?").fill(REASON);
    await form.getByRole("button", { name: "Request access" }).click();
    // The answer is the same whether or not the brand exists (security L-3):
    // "Request sent" in place, no refresh; the waiting request shows on the
    // next visit.
    await expect(
      uday.page.getByText(`Request sent. ${TARA.name} decides.`),
    ).toBeVisible();
    await uday.page.reload();
    await expect(uday.page.getByText(/You asked for access on/)).toBeVisible();
    await expect(
      uday.page.getByRole("button", { name: "Withdraw request" }),
    ).toBeVisible();
    await uday.page.waitForLoadState("networkidle");
    const seen = await Promise.all(bodies);
    expect(seen.filter((body) => body.includes(BRAND.name))).toEqual([]);

    const requestId = localSql(
      `select id from public.access_requests where person_id = :'p'::uuid and scope_id = :'b'::uuid and status = 'pending';`,
      { p: UDAY.id, b: BRAND.id },
    );
    expect(requestId).toMatch(UUID);
    // Routed to his Team Lead, who is told.
    expect(
      localSql(
        `select concat_ws(' | ', kind, reason, title, link_path, link_query) from public.notifications
         where recipient_id = :'tara'::uuid and record_type = 'access_request' and record_id = :'r'::uuid;`,
        { tara: TARA.id, r: requestId },
      ),
    ).toBe(
      `access_requested | access | ${UDAY.name} asked for access to a brand | /access-requests | request=${requestId}`,
    );
    // The queue names the brand only to an approver who can see it (L-4).
    const taraSees =
      sqlAs(TARA, `select public.can_see_brand(:'b'::uuid);`, {
        b: BRAND.id,
      }) === "t";
    const asked = taraSees ? BRAND.name : "a brand";

    // 2. Tara approves it for a week in the queue.
    const tara = await as(browser, TARA);
    // The notification's link opens the request outlined (QA L-b).
    await tara.page.goto(`/access-requests?request=${requestId}`);
    await expect(tara.page.locator(`#request-${requestId}`)).toHaveAttribute(
      "data-outlined",
      "true",
    );
    const waiting = tara.page.getByRole("region", { name: "Waiting for you" });
    await expect(
      waiting.getByRole("heading", {
        name: `${UDAY.name} asked for ${asked}`,
      }),
    ).toBeVisible();
    await expect(waiting.getByText(REASON)).toBeVisible();
    await expectNoAxeViolations(tara.page, "the access request queue");
    await screenshot(tara.page, "f17-2-queue");
    const decide = waiting.getByRole("form", {
      name: `Decide on ${UDAY.name}'s request for ${asked}`,
    });
    await decide.getByLabel("Access for").selectOption({ label: "1 week" });
    await decide.getByLabel("Note (optional)").fill("For the audit week");
    await decide.getByRole("button", { name: "Approve" }).click();
    await expect(
      tara.page
        .getByRole("region", { name: "Waiting for you" })
        .getByRole("heading", {
          name: "Nothing waiting for you",
        }),
    ).toBeVisible();
    const decided = tara.page.getByRole("region", {
      name: "Decided and other requests",
    });
    await expect(
      decided.getByRole("heading", {
        name: `${UDAY.name} asked for ${asked}`,
      }),
    ).toBeVisible();
    expect(
      localSql(
        `select concat_ws(' | ', g.granted_by = :'tara'::uuid, g.expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour')
         from public.access_grants g where g.request_id = :'r'::uuid;`,
        { tara: TARA.id, r: requestId },
      ),
    ).toBe("t | t");

    // 3. Uday now sees the brand.
    await uday.page.goto(`/brands/${BRAND.slug}`);
    await expect(
      uday.page.getByRole("heading", { level: 1, name: BRAND.name }),
    ).toBeVisible();
    await uday.page.goto("/access-requests");
    const mine = uday.page.getByRole("region", { name: "Your requests" });
    await expect(
      mine.getByRole("heading", { name: `Access to ${BRAND.name}` }),
    ).toBeVisible();
    await expect(mine.getByText("Approved", { exact: true })).toBeVisible();
    await expect(
      mine.getByRole("link", { name: `Open ${BRAND.name}` }),
    ).toHaveAttribute("href", `/brands/${BRAND.slug}`);

    // 4. The grant expires: no access again, and the request shows as expired.
    localSql(
      `update public.access_grants set expires_at = now() - interval '1 minute' where request_id = :'r'::uuid;`,
      { r: requestId },
    );
    await uday.page.goto(`/brands/${BRAND.slug}`);
    await expect(
      uday.page.getByRole("heading", {
        name: "You do not have access to this brand",
      }),
    ).toBeVisible();
    await expect(
      uday.page.getByRole("form", { name: "Request access to this brand" }),
    ).toBeVisible();
    await uday.page.goto("/access-requests");
    await expect(
      uday.page
        .getByRole("region", { name: "Your requests" })
        .getByText("Expired", { exact: true }),
    ).toBeVisible();

    await uday.context.close();
    await tara.context.close();
  });

  test("F17: cover set up on /settings/delegation; a remark assigned to the person away reaches the cover; ended", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const tara = await as(browser, TARA);
    await tara.page.goto("/settings/delegation");
    await expect(
      tara.page.getByRole("heading", { level: 1, name: "Delegation" }),
    ).toBeVisible();
    const form = tara.page.getByRole("form", { name: "Set up cover" });
    await form.getByLabel("Who covers").selectOption({ label: UDAY.name });
    await expectNoAxeViolations(tara.page, "the delegation page");
    await form.getByRole("button", { name: "Set up cover" }).click();
    await expect(form.getByRole("status")).toHaveText("Cover set up.");
    const card = tara.page.getByRole("article", {
      name: `${UDAY.name} covers for you`,
    });
    await expect(card).toBeVisible();
    await expect(card.getByText("Running")).toBeVisible();
    await screenshot(tara.page, "f17-3-delegation");

    // Vikram, her manager, gives Tara an instruction on her scorecard. Uday covers her remarks but
    // cannot read her scorecard: he gets a plain line on her behalf, with nothing from the remark.
    const kpiCode = localSql(
      `select code from public.kpi_definitions where role = 'team_lead' and department_code = 'seo' order by code limit 1;`,
    );
    const thread = sqlAs(
      VIKRAM,
      `select public.start_thread(p_record_type => 'kpi', p_record_id => :'tara'::uuid, p_page_key => 'performance',
         p_anchor => 'kpi:' || :'code', p_type => 'instruction'::public.thread_type,
         p_body => 'F17 check: send the keyword plan', p_assignee_id => :'tara'::uuid);`,
      { tara: TARA.id, code: kpiCode },
    );
    expect(thread).toMatch(UUID);
    expect(
      localSql(
        `select concat_ws(' | ', kind, reason, title, link_path, record_id is null, thread_id is null,
                          coalesce(body, '') not like '%keyword plan%')
         from public.notifications
         where recipient_id = :'uday'::uuid and on_behalf_of = :'tara'::uuid and kind = 'remark_assigned'
         order by created_at desc limit 1;`,
        { tara: TARA.id, uday: UDAY.id },
      ),
    ).toBe(
      `remark_assigned | assigned | Something new for ${TARA.name}, whom you cover | /settings/delegation | t | t | t`,
    );
    expect(
      localSql(
        `select count(*) from public.notifications
         where recipient_id = :'tara'::uuid and thread_id = :'t'::uuid and kind = 'remark_assigned';`,
        { tara: TARA.id, t: thread },
      ),
    ).toBe("1");

    // Ending it stops the copies.
    await card
      .getByRole("button", { name: `End cover: ${UDAY.name} covers for you` })
      .click();
    await expect(
      tara.page
        .getByRole("article", { name: `${UDAY.name} covers for you` })
        .getByText("Ended", { exact: true }),
    ).toBeVisible();
    expect(
      localSql(
        `select count(*) from public.delegations where from_person_id = :'tara'::uuid and ends_on >= work.local_date(now());`,
        { tara: TARA.id },
      ),
    ).toBe("0");
    await tara.context.close();
  });

  test("F17: the Team Lead is on leave and nobody stands in: HR decides, without seeing the brand (Q-19)", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    resetState();
    localSql(
      `update public.people set role = 'hr' where id = :'hema'::uuid;
       insert into public.leave_requests (id, person_id, from_date, to_date, kind, status)
       values (:'leave'::uuid, :'tara'::uuid, work.local_date(now()), work.local_date(now()) + 1, 'casual', 'approved')
       on conflict (id) do update set status = 'approved', from_date = excluded.from_date, to_date = excluded.to_date;`,
      { hema: HEMA.id, tara: TARA.id, leave: LEAVE_ID },
    );
    try {
      // 1. Uday reads who decides, before and after he asks.
      const uday = await as(browser, UDAY);
      await uday.page.goto(`/brands/${BRAND.slug}`);
      const form = uday.page.getByRole("form", {
        name: "Request access to this brand",
      });
      await expect(
        form.getByText("The Business Head or HR decides.", { exact: false }),
      ).toBeVisible();
      await form.getByLabel("Why do you need it?").fill(REASON);
      await form.getByRole("button", { name: "Request access" }).click();
      await expect(
        uday.page.getByText("Request sent. The Business Head or HR decides."),
      ).toBeVisible();
      const requestId = localSql(
        `select id from public.access_requests where person_id = :'p'::uuid and scope_id = :'b'::uuid and status = 'pending';`,
        { p: UDAY.id, b: BRAND.id },
      );
      expect(requestId).toMatch(UUID);
      const asked = () =>
        localSql(
          `select string_agg(case recipient_id when :'hema'::uuid then 'HR' when :'tara'::uuid then 'Tara' else 'Vikram' end
                             || case when done_at is null then '' else ' done' end, ', ' order by recipient_id)
           from public.notifications where record_id = :'r'::uuid and kind = 'access_requested'
             and recipient_id in (:'hema'::uuid, :'tara'::uuid, :'vikram'::uuid);`,
          {
            r: requestId,
            hema: HEMA.id,
            tara: TARA.id,
            vikram: VIKRAM.id,
          },
        );
      expect(asked()).toBe("HR");
      // The Business Head is asked too. The seeded one has a login only while another file runs, and nobody without a
      // login is told anything, so the message to them is supabase/tests/access/07_lead_cover's to check.
      expect(
        localSql(
          `select concat_ws(' | ', :'bharat'::uuid = any (a), :'hema'::uuid = any (a), :'tara'::uuid = any (a), :'vikram'::uuid = any (a))
           from access.asked_of(:'uday'::uuid, 'access') a;`,
          {
            bharat: BHARAT_ID,
            hema: HEMA.id,
            tara: TARA.id,
            vikram: VIKRAM.id,
            uday: UDAY.id,
          },
        ),
      ).toBe("t | t | f | f");

      // 2. HR reads who asks, for which brand and why, and approves it.
      const hema = await as(browser, HEMA);
      await hema.page.goto(`/access-requests?request=${requestId}`);
      const name = `${UDAY.name} asked for ${BRAND.name}`;
      const waiting = hema.page.getByRole("region", {
        name: "Waiting for you",
      });
      await expect(waiting.getByRole("heading", { name })).toBeVisible();
      await expect(
        waiting.locator(`#request-${requestId}`).getByText(REASON),
      ).toBeVisible();
      await expectNoAxeViolations(hema.page, "the queue of HR");
      await screenshot(hema.page, "f17-4-hr-queue");
      await waiting
        .getByRole("button", {
          name: `Approve ${UDAY.name}'s request for ${BRAND.name}`,
        })
        .click();
      await expect(
        hema.page
          .getByRole("region", { name: "Decided and other requests" })
          .locator(`#request-${requestId}`)
          .getByRole("heading", { name }),
      ).toBeVisible();
      expect(asked()).toBe("HR done");
      // The Team Lead reads who decided in their place.
      expect(
        localSql(
          `select concat_ws(' | ', title, done_at is null) from public.notifications
           where record_id = :'r'::uuid and kind = 'access_decided' and recipient_id = :'tara'::uuid;`,
          { r: requestId, tara: TARA.id },
        ),
      ).toBe(
        `${HEMA.name} in HR approved the request of ${UDAY.name} for a brand | t`,
      );

      // 3. It opens the brand to Uday, not to HR.
      await hema.page.goto(`/brands/${BRAND.slug}`);
      await expect(
        hema.page.getByRole("heading", {
          name: "You do not have access to this brand",
        }),
      ).toBeVisible();
      await uday.page.goto(`/brands/${BRAND.slug}`);
      await expect(
        uday.page.getByRole("heading", { level: 1, name: BRAND.name }),
      ).toBeVisible();
      await uday.context.close();
      await hema.context.close();
    } finally {
      resetState();
    }
  });
});
