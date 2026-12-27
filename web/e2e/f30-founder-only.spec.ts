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

// The user's two decisions of 27 December 2026 (docs/04 §3 note 15), against
// local Supabase in CI:
//   1 whoever the Business Head makes HR keeps the role they had until the
//     Founder approves; the Founder may refuse with a reason;
//   2 a request about the Business Head is read by the Founder and by who
//     wrote it, until the Founder gives it to HR.
//
// Settings (names only), as f21-holidays.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// Fixtures of this file: people e2e89000-..., named "E2E89 ...". Each test
// makes the people it needs again and stands on its own. Afterwards they are
// unlinked and exited, because the audit log keeps them and a second Founder or
// Business Head must not stay active (threads.page_owner).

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

const fixture = (n: number, key: string, role: string, department: string) => ({
  person: `e2e89000-0000-4000-8000-00000000000${n}`,
  email: `e2e89.${key}@kigantoglobal.test`,
  role,
  department,
  name: `E2E89 ${key}`,
});
const FOUNDER = fixture(1, "founder", "founder", "management");
const HEAD = fixture(2, "head", "business_head", "management");
const HR = fixture(3, "hr", "hr", "hr");
const WORKER = fixture(4, "worker", "employee", "social_media");
const PEOPLE = [FOUNDER, HEAD, HR, WORKER];
type Person = (typeof PEOPLE)[number];

