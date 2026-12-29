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

// P3-T08 Studio (docs/02 F13), against local Supabase: the Studio Team Lead
// files an item, production waits for the brief, the Studio employee moves it
// to review, the Team Lead reviews it, the Account Manager records the
// client's answer (first a change, then the approval), and the Team Lead
// delivers it and hands it to Performance ads. The Studio employee sees the
// categories without the draft note; the Team Lead sees it.
//
// Settings (names only), as f09-f22-registers.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People and brand: fixtures of this file (ids e2e58000-...), because the seed
// has nobody in Studio and the other files link the seeded people. Each person
// signs in BEFORE it is linked, as in shell.spec.ts. Identity ids start with
// "e2e58-". Cleanup (afterAll, local database only) removes this file's rows
// only; the append-only audit_log names the fixtures, so people it names stay,
// exited and unlinked.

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
  role: "team_lead" | "employee" | "account_manager";
  department: string;
  name: string;
  display: string;
}

const LEAD: Person = {
  person: "e2e58000-0000-4000-8000-000000000001",
  email: "e2e58.lead@kigantoglobal.test",
  role: "team_lead",
  department: "studio",
  name: "E2E58 Studio Lead Fixture",
  display: "E2E58 Lead",
};
const WORKER: Person = {
  person: "e2e58000-0000-4000-8000-000000000002",
  email: "e2e58.worker@kigantoglobal.test",
  role: "employee",
  department: "studio",
  name: "E2E58 Studio Worker Fixture",
  display: "E2E58 Worker",
};
const AM: Person = {
  person: "e2e58000-0000-4000-8000-000000000003",
  email: "e2e58.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E58 Account Fixture",
  display: "E2E58 Account",
};
const EVERYONE = [LEAD, WORKER, AM];
const BRAND = {
  id: "e2e58000-0000-4000-8000-0000000000b1",
  slug: "e2e58-studio",
  name: "E2E58 Studio Brand",
};
const TITLE = "E2E58 snack box photos";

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
                                manager_id, employment_status)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id,
            case when :'role' = 'employee' then :'lead'::uuid end, 'active'
     from public.departments d where d.code = :'dept'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      dept: who.department,
      lead: LEAD.person,
    },
  );
}

/** The fixture brand: managed by AM, with the Studio lead and worker on it. */
function addBrand() {
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id)
     values (:'brand'::uuid, :'slug'::text, :'name'::text, 'client', 'active', :'am'::uuid)
     on conflict (id) do update set account_manager_id = excluded.account_manager_id, status = 'active';
     insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
     values (:'brand'::uuid, :'am'::uuid, 'account_manager'::public.member_role, current_date - 30),
            (:'brand'::uuid, :'lead'::uuid, 'team_lead'::public.member_role, current_date - 30),
            (:'brand'::uuid, :'worker'::uuid, 'executor'::public.member_role, current_date - 30);`,
    {
      brand: BRAND.id,
      slug: BRAND.slug,
      name: BRAND.name,
      am: AM.person,
      lead: LEAD.person,
      worker: WORKER.person,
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
     values ('e2e58-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e58-' || :'user',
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

/** What this file leaves in business tables: only rows of its own brand. */
function removeData() {
  localSql(
    `delete from public.handoffs where brand_id = :'brand'::uuid;
     delete from public.ad_creatives where ad_account_id in (select id from public.ad_accounts where brand_id = :'brand'::uuid);
     delete from public.ad_accounts where brand_id = :'brand'::uuid;
     delete from public.reviews where record_type = 'studio_item'
       and record_id in (select id from public.studio_items where brand_id = :'brand'::uuid);
     delete from public.studio_items where brand_id = :'brand'::uuid;
     delete from public.brand_members where brand_id = :'brand'::uuid;
     delete from public.brands where id = :'brand'::uuid
       and not exists (select 1 from public.alerts where brand_id = :'brand'::uuid);`,
    { brand: BRAND.id },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e58-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.notifications where recipient_id = :'person'::uuid;
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person' or record_id = :'person')
       and not exists (select 1 from public.brands where account_manager_id = :'person')
       and not exists (select 1 from public.people where manager_id = :'person');
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';`,
    { person: who.person, email: who.email },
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

const form = (page: Page, name: string): Locator =>
  page.getByRole("form", { name, exact: true });

