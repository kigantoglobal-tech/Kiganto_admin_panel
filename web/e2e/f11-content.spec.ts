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

// P3-T05 Content calendar (docs/02 F11), against local Supabase: the Social
// Team Lead adds the brand's account, the Social employee files a post and takes
// it to internal review. Nothing schedules it without QC: no button on the
// page, and the database refuses it too. The Team Lead passes the checklist; a
// new caption takes that away; after a second QC the Account Manager records
// the client's answer, and the employee schedules and publishes it.
//
// Settings (names only), as f09-f22-registers.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People and brand: fixtures of this file (ids e2e55000-...), because the other
// files link the seeded people. Each person signs in BEFORE it is linked, as in
// shell.spec.ts. Identity ids start with "e2e55-". Cleanup (afterAll, local
// database only) removes this file's rows only; the append-only audit_log names
// the fixtures, so people it names stay, exited and unlinked.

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
  person: "e2e55000-0000-4000-8000-000000000001",
  email: "e2e55.lead@kigantoglobal.test",
  role: "team_lead",
  department: "social_media",
  name: "E2E55 Social Lead Fixture",
  display: "E2E55 Lead",
};
const WORKER: Person = {
  person: "e2e55000-0000-4000-8000-000000000002",
  email: "e2e55.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  name: "E2E55 Social Worker Fixture",
  display: "E2E55 Worker",
};
const AM: Person = {
  person: "e2e55000-0000-4000-8000-000000000003",
  email: "e2e55.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E55 Account Fixture",
  display: "E2E55 Account",
};
const EVERYONE = [LEAD, WORKER, AM];
const BRAND = {
  id: "e2e55000-0000-4000-8000-0000000000b1",
  slug: "e2e55-content",
  name: "E2E55 Content Brand",
};
const BASE = "/agency/content";
/** One long word: it has to break, not to widen a phone's page. */
const LONG = `E2E55${"soup".repeat(30)}`;
const TITLE = "E2E55 soup of the week";
const SHORT = "E2E55 soup in one line";
const HANDLE = "e2e55_demo_foods";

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

