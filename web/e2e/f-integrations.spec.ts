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

// Integrations and sync runs (P3-T01) against local Supabase. No provider is
// called and no token exists here: the connection this file makes names a
// Vault secret that is not there, so it stays "Not connected" (G-12).
//
// Settings (names only), as f-imports.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only).
//
// People: two fixtures of this file (ids e2e51000-...). The Portal Admin
// fixture changes a connection, so it is an actor in the append-only
// audit_log and stays, unlinked and with no account (G-02, G-17).
// Cleanup (local database only): the YouTube connection, the run, the links.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const RUN = "e2e51000-0000-4000-8000-0000000000a1";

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
  role: "portal_admin" | "business_head" | "employee";
}
const fixture = (n: number, role: Person["role"], name: string): Person => ({
  person: `e2e51000-0000-4000-8000-00000000000${n}`,
  email: `e2e51.${role}@kigantoglobal.test`,
  name,
  role,
});
const ADMIN = fixture(1, "portal_admin", "E2E 51 Portal Admin");
const HEAD = fixture(2, "business_head", "E2E 51 Business Head");
const EMPLOYEE = fixture(3, "employee", "E2E 51 Employee");

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null, employment_status = 'exited' where id = :'person';
     delete from auth.identities where provider_id like 'e2e51-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');`,
    { person: who.person, email: who.email },
  );
}

function removeData() {
  localSql(
    `delete from public.sync_runs where id = :'run';
     delete from public.integration_connections where provider = 'youtube' and connected_by = :'admin';`,
    { run: RUN, admin: ADMIN.person },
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
     values ('e2e51-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e51-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  await page.goto(path);
}

test.describe("integrations and sync runs", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });
  test.beforeAll(() => removeData());
  test.afterAll(() => {
    removeData();
    for (const who of [ADMIN, HEAD, EMPLOYEE]) unlink(who);
  });

  test("the Portal Admin: Not connected, a pasted token is refused, a Vault name is saved, disconnect", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await openAs(page, request, ADMIN, "/admin/integrations");
    const card = page.locator('li[data-provider="youtube"]');
    await expect(card.getByText("Not connected")).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expectNoAxeViolations(page, "integrations");

    await card.getByRole("button", { name: "Set up YouTube" }).click();
    const name = card.getByLabel("Name of the token in Vault");
    await name.fill("Fixture-Token-Not-A-Credential-0001");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByRole("alert")).toContainText("integ_youtube");
    await expect(card.getByRole("alert")).not.toContainText("Fixture-Token");

    await name.fill("integ_youtube_e2e51");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByText("Saved.")).toBeVisible();
    await expect(card.getByText("Not stored yet")).toBeVisible();
    await expect(card.getByText("Not connected")).toBeVisible();

    await card.getByRole("button", { name: "Disconnect YouTube" }).click();
    await card.getByRole("button", { name: "Disconnect", exact: true }).click();
    await expect(card.getByText("Disconnected.")).toBeVisible();
    expect(
      localSql(
        `select status::text || ':' || coalesce(secret_ref, 'none') from public.integration_connections
         where provider = 'youtube' and connected_by = :'admin';`,
        { admin: ADMIN.person },
      ),
    ).toBe("disconnected:none");
  });

  test("the Business Head reads the runs and may set up a connection (P2-T11)", async ({
    page,
    request,
  }) => {
    localSql(
      `insert into public.sync_runs (id, provider, job, status, started_at, finished_at, rows_in, rows_upserted, rows_failed, targets_total, targets_failed, error)
       values (:'run', 'youtube', 'fixture.views.daily', 'partial', now() - interval '1 minute', now(), 5, 4, 1, 2, 1, 'http_403');`,
      { run: RUN },
    );
    await openAs(page, request, HEAD, "/admin/integrations");
    const card = page.locator('li[data-provider="youtube"]');
    await expect(card.getByText("Not connected")).toBeVisible();
    await expect(card.getByRole("button")).not.toHaveCount(0);
    await page.goto("/admin/sync-runs?provider=youtube");
    // While the page streams in, a hidden copy of the row can still be there.
    const row = page
      .locator(`tr[data-run-id="${RUN}"]`)
      .filter({ visible: true });
    await expect(row).toContainText("5 read · 4 written · 1 unusable");
    await expect(row).toContainText("1 of 2 failed");
    await expect(row).toContainText("http_403");
    await expectNoAxeViolations(page, "sync runs");
  });

  test("an employee sees neither", async ({ page, request }) => {
    await openAs(page, request, EMPLOYEE, "/admin/sync-runs");
    await expect(
      page.getByText("You do not have access to this"),
    ).toBeVisible();
    await page.goto("/admin/integrations");
    await expect(
      page.getByText("You do not have access to this"),
    ).toBeVisible();
  });
});
