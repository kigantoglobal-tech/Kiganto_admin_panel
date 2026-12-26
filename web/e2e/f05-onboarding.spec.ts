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

// F5 onboarding (P2-T05): a deal with a signed SOW moves to onboarding on
// /sales/[code]; its brand, its people, the platforms and the 10 items are
// there; access is asked for and confirmed; active waits for every item.
//
// Settings (names only), as f03-sales.spec.ts. The road to a signed SOW is
// f03's: here the owner of the database puts the deal in the SOW stage.
//
// People: two fixtures (ids e2e35000-..., identity ids "e2e35-"): the Account
// Manager, who runs it, and the lead's Sales executive, who may not open the
// brand. The social media Team Lead is the seeded one; performance ads has no
// lead in the seed, which is what "missing, not guessed" needs.
//
// Cleanup (afterAll, local database only): only what carries E2E35.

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
  person: "e2e35000-0000-4000-8000-000000000001",
  email: "e2e35.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E35 Account Fixture",
  display: "E2E35 Account",
};
const EXEC = {
  person: "e2e35000-0000-4000-8000-000000000002",
  email: "e2e35.exec@kigantoglobal.test",
  role: "sales_exec",
  department: "sales",
  name: "E2E35 Executive Fixture",
  display: "E2E35 Executive",
};
type Person = typeof AM;
const EVERYONE: Person[] = [AM, EXEC];

const DEAL = "e2e35000-0000-4000-8000-0000000000d1";
const SECOND = "e2e35000-0000-4000-8000-0000000000d2";
const COMPANY = "E2E35 Placeholder Papads";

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
     values ('e2e35-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e35-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e35-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.person_setup_steps where person_id = :'person';
     delete from public.employee_onboarding_items where person_id = :'person';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';`,
    { person: who.person, email: who.email },
  );
}

function removeData() {
  localSql(
    `create temp table e2e35_deals as select id from public.opportunities where company_name like 'E2E35 %';
     create temp table e2e35_brands as select id from public.brands where opportunity_id in (select id from e2e35_deals);
     delete from public.notifications where recipient_id in (:'a', :'b')
        or record_id in (select id from e2e35_deals) or record_id in (select id from e2e35_brands);
     delete from public.onboarding_items where opportunity_id in (select id from e2e35_deals);
     delete from public.platform_access where brand_id in (select id from e2e35_brands);
     delete from public.brand_members where brand_id in (select id from e2e35_brands);
     delete from public.brand_contacts where brand_id in (select id from e2e35_brands);
     delete from public.brand_links where brand_id in (select id from e2e35_brands);
     delete from private.deal_amounts where opportunity_id in (select id from e2e35_deals);
     delete from public.monthly_deliverables where sow_item_id in (select i.id from public.sow_items i join public.sows s on s.id = i.sow_id where s.opportunity_id in (select id from e2e35_deals));
     delete from public.sow_items where sow_id in (select id from public.sows where opportunity_id in (select id from e2e35_deals));
     delete from public.sows where opportunity_id in (select id from e2e35_deals);
     delete from public.proposals where opportunity_id in (select id from e2e35_deals);
     delete from public.growth_plans where opportunity_id in (select id from e2e35_deals);
     delete from public.calls where opportunity_id in (select id from e2e35_deals);
     delete from public.opportunity_stage_history where opportunity_id in (select id from e2e35_deals);
     update public.opportunities set brand_id = null where id in (select id from e2e35_deals);
     delete from public.brands where id in (select id from e2e35_brands);
     delete from public.opportunities where id in (select id from e2e35_deals);`,
    { a: AM.person, b: EXEC.person },
  );
}

/** A deal in the SOW stage with all that the stages before ask for, and a signed SOW for two departments. */
function addDeal(id: string, company: string): string {
  localSql(
    `insert into public.opportunities (id, company_name, source, owner_id, account_manager_id, stage, services_interested)
     values (:'id', :'company', 'referral', :'exec', :'am', 'sow', '{social_media,performance_marketing}');
     insert into public.calls (opportunity_id, kind, scheduled_at, held_at, status, owner_id, notes)
     select :'id', k, now() - interval '1 day', now() - interval '1 day', 'completed', :'am',
            (select jsonb_object_agg(f.key, 'E2E35 answer') from public.sales_call_form(k) f)
     from unnest('{c1,c2}'::public.call_kind[]) k;
     insert into public.growth_plans (opportunity_id, status, presented_on) values (:'id', 'presented', current_date - 3);
     insert into public.proposals (opportunity_id, status, value, monthly_value, term_months, sent_at)
     values (:'id', 'sent', 120000000, 10000000, 12, now());
     insert into public.sows (opportunity_id, status, proposal_id, file_url, start_on)
     select :'id', 'draft', p.id, 'https://example.com/e2e35/sow', '2027-02-01' from public.proposals p where p.opportunity_id = :'id';
     insert into public.sow_items (sow_id, service_id, deliverable)
     select s.id, v.id, 'E2E35 ' || v.code from public.sows s, public.services v
     where s.opportunity_id = :'id' and v.code in ('social_media', 'performance_marketing');
     update public.sows set status = 'signed', approved_at = now(), signed_on = current_date - 1,
            signed_file_url = 'https://example.com/e2e35/signed', client_signatory = 'Placeholder Signatory'
     where opportunity_id = :'id';`,
    { id, company, exec: EXEC.person, am: AM.person },
  );
  return localSql(`select code from public.opportunities where id = :'id';`, {
    id,
  });
}

