import { join } from "node:path";
import {
  type APIRequestContext,
  type Browser,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { ADD, REMOVE_SQL } from "./helpers/a11y-records";
import { axeViolations } from "./helpers/axe";
import {
  axeLine,
  type Look,
  report,
  sideways,
  stateFaults,
} from "./helpers/faults";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";
import {
  appRoutes,
  gaps,
  PEOPLE,
  personOf,
  type Role,
  type Visit,
  visitsOf,
} from "./helpers/routes";

// P5-T02: every page of the app, as somebody who may open it, at 1280 and at
// 375 px. On each: axe (WCAG 2.2 A and AA), nothing scrolls sideways, one
// level 1 heading, no error and no no-access panel, at most one call for the
// remark badges (docs/07 §10), and nothing refused by the content security
// policy (P5-T01).
//
// One test per role, with one session, so a page costs its loading and two
// looks. A page never stops the test: its faults are written down and all of
// them are reported together at the end. A page with a fault is opened once
// more, and only what is still wrong counts, so nothing is tried again as a
// whole. Faults are printed as they are found: a test that runs out of time
// keeps what it saw. A role that cannot sign in and a record that is refused
// are faults of their own; the other roles and pages are looked at all the same.
//
// The pages and who opens them: helpers/routes.ts, checked against the file
// tree. Records the seed does not have: helpers/a11y-records.ts (e2e86).
// People: the seeded ones, unlinked again afterwards, as in shell.spec.ts.
//
// Settings (names only), as shell.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local
// only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only).

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  process.env.KIGANTO_TEST_SIGN_IN === "on" &&
  isLocalDatabase(process.env.E2E_DATABASE_URL ?? "");

// ---------------------------------------------------------------- people

function unlink(role: Role) {
  const { id, email } = personOf(role);
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'id';
     delete from auth.identities where provider_id like 'e2e86-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { id, email },
  );
}

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(role: Role) {
  const { email } = personOf(role);
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e86-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e86-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email },
  );
}

async function signInAs(page: Page, request: APIRequestContext, role: Role) {
  const { email } = personOf(role);
  unlink(role);
  const signUp = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email, password: TEST_PASSWORD },
  });
  expect(signUp.ok(), `sign-up of ${email}`).toBe(true);
  await page.goto("/login/test");
  await page.getByLabel("Test account email").fill(email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(role);
}

/** Runs every step, also after one that fails, and says what failed. */
function each(steps: readonly { what: string; run: () => void }[]): string[] {
  return steps.flatMap(({ what, run }) => {
    try {
      run();
      return [];
    } catch (error) {
      const said = (error as { stderr?: string }).stderr || String(error);
      return [`${what}: ${said.split("\n").slice(0, 3).join(" ")}`];
    }
  });
}

const addRecords = () =>
  each([
    { what: "taking old records away", run: () => localSql(REMOVE_SQL) },
    ...ADD.map(({ table, sql }) => ({
      what: `the record in ${table}`,
      run: () => localSql(sql),
    })),
  ]);

/** The seeded people as the seed left them, and none of this file's records. */
const putBack = () =>
  each([
    ...(Object.keys(PEOPLE) as Role[]).map((role) => ({
      what: `unlinking ${role}`,
      run: () => unlink(role),
    })),
    { what: "taking the records away", run: () => localSql(REMOVE_SQL) },
  ]);

// ---------------------------------------------------------------- one page

/** Keeps what the policy refuses, from the first moment of every page. */
async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ viewport: WIDE });
  // A page that never answers is one fault, not the end of its role.
  context.setDefaultNavigationTimeout(15_000);
  await context.addInitScript(() => {
    const kept: string[] = [];
    Object.assign(window, { refusedByPolicy: kept });
    document.addEventListener("securitypolicyviolation", (event) => {
      if (event.disposition === "enforce")
        kept.push(
          `${event.effectiveDirective}: ${event.blockedURI || "inline"}`,
        );
    });
  });
  return context.newPage();
}

const settled = (page: Page) =>
  // A colour that is still fading reads as too little contrast.
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ).then(() => window.scrollTo(0, 0)),
  );

