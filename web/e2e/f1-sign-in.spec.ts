import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { AUTH_HOOK_REFUSAL } from "../src/lib/supabase/routes";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// F1 sign-in (P1-T06), against local Supabase in CI.
//
// Settings (names only; values come from the CI job, never from this file):
//   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY  as for the app; the URL
//                             must be the local Supabase (http on 127.0.0.1 or localhost), or the
//                             file fails before any test runs (helpers/local-db.ts, P1-T08 L-3)
//   KIGANTO_TEST_SIGN_IN=on   switches /login/test on (build and runtime)
//   E2E_TEST_PASSWORD         password for the fictional test accounts (CI makes one per run)
//   E2E_DATABASE_URL          local database only (from `supabase status`), for the exit tests'
//                             fixtures: it stands in for Google (adds a verified Google identity)
//                             and for HR (marks the exit, moves exit_on). Refused unless it is a
//                             plain URL on 127.0.0.1 or localhost with no query string, and none of
//                             PGHOST, PGHOSTADDR or PGSERVICE is set (isLocalDatabase in
//                             helpers/local-db.ts).
//   E2E_PSQL                  optional: the psql command as a JSON array, for machines without a
//                             psql client, e.g. ["docker","exec","-i","<db container>","psql"] (the
//                             URL is then as seen from inside the container). Default: ["psql"].
// Groups skip themselves when what they need is not set, so the file also runs without Supabase.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";

// Test accounts are signed up at this URL: never anything but local Supabase.
requireLocalSupabaseUrl(SUPABASE_URL);

const haveSupabase = isLocalSupabaseUrl(SUPABASE_URL) && PUBLISHABLE_KEY !== "";
const haveAccounts = haveSupabase && TEST_PASSWORD.length >= 12;

function authHeaders(accessToken?: string) {
  return {
    apikey: PUBLISHABLE_KEY,
    Authorization: `Bearer ${accessToken ?? PUBLISHABLE_KEY}`,
    "Content-Type": "application/json",
  };
}

function signUp(request: APIRequestContext, email: string, password: string) {
  return request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: authHeaders(),
    data: { email, password },
    failOnStatusCode: false,
  });
}

/** Creates the test account if it is not there yet (re-runs and retries find it). */
async function ensureTestAccount(request: APIRequestContext, email: string) {
  const response = await signUp(request, email, TEST_PASSWORD);
  if (response.ok()) return;
  const body = (await response.json()) as { error_code?: string };
  expect(body.error_code, `sign-up of ${email}`).toBe("user_already_exists");
}