/** The fixture brand: managed by AM, with the Social lead and worker on it. */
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
     values ('e2e55-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e55-' || :'user',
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
    `delete from public.reviews where record_type = 'content_item'
       and record_id in (select id from public.content_items where brand_id = :'brand'::uuid);
     delete from public.content_items where brand_id = :'brand'::uuid;
     delete from public.social_accounts where brand_id = :'brand'::uuid;
     delete from public.brand_members where brand_id = :'brand'::uuid;
     delete from public.brands where id = :'brand'::uuid
       and not exists (select 1 from public.alerts where brand_id = :'brand'::uuid);`,
    { brand: BRAND.id },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e55-%'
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

/**
 * Opens a folded part of the page. Next keeps the page before in the document, hidden, so only a visible one counts;
 * and a part that is open already (its page was only refreshed) stays open.
 */
async function unfold(page: Page, summary: string) {
  const line = page
    .getByText(summary, { exact: true })
    .filter({ visible: true });
  await expect(line).toHaveCount(1);
  if (!(await line.evaluate((s) => s.closest("details")!.open)))
    await line.click();
}

/** What the database holds of the post. */
const stored = (id: string, column: string) =>
  localSql(
    `select ${column} from public.content_items where id = :'id'::uuid;`,
    { id },
  );

/** Presses a move and waits until the database has the new status. */
async function move(page: Page, id: string, button: string, status: string) {
  await page.reload();
  await form(page, "Move the post")
    .getByRole("button", { name: button, exact: true })
    .click();
  await expect.poll(() => stored(id, "status")).toBe(status);
}

/** Every point of the checklist answered yes. */
async function passQc(page: Page, id: string) {
  await page.reload();
  const qc = form(page, "QC checklist");
  const points = qc.getByRole("group");
  await expect(points).not.toHaveCount(0);
  for (const point of await points.all())
    await point.getByRole("radio", { name: "Yes", exact: true }).check();
  await qc.getByRole("button", { name: "Pass QC", exact: true }).click();
  await expect.poll(() => stored(id, "qc_passed_by")).toBe(LEAD.person);
}

test.describe("F11 Content calendar", () => {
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

  test("nothing is scheduled without QC", async ({ browser, request }) => {
    test.setTimeout(300_000);
    const lead = await newPage(browser);
    const worker = await newPage(browser);
    const am = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(worker, request, WORKER);
    await signInAndLink(am, request, AM);
    // In four days: in this month or the next one, so the day is in the links.
    const day = localSql(`select work.local_date(now()) + 4;`);

    // 1. The Team Lead adds the account; a handle written another way is the same one.
    await lead.goto(`${BASE}/accounts`);
    const account = form(lead, "New social account");
    await account
      .getByLabel("Brand", { exact: true })
      .selectOption({ label: BRAND.name });
    await account
      .getByLabel("Platform", { exact: true })
      .selectOption("instagram");
    await account.getByLabel("Handle", { exact: true }).fill(`@${HANDLE}`);
    await save(account, "Add account");
    await account
      .getByLabel("Brand", { exact: true })
      .selectOption({ label: BRAND.name });
    await account
      .getByLabel("Platform", { exact: true })
      .selectOption("instagram");
    await account
      .getByLabel("Handle", { exact: true })
      .fill(HANDLE.toUpperCase());
    await account
      .getByRole("button", { name: "Add account", exact: true })
      .click();
    await expect(account.getByRole("alert")).toContainText(
      "in the panel already",
    );

    // 2. The employee files the post from the calendar and writes it.
    await worker.goto(`${BASE}?brand=${BRAND.id}`);
    await worker.getByRole("link", { name: "New post", exact: true }).click();
    const filing = form(worker, "New post");
    await expect(filing.getByLabel("Brand", { exact: true })).toHaveValue(
      BRAND.id,
    );
    await expect(filing.getByLabel("Owner", { exact: true })).toHaveCount(0);
    await filing.getByLabel("Working title", { exact: true }).fill(TITLE);
    await filing.getByLabel("Format", { exact: true }).selectOption("reel");
    await filing
      .getByLabel("Planned date and time", { exact: true })
      .fill(`${day}T18:00`);
    await filing.getByRole("button", { name: "Add post", exact: true }).click();
    await expect(worker).toHaveURL(/\/agency\/content\/[0-9a-f-]{36}$/);
    const id = new URL(worker.url()).pathname.split("/").pop()!;
    await expect(
      worker.getByRole("heading", { level: 1, name: TITLE, exact: true }),
    ).toBeVisible();
    await unfold(worker, "Edit the post");
    const edit = form(worker, "Post");
    const account1 = edit.getByLabel("Account", { exact: true });
    await account1.selectOption({ index: 1 });
    const chosen = await account1.inputValue();
    await edit
      .getByLabel("Caption (optional)", { exact: true })
      .fill("E2E55 warm soup for cold days");
    await save(edit, "Save post");
    await expect(account1).toHaveValue(chosen);

    await move(worker, id, "Start the brief", "brief");
    await move(worker, id, "To production", "in_production");
    await move(worker, id, "Send for review", "internal_review");

    // 3. No way on without QC: not on the page, and not in the database.
    await worker.reload();
    const moves = form(worker, "Move the post");
    await expect(moves.getByRole("button")).toHaveText(["Back to production"]);
    await expect(form(worker, "QC checklist")).toHaveCount(0);
    await expect(
      worker
        .getByRole("region", { name: "QC", exact: true })
        .getByText(new RegExp(`Can do it: .*${LEAD.display}`)),
    ).toBeVisible();
    for (const status of ["scheduled", "published"])
      expect(() =>
        localSql(
          `update public.content_items set status = :'status'::public.content_status where id = :'id'::uuid;`,
          { id, status },
        ),
      ).toThrow();
    expect(stored(id, "status")).toBe("internal_review");

    // 4. The Team Lead passes QC; another caption takes it away again.
    await lead.goto(`${BASE}/${id}`);
    await expect(form(lead, "QC checklist")).toBeVisible();
    await lead.waitForLoadState("networkidle");
    await expectNoAxeViolations(lead, "the QC form");
    await passQc(lead, id);
    await worker.reload();
    await unfold(worker, "Edit the post");
    await edit
      .getByLabel("Caption (optional)", { exact: true })
      .fill("E2E55 other words");
    await save(edit, "Save post");
    expect(stored(id, "coalesce(qc_passed_at::text, 'none')")).toBe("none");
    await expect(moves.getByRole("button")).toHaveText(["Back to production"]);
    await passQc(lead, id);

    // 5. The Account Manager records the client's answer and changes nothing else.
    await move(worker, id, "Send to the client", "client_review");
    await am.goto(BASE);
    await expect(
      am.getByRole("heading", {
        level: 1,
        name: "Social media",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      am.getByRole("link", { name: "New post", exact: true }),
    ).toHaveCount(0);
    await am.goto(`${BASE}/${id}`);
    const answer = form(am, "Client answer");
    await expect(answer).toBeVisible();
    await expect(form(am, "Move the post")).toHaveCount(0);
    await answer.getByRole("radio", { name: "Approved", exact: true }).check();
    await answer
      .getByRole("button", { name: "Record the answer", exact: true })
      .click();
    await expect.poll(() => stored(id, "status")).toBe("approved");

    // 6. Scheduled, then published with its link.
    await move(worker, id, "Mark as scheduled", "scheduled");
    await worker.reload();
    const publish = form(worker, "Mark as published");
    await publish
      .getByLabel("Link to the live post", { exact: true })
      .fill("https://www.instagram.com/p/E2E55soup/");
    await publish
      .getByRole("button", { name: "Mark as published", exact: true })
      .click();
    await expect.poll(() => stored(id, "status")).toBe("published");
    await worker.reload();
    await expect(
      worker.getByRole("link", { name: /^Open the live post/ }),
    ).toHaveAttribute("href", "https://www.instagram.com/p/E2E55soup/");
    await expect(form(worker, "Post")).toHaveCount(0);

    // 7. The short form beside the calendar puts a post on it; its card has the next step.
    await worker.goto(`${BASE}?brand=${BRAND.id}`);
    const short = form(worker, "Add a post");
    await short
      .getByLabel("Brand", { exact: true })
      .selectOption({ label: BRAND.name });
    await short
      .getByLabel("Account (optional)", { exact: true })
      .selectOption({ index: 1 });
    await short.getByLabel("Date", { exact: true }).fill(day);
    await short.getByLabel("Time", { exact: true }).fill("21:00");
    await short.getByLabel("Format", { exact: true }).selectOption("story");
    await short.getByLabel("Post title or hook", { exact: true }).fill(SHORT);
    await short
      .getByRole("button", { name: "Add to calendar", exact: true })
      .click();
    await expect(worker).toHaveURL(/\/agency\/content\/[0-9a-f-]{36}$/);
    const shortId = new URL(worker.url()).pathname.split("/").pop()!;
    await worker.goto(`${BASE}?brand=${BRAND.id}`);
    await worker
      .getByRole("button", { name: `Start the brief: ${SHORT}`, exact: true })
      .click();
    await expect.poll(() => stored(shortId, "status")).toBe("brief");
    // The account has no monthly plan and the brand no SOW: said, not 0.
    await expect(worker.locator(`[data-plan="${BRAND.id}"]`)).toContainText(
      "No plan recorded",
    );

    // 8. A post with one very long word, for the check on a phone.
    localSql(
      `insert into public.content_items (brand_id, social_account_id, format, title, caption, planned_publish_at, status, owner_id)
       select :'brand'::uuid, id, 'post', :'title'::text, :'title'::text, (:'day' || ' 11:00+05:30')::timestamptz, 'brief', :'owner'::uuid
       from public.social_accounts where brand_id = :'brand'::uuid;`,
      { brand: BRAND.id, title: LONG, day, owner: WORKER.person },
    );
    const longId = localSql(
      `select id from public.content_items where title = :'title';`,
      { title: LONG },
    );
    await lead.goto(`${BASE}?brand=${BRAND.id}&day=${day}`);
    await expect(
      lead
        .getByRole("table", { name: "Posts this month" })
        .getByRole("link", { name: TITLE, exact: true }),
    ).toBeVisible();
    await lead.goto(`/brands/${BRAND.slug}?tab=content`);
    await expect(
      lead.getByRole("link", { name: TITLE, exact: true }),
    ).toBeVisible();

    // 9. axe on every page, and no sideways scroll at 375 px.
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await lead.setViewportSize(viewport);
      for (const path of [
        ...["days", "month", "week", "list"].map(
          (view) => `${BASE}?view=${view}&brand=${BRAND.id}&day=${day}`,
        ),
        `${BASE}/new`,
        `${BASE}/accounts`,
        `${BASE}/checklists`,
        `${BASE}/${id}`,
        `${BASE}/${longId}`,
        `/brands/${BRAND.slug}?tab=content`,
      ]) {
        await lead.goto(path);
        await expect(
          lead.getByRole("heading", { level: 1 }).first(),
        ).toBeVisible();
        await lead.waitForLoadState("networkidle");
        await expectNoAxeViolations(lead, `${path} at ${viewport.width} px`);
        if (viewport.width === 375) await fitsTheScreen(lead, path);
      }
    }
  });
});
