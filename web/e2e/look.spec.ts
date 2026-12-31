import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type APIRequestContext,
  type Browser,
  type BrowserContext,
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

// Pictures of the panel, to lay beside pictures of prototype/index.html. It
// checks nothing and does nothing unless LOOK=1; .github/workflows/look.yml
// runs it on branches look/** and keeps the pictures. helpers/look.sql fills
// the database with the prototype's made-up company, one person of each role
// signs in, and every entry of that person's menu is photographed at 1440 px,
// a few key pages at night and at 390 px too:
//
//   test-results/look/<role>/<page>-<size>.png
//
// The names are those of the prototype's pages where the panel has the same
// one. A picture that could not be made is written down and named at the end.
//
// Settings (names only), as a11y.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local
// only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only). It renames the seeded
// people and brands: `supabase db reset` afterwards on your own machine.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const ON = process.env.LOOK === "1";
const OUT = join("test-results", "look");

if (ON) requireLocalSupabaseUrl(SUPABASE_URL);
const ready =
  ON &&
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  process.env.KIGANTO_TEST_SIGN_IN === "on" &&
  isLocalDatabase(process.env.E2E_DATABASE_URL ?? "");

/** Folder -> who signs in. The folders are those of the prototype's pictures. */
const WHO: Readonly<Record<string, string>> = {
  founder: "arjun",
  "business-head": "meera",
  "digital-marketing-head": "kabir",
  "operations-head": "nisha",
  "sales-head": "rohan",
  "sales-exec": "ritika",
  "sales-ops": "ishita",
  "account-manager": "ananya",
  "team-lead": "vikram",
  employee: "farhan",
  hr: "pooja",
  talent: "sana",
  finance: "devika",
  "portal-admin": "admin",
};
/** The other departments: their home and their own page only. */
const DEPARTMENTS: Readonly<Record<string, readonly [string, string]>> = {
  "team-lead-social-media": ["tara", "content"],
  "team-lead-seo": ["neel", "seo"],
  "team-lead-influencers": ["zoya", "influencers"],
  "team-lead-studio": ["kunal", "studio"],
  "team-lead-ai": ["aditi", "tech"],
  "team-lead-tech": ["harsh", "tech"],
};
/** Menu entry -> the prototype's name of the same page; the others keep their own. */
const NAMES: Readonly<Record<string, string>> = {
  "/": "home",
  "/tasks?view=team": "tasks-team",
  "/updates": "update",
  "/agency/influencers": "creators",
  "/tech": "aitech",
  "/kpis": "perf",
  "/admin/people-roles": "access",
};
const nameOf = (path: string) =>
  NAMES[path] ??
  path
    .replace(/^\/(agency|admin)\//, "")
    .replace(/^\//, "")
    .replaceAll("/", "-");

const BRAND = "/brands/bloom-skincare";
const KEY_PAGES: Readonly<Record<string, readonly string[]>> = {
  founder: [
    "/",
    BRAND,
    "/agency/ads",
    "/tasks?view=team",
    "/inbox",
    "/sales",
    "/people",
    "/kpis",
  ],
  "account-manager": ["/", "/brands"],
  "team-lead": ["/"],
  employee: ["/", "/tasks", "/updates"],
  hr: ["/", "/people"],
  "portal-admin": ["/"],
};

const email = (key: string) => `${key}@kigantoglobal.test`;
const missing: string[] = [];

// ---------------------------------------------------------------- database

function parts() {
  const text = readFileSync(join("e2e", "helpers", "look.sql"), "utf8");
  const [helpers, people, records] = text.split(/^-- @(?:people|records).*$/m);
  if (!helpers || !people || !records)
    throw new Error("helpers/look.sql has lost its @people or @records line");
  return { people: helpers + people, records: helpers + records };
}

/** Everybody has an account before the remarks and alerts are made: only then do these reach a bell. */
async function fill(request: APIRequestContext) {
  // A test that failed starts a new worker, which comes here again.
  if (
    localSql(
      "select count(*) from public.brands where slug = 'bloom-skincare';",
    ) === "1"
  )
    return;
  const { people, records } = parts();
  localSql(`begin;\n${people}\ncommit;`);
  const signingIn = [
    ...Object.values(WHO),
    ...Object.values(DEPARTMENTS).map(([key]) => key),
  ];
  for (const who of signingIn.map(email)) {
    const answer = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: `Bearer ${PUBLISHABLE_KEY}`,
        "Content-Type": "application/json",
      },
      data: { email: who, password: TEST_PASSWORD },
    });
    expect(answer.ok(), `sign-up of ${who}: ${answer.status()}`).toBe(true);
  }
  // Whoever is only named on the pages gets an account without a password: the
  // local stack takes 30 sign-ups in five minutes. Then the stand-in for the
  // first Google sign-in, as in a11y.spec.ts.
  localSql(
    `insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at)
     select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', lower(p.work_email::text), now(), now()
     from public.people p
     where not exists (select 1 from auth.users u where lower(u.email) = lower(p.work_email::text));
     insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     select 'look-' || u.id, u.id,
            jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'look-' || u.id, 'email', u.email, 'email_verified', true),
            'google', now(), now(), now()
     from auth.users u join public.people p on lower(p.work_email::text) = lower(u.email) where p.auth_user_id is null;`,
  );
  localSql(`begin;\n${records}\ncommit;`);
}