function passwordGrant(request: APIRequestContext, email: string) {
  return request.post(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    headers: authHeaders(),
    data: { email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
}

// ---------------------------------------------------------------------------
// The sign-in hook, through the public sign-up API
// ---------------------------------------------------------------------------
test.describe("the sign-in hook refuses", () => {
  test.skip(!haveSupabase, "needs the local Supabase settings");

  // A throwaway password: these accounts must never be created.
  const password = `Refused-${randomUUID()}`;

  test("a wrong domain, with the hook's refusal", async ({ request }) => {
    const response = await signUp(request, "someone@example.com", password);
    expect(response.status()).toBe(403);
    expect(await response.text()).toContain(AUTH_HOOK_REFUSAL);
  });

  test("an unknown person on an allowed domain", async ({ request }) => {
    const response = await signUp(
      request,
      "nobody.e2e@kigantoglobal.test",
      password,
    );
    expect(response.status()).toBe(403);
    expect(await response.text()).toContain(AUTH_HOOK_REFUSAL);
  });

  test("an unknown person on the company domain", async ({ request }) => {
    const response = await signUp(
      request,
      "nobody.e2e@kigantoglobal.com",
      password,
    );
    expect(response.status()).toBe(403);
  });

  for (const email of [
    "asha.test@sub.kigantoglobal.test",
    "asha.test@kigantoglobal.test.example.com",
    "asha.test@evilkigantoglobal.test",
    "asha.test+e2e@kigantoglobal.test",
    "asha.test@kigantoglobal.test.",
  ]) {
    test(`the domain edge case ${email}`, async ({ request }) => {
      // Refused by the hook (403) or, for malformed addresses, by Supabase
      // Auth's own check first (4xx). Never an account.
      const response = await signUp(request, email, password);
      expect(response.status()).toBeGreaterThanOrEqual(400);
      expect(response.status()).toBeLessThan(500);
    });
  }
});

// ---------------------------------------------------------------------------
// The refusal on /login
// ---------------------------------------------------------------------------
test("a refused Google sign-in shows the not-allowed message", async ({
  page,
}) => {
  const query = new URLSearchParams({
    error: "access_denied",
    error_code: "unexpected_failure",
    error_description: AUTH_HOOK_REFUSAL,
  });
  await page.goto(`/auth/callback?${query}`);
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/login" &&
      url.searchParams.get("error") === "not_allowed",
  );
  await expect(
    page
      .getByRole("main")
      .getByRole("alert")
      .filter({ hasText: "This account cannot sign in to Kiganto OS" }),
  ).toBeVisible();
});

// ---------------------------------------------------------------------------
// Security headers (P1-T27). scripts/smoke-app.mjs checks the same on staging.
// ---------------------------------------------------------------------------
test("the sign-in page and a redirect to it carry the security headers", async ({
  request,
}) => {
  for (const path of ["/login", "/brands"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    const headers = response.headers();
    expect(headers["content-security-policy"], path).toContain(
      "frame-ancestors 'none'",
    );
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headers["x-powered-by"], path).toBeUndefined();
  }
});

// ---------------------------------------------------------------------------
// The test sign-in (local and CI only)
// ---------------------------------------------------------------------------
test.describe("the test sign-in", () => {
  test("is a 404 page where it is switched off", async ({ page }) => {
    test.skip(TEST_SIGN_IN_ON, "switched on in this run");
    const response = await page.goto("/login/test");
    expect(response?.status()).toBe(404);
    await expect(page.getByLabel("Password")).toHaveCount(0);
  });

  test.describe("where it is switched on", () => {
    test.skip(
      !TEST_SIGN_IN_ON || !haveAccounts,
      "needs KIGANTO_TEST_SIGN_IN=on, Supabase and E2E_TEST_PASSWORD",
    );

    test("refuses an address that is not on the test domain", async ({
      page,
    }) => {
      await page.goto("/login/test");
      await page
        .getByLabel("Test account email")
        .fill("asha@kigantoglobal.com");
      await page.getByLabel("Password").fill(TEST_PASSWORD);
      await page
        .getByRole("button", { name: "Sign in with a test account" })
        .click();
      await expect(
        page.getByRole("main").getByRole("alert").filter({
          hasText: "ending in @kigantoglobal.test",
        }),
      ).toBeVisible();
      await expect(page).toHaveURL((url) => url.pathname === "/login/test");
    });

    test("gives one plain answer for a wrong password", async ({ page }) => {
      await page.goto("/login/test");
      await page
        .getByLabel("Test account email")
        .fill("kavya.test@kigantoglobal.test");
      await page.getByLabel("Password").fill(`Wrong-${randomUUID()}`);
      await page
        .getByRole("button", { name: "Sign in with a test account" })
        .click();
      await expect(
        page.getByRole("main").getByRole("alert").filter({
          hasText: "That test account and password did not work.",
        }),
      ).toBeVisible();
    });
  });
});

// ---------------------------------------------------------------------------
// Exit: access ends within a minute (docs/02 F1, F24)
// ---------------------------------------------------------------------------
// Fixture people of this file only. No pgTAP file uses these ids (checked
// with grep over supabase/tests), and every test removes its rows at the end,
// so `supabase test db` still passes on the same database after e2e.
const EXIT_PERSON = "e2e06000-0000-4000-8000-000000000001";
const EXIT_EMAIL = "e2e.exit@kigantoglobal.test";
const LAST_DAY_PERSON = "e2e06000-0000-4000-8000-000000000002";
const LAST_DAY_EMAIL = "e2e.lastday@kigantoglobal.test";
const PAST_EXIT_PERSON = "e2e06000-0000-4000-8000-000000000003";
const PAST_EXIT_EMAIL = "e2e.pastexit@kigantoglobal.test";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Removes a fixture person and their test account (local database only). */
function removeFixture(person: string, email: string) {
  localSql(
    `delete from public.people where id = :'person';
     delete from auth.users where lower(email) = :'email';`,
    { person, email },
  );
}

/** Stands in for a first Google sign-in: a verified Google identity row, which the linking trigger turns into people.auth_user_id. */
function addGoogleIdentity(userId: string, email: string) {
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user: userId, email },
  );
}

