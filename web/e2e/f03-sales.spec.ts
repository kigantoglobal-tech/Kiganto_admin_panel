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

// F3 sales (P2-T03): lead -> C1 -> C2 -> growth plan -> proposal -> SOW
// approved -> SOW signed -> onboarding on /sales, against local Supabase, with
// onboarding refused before the SOW is approved and again before it is signed.
// Q-15 (2026-12-25): the amount is never approved; only the SOW is.
//
// Settings (names only), as f08-tasks.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local
// only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: three fixtures of this file (ids e2e20300-..., identity ids
// "e2e203-"), so the seeded people stay free for the other files:
// - an Account Manager, who runs the deal and writes the SOW;
// - a Business Head, who reads the amount and approves the SOW;
// - a Sales executive, the lead owner, who must never receive a price.
//
// Cleanup (afterAll, local database only): this file's deal with everything
// under it, the test accounts and the links. The append-only audit_log names
// the fixtures, so they stay, unlinked and exited (as f09-f22 does: a second
// active Business Head would change threads.page_owner).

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
  role: "account_manager" | "business_head" | "sales_exec";
  department: string;
  name: string;
  display: string;
}

const AM: Person = {
  person: "e2e20300-0000-4000-8000-000000000001",
  email: "e2e203.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E203 Account Fixture",
  display: "E2E203 Account",
};
const BH: Person = {
  person: "e2e20300-0000-4000-8000-000000000002",
  email: "e2e203.bh@kigantoglobal.test",
  role: "business_head",
  department: "management",
  name: "E2E203 Head Fixture",
  display: "E2E203 Head",
};
const EXEC: Person = {
  person: "e2e20300-0000-4000-8000-000000000003",
  email: "e2e203.exec@kigantoglobal.test",
  role: "sales_exec",
  department: "sales",
  name: "E2E203 Executive Fixture",
  display: "E2E203 Executive",
};
const EVERYONE = [AM, BH, EXEC];

const COMPANY = "E2E203 Placeholder Pickles";
const SERVICE = "Social media management";
/** Unusual digits, so the page source can be searched for them. */
const PRICE = { typed: "1,23,457", shown: "1,23,457", paise: "12345700" };
/** Six months of it, as the list writes it. */
const PRICE_DEED = "₹7.41L";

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

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e203-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e203-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e203-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';`,
    { person: who.person, email: who.email },
  );
}

/** What this file leaves in business tables: its deal, by its company name. Local database only. */
function removeDealData() {
  localSql(
    `create temp table e2e203_deals as select id from public.opportunities where company_name = :'company';
     create temp table e2e203_threads as select id from public.threads
       where record_type = 'opportunity' and record_id in (select id from e2e203_deals);
     -- The brand and the checklist the onboarding made (P2-T05).
     create temp table e2e203_brands as select id from public.brands where opportunity_id in (select id from e2e203_deals);
     delete from public.onboarding_items where opportunity_id in (select id from e2e203_deals);
     delete from public.platform_access where brand_id in (select id from e2e203_brands);
     delete from public.brand_members where brand_id in (select id from e2e203_brands);
     delete from public.brand_contacts where brand_id in (select id from e2e203_brands);
     delete from public.brand_links where brand_id in (select id from e2e203_brands);
     delete from public.notifications where thread_id in (select id from e2e203_threads)
        or (record_type = 'opportunity' and record_id in (select id from e2e203_deals))
        or recipient_id in (:'a', :'b', :'c');
     delete from public.thread_messages where thread_id in (select id from e2e203_threads);
     delete from public.thread_participants where thread_id in (select id from e2e203_threads);
     delete from public.threads where id in (select id from e2e203_threads);
     delete from private.deal_amounts where opportunity_id in (select id from e2e203_deals);
     delete from public.monthly_deliverables where brand_id in (select id from e2e203_brands);
     delete from public.sow_items where sow_id in
       (select id from public.sows where opportunity_id in (select id from e2e203_deals));
     delete from public.sows where opportunity_id in (select id from e2e203_deals);
     delete from public.proposal_follow_ups where proposal_id in
       (select id from public.proposals where opportunity_id in (select id from e2e203_deals));
     delete from public.proposals where opportunity_id in (select id from e2e203_deals);
     delete from public.growth_plans where opportunity_id in (select id from e2e203_deals);
     create temp table e2e203_meetings as select id from public.meetings where opportunity_id in (select id from e2e203_deals);
     delete from public.calls where opportunity_id in (select id from e2e203_deals);
     delete from public.notifications where record_type = 'meeting' and record_id in (select id from e2e203_meetings);
     delete from public.meeting_participants where meeting_id in (select id from e2e203_meetings);
     delete from public.meetings where id in (select id from e2e203_meetings);
     delete from public.opportunity_stage_history where opportunity_id in (select id from e2e203_deals);
     update public.opportunities set brand_id = null where id in (select id from e2e203_deals);
     delete from public.brands where id in (select id from e2e203_brands);
     delete from public.opportunities where id in (select id from e2e203_deals);`,
    { company: COMPANY, a: AM.person, b: BH.person, c: EXEC.person },
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Fsales");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  await page.goto("/sales");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sales pipeline" }),
  ).toBeVisible();
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

