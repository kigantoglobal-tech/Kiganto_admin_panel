import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { roleLabel } from "../src/lib/enums";
import { type AppRole, flattenNav, navForRole } from "../src/lib/nav";
import { initialsOf } from "../src/components/layout/shell-types";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// The app shell (P1-T08), against local Supabase in CI.
//
// Each test signs a seeded, fictional person's test account in through the
// test sign-in (KIGANTO_TEST_SIGN_IN=on, never in production), checks that a
// session without a person lands on /no-access, then links the account to
// the person (a verified Google identity with the account's own address,
// which the linking trigger accepts) and checks the shell for that role.
//
// Settings (names only, as in f1-sign-in.spec.ts): NEXT_PUBLIC_SUPABASE_URL
// (local Supabase only: anything else fails this file before any test runs),
// NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
// E2E_SHELL_SCREENSHOTS=<folder> also saves desktop and mobile screenshots.
//
// Cleanup: every test unlinks its person (auth_user_id and first_sign_in_at
// back to null, as seeded) and deletes its test account and identity, so
// `supabase test db` still passes on the same database (seed_shape: no
// person is linked; auth_hook: Asha is not linked). The account signs in
// BEFORE the link exists, so no audit_log sign_in row is written. Identity
// ids start with "e2e08-"; F1 uses Jai and Kavya, so they are not used here.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const SCREENSHOTS = process.env.E2E_SHELL_SCREENSHOTS ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Test accounts are signed up at this URL: never anything but local Supabase.
requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  TEST_SIGN_IN_ON &&
  isLocalDatabase(DATABASE_URL);

interface Seeded {
  person: string;
  email: string;
  name: string;
  role: AppRole;
  department: string | null;
}

/** Seeded people (supabase/seed.sql): five roles, each with a different sidebar. */
const PEOPLE = {
  founder: {
    person: "a0000000-0000-4000-8000-000000000001",
    email: "asha.test@kigantoglobal.test",
    name: "Asha T.",
    role: "founder",
    department: "management",
  },
  accountManager: {
    person: "a0000000-0000-4000-8000-000000000008",
    email: "harish.test@kigantoglobal.test",
    name: "Harish T.",
    role: "account_manager",
    department: "account_management",
  },
  teamLead: {
    person: "a0000000-0000-4000-8000-000000000009",
    email: "isha.test@kigantoglobal.test",
    name: "Isha T.",
    role: "team_lead",
    department: "social_media",
  },
  finance: {
    person: "a0000000-0000-4000-8000-000000000013",
    email: "meera.test@kigantoglobal.test",
    name: "Meera T.",
    role: "finance",
    department: "finance",
  },
  portalAdmin: {
    person: "a0000000-0000-4000-8000-000000000014",
    email: "nikhil.test@kigantoglobal.test",
    name: "Nikhil T.",
    role: "portal_admin",
    department: null,
  },
} satisfies Record<string, Seeded>;

async function ensureTestAccount(request: APIRequestContext, email: string) {
  const response = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  if (response.ok()) return;
  const body = (await response.json()) as { error_code?: string };
  expect(body.error_code, `sign-up of ${email}`).toBe("user_already_exists");
}

async function signIn(page: Page, email: string) {
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
}

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(who: Seeded) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    {
      email: who.email,
    },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e08-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e08-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  expect(
    localSql(`select auth_user_id from public.people where id = :'person';`, {
      person: who.person,
    }),
  ).toBe(user);
}

function unlink(who: Seeded) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e08-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
}

/** Signs in (no person yet: /no-access), links, and opens the home page in the shell. */
async function openShellAs(
  page: Page,
  request: APIRequestContext,
  who: Seeded,
) {
  unlink(who); // a run that stopped half-way leaves nothing behind
  await ensureTestAccount(request, who.email);
  await signIn(page, who.email);
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "This account has no access yet",
    }),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);

  link(who);
  await page.goto("/");
  await expect(
    page.locator("[data-home-page]").getByRole("heading", { level: 1 }),
  ).toBeVisible();
}

/**
 * Ctrl+K, as a person would press it, again if nothing opened: the first
 * press can land before the page has hydrated and its key listener exists.
 */