// ---------------------------------------------------------------- browser

type Size = "1440" | "night" | "390";

async function open(
  browser: Browser,
  size: Size,
  storageState?: Awaited<ReturnType<BrowserContext["storageState"]>>,
): Promise<Page> {
  const context = await browser.newContext({
    viewport:
      size === "390"
        ? { width: 390, height: 844 }
        : { width: 1440, height: 900 },
    reducedMotion: "reduce",
    colorScheme: size === "night" ? "dark" : "light",
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    storageState,
  });
  await context.addInitScript(
    (theme) => localStorage.setItem("kos-theme", theme),
    size === "night" ? "dark" : "light",
  );
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  page.setDefaultNavigationTimeout(20_000);
  return page;
}

async function signIn(page: Page, key: string) {
  await page.goto("/login/test");
  await page.getByLabel("Test account email").fill(email(key));
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await settled(page);
  // The first sign-in writes the list of first steps. These people have worked
  // here for long, so it is done and gone from their home.
  localSql(
    `update public.person_setup_steps s set done_at = now() - interval '20 days'
     from public.people p where p.id = s.person_id and p.work_email = :'email' and s.done_at is null;`,
    { email: email(key) },
  );
}

/** The parts that load on their own are there, and nothing moves any more. */
async function settled(page: Page) {
  await page
    .waitForLoadState("networkidle", { timeout: 6_000 })
    .catch(() => undefined);
  await expect(page.locator("[data-home-loading]")).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    );
  });
}

async function shot(page: Page, folder: string, name: string, whole = true) {
  await settled(page);
  mkdirSync(join(OUT, folder), { recursive: true });
  await page.screenshot({
    path: join(OUT, folder, `${name}.png`),
    fullPage: whole,
    animations: "disabled",
    caret: "hide",
  });
}

/** One picture. What goes wrong is written down; the other pictures are made all the same. */
async function attempt(
  folder: string,
  name: string,
  work: () => Promise<void>,
) {
  try {
    await work();
  } catch (error) {
    const line = `${folder}/${name}: ${String(error).split("\n").slice(0, 2).join(" ")}`;
    missing.push(line);
    console.log(`look: no picture of ${line}`);
  }
}

async function visit(page: Page, path: string) {
  const answer = await page.goto(path);
  if (!answer || answer.status() >= 400)
    throw new Error(`${path} answered ${answer?.status() ?? "nothing"}`);
  await expect(
    page.getByRole("heading", { level: 1 }).filter({ visible: true }).first(),
  ).toBeVisible();
}

const page1440 = (page: Page, folder: string, path: string, name: string) =>
  attempt(folder, `${name}-1440`, async () => {
    await visit(page, path);
    await shot(page, folder, `${name}-1440`);
  });

