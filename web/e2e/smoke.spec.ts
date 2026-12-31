import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";

// Signed-out behaviour (P1-T06a). These run with or without the Supabase
// settings and never need Supabase to be reachable: with no session cookie
// the proxy decides without calling it.

/**
 * Alerts on the sign-in page itself. Next.js also renders a hidden route
 * announcer with role="alert", so a bare getByRole("alert") is not enough.
 */
function signInAlerts(page: Page) {
  return page.getByRole("main").getByRole("alert");
}

test("a signed-out visit to / lands on the sign-in page", async ({
  page,
  baseURL,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(
    (url) =>
      url.host === new URL(baseURL ?? "").host &&
      url.pathname === "/login" &&
      url.search === "",
  );
  await expect(page).toHaveTitle("Kiganto OS");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Sign in with your company email",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Sign in with Google" }),
  ).toBeVisible();
});

test("/login is reachable signed out", async ({ page }) => {
  const response = await page.goto("/login");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL((url) => url.pathname === "/login");
});

test("a signed-out deep link keeps its path for after sign-in", async ({
  page,
}) => {
  await page.goto("/brands/demo-foods?thread=42");
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/login" &&
      url.searchParams.get("next") === "/brands/demo-foods?thread=42",
  );
});

test("the auth callback without a code shows a plain error", async ({
  page,
  baseURL,
}) => {
  await page.goto("/auth/callback");
  // Same host as requested: Next.js reports 127.0.0.1 as localhost, and a
  // host change would leave the session cookie behind.
  await expect(page).toHaveURL(
    (url) =>
      url.host === new URL(baseURL ?? "").host &&
      url.pathname === "/login" &&
      url.searchParams.get("error") === "missing_code" &&
      !url.searchParams.has("next"),
  );
  await expect(
    signInAlerts(page).filter({
      hasText: "the link back from Google was incomplete",
    }),
  ).toBeVisible();
});

test("the auth callback with a bad code shows a plain error", async ({
  page,
  baseURL,
}) => {
  await page.goto("/auth/callback?code=not-a-real-code");
  // exchange_failed with the Supabase settings; not_configured without them,
  // where the page's own notice explains it.
  await expect(page).toHaveURL(
    (url) =>
      url.host === new URL(baseURL ?? "").host &&
      url.pathname === "/login" &&
      ["exchange_failed", "not_configured"].includes(
        url.searchParams.get("error") ?? "",
      ),
  );
  await expect(
    signInAlerts(page).filter({
      hasText: /Sign-in did not finish|Sign-in is not set up/,
    }),
  ).toBeVisible();
});

// Sign-out (security review L-2, QA N-1): only a POST from a page of this app
// signs out. These also need no Supabase: a refused POST never reaches it.

/** The form SignOutButton renders (src/app/auth/signout/sign-out-button.tsx). */
function signOutForm(action: string) {
  return `<form action="${action}" method="post"><button type="submit">Sign out</button></form>`;
}

async function submitSignOut(page: Page): Promise<Response> {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/auth/signout" &&
        r.request().method() === "POST",
    ),
    page.getByRole("button", { name: "Sign out" }).click(),
  ]);
  return response;
}

/**
 * A session cookie as @supabase/ssr writes it, holding JSON but no session
 * (so no Supabase call). With the settings present, anything that loads the
 * session would clear it, so it shows that a refused sign-out leaves it be.
 */
const TEST_COOKIE = {
  name: "sb-127-auth-token",
  value: `base64-${Buffer.from('{"not":"a session"}').toString("base64url")}`,
};

async function sessionCookie(context: BrowserContext, origin: string) {
  return (await context.cookies(origin)).find(
    (cookie) => cookie.name === TEST_COOKIE.name,
  );
}

test("the sign-out form works from a page of the app", async ({
  page,
  baseURL,
}) => {
  const app = new URL(baseURL ?? "").origin;
  await page.goto("/login");
  // P1-T08 puts SignOutButton in the top bar; until then no page shows it,
  // so the test adds the same form to a page of the app.
  await page.evaluate((html) => {
    document.body.insertAdjacentHTML("beforeend", html);
  }, signOutForm("/auth/signout"));

  const response = await submitSignOut(page);
  const sent = await response.request().allHeaders();
  expect(sent["origin"]).toBe(app);
  expect(sent["sec-fetch-site"]).toBe("same-origin");
  expect(response.status()).toBe(303);
  const answer = await response.allHeaders();
  expect(answer["location"]).toBe("/login");
  expect(answer["cache-control"]).toContain("no-store");
  await expect(page).toHaveURL(
    (url) => url.origin === app && url.pathname === "/login",
  );
});

for (const { label, origin, site } of [
  {
    label: "another site",
    origin: "http://evil.example",
    site: "cross-site",
  },
  {
    // Same site, another origin: the Lax session cookie is sent, so only the
    // origin check stops this one.
    label: "another port on the same host",
    origin: "http://127.0.0.1:3999",
    site: "same-site",
  },
]) {
  test(`sign-out refuses a form posted from ${label}`, async ({
    page,
    context,
    baseURL,
  }) => {
    const app = new URL(baseURL ?? "").origin;
    await context.addCookies([{ ...TEST_COOKIE, url: app }]);
    // Stand-in for the other page: Playwright serves it, the POST is real.
    await page.route(`${origin}/**`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Other page</title>${signOutForm(`${app}/auth/signout`)}`,
      }),
    );
    await page.goto(`${origin}/`);
    // Stop intercepting, so the POST goes out exactly as the browser sends it.
    await page.unrouteAll();

    const response = await submitSignOut(page);
    const sent = await response.request().allHeaders();
    expect(sent["origin"]).toBe(origin);
    expect(sent["sec-fetch-site"]).toBe(site);
    expect(response.status()).toBe(403);
    expect((await response.allHeaders())["set-cookie"]).toBeUndefined();
    expect(await sessionCookie(context, app)).toMatchObject(TEST_COOKIE);
  });
}

test("sign-out refuses a POST without Origin or Sec-Fetch-Site", async ({
  page,
  context,
  baseURL,
}) => {
  const app = new URL(baseURL ?? "").origin;
  await context.addCookies([{ ...TEST_COOKIE, url: app }]);
  const response = await page.request.post("/auth/signout", {
    maxRedirects: 0,
  });
  expect(response.status()).toBe(403);
  expect(response.headers()["set-cookie"]).toBeUndefined();
  expect(await sessionCookie(context, app)).toMatchObject(TEST_COOKIE);
});