/** Now, some minutes ago, as a datetime-local value in India time (G-09). */
function istLocal(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000 + 330 * 60_000)
    .toISOString()
    .slice(0, 16);
}
const istToday = () => istLocal(0).slice(0, 10);

const mover = (page: Page) =>
  page.getByRole("form", { name: "Move this deal" });

function stageOf(code: string): string {
  return localSql(
    `select stage from public.opportunities where code = :'code';`,
    { code },
  );
}

async function moveTo(page: Page, code: string, label: string, stage: string) {
  await page.reload();
  await mover(page).getByLabel("Move to").selectOption({ label });
  await mover(page).getByRole("button", { name: "Move deal" }).click();
  await expect.poll(() => stageOf(code)).toBe(stage);
  // The page is read again after the move, and its buttons fade back in: start from a page that is at rest.
  await page.reload();
}

/** Tries onboarding; the database refuses, says why, and nothing typed is lost. */
async function refuseOnboarding(page: Page, code: string, reason: RegExp) {
  const before = stageOf(code);
  await page.reload();
  const form = mover(page);
  await form.getByLabel("Move to").selectOption("onboarding");
  await expect(form.getByText(/^Not ready yet:/)).toContainText(reason);
  await form.getByLabel("Note").fill("E2E203 kick-off is on Monday");
  await form.getByRole("button", { name: "Move deal" }).click();
  await expect(form.getByRole("alert")).toContainText(reason);
  await expect(form.getByLabel("Move to")).toHaveValue("onboarding");
  await expect(form.getByLabel("Note")).toHaveValue(
    "E2E203 kick-off is on Monday",
  );
  expect(stageOf(code)).toBe(before);
}

/** Plans a call, takes it, and completes its form with every field the database asks for. */
async function holdCall(page: Page, kind: "c1" | "c2") {
  const label = kind.toUpperCase();
  await page.reload();
  const calls = page.getByRole("region", { name: "Calls" });
  await calls.getByRole("button", { name: "Plan a call" }).click();
  const plan = calls.getByRole("form", { name: "Plan a call" });
  await plan.getByLabel("Type of call (required)").selectOption(kind);
  await plan.getByLabel("Planned for (IST) (required)").fill(istLocal(60));
  await plan.getByRole("button", { name: "Plan call" }).click();
  await calls.getByRole("button", { name: `Take this call: ${label}` }).click();
  await expect(
    calls.getByRole("button", { name: `Take this call: ${label}` }),
  ).toHaveCount(0);
  await calls.getByRole("button", { name: `Open the ${label} form` }).click();
  const form = calls.getByRole("form", { name: `${label} form` });
  await form.getByLabel("What happened").selectOption("completed");
  await form.getByLabel("Held at (IST)").fill(istLocal(30));
  const fields = localSql(
    `select key || '|' || label from public.sales_call_form(:'kind'::public.call_kind) order by place;`,
    { kind },
  ).split("\n");
  expect(fields.length).toBeGreaterThan(5);
  for (const field of fields) {
    const [key, name] = field.trim().split("|");
    await form
      .getByLabel(name, { exact: true })
      .fill(key === "proposal_due" ? istToday() : `E2E203 ${key} answer`);
  }
  await form.getByRole("button", { name: "Save call" }).click();
  await expect(
    calls.getByText("Call saved. The form is complete."),
  ).toBeVisible();
}

