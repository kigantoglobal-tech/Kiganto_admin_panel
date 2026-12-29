import {
  type APIRequestContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";
import { expectNothingOverlaps } from "./helpers/overlap";

// Back and forward (docs/09 §2): one always lands where one was, with the
// focus on the row one came from. And nothing on a page lies over something
// else, measured in the browser at five widths.
//
// It only looks: nothing is saved. The Founder of supabase/seed.sql signs in
// (and the Business Head after the Founder in one test),
// as in shell.spec.ts; identity ids start with "e2eback-", and the account is
// gone again at the end. page.goBack() is what Alt+Left and the button of the
// browser do; a headless browser has no such key of its own.
//
// Settings (names only), as shell.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local
// only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only).

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";

requireLocalSupabaseUrl(SUPABASE_URL);
const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  process.env.KIGANTO_TEST_SIGN_IN === "on" &&
  isLocalDatabase(process.env.E2E_DATABASE_URL ?? "");

const FOUNDER = {
  person: "a0000000-0000-4000-8000-000000000001",
  email: "asha.test@kigantoglobal.test",
};
/** Somebody else, for the same tab. */
const NEXT = {
  person: "a0000000-0000-4000-8000-000000000002",
  email: "bharat.test@kigantoglobal.test",
};
const TASKS = "/tasks?view=team&show=all&sort=-due";

function unlink(who = FOUNDER) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2eback-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    who,
  );
}

async function signIn(page: Page, request: APIRequestContext, who = FOUNDER) {
  unlink(who); // a run that stopped half-way leaves nothing behind
  const made = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
    },
    data: { email: who.email, password: TEST_PASSWORD },
  });
  expect(made.ok()).toBe(true);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     select 'e2eback-' || id, id,
            jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2eback-' || id,
                               'email', :'email', 'email_verified', true),
            'google', now(), now(), now()
       from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(
    page.locator("[data-home-page]").getByRole("heading", { level: 1 }),
  ).toBeVisible();
}

const heading = (page: Page) =>
  page.getByRole("heading", { level: 1 }).filter({ visible: true });
const height = (page: Page) => page.evaluate(() => Math.round(scrollY));

/** The browser's Back. When a window keeps the page, there is nothing to wait for. */
const back = (page: Page) =>
  page.goBack({ timeout: 1_500 }).catch(() => undefined);

/** The link to the last task of the list, in the middle of the window. */
async function lastTask(page: Page) {
  const links = page
    .locator('#main table a[href^="/tasks/KG-"]')
    .filter({ visible: true });
  await expect(links.first()).toBeVisible();
  const link = links.last();
  await link.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const href = (await link.getAttribute("href")) ?? "";
  // The place is written down with the next frame.
  await page.waitForTimeout(200);
  return {
    href,
    link: page.locator(`#main a[href="${href}"]`).filter({ visible: true }),
  };
}

