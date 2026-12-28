import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// The admin pages of P4-T11 against local Supabase: settings, alert rules and the audit log.
//
// 1. The Founder is refused a wrong value with the reason, changes the time of the daily client report and a
//    threshold of an alert rule, and finds both in the audit log.
// 2. A Team Lead sees none of the three pages.
// 3. The three pages pass axe and do not scroll sideways at 375 px, with a very long value in the log.
//
// Settings (names only), as f21-people.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local only),
// NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only).
//
// People: two fixtures of this file (e2e71000-...). The Founder fixture is an actor in the append-only audit_log, so
// both stay, unlinked and marked as left (G-02, G-17). The setting and the rule are put back to
// what they were. The rule is one of the Google Sheets, which nobody uses, so no other file notices the change.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  process.env.KIGANTO_TEST_SIGN_IN === "on" &&
  isLocalDatabase(DATABASE_URL);

interface Person {
  id: string;
  email: string;
  name: string;
  role: string;
}
const FOUNDER: Person = {
  id: "e2e71000-0000-4000-8000-000000000001",
  email: "e2e71.founder@kigantoglobal.test",
  name: "E2E71 founder",
  role: "founder",
};
const LEAD: Person = {
  id: "e2e71000-0000-4000-8000-000000000002",
  email: "e2e71.lead@kigantoglobal.test",
  name: "E2E71 lead",
  role: "team_lead",
};

const SETTING = "client_daily_report_time";
const RULE = "work_sheet_sync_failed";
const PAGES = ["/admin/settings", "/admin/alert-rules", "/admin/audit"];
const LONG = `E2E71-${"averylongwordwithoutaspace".repeat(12)}`;

/** What the seed has: a run that was broken off may have left the values of this file. */
const STANDARD = { setting: '"10:30"', rule: '{"runs": 3}' };
const OURS = { setting: '"10:41"', rule: '{"runs": 17}' };

let before = STANDARD;

// ---------------------------------------------------------------- database

function makePerson(who: Person) {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, employment_status)
     select :'id', :'email', :'name', :'name', :'role'::public.app_role, u.id, 'active'
     from public.business_units u where u.code = 'shared'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    { ...who },
  );
}

/** Puts the setting and the threshold back. Safe to call at any time, and more than once. */
function putBack() {
  localSql(
    `update public.settings set value = :'setting'::jsonb where key = :'key' and value <> :'setting'::jsonb;
     update public.alert_rules set params = :'rule'::jsonb where code = :'code' and params <> :'rule'::jsonb;`,
    { ...before, key: SETTING, code: RULE },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null where id = :'id';
     delete from auth.identities where provider_id like 'e2e71-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { id: who.id, email: who.email },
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
     values ('e2e71-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e71-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
}

// ---------------------------------------------------------------- browser

async function signUp(request: APIRequestContext, email: string) {
  const response = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email, password: TEST_PASSWORD },
  });
  expect(response.ok(), `sign-up of ${email}`).toBe(true);
}

/** Signs in before the account is linked, then links it, as a first Google sign-in would. */
async function signInAs(browser: Browser, who: Person): Promise<Page> {
  unlink(who);
  const context = await browser.newContext();
  const page = await context.newPage();
  await signUp(context.request, who.email);
  await page.goto("/login/test");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  return page;
}

/** A card of these pages. While a page streams in, or after a link, a hidden copy can be in the document too. */
function card(page: Page, selector: string) {
  return page.locator(selector).filter({ visible: true });
}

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
  await page.setViewportSize({ width: 1280, height: 800 });
}

