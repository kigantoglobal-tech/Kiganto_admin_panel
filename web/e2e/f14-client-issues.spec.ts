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

// P2-T07 client issues (docs/02 F14): the brand's Account Manager logs an
// issue, sees when it must be answered, gets the client_issue_sla alert past
// that time, assigns it, marks it answered (the alert clears), resolves,
// reopens and answers it again; a member of the brand reads it without any
// button. Against local Supabase. The alert's link carries the brand's id; the page goes on to the slug.
//
// Settings (names only): as f-brand-work.spec.ts.
// Fixtures of this file (ids e2e37000-...); identity ids start with "e2e37-".
// Cleanup (afterAll, local database only): the issues, their alerts and
// notifications, the memberships, the test accounts and the links. Rows named
// in the append-only audit_log stay, unlinked (G-02, G-17).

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
  role: "account_manager" | "employee";
  department: string;
  name: string;
  display: string;
}

const AM: Person = {
  person: "e2e37000-0000-4000-8000-000000000001",
  email: "e2e37.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E Issues AM Fixture",
  display: "E2E Issues AM",
};
const WORKER: Person = {
  person: "e2e37000-0000-4000-8000-000000000002",
  email: "e2e37.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  name: "E2E Issues Worker Fixture",
  display: "E2E Issues Worker",
};
const PEOPLE = [AM, WORKER];
const BRAND = {
  id: "e2e37000-0000-4000-8000-0000000000b1",
  slug: "e2e37-issues",
  name: "E2E Issues Fixture",
};
const SUMMARY = "E2E37 the client saw a wrong price";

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
     values (:'brand'::uuid, :'am'::uuid, 'account_manager'::public.member_role, current_date - 30),
            (:'brand'::uuid, :'worker'::uuid, 'executor'::public.member_role, current_date - 30);`,
    {
      brand: BRAND.id,
      slug: BRAND.slug,
      name: BRAND.name,
      am: AM.person,
      worker: WORKER.person,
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
     values ('e2e37-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e37-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e37-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person' or record_id = :'person')
       and not exists (select 1 from public.brands where account_manager_id = :'person');`,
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

/** What pg_cron does every 15 minutes, for this rule only. */
function runRule() {
  localSql(`select alerts.run('15m', now(), 'client_issue_sla');`, {});
}

