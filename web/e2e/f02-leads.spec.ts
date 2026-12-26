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

// F2 lead intake and routing (P2-T09), against local Supabase. The leads come
// in through public.receive_website_lead, which is what the edge function
// lead-intake calls after its checks (its own tests cover the signature).
// Sales Ops sees them oldest first, a possible duplicate flagged with the
// reason; assigns one, marks one, disqualifies one. The new owner learns only
// that another deal may be the same, and records the first contact.
//
// Settings (names only), as f03-sales.spec.ts. People: two fixtures of this
// file (ids e2e39000-..., identity ids "e2e39-"). Cleanup (afterAll, local
// database only): this file's leads and test accounts. The audit log names the
// fixtures, so they stay, unlinked and exited.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  process.env.KIGANTO_TEST_SIGN_IN === "on" &&
  isLocalDatabase(DATABASE_URL);

const OPS = {
  person: "e2e39000-0000-4000-8000-000000000001",
  email: "e2e39.ops@kigantoglobal.test",
  role: "sales_ops",
  name: "E2E39 Ops Fixture",
  display: "E2E39 Ops",
};
const EXEC = {
  person: "e2e39000-0000-4000-8000-000000000002",
  email: "e2e39.exec@kigantoglobal.test",
  role: "sales_exec",
  name: "E2E39 Executive Fixture",
  display: "E2E39 Executive",
};
const EVERYONE = [OPS, EXEC];
type Person = (typeof EVERYONE)[number];

/** The first deal; the second lead is the same company with the phone written another way. */
const FIRST = "E2E39 Placeholder Pickles Pvt Ltd";
const AGAIN = "e2e39 placeholder-pickles";
const SPAM = "E2E39 Spam Sample";
const WORDS = "See https://e2e39.example.test and call us";

function addLead(
  n: number,
  company: string,
  phone: string,
  daysAgo: number,
): string {
  const answer = localSql(
    `select public.receive_website_lead(('e2e39000-0000-4000-9000-' || lpad(:'n', 12, '0'))::uuid, 'e2e39',
       jsonb_build_object('company_name', :'company', 'contact_name', 'E2E39 Contact', 'phone', :'phone', 'message', :'words'));`,
    { n: String(n), company, phone, words: WORDS },
  );
  expect(answer).toBe("created");
  return localSql(
    `update public.opportunities set created_at = now() - make_interval(days => :'days'::int)
     where company_name = :'company' returning code;`,
    { company, days: String(daysAgo) },
  );
}

function removeLeads() {
  localSql(
    `create temp table e2e39_leads as select id from public.opportunities where company_name ilike 'e2e39 %';
     delete from private.lead_deliveries where delivery_id like 'e2e39000-%';
     delete from public.notifications where recipient_id in (:'a', :'b')
        or (record_type = 'opportunity' and record_id in (select id from e2e39_leads));
     delete from public.opportunity_stage_history where opportunity_id in (select id from e2e39_leads);
     delete from public.opportunities where id in (select id from e2e39_leads);`,
    { a: OPS.person, b: EXEC.person },
  );
}

function addFixture(who: Person) {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id, 'active'
     from public.departments d where d.code = 'sales'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    who,
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e39-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';`,
    { person: who.person, email: who.email },
  );
}

/** Signs up, signs in, and stands in for the first Google sign-in, as f03-sales.spec.ts. */
async function signIn(
  browser: Browser,
  request: APIRequestContext,
  who: Person,
): Promise<Page> {
  const signUp = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: who.email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  expect(signUp.ok(), `sign-up of ${who.email}`).toBe(true);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto("/login/test?next=%2Fsales");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e39-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e39-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  await page.goto("/sales");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sales pipeline" }),
  ).toBeVisible();
  return page;
}

async function fits(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
}

const field = (code: string, column: "stage" | "duplicate" | "contacted") =>
  localSql(
    `select case :'column' when 'stage' then o.stage || ' ' || o.qualification || ' ' || coalesce(o.lost_reason, '')
              when 'duplicate' then coalesce((select d.code from public.opportunities d where d.id = o.duplicate_of), '')
              else (o.first_contacted_at is not null)::text end
     from public.opportunities o where o.code = :'code';`,
    { code, column },
  );

