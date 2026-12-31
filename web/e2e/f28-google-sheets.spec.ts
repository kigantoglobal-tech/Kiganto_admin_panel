import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// Google Sheets (P5 sheets, Q-49) against local Supabase. Google is never
// called and no key exists here: the sheet and its checked tab are written as
// the function sync-sheets leaves them, and the person takes it over (G-12).
// What the function does is tested in supabase/functions/sync-sheets, and what
// becomes of a row in supabase/tests/sheets.
//
// Settings (names only): as f-integrations.spec.ts.
//
// People: two fixtures of this file (ids e2e97000-...). The Business Head
// starts a tab, so they are an actor in the append-only audit_log and stay,
// unlinked and with no account (G-02, G-17). Cleanup (local database only):
// the sheet, its tab and its row, and the links.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const FILE = "e2e97000-0000-4000-8000-0000000000a1";
const TAB = "e2e97000-0000-4000-8000-0000000000b1";

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  process.env.KIGANTO_TEST_SIGN_IN === "on" &&
  isLocalDatabase(DATABASE_URL);

interface Person {
  person: string;
  email: string;
  name: string;
  role: "business_head" | "employee";
}
const fixture = (n: number, role: Person["role"], name: string): Person => ({
  person: `e2e97000-0000-4000-8000-00000000000${n}`,
  email: `e2e97.${role}@kigantoglobal.test`,
  name,
  role,
});
const HEAD = fixture(2, "business_head", "E2E 97 Business Head");
const EMPLOYEE = fixture(3, "employee", "E2E 97 Employee");

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null, employment_status = 'exited' where id = :'person';
     delete from auth.identities where provider_id like 'e2e97-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');`,
    { person: who.person, email: who.email },
  );
}

function removeData() {
  localSql(
    `delete from public.sheet_rows where tab_id = :'tab';
     delete from public.sheet_tabs where id = :'tab';
     delete from public.sheet_files where id = :'file';`,
    { file: FILE, tab: TAB },
  );
}

/** Signs in before the account is linked, as f-imports.spec.ts does. */
async function openAs(
  page: Page,
  request: APIRequestContext,
  who: Person,
  path: string,
) {
  unlink(who);
  localSql(
    `insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
     select :'person', :'email', :'name', :'role'::public.app_role, u.id, 'active'
     from public.business_units u where u.code = 'shared'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    { person: who.person, email: who.email, name: who.name, role: who.role },
  );
  const response = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: who.email, password: TEST_PASSWORD },
  });
  expect(response.ok(), `sign-up of ${who.email}`).toBe(true);
  await page.goto("/login/test");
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
     values ('e2e97-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e97-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  await page.goto(path);
}

test.describe("Google Sheets", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });
  test.beforeAll(() => removeData());
  test.afterAll(() => {
    removeData();
    for (const who of [HEAD, EMPLOYEE]) unlink(who);
  });

  test("the Business Head sees the first rows checked, takes the tab over and stops it", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await openAs(page, request, HEAD, "/admin/google-sheets");
    // Without a key the page says what to do and offers no form.
    await expect(
      page.getByText("The Google key is not stored yet"),
    ).toBeVisible();
    await expect(page.getByText("No sheet is connected")).toBeVisible();
    localSql(
      `insert into public.sheet_files (id, file_id, title, status, connected_by, last_ok_at)
       values (:'file', 'e2e97-fixture-spreadsheet', 'E2E 97 client work', 'connected', :'head', now());
       insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, status, header, notes, preview)
       values (:'tab', :'file', 0, 'client_issues', 'client_issues', :'head', 'ready', '{brand_slug,raised_on,channel,summary}',
               private.sheet_header_notes('client_issues', '{brand_slug,raised_on,channel,summary}'),
               '{"rows": 2, "checked": 2, "ok": 1, "problems": [{"row": 3, "status": "refused", "text": "channel: must be one of: call, email"}]}');`,
      { file: FILE, tab: TAB, head: HEAD.person },
    );
    await page.reload();
    const card = page
      .getByRole("listitem")
      .filter({ hasText: "E2E 97 client work" })
      .filter({ visible: true })
      .first();
    await expect(
      card.getByText("The first 2 of 2 rows were checked: 1 can be saved."),
    ).toBeVisible();
    await expect(
      card.getByText("channel: must be one of: call, email"),
    ).toBeVisible();
    await expectNoAxeViolations(page, "google sheets");

    await card.getByRole("button", { name: "Take over" }).click();
    await expect(card.getByText("Being taken over")).toBeVisible();
    expect(
      localSql(
        `select status || ':' || person_role from public.sheet_tabs where id = :'tab';`,
        { tab: TAB },
      ),
    ).toBe("first:business_head");
    await card.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(card.getByText("Not used", { exact: true })).toBeVisible();
  });

  test("an employee has no access", async ({ page, request }) => {
    await openAs(page, request, EMPLOYEE, "/admin/google-sheets");
    await expect(
      page.getByText("You do not have access to this"),
    ).toBeVisible();
  });
});