/** Ten days ago at 10:00 in India, as a datetime-local value. */
function tenDaysAgo(): string {
  return localSql(
    `select to_char((now() - interval '10 days') at time zone 'Asia/Kolkata', 'YYYY-MM-DD') || 'T10:00';`,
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

test.describe("F14 client issues", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeData();
    for (const who of PEOPLE) unlink(who);
    for (const who of PEOPLE) addFixture(who);
    addBrand();
  });
  test.afterAll(() => {
    removeData();
    for (const who of [...PEOPLE].reverse()) unlink(who);
  });

  test("log, alert, assign, answer, resolve, reopen; a member only reads", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const am = await newPage(browser);
    await signInAndLink(am, request, AM);
    await am.goto(`/brands/${BRAND.slug}`);
    const section = am.locator("section#issues");
    await expect(
      section.getByRole("heading", { name: "No open client issues" }),
    ).toBeVisible();

    // 1. Log it, by keyboard from the button into the form.
    await section.getByRole("button", { name: "Log an issue" }).focus();
    await am.keyboard.press("Enter");
    const form = section.getByRole("form", { name: "Log a client issue" });
    await form
      .getByLabel("What the client asked or complained about")
      .fill(SUMMARY);
    await form.getByLabel("Severity", { exact: true }).selectOption("critical");
    await form.getByLabel("When the client raised it (IST)").fill(tenDaysAgo());
    await form.getByLabel("How it came in (optional)").selectOption("call");
    await expectNoAxeViolations(am, "/brands/[slug] issue form");
    await form.getByRole("button", { name: "Save issue" }).click();
    const item = section.locator("li[data-issue]", { hasText: SUMMARY });
    await expect(item).toHaveAttribute("data-issue", "open");
    await expect(item).toContainText("Not answered, was due");

    // 2. The rule raises one alert; its link opens the issue.
    runRule();
    runRule();
    const [count, link] = localSql(
      `select count(*) || ' ' || min(link_path || '?' || link_query) from public.alerts
       where rule_code = 'client_issue_sla' and brand_id = :'brand'::uuid and state = 'open';`,
      { brand: BRAND.id },
    ).split(" ");
    expect(count).toBe("1");
    expect(link).toContain(`/brands/${BRAND.id}?issue=`); // the id: no client name in it
    await am.goto(link);
    await expect(am).toHaveURL(
      (url) =>
        url.pathname === `/brands/${BRAND.slug}` &&
        url.searchParams.has("issue"),
    );
    // The alert opens over it (P4-T12); closing it leaves the page where it is.
    const alert = am.getByRole("dialog", { name: /client issue/i });
    await expect(alert).toBeVisible();
    await alert.getByRole("button", { name: "Close" }).click();
    await expect(alert).toHaveCount(0);
    await expect(item).toBeInViewport();
    await expect(
      item.getByRole("button", { name: /^1 open alert on this issue/ }),
    ).toBeVisible();

    // The member has signed in: only someone with a login is told.
    const worker = await newPage(browser);
    await signInAndLink(worker, request, WORKER);

    // 3. Assign it to the member of the brand.
    await am.goto(`/brands/${BRAND.slug}`);
    await item.getByRole("button", { name: "Assign or edit" }).click();
    await item
      .getByLabel("Who answers", { exact: true })
      .selectOption({ label: WORKER.display });
    await item.getByRole("button", { name: "Save changes" }).click();
    await expect(item.locator("dl")).toContainText(WORKER.display);

    // 4. The member is told, reads it, and is shown who closes it.
    expect(
      localSql(
        `select count(*) from public.notifications where kind = 'issue_assigned' and recipient_id = :'worker'::uuid;`,
        { worker: WORKER.person },
      ),
    ).toBe("1");
    await worker.goto(`/brands/${BRAND.slug}`);
    const seen = worker.locator("section#issues");
    await expect(seen.getByText(SUMMARY)).toBeVisible();
    await expect(
      seen.getByRole("button", { name: "Log an issue" }),
    ).toHaveCount(0);
    await expect(
      seen.getByRole("button", { name: "Mark answered" }),
    ).toHaveCount(0);
    await expect(seen.locator("[data-closers]")).toContainText(AM.display);
    await expect(seen.locator("[data-owner-note]")).toContainText(AM.display);
    await expectNoAxeViolations(worker, "/brands/[slug] issues, reader");

    // 5. Answered: late, and the alert clears.
    await item.getByRole("button", { name: "Mark answered" }).click();
    await item.getByRole("button", { name: "Confirm: mark answered" }).click();
    await expect(item).toHaveAttribute("data-issue", "responded");
    await expect(item).toContainText("late: it was due");
    runRule();
    await am.reload();
    await expect(item.getByRole("button", { name: /open alert/ })).toHaveCount(
      0,
    );

    // 6. Resolved, then reopened: a new time to answer, the first answer kept.
    // The page says what was saved, with the focus: the issue changes lists.
    await item.getByRole("button", { name: "Resolve" }).click();
    await item.getByRole("button", { name: "Confirm: resolve" }).click();
    await expect(item).toHaveAttribute("data-issue", "resolved");
    const notice = section.locator("[data-issue-notice]");
    await expect(notice).toContainText("is resolved");
    await expect(notice).toBeFocused();
    await section.getByText("Resolved and cancelled issues").click();
    await item.getByRole("button", { name: "Reopen" }).click();
    await item.getByRole("button", { name: "Confirm: reopen" }).click();
    await expect(item).toHaveAttribute("data-issue", "open");
    await expect(item).toContainText("Answer due");
    // Answered at once, with the minute the page suggests, which may be the
    // minute of the reopening (its seconds are later).
    await item.getByRole("button", { name: "Mark answered" }).click();
    await item.getByRole("button", { name: "Confirm: mark answered" }).click();
    await expect(item).toHaveAttribute("data-issue", "responded");
    await expect(item).toContainText(/Answered .*, in time/);
    await item.getByText("Before it was reopened").click();
    await expect(item.locator("ol")).toContainText("late: it was due");
    for (const width of [1280, 375]) {
      await am.setViewportSize({ width, height: 812 });
      await expectNoAxeViolations(am, `/brands/[slug] issues at ${width}`);
      expect(
        await am.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        "no sideways scrolling",
      ).toBeLessThanOrEqual(0);
    }

    // 7. Someone who may not open the brand gets no name from its id.
    localSql(
      `update public.brand_members set to_date = current_date - 1 where person_id = :'worker'::uuid and brand_id = :'brand'::uuid;`,
      { worker: WORKER.person, brand: BRAND.id },
    );
    await worker.goto(link);
    await worker
      .getByRole("dialog", { name: "No access to this alert" })
      .getByRole("button", { name: "Close" })
      .click();
    await expect(
      worker.getByRole("heading", {
        name: "You do not have access to this brand",
      }),
    ).toBeVisible();
    await expect(worker.getByText(BRAND.name)).toHaveCount(0);
  });
});