/** Opens what the first link behind `selector` leads to. False when there is none. */
async function follow(page: Page, selector: string): Promise<boolean> {
  const link = page.locator(selector).filter({ visible: true }).first();
  if ((await link.count()) === 0) return false;
  await visit(page, (await link.getAttribute("href")) ?? "/");
  return true;
}

const menuOf = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main" })
    .locator("a[href]")
    .evaluateAll((all) => [
      ...new Set(all.map((a) => a.getAttribute("href") ?? "/")),
    ]);

/** Windows that open over a page, on the home: a KPI, the remarks and a chat, the bell. */
async function windows(page: Page, folder: string) {
  await attempt(folder, "remark-list-1440", async () => {
    await visit(page, "/");
    await settled(page);
    await page
      .getByRole("banner")
      .getByRole("button", { name: /^Remarks/ })
      .click();
    const list = page.getByTestId("remarks-list");
    const any = await list
      .waitFor({ timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    await shot(page, folder, "remark-list-1440", false);
    if (!any) return;
    await list.getByRole("button").first().click();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await shot(page, folder, "remark-chat-1440", false);
  });
  await attempt(folder, "bell-1440", async () => {
    await visit(page, "/");
    await settled(page);
    await page.locator("[data-notification-bell]").click();
    await expect(page.locator("[data-bell-window]")).toBeVisible();
    await shot(page, folder, "bell-1440", false);
  });
  await attempt(folder, "inbox-chat-1440", async () => {
    await visit(page, "/inbox");
    await settled(page);
    const first = page
      .getByRole("list", { name: "Conversations" })
      .getByRole("button")
      .first();
    if ((await first.count()) === 0) return;
    await first.click();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
    await shot(page, folder, "inbox-chat-1440", false);
  });
}

/** They look at the work of others: for them the prototype's Tasks page is the team's list. */
const LEADS =
  /^(founder|business-head|digital-marketing-head|operations-head|team-lead|account-manager)$/;

/** A link to a record itself, not to an alert on it. */
const PLAIN = ':not([href*="alert="])';

/** What a page of the menu leads to: a brand, a task, a deal, an ad account, a KPI, a joiner sheet. */
async function deeper(page: Page, folder: string, menu: readonly string[]) {
  if (menu.includes("/brands"))
    await attempt(folder, "brand-1440", async () => {
      await visit(page, BRAND);
      await shot(page, folder, "brand-1440");
      if (!["founder", "account-manager"].includes(folder)) return;
      const tabs = new Set<string>();
      // The parts of a tab show under it only.
      for (const from of ["overview", "scope", "history"]) {
        await visit(page, `${BRAND}?tab=${from}`);
        const found = await page
          .locator('main nav a[href*="tab="]')
          .evaluateAll((all) =>
            all
              .map((a) => a.getAttribute("href") ?? "")
              .filter((h) => /^(\/brands\/[a-z-]+)?\?tab=[a-z]+$/.test(h))
              .map((h) => h.split("tab=")[1] ?? ""),
          );
        for (const tab of found) tabs.add(tab);
      }
      for (const tab of tabs)
        await page1440(page, folder, `${BRAND}?tab=${tab}`, `brand-${tab}`);
    });
  if (menu.includes("/kpis"))
    await attempt(folder, "kpi-open-1440", async () => {
      await visit(page, "/kpis");
      const tile = page
        .locator("[data-kpi-tile] > button[aria-expanded]")
        .first();
      if ((await tile.count()) === 0) return;
      await tile.click();
      await shot(page, folder, "kpi-open-1440", false);
    });
  if (LEADS.test(folder)) {
    await page1440(page, folder, "/tasks?view=team", "tasks-team");
    await page1440(page, folder, "/tasks?view=review", "tasks-review");
  }
  const tasks = LEADS.test(folder) ? "/tasks?view=team" : "/tasks";
  for (const [from, name, selector] of [
    // Not the first link of all: that one opens an alert (?alert=), whose window lies over the page and hides its title from the reader of the test.
    [tasks, "task-open", `main a[href^="/tasks/KG-"]${PLAIN}`],
    ["/sales", "deal-open", `main a[href^="/sales/OPP-"]${PLAIN}`],
    ["/agency/ads", "ads-brand", '#ads-brand a[href^="/agency/ads/"]'],
    ["/hiring", "role-open", 'main a[href^="/hiring/"]:not([href*="/new"])'],
    [
      "/projects",
      "project-open",
      `main a[href^="/projects/"]:not([href*="/new"])${PLAIN}`,
    ],
  ] as const) {
    if (!menu.includes(from.replace(/\?.*/, ""))) continue;
    await attempt(folder, `${name}-1440`, async () => {
      await visit(page, from);
      await settled(page);
      if (await follow(page, selector))
        await shot(page, folder, `${name}-1440`);
    });
  }
  if (menu.includes("/agency/ads"))
    for (const platform of ["meta", "google"])
      await page1440(page, folder, `/agency/ads/${platform}`, platform);
  if (["founder", "business-head", "hr"].includes(folder)) {
    await page1440(page, folder, "/people?tab=joiners", "joiners");
    await attempt(folder, "new-joiner-1440", async () => {
      await visit(page, "/people?joiner=new");
      await expect(
        page.getByRole("complementary", { name: /New joiner/ }),
      ).toBeVisible();
      await shot(page, folder, "new-joiner-1440", false);
    });
    await page1440(page, folder, "/people?tab=reviews", "people-reviews");
    await page1440(page, folder, "/people?tab=leave", "people-leave");
  }
}

// ---------------------------------------------------------------- tests

test.describe("pictures of the panel", () => {
  test.skip(!ready, "only with LOOK=1 and the settings of the e2e tests");
  test.describe.configure({ mode: "default", retries: 0 });

  test.beforeAll(async ({ request }) => {
    test.setTimeout(420_000);
    await fill(request);
  });
  test.afterAll(() => {
    if (missing.length > 0)
      console.log(`look: ${missing.length} without a picture`);
  });

  test("the sign-in page", async ({ browser }) => {
    for (const size of ["1440", "night", "390"] as const) {
      const page = await open(browser, size);
      await page.goto("/login");
      await shot(page, "login", `login-${size}`);
      await page.context().close();
    }
  });

  for (const [folder, key] of Object.entries(WHO))
    test(`as ${folder}`, async ({ browser }) => {
      test.setTimeout(900_000);
      const before = missing.length;
      const page = await open(browser, "1440");
      await signIn(page, key);
      const menu = await menuOf(page);
      console.log(`look: ${folder}: ${menu.join(" ")}`);
      expect(menu.length).toBeGreaterThan(2);
      for (const path of menu) await page1440(page, folder, path, nameOf(path));
      await attempt(folder, "menu-1440", async () => {
        await visit(page, "/");
        await page.setViewportSize({ width: 1440, height: 1900 });
        await settled(page);
        await page
          .getByRole("navigation", { name: "Main" })
          .screenshot({ path: join(OUT, folder, "menu-1440.png") });
      });
      await page.setViewportSize({ width: 1440, height: 900 });
      await windows(page, folder);
      await deeper(page, folder, menu);

      const session = await page.context().storageState();
      await page.context().close();
      for (const size of ["night", "390"] as const) {
        const other = await open(browser, size, session);
        for (const path of KEY_PAGES[folder] ?? []) {
          const name = `${path === BRAND ? "brand" : nameOf(path)}-${size}`;
          await attempt(folder, name, async () => {
            await visit(other, path);
            await shot(other, folder, name);
          });
        }
        await other.context().close();
      }
      expect(missing.slice(before), "pictures that were not made").toEqual([]);
    });

  for (const [folder, [key, own]] of Object.entries(DEPARTMENTS))
    test(`as ${folder}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const before = missing.length;
      const page = await open(browser, "1440");
      await signIn(page, key);
      for (const path of (await menuOf(page)).filter(
        (p) => p === "/" || p.endsWith(`/${own}`),
      ))
        await page1440(page, folder, path, nameOf(path));
      await page.context().close();
      expect(missing.slice(before), "pictures that were not made").toEqual([]);
    });
});
