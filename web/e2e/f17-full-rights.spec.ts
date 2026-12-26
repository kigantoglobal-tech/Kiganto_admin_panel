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

// P2-T11, docs/04 §3 note 15, against local Supabase:
//   the Business Head adds an invoice, records its payment, changes a studio
//   item of the brand they own themselves and approves it; the Founder writes a
//   SOW on a deal, sends it for approval and approves it.
//   Neither opens the private details of a person.
//
// Settings (names only), as f20-billing.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Everything is this file's own (ids e2e41000-..., names "E2E41 ..."). Cleanup
// (afterAll, local database only) removes it; people the append-only audit log
// names stay, unlinked and exited.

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
  role: "founder" | "business_head" | "account_manager";
  department: string;
  name: string;
  display: string;
}

function fixture(
  n: number,
  code: string,
  role: Person["role"],
  department: string,
): Person {
  return {
    person: `e2e41000-0000-4000-8000-00000000000${n}`,
    email: `e2e41.${code}@kigantoglobal.test`,
    role,
    department,
    name: `E2E41 ${code} fixture`,
    display: `E2E41 ${code}`,
  };
}
const HEAD = fixture(1, "head", "business_head", "management");
const FOUNDER = fixture(2, "founder", "founder", "management");
const AM = fixture(3, "account", "account_manager", "account_management");
const EVERYONE = [HEAD, FOUNDER, AM];
const BRAND = {
  id: "e2e41000-0000-4000-8000-000000000011",
  contract: "e2e41000-0000-4000-8000-000000000021",
  name: "E2E41 Demo Client",
};
const ITEM = "e2e41000-0000-4000-8000-000000000031";
const DEAL = "e2e41000-0000-4000-8000-000000000041";
const NUMBER = "E2E41/001";
const FILES = "https://drive.example/e2e41-final";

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
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id, 'active'
     from public.departments d where d.code = :'dept'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      dept: who.department,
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
     values ('e2e41-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e41-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e41-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');
     -- A fixture the audit log keeps must not count as a second Business Head
     -- (threads.page_owner needs exactly one) or as anyone with access.
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';`,
    { person: who.person, email: who.email },
  );
}

