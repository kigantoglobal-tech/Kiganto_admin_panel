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

// F7 "Working a brand" (P2-T01, docs/02 F7), against local Supabase in CI:
// the brand list and page, health with a required reason, contacts, members
// with history, links, and a History tab with every kind of event. An
// internal brand says "Internal" and has no Billing tab.
//
// Settings (names only), as f-brand-work.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Fixtures of this file (ids e2e31000-...): an Account Manager, an employee,
// an Operations Head and somebody of Tech (both have left once the file is
// done), a client brand and an internal brand, so seeded rows other files use
// are left alone. Identity ids start with "e2e31-".
//
// Ids, slugs, emails and titles must stay this file's own ("e2e31", and no
// other spec's prefix): the rows below are deleted by those ids. A shared id
// once left f27-new-person.spec.ts with this file's Account Manager as its
// joiner. Nothing here writes to, or deletes, a row another file uses.
//
// Cleanup (afterAll, local database only): everything the fixtures hang on
// the two brands, the test accounts and the links. Rows named in the
// append-only audit_log (people, brands) stay, unlinked (as
// f-brand-work.spec.ts, G-02, G-17).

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

const AM = {
  person: "e2e31000-0000-4000-8000-000000000001",
  email: "e2e31.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E31 Brands AM",
};
const WORKER = {
  person: "e2e31000-0000-4000-8000-000000000002",
  email: "e2e31.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  name: "E2E31 Brands Worker",
};
const OPS = {
  person: "e2e31000-0000-4000-8000-000000000003",
  email: "e2e31.ops@kigantoglobal.test",
  role: "operations_head",
  department: "management",
  name: "E2E31 Brands Operations",
};
/** Of a unit the client buys nothing from; never signs in. */
const TECH = {
  person: "e2e31000-0000-4000-8000-000000000004",
  email: "e2e31.tech@kigantoglobal.test",
  role: "employee",
  department: "tech",
  name: "E2E31 Brands Tech",
};
const CLIENT = {
  id: "e2e31000-0000-4000-8000-0000000000b1",
  slug: "e2e31-client",
  name: "E2E31 Brands Client",
};
const INTERNAL = {
  id: "e2e31000-0000-4000-8000-0000000000b2",
  slug: "e2e31-internal",
  name: "E2E31 Brands Internal",
};
const IDS = {
  am: AM.person,
  worker: WORKER.person,
  client: CLIENT.id,
  internal: INTERNAL.id,
};
const CONTRACT = "e2e31000-0000-4000-8000-0000000000d1";
const OPP = "e2e31000-0000-4000-8000-0000000000c1";

function removeData() {
  localSql(
    `delete from public.service_pitches where brand_id = :'client'::uuid;
     delete from public.contract_services where contract_id = :'contract'::uuid;
     delete from public.contracts where id = :'contract'::uuid;
     delete from public.notifications where recipient_id in ('${OPS.person}', '${TECH.person}') or actor_id in ('${OPS.person}', '${TECH.person}');
     delete from public.person_setup_steps where person_id in ('${OPS.person}', '${TECH.person}');
     delete from public.employee_onboarding_items where person_id in ('${OPS.person}', '${TECH.person}');
     update public.people set employment_status = 'exited', exit_on = current_date - 1 where id in ('${OPS.person}', '${TECH.person}');
     delete from public.notifications where recipient_id in (:'am'::uuid, :'worker'::uuid) or actor_id in (:'am'::uuid, :'worker'::uuid)
        or record_id in (:'am'::uuid, :'worker'::uuid, :'client'::uuid, :'internal'::uuid, :'opp'::uuid)
        or record_id in (select id from public.decisions where brand_id = :'client'::uuid);
     delete from public.person_setup_steps where person_id in (:'am'::uuid, :'worker'::uuid);
     delete from public.employee_onboarding_items where person_id in (:'am'::uuid, :'worker'::uuid);
     delete from public.alert_events where alert_id in (select id from public.alerts where brand_id in (:'client'::uuid, :'internal'::uuid));
     delete from public.notifications where alert_id in (select id from public.alerts where brand_id in (:'client'::uuid, :'internal'::uuid));
     delete from public.alerts where brand_id in (:'client'::uuid, :'internal'::uuid);
     delete from public.decisions where brand_id = :'client'::uuid;
     delete from public.sows where brand_id = :'client'::uuid;
     delete from public.opportunity_stage_history where opportunity_id = :'opp'::uuid;
     delete from public.opportunities where id = :'opp'::uuid;
     delete from public.notifications where thread_id in (select id from public.threads where brand_id = :'client'::uuid);
     delete from public.thread_messages where thread_id in (select id from public.threads where brand_id = :'client'::uuid);
     delete from public.thread_participants where thread_id in (select id from public.threads where brand_id = :'client'::uuid);
     delete from public.threads where brand_id = :'client'::uuid;
     delete from public.calls where brand_id = :'client'::uuid;
     delete from public.brand_contacts where brand_id = :'client'::uuid;
     delete from public.brand_links where brand_id = :'client'::uuid;
     delete from public.brand_members where brand_id in (:'client'::uuid, :'internal'::uuid);
     update public.brands set health = null, health_reason = null where id = :'client'::uuid;`,
    { ...IDS, opp: OPP, contract: CONTRACT },
  );
}