/** A call that is still to come is in the calendar in the same step, moves there, and is called off there (M-7). */
async function planAndCallOff(page: Page, code: string) {
  const both = () =>
    localSql(
      `select count(*) || ' ' || min(c.status::text) || ' ' || min(m.status) || ' ' || bool_and(m.starts_at = c.scheduled_at)
       from public.calls c join public.meetings m on m.id = c.meeting_id join public.opportunities o on o.id = c.opportunity_id
       where o.code = :'code';`,
      { code },
    );
  const calls = page.getByRole("region", { name: "Calls" });
  await calls.getByRole("button", { name: "Plan a call" }).click();
  const plan = calls.getByRole("form", { name: "Plan a call" });
  await plan.getByLabel("Type of call (required)").selectOption("negotiation");
  await plan
    .getByLabel("Planned for (IST) (required)")
    .fill(istLocal(-3 * 24 * 60));
  await plan.getByLabel("How long").selectOption("30");
  await plan.getByRole("button", { name: "Plan call" }).click();
  await expect(
    calls.getByText("Call planned. It is in the calendar too."),
  ).toBeVisible();
  expect(both()).toBe("1 scheduled scheduled true");
  await expectNoAxeViolations(page, `/sales/${code}`);
  await page.reload();
  await calls
    .getByRole("button", { name: "Open the Negotiation form" })
    .click();
  const form = calls.getByRole("form", { name: "Negotiation form" });
  await form
    .getByLabel("Planned for (IST) (required)")
    .fill(istLocal(-4 * 24 * 60));
  await form.getByRole("button", { name: "Save call" }).click();
  await expect(calls.getByText(/^Call saved\./)).toBeVisible();
  expect(both()).toBe("1 scheduled scheduled true");
  await page.reload();
  await calls.getByRole("link", { name: /^Open in the calendar/ }).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: `Negotiation call: ${COMPANY}`,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(/This is the meeting of a planned call/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel meeting" }).click();
  await expect.poll(both).toBe("1 cancelled cancelled true");
  await page.goto(`/sales/${code}`);
}

test.describe("F3 sales", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeDealData();
    for (const who of EVERYONE) unlink(who);
    for (const who of EVERYONE) addFixture(who);
  });
  test.afterAll(() => {
    removeDealData();
    for (const who of EVERYONE) unlink(who);
  });

  test("a deal goes from the first call to a signed SOW, and onboarding waits for the approval and the signature", async ({
    browser,
    request,
  }) => {
    test.setTimeout(360_000);
    const am = await newPage(browser);
    const head = await newPage(browser);
    const exec = await newPage(browser);
    await signInAndLink(am, request, AM);
    await signInAndLink(head, request, BH);
    await signInAndLink(exec, request, EXEC);
    await expectNoAxeViolations(am, "/sales");

    // 1. The Account Manager adds a lead by hand; the database gives the code.
    await am.getByRole("link", { name: "New lead" }).click();
    await expect(
      am.getByRole("heading", { level: 1, name: "New lead" }),
    ).toBeVisible();
    const lead = am.getByRole("form", { name: "New lead" });
    await lead.getByLabel("Company (required)").fill(COMPANY);
    await lead.getByLabel("Source (required)").selectOption("referral");
    await lead.getByRole("checkbox", { name: SERVICE }).check();
    await lead.getByRole("button", { name: "Add lead" }).click();
    await expect(am).toHaveURL(/\/sales\/OPP-\d+$/);
    const code = new URL(am.url()).pathname.split("/").pop() ?? "";
    await expect(
      am.getByRole("heading", { level: 1, name: COMPANY }),
    ).toBeVisible();
    expect(
      localSql(
        `select stage || ' ' || account_manager_id from public.opportunities where code = :'code';`,
        { code },
      ),
    ).toBe(`lead ${AM.person}`);
    // The Head of Sales names the lead owner; here the owner of the database does.
    localSql(
      `update public.opportunities set owner_id = :'exec' where code = :'code';`,
      { code, exec: EXEC.person },
    );

    // 2. Contacted. Onboarding is far away and says so.
    await moveTo(am, code, "Contacted", "contacted");
    await refuseOnboarding(am, code, /^.*Move the deal to SOW first\./);

    // 3. C1 and C2: C2 stays closed until the C1 form is complete.
    await moveTo(am, code, "C1", "c1");
    await am.reload();
    await mover(am).getByLabel("Move to").selectOption("c2");
    await mover(am).getByRole("button", { name: "Move deal" }).click();
    await expect(mover(am).getByRole("alert")).toContainText(
      "Record the C1 call as completed first.",
    );
    await expect(
      mover(am).getByRole("link", { name: "Go to calls" }),
    ).toHaveAttribute("href", "#calls");
    await planAndCallOff(am, code);
    await holdCall(am, "c1");
    await moveTo(am, code, "C2", "c2");
    await holdCall(am, "c2");
    await moveTo(am, code, "Growth plan", "growth_plan");

    // 4. The growth plan, presented today.
    await am.reload();
    const plans = am.getByRole("region", { name: "Growth plan" });
    await plans.getByRole("button", { name: "Record growth plan" }).click();
    const plan = plans.getByRole("form", { name: "New growth plan" });
    await plan.getByLabel("Status").selectOption("presented");
    await plan.getByLabel("Presented on").fill(istToday());
    await plan
      .getByLabel("Proposed actions (required)")
      .fill("Twelve reels a month and a monthly review.");
    await plan.getByRole("button", { name: "Add growth plan" }).click();
    await expect(plans.getByText("Growth plan saved.")).toBeVisible();
    await moveTo(am, code, "Proposal", "proposal");

    // 5. The proposal is saved and sent. Nobody approves its amount.
    await am.reload();
    const proposals = am.getByRole("region", { name: "Proposals" });
    await proposals.getByRole("button", { name: "Write a proposal" }).click();
    const proposal = proposals.getByRole("form", {
      name: "New proposal version",
    });
    await proposal.getByLabel("Monthly value (rupees)").fill(PRICE.typed);
    await proposal.getByLabel("Term (months)").fill("6");
    await proposal.getByRole("button", { name: "Add proposal" }).click();
    await expect(proposals.getByText("Proposal saved.")).toBeVisible();
    expect(
      localSql(
        `select p.monthly_value from public.proposals p join public.opportunities o on o.id = p.opportunity_id
         where o.code = :'code';`,
        { code },
      ),
    ).toBe(PRICE.paise);
    await expect(am.getByRole("button", { name: /approve/i })).toHaveCount(0);
    await proposals
      .getByRole("button", { name: "Mark as sent: version 1" })
      .click();
    await expect(
      proposals.getByRole("button", { name: "Client accepted" }),
    ).toBeVisible();

    // The list has it among the proposals that wait; the follow-up is logged there.
    await am.goto("/sales");
    const waiting = am
      .getByRole("region", { name: "Proposals waiting for a reply" })
      .locator(`[data-waiting-proposal="${code}"]`);
    await expect(waiting).toContainText("Sent today");
    await waiting
      .getByRole("button", { name: `Log follow-up: ${COMPANY}` })
      .click();
    const chase = waiting.getByRole("form", {
      name: `Log a follow-up: ${COMPANY}`,
    });
    await chase.getByLabel("When (IST) (required)").fill(istLocal(0));
    await chase
      .getByLabel("What the client said (required)")
      .fill("E2E203 asks for a week");
    await chase.getByRole("button", { name: "Save follow-up" }).click();
    await expect(waiting.getByText("Follow-up logged.")).toBeVisible();
    expect(
      localSql(
        `select count(*) from public.proposal_follow_ups f join public.proposals p on p.id = f.proposal_id
         join public.opportunities o on o.id = p.opportunity_id where o.code = :'code';`,
        { code },
      ),
    ).toBe("1");

    // Its row opens in place, with what is left to do; the reason leads to the deal's page.
    const list = am.getByRole("table", { name: "Open deals" });
    const row = list.locator(`[data-deal="${code}"]`);
    await expect(row).toContainText(PRICE_DEED);
    await row.getByRole("link", { name: COMPANY, exact: true }).click();
    await expect(am).toHaveURL(new RegExp(`open=${code}`));
    const opened = list.locator(`[data-deal-opened="${code}"]`);
    await expect(opened).toContainText("To leave “Proposal”:");
    await expect(opened).toContainText(
      "Twelve reels a month and a monthly review.",
    );
    await expect(
      opened.getByRole("button", { name: "Move deal" }),
    ).toBeVisible();
    for (const width of [1280, 375]) {
      await am.setViewportSize({ width, height: 900 });
      await expectNoAxeViolations(am, `/sales with an open row at ${width} px`);
      expect(
        await am.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(0);
    }
    await am.setViewportSize({ width: 1280, height: 900 });
    await opened.getByRole("link", { name: "Open the deal" }).click();
    await expect(am).toHaveURL(new RegExp(`/sales/${code}$`));

    // 6. The Business Head was told the amount; the link opens the remarks.
    expect(
      localSql(
        `select link_path || '?' || link_query from public.notifications
         where recipient_id = :'head' and kind = 'deal_amount' limit 1;`,
        { head: BH.person },
      ),
    ).toBe(`/sales/${code}?tab=remarks`);
    await head.goto(`/sales/${code}?tab=remarks`);
    await expect(head.getByRole("dialog")).toBeVisible();
    await head.keyboard.press("Escape");
    await expect(head.getByRole("dialog")).toHaveCount(0);
    await expect(
      head.getByRole("region", { name: "Deal amount" }),
    ).toContainText(PRICE.shown);
    await expect(head.getByRole("button", { name: /approve/i })).toHaveCount(0);

    // 7. The Sales executive owns the lead and never receives the price (docs/04 §6).
    const answer = await exec.goto(`/sales/${code}`);
    await expect(
      exec.getByRole("heading", { level: 1, name: COMPANY }),
    ).toBeVisible();
    const source = `${await answer?.text()}${await exec.content()}`;
    expect(source).not.toContain(PRICE.shown);
    expect(source).not.toContain(PRICE.paise);
    await expect(exec.getByRole("region", { name: "Proposals" })).toContainText(
      "Hidden for your role",
    );
    // Nor on the list, which has a deed for who sees prices.
    const answered = await exec.goto(`/sales?open=${code}`);
    await expect(
      exec.locator(`[data-deal-opened="${code}"]`).filter({ visible: true }),
    ).toBeVisible();
    const listed = `${await answered?.text()}${await exec.content()}`;
    expect(listed).not.toContain(PRICE.shown);
    expect(listed).not.toContain(PRICE.paise);
    expect(listed).not.toContain(PRICE_DEED);

    // 8. Pro forma, payment and SOW come one after the other.
    await moveTo(am, code, "Pro forma", "pro_forma");
    await moveTo(am, code, "Payment", "payment");
    await moveTo(am, code, "SOW", "sow");
    await refuseOnboarding(am, code, /There is no SOW yet\./);

    // 9. The SOW: a line, the file and the dates, then sent for approval.
    await am.reload();
    const sow = am.getByRole("region", { name: "SOW", exact: true });
    await sow.getByRole("button", { name: "Write SOW" }).click();
    await sow.getByRole("button", { name: "Add a line" }).click();
    const line = sow.getByRole("form", { name: "Add a SOW line" });
    await line
      .getByLabel("Service (required)")
      .selectOption({ label: SERVICE });
    await line.getByLabel("Deliverable (required)").fill("E2E203 reels");
    await line.getByLabel("How many a month").fill("12");
    await line.getByRole("button", { name: "Save line" }).click();
    await expect(sow.getByText(`${SERVICE}: E2E203 reels`)).toBeVisible();

    // A second line, added by mistake, is taken off. It is kept in the database, off the SOW.
    await sow.getByRole("button", { name: "Add a line" }).click();
    await line
      .getByLabel("Service (required)")
      .selectOption({ label: SERVICE });
    await line.getByLabel("Deliverable (required)").fill("E2E203 mistake");
    await line.getByRole("button", { name: "Save line" }).click();
    await expect(sow.getByText(`${SERVICE}: E2E203 mistake`)).toBeVisible();
    await sow.getByRole("button", { name: "Take off E2E203 mistake" }).click();
    await expect(sow.getByText(`${SERVICE}: E2E203 mistake`)).toHaveCount(0);
    await expect(sow.getByText(`${SERVICE}: E2E203 reels`)).toBeVisible();
    const linesOf = (version: number) =>
      localSql(
        `select string_agg(i.deliverable || case when i.archived_at is null then '' else ' (off)' end, ', ' order by i.deliverable)
         from public.sow_items i join public.sows s on s.id = i.sow_id
         join public.opportunities o on o.id = s.opportunity_id
         where o.code = :'code' and s.version = :'version'::int;`,
        { code, version: String(version) },
      );
    expect(linesOf(1)).toBe("E2E203 mistake (off), E2E203 reels");

    // Too early: the database names what is missing.
    await sow.getByRole("button", { name: "Send for approval" }).click();
    await expect(sow.getByRole("alert")).toContainText("the SOW file");
    await sow
      .getByRole("button", { name: "Edit file, dates and reporting" })
      .click();
    const header = sow.getByRole("form", {
      name: "SOW file, dates and reporting",
    });
    await header
      .getByLabel("SOW file (Drive)")
      .fill("https://example.com/e2e203/sow-v1");
    await header.getByLabel("Work starts").fill("2027-02-01");
    await header.getByRole("button", { name: "Save SOW" }).click();
    await expect(sow.getByText("SOW saved.")).toBeVisible();
    await am.reload();
    await sow.getByRole("button", { name: "Send for approval" }).click();
    await expect(
      sow.getByText("Waiting for approval", { exact: true }),
    ).toBeVisible();
    // The Account Manager waits; the approval is not theirs.
    await expect(sow.getByRole("button", { name: "Approve SOW" })).toHaveCount(
      0,
    );
    await refuseOnboarding(am, code, /SOW version 1 is not approved yet\./);

    // 10. The Business Head has the values open while the start date changes.
    await head.goto(`/sales/${code}`);
    const approval = head.getByRole("region", { name: "Approve this SOW" });
    await expect(approval).toContainText(PRICE.shown);
    await expect(approval).toContainText("E2E203 reels");
    await expect(approval).not.toContainText("E2E203 mistake");
    await expect(approval).toContainText("No contract yet");
    await expect(approval).toContainText("2027");
    await expectNoAxeViolations(head, "/sales/[code] SOW approval");
    localSql(
      `update public.sows set start_on = '2027-03-01'
       where opportunity_id = (select id from public.opportunities where code = :'code');`,
      { code },
    );
    await approval.getByRole("button", { name: "Approve SOW" }).click();
    await expect(approval.getByRole("alert")).toContainText(
      "This SOW changed after you opened it",
    );
    await expect(approval.locator('[data-approval="start_on"]')).toContainText(
      "Changed",
    );
    const approvedAt = () =>
      localSql(
        `select approved_by || ' ' || status from public.sows
         where opportunity_id = (select id from public.opportunities where code = :'code');`,
        { code },
      );
    expect(approvedAt()).toBe("");
    await approval.getByRole("button", { name: "Approve SOW" }).click();
    await expect.poll(approvedAt).toBe(`${BH.person} approved`);

    // 11. Approved is not signed: onboarding still waits.
    await refuseOnboarding(
      am,
      code,
      /The client has not signed SOW version 1 yet\./,
    );
    await sow.getByRole("button", { name: "Mark SOW as signed" }).click();
    const signed = sow.getByRole("form", { name: "Mark the SOW as signed" });
    await signed.getByRole("button", { name: "Save as signed" }).click();
    await expect(sow.getByRole("alert")).toContainText(
      "Add the date the client signed.",
    );
    await signed.getByLabel("Signed on (required)").fill(istToday());
    await signed
      .getByLabel("Signed by (client) (required)")
      .fill("Placeholder Signatory");
    await signed
      .getByLabel("Signed SOW file (Drive) (required)")
      .fill("https://example.com/e2e203/sow-v1-signed");
    await signed.getByRole("button", { name: "Save as signed" }).click();
    // The chip; "Signed" is also a label that is always there.
    await expect(
      sow.locator('[data-tone="ok"]').getByText("Signed", { exact: true }),
    ).toBeVisible();
    await expect(sow.getByRole("button", { name: "Add a line" })).toHaveCount(
      0,
    );
    await expect(sow.getByRole("button", { name: /^Take off/ })).toHaveCount(0);

    // 12. Signed and approved: the deal goes to onboarding and on to active, and the history has every step.
    await moveTo(am, code, "Onboarding", "onboarding");
    // The onboarding checklist (P2-T05): the records close four items, the Account Manager ticks the other six.
    localSql(
      `insert into public.brand_contacts (brand_id, name, is_primary, is_approver, receives_daily_report)
       select brand_id, 'E2E203 Contact', true, true, true from public.opportunities where code = :'code';
       insert into public.brand_links (brand_id, kind, url)
       select brand_id, 'drive_folder', 'https://drive.example/e2e203' from public.opportunities where code = :'code';
       update public.platform_access set status = 'connected'
       where brand_id = (select brand_id from public.opportunities where code = :'code');`,
      { code },
    );
    await am.reload();
    for (const name of [
      "Commercials",
      "Goals",
      "Timeline",
      "Reporting cadence",
      "Kickoff",
      "Final review",
    ]) {
      await am.getByRole("button", { name: `Mark as done: ${name}` }).click();
      await expect(
        am.getByRole("button", { name: `Mark as done: ${name}` }),
      ).toHaveCount(0);
    }
    await moveTo(am, code, "Active", "active");
    expect(
      localSql(
        `select string_agg(h.to_stage::text, ',' order by h.changed_at)
         from public.opportunity_stage_history h join public.opportunities o on o.id = h.opportunity_id
         where o.code = :'code';`,
        { code },
      ),
    ).toBe(
      "lead,contacted,c1,c2,growth_plan,proposal,pro_forma,payment,sow,onboarding,active",
    );
    await expectNoAxeViolations(am, "/sales/[code] active");

    // 13. The next SOW version starts from the lines still on the SOW: the one taken off does not come back.
    await sow.getByRole("button", { name: "New SOW version" }).click();
    await expect(sow.getByText(/^Version 1 is signed\./)).toBeVisible();
    await sow.getByRole("button", { name: "Yes, start a new version" }).click();
    await expect(
      sow.getByRole("heading", { name: "Version 2", exact: true }),
    ).toBeVisible();
    await expect.poll(() => linesOf(2)).toBe("E2E203 reels");
    await am.reload();
    await expect(sow.getByText(`${SERVICE}: E2E203 reels`)).toHaveCount(2);
    await expect(sow.getByText(`${SERVICE}: E2E203 mistake`)).toHaveCount(0);

    // Withdrawn, version 2 is kept, and version 1 counts again.
    await sow.getByRole("button", { name: "Withdraw this version" }).click();
    await sow.getByRole("button", { name: "Yes, withdraw version 2" }).click();
    await expect(sow.getByText("Withdrawn", { exact: true })).toBeVisible();
    await expect(
      sow.getByRole("button", { name: "New SOW version" }),
    ).toBeVisible();

    for (const page of [am, head, exec]) await page.context().close();
  });
});
