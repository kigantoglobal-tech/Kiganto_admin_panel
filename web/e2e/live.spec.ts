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

// P5 live (Q-49, docs/03 section 5, docs/07 section 10): what one person writes
// shows on the open page of another without a reload, and a client issue has
// its alert, and its line in the bell, within seconds. The job runs from
// pg_cron as on the server (it is not scheduled on a local database: this file
// schedules it, and takes it away). Text that is being typed is never lost.
// Against local Supabase.
//
// Settings (names only): as f14-client-issues.spec.ts.
// Fixtures of this file (ids e2e74000-...); identity ids start with "e2e74-".
// Cleanup (afterAll, local database only): as f14, and the job.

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
  role: "account_manager" | "business_head";
  department: string;
  name: string;
  display: string;
}

const AM: Person = {
  person: "e2e74000-0000-4000-8000-000000000001",
  email: "e2e74.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E Live AM Fixture",
  display: "E2E Live AM",
};
/** Has the page open, and touches nothing. */
const HEAD: Person = {
  person: "e2e74000-0000-4000-8000-000000000002",
  email: "e2e74.head@kigantoglobal.test",
  role: "business_head",
  department: "management",
  name: "E2E Live Head Fixture",
  display: "E2E Live Head",
};
const PEOPLE = [AM, HEAD];
const BRAND = {
  id: "e2e74000-0000-4000-8000-0000000000b1",
  slug: "e2e74-live",
  name: "E2E Live Fixture",
};
const SUMMARY = "E2E74 the client saw a wrong price";
const SECOND = "E2E74 the client asks for a call";
/** What we promise: the job runs every 5 seconds. The rest is for a slow machine. */
const PROMISE_S = 15;
const ON_THE_PAGE = 30_000;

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

function addBrand() {
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id)
     values (:'brand'::uuid, :'slug'::text, :'name'::text, 'client', 'active', :'am'::uuid)
     on conflict (id) do update set account_manager_id = excluded.account_manager_id, status = 'active';
     insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
     values (:'brand'::uuid, :'am'::uuid, 'account_manager'::public.member_role, current_date - 30);`,
    {
      brand: BRAND.id,
      slug: BRAND.slug,
      name: BRAND.name,
      am: AM.person,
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
     values ('e2e74-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e74-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e74-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person' or record_id = :'person')
       and not exists (select 1 from public.brands where account_manager_id = :'person');
     -- A fixture the audit log keeps must not count as a second Business Head
     -- (threads.page_owner needs exactly one).
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person' and role = 'business_head';`,
    { person: who.person, email: who.email },
  );
}

function removeData() {
  localSql(
    `delete from public.notifications where alert_id in (select id from public.alerts where brand_id = :'brand'::uuid)
       or (kind = 'issue_assigned' and record_id = :'brand'::uuid);
     delete from public.alert_events where alert_id in (select id from public.alerts where brand_id = :'brand'::uuid);
     delete from public.alerts where brand_id = :'brand'::uuid;
     delete from public.client_issues where brand_id = :'brand'::uuid;
     delete from public.brand_members where brand_id = :'brand'::uuid;`,
    { brand: BRAND.id },
  );
}

/**
 * The job of staging and production (private.schedule_live_jobs), under a name of this file. What other files and the
 * fixtures here changed is forgotten first: it would raise alerts on the seeded people, and they stay for the files after
 * this one.
 */