test.describe("back and forward", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });
  test.setTimeout(120_000);
  test.beforeEach(async ({ page, request }) => {
    // Low, so that a short list has something to scroll.
    await page.setViewportSize({ width: 1280, height: 480 });
    await signIn(page, request);
  });
  test.afterEach(() => unlink());

  test("by keyboard from a sorted list into a task, back, forward, and after a reload", async ({
    page,
  }) => {
    await page.goto(TASKS);
    const { href, link } = await lastTask(page);
    const y = await height(page);
    expect(y).toBeGreaterThan(0);
    await link.first().focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(href);
    await expect.poll(() => height(page)).toBe(0);

    await back(page);
    await expect(page).toHaveURL(TASKS);
    await expect(link.first()).toBeFocused();
    await expect(link.first()).toBeInViewport();
    await page.goForward();
    await expect(page).toHaveURL(href);
    await page.reload();
    await expect(heading(page)).toBeVisible();
    await back(page);
    await expect(page).toHaveURL(TASKS);
    await expect(link.first()).toBeFocused({ timeout: 10_000 });
    await expect(link.first()).toBeInViewport();
    // Backspace, Escape and the arrows leave the page alone.
    for (const key of ["Backspace", "Escape", "ArrowLeft", "ArrowRight"])
      await page.keyboard.press(key);
    await expect(page).toHaveURL(TASKS);
  });

  test("two brands, their tabs, and back step by step: always the right one", async ({
    page,
  }) => {
    const brand = (slug: string) =>
      page.locator(`#main a[href="/brands/${slug}"]`).filter({ visible: true });
    const tab = (name: string) =>
      page
        .locator(`#main nav a[href*="tab=${name}"]`)
        .filter({ visible: true })
        .first();
    await page.goto("/brands");
    await brand("demo-foods").first().click();
    await expect(heading(page)).toHaveText("Demo Foods");
    await tab("history").click();
    await expect(page).toHaveURL("/brands/demo-foods?tab=history");

    // Another brand through the search.
    const search = page.getByRole("dialog", { name: "Search" });
    await page.keyboard.press("Control+k");
    await search.getByRole("combobox").fill("Mock Motors");
    await expect(
      search.getByRole("option", { name: /^Mock Motors/ }).first(),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(heading(page)).toHaveText("Mock Motors");
    await tab("budget").click();
    await expect(page).toHaveURL("/brands/mock-motors?tab=budget");

    const way = [
      ["/brands/mock-motors", "Mock Motors"],
      ["/brands/demo-foods?tab=history", "Demo Foods"],
      ["/brands/demo-foods", "Demo Foods"],
      ["/brands", "Brands"],
    ];
    for (const [url, title] of way) {
      await back(page);
      await expect(page).toHaveURL(url);
      await expect(heading(page)).toHaveText(title);
    }
    await expect(brand("demo-foods").first()).toBeFocused();
    for (const [url, title] of way.slice(0, -1).reverse()) {
      await page.goForward();
      await expect(page).toHaveURL(url);
      await expect(heading(page)).toHaveText(title);
    }
  });

  test("Back closes a window first, and keeps what was typed in it", async ({
    page,
  }) => {
    await page.goto("/brands");
    await page.locator('#main a[href="/brands/demo-foods"]').first().click();
    await expect(heading(page)).toHaveText("Demo Foods");
    const remarks = page
      .locator("#main [data-badge]")
      .filter({ visible: true })
      .first();
    const chat = page.locator("[data-remark-window]");
    await remarks.click();
    await chat.getByRole("textbox").first().fill("half a remark");
    await back(page);
    await expect(chat).toBeHidden();
    await expect(page).toHaveURL("/brands/demo-foods");
    await remarks.click();
    await expect(chat.getByRole("textbox").first()).toHaveValue(
      "half a remark",
    );
    await chat.getByRole("textbox").first().fill("");
    await page.keyboard.press("Escape");
    await expect(chat).toBeHidden();
    await back(page);
    await expect(page).toHaveURL("/brands");
  });

  test("without a connection Back shows the page of before and the panel stays", async ({
    page,
    context,
  }) => {
    const menu = page.getByRole("navigation", { name: "Main", exact: true });
    const line = page.locator("[data-live-read]").filter({ visible: true });
    await page.goto("/tasks");
    await expect(heading(page)).toHaveText("Tasks");
    await menu.getByRole("link", { name: "Brands", exact: true }).click();
    await expect(heading(page)).toHaveText("Brands");
    await context.setOffline(true);
    await back(page);
    await expect(page).toHaveURL("/tasks");
    // Longer than a reading after Back takes to begin.
    await page.waitForTimeout(8_000);
    await expect(heading(page)).toHaveText("Tasks");
    await expect(line).toContainText("Not live");
    await context.setOffline(false);
    await expect(line).not.toContainText("Not live", { timeout: 40_000 });
  });

  test("the next person in the same tab gets nothing of the one before", async ({
    page,
    context,
    request,
  }) => {
    const kept = () =>
      page.evaluate(() => {
        window.dispatchEvent(new Event("pagehide"));
        return sessionStorage.getItem("kiganto.places") ?? "";
      });
    await page.goto("/tasks?view=team&q=E2EBACK");
    await expect(heading(page)).toHaveText("Tasks");
    expect(await kept()).toContain("E2EBACK");
    // The session ends without the Sign out button.
    await context.clearCookies();
    try {
      await signIn(page, request, NEXT);
      expect(await kept()).not.toContain("E2EBACK");
      const { href, link } = await (async () => {
        await page.goto("/tasks?view=team&show=all");
        return lastTask(page);
      })();
      await link.first().click();
      await expect(page).toHaveURL(href);
      await expect(
        page
          .getByRole("navigation", { name: "Breadcrumb" })
          .getByRole("link", { name: "Tasks" }),
      ).toHaveAttribute("href", "/tasks?view=team&show=all");
    } finally {
      unlink(NEXT);
    }
  });

  test("the path above a record and Cancel lead to where one was", async ({
    page,
  }) => {
    await page.goto(TASKS);
    const { href, link } = await lastTask(page);
    await link.first().click();
    await expect(page).toHaveURL(href);
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "Tasks" })
      .click();
    await expect(page).toHaveURL(TASKS);
    await expect(link.first()).toBeFocused();

    // N on a brand: a new task, and Cancel leads to the brand, not to the tasks.
    await page.goto("/brands/demo-foods?tab=history");
    await expect(heading(page)).toHaveText("Demo Foods");
    await expect(async () => {
      if (new URL(page.url()).pathname !== "/tasks/new")
        await page.keyboard.press("n");
      await expect(page).toHaveURL("/tasks/new", { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await page
      .locator("#main")
      .getByRole("link", { name: "Cancel", exact: true })
      .filter({ visible: true })
      .click();
    await expect(page).toHaveURL("/brands/demo-foods?tab=history");
  });

  test("nothing lies over something else, by day and by night", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    for (const path of [
      "/",
      TASKS,
      "/brands",
      "/brands/demo-foods",
      "/sales",
      "/agency/ads",
      "/kpis",
      "/people",
    ]) {
      await page.goto(path);
      await expect(heading(page).first()).toBeVisible();
      await page
        .waitForLoadState("networkidle", { timeout: 5_000 })
        .catch(() => undefined);
      for (const width of [1440, 1280, 1024, 768, 375]) {
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({
          colorScheme: width === 1024 ? "dark" : "light",
        });
        await page.waitForTimeout(300);
        await expectNothingOverlaps(page, `${path} at ${width} px`);
      }
    }
  });
});