function unlink(who: typeof AM) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e31-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
}

function addFixtures() {
  for (const who of [AM, WORKER, OPS, TECH])
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
       select :'person', :'email', :'name', :'name', :'role'::public.app_role, d.unit_id, d.id, 'active'
       from public.departments d where d.code = :'department'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      who,
    );
  localSql(
    `insert into public.brands (id, slug, name, kind, status, account_manager_id, health)
     values (:'client'::uuid, 'e2e31-client', 'E2E31 Brands Client', 'client', 'active', :'am'::uuid, null),
            (:'internal'::uuid, 'e2e31-internal', 'E2E31 Brands Internal', 'internal', 'active', :'am'::uuid, 'green')
     on conflict (id) do update set status = 'active', account_manager_id = excluded.account_manager_id,
                                    health = excluded.health, health_reason = null, health_updated_at = null;
     insert into public.brand_members (brand_id, person_id, role_on_brand, department_id, from_date, to_date)
     select :'client'::uuid, p.id, 'executor'::public.member_role, p.department_id, current_date - 60, current_date - 30
     from public.people p where p.id = :'worker'::uuid
     union all
     select :'client'::uuid, p.id, 'executor'::public.member_role, p.department_id, current_date - 10, null
     from public.people p where p.id = :'worker'::uuid;
     insert into public.decisions (title, owner_id, decider_id, brand_id, status, required_by)
     select 'E2E31 pause the campaign', :'am'::uuid, p.id, :'client'::uuid, 'open', current_date + 5
     from public.people p where p.role = 'business_head' order by p.created_at limit 1;
     insert into public.opportunities (id, code, company_name, source, owner_id, stage, brand_id, account_manager_id)
     values (:'opp'::uuid, 'OPP-E2E31', 'E2E31 Brands Client', 'referral', :'am'::uuid, 'proposal', :'client'::uuid, :'am'::uuid);
     insert into public.opportunity_stage_history (opportunity_id, from_stage, to_stage, changed_by)
     values (:'opp'::uuid, 'growth_plan', 'proposal', :'am'::uuid);
     insert into public.sows (brand_id, version, status, written_by)
     values (:'client'::uuid, 1, 'draft', :'am'::uuid);`,
    { ...IDS, opp: OPP },
  );
}

async function signIn(
  browser: Browser,
  request: APIRequestContext,
  who: typeof AM,
) {
  const signUp = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: who.email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  if (!signUp.ok())
    expect(((await signUp.json()) as { error_code?: string }).error_code).toBe(
      "user_already_exists",
    );
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    bypassCSP: true,
  });
  const page = await context.newPage();
  await page.goto("/login/test?next=%2Fbrands");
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
     values ('e2e31-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e31-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  return { context, page };
}

