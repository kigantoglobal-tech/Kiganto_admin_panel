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

// P2-T04 monthly deliverables (docs/02 F6): a brand without a signed SOW says so;
// with one, the "This month" strip counts a published post, a delivered Studio
// item and a closed task linked to its line; the task is filed and re-linked in
// the panel; the Team Lead's correction stands beside the count and stays when
// it changes; a member of the brand reads it without a form. Against local
// Supabase. What is behind depends on the day of the month: pgTAP covers it
// (alerts/09_deliverables_rule).
//
// Settings (names only): as f14-client-issues.spec.ts.
// Fixtures of this file (ids e2e34000-...); identity ids start with "e2e34-".
// Cleanup (afterAll, local database only): the work, the month rows, the SOW,
// the memberships, the test accounts and the links. Rows named in the
// append-only audit_log stay, unlinked (G-02, G-17).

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
  member: string;
  name: string;
  display: string;
}

const AM: Person = {
  person: "e2e34000-0000-4000-8000-000000000001",
  email: "e2e34.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  member: "account_manager",
  name: "E2E Deliverables AM Fixture",
  display: "E2E Deliverables AM",
};
const LEAD: Person = {
  person: "e2e34000-0000-4000-8000-000000000002",
  email: "e2e34.lead@kigantoglobal.test",
  role: "team_lead",
  department: "social_media",
  member: "team_lead",
  name: "E2E Deliverables Lead Fixture",
  display: "E2E Deliverables Lead",
};
const WORKER: Person = {
  person: "e2e34000-0000-4000-8000-000000000003",
  email: "e2e34.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  member: "executor",
  name: "E2E Deliverables Worker Fixture",
  display: "E2E Deliverables Worker",
};
const PEOPLE = [AM, LEAD, WORKER];
const BRAND = {
  id: "e2e34000-0000-4000-8000-0000000000b1",
  slug: "e2e34-deliverables",
  name: "E2E Deliverables Fixture",
};
const SOW = "e2e34000-0000-4000-8000-0000000000a1";
const REELS = "e2e34000-0000-4000-8000-0000000000c1";
const STATICS = "e2e34000-0000-4000-8000-0000000000c2";
const POST = "e2e34000-0000-4000-8000-0000000000d1";
const VIDEO = "e2e34000-0000-4000-8000-0000000000d2";
const TITLE = "E2E34 cut the launch reel";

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
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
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
     on conflict (id) do update set account_manager_id = excluded.account_manager_id, status = 'active';`,
    {
      brand: BRAND.id,
      slug: BRAND.slug,
      name: BRAND.name,
      am: AM.person,
    },
  );
  for (const who of PEOPLE)
    localSql(
      `insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
       values (:'brand'::uuid, :'person'::uuid, :'member'::public.member_role, current_date - 30);`,
      { brand: BRAND.id, person: who.person, member: who.member },
    );
}

/** A SOW signed long ago, and what the nightly job does for this brand. */
function addSow() {
  localSql(
    `insert into public.sows (id, brand_id, version, status, start_on, signed_on)
     values (:'sow'::uuid, :'brand'::uuid, 934, 'signed', current_date - 70, current_date - 70);
     insert into public.sow_items (id, sow_id, service_id, deliverable, quantity_per_month, unit, owner_department_id)
     select v.id::uuid, :'sow'::uuid, s.id, v.name, v.qty, 'pieces', s.department_id
     from (values (:'reels', 'E2E34 reels', 10), (:'statics', 'E2E34 statics', 8)) v(id, name, qty)
     join public.services s on s.code = 'social_media';
     select deliverables.open_brand(:'brand'::uuid);`,
    { sow: SOW, brand: BRAND.id, reels: REELS, statics: STATICS },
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
     values ('e2e34-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e34-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e34-%'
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
    `create temp table e2e34_tasks as select id from public.tasks where brand_id = :'brand'::uuid;
     delete from public.notifications where record_id in (select id from e2e34_tasks) or record_id = :'brand'::uuid
       or alert_id in (select id from public.alerts where brand_id = :'brand'::uuid);
     delete from public.alert_events where alert_id in (select id from public.alerts where brand_id = :'brand'::uuid);
     delete from public.alerts where brand_id = :'brand'::uuid;
     delete from public.reviews where record_type = 'task' and record_id in (select id from e2e34_tasks);
     delete from public.task_events where task_id in (select id from e2e34_tasks);
     delete from public.tasks where id in (select id from e2e34_tasks);
     delete from public.content_items where brand_id = :'brand'::uuid;
     delete from public.studio_items where brand_id = :'brand'::uuid;
     delete from public.monthly_deliverables where brand_id = :'brand'::uuid;
     delete from public.sow_items where sow_id = :'sow'::uuid;
     delete from public.sows where id = :'sow'::uuid;
     delete from public.brand_members where brand_id = :'brand'::uuid;`,
    { brand: BRAND.id, sow: SOW },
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

test.describe("F6 monthly deliverables", () => {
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

  test("no SOW, then three kinds of work counted, a correction, and a reader", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const am = await newPage(browser);
    await signInAndLink(am, request, AM);

    // 1. No signed SOW: said, not shown as zero.
    await am.goto(`/brands/${BRAND.slug}?tab=scope`);
    const strip = am.locator("section#deliverables");
    await expect(
      strip.getByRole("heading", { name: "No signed SOW yet" }),
    ).toBeVisible();
    await expectNoAxeViolations(am, "/brands/[slug] without a SOW");

    // 2. Signed: both lines are open with their plan and nothing delivered,
    //    in the table of the scope and as bars, on Overview too.
    addSow();
    await am.goto(`/brands/${BRAND.slug}`);
    await expect(
      am.locator("#brand-month li").filter({ hasText: "E2E34 reels" }),
    ).toContainText("0 of 10");
    await am.goto(`/brands/${BRAND.slug}?tab=scope`);
    await expect(
      am
        .getByRole("table", { name: "Services and their agreed scope" })
        .getByRole("row")
        .filter({ hasText: "E2E34 reels: 10" }),
    ).toContainText("0 of 10 delivered");
    const reels = strip.locator("li", { hasText: "E2E34 reels" });
    const statics = strip.locator("li", { hasText: "E2E34 statics" });
    await expect(reels.locator("[data-delivered]")).toHaveText(
      "0 of 10 delivered",
    );
    await expect(statics.locator("[data-delivered]")).toHaveText(
      "0 of 8 delivered",
    );
    await expect(strip.getByRole("form")).toHaveCount(0); // the Account Manager corrects nothing

    // 3. A task is filed for a line of the chosen brand, then moved to the other line.
    await am.goto("/tasks/new");
    await am.getByLabel("Title (required)").fill(TITLE);
    await am
      .getByLabel("Department (required)")
      .selectOption({ label: "Social media" });
    await expect(
      am.getByLabel("SOW line it delivers").filter({ visible: true }),
    ).toHaveCount(0);
    await am.getByLabel("Brand", { exact: true }).selectOption({
      label: BRAND.name,
    });
    await am
      .getByLabel("SOW line it delivers")
      .filter({ visible: true })
      .selectOption(STATICS);
    await am
      .getByLabel("Assignee (required)")
      .selectOption({ label: WORKER.display });
    await expectNoAxeViolations(am, "/tasks/new with a SOW line");
    await am.getByRole("button", { name: "Create task" }).click();
    await expect(
      am.getByRole("heading", { level: 1, name: new RegExp(TITLE) }),
    ).toBeVisible();
    await expect(
      am.getByLabel("SOW line it delivers").filter({ visible: true }),
    ).toHaveValue(STATICS);
    await am
      .getByLabel("SOW line it delivers")
      .filter({ visible: true })
      .selectOption(REELS);
    await am.getByRole("button", { name: "Save SOW line" }).click();
    await expect(am.getByText("Saved.", { exact: true })).toBeVisible();
    await expectNoAxeViolations(am, "/tasks/[key] with a SOW line");

    // 4. Published, delivered, closed: each counts once, on its line.
    localSql(
      `insert into public.content_items (id, brand_id, format, title, planned_publish_at, owner_id, status, published_at, qc_passed_by, qc_passed_at, sow_item_id)
       values (:'post'::uuid, :'brand'::uuid, 'reel', 'E2E34 post', now(), :'worker'::uuid, 'published', now(), :'lead'::uuid, now(), :'reels'::uuid);
       insert into public.studio_items (id, brand_id, type, title, owner_id, due_on, stage, delivered_on, sow_item_id)
       values (:'video'::uuid, :'brand'::uuid, 'video', 'E2E34 video', :'worker'::uuid, current_date, 'delivered',
               work.local_date(now()), :'reels'::uuid);
       update public.tasks set status = 'closed' where brand_id = :'brand'::uuid and title = :'title';`,
      {
        post: POST,
        video: VIDEO,
        brand: BRAND.id,
        worker: WORKER.person,
        lead: LEAD.person,
        reels: REELS,
        title: TITLE,
      },
    );
    await am.goto(`/brands/${BRAND.slug}?line=${REELS}`);
    await expect(reels).toBeInViewport();
    await expect(reels.locator("[data-delivered]")).toHaveText(
      "3 of 10 delivered",
    );
    await expect(statics.locator("[data-delivered]")).toHaveText(
      "0 of 8 delivered",
    );

    // 5. The Team Lead corrects; a reason is needed.
    const lead = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await lead.goto(`/brands/${BRAND.slug}?tab=scope`);
    const own = lead
      .locator("section#deliverables")
      .locator("li", { hasText: "E2E34 reels" });
    await own.locator("summary").first().click();
    await own.getByText("Correct the count", { exact: true }).click();
    const form = own.getByRole("form", { name: /^Correct E2E34 reels/ });
    await form.getByLabel("Add or take away").fill("2");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      form.getByText("Say why the count is corrected."),
    ).toBeVisible();
    await expectNoAxeViolations(lead, "/brands/[slug] correction refused");
    await form.getByLabel("Reason for the correction").fill("Sent by hand");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByText("Saved.", { exact: true })).toBeVisible();
    await expect(own.locator("[data-delivered]")).toHaveText(
      "5 of 10 delivered",
    );
    await expect(own).toContainText(`+2, by ${LEAD.display}`);

    // 6. The post is taken back: the count drops, the correction stays.
    localSql(
      `update public.content_items set status = 'changes_requested' where id = :'post'::uuid;`,
      { post: POST },
    );
    await lead.reload();
    await expect(own.locator("[data-delivered]")).toHaveText(
      "4 of 10 delivered",
    );
    await expect(own).toContainText("Reason for the correction: Sent by hand");

    // 7. A member reads it and has nothing to fill in.
    const worker = await newPage(browser);
    await signInAndLink(worker, request, WORKER);
    await worker.goto(`/brands/${BRAND.slug}?tab=scope`);
    const seen = worker.locator("section#deliverables");
    await expect(seen.getByText("4 of 10 delivered")).toBeVisible();
    await expect(seen.getByText("Correct the count")).toHaveCount(0);

    // 8. On a phone too.
    await own.locator("summary").first().click();
    await own.getByText("Correct the count", { exact: true }).click();
    for (const width of [1280, 375]) {
      await lead.setViewportSize({ width, height: 812 });
      await expectNoAxeViolations(lead, `/brands/[slug] strip at ${width}`);
      expect(
        await lead.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        "no sideways scrolling",
      ).toBeLessThanOrEqual(0);
    }
  });
});
