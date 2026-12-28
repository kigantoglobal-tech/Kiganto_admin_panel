import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { APP_ROLES, type AppRole } from "../src/lib/enums";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// P4-T10, docs/02 F1 and docs/04 §2: the homes of all 14 roles, against local
// Supabase. On each home every number that opens a list equals what the
// database counts for that person, and the list behind it shows as many
// records; some of the Founder's are also counted straight from the tables.
// Money is not on the homes of roles that do not read it, not by address
// either. Every home and a list are checked with axe, and at 375 px nothing
// scrolls sideways. That each number is the right one is proven tile by tile
// in supabase/tests/kpis/06_home.test.sql; here it is the page.
//
// Settings (names only), as f20-billing.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People and records are this file's own (ids e2e69000-..., names E2E69) and
// fictional. Cleanup (afterAll, local database only) removes them; people the
// append-only audit log names stay, unlinked and exited.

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

const id = (n: number) =>
  `e2e69000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const DEPARTMENT: Readonly<Partial<Record<AppRole, string>>> = {
  sales_head: "sales",
  sales_exec: "sales",
  sales_ops: "sales_ops",
  account_manager: "account_management",
  team_lead: "seo",
  employee: "seo",
  hr: "hr",
  talent: "talent",
  finance: "finance",
};
interface Person {
  role: AppRole;
  person: string;
  email: string;
}
const EVERYONE: Person[] = APP_ROLES.map((role, i) => ({
  role,
  person: id(i + 1),
  email: `e2e69.${role.replaceAll("_", "-")}@kigantoglobal.test`,
}));
const byRole = (role: AppRole) => EVERYONE.find((p) => p.role === role)!;

// ---------------------------------------------------------------- database

function addPeople() {
  for (const who of EVERYONE)
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status, joined_on, capacity_points_per_week)
       select :'person', :'email', 'E2E69 ' || :'role' || ' fixture', 'E2E69 ' || :'role', :'role'::public.app_role, coalesce(d.unit_id, u.id), d.id, 'active',
              work.local_date(now()) - 100, 5
       from public.business_units u left join public.departments d on d.code = nullif(:'department', '')
       where u.code = case when :'role' = 'digital_marketing_head' then 'agency' else 'shared' end
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      {
        person: who.person,
        email: who.email,
        role: who.role,
        department: DEPARTMENT[who.role] ?? "",
      },
    );
}

/** Something to count on every home: written as the owner, as a year of work would have left it. */
function addRecords() {
  localSql(
    `update public.people set manager_id = :'tl' where id = :'emp';
     insert into public.brands (id, slug, name, kind, status, account_manager_id, health, health_reason, health_updated_at, health_since)
     values ('e2e69000-0000-4000-8000-000000000100', 'e2e69-brand', 'E2E69 Brand', 'client', 'active', :'am', 'red', 'E2E69', now(), now());
     insert into public.contracts (id, brand_id, number, pricing_model, status, start_on, renewal_on, monthly_fee, signed_on)
     values ('e2e69000-0000-4000-8000-000000000101', 'e2e69000-0000-4000-8000-000000000100', 'E2E69-1', 'retainer', 'active',
             work.local_date(now()) - 60, null, 12500000, work.local_date(now()));
     insert into public.contract_services (id, contract_id, service_id, monthly_fee)
     select 'e2e69000-0000-4000-8000-000000000102', 'e2e69000-0000-4000-8000-000000000101', id, 12500000 from public.services where code = 'seo_ai_search';
     insert into public.contract_services (id, contract_id, service_id)
     select 'e2e69000-0000-4000-8000-000000000103', 'e2e69000-0000-4000-8000-000000000101', id from public.services where code = 'video_production';
     insert into public.opportunities (id, code, company_name, source, stage, stage_entered_at, services_interested, expected_monthly_value, owner_id, account_manager_id, follow_up_on)
     values ('e2e69000-0000-4000-8000-000000000110', 'OPP-6901', 'E2E69 Deal', 'other', 'proposal', now() - interval '9 days', '{seo_ai_search}', 5000000, :'exec', :'am', work.local_date(now()) - 1),
            ('e2e69000-0000-4000-8000-000000000111', 'OPP-6902', 'E2E69 Lead', 'other', 'lead', now(), '{seo_ai_search}', null, null, null, null);
     insert into public.tasks (id, key, title, department_id, unit_id, brand_id, assigned_by, assignee_id, reviewer_id, status, due_at, submitted_at, effort)
     select ('e2e69000-0000-4000-8000-0000000001' || v.n)::uuid, 'KG-69' || v.n,
            'E2E69 task ' || v.n || ' with a title that is far longer than a telephone is wide, as titles in real work often are', d.id, d.unit_id, 'e2e69000-0000-4000-8000-000000000100',
            :'tl', :'emp', :'tl', v.s::public.task_status, now() + v.due, v.sent, 'xl'
     from (values (20, 'in_progress', interval '-2 days', null::timestamptz), (21, 'submitted', interval '-1 day', now()), (22, 'assigned', interval '30 days', null)) v(n, s, due, sent)
     join public.departments d on d.code = 'seo';
     insert into public.decisions (id, title, owner_id, decider_id, required_by, status)
     values ('e2e69000-0000-4000-8000-000000000130', 'E2E69 decision', :'tl', :'founder', work.local_date(now()) - 1, 'open'),
            ('e2e69000-0000-4000-8000-000000000131', 'E2E69 decision of the Business Head', :'am', :'bh', work.local_date(now()) - 1, 'open');
     insert into public.invoices (id, brand_id, kind, number, due_on, amount, gst, total, status, sent_on)
     values ('e2e69000-0000-4000-8000-000000000140', 'e2e69000-0000-4000-8000-000000000100', 'pro_forma', 'E2E69-INV', work.local_date(now()) - 3, 100000, 18000, 118000, 'sent', work.local_date(now()) - 9);
     insert into public.requisitions (id, department_id, role_title, requested_by, status)
     select 'e2e69000-0000-4000-8000-000000000150', id, 'E2E69 designer', :'tl', 'draft' from public.departments where code = 'seo';
     insert into public.hr_requests (id, person_id, summary, status, due_at)
     values ('e2e69000-0000-4000-8000-000000000160', :'emp', 'E2E69', 'open', now() - interval '1 hour');`,
    {
      emp: byRole("employee").person,
      tl: byRole("team_lead").person,
      am: byRole("account_manager").person,
      exec: byRole("sales_exec").person,
      founder: byRole("founder").person,
      bh: byRole("business_head").person,
    },
  );
}

/** What this file leaves in business tables. Local database only. */
function removeRecords() {
  localSql(
    `update public.people set manager_id = null where id::text like 'e2e69000-%';
     -- The alert engine's own job may have run in between.
     create temp table e2e69_alerts as select id from public.alerts
       where 'e2e69000' in (left(brand_id::text, 8), left(owner_id::text, 8), left(rule_owner_id::text, 8), left(record_id::text, 8));
     delete from public.notifications where alert_id in (select id from e2e69_alerts);
     delete from public.alert_events where alert_id in (select id from e2e69_alerts);
     delete from public.alerts where id in (select id from e2e69_alerts);
     delete from public.notifications where recipient_id::text like 'e2e69000-%' or actor_id::text like 'e2e69000-%' or record_id::text like 'e2e69000-%';
     delete from public.requisition_events where requisition_id::text like 'e2e69000-%';
     delete from public.requisitions where id::text like 'e2e69000-%';
     delete from public.hr_requests where id::text like 'e2e69000-%';
     delete from public.invoices where id::text like 'e2e69000-%';
     delete from public.decisions where id::text like 'e2e69000-%';
     delete from public.task_events where task_id::text like 'e2e69000-%';
     delete from public.tasks where id::text like 'e2e69000-%';
     delete from public.opportunity_stage_history where opportunity_id::text like 'e2e69000-%';
     delete from public.opportunities where id::text like 'e2e69000-%';
     delete from public.contract_services where id::text like 'e2e69000-%';
     delete from public.contracts where id::text like 'e2e69000-%';
     delete from public.brand_members where brand_id::text like 'e2e69000-%';
     delete from public.brands where id::text like 'e2e69000-%';`,
    {},
  );
}

function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e69-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e69-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
}

/** Takes the sign-in away and leaves the person and what is theirs, so openHome can sign them in once more. */
function forgetSignIn(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from public.person_setup_steps where person_id = :'person';
     delete from auth.identities where provider_id like 'e2e69-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
}

function unlink(who: Person) {
  forgetSignIn(who);
  localSql(
    `update public.people set manager_id = null where id = :'person';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');
     -- A fixture the audit log keeps must not count as a second Founder or Business Head.
     update public.people set employment_status = 'exited', exit_on = current_date - 1 where id = :'person';`,
    { person: who.person },
  );
}

/** One query as the linked person (role authenticated, their JWT subject): RLS decides, as on the page. */
function sqlAs(who: Person, query: string): string {
  const out = localSql(
    `begin;
     \\o /dev/null
     select set_config('request.jwt.claims',
       json_build_object('sub', (select auth_user_id from public.people where id = :'as_person'),
                         'role', 'authenticated')::text, true);
     \\o
     set local role authenticated;
     ${query}
     commit;`,
    { as_person: who.person },
  );
  return out.split("\n").filter(Boolean).pop() ?? "";
}

// ---------------------------------------------------------------- browser

async function openHome(
  browser: Browser,
  request: APIRequestContext,
  who: Person,
): Promise<Page> {
  const response = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: who.email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  if (!response.ok()) {
    const body = (await response.json()) as { error_code?: string };
    expect(body.error_code).toBe("user_already_exists");
  }
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  await home(page);
  return page;
}

/** The home with every section there: each loads on its own. */
async function home(page: Page) {
  await page.goto("/");
  await expect(
    page.locator("[data-home-page]").getByRole("heading", { level: 1 }),
  ).toBeVisible();
  await expect(page.locator("[data-home-loading]")).toHaveCount(0);
  await expect(page.locator("[data-not-loaded]")).toHaveCount(0);
}

interface Shown {
  tile: string;
  key: string;
  value: string;
}
/** Every number on the home that opens its own list. */
async function numbers(page: Page): Promise<Shown[]> {
  return page.locator('a[data-count][href^="/home/"]').evaluateAll((links) =>
    links.map((a) => {
      const url = new URL((a as HTMLAnchorElement).href);
      return {
        tile: url.pathname.slice("/home/".length),
        key: url.searchParams.get("key") ?? "",
        value: a.getAttribute("data-value") ?? "",
      };
    }),
  );
}

async function expectFitsPhone(page: Page, path: string) {
  await page.setViewportSize({ width: 375, height: 800 });
  if (path === "/") await home(page);
  else await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const wider = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(wider, `${path} scrolls sideways at 375 px`).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page, `${path} at 375 px`);
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** Tiles this file's records must show on a role's home, so an empty home cannot pass. */
const MUST_SHOW: Readonly<Record<AppRole, readonly string[]>> = {
  founder: ["approvals", "unit-revenue", "changes", "decisions-others-overdue"],
  business_head: ["approvals", "unit-pipeline", "unit-brands"],
  digital_marketing_head: ["dept-overdue", "brands-health"],
  // The overdue task is of SEO: the role gives the Agency (Q-35).
  operations_head: ["dept-overdue"],
  sales_head: ["pipeline", "leads-unrouted"],
  sales_exec: ["my-leads", "follow-ups"],
  sales_ops: ["leads-unrouted", "follow-ups"],
  account_manager: ["brands-health"],
  team_lead: ["approvals", "capacity", "team-overdue"],
  employee: ["my-overdue"],
  hr: ["hr-requests"],
  talent: ["requisitions"],
  finance: ["invoices-unpaid"],
  portal_admin: ["people-setup"],
};
/** docs/04 §3: roles whose home has no fee, deal or invoice. */
const NO_FEES: readonly AppRole[] = [
  "digital_marketing_head",
  "operations_head",
  "team_lead",
  "employee",
  "sales_exec",
  "sales_ops",
  "hr",
  "talent",
  "portal_admin",
];

test.describe("F1 homes: every number and its list", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // In order and one at a time, but not "serial": there the first role that fails hides every role after it.
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeRecords();
    for (const who of EVERYONE) unlink(who);
    addPeople();
    addRecords();
  });
  test.afterAll(() => {
    removeRecords();
    for (const who of EVERYONE) unlink(who);
  });

  for (const who of EVERYONE) {
    test(`${who.role}: the numbers are the database's, and each opens its records`, async ({
      browser,
      request,
    }) => {
      test.setTimeout(180_000);
      const page = await openHome(browser, request, who);
      try {
        const shown = await numbers(page);
        expect(shown.length).toBeGreaterThan(0);
        // One question for all of them, so the clock cannot move in between.
        const counted = sqlAs(
          who,
          `select string_agg(v.tile || '|' || v.key || '|' || coalesce(public.home_records(v.tile, nullif(v.key, '')) ->> 'total', 'not theirs'), ',' order by v.n)
           from (values ${shown.map((s, i) => `(${i}, '${s.tile}', '${s.key}')`).join(", ")}) v(n, tile, key);`,
        );
        expect(
          shown.map((s) => `${s.tile}|${s.key}|${s.value}`).join(","),
        ).toBe(counted);
        for (const tile of MUST_SHOW[who.role])
          expect(
            shown.some((s) => s.tile === tile && Number(s.value) > 0),
            `${who.role} has ${tile}`,
          ).toBe(true);

        // Ad spend stands on brand cards and in alerts, for whoever reads the accounts.
        if (NO_FEES.includes(who.role))
          expect(
            await page.getByRole("main").evaluate((main) => {
              const copy = main.cloneNode(true) as HTMLElement;
              for (const part of copy.querySelectorAll(
                '[data-home-section="brands"], [data-home-section="alerts"]',
              ))
                part.remove();
              return copy.textContent;
            }),
          ).not.toContain("₹");

        // The first number that is not 0 opens a list with as many records.
        const first = shown.find((s) => Number(s.value) > 0);
        if (!first) throw new Error(`${who.role} has no number above 0`);
        const path = `/home/${first.tile}${first.key ? `?key=${encodeURIComponent(first.key)}` : ""}`;
        await page.locator(`a[data-count][href="${path}"]`).first().click();
        await expect(page).toHaveURL(
          (url) => url.pathname === `/home/${first.tile}`,
        );
        await expect(
          page.locator(`[data-total="${first.value}"]`),
        ).toBeVisible();
        await expect(
          page.locator("[data-record]").filter({ visible: true }),
        ).toHaveCount(Math.min(25, Number(first.value)));
        await expectNoAxeViolations(page, path);
        await expectFitsPhone(page, path);

        await expectFitsPhone(page, "/");
        await home(page);
        await expectNoAxeViolations(page, `/ of ${who.role}`);
      } finally {
        await page.context().close();
      }
    });
  }

  test("Founder: the four units equal counts straight from the tables, and a line without a fee of its own says so", async ({
    browser,
    request,
  }) => {
    const founder = byRole("founder");
    forgetSignIn(founder);
    const page = await openHome(browser, request, founder);
    try {
      const cards = page.locator('[data-home-section="units"] [data-unit]');
      await expect(cards).toHaveCount(4);
      // Overdue tasks stand on the card and again in the table of the branches.
      const value = async (key: string) => {
        const all = await page
          .locator(`[data-count="${key}"]`)
          .evaluateAll((els) => els.map((el) => el.getAttribute("data-value")));
        expect(new Set(all).size, key).toBe(1);
        return all[0] ?? "";
      };
      for (const unit of ["agency", "studio", "ai_studio", "tech"]) {
        expect(await value(`unit-overdue:${unit}`), unit).toBe(
          sqlAs(
            founder,
            `select count(*) from public.tasks t join public.business_units u on u.id = t.unit_id
             where u.code = '${unit}' and t.due_at < now() and t.status not in ('approved', 'closed', 'cancelled');`,
          ),
        );
        expect(await value(`unit-alerts:${unit}`), unit).toBe(
          sqlAs(
            founder,
            `select count(*) from public.alerts a join public.departments d on d.id = a.department_id join public.business_units u on u.id = d.unit_id
             where u.code = '${unit}' and a.state in ('open', 'acknowledged', 'snoozed');`,
          ),
        );
      }
      // The card is the way to its branch.
      for (const [unit, path] of [
        ["agency", "/departments"],
        ["studio", "/studio"],
        ["ai_studio", "/ai"],
        ["tech", "/tech"],
      ])
        await expect(
          page
            .locator(`[data-unit="${unit}"]`)
            .getByRole("heading", { level: 3 })
            .getByRole("link"),
        ).toHaveAttribute("href", path);
      // The contract's fee is all on its Agency line; the Studio line has none of its own.
      await page.goto("/home/unit-revenue?key=studio");
      await expect(
        page.getByRole("listitem").filter({ hasText: "E2E69 Brand" }),
      ).toContainText("No monthly fee of its own");
      // The decision that waits opens where it is decided.
      await page.goto("/home/approvals?key=decision");
      await page
        .getByRole("link", { name: "E2E69 decision", exact: true })
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === `/decisions/${id(130)}`,
      );
    } finally {
      await page.context().close();
    }
  });

  test("a number of another role is closed by its address, and /brands has this month's delivery", async ({
    browser,
    request,
  }) => {
    const hr = byRole("hr");
    const manager = byRole("account_manager");
    forgetSignIn(hr);
    forgetSignIn(manager);
    localSql(
      `update public.brands set account_manager_id = :'am' where id = :'brand';`,
      { am: manager.person, brand: id(100) },
    );
    const page = await openHome(browser, request, hr);
    try {
      for (const tile of ["unit-revenue", "pipeline", "invoices-unpaid"]) {
        await page.goto(`/home/${tile}`);
        await expect(
          page.getByRole("heading", { name: "You do not have access to this" }),
        ).toBeVisible();
        await expect(page.getByRole("main")).not.toContainText("₹");
      }
      await page.goto("/home/no-such-number");
      await expect(page.locator("[data-record]")).toHaveCount(0);
    } finally {
      await page.context().close();
    }
    const brands = await openHome(browser, request, manager);
    try {
      await brands.goto("/brands");
      await expect(
        brands
          .locator('[data-delivery="e2e69-brand"]')
          .filter({ visible: true }),
      ).toHaveText("No deliverables this month");
      await expectFitsPhone(brands, "/brands");
    } finally {
      await brands.context().close();
    }
  });
});
