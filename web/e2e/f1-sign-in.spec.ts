import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { AUTH_HOOK_REFUSAL } from "../src/lib/supabase/routes";

// F1 sign-in (P1-T06), against local Supabase in CI.
//
// Settings (names only; values come from the CI job, never from this file):
//   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY  as for the app
//   KIGANTO_TEST_SIGN_IN=on   switches /login/test on (build and runtime)
//   E2E_TEST_PASSWORD         password for the fictional test accounts (CI makes one per run)
//   E2E_DATABASE_URL          local database only (from `supabase status`), for the exit test's
//                             fixture: it stands in for Google (adds a verified Google identity)
//                             and for HR (marks the person exited). Refused unless the host is local.
//   E2E_PSQL                  optional: the psql command as a JSON array, for machines without a
//                             psql client, e.g. ["docker","exec","-i","<db container>","psql"] (the
//                             URL is then as seen from inside the container). Default: ["psql"].
// Groups skip themselves when what they need is not set, so the file also runs without Supabase.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";

const haveSupabase = SUPABASE_URL !== "" && PUBLISHABLE_KEY !== "";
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
// The staging-only test sign-in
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

    test("signs a test account in and goes to the deep link", async ({
      page,
      request,
    }) => {
      const email = "jai.test@kigantoglobal.test";
      await ensureTestAccount(request, email);
      await page.goto("/login/test?next=%2Fbrands%3Fthread%3D42");
      await page.getByLabel("Test account email").fill(email);
      await page.getByLabel("Password").fill(TEST_PASSWORD);
      await page
        .getByRole("button", { name: "Sign in with a test account" })
        .click();
      await expect(page).toHaveURL(
        (url) => url.pathname === "/brands" && url.search === "?thread=42",
      );
    });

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
const EXIT_PERSON = "a0000000-0000-4000-8000-0000000000e1";
const EXIT_EMAIL = "e2e.exit@kigantoglobal.test";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isLocalDatabase(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "127.0.0.1" || host === "localhost";
  } catch {
    return false;
  }
}

function psqlCommand(): string[] {
  const raw = process.env.E2E_PSQL;
  if (!raw) return ["psql"];
  const parsed: unknown = JSON.parse(raw);
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    !parsed.every((part) => typeof part === "string")
  ) {
    throw new Error("E2E_PSQL must be a JSON array of strings.");
  }
  return parsed as string[];
}

/** Runs SQL on the LOCAL database as its owner. Values go in as psql variables, never spliced. */
function localSql(sql: string, vars: Record<string, string> = {}): string {
  if (!isLocalDatabase(DATABASE_URL)) {
    throw new Error("E2E_DATABASE_URL must point at the local database.");
  }
  const args = [DATABASE_URL, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"];
  for (const [name, value] of Object.entries(vars))
    args.push("-v", `${name}=${value}`);
  const [command = "psql", ...prefix] = psqlCommand();
  return execFileSync(command, [...prefix, ...args], {
    input: sql,
    encoding: "utf8",
  }).trim();
}

test.describe("an exited person", () => {
  test.skip(
    !haveAccounts || !isLocalDatabase(DATABASE_URL),
    "needs Supabase, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test("loses access within one minute", async ({ request }) => {
    test.setTimeout(120_000);

    // Fixture: a fictional person of our own, active and unlinked, and no old account.
    localSql(
      `insert into public.people (id, work_email, full_name, role, unit_id, employment_status)
       select :'person', :'email', 'E2E Exit Fixture', 'employee', u.id, 'active'
       from public.business_units u where u.code = 'management'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;
       delete from auth.users where lower(email) = :'email';`,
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

    // The test sign-in never links. Stand in for a first Google sign-in: a verified
    // Google identity row, which the linking trigger turns into people.auth_user_id.
    localSql(
      `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
       values ('e2e-' || :'user', :'user'::uuid,
               jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e-' || :'user',
                                  'email', :'email', 'email_verified', true),
               'google', now(), now(), now());`,
      { user: userId, email: EXIT_EMAIL },
    );
    expect(
      localSql(`select auth_user_id from public.people where id = :'person';`, {
        person: EXIT_PERSON,
      }),
    ).toBe(userId);

    // Signed in: me() answers with the person.
    const grant = await passwordGrant(request, EXIT_EMAIL);
    expect(grant.status()).toBe(200);
    const { access_token: accessToken, refresh_token: refreshToken } =
      (await grant.json()) as { access_token: string; refresh_token: string };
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
      `update public.people set employment_status = 'exited', exit_on = current_date where id = :'person';`,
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