/** The brand with a contract, a studio item the Business Head owns, and a deal ready for its SOW. */
function addData() {
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id)
     values (:'brand', 'e2e41-client', :'name', 'client', 'active', :'am');
     insert into public.contracts (id, brand_id, pricing_model, status, start_on, monthly_fee, gst_rate, payment_terms_days)
     values (:'contract', :'brand', 'retainer', 'active', date '2026-01-01', 10000000, 18, 7);
     insert into public.studio_items (id, brand_id, type, title, owner_id, due_on, stage, brief_ready, category_id, shot_list_url, asset_url, worker_ids)
     select :'item', :'brand', 'design', 'E2E41 key visual', :'head', current_date + 10, 'internal_review', true,
            (select id from public.studio_categories where active order by code limit 1), 'https://drive.example/e2e41-list', :'files', array[:'head'::uuid];
     insert into public.opportunities (id, company_name, source, account_manager_id, stage, services_interested)
     values (:'deal', 'E2E41 Deal Pvt Ltd', 'referral', :'am', 'sow', '{social_media}');
     insert into public.proposals (opportunity_id, status, value, monthly_value, term_months, sent_at)
     values (:'deal', 'sent', 120000000, 10000000, 12, now());`,
    {
      brand: BRAND.id,
      name: BRAND.name,
      contract: BRAND.contract,
      am: AM.person,
      head: HEAD.person,
      item: ITEM,
      files: FILES,
      deal: DEAL,
    },
  );
}

/** What this file leaves in business tables. Local database only. */
function removeData() {
  localSql(
    `create temp table e2e41_invoices as select id from public.invoices where brand_id = :'brand';
     create temp table e2e41_sows as select id from public.sows where opportunity_id = :'deal';
     delete from public.notifications where recipient_id in (:'a', :'b', :'c')
        or record_id in (:'deal', :'item', :'brand') or record_id in (select id from e2e41_sows) or record_id in (select id from e2e41_invoices)
        or alert_id in (select id from public.alerts where brand_id = :'brand');
     delete from public.alert_events where alert_id in (select id from public.alerts where brand_id = :'brand');
     delete from public.alerts where brand_id = :'brand';
     delete from public.payments where invoice_id in (select id from e2e41_invoices);
     delete from public.invoices where id in (select id from e2e41_invoices);
     delete from public.reviews where record_type = 'studio_item' and record_id = :'item';
     delete from public.studio_items where brand_id = :'brand';
     delete from private.deal_amounts where opportunity_id = :'deal';
     delete from public.sow_items where sow_id in (select id from e2e41_sows);
     delete from public.sows where id in (select id from e2e41_sows);
     delete from public.proposals where opportunity_id = :'deal';
     delete from public.opportunity_stage_history where opportunity_id = :'deal';
     delete from public.opportunities where id = :'deal';
     delete from public.contracts where brand_id = :'brand';
     delete from public.brand_members where brand_id = :'brand';
     delete from public.brands where id = :'brand';`,
    {
      brand: BRAND.id,
      deal: DEAL,
      item: ITEM,
      a: HEAD.person,
      b: FOUNDER.person,
      c: AM.person,
    },
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  const linked =
    localSql(
      `select (auth_user_id is not null)::text from public.people where id = :'person';`,
      { person: who.person },
    ) === "true";
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  if (linked) {
    await expect(page).toHaveURL(
      (url) =>
        url.pathname !== "/no-access" && !url.pathname.startsWith("/login"),
    );
    return;
  }
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

/** No sideways scrolling on a phone, and axe there too. */
async function fitsPhone(page: Page, where: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      { message: `${where} does not scroll sideways at 375 px` },
    )
    .toBe(true);
  await expectNoAxeViolations(page, `${where} at 375 px`);
  await page.setViewportSize({ width: 1280, height: 900 });
}

const form = (page: Page, name: string) =>
  page.getByRole("form", { name, exact: true });

test.describe("Full rights of the Business Head and the Founder", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
    for (const who of EVERYONE) addFixture(who);
    addData();
  });
  test.afterAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
  });

  test("the Business Head bills a client, changes their work and approves it", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const page = await newPage(browser);
    await signInAndLink(page, request, HEAD);

    // 1. An invoice, from what is still to be sent.
    await page.goto("/billing");
    await page
      .locator(`tr[data-due-contract="${BRAND.contract}"]`)
      .getByRole("link", { name: /^Add the invoice of/ })
      .click();
    const add = form(page, "Add an invoice");
    await add.getByLabel(/^Invoice number/).fill(NUMBER);
    await fitsPhone(page, "/billing/new");
    await add.getByRole("button", { name: "Add invoice" }).click();
    await expect(page).toHaveURL(/\/billing\/[0-9a-f-]{36}$/);

    // 2. Sent, then paid in full: the database says who and when.
    await form(page, "Mark the invoice sent")
      .getByRole("button", { name: "Mark sent" })
      .click();
    await expect(page.getByText(`marked by ${HEAD.display}`)).toBeVisible();
    const pay = form(page, "Record a payment");
    await expect(pay.getByLabel(/^Amount received/)).toHaveValue(/^118000/);
    await fitsPhone(page, "/billing/[id]");
    await pay.getByRole("button", { name: "Record payment" }).click();
    await expect(
      page.getByRole("table", { name: `Payments on ${NUMBER}` }),
    ).toContainText("₹1,18,000.00");
    expect(
      localSql(
        `select concat_ws('|', i.status, i.sent_by, i.paid_on is not null, p.amount, p.created_by)
         from public.invoices i join public.payments p on p.invoice_id = i.id where i.number = :'number';`,
        { number: NUMBER },
      ),
    ).toBe(`paid|${HEAD.person}|t|11800000|${HEAD.person}`);

    // 3. The brand's work: their own studio item, planned and approved by them.
    await page.goto(`/studio/${ITEM}`);
    const plan = form(page, "Plan");
    await plan.getByLabel("Location", { exact: true }).fill("E2E41 set 2");
    await plan.getByRole("button", { name: "Save plan", exact: true }).click();
    await expect(
      plan.getByRole("status").filter({ hasText: "Saved." }),
    ).toBeVisible();
    await page.reload();
    const review = form(page, "Internal review");
    await review
      .getByLabel("Decision", { exact: true })
      .selectOption("approved");
    await review
      .getByRole("button", { name: "Record review", exact: true })
      .click();
    await expect(
      page.getByRole("list", { name: "Reviews" }).getByRole("listitem"),
    ).toHaveCount(1);
    expect(
      localSql(
        `select concat_ws('|', location, approved_by_id) from public.studio_items where id = :'item';`,
        { item: ITEM },
      ),
    ).toBe(`E2E41 set 2|${HEAD.person}`);
    await fitsPhone(page, "/studio/[id]");

    // 4. The private record stays with HR.
    await page.goto(`/people/${AM.person}?tab=private`);
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Private details are for HR only",
        exact: true,
      }),
    ).toBeVisible();
    await page.context().close();
  });

  test("the Founder writes a SOW and approves it", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const page = await newPage(browser);
    await signInAndLink(page, request, FOUNDER);
    const [code, service] = localSql(
      `select o.code || '|' || s.name from public.opportunities o, public.services s where o.id = :'deal' and s.code = 'social_media';`,
      { deal: DEAL },
    ).split("|");

    // 1. The SOW: a line, the file and the start.
    await page.goto(`/sales/${code}`);
    const sow = page.getByRole("region", { name: "SOW", exact: true });
    await sow.getByRole("button", { name: "Write SOW" }).click();
    await sow.getByRole("button", { name: "Add a line" }).click();
    const line = sow.getByRole("form", { name: "Add a SOW line" });
    await line
      .getByLabel("Service (required)")
      .selectOption({ label: service });
    await line.getByLabel("Deliverable (required)").fill("E2E41 reels");
    await line.getByRole("button", { name: "Save line" }).click();
    await expect(sow.getByText(`${service}: E2E41 reels`)).toBeVisible();
    await sow
      .getByRole("button", { name: "Edit file, dates and reporting" })
      .click();
    const header = sow.getByRole("form", {
      name: "SOW file, dates and reporting",
    });
    await header
      .getByLabel("SOW file (Drive)")
      .fill("https://example.com/e2e41/sow-v1");
    await header.getByLabel("Work starts").fill("2027-02-01");
    await header.getByRole("button", { name: "Save SOW" }).click();
    await expect(sow.getByText("SOW saved.")).toBeVisible();

    // 2. Sent for approval, and approved by the one who wrote it.
    await page.reload();
    await sow.getByRole("button", { name: "Send for approval" }).click();
    const approval = page.getByRole("region", { name: "Approve this SOW" });
    await expect(approval).toContainText("E2E41 reels");
    await fitsPhone(page, "/sales/[code] with a SOW to approve");
    await approval.getByRole("button", { name: "Approve SOW" }).click();
    await expect
      .poll(() =>
        localSql(
          `select concat_ws('|', status, written_by, approved_by) from public.sows where opportunity_id = :'deal';`,
          { deal: DEAL },
        ),
      )
      .toBe(`approved|${FOUNDER.person}|${FOUNDER.person}`);
    await page.context().close();
  });
});