async function openPalette(page: Page) {
  const palette = page.getByRole("dialog", { name: "Search" });
  await expect(async () => {
    if (!(await palette.isVisible())) await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await expect(palette.getByRole("combobox")).toBeFocused();
  return palette;
}

function hasSelectPolicy(table: string): boolean {
  return (
    localSql(
      `select count(*) from pg_policies where schemaname = 'public' and tablename = :'t' and cmd in ('SELECT', 'ALL');`,
      { t: table },
    ) !== "0"
  );
}

/** Waits for open and close transitions to finish (the More sheet slides up). */
async function settle(page: Page) {
  await page.waitForFunction(
    () =>
      document.querySelector("[data-starting-style], [data-ending-style]") ===
        null &&
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== "running" ||
            animation.effect?.getTiming().iterations === Infinity,
        ),
  );
}

async function screenshot(page: Page, name: string) {
  if (SCREENSHOTS === "") return;
  mkdirSync(SCREENSHOTS, { recursive: true });
  await settle(page);
  await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`) });
}

test.describe("the app shell", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // The tests share seeded people: one at a time, in one worker.
  test.describe.configure({ mode: "default" });

  for (const who of Object.values(PEOPLE) as Seeded[]) {
    test(`a ${who.role} sees only their modules`, async ({ page, request }) => {
      test.setTimeout(90_000);
      try {
        await openShellAs(page, request, who);

        const expected = flattenNav(
          navForRole(who.role, { department: who.department }),
        ).map((link) => link.href);
        const sidebar = page.getByRole("navigation", { name: "Main" });
        // The pages one needs least are behind "More" of their group. Again if
        // nothing opened: a click can land before the page has hydrated.
        for (const more of await sidebar
          .getByRole("button", { name: /^More in / })
          .all())
          await expect(async () => {
            if ((await more.getAttribute("aria-expanded")) !== "true")
              await more.click();
            await expect(more).toHaveAttribute("aria-expanded", "true", {
              timeout: 1_000,
            });
          }).toPass({ timeout: 15_000 });
        await expect(sidebar.getByRole("link")).toHaveCount(expected.length);
        const hrefs = await sidebar
          .getByRole("link")
          .evaluateAll((links) =>
            links.map((link) => link.getAttribute("href")),
          );
        expect(hrefs).toEqual(expected);
        await expect(
          sidebar.getByRole("link", { name: "Overview" }),
        ).toHaveAttribute("aria-current", "page");

        const header = page.getByRole("banner");
        await expect(header).toContainText(who.name);
        await expect(header).toContainText(roleLabel(who.role));
        await screenshot(page, `${who.role}-desktop`);

        // On a phone the sidebar becomes the bottom bar, and More lists the same pages.
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(sidebar).toBeHidden();
        const bar = page.getByRole("navigation", { name: "Quick links" });
        await expect(bar).toBeVisible();
        await screenshot(page, `${who.role}-mobile`);
        await bar.getByRole("button", { name: "More" }).click();
        const sheet = page.getByRole("dialog", { name: "All pages" });
        await expect(sheet).toBeVisible();
        const sheetHrefs = await sheet
          .getByRole("link")
          .evaluateAll((links) =>
            links.map((link) => link.getAttribute("href")),
          );
        expect(sheetHrefs).toEqual([...expected, "/settings"]);
        await screenshot(page, `${who.role}-mobile-more`);
      } finally {
        unlink(who);
      }
    });
  }

  test("the four branches: Kiganto Agency opens and closes, and each leads to its own page", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const who = PEOPLE.founder;
    try {
      await openShellAs(page, request, who);
      const menu = page.getByRole("navigation", { name: "Main", exact: true });
      const agency = menu.getByRole("button", { name: "Kiganto Agency" });
      const seo = menu.getByRole("link", { name: "SEO", exact: true });
      await expect(agency).toHaveAttribute("aria-expanded", "true");
      await expect(seo).toBeVisible();
      // Again if nothing closed: the first click can land before the page has hydrated.
      await expect(async () => {
        if (await seo.isVisible()) await agency.click();
        await expect(seo).toBeHidden({ timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      await agency.click();
      await expect(seo).toBeVisible();

      for (const [name, path, heading] of [
        ["Social media", "/agency/content", "Content calendar"],
        ["Kiganto Studio", "/studio", "Kiganto Studio"],
        ["Kiganto AI", "/ai", "Kiganto AI"],
        ["Kiganto Tech", "/tech", "Kiganto Tech"],
      ]) {
        const entry = menu.getByRole("link", { name, exact: true });
        await entry.click();
        await expect(page).toHaveURL((url) => url.pathname === path);
        await expect(
          page
            .getByRole("heading", { level: 1, name: heading, exact: true })
            .filter({ visible: true }),
        ).toBeVisible();
        await expect(entry).toHaveAttribute("aria-current", "page");
        await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
      }

      // The cards of the home have the same names in the same order.
      await page.goto("/");
      await expect(
        page
          .getByRole("list", { name: "Business units" })
          .getByRole("heading", { level: 3 }),
      ).toHaveText([
        "Kiganto Agency",
        "Kiganto Studio",
        "Kiganto AI",
        "Kiganto Tech",
      ]);
    } finally {
      unlink(who);
    }
  });

  test.describe("accessibility", () => {
    // axe goes in as an inline script: keep it working once P5-T01 adds a CSP.
    test.use({ bypassCSP: true });

    test("/ passes axe (WCAG 2.0 to 2.2, A and AA) at desktop and 375 px, by day and by night", async ({
      page,
      request,
    }) => {
      test.setTimeout(90_000);
      const who = PEOPLE.founder;
      try {
        await openShellAs(page, request, who);
        for (const viewport of [
          { width: 1280, height: 720 },
          { width: 375, height: 812 },
        ]) {
          await page.setViewportSize(viewport);
          for (const scheme of ["light", "dark"] as const) {
            // Nothing is saved on this device, so the theme follows the system.
            await page.emulateMedia({ colorScheme: scheme });
            await page.goto("/");
            await expect(
              page
                .locator("[data-home-page]")
                .getByRole("heading", { level: 1 }),
            ).toBeVisible();
            const night = expect(page.locator("html"));
            if (scheme === "dark") await night.toHaveClass(/(^|\s)dark(\s|$)/);
            else await night.not.toHaveClass(/(^|\s)dark(\s|$)/);
            await settle(page);
            await expectNoAxeViolations(
              page,
              `/ at ${viewport.width} px by ${scheme === "dark" ? "night" : "day"}`,
            );
          }
        }
      } finally {
        unlink(who);
      }
    });
  });

  test("an account without a person reads what happens next, and passes axe at desktop and 375 px", async ({
    page,
    request,
  }) => {
    const who = PEOPLE.finance;
    try {
      unlink(who);
      await ensureTestAccount(request, who.email);
      await signIn(page, who.email);
      await expect(page).toHaveURL((url) => url.pathname === "/no-access");
      await expect(
        page
          .getByRole("region", { name: "What happens next" })
          .getByRole("listitem"),
      ).toHaveCount(3);
      for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 812 });
        await expectNoAxeViolations(page, `/no-access at ${width} px`);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
      }
    } finally {
      unlink(who);
    }
  });

  test("the account menu signs out", async ({ page, request }) => {
    const who = PEOPLE.finance;
    try {
      await openShellAs(page, request, who);
      await page
        .getByRole("button", {
          name: `${initialsOf(who.name)}, account menu for ${who.name}`,
          exact: true,
        })
        .click();
      await page.getByRole("menuitem", { name: "Sign out" }).click();
      await expect(page).toHaveURL((url) => url.pathname === "/login");
    } finally {
      unlink(who);
    }
  });

  test.describe("the command palette", () => {
    test("opens with Ctrl+K and lists only the person's pages", async ({
      page,
      request,
    }) => {
      const who = PEOPLE.portalAdmin;
      try {
        await openShellAs(page, request, who);
        const palette = await openPalette(page);
        const pages = flattenNav(navForRole(who.role)).map(
          (link) => link.label,
        );
        // What everyone can do, then the pages of this role (docs/09 §3).
        await expect(
          palette
            .getByRole("option")
            .filter({ hasNotText: "New remark on this page" }),
        ).toHaveText(["Go to inbox", "Keyboard shortcuts", ...pages]);
        await palette.getByRole("combobox").fill("audit");
        await expect(palette.getByRole("option")).toHaveText(["Audit log"]);
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL((url) => url.pathname === "/admin/audit");
      } finally {
        unlink(who);
      }
    });

    const RECORDS = [
      {
        table: "brands",
        query: "Mock Motors",
        group: "Brands",
        text: "Mock Motors",
        href: "/brands/mock-motors",
      },
      {
        table: "tasks",
        query: "KG-1017",
        group: "Tasks",
        text: "KG-1017",
        href: "/tasks/KG-1017",
      },
      {
        table: "people",
        query: "Nikhil Test",
        group: "People",
        text: "Nikhil Test",
        href: "/people/a0000000-0000-4000-8000-000000000014",
      },
    ] as const;

    for (const record of RECORDS) {
      test(`finds the ${record.group.toLowerCase()} record "${record.query}" within the Account Manager's scope`, async ({
        page,
        request,
      }) => {
        test.skip(
          !hasSelectPolicy(record.table),
          `no select policy on ${record.table} yet (P1-T03 brands and people, P1-T04 tasks)`,
        );
        const who = PEOPLE.accountManager;
        try {
          await openShellAs(page, request, who);
          const palette = await openPalette(page);
          await palette.getByRole("combobox").fill(record.query);
          const option = palette
            .getByRole("group", { name: record.group })
            .getByRole("option")
            .filter({ hasText: record.text });
          await expect(option).toHaveCount(1);
          await option.click();
          await expect(page).toHaveURL((url) => url.pathname === record.href);
        } finally {
          unlink(who);
        }
      });
    }

    test("does not find a brand outside the person's scope", async ({
      page,
      request,
    }) => {
      test.skip(
        !hasSelectPolicy("brands"),
        "no select policy on brands yet (P1-T03)",
      );
      // docs/04 §1: the Portal Admin sees no business records.
      const who = PEOPLE.portalAdmin;
      try {
        await openShellAs(page, request, who);
        const palette = await openPalette(page);
        await palette.getByRole("combobox").fill("Mock Motors");
        await expect(palette.getByRole("status")).toHaveText(
          "Nothing found for “Mock Motors”.",
        );
        await expect(
          palette.getByRole("group", { name: "Brands" }),
        ).toHaveCount(0);
      } finally {
        unlink(who);
      }
    });
  });

  test("shortcuts open pages, list themselves and can be switched off", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const who = PEOPLE.teamLead;
    try {
      await openShellAs(page, request, who);
      const list = page.getByRole("dialog", { name: "Keyboard shortcuts" });
      // Again if nothing opened: the first press can land before hydration.
      await expect(async () => {
        if (!(await list.isVisible())) await page.keyboard.press("?");
        await expect(list).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      await expect(list).toContainText("New task");
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();

      await page.keyboard.press("g");
      await page.keyboard.press("b");
      await expect(page).toHaveURL((url) => url.pathname === "/brands");
      await page.keyboard.press("n");
      await expect(page).toHaveURL((url) => url.pathname === "/tasks/new");
      const way = page.getByRole("navigation", { name: "Breadcrumb" });
      await expect(way).toContainText("New");
      // A letter typed in a field stays a letter.
      const title = page.getByLabel("Title (required)");
      await title.fill("");
      await title.press("g");
      await title.press("h");
      await expect(title).toHaveValue("gh");
      await expect(page).toHaveURL((url) => url.pathname === "/tasks/new");

      await page.goto("/settings");
      await page
        .getByRole("checkbox", { name: /one-letter shortcuts/ })
        .click();
      await page.getByRole("heading", { level: 1 }).click();
      await page.keyboard.press("n");
      await expect(list).toBeHidden();
      await expect(page).toHaveURL((url) => url.pathname === "/settings");
    } finally {
      unlink(who);
    }
  });

  test("a saved view keeps the filters of a page, and can be taken away", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const who = PEOPLE.teamLead;
    const forget = () =>
      localSql(
        `delete from public.saved_views where person_id = :'person' and name like 'E2E08 %';`,
        { person: who.person },
      );
    try {
      forget();
      await openShellAs(page, request, who);
      await page.goto("/tasks?view=team&sort=-due");
      const views = page.getByRole("dialog", { name: "Saved views" });
      const button = page.getByRole("button", { name: "Saved views" });
      await expect(async () => {
        if (!(await views.isVisible())) await button.click();
        await expect(views).toBeVisible({ timeout: 1_000 });
      }).toPass({ timeout: 15_000 });
      await views.getByLabel("Save this view as").fill("E2E08 team");
      await views
        .getByRole("checkbox", { name: "Share with my department" })
        .check();
      await views.getByRole("button", { name: "Save", exact: true }).click();
      await expect(views.getByRole("status")).toHaveText(
        "Saved as E2E08 team.",
      );
      expect(
        localSql(
          `select filters ->> 'sort' || ' ' || shared from public.saved_views where person_id = :'person' and name = 'E2E08 team';`,
          { person: who.person },
        ),
      ).toBe("-due true");

      await page.goto("/tasks");
      await button.click();
      await views.getByRole("link", { name: /^E2E08 team/ }).click();
      await expect(page).toHaveURL(
        (url) =>
          url.searchParams.get("view") === "team" &&
          url.searchParams.get("sort") === "-due",
      );
      await expect(
        page
          .getByRole("columnheader", { name: "Due (IST)" })
          .filter({ visible: true }),
      ).toHaveAttribute("aria-sort", "descending");

      await button.click();
      await views.getByRole("button", { name: "Take away E2E08 team" }).click();
      await views.getByRole("button", { name: "Yes, take away" }).click();
      await expect(
        views.getByRole("link", { name: /^E2E08 team/ }),
      ).toHaveCount(0);
    } finally {
      forget();
      unlink(who);
    }
  });
});