test.describe("F2 lead intake and routing", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeLeads();
    for (const who of EVERYONE) unlink(who);
    for (const who of EVERYONE) addFixture(who);
  });
  test.afterAll(() => {
    removeLeads();
    for (const who of EVERYONE) unlink(who);
  });

  test("Sales Ops routes website leads, and a duplicate is flagged and never merged", async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const first = addLead(1, FIRST, "+91 90000 39039", 30);
    const again = addLead(2, AGAIN, "0-9000039039", 20);
    const spam = addLead(3, SPAM, "9000039040", 10);
    const ops = await signIn(browser, request, OPS);
    const queue = ops.getByRole("region", { name: "Leads to assign" });
    const lead = (code: string) => queue.locator(`[data-lead="${code}"]`);
    const notice = queue.locator("[data-lead-notice]");

    // 1. Oldest first, late, and the stranger's words are text.
    const codes = await queue
      .locator("[data-lead]")
      .evaluateAll((items) =>
        items.map((item) => item.getAttribute("data-lead")),
      );
    expect(
      codes.filter((code) => [first, again, spam].includes(code ?? "")),
    ).toEqual([first, again, spam]);
    await expect(
      lead(first).getByText(/^Time to assign: late by/),
    ).toBeVisible();
    await expect(
      lead(first).getByRole("group", { name: "What they wrote" }),
    ).toHaveText(WORDS);
    await expect(lead(first).locator('a[href*="example.test"]')).toHaveCount(0);

    // 2. The second lead looks like the first, with the reason.
    await expect(lead(again).locator("[data-duplicates]")).toContainText(first);
    await expect(lead(again).locator("[data-duplicates]")).toContainText(
      "same company name, same phone number",
    );

    // 3. The page passes axe and fits, with a form open, at desktop and 375 px.
    await lead(spam)
      .getByRole("button", { name: "Disqualify", exact: true })
      .click();
    for (const width of [1280, 375]) {
      await ops.setViewportSize({ width, height: 812 });
      await expectNoAxeViolations(ops, `/sales with the queue at ${width} px`);
      await fits(ops);
    }
    await ops.setViewportSize({ width: 1280, height: 900 });

    // 4. Disqualified with a reason: never without one.
    const disqualify = lead(spam).getByRole("form", {
      name: `Disqualify ${spam}`,
    });
    await disqualify
      .getByRole("button", { name: "Disqualify the lead" })
      .click();
    await expect(
      disqualify.getByText("Say why the lead is disqualified."),
    ).toBeVisible();
    await disqualify
      .getByLabel("Reason (required)")
      .fill("E2E39 not a business");
    await disqualify
      .getByRole("button", { name: "Disqualify the lead" })
      .click();
    await expect(notice).toHaveText(
      `${spam} is disqualified and closed as lost.`,
    );
    await expect(lead(spam)).toHaveCount(0);
    expect(field(spam, "stage")).toBe("lost disqualified E2E39 not a business");

    // 5. The second lead gets an owner while it is only a possible duplicate.
    const assign = lead(again).getByRole("form", { name: `Assign ${again}` });
    await assign
      .getByLabel("Lead owner (required)")
      .selectOption({ label: EXEC.display });
    await assign.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(notice).toHaveText(`${again} has an owner now.`);
    await expect(lead(again)).toHaveCount(0);

    // 6. Its owner learns that another deal may be the same, not which one.
    const exec = await signIn(browser, request, EXEC);
    await expect(
      exec.getByRole("heading", { name: "Leads to assign" }),
    ).toHaveCount(0);
    await exec.goto(`/sales/${again}`);
    const section = exec.getByRole("region", { name: "Lead", exact: true });
    await expect(
      section.getByText(/There is a deal you cannot see/),
    ).toBeVisible();
    expect(await exec.content()).not.toContain(first);
    await section
      .getByRole("button", { name: "Record first contact now" })
      .click();
    await expect.poll(() => field(again, "contacted")).toBe("true");
    await expect(section.getByText(/· late$/)).toBeVisible();
    for (const width of [1280, 375]) {
      await exec.setViewportSize({ width, height: 812 });
      await expectNoAxeViolations(
        exec,
        `/sales/[code] of a lead at ${width} px`,
      );
      await fits(exec);
    }

    // 7. Sales Ops marks it from its page. Both deals are still there.
    await ops.goto(`/sales/${again}`);
    const page = ops.getByRole("region", { name: "Lead", exact: true });
    await page.getByRole("button", { name: "Mark as duplicate" }).click();
    await expect(page.getByLabel("The deal it repeats (required)")).toHaveValue(
      first,
    );
    await page.getByRole("button", { name: "Save the mark" }).click();
    await expect(page.getByText(/Marked as a duplicate of/)).toBeVisible();
    expect(field(again, "duplicate")).toBe(first);
    // localSql trims the answer, so an empty reason leaves no space.
    expect(field(again, "stage")).toBe("lead unqualified");
    expect(field(first, "stage")).toBe("lead unqualified");
  });
});