function removeData() {
  localSql(
    `delete from public.notifications where recipient_id::text like 'e2e89000-%'
        or record_id in (select id from public.setup_requests where person_id::text like 'e2e89000-%')
        or record_id in (select id from public.hr_requests where person_id::text like 'e2e89000-%');
     delete from public.setup_requests where person_id::text like 'e2e89000-%';
     delete from public.hr_requests where person_id::text like 'e2e89000-%';
     delete from public.person_setup_steps where person_id::text like 'e2e89000-%';
     delete from public.employee_onboarding_items where person_id::text like 'e2e89000-%';`,
    {},
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null, employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';
     delete from auth.identities where provider_id like 'e2e89-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
}

/** Everyone as at the start: nothing asked, each in their own role, not signed in. */
function begin() {
  removeData();
  for (const who of PEOPLE) {
    unlink(who);
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
       select :'person', :'email', :'name', :'name', :'role'::public.app_role, d.unit_id, d.id,
              case when :'role' not in ('founder', 'business_head') then 'a0000000-0000-4000-8000-000000000009'::uuid end, 'active'
       from public.departments d where d.code = :'department'
       on conflict (id) do update set role = excluded.role, department_id = excluded.department_id, unit_id = excluded.unit_id,
         employment_status = 'active', exit_on = null;`,
      who,
    );
  }
}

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
  if (!signUp.ok())
    expect(((await signUp.json()) as { error_code?: string }).error_code).toBe(
      "user_already_exists",
    );
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    bypassCSP: true,
  });
  const page = await context.newPage();
  await page.goto("/login/test?next=%2Fpeople");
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
     values ('e2e89-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e89-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  return page;
}

const roleOf = (who: Person) =>
  localSql(`select role from public.people where id = :'person';`, {
    person: who.person,
  });
const about = (who: Person) => `/admin/people-roles?person=${who.person}`;

test.describe("F30: what only the Founder decides and reads", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // Each test stands on its own; one at a time, because they use the same people.
  test.describe.configure({ mode: "default" });

  test.beforeEach(() => {
    test.setTimeout(150_000);
    begin();
  });
  test.afterAll(() => {
    if (!ready) return;
    removeData();
    PEOPLE.forEach(unlink);
  });

  test("the Business Head makes somebody HR, and they are HR when the Founder approves", async ({
    browser,
    request,
  }) => {
    const head = await signIn(browser, request, HEAD);
    await head.goto(about(WORKER));
    await expect(head.getByText(/HR is different: the Founder/)).toBeVisible();
    await head.getByLabel("Role", { exact: true }).selectOption("hr");
    await head.getByRole("button", { name: "Save role and place" }).click();
    await expect(
      head.getByText(
        "Saved. Their role stays until the Founder approves that they become HR.",
      ),
    ).toBeVisible();
    const waits = head.getByRole("region", {
      name: "Waits for the Founder to become HR",
    });
    await expect(waits).toContainText("Their role is Employee now");
    await expect(
      waits.getByRole("button", { name: "Take it back" }),
    ).toBeVisible();
    expect(roleOf(WORKER)).toBe("employee");
    await head.reload();
    await expect(waits).toBeVisible();
    await expectNoAxeViolations(head, "a person who waits to become HR");
    await head.context().close();

    const founder = await signIn(browser, request, FOUNDER);
    await founder.goto(about(WORKER));
    await founder.getByRole("link", { name: "Approve or refuse it" }).click();
    const card = founder.getByRole("dialog", { name: "Setup request" });
    await expect(card).toContainText("New role: HR");
    await expect(card).toContainText(`they sign in as ${WORKER.email}`);
    await expectNoAxeViolations(founder, "the request in its window");
    await card.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(card.getByText(/^Approved/)).toBeVisible();
    expect(roleOf(WORKER)).toBe("hr");
    await founder.context().close();
  });

  test("the Founder refuses with a reason, and the Business Head reads it", async ({
    browser,
    request,
  }) => {
    const id = localSql(
      `insert into public.setup_requests (person_id, kind, scope_id, approver_id, created_by)
       values (:'person', 'hr_role', :'person', :'founder', :'head') returning id;`,
      {
        person: WORKER.person,
        founder: FOUNDER.person,
        head: HEAD.person,
      },
    );
    const founder = await signIn(browser, request, FOUNDER);
    await founder.goto(`/people?setup_request=${id}`);
    const card = founder.getByRole("dialog", { name: "Setup request" });
    await card.getByRole("button", { name: "Decline", exact: true }).click();
    await card
      .getByLabel("Why are you declining?")
      .fill("E2E89 one HR person is enough");
    await card.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(card.getByText(/^Declined/)).toBeVisible();
    expect(roleOf(WORKER)).toBe("employee");
    await founder.context().close();

    const head = await signIn(browser, request, HEAD);
    await head.goto(about(WORKER));
    await expect(
      head.getByRole("region", { name: "HR role refused" }),
    ).toContainText(
      "E2E89 one HR person is enough. Their role stays Employee.",
    );
    await head.context().close();
  });

  test("a request about the Business Head reaches the Founder only, until the Founder gives it to HR", async ({
    browser,
    request,
  }) => {
    const TEXT = "E2E89 something about the Business Head";
    const tab = "/people?tab=hr-requests";
    const worker = await signIn(browser, request, WORKER);
    await worker.goto(tab);
    const ask = worker.getByRole("form", { name: "Ask HR" });
    await ask
      .getByRole("radio", {
        name: "This is about the Business Head. Only the Founder will read it.",
      })
      .check();
    await expect(ask).toContainText("Only the Founder reads this.");
    await expectNoAxeViolations(worker, "the form with who reads it");
    await ask.getByLabel("What do you need?").fill(TEXT);
    // A press without a connection first: the choice stays, and the next press
    // sends what the button says (P5, F-1: it went to HR).
    await worker.context().setOffline(true);
    await ask.getByRole("button", { name: "Send to the Founder" }).click();
    await expect(ask.getByRole("alert")).toContainText(
      "Nothing you typed is lost.",
    );
    await expect(
      ask.getByRole("radio", { name: /Only the Founder will read it/ }),
    ).toBeChecked();
    await worker.context().setOffline(false);
    await ask.getByRole("button", { name: "Send to the Founder" }).click();
    await expect(
      ask.getByText("Sent to the Founder, and to nobody else."),
    ).toBeVisible();
    await expect(
      worker.getByText("Only you and the Founder read this."),
    ).toBeVisible();
    await worker.context().close();

    const readers = async (who: Person, reads: boolean) => {
      const page = await signIn(browser, request, who);
      await page.goto(tab);
      await expect(
        page.getByRole("region", { name: "Requests to HR", exact: true }),
      ).toBeVisible();
      await expect(page.getByText(TEXT)).toHaveCount(reads ? 1 : 0);
      return page;
    };
    const hr = await readers(HR, false);
    const head = await readers(HEAD, false);

    const founder = await readers(FOUNDER, true);
    await founder.getByText("Give it to HR", { exact: true }).click();
    const give = founder.getByRole("form", { name: /^Give it to HR, / });
    await expect(give).toContainText("This cannot be taken back");
    await give.getByRole("checkbox").check();
    await expectNoAxeViolations(founder, "the warning before HR reads it");
    await give.getByRole("button", { name: "Give it to HR now" }).click();
    await expect(
      founder.getByText("Give it to HR", { exact: true }),
    ).toHaveCount(0);
    for (const page of [hr, head]) {
      await page.reload();
      await expect(page.getByText(TEXT)).toHaveCount(1);
      await page.context().close();
    }
    await founder.context().close();
  });
});