const header = (page: Page) => page.getByRole("main").locator("header").first();
const tabs = (page: Page) =>
  page.getByRole("navigation", { name: "Brand pages" });
/** The table with End and Add a person is folded in under the team. */
const openTeam = (page: Page) =>
  page.locator("#brand-members").getByText("Change the team").click();

test.describe("F7: working a brand", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  let am: Awaited<ReturnType<typeof signIn>>;
  let worker: Awaited<ReturnType<typeof signIn>>;
  let ops: Awaited<ReturnType<typeof signIn>>;

  test.beforeAll(async ({ browser, request }) => {
    test.setTimeout(150_000);
    removeData();
    for (const who of [AM, WORKER, OPS]) unlink(who);
    addFixtures();
    am = await signIn(browser, request, AM);
    worker = await signIn(browser, request, WORKER);
    ops = await signIn(browser, request, OPS);
  });

  test.afterAll(async () => {
    await am?.context.close();
    await worker?.context.close();
    await ops?.context.close();
    removeData();
    for (const who of [AM, WORKER, OPS]) unlink(who);
  });

  test("the list shows the Account Manager's brands, with Internal and not reviewed", async () => {
    const { page } = am;
    await page.goto("/brands");
    const client = page.locator(`[data-brand-row="${CLIENT.slug}"]`);
    await expect(client).toContainText("not reviewed", { ignoreCase: true });
    await expect(client).not.toContainText("Internal");
    await expect(
      page
        .locator(`[data-brand-row="${INTERNAL.slug}"]`)
        .locator("[data-brand-internal]"),
    ).toHaveText("Internal");
    await expect(page.locator('[data-brand-row="demo-foods"]')).toHaveCount(0);
    await client.getByRole("link", { name: CLIENT.name }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: CLIENT.name }),
    ).toBeVisible();
  });

  test("the Account Manager pitches from the matrix and answers in the log; an employee sees neither", async () => {
    const { page } = am;
    await page.goto("/brands");
    const row = page.locator(`[data-matrix="${CLIENT.slug}"]`);
    // Only the client brand: an internal one buys nothing.
    await expect(page.locator(`[data-matrix="${INTERNAL.slug}"]`)).toHaveCount(
      0,
    );
    const cell = row.locator('[data-column="seo"]');
    await cell
      .getByRole("button", { name: `Pitch: SEO to ${CLIENT.name}` })
      .click();
    await expect(cell).toContainText("Waiting");
    await expect(cell.getByRole("button")).toHaveCount(0);
    const log = page.getByRole("region", { name: "Pitch log", exact: true });
    await log
      .getByRole("button", { name: `Declined: SEO to ${CLIENT.name}` })
      .click();
    await expect(log.locator('[data-said="brands-pitches"]')).toHaveText(
      `SEO to ${CLIENT.name}: declined.`,
    );
    await expect(cell).toContainText("Declined");
    await expect(
      cell.getByRole("button", { name: /^Pitch again/ }),
    ).toBeVisible();
    expect(
      localSql(
        `select string_agg(outcome::text || ' ' || (pitched_by = :'am'::uuid) || ' ' || (outcome_by = :'am'::uuid), ',')
         from public.service_pitches where brand_id = :'client'::uuid;`,
        { client: IDS.client, am: IDS.am },
      ),
    ).toBe("declined true true");

    await worker.page.goto("/brands");
    await expect(
      worker.page.locator(`[data-brand-row="${CLIENT.slug}"]`),
    ).toBeVisible();
    for (const name of ["Cross-sell matrix", "Pitch log", "Billing rules"])
      await expect(
        worker.page.getByRole("heading", { name, exact: true }),
      ).toHaveCount(0);
    await expect(
      worker.page.getByRole("form", { name: "Request access to a brand" }),
    ).toBeVisible();
  });

  test("red needs a reason, and then raises brand_health_red", async () => {
    const { page } = am;
    await page.goto(`/brands/${CLIENT.slug}`);
    await page.getByText("Review health", { exact: true }).click();
    const form = page.getByRole("form", { name: "Review the brand's health" });
    await form.getByRole("radio", { name: "Red" }).check();
    const reason = form.getByLabel("Reason");
    await expect(reason).toHaveAttribute("required", "");
    // Blanks pass the browser's own check, not ours.
    await reason.fill("   ");
    await form.getByRole("button", { name: "Save review" }).click();
    await expect(form).toContainText("Say why the brand is amber or red.");
    await reason.fill("E2E31 client is unhappy");
    await form.getByRole("button", { name: "Save review" }).click();
    await expect(form.getByRole("status")).toHaveText("Saved.");
    await expect(header(page)).toContainText("Red");
    await expect(header(page)).not.toContainText(/not reviewed/i);

    // What the engine's 15-minute run would raise, for this brand only: a full
    // run would also raise alerts on brands other files use.
    localSql(
      `insert into public.alerts (rule_code, dedupe_key, record_type, record_id, owner_id, severity, title, detail,
                                  link_path, link_query, brand_id, department_id)
       select 'brand_health_red', h.dedupe_key, h.record_type, h.record_id, h.owner_id, h.severity, h.title, h.detail,
              h.link_path, h.link_query, h.brand_id, h.department_id
       from alerts.rule_brand_health_red(now()) h
       where h.brand_id = :'client'::uuid
         and not exists (select 1 from public.alerts a where a.dedupe_key = h.dedupe_key
                           and a.state in ('open', 'acknowledged', 'snoozed'));`,
      { client: IDS.client },
    );
    await page.reload();
    const alerts = page.getByRole("region", { name: "Alerts on this brand" });
    await expect(alerts).toContainText(`Brand turned red: ${CLIENT.name}`);
    await expect(alerts).not.toContainText("E2E31 client is unhappy");
  });

  test("an account review is recorded on the brand, and how often one is due is set there", async () => {
    const { page } = am;
    await page.goto(`/brands/${CLIENT.slug}`);
    const panel = page.getByRole("region", { name: "Account reviews" });
    await expect(panel).toContainText("No account review recorded yet.");
    await panel
      .getByRole("button", { name: "Record an account review" })
      .click();
    const form = panel.getByRole("form", { name: "Record an account review" });
    const at = new Date(Date.now() - 60 * 60_000 + 330 * 60_000)
      .toISOString()
      .slice(0, 16);
    await form.getByLabel("Held at (IST) (required)").fill(at);
    await form.getByRole("button", { name: "Save review" }).click();
    await expect(panel.getByRole("alert")).toContainText(
      "Add what was said in the review.",
    );
    await expect(form.getByLabel("Held at (IST) (required)")).toHaveValue(at);
    await form.getByLabel("Summary").fill("E2E31 spend goes up in spring");
    await form.getByLabel("Next step").fill("E2E31 send the new plan");
    await form.getByRole("button", { name: "Save review" }).click();
    await expect(panel.getByText("Account review recorded.")).toBeVisible();
    await expect(
      panel.getByRole("list", { name: "Account reviews" }),
    ).toContainText("E2E31 spend goes up in spring");
    const next = (months: number) =>
      localSql(
        `select next_review_on = ((now() - interval '1 hour') at time zone 'Asia/Kolkata' + make_interval(months => :'months'::int))::date
         from public.brands where id = :'client'::uuid;`,
        { client: IDS.client, months: String(months) },
      );
    expect(next(3)).toBe("t");

    // The review moved the brand's next one, so its form is filled anew.
    await page.reload();
    await page.getByText("Edit the brand", { exact: true }).click();
    const edit = page.getByRole("form", { name: "Edit the brand" });
    await edit.getByLabel("Months between account reviews").fill("6");
    await edit.getByRole("button", { name: "Save brand" }).click();
    await expect(edit.getByRole("status")).toHaveText("Saved.");
    expect(next(6)).toBe("t");
    await expect(panel).toContainText("One is due every 6 months");
  });

  test("contacts and links are added in place", async () => {
    const { page } = am;
    await page.goto(`/brands/${CLIENT.slug}`);
    await page.getByText("Add a contact", { exact: true }).click();
    const contact = page.getByRole("form", { name: "Add a contact" });
    await contact.getByLabel("Name").fill("E2E31 Contact");
    await contact.getByLabel("Email (optional)").fill("contact@e2e31.example");
    await contact.getByLabel("Agreed to WhatsApp messages").check();
    await contact.getByRole("button", { name: "Add contact" }).click();
    const list = page.getByRole("list", { name: "Client contacts" });
    await expect(list).toContainText("E2E31 Contact");
    await expect(list).toContainText("contact@e2e31.example");
    await expect(list).toContainText("WhatsApp agreed");

    // The tab of before is a part of Quick access; its address still opens it.
    await page.goto(`/brands/${CLIENT.slug}?tab=links`);
    await page.getByText("Add a link", { exact: true }).click();
    const link = page.getByRole("form", { name: "Add a link" });
    await link.getByLabel("Name (optional)").fill("E2E31 creatives");
    await link.getByLabel("Address").fill("https://me:pw@drive.example/x");
    await link.getByRole("button", { name: "Add link" }).click();
    await expect(link).toContainText("Use a full https address");
    await link.getByLabel("Address").fill("https://drive.example/e2e31");
    await link.getByRole("button", { name: "Add link" }).click();
    const chips = page.getByRole("list", { name: `Links of ${CLIENT.name}` });
    await expect(
      chips.getByRole("link", { name: /E2E31 creatives/ }),
    ).toHaveAttribute("href", "https://drive.example/e2e31");
  });

  test("Quick access saves the links of several platforms at once", async () => {
    const { page } = am;
    await page.goto(`/brands/${CLIENT.slug}`);
    await page.getByRole("link", { name: "Edit links", exact: true }).click();
    const form = page.getByRole("form", { name: "Edit links", exact: true });
    await form.getByLabel("Instagram").fill("http://instagram.example/e2e31");
    await form.getByLabel("Website").fill("https://www.example.com/e2e31");
    await form.getByRole("button", { name: "Save links" }).click();
    await expect(form).toContainText("Use a full https address");
    await expect(form.getByLabel("Website")).toHaveValue(
      "https://www.example.com/e2e31",
    );
    await form.getByLabel("Instagram").fill("https://instagram.example/e2e31");
    await form.getByRole("button", { name: "Save links" }).click();
    await expect(form.getByRole("status")).toHaveText("Saved.");
    const chips = page.getByRole("list", { name: `Links of ${CLIENT.name}` });
    await expect(
      chips.getByRole("link", { name: /^Instagram/ }),
    ).toHaveAttribute("href", "https://instagram.example/e2e31");
    // Again, without loading the page: only the changed one is written.
    await form.getByLabel("Instagram").fill("https://instagram.example/two");
    await form.getByRole("button", { name: "Save links" }).click();
    await expect(
      chips.getByRole("link", { name: /^Instagram/ }),
    ).toHaveAttribute("href", "https://instagram.example/two");
    expect(
      localSql(
        `select count(*) from public.brand_links where brand_id = :'client'::uuid and kind in ('instagram', 'website');`,
        { client: IDS.client },
      ),
    ).toBe("2");
  });

  test("members keep their history when someone leaves", async () => {
    const { page } = am;
    await page.goto(`/brands/${CLIENT.slug}`);
    const members = page.locator("#brand-members");
    await expect(members.locator('[data-member="past"]')).toHaveCount(1);
    await expect(members.locator('[data-member="current"]')).toHaveCount(1);
    await openTeam(page);
    await members.getByText(`End ${WORKER.name}`, { exact: true }).click();
    const form = members.getByRole("form", {
      name: `End ${WORKER.name}'s time on the brand`,
    });
    await form
      .getByLabel("Last day", { exact: true })
      .fill(localSql(`select work.local_date(now()) - 1;`, {}));
    await form.getByRole("button", { name: "End", exact: true }).click();
    await expect(members.locator('[data-member="past"]')).toHaveCount(2);
    // A wrong last day is corrected in place. (The latest one is listed first;
    // the reload closes the form that was just used.)
    await page.reload();
    await openTeam(page);
    const latest = members.locator('[data-member="past"]').first();
    await latest
      .getByText(`Correct ${WORKER.name}'s last day`, { exact: true })
      .click();
    await latest
      .getByLabel("Last day", { exact: true })
      .fill(localSql(`select work.local_date(now()) - 2;`, {}));
    await latest.getByRole("button", { name: "Save last day" }).click();
    await expect
      .poll(() =>
        localSql(
          `select count(*) from public.brand_members
           where brand_id = :'client'::uuid and to_date = work.local_date(now()) - 2;`,
          { client: IDS.client },
        ),
      )
      .toBe("1");
    // Back on, for the employee's own view below.
    await members.getByText("Add a person", { exact: true }).click();
    const add = members.getByRole("form", {
      name: "Add a person to the brand",
    });
    await add.getByLabel("Person").selectOption({ label: WORKER.name });
    await add.getByRole("button", { name: "Add to the brand" }).click();
    await expect(members.locator('[data-member="current"]')).toHaveCount(1);
  });

  test("the History tab lists every event type", async () => {
    // A remark on the brand, as the thread window writes it.
    localSql(
      `insert into public.threads (type, record_type, record_id, record_label, page_key, brand_id, created_by)
       values ('question', 'brand', :'client'::uuid, 'E2E31 Brands Client', 'brands',
               :'client'::uuid, :'am'::uuid);`,
      { client: IDS.client, am: IDS.am },
    );
    const { page } = am;
    await page.goto(`/brands/${CLIENT.slug}`);
    await tabs(page).getByRole("link", { name: "History" }).click();
    await expect(page).toHaveURL((url) => url.search === "?tab=history");
    const list = page.getByRole("list", { name: "History, newest first" });
    await expect(list).toBeVisible();
    for (const kind of [
      "remark",
      "decision",
      "stage",
      "sow",
      "member",
      "alert",
    ])
      await expect(
        list.locator(`[data-history="${kind}"]`).first(),
        kind,
      ).toBeVisible();
    await expect(list).toContainText("E2E31 pause the campaign");
    await expect(list).toContainText("SOW version 1 written");
  });

  test("an internal brand says Internal and has no Billing tab", async () => {
    const { page } = am;
    await page.goto(`/brands/${INTERNAL.slug}?tab=billing`);
    await expect(header(page).locator("[data-brand-internal]")).toBeVisible();
    await expect(header(page).locator("[data-brand-contract]")).toHaveCount(0);
    await expect(
      tabs(page).getByRole("link", { name: "Overview" }),
    ).toHaveAttribute("aria-current", "page");
    await tabs(page).getByRole("link", { name: "Services and scope" }).click();
    const parts = page.getByRole("navigation", {
      name: "Parts of Services and scope",
    });
    await expect(parts.getByRole("link", { name: "Work" })).toBeVisible();
    await expect(parts.getByRole("link", { name: "Billing" })).toHaveCount(0);
  });

  test("an executor on the brand reads it and changes nothing", async () => {
    const { page } = worker;
    await page.goto(`/brands/${CLIENT.slug}`);
    await expect(
      page.getByRole("heading", { level: 1, name: CLIENT.name }),
    ).toBeVisible();
    for (const words of ["Review health", "Add a contact", "Add a person"])
      await expect(page.getByText(words, { exact: true })).toHaveCount(0);
    await expect(page.locator("[data-brand-contract]")).toHaveCount(0);
    // docs/04 §6: people who work on the brand see the client's contact details.
    const contacts = page.locator("#brand-contacts");
    await expect(contacts).toContainText("contact@e2e31.example");
    await expect(contacts).not.toContainText("Not shown to you");

    // An observer does not, and is told so (G-10).
    localSql(
      `update public.brand_members set role_on_brand = 'observer'
       where brand_id = :'client'::uuid and person_id = :'worker'::uuid and to_date is null;`,
      { client: IDS.client, worker: IDS.worker },
    );
    await page.reload();
    await expect(contacts).toContainText("E2E31 Contact");
    await expect(contacts).toContainText("Not shown to you");
    await expect(page.getByRole("main")).not.toContainText(
      "contact@e2e31.example",
    );

    await page.goto(`/brands/${INTERNAL.slug}`);
    await expect(
      page.getByRole("heading", {
        name: "You do not have access to this brand",
      }),
    ).toBeVisible();
  });

  test("the Operations Head puts people on the brand, by role, and changes nothing else", async () => {
    // A service of the Agency, a unit nobody made them the head of.
    localSql(
      `insert into public.contracts (id, brand_id, pricing_model, status, start_on)
       values (:'contract'::uuid, :'client'::uuid, 'retainer', 'draft', current_date - 30);
       insert into public.contract_services (contract_id, service_id, start_on)
       select :'contract'::uuid, s.id, current_date - 30 from public.services s where s.code = 'social_media';`,
      { contract: CONTRACT, client: IDS.client },
    );
    const { page } = ops;
    await page.goto(`/brands/${CLIENT.slug}`);
    await expect(
      page.getByRole("heading", { level: 1, name: CLIENT.name }),
    ).toBeVisible();
    for (const words of ["Edit the brand", "Review health", "Add a contact"])
      await expect(page.getByText(words, { exact: true })).toHaveCount(0);

    const members = page.locator("#brand-members");
    await openTeam(page);
    await members.getByText(`End ${WORKER.name}`, { exact: true }).click();
    await members
      .getByRole("form", { name: `End ${WORKER.name}'s time on the brand` })
      .getByRole("button", { name: "End", exact: true })
      .click();
    await expect(
      members.getByText(`End ${WORKER.name}`, { exact: true }),
    ).toHaveCount(0);

    await page.reload();
    await openTeam(page);
    await members.getByText("Add a person", { exact: true }).click();
    const add = members.getByRole("form", {
      name: "Add a person to the brand",
    });
    const names = await add
      .getByLabel("Person", { exact: true })
      .locator("option")
      .allTextContents();
    expect(names).toContain(WORKER.name);
    // Nobody the database would refuse: another unit, or themselves.
    for (const name of [TECH.name, OPS.name, AM.name])
      expect(names).not.toContain(name);
    await add
      .getByLabel("Person", { exact: true })
      .selectOption({ label: WORKER.name });
    await add.getByRole("button", { name: "Add to the brand" }).click();
    await expect(
      members.getByText(`End ${WORKER.name}`, { exact: true }),
    ).toHaveCount(1);
    expect(
      localSql(
        `select count(*) from public.brand_members
         where brand_id = :'client'::uuid and person_id = :'worker'::uuid and to_date is null and created_by = :'ops'::uuid;`,
        { client: IDS.client, worker: IDS.worker, ops: OPS.person },
      ),
    ).toBe("1");
  });

  test("the list and every tab pass axe, at desktop and 375 px", async () => {
    test.setTimeout(180_000);
    const { page } = am;
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      for (const path of [
        "/brands",
        ...[
          "overview",
          "scope",
          "work",
          "billing",
          "competitors",
          "budget",
          "links",
          "history",
        ].map((tab) => `/brands/${CLIENT.slug}?tab=${tab}`),
      ]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        await expectNoAxeViolations(page, `${path} at ${viewport.width} px`);
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth -
              document.documentElement.clientWidth,
          ),
          `${path} does not scroll sideways at ${viewport.width} px`,
        ).toBeLessThanOrEqual(0);
      }
    }
  });
});