test.describe("P4-T11 settings, alert rules and the audit log", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    for (const who of [FOUNDER, LEAD]) makePerson(who);
    const now = {
      setting: localSql(
        `select value::text from public.settings where key = :'key';`,
        { key: SETTING },
      ),
      rule: localSql(
        `select params::text from public.alert_rules where code = :'code';`,
        { code: RULE },
      ),
    };
    before = {
      setting: now.setting === OURS.setting ? STANDARD.setting : now.setting,
      rule: now.rule === OURS.rule ? STANDARD.rule : now.rule,
    };
    putBack();
  });

  // After each test, also one that stopped half way: a retry starts from the same values.
  test.afterEach(putBack);

  test.afterAll(() => {
    putBack();
    for (const who of [FOUNDER, LEAD]) unlink(who);
    localSql(
      `update public.people set employment_status = 'exited' where id::text like 'e2e71000-%';`,
    );
  });

  test("the Founder changes the report time and a threshold, and finds both in the audit log", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const page = await signInAs(browser, FOUNDER);

    // A wrong value is refused by the database, with its reason, and stays in the field.
    await page.goto("/admin/settings");
    const review = card(page, 'li[data-setting="review_sla_working_days"]');
    const days = review.getByRole("textbox", {
      name: "Time to review submitted work",
      exact: true,
    });
    await days.fill("99");
    await review
      .getByRole("button", { name: "Save Time to review submitted work" })
      .click();
    await expect(review.getByRole("alert")).toHaveText(
      "The value must be a whole number from 1 to 20 working days.",
    );
    await expect(days).toHaveValue("99");

    const report = card(page, `li[data-setting="${SETTING}"]`);
    // A time field has no role to find it by.
    await report.locator('input[type="time"]').fill("10:41");
    await report
      .getByRole("button", { name: "Save Daily client report time" })
      .click();
    await expect(report.getByText("Saved.")).toBeVisible();
    await expect(report.getByText(/by E2E71 founder/).first()).toBeVisible();
    expect(
      localSql(
        `select value #>> '{}' from public.settings where key = :'key';`,
        { key: SETTING },
      ),
    ).toBe("10:41");

    await page.goto(`/admin/alert-rules?rule=${RULE}`);
    const rule = card(page, `li[data-rule="${RULE}"]`);
    await rule
      .getByRole("textbox", { name: "Failed reads in a row", exact: true })
      .fill("17");
    await rule
      .getByRole("button", { name: "Save Google Sheet cannot be read" })
      .click();
    await expect(rule.getByText(/^Saved\./)).toBeVisible();

    // Both are in the log: the setting through its own link, the rule through the search.
    await page.goto("/admin/settings");
    await report.getByText("Earlier changes").click();
    await report
      .getByRole("link", {
        name: "All changes in the audit log: Daily client report time",
      })
      .click();
    await expect(page).toHaveURL(/\/admin\/audit\?/);
    const newest = card(page, "tr[data-entry]").first();
    await expect(newest).toContainText("E2E71 founder");
    await expect(newest).toContainText(
      "Changed “Daily client report time” in Settings",
    );
    await expect(newest).toContainText("10:41 am");

    await page.goto("/admin/audit");
    // The bar at the top has a button "Search" too.
    const search = page.getByRole("search", { name: "Search the audit log" });
    await search.getByText("Filters", { exact: true }).click();
    await search
      .getByRole("combobox", { name: "Changed by", exact: true })
      .selectOption(FOUNDER.id);
    await search
      .getByRole("combobox", { name: "Table", exact: true })
      .selectOption("alert_rules");
    await search.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/table=alert_rules/);
    await expect(newest).toContainText("Failed reads in a row: ");
    await expect(newest).toContainText("→ 17");
    await expect(newest.getByRole("link")).toHaveAttribute(
      "href",
      `/admin/alert-rules?rule=${RULE}#${RULE}`,
    );

    // A record by its number: a task of the seed, which the log has from the day it was added.
    const [key = "", title = ""] = localSql(
      `select t.key || '|' || t.title from public.tasks t
       where t.title !~ '["|]' and exists (select 1 from public.audit_log l where l.table_name = 'tasks' and l.record_id = t.id)
       order by t.created_at, t.key limit 1;`,
    ).split("|");
    expect(key).toMatch(/^KG-\d+$/);
    await page.goto("/admin/audit");
    await search
      .getByRole("searchbox", { name: "Record", exact: true })
      .fill(key);
    await search.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`record=${key}`));
    await expect(newest).toContainText(title);
    await expect(
      newest.getByRole("link", { name: `Open ${key} · ${title}` }),
    ).toHaveAttribute("href", `/tasks/${key}`);
    await page.context().close();
  });

  test("the pages pass axe and fit a phone, a very long value included", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    // A long word in the log: the description of the setting, there and back.
    const description = localSql(
      `select description from public.settings where key = :'key';`,
      { key: SETTING },
    );
    localSql(
      `update public.settings set description = :'long' where key = :'key';
       update public.settings set description = :'description' where key = :'key';`,
      { key: SETTING, long: LONG, description },
    );
    const page = await signInAs(browser, FOUNDER);
    for (const path of [
      "/admin/settings",
      `/admin/alert-rules?rule=${RULE}`,
      "/admin/audit?table=settings",
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      // The page has streamed in once its last part is there.
      await expect(
        page
          .locator("li[data-setting], li[data-rule], tr[data-entry]")
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
      if (path.startsWith("/admin/audit"))
        await expect(
          page.getByText(LONG).filter({ visible: true }).first(),
        ).toBeVisible();
      await expectNoAxeViolations(page, path);
      await fitsPhone(page, path);
    }
    await page.context().close();
  });

  test("a Team Lead sees none of the three", async ({ browser }) => {
    const page = await signInAs(browser, LEAD);
    for (const path of PAGES) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: "You do not have access to this",
        }),
      ).toBeVisible();
      await expect(page.locator("main form")).toHaveCount(0);
      await expect(
        page.getByRole("link", { name: "Audit log", exact: true }),
      ).toHaveCount(0);
    }
    await page.context().close();
  });
});
