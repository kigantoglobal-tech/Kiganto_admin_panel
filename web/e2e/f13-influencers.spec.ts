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

// P3-T07 Influencers (docs/02 F13), against local Supabase: an Influencer
// employee files a creator and logs an outreach with a follow-up; the Team
// Lead opens a campaign and shortlists the creator; the brand's Account
// Manager, who never sees the contact details, records the client's answer;
// the Team Lead agrees the fee and approves the content; the employee puts it
// live with its usage rights. Then every page passes axe at desktop and 375 px.
//
// Settings (names only), as f09-f22-registers.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People and brand: fixtures of this file (ids e2e57000-...), because the seed
// has nobody in the Influencer department. Each person signs in BEFORE it is
// linked, as in shell.spec.ts. Identity ids start with "e2e57-". Cleanup
// (afterAll, local database only) removes this file's rows only; the
// append-only audit_log names the fixtures, so people it names stay, exited
// and unlinked.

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
  person: "e2e57000-0000-4000-8000-000000000001",
  email: "e2e57.lead@kigantoglobal.test",
  role: "team_lead",
  department: "influencer",
  name: "E2E57 Influencer Lead Fixture",
  display: "E2E57 Lead",
};
const WORKER: Person = {
  person: "e2e57000-0000-4000-8000-000000000002",
  email: "e2e57.worker@kigantoglobal.test",
  role: "employee",
  department: "influencer",
  name: "E2E57 Influencer Worker Fixture",
  display: "E2E57 Worker",
};
const AM: Person = {
  person: "e2e57000-0000-4000-8000-000000000003",
  email: "e2e57.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E57 Account Fixture",
  display: "E2E57 Account",
};
const EVERYONE = [LEAD, WORKER, AM];
const BRAND = {
  id: "e2e57000-0000-4000-8000-0000000000b1",
  slug: "e2e57-influencer",
  name: "E2E57 Influencer Brand",
};
const BASE = "/agency/influencers";
const CREATOR = "E2E57 Snack Reviewer";
const CAMPAIGN = "E2E57 snack launch";
const CONTACT_EMAIL = "e2e57.creator@creators.test";
const CONTACT_PHONE = "0000057001";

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