function startJob() {
  localSql(
    `delete from private.live_marks;
     update private.live_rules set marked_at = null;
     update private.live_sent set marked_at = null;
     select cron.schedule('e2e74-live', '5 seconds', 'select private.live_tick()');`,
    {},
  );
}
function stopJob() {
  localSql(
    `select cron.unschedule(jobid) from cron.job where jobname = 'e2e74-live';`,
    {},
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Fbrands");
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

/** A mark that a reload would take away. */
async function mark(page: Page) {
  await page.evaluate(() => {
    (window as unknown as { e2eOpen: boolean }).e2eOpen = true;
  });
}
function marked(page: Page) {
  return page.evaluate(
    () => (window as unknown as { e2eOpen?: boolean }).e2eOpen === true,
  );
}

test.describe("Q-49 live", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    stopJob();
    removeData();
    for (const who of PEOPLE) unlink(who);
    for (const who of PEOPLE) addFixture(who);
    addBrand();
  });
  test.afterAll(() => {
    stopJob();
    removeData();
    for (const who of [...PEOPLE].reverse()) unlink(who);
  });

  test("a client issue shows on an open page and raises its alert, without a reload", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const head = await newPage(browser);
    await signInAndLink(head, request, HEAD);
    const am = await newPage(browser);
    await signInAndLink(am, request, AM);
    // The first page of each writes down that they were here: before the job.
    await am.goto(`/brands/${BRAND.slug}`);
    await head.goto(`/brands/${BRAND.slug}`);
    startJob();
    const watched = head.locator("section#issues");
    await expect(
      watched.getByRole("heading", { name: "No open client issues" }),
    ).toBeVisible();
    // Not [data-live] alone: the bell has that one too.
    const live = (page: Page) =>
      page.locator("[data-live-read]").filter({ visible: true });
    const line = live(head);
    await expect(line).toHaveAttribute("data-live", "live", {
      timeout: ON_THE_PAGE,
    });
    await expect(line).toHaveText(/^Live · updated \d{1,2}:\d{2} (am|pm)$/);
    await expectNoAxeViolations(head, "/brands/[slug] with the live line");
    await mark(head);

    // 1. Somebody else writes down a problem of the client.
    const section = am.locator("section#issues");
    await section.getByRole("button", { name: "Log an issue" }).click();
    const form = section.getByRole("form", { name: "Log a client issue" });
    await form
      .getByLabel("What the client asked or complained about")
      .fill(SUMMARY);
    await form.getByLabel("Severity", { exact: true }).selectOption("critical");
    await form.getByRole("button", { name: "Save issue" }).click();
    await expect(
      section.locator("li[data-issue]", { hasText: SUMMARY }),
    ).toBeVisible();

    // 2. It is on the open page of the Business Head, who did nothing.
    await expect(
      watched.locator("li[data-issue]", { hasText: SUMMARY }),
    ).toBeVisible({ timeout: ON_THE_PAGE });
    expect(await marked(head), "the page was not loaded again").toBe(true);

    // 3. The alert was raised within the time we promise, and they were told.
    const raised = () =>
      localSql(
        `select coalesce(max(ceil(extract(epoch from a.first_seen_at - i.created_at))), -1)
           || ' ' || count(*) || ' ' || count(n.id)
         from public.client_issues i
         join public.alerts a on a.record_id = i.id and a.rule_code = 'client_issue_raised' and a.state = 'open'
         left join public.notifications n on n.alert_id = a.id and n.recipient_id = :'head'::uuid
         where i.brand_id = :'brand'::uuid;`,
        { brand: BRAND.id, head: HEAD.person },
      );
    await expect.poll(raised, { timeout: ON_THE_PAGE }).toMatch(/^-?\d+ 1 1$/);
    expect(Number(raised().split(" ")[0])).toBeLessThanOrEqual(PROMISE_S);

    // 4. What somebody is typing stays, and the change waits for them.
    await section.getByRole("button", { name: "Log an issue" }).click();
    const text = form.getByLabel("What the client asked or complained about");
    await text.fill("E2E74 half a sentence");
    await expect(live(am)).toHaveAttribute("data-live", "live", {
      timeout: ON_THE_PAGE,
    });
    localSql(
      `insert into public.client_issues (brand_id, raised_on, summary, severity)
       values (:'brand'::uuid, now(), :'text', 'high');`,
      { brand: BRAND.id, text: SECOND },
    );
    await expect(live(am)).toContainText("changes show when you are done", {
      timeout: 2 * ON_THE_PAGE,
    });
    await expect(text).toHaveValue("E2E74 half a sentence");
    await expect(section.getByText(SECOND)).toHaveCount(0);
    await expect(watched.getByText(SECOND)).toBeVisible({
      timeout: 2 * ON_THE_PAGE,
    });
    await text.fill("");
    await section.getByRole("button", { name: "Close the form" }).click();
    await expect(section.getByText(SECOND)).toBeVisible({
      timeout: ON_THE_PAGE,
    });

    // 5. Answered: the alert closes as fast.
    localSql(
      `update public.client_issues set status = 'responded', responded_at = now() where brand_id = :'brand'::uuid;`,
      { brand: BRAND.id },
    );
    await expect.poll(raised, { timeout: ON_THE_PAGE }).toBe("-1 0 0");
    expect(await marked(head)).toBe(true);

    // 6. The line stands in the empty strip on a phone too.
    await head.setViewportSize({ width: 375, height: 812 });
    await expect(line).toBeVisible();
    expect(
      await head.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
      "no sideways scrolling",
    ).toBeLessThanOrEqual(0);
  });
});