async function signedIn(
  browser: Browser,
  request: APIRequestContext,
  who: Person,
) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Fsales");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  return page;
}

const onboarding = (page: Page) =>
  page.getByRole("region", { name: "Onboarding", exact: true });
const item = (page: Page, code: string) =>
  page.locator(`[data-checklist-item="${code}"]`);
const platform = (page: Page, code: string) =>
  page.locator(`[data-platform="${code}"]`);
const stageOf = (id: string) =>
  localSql(`select stage from public.opportunities where id = :'id';`, { id });

async function move(page: Page, to: string) {
  await page.reload();
  const mover = page.getByRole("form", { name: "Move this deal" });
  await mover.getByLabel("Move to").selectOption(to);
  await mover.getByRole("button", { name: "Move deal" }).click();
  return mover;
}

test.describe("F5 onboarding", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
    for (const who of EVERYONE) addFixture(who);
  });
  test.afterAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
  });

  test("a signed deal becomes a brand with a checklist, and active waits for every item", async ({
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    const code = addDeal(DEAL, COMPANY);
    const page = await signedIn(browser, request, AM);

    // 1. Before: what will happen, and the way to use a brand that exists.
    await page.goto(`/sales/${code}`);
    await expect(
      onboarding(page).getByText(`A new brand is made then, named ${COMPANY}.`),
    ).toBeVisible();
    await expect(
      onboarding(page).getByRole("button", { name: "Link a brand" }),
    ).toBeVisible();

    // 2. The move makes the brand, its people and the ten items, once.
    await move(page, "onboarding");
    await expect.poll(() => stageOf(DEAL)).toBe("onboarding");
    await page.reload();
    await expect(
      onboarding(page).getByRole("link", { name: COMPANY, exact: true }),
    ).toHaveAttribute("href", "/brands/e2e35-placeholder-papads");
    await expect(page.locator("[data-checklist-item]")).toHaveCount(10);
    await expect(item(page, "signed_scope")).toContainText(
      "Complete in the records",
    );
    await expect(item(page, "commercials")).toContainText(
      "No contract recorded",
    );
    await expect(
      onboarding(page).getByRole("list", { name: "Team Leads on this brand" }),
    ).toContainText("Social media:");
    await expect(item(page, "owners_assigned")).toContainText(
      "Still missing: a Team Lead for Performance ads.",
    );
    expect(
      localSql(
        `select count(*) || ' ' || (select count(*) from public.onboarding_items i where i.opportunity_id = :'id')
         from public.brands where opportunity_id = :'id';`,
        { id: DEAL },
      ),
    ).toBe("1 10");

    // 3. Active is refused, in words, and leads to the checklist.
    const mover = await move(page, "active");
    await expect(mover.getByRole("alert")).toContainText(
      "Finish the onboarding checklist first. Still open:",
    );
    await expect(
      mover.getByRole("alert").getByRole("link", { name: "Go to onboarding" }),
    ).toHaveAttribute("href", "#onboarding");
    expect(stageOf(DEAL)).toBe("onboarding");

    // 4. Every form open: axe, and no sideways scrolling at 375 px.
    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      await page.reload();
      for (const name of [
        "Update Goals",
        "Update Kickoff",
        "Update Google Ads",
        "Add a platform",
      ])
        await onboarding(page).getByRole("button", { name }).click();
      await page.waitForLoadState("networkidle");
      await expectNoAxeViolations(
        page,
        `/sales/[code] onboarding at ${viewport.width} px`,
      );
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        `scrolls sideways at ${viewport.width} px`,
      ).toBeLessThanOrEqual(0);
      await expect(page.locator('input[type="password"]')).toHaveCount(0);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.reload();

    // 5. Not applicable needs a reason, and what was chosen stays.
    await item(page, "owners_assigned")
      .getByRole("button", { name: "Update Owners assigned" })
      .click();
    const owners = page.getByRole("form", { name: "Update Owners assigned" });
    await owners
      .getByLabel("Status", { exact: true })
      .selectOption("not_applicable");
    await owners.getByRole("button", { name: "Save item" }).click();
    await expect(
      owners.getByText("Say why this item is not applicable."),
    ).toBeVisible();
    await expect(owners.getByLabel("Status", { exact: true })).toHaveValue(
      "not_applicable",
    );
    await owners
      .getByLabel("Why not applicable")
      .fill("E2E35 the head runs performance ads");
    await owners.getByRole("button", { name: "Save item" }).click();
    await expect(owners.getByText("Saved.")).toBeVisible();
    await expect(item(page, "owners_assigned")).toContainText(
      "Set by E2E35 Account",
    );

    // 6. Platform access: asked, then confirmed; not needed says why.
    const setAccess = async (
      platformCode: string,
      name: string,
      to: string,
      reason?: string,
    ) => {
      const row = platform(page, platformCode);
      const form = row.getByRole("form");
      if ((await form.count()) === 0)
        await row.getByRole("button", { name: `Update ${name}` }).click();
      await form.getByLabel("Access", { exact: true }).selectOption(to);
      if (reason) await form.getByLabel("Why not needed").fill(reason);
      await form.getByRole("button", { name: "Save access" }).click();
      await expect(form.getByText("Saved.")).toBeVisible();
    };
    await setAccess("meta_business", "Meta Business Manager", "request_sent");
    await expect(platform(page, "meta_business")).toContainText(
      "Request sent by E2E35 Account",
    );
    await expect(item(page, "assets_access")).toContainText(
      "Meta Business Manager (request sent)",
    );
    await page.reload();
    await setAccess("meta_business", "Meta Business Manager", "connected");
    await expect(platform(page, "meta_business")).toContainText(
      "Confirmed by E2E35 Account",
    );
    await setAccess(
      "google_ads",
      "Google Ads",
      "not_needed",
      "E2E35 Meta only for now",
    );

    // 7. The brand's records close the panel's own items (their forms are f07's).
    localSql(
      `insert into public.brand_contacts (brand_id, name, is_primary, is_approver, receives_daily_report)
       select id, 'E2E35 Contact', true, true, true from public.brands where opportunity_id = :'id';
       insert into public.brand_links (brand_id, kind, url)
       select id, 'drive_folder', 'https://drive.example/e2e35' from public.brands where opportunity_id = :'id';`,
      { id: DEAL },
    );
    await page.reload();
    for (const done of ["contacts", "assets_access"])
      await expect(item(page, done)).toContainText("Complete in the records");

    // 8. The rest by hand; the final review only when nothing else is open.
    await expect(item(page, "final_review")).toContainText(
      "Finish the other items first:",
    );
    for (const [itemCode, name] of [
      ["commercials", "Commercials"],
      ["goals", "Goals"],
      ["timeline", "Timeline"],
      ["cadence", "Reporting cadence"],
      ["kickoff", "Kickoff"],
      ["final_review", "Final review"],
    ]) {
      await item(page, itemCode)
        .getByRole("button", { name: `Mark as done: ${name}` })
        .click();
      await expect(item(page, itemCode)).toContainText("Done by E2E35 Account");
    }
    await expect(
      page.getByRole("heading", {
        name: "Checklist: 10 of 10 done or not applicable",
      }),
    ).toBeVisible();
    await move(page, "active");
    await expect.poll(() => stageOf(DEAL)).toBe("active");
    expect(
      localSql(
        `select status from public.brands where opportunity_id = :'id';`,
        { id: DEAL },
      ),
    ).toBe("active");
    await page.reload();
    await expect(onboarding(page).getByText(/kept as it is/)).toBeVisible();
    await expect(
      onboarding(page).getByRole("button", { name: "Update Goals" }),
    ).toHaveCount(0);

    // 9. The lead's Sales executive sees the deal, not the brand's onboarding (docs/04 §3).
    const exec = await signedIn(browser, request, EXEC);
    await exec.goto(`/sales/${code}`);
    await expect(
      onboarding(exec).getByText(
        /People who work on the brand see its onboarding/,
      ),
    ).toBeVisible();
    await expect(exec.locator("[data-checklist-item]")).toHaveCount(0);
    await exec.context().close();

    // 10. A second deal of the same company uses the brand that exists.
    const second = addDeal(SECOND, COMPANY);
    await page.goto(`/sales/${second}`);
    const refused = await move(page, "onboarding");
    await expect(refused.getByRole("alert")).toContainText(
      "There is already a brand with the name of this company.",
    );
    await onboarding(page)
      .getByRole("button", { name: "Link a brand" })
      .click();
    const brand = page.getByRole("form", { name: "Brand of this deal" });
    await brand
      .getByLabel("Brand", { exact: true })
      .selectOption({ label: COMPANY });
    await brand.getByRole("button", { name: "Save brand" }).click();
    await expect(
      onboarding(page).getByText(/No new brand is made\./),
    ).toBeVisible();
    await move(page, "onboarding");
    await expect.poll(() => stageOf(SECOND)).toBe("onboarding");
    await page.reload();
    await expect(page.locator("[data-checklist-item]")).toHaveCount(10);
    await expect(item(page, "goals")).toContainText("Pending");
    await page.context().close();
  });
});
