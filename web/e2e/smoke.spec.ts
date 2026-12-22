import { expect, test, type Page } from "@playwright/test";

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
    page.getByRole("heading", { level: 1, name: "Kiganto OS" }),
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