async function save(target: Locator, button: string) {
  await target.getByRole("button", { name: button, exact: true }).click();
  await expect(
    target.getByRole("status").filter({ hasText: "Saved." }),
  ).toBeVisible();
}

/** Presses "Move to ..." and waits until the page shows the new stage. */
async function move(page: Page, button: string, stage: string) {
  await form(page, "Move to a stage")
    .getByRole("button", { name: button, exact: true })
    .click();
  await expectStage(page, stage);
}

async function expectStage(page: Page, stage: string) {
  const id = new URL(page.url()).pathname.split("/").pop()!;
  await expect
    .poll(() =>
      localSql(
        `select stage from public.studio_items where id = :'id'::uuid;`,
        { id },
      ),
    )
    .toBe(stage);
  await page.reload();
}

test.describe("F13 Studio", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeData();
    for (const who of [...EVERYONE].reverse()) unlink(who);
    for (const who of EVERYONE) addFixture(who);
    addBrand();
  });
  test.afterAll(() => {
    removeData();
    for (const who of [...EVERYONE].reverse()) unlink(who);
  });

  test("from the brief to the next team", async ({ browser, request }) => {
    test.setTimeout(300_000);
    const lead = await newPage(browser);
    const worker = await newPage(browser);
    const am = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(worker, request, WORKER);
    await signInAndLink(am, request, AM);
    const [today, due, shoot] = localSql(
      `select concat_ws(' ', work.local_date(now()), work.local_date(now()) + 10, work.local_date(now()) + 2);`,
    ).split(" ");

    // 1. The Team Lead files the item for the employee.
    await lead.goto("/studio/new");
    await expectNoAxeViolations(lead, "/studio/new");
    const filing = form(lead, "New item");
    await filing.getByLabel("Title", { exact: true }).fill(TITLE);
    await filing
      .getByLabel("Brand", { exact: true })
      .selectOption({ label: BRAND.name });
    await filing
      .getByLabel("Owner", { exact: true })
      .selectOption({ label: WORKER.display });
    await filing.getByLabel("Type", { exact: true }).selectOption("photo");
    await filing.getByLabel("Delivery due", { exact: true }).fill(due);
    await filing.getByRole("button", { name: "Add item", exact: true }).click();
    await expect(lead).toHaveURL(/\/studio\/[0-9a-f-]{36}$/);
    const id = new URL(lead.url()).pathname.split("/").pop()!;
    await expect(
      lead.getByRole("heading", { level: 1, name: TITLE, exact: true }),
    ).toBeVisible();

    // 2. Production waits: four things are missing, and no button starts it.
    await expect(
      lead
        .getByRole("list", { name: "Missing from the brief" })
        .getByRole("listitem"),
    ).toHaveCount(4);
    await expect(
      lead.getByRole("button", { name: "Move to shoot or generate" }),
    ).toHaveCount(0);

    // The Team Lead plans it; the choices stay after the save.
    const plan = form(lead, "Plan");
    const category = plan.getByLabel("Category", { exact: true });
    await category.selectOption({ index: 1 });
    const chosen = await category.inputValue();
    await plan.getByLabel("Shoot date", { exact: true }).fill(shoot);
    await plan.getByLabel("Location", { exact: true }).fill("E2E58 set 2");
    await save(plan, "Save plan");
    await expect(category).toHaveValue(chosen);

    // 3. The employee adds the shot list, confirms the brief and does the work.
    await worker.goto(`/studio/${id}`);
    await expect(form(worker, "Plan")).toHaveCount(0);
    const brief = form(worker, "Brief");
    await brief
      .getByLabel("Brief or shot list link", { exact: true })
      .fill("https://drive.example/e2e58-shot-list");
    await brief.getByRole("checkbox").check();
    await save(brief, "Save brief");
    await expect(brief.getByRole("checkbox")).toBeChecked();
    await move(worker, "Move to shoot or generate", "shoot_generate");
    const files = form(worker, "Final files");
    await files
      .getByLabel("Final files link", { exact: true })
      .fill("https://drive.example/e2e58-final");
    await save(files, "Save files link");
    await move(worker, "Move to internal review", "internal_review");
    await expectNoAxeViolations(worker, "/studio/[id]");

    // 4. It does not go to the client before someone else approves: the page
    // names the Team Lead. The Team Lead approves; the employee sends it.
    await expect(
      worker.getByText(new RegExp(`^Can approve it: .*${LEAD.display}`)),
    ).toBeVisible();
    await expect(
      worker.getByRole("button", { name: "Move to client review" }),
    ).toHaveCount(0);
    await expect(form(worker, "Internal review")).toHaveCount(0);
    const approve = async (reviews: number) => {
      await lead.reload();
      const review = form(lead, "Internal review");
      await review
        .getByLabel("Decision", { exact: true })
        .selectOption("approved");
      await review
        .getByRole("button", { name: "Record review", exact: true })
        .click();
      await expect(
        lead.getByRole("list", { name: "Reviews" }).getByRole("listitem"),
      ).toHaveCount(reviews);
      await worker.reload();
    };
    await approve(1);
    await move(worker, "Move to client review", "client_review");

    // The files are fixed for the employee now.
    await expect(files).toHaveCount(0);

    // 5. The Account Manager finds it from the menu and records a change, then,
    // after a new internal approval, the client's approval.
    await am.goto("/studio");
    await am
      .getByRole("navigation", { name: "Studio views", exact: true })
      .getByRole("link", { name: "Production board", exact: true })
      .click();
    await expect(am).toHaveURL(/\/studio\?tab=board$/);
    await expect(
      am
        .getByRole("navigation", { name: "Main", exact: true })
        .getByRole("link", { name: "Kiganto Studio", exact: true }),
    ).toBeVisible();
    await expect(am.getByRole("link", { name: "New item" })).toHaveCount(0);
    await am.getByRole("link", { name: TITLE, exact: true }).click();
    await expect(am).toHaveURL(`/studio/${id}`);
    await expect(form(am, "Move to a stage")).toHaveCount(0);
    const answer = form(am, "Client answer");
    await answer
      .getByLabel("What the client said", { exact: true })
      .selectOption("changes_requested");
    await answer
      .getByLabel("What to change", { exact: true })
      .fill("E2E58 show the whole box");
    await answer
      .getByRole("button", { name: "Record the client's answer", exact: true })
      .click();
    await expectStage(am, "changes");
    await worker.reload();
    await expect(worker.getByText("E2E58 show the whole box")).toBeVisible();
    await move(worker, "Move to internal review", "internal_review");
    await approve(3);
    await move(worker, "Move to client review", "client_review");
    await am.reload();
    await answer
      .getByLabel("What the client said", { exact: true })
      .selectOption("approved");
    await answer
      .getByRole("button", { name: "Record the client's answer", exact: true })
      .click();
    await expect(
      am.getByRole("list", { name: "Reviews" }).getByRole("listitem"),
    ).toHaveCount(4);

    // 6. Delivered today (IST), checked, and handed to the next team.
    await lead.reload();
    await move(lead, "Move to delivered", "delivered");
    expect(
      localSql(
        `select delivered_on from public.studio_items where id = :'id'::uuid;`,
        { id },
      ),
    ).toBe(today);
    await expect(form(lead, "Hand over")).toHaveCount(0);
    const checks = form(lead, "Team Lead checks");
    await checks
      .getByLabel("Files are named, organised and shared", { exact: true })
      .check();
    await save(checks, "Save checks");
    const hand = form(lead, "Hand over");
    await hand
      .getByLabel("Next team", { exact: true })
      .selectOption({ label: "Performance ads" });
    await hand.getByLabel("Agreed date", { exact: true }).fill(due);
    await hand.getByRole("button", { name: "Hand over", exact: true }).click();
    const handoff = lead
      .getByRole("list", { name: "Handoffs", exact: true })
      .getByRole("link");
    await expect(handoff).toHaveCount(1);
    await handoff.click();
    await expect(lead).toHaveURL(/\/handoffs\/[0-9a-f-]{36}$/);
    await expect(
      lead.getByRole("link", { name: TITLE, exact: true }),
    ).toHaveAttribute("href", `/studio/${id}`);

    // 7. The board: the item under Delivered, on this brand's shared link.
    await lead.goto(`/studio?brand=${BRAND.id}`);
    await expect(lead.getByLabel("Brand", { exact: true })).toHaveValue(
      BRAND.id,
    );
    await expect(
      lead
        .getByRole("region", { name: "Delivered, 1", exact: true })
        .getByRole("link", { name: TITLE, exact: true }),
    ).toBeVisible();
    await expectNoAxeViolations(lead, "/studio");

    // The overview comes first. A tired ad waits there: the Team Lead accepts
    // the request and closes it with the finished item, which goes to the team
    // that asked. Studio reads no ad account, only the ad's name.
    const wanted = localSql(
      `with a as (insert into public.ad_accounts (brand_id, platform, external_id, name, connection_status)
                  values (:'brand'::uuid, 'meta', '5858585858', 'E2E58 account', 'connected') returning id),
            c as (insert into public.ad_creatives (ad_account_id, external_ad_id, name, format, status, fatigued)
                  select id, '5859', 'E2E58 tired reel', 'video', 'active', true from a returning id)
       insert into public.handoffs (from_department_id, to_department_id, brand_id, requested_by, due_on, status, ad_creative_id)
       select f.id, t.id, :'brand'::uuid, :'am'::uuid, :'due'::date, 'requested', c.id
       from c, public.departments f, public.departments t where f.code = 'social_media' and t.code = 'studio'
       returning id;`,
      { brand: BRAND.id, am: AM.person, due },
    ).match(/[0-9a-f-]{36}/)![0];
    await lead.goto("/studio");
    const asked = lead.locator(`[data-replacement="${wanted}"]`);
    await expect(
      asked.getByRole("link", { name: `${BRAND.name}: E2E58 tired reel` }),
    ).toHaveAttribute("href", `/handoffs/${wanted}`);
    await expect(
      lead.getByText(/^A tired ad is replaced within \d+ working days?/),
    ).toBeVisible();
    await expect(
      lead.getByRole("heading", { level: 2, name: "Packages by brand" }),
    ).toBeVisible();
    await asked.getByRole("button", { name: /^Accept/ }).click();
    await expect(asked.getByText("Replacement delivered")).toBeVisible();
    // The handoff says which ad it is about, and is closed on the Studio page.
    await lead.goto(`/handoffs/${wanted}`);
    await expect(
      lead.getByText(/^Replace the ad E2E58 tired reel\./),
    ).toBeVisible();
    await expect(
      lead.getByRole("button", { name: "Mark done", exact: true }),
    ).toHaveCount(0);
    await lead
      .getByRole("link", { name: /^open the replacement requests/ })
      .click();
    await expect(lead).toHaveURL(/\/studio#studio-replacements$/);
    await asked.getByText("Replacement delivered").click();
    const deliver = form(lead, "Replacement delivered for E2E58 tired reel");
    await expectNoAxeViolations(lead, "/studio overview");
    const finished = deliver.getByLabel("The new ad", { exact: true });
    await finished.selectOption(id);
    await deliver
      .getByRole("button", { name: "Hand over and close", exact: true })
      .click();
    await expect(asked).toHaveCount(0);
    expect(
      localSql(
        `select concat_ws(' ', h.status, (select count(*) from public.handoffs x join public.departments d on d.id = x.to_department_id
                                          where x.studio_item_id = :'item'::uuid and d.code = 'social_media'))
         from public.handoffs h where h.id = :'id'::uuid;`,
        { id: wanted, item: id },
      ),
    ).toBe("done 1");

    // The ad is asked for again, and stopped meanwhile: the request ends with the reason.
    const again = localSql(
      `insert into public.handoffs (from_department_id, to_department_id, brand_id, requested_by, due_on, status, ad_creative_id)
       select from_department_id, to_department_id, brand_id, requested_by, due_on, 'requested', ad_creative_id
       from public.handoffs where id = :'id'::uuid returning id;`,
      { id: wanted },
    ).match(/[0-9a-f-]{36}/)![0];
    await lead.goto(`/handoffs/${again}`);
    const end = form(lead, "No longer needed");
    await end.getByLabel("Why no new ad is needed").fill("The ad was stopped");
    await end.getByRole("button", { name: "Close the request" }).click();
    await expect(
      lead.getByText("No longer needed: The ad was stopped"),
    ).toBeVisible();

    // 8. The draft note is for the person who edits the list (Q-17).
    await lead.goto("/studio/categories");
    await expect(lead.getByText(/This is a draft list/)).toBeVisible();
    await expectNoAxeViolations(lead, "/studio/categories");
    await worker.goto("/studio/categories");
    await expect(
      worker.getByRole("heading", { level: 1, name: "Studio categories" }),
    ).toBeVisible();
    await expect(worker.getByText(/This is a draft list/)).toHaveCount(0);
  });
});