// ---------------------------------------------------------------------------
// A linked person: the deep link after sign-in, and signing out elsewhere
// ---------------------------------------------------------------------------
// Signing in while linked writes an audit_log sign_in row with the person as
// actor. audit_log is append-only with a foreign key to people, so this
// fixture's people row stays, unlinked, once such a run has happened; the test
// account, its identity and the link always go, so a second run on the same
// database starts the same way.
const LINKED_PERSON = "e2e06000-0000-4000-8000-000000000004";
const LINKED_EMAIL = "e2e.linked@kigantoglobal.test";
const LINKED_NAME = "E2E Linked Fixture";
// An employee who observes one seeded brand, so there is a real page to land on.
const LINKED_BRAND = {
  id: "b0000000-0000-4000-8000-000000000005",
  slug: "placeholder-fitness",
  name: "Placeholder Fitness",
};

function unlinkFixture(person: string, email: string) {
  localSql(
    `delete from public.brand_members where person_id = :'person';
     update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person' or record_id = :'person');`,
    { person, email },
  );
}

async function testSignIn(page: Page, next: string) {
  await page.goto(`/login/test?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Test account email").fill(LINKED_EMAIL);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
}

test.describe("a linked person", () => {
  test.skip(
    !TEST_SIGN_IN_ON || !haveAccounts || !isLocalDatabase(DATABASE_URL),
    "needs KIGANTO_TEST_SIGN_IN=on, Supabase, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // Both tests use the one fixture person.
  test.describe.configure({ mode: "default" });

  test.beforeEach(async ({ request }) => {
    unlinkFixture(LINKED_PERSON, LINKED_EMAIL); // a run that stopped half-way leaves nothing behind
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, employment_status)
       select :'person', :'email', :'name', :'name', 'employee', u.id, 'active'
       from public.business_units u where u.code = 'management'
       on conflict (id) do update
         set employment_status = 'active', exit_on = null, auth_user_id = null;
       insert into public.brand_members (brand_id, person_id, role_on_brand, from_date)
       values (:'brand', :'person', 'observer', current_date - 1);`,
      {
        person: LINKED_PERSON,
        email: LINKED_EMAIL,
        name: LINKED_NAME,
        brand: LINKED_BRAND.id,
      },
    );
    await ensureTestAccount(request, LINKED_EMAIL);
    const userId = localSql(
      `select id from auth.users where lower(email) = :'email';`,
      { email: LINKED_EMAIL },
    );
    expect(userId).toMatch(UUID);
    addGoogleIdentity(userId, LINKED_EMAIL);
    expect(
      localSql(`select auth_user_id from public.people where id = :'person';`, {
        person: LINKED_PERSON,
      }),
    ).toBe(userId);
  });

  test.afterEach(() => unlinkFixture(LINKED_PERSON, LINKED_EMAIL));

  test("signs in and lands on the deep link, with the page's own content", async ({
    page,
  }) => {
    await testSignIn(page, `/brands/${LINKED_BRAND.slug}?tab=history`);
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/brands/${LINKED_BRAND.slug}` &&
        url.search === "?tab=history",
    );
    await expect(
      page.getByRole("heading", { level: 1, name: LINKED_BRAND.name }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 2, name: "Timeline" }),
    ).toBeVisible();
  });

  test("signed out from another device: the old cookies reach /no-access with no names, menu or search results", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await testSignIn(page, "/brands");
    await expect(
      page.getByRole("heading", { level: 1, name: "Brands" }),
    ).toBeVisible();
    await expect(page.getByRole("banner")).toContainText(LINKED_NAME);

    // Another device: its own session, then "sign out everywhere" through the Auth API.
    const grant = await passwordGrant(request, LINKED_EMAIL);
    expect(grant.status()).toBe(200);
    const { access_token: other } = (await grant.json()) as {
      access_token: string;
    };
    const out = await request.post(
      `${SUPABASE_URL}/auth/v1/logout?scope=global`,
      { headers: authHeaders(other), failOnStatusCode: false },
    );
    expect(out.status()).toBe(204);

    // Search on the page that is still open finds nothing any more. (The
    // first press can land before the page has hydrated, so press again.)
    const palette = page.getByRole("dialog", { name: "Search" });
    await expect(async () => {
      if (!(await palette.isVisible())) await page.keyboard.press("Control+k");
      await expect(palette).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
    await palette.getByRole("combobox").fill(LINKED_BRAND.name);
    await page.waitForTimeout(2_000);
    await expect(page.getByRole("group", { name: "Brands" })).toHaveCount(0);

    // The browser still sends its old cookies (the token has not expired).
    expect((await page.context().cookies()).length).toBeGreaterThan(0);
    const bodies: Promise<string>[] = [];
    page.on("response", (response) => {
      if (response.url().startsWith(new URL(page.url()).origin))
        bodies.push(response.text().catch(() => ""));
    });
    for (const path of ["/", "/brands", `/brands/${LINKED_BRAND.slug}`]) {
      await page.goto(path);
      await expect(page).toHaveURL((url) => url.pathname === "/no-access");
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: "This account has no access yet",
        }),
      ).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(
        0,
      );
      await expect(page.getByRole("button", { name: "Search" })).toHaveCount(0);
    }
    await page.keyboard.press("Control+k");
    await expect(page.getByRole("dialog", { name: "Search" })).toHaveCount(0);
    const all = (await Promise.all(bodies)).join("\n");
    expect(all.length).toBeGreaterThan(0);
    for (const name of [LINKED_NAME, LINKED_BRAND.name])
      expect(all.includes(name), `${name} was sent`).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Exit
// ---------------------------------------------------------------------------
test.describe("an exited person", () => {
  test.skip(
    !haveAccounts || !isLocalDatabase(DATABASE_URL),
    "needs Supabase, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.afterEach(() => removeFixture(EXIT_PERSON, EXIT_EMAIL));

  test("loses access within one minute", async ({ request }) => {
    test.setTimeout(120_000);

    // Fixture: a fictional person of our own, active and unlinked, and no old account.
    localSql(
      `delete from auth.users where lower(email) = :'email';
       insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
       select :'person', :'email', 'E2E Exit Fixture', 'employee', u.id, 'active'
       from public.business_units u where u.code = 'management'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      { person: EXIT_PERSON, email: EXIT_EMAIL },
    );

    // The hook lets the test account be made: known person, test domain.
    const created = await signUp(request, EXIT_EMAIL, TEST_PASSWORD);
    expect(created.status()).toBe(200);
    const userId = localSql(
      `select id from auth.users where lower(email) = :'email';`,
      {
        email: EXIT_EMAIL,
      },
    );
    expect(userId).toMatch(UUID);

    // Signed in before the link is made: a sign-in of a linked person writes
    // an audit_log sign_in row with the person as actor, and audit_log is
    // append-only with a foreign key to people, so such a fixture could never
    // be removed. The token works the same once the link exists.
    const grant = await passwordGrant(request, EXIT_EMAIL);
    expect(grant.status()).toBe(200);
    const { access_token: accessToken, refresh_token: refreshToken } =
      (await grant.json()) as { access_token: string; refresh_token: string };

    // The test sign-in never links. Stand in for a first Google sign-in with
    // the account's OWN address (the one case where the linking trigger
    // accepts a test account that has a password).
    addGoogleIdentity(userId, EXIT_EMAIL);
    expect(
      localSql(`select auth_user_id from public.people where id = :'person';`, {
        person: EXIT_PERSON,
      }),
    ).toBe(userId);

    // me() answers with the person.
    const me = () =>
      request.post(`${SUPABASE_URL}/rest/v1/rpc/me`, {
        headers: authHeaders(accessToken),
        data: {},
        failOnStatusCode: false,
      });
    const before = await me();
    expect(before.status()).toBe(200);
    expect(
      ((await before.json()) as { person?: { id?: string } }).person?.id,
    ).toBe(EXIT_PERSON);

    // HR marks the exit.
    const exitedAt = Date.now();
    localSql(
      `update public.people set employment_status = 'exited', exit_on = work.local_date(now()) where id = :'person';`,
      { person: EXIT_PERSON },
    );

    // Within a minute: no person behind the token, the session is gone, the refresh is refused.
    await expect
      .poll(async () => (await (await me()).text()).trim(), { timeout: 60_000 })
      .toBe("null");
    await expect
      .poll(
        async () =>
          (
            await request.get(`${SUPABASE_URL}/auth/v1/user`, {
              headers: authHeaders(accessToken),
              failOnStatusCode: false,
            })
          ).status(),
        { timeout: 60_000 },
      )
      .toBeGreaterThanOrEqual(401);
    const refreshed = await request.post(
      `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
      {
        headers: authHeaders(),
        data: { refresh_token: refreshToken },
        failOnStatusCode: false,
      },
    );
    expect(refreshed.status()).toBeGreaterThanOrEqual(400);
    expect(refreshed.status()).toBeLessThan(500);
    expect(Date.now() - exitedAt).toBeLessThan(60_000);

    // And a fresh sign-in is refused (banned).
    expect(
      (await passwordGrant(request, EXIT_EMAIL)).status(),
    ).toBeGreaterThanOrEqual(400);
  });
});

test.describe("a person whose exit_on has passed", () => {
  test.skip(
    !haveAccounts || !isLocalDatabase(DATABASE_URL),
    "needs Supabase, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.afterEach(() => {
    removeFixture(LAST_DAY_PERSON, LAST_DAY_EMAIL);
    removeFixture(PAST_EXIT_PERSON, PAST_EXIT_EMAIL);
  });

  test("loses access after the last working day and gets it back when exit_on moves", async ({
    request,
  }) => {
    test.setTimeout(120_000);

    // Fixture: two people on notice who are not marked exited. One's last
    // working day (exit_on) is today in IST, the other's was yesterday.
    localSql(
      `delete from auth.users where lower(email) in (:'email', :'past_email');
       insert into public.people (id, work_email, full_name, role, unit_id, employment_status, exit_on)
       select v.id::uuid, v.email, v.name, 'employee', u.id, 'notice', work.local_date(now()) + v.off
       from (values (:'person', :'email', 'E2E Last Day Fixture', 0),
                    (:'past', :'past_email', 'E2E Past Exit Fixture', -1)) v(id, email, name, off)
       cross join public.business_units u where u.code = 'management'
       on conflict (id) do update
         set employment_status = 'notice', exit_on = excluded.exit_on, auth_user_id = null;`,
      {
        person: LAST_DAY_PERSON,
        email: LAST_DAY_EMAIL,
        past: PAST_EXIT_PERSON,
        past_email: PAST_EXIT_EMAIL,
      },
    );

    // Whose exit_on has passed cannot get an account: the hook's one refusal.
    const refused = await signUp(request, PAST_EXIT_EMAIL, TEST_PASSWORD);
    expect(refused.status()).toBe(403);
    expect(await refused.text()).toContain(AUTH_HOOK_REFUSAL);

    // On the last working day itself: account, link, sign-in, me().
    expect(
      (await signUp(request, LAST_DAY_EMAIL, TEST_PASSWORD)).status(),
    ).toBe(200);
    const userId = localSql(
      `select id from auth.users where lower(email) = :'email';`,
      { email: LAST_DAY_EMAIL },
    );
    expect(userId).toMatch(UUID);
    const signIn = async () => {
      const grant = await passwordGrant(request, LAST_DAY_EMAIL);
      expect(grant.status()).toBe(200);
      return (await grant.json()) as {
        access_token: string;
        refresh_token: string;
      };
    };
    const meFor = async (accessToken: string) =>
      (
        await (
          await request.post(`${SUPABASE_URL}/rest/v1/rpc/me`, {
            headers: authHeaders(accessToken),
            data: {},
            failOnStatusCode: false,
          })
        ).text()
      ).trim();
    // Signed in before the link is made, as in the exit test above, so the
    // fixture leaves no audit_log row that names it and can be removed.
    const first = await signIn();
    addGoogleIdentity(userId, LAST_DAY_EMAIL);
    expect(
      (
        JSON.parse(await meFor(first.access_token)) as {
          person?: { id?: string };
        }
      ).person?.id,
    ).toBe(LAST_DAY_PERSON);

    // The IST midnight after the last working day. Nothing is written when
    // it passes, so stand in for it by moving exit_on to yesterday with the
    // exit trigger held off inside one transaction (no other session ever
    // sees it off). HR has not marked the exit.
    localSql(
      `begin;
       alter table public.people disable trigger kiganto_end_sessions_on_exit;
       update public.people set exit_on = work.local_date(now()) - 1 where id = :'person';
       alter table public.people enable trigger kiganto_end_sessions_on_exit;
       commit;`,
      { person: LAST_DAY_PERSON },
    );

    // At once, with no job run yet: the same token reaches no person.
    expect(await meFor(first.access_token)).toBe("null");

    // The sweep (the P1-T12 cron job) ends the session and the refresh token,
    // without a ban.
    expect(
      localSql(
        `select count(*) from public.revoke_exited_sessions() where person_id = :'person';`,
        { person: LAST_DAY_PERSON },
      ),
    ).toBe("1");
    expect(
      (
        await request.get(`${SUPABASE_URL}/auth/v1/user`, {
          headers: authHeaders(first.access_token),
          failOnStatusCode: false,
        })
      ).status(),
    ).toBeGreaterThanOrEqual(401);
    const refreshed = await request.post(
      `${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`,
      {
        headers: authHeaders(),
        data: { refresh_token: first.refresh_token },
        failOnStatusCode: false,
      },
    );
    expect(refreshed.status()).toBeGreaterThanOrEqual(400);
    expect(refreshed.status()).toBeLessThan(500);
    expect(
      localSql(
        `select banned_until is null from auth.users where id = :'user';`,
        { user: userId },
      ),
    ).toBe("t");

    // A new sign-in still gets a session, but it reaches no person.
    const second = await signIn();
    expect(await meFor(second.access_token)).toBe("null");

    // HR moves exit_on forward: access comes back by itself, nothing to unban.
    // Checked with the session that is still open (a new sign-in would leave
    // an audit_log sign_in row naming the fixture).
    localSql(
      `update public.people set exit_on = work.local_date(now()) + 7 where id = :'person';`,
      { person: LAST_DAY_PERSON },
    );
    expect(
      (
        JSON.parse(await meFor(second.access_token)) as {
          person?: { id?: string };
        }
      ).person?.id,
    ).toBe(LAST_DAY_PERSON);
  });
});