/** The fixture brand: managed by AM, with the Influencer lead and worker on it. */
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
     values ('e2e57-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e57-' || :'user',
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

/** What this file leaves in business tables: only its own creator and rows of its own brand. */
function removeData() {
  localSql(
    `delete from public.creator_outreach where creator_id in (select id from public.creators where handle = '@e2e57_snacks');
     delete from public.campaign_creators where campaign_id in (select id from public.influencer_campaigns where brand_id = :'brand'::uuid);
     delete from public.influencer_campaigns where brand_id = :'brand'::uuid;
     delete from public.creators where handle = '@e2e57_snacks';
     delete from public.brand_members where brand_id = :'brand'::uuid;
     delete from public.brands where id = :'brand'::uuid
       and not exists (select 1 from public.alerts where brand_id = :'brand'::uuid);`,
    { brand: BRAND.id },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e57-%'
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

const newestEntry = () =>
  localSql(
    `select cc.status from public.campaign_creators cc
     join public.influencer_campaigns c on c.id = cc.campaign_id where c.brand_id = :'brand'::uuid;`,
    { brand: BRAND.id },
  );

/** Presses a step and waits until the database has it, then shows the page again. */
async function step(page: Page, button: string, status: string) {
  await form(page, "Next step")
    .getByRole("button", { name: button, exact: true })
    .click();
  await expect.poll(newestEntry).toBe(status);
  await page.reload();
}

async function fitsTheScreen(page: Page, path: string) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
    `${path} scrolls sideways`,
  ).toBe(true);
}

test.describe("F13 Influencers", () => {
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

  test("from the creator database to a live post with its rights", async ({
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    const lead = await newPage(browser);
    const worker = await newPage(browser);
    const am = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(worker, request, WORKER);
    await signInAndLink(am, request, AM);
    const [today, soon] = localSql(
      `select concat_ws(' ', work.local_date(now()), work.local_date(now()) + 10);`,
    ).split(" ");

    // 1. The employee files a creator. A refused save keeps every choice.
    await worker.goto(BASE);
    await worker
      .getByRole("link", { name: "New creator", exact: true })
      .click();
    const filing = form(worker, "New creator");
    await filing.getByLabel("Name", { exact: true }).fill(CREATOR);
    await filing
      .getByLabel("Handle", { exact: true })
      .fill("https://social.example/e2e57");
    await filing
      .getByLabel("Main platform", { exact: true })
      .selectOption("youtube");
    const sector = filing.getByLabel("Sector", { exact: true });
    await sector.selectOption({ label: "Food" });
    const food = await sector.inputValue();
    await filing
      .getByLabel("Followers (optional)", { exact: true })
      .fill("45,000");
    await filing
      .getByLabel("Email address (optional)", { exact: true })
      .fill(CONTACT_EMAIL);
    await filing
      .getByLabel("Phone number (optional)", { exact: true })
      .fill(CONTACT_PHONE);
    await filing
      .getByRole("button", { name: "Add creator", exact: true })
      .click();
    await expect(filing.getByText(/Enter the handle only/)).toBeVisible();
    await expect(sector).toHaveValue(food);
    await filing.getByLabel("Handle", { exact: true }).fill("E2E57_Snacks");
    await filing
      .getByRole("button", { name: "Add creator", exact: true })
      .click();
    await expect(worker).toHaveURL(
      /\/agency\/influencers\/creators\/[0-9a-f-]{36}$/,
    );
    const creatorPath = new URL(worker.url()).pathname;
    await expect(
      worker.getByRole("heading", { level: 1, name: CREATOR, exact: true }),
    ).toBeVisible();
    await expect(
      worker.getByText("@e2e57_snacks", { exact: true }),
    ).toBeVisible();
    await expect(
      worker.getByText(CONTACT_PHONE, { exact: true }),
    ).toBeVisible();

    // 2. An outreach with a follow-up today shows as due, until its outcome.
    const log = form(worker, "Log outreach");
    await log
      .getByLabel("How you contacted them", { exact: true })
      .selectOption("email");
    await log
      .getByLabel("Follow up on (optional)", { exact: true })
      .fill(today);
    await save(log, "Log outreach");
    await worker.goto(`${BASE}?tab=outreach&state=due`);
    const due = worker
      .getByRole("table", { name: "Outreach" })
      .getByRole("row")
      .filter({ hasText: CREATOR });
    await expect(due).toHaveCount(1);
    await due.getByRole("link", { name: CREATOR, exact: true }).click();
    await worker.getByText("Record a reply, follow-up or outcome").click();
    const update = worker.getByRole("form", { name: /^Update the contact of/ });
    await update.getByLabel("They replied", { exact: true }).check();
    await update
      .getByLabel("Outcome (optional)", { exact: true })
      .fill("E2E57 agreed to two reels");
    await save(update, "Save contact");
    await worker.goto(`${BASE}?tab=outreach&state=due`);
    await expect(due).toHaveCount(0);

    // 3. The filters live in the URL.
    await worker.goto(
      `${BASE}?tab=creators&sector=${food}&platform=youtube&reach=10k-1l`,
    );
    await expect(
      worker.getByRole("link", { name: CREATOR, exact: true }),
    ).toBeVisible();
    await worker.goto(`${BASE}?tab=creators&reach=10l-plus`);
    await expect(worker.getByLabel("Reach (followers)")).toHaveValue(
      "10l-plus",
    );
    await expect(
      worker.getByRole("link", { name: CREATOR, exact: true }),
    ).toHaveCount(0);

    // From the list, the same form opens in a window.
    await worker.goto(`${BASE}?tab=creators&sector=${food}`);
    await worker
      .getByRole("button", { name: new RegExp(`^Log outreach ?: ${CREATOR}$`) })
      .click();
    const box = worker.getByRole("dialog");
    await box
      .getByLabel("How you contacted them", { exact: true })
      .selectOption("email");
    await expectNoAxeViolations(worker, "log outreach from the list");
    await save(form(worker, "Log outreach"), "Log outreach");
    await box.getByRole("button", { name: "Close", exact: true }).click();
    await expect(box).toHaveCount(0);

    // 4. The Team Lead opens the campaign and shortlists the creator.
    await lead.goto(`${BASE}/campaigns/new`);
    const campaign = form(lead, "New campaign");
    await campaign
      .getByLabel("Brand", { exact: true })
      .selectOption({ label: BRAND.name });
    await campaign.getByLabel("Campaign name", { exact: true }).fill(CAMPAIGN);
    await campaign
      .getByRole("button", { name: "Add campaign", exact: true })
      .click();
    await expect(lead).toHaveURL(
      /\/agency\/influencers\/campaigns\/[0-9a-f-]{36}$/,
    );
    const campaignPath = new URL(lead.url()).pathname;
    const add = form(lead, "Add a creator");
    await add
      .getByLabel("Creator", { exact: true })
      .selectOption({ label: `${CREATOR} (@e2e57_snacks)` });
    await add
      .getByRole("button", { name: "Add to the shortlist", exact: true })
      .click();
    const inCampaign = lead
      .getByRole("table", { name: "Creators in this campaign" })
      .getByRole("link", { name: CREATOR, exact: true });
    await inCampaign.click();
    await expect(lead).toHaveURL(/\/creators\/[0-9a-f-]{36}$/);
    const entryPath = new URL(lead.url()).pathname;

    // 5. The employee submits; the Account Manager answers for the client,
    // reads the creator, and never sees the contact details.
    await worker.goto(entryPath);
    await step(worker, "Submit to the client", "submitted");
    await am.goto("/");
    await am
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("link", { name: "Influencers", exact: true })
      .click();
    await expect(am).toHaveURL(BASE);
    await expect(am.getByRole("link", { name: "Outreach" })).toHaveCount(0);
    await am.getByRole("link", { name: CAMPAIGN, exact: true }).click();
    await expect(am).toHaveURL(campaignPath);
    await am.goto(creatorPath);
    await expect(
      am.getByText(/Your role does not see contact details/),
    ).toBeVisible();
    const seen = await am.content();
    expect(seen).not.toContain(CONTACT_EMAIL);
    expect(seen).not.toContain(CONTACT_PHONE);
    await am.goto(entryPath);
    await expect(am.getByRole("form")).toHaveCount(1);
    await step(am, "Client accepted", "accepted");

    // 6. The fee is the Team Lead's; the contract waits for it.
    await worker.reload();
    await expect(form(worker, "Agreed fee")).toHaveCount(0);
    await expect(
      worker.getByRole("button", { name: "Mark contracted" }),
    ).toHaveCount(0);
    await lead.reload();
    const fee = form(lead, "Agreed fee");
    await fee.getByLabel("Fee, in rupees", { exact: true }).fill("15,000");
    await save(fee, "Save fee");
    await expect(lead.getByText("₹15,000", { exact: true })).toBeVisible();
    await worker.reload();
    await step(worker, "Mark contracted", "contracted");

    // 7. Content: due, received, approved by the Team Lead.
    const plan = form(worker, "Deliverables and dates");
    await plan.getByLabel("What they post", { exact: true }).fill("2 reels");
    await plan.getByLabel("Content due", { exact: true }).fill(today);
    await save(plan, "Save deliverables");
    await worker.reload();
    await step(worker, "Wait for content", "content_due");
    await step(worker, "Content received", "content_received");
    await expect(
      worker.getByRole("button", { name: "Approve content" }),
    ).toHaveCount(0);
    await lead.reload();
    await step(lead, "Approve content", "approved");

    // 8. Live with its link; the Team Lead checks the disclosure.
    await worker.reload();
    const live = form(worker, "Mark live");
    await live
      .getByLabel("Link to the live post", { exact: true })
      .fill("https://social.example/p/e2e57");
    await live.getByRole("button", { name: "Mark live", exact: true }).click();
    await expect.poll(newestEntry).toBe("live");
    await lead.reload();
    const check = form(lead, "Disclosure check");
    await check
      .getByLabel("The live post says it is an ad", { exact: true })
      .selectOption("yes");
    await save(check, "Save check");
    await expect(
      check.getByLabel("The live post says it is an ad", { exact: true }),
    ).toHaveValue("yes");

    // 9. Usage rights that end in ten days show under "ending soon".
    await worker.reload();
    const rights = form(worker, "Usage rights");
    await rights.getByLabel("Rights end on", { exact: true }).fill(soon);
    await rights
      .getByLabel("Link to the signed agreement", { exact: true })
      .fill("https://drive.example/e2e57-agreement");
    await save(rights, "Save rights");

    // The Team Lead's page is from before that: a save over the new end date is
    // refused, what was typed stays, and the new values can be loaded.
    const old = form(lead, "Usage rights");
    const oldEnd = old.getByLabel("Rights end on", { exact: true });
    await oldEnd.fill(today);
    await old.getByRole("button", { name: "Save rights", exact: true }).click();
    await expect(old.getByRole("alert")).toContainText(
      "Somebody changed this since you opened the form",
    );
    await expect(oldEnd).toHaveValue(today);
    await old
      .getByRole("button", { name: "Load the new values", exact: true })
      .click();
    await expect(oldEnd).toHaveValue(soon);
    await worker.goto(`${BASE}?tab=rights&state=soon`);
    await expect(
      worker
        .getByRole("table", { name: "Usage rights" })
        .getByRole("row")
        .filter({ hasText: CREATOR })
        .getByText(/^Until .*, ending soon$/),
    ).toBeVisible();

    // 10. axe on every page, and no sideways scroll at 375 px.
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await lead.setViewportSize(viewport);
      for (const path of [
        ...["creators", "outreach", "campaigns", "rights"].map(
          (tab) => `${BASE}?tab=${tab}`,
        ),
        `${BASE}/creators/new`,
        `${BASE}/campaigns/new`,
        creatorPath,
        campaignPath,
        entryPath,
      ]) {
        await lead.goto(path);
        await expect(lead.getByRole("heading", { level: 1 })).toBeVisible();
        await lead.waitForLoadState("networkidle");
        await expectNoAxeViolations(lead, `${path} at ${viewport.width} px`);
        if (viewport.width === 375) await fitsTheScreen(lead, path);
      }
    }
  });
});