/** Opens one page and says what is wrong with it, at both widths and by night. */
async function lookAt(
  page: Page,
  visit: Visit & { path: string },
): Promise<string[]> {
  let badgeCalls = 0;
  const count = (request: { url(): string }) => {
    if (request.url().includes("/rest/v1/rpc/thread_badges_for"))
      badgeCalls += 1;
  };
  page.on("request", count);
  try {
    await page.setViewportSize(WIDE);
    const response = await page.goto(visit.path);
    if (!response || response.status() >= 400)
      return [`answered ${response?.status() ?? "nothing"}`];
    const heading = page
      .getByRole("heading", { level: 1 })
      .filter({ visible: true });
    await expect(heading.first()).toBeVisible();
    if (visit.shows)
      await expect(
        page.getByRole("region", { name: visit.shows }),
      ).toBeVisible();

    const faults: string[] = [];
    for (const size of [WIDE, PHONE]) {
      await page.setViewportSize(size);
      await settled(page);
      faults.push(
        ...(await axeViolations(page)).map((f) => axeLine(f, size.width)),
      );
      const wide = await page.evaluate(sideways);
      if (wide.length > 0)
        faults.push(`scrolls sideways at ${size.width} px: ${wide.join("; ")}`);
    }
    // The same page by night: other colours, the same rules.
    await page.setViewportSize(WIDE);
    await page.evaluate(
      (theme) => document.documentElement.classList.add(theme),
      "dark",
    );
    await settled(page);
    faults.push(
      ...(await axeViolations(page)).map(
        (f) => `by night, ${axeLine(f, WIDE.width)}`,
      ),
    );
    const seen = await page.evaluate(() => {
      const shown = (selector: string) =>
        [...document.querySelectorAll<HTMLElement>(selector)].filter((e) =>
          e.checkVisibility(),
        );
      return {
        headings: shown("h1").length,
        noAccess: shown("#no-access-heading")[0]?.textContent ?? null,
        // ErrorState: an alert with a heading. An alert without one is a field's.
        error: shown('main [role="alert"] h2')[0]?.textContent ?? null,
        at: location.pathname + location.search,
        refused: (window as unknown as { refusedByPolicy: string[] })
          .refusedByPolicy,
      };
    });
    return [...stateFaults(visit, { ...seen, badgeCalls }), ...faults];
  } catch (error) {
    // The page did not come: a fault of this page, not the end of the test.
    return [
      `could not be looked at: ${String(error).split("\n").slice(0, 3).join(" ")}`,
    ];
  } finally {
    page.off("request", count);
  }
}

/** A second look costs as much as the first: with many faults the first ones count as they are. */
const SECOND_LOOKS_MS = 60_000;

/** All pages of one role. What is wrong is looked at a second time. */
async function lookAtAll(page: Page, role: Role | "nobody") {
  const looks: Look[] = [];
  const started = Date.now();
  let again = 0;
  for (const visit of visitsOf(role)) {
    let faults = await lookAt(page, visit);
    if (faults.length > 0 && again < SECOND_LOOKS_MS) {
      const from = Date.now();
      faults = await lookAt(page, visit);
      again += Date.now() - from;
    }
    const look: Look = { as: role, path: visit.path, faults };
    looks.push(look);
    if (faults.length > 0) console.log(report([look]));
  }
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`a11y: ${role}, ${looks.length} pages in ${seconds} s`);
  expect(report(looks), report(looks)).toBe("");
}

// ---------------------------------------------------------------- tests

test("every page of the app has somebody who looks at it", () => {
  const routes = appRoutes(join(process.cwd(), "src", "app"));
  expect(routes.length).toBeGreaterThan(70);
  expect(gaps(routes)).toEqual([]);
});

test.describe("every page: accessible, 375 px, one badge call, nothing refused", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // Pages with a fault are looked at twice already; a whole role again would
  // cost minutes and hide what is flaky.
  test.describe.configure({ mode: "default", retries: 0 });

  // After a test that failed Playwright starts afresh, so both run again.
  let refused: string[] = [];
  test.beforeAll(() => {
    refused = addRecords();
  });
  test.afterAll(() => {
    expect(putBack()).toEqual([]);
  });

  test("the records it looks at could be made", () => {
    expect(refused, refused.join("\n")).toEqual([]);
  });

  test("nobody signed in", async ({ browser }) => {
    test.setTimeout(60_000);
    const page = await newPage(browser);
    await lookAtAll(page, "nobody");
    await page.context().close();
  });

  for (const role of Object.keys(PEOPLE) as Role[]) {
    test(`as ${role}`, async ({ browser, request }) => {
      test.setTimeout(420_000);
      const page = await newPage(browser);
      await signInAs(page, request, role);
      await lookAtAll(page, role);
      await page.context().close();
    });
  }

  test("a page with badges asks for all of them in exactly one call", async ({
    browser,
    request,
  }) => {
    const page = await newPage(browser);
    await signInAs(page, request, "account_manager");
    const calls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/rest/v1/rpc/thread_badges_for"))
        calls.push(r.url());
    });
    const [answer] = await Promise.all([
      page.waitForResponse((r) =>
        r.url().includes("/rest/v1/rpc/thread_badges_for"),
      ),
      page.goto("/brands"),
    ]);
    expect(answer.ok()).toBe(true);
    // Five brands, so more than one badge, and the page is fully there.
    await expect(
      page.getByRole("button", { name: /remark/i }).filter({ visible: true }),
    ).not.toHaveCount(0);
    expect(calls).toHaveLength(1);
    await page.context().close();
  });

  test("the policy in force is the one of the app, and it does refuse", async ({
    browser,
  }) => {
    const page = await newPage(browser);
    const response = await page.goto("/login");
    const policy = response?.headers()["content-security-policy"] ?? "";
    expect(policy).toContain("connect-src 'self'");
    expect(policy).toContain(new URL(SUPABASE_URL).origin);
    expect(policy).not.toContain("'unsafe-eval'");
    // The listener of this file works, so an empty list on the pages means something.
    await page.evaluate(() =>
      fetch("https://elsewhere.example/").catch(() => undefined),
    );
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as { refusedByPolicy: string[] }
          ).refusedByPolicy.join(),
        ),
      )
      .toContain("connect-src: https://elsewhere.example");
    await page.context().close();
  });
});
