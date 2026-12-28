import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// The remarks UI (P1-T10): docs/03 N1, N2, N3, N6, N13, N14, N15, N17, N18,
// N19, N20, N21 and N22, against local Supabase, plus axe on the new pages and
// the open window.
//
// Each seeded, fictional person used here signs in once through the test
// sign-in (KIGANTO_TEST_SIGN_IN=on, never in production) BEFORE their account
// is linked, so no sign_in audit row is written; then the account is linked
// (a verified Google identity, which the linking trigger accepts) and the
// session is reused by every test. Remarks are seeded as those people
// through the database API (start_thread, thread_messages under RLS).
//
// People: Bharat, Chitra, Dev, Esha, Farhan, Gauri and Lokesh only. The shell
// tests use Asha, Harish, Isha, Meera and Nikhil, and F1 uses Jai and Kavya,
// and the files run in parallel. Identity ids start with "e2e10-".
//
// Cleanup: every person is unlinked again (auth_user_id and first_sign_in_at
// back to null) and their test account and identity deleted. The remarks,
// messages and notifications written here stay until the next
// `supabase db reset` (no delete on business tables, G-17); CI runs
// `supabase test db` before the e2e step.
//
// E2E_THREADS_SCREENSHOTS=<folder> saves screenshots of the window, the
// dock and the list.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const SCREENSHOTS = process.env.E2E_THREADS_SCREENSHOTS ?? "";
/** The top bar's Remarks button: "Remarks", or "Remarks, 2 unread". */
const REMARKS_BUTTON = /^Remarks(, \d+ unread)?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  TEST_SIGN_IN_ON &&
  isLocalDatabase(DATABASE_URL);

interface Person {
  id: string;
  email: string;
  name: string;
}

const P = (n: string, first: string): Person => ({
  id: `a0000000-0000-4000-8000-0000000000${n}`,
  email: `${first.toLowerCase()}.test@kigantoglobal.test`,
  name: `${first} T.`,
});

const BHARAT = P("02", "Bharat"); // Business Head: every brand, page owner of Brands
const CHITRA = P("03", "Chitra"); // Digital Marketing Head
const DEV = P("04", "Dev"); // Operations Head
const ESHA = P("05", "Esha"); // Head of Sales, account manager of Placeholder Fitness
const FARHAN = P("06", "Farhan"); // Sales Executive: replies, never starts typed remarks
const GAURI = P("07", "Gauri"); // Sales Operations
const LOKESH = P("12", "Lokesh"); // Talent Manager
const PEOPLE = [BHARAT, CHITRA, DEV, ESHA, FARHAN, GAURI, LOKESH];

const BRAND = {
  demoFoods: {
    id: "b0000000-0000-4000-8000-000000000001",
    slug: "demo-foods",
    name: "Demo Foods",
  },
  testThreads: {
    id: "b0000000-0000-4000-8000-000000000002",
    slug: "test-threads",
    name: "Test Threads",
  },
  sampleSkincare: {
    id: "b0000000-0000-4000-8000-000000000003",
    slug: "sample-skincare",
    name: "Sample Skincare",
  },
  mockMotors: {
    id: "b0000000-0000-4000-8000-000000000004",
    slug: "mock-motors",
    name: "Mock Motors",
  },
  placeholderFitness: {
    id: "b0000000-0000-4000-8000-000000000005",
    slug: "placeholder-fitness",
    name: "Placeholder Fitness",
  },
};

// ---------------------------------------------------------------- database

/** One SQL script as a signed-in person (RLS applies), in one transaction; the last output line. */
function sqlAs(
  who: Person,
  sql: string,
  vars: Record<string, string> = {},
): string {
  const out = localSql(
    `begin;
     \\o /dev/null
     select set_config('request.jwt.claims',
       json_build_object('sub', (select auth_user_id from public.people where id = :'as_person'), 'role', 'authenticated')::text, true);
     \\o
     set local role authenticated;
     ${sql}
     commit;`,
    { ...vars, as_person: who.id },
  );
  return out.split("\n").filter(Boolean).pop() ?? "";
}

/** A remark started as that person through the database API (public.start_thread). */
function startThread(
  who: Person,
  input: {
    recordType: string;
    recordId: string | null;
    pageKey: string;
    anchor?: string | null;
    type: string;
    body: string;
    assignee?: string | null;
  },
): string {
  // A worker that restarts (after a failure, or a CI retry) runs beforeAll
  // again: reuse the remark seeded the first time.
  const found = localSql(
    `select t.id from public.threads t join public.thread_messages m on m.thread_id = t.id
     where m.body = :'body' order by t.created_at limit 1;`,
    { body: input.body },
  );
  if (UUID.test(found)) return found;
  const id = sqlAs(
    who,
    `select public.start_thread(
       p_record_type => :'rt', p_record_id => nullif(:'rid', '')::uuid, p_page_key => :'pk',
       p_anchor => nullif(:'anchor', ''), p_type => :'ty'::public.thread_type, p_body => :'body',
       p_assignee_id => nullif(:'assignee', '')::uuid);`,
    {
      rt: input.recordType,
      rid: input.recordId ?? "",
      pk: input.pageKey,
      anchor: input.anchor ?? "",
      ty: input.type,
      body: input.body,
      assignee: input.assignee ?? "",
    },
  );
  expect(id, `start_thread as ${who.name}`).toMatch(UUID);
  return id;
}

/** A reply as that person (INSERT under RLS). */
function reply(who: Person, threadId: string, body: string): string {
  const id = sqlAs(
    who,
    `insert into public.thread_messages (thread_id, author_id, body)
     values (:'t'::uuid, :'author'::uuid, :'body') returning id;`,
    { t: threadId, author: who.id, body },
  );
  expect(id, `reply as ${who.name}`).toMatch(UUID);
  return id;
}

// ---------------------------------------------------------------- sessions

const sessions = new Map<string, string>();

async function ensureTestAccount(browser: Browser, email: string) {
  const context = await browser.newContext();
  const response = await context.request.post(
    `${SUPABASE_URL}/auth/v1/signup`,
    {
      headers: {
        apikey: PUBLISHABLE_KEY,
        Authorization: `Bearer ${PUBLISHABLE_KEY}`,
        "Content-Type": "application/json",
      },
      data: { email, password: TEST_PASSWORD },
      failOnStatusCode: false,
    },
  );
  if (!response.ok()) {
    const body = (await response.json()) as { error_code?: string };
    expect(body.error_code, `sign-up of ${email}`).toBe("user_already_exists");
  }
  await context.close();
}

function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e10-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e10-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
  expect(
    localSql(`select auth_user_id from public.people where id = :'person';`, {
      person: who.id,
    }),
  ).toBe(user);
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e10-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.id, email: who.email },
  );
}

/** Signs in before the link exists (no sign_in audit row), links, and keeps the session. */
async function prepareSession(browser: Browser, who: Person, folder: string) {
  unlink(who);
  await ensureTestAccount(browser, who.email);
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  const file = join(folder, `${who.email}.json`);
  await context.storageState({ path: file });
  await context.close();
  sessions.set(who.id, file);
}

async function as(
  browser: Browser,
  who: Person,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    storageState: sessions.get(who.id),
  });
  const page = await context.newPage();
  return { context, page };
}

// ---------------------------------------------------------------- page helpers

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
  if (!SCREENSHOTS) return;
  mkdirSync(SCREENSHOTS, { recursive: true });
  await settle(page);
  await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`) });
}

function badgeOf(
  page: Page,
  recordType: string,
  recordId: string,
  anchor = "",
): Locator {
  return page
    .locator(`[data-badge="${recordType}|${recordId}||${anchor}"]`)
    .first();
}

/** Waits until the page's badges have their counts (the one BadgeProvider call has answered). */
async function badgesLoaded(page: Page) {
  await expect(page.locator("[data-badge]").first()).toHaveAttribute(
    "data-open-count",
    /\d+/,
  );
}

function chatWindow(page: Page, label: string): Locator {
  return page.getByRole("dialog", { name: label });
}

async function send(scope: Locator, text: string) {
  const box = scope.getByRole("textbox", { name: /^(Message|New remark)$/ });
  await box.fill(text);
  await box.press("Enter");
}

// ---------------------------------------------------------------- the tests

test.describe("remarks (P1-T10)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // The tests share seeded people and the remarks they write: one at a time, in order.
  test.describe.configure({ mode: "default" });

  const seeded = {
    demoFoods: "",
    testThreadsA: "",
    testThreadsB: "",
    fitness: "",
    eshaKpi: "",
    sales: "",
  };
  const SECRET = "N3 check: the Demo Foods launch plan is in the shared folder";
  let eshaKpiCode = "";
  let bharatKpiCode = "";

  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(240_000);
    const folder = info.outputPath("sessions");
    mkdirSync(folder, { recursive: true });
    for (const who of PEOPLE) await prepareSession(browser, who, folder);

    bharatKpiCode = localSql(
      `select code from public.kpi_definitions where role = 'business_head' order by code limit 1;`,
    );
    eshaKpiCode = localSql(
      `select code from public.kpi_definitions where role = 'sales_head' order by code limit 1;`,
    );

    // N2, N3, N15, N17: a note on Demo Foods.
    seeded.demoFoods = startThread(BHARAT, {
      recordType: "brand",
      recordId: BRAND.demoFoods.id,
      pageKey: "brands",
      type: "note",
      body: SECRET,
    });

    // N18: two remarks from three people on Test Threads, one of them yesterday.
    seeded.testThreadsA = startThread(BHARAT, {
      recordType: "brand",
      recordId: BRAND.testThreads.id,
      pageKey: "brands",
      type: "note",
      body: "N18 first remark: the plan for the week",
    });
    if (
      localSql(
        `select count(*) from public.thread_messages where body like 'N18 reply%';`,
      ) === "0"
    ) {
      reply(ESHA, seeded.testThreadsA, "N18 reply: I will share the draft");
    }
    // Yesterday noon IST, so the separator reads "Yesterday" whatever time the run starts (a run at
    // 23:59 IST once put now() - 1 day past midnight).
    localSql(
      `update public.thread_messages set created_at = ((date_trunc('day', now() at time zone 'Asia/Kolkata') - interval '12 hours') at time zone 'Asia/Kolkata') + make_interval(mins => m.rn::int)
       from (select id, row_number() over (order by created_at) as rn
             from public.thread_messages where thread_id = :'t'::uuid) m
       where thread_messages.id = m.id;
       update public.threads set created_at = ((date_trunc('day', now() at time zone 'Asia/Kolkata') - interval '12 hours') at time zone 'Asia/Kolkata') where id = :'t'::uuid;`,
      { t: seeded.testThreadsA },
    );
    seeded.testThreadsB = startThread(GAURI, {
      recordType: "brand",
      recordId: BRAND.testThreads.id,
      pageKey: "brands",
      type: "note",
      body: "N18 second remark: the shoot moved to Friday",
    });

    // N6, N13: an instruction to Esha on her brand, already past its reply-by.
    seeded.fitness = startThread(BHARAT, {
      recordType: "brand",
      recordId: BRAND.placeholderFitness.id,
      pageKey: "brands",
      type: "instruction",
      body: "N6 send the renewal numbers",
      assignee: ESHA.id,
    });
    localSql(
      `update public.threads set status = 'open', due_at = now() - interval '2 hours' where id = :'t'::uuid;`,
      {
        t: seeded.fitness,
      },
    );

    // N20: a question on Esha's scorecard.
    seeded.eshaKpi = startThread(BHARAT, {
      recordType: "kpi",
      recordId: ESHA.id,
      pageKey: "performance",
      anchor: `kpi:${eshaKpiCode}`,
      type: "question",
      body: "N20 why did this dip",
    });

    // N22: a note on the Sales page by Esha.
    seeded.sales = startThread(ESHA, {
      recordType: "page",
      recordId: null,
      pageKey: "sales",
      type: "note",
      body: "N22 pipeline review on Monday",
    });
  });

  test.afterAll(() => {
    for (const who of PEOPLE) unlink(who);
  });

  test("N1: a row's badge opens the chat in the middle; path, scroll and typed input stay; Esc and the backdrop close it; focus returns", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, BHARAT);
    await page.setViewportSize({ width: 1280, height: 420 });
    await page.goto("/brands");
    await badgesLoaded(page);
    const filter = page.getByRole("searchbox", { name: "Search brands" });
    await filter.fill("o");
    // The cards stand below the matrix: bring the badge in sight first, so the click itself does not scroll.
    const badge = badgeOf(page, "brand", BRAND.demoFoods.id);
    await badge.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const scrollY = await page.evaluate(() => window.scrollY);
    const url = page.url();

    await badge.click();
    const chat = chatWindow(page, BRAND.demoFoods.name);
    await expect(chat).toBeVisible();
    await expect(chat.getByText(SECRET)).toBeVisible();
    await settle(page);
    const box = await chat.boundingBox();
    const viewport = page.viewportSize()!;
    expect(Math.round(box!.width)).toBe(540);
    expect(
      Math.abs(box!.x + box!.width / 2 - viewport.width / 2),
    ).toBeLessThanOrEqual(1);
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await screenshot(page, "n1-window");

    await page.keyboard.press("Escape");
    await expect(chat).toBeHidden();
    await expect(badge).toBeFocused();
    await expect(filter).toHaveValue("o");
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);

    await badge.click();
    await expect(chat).toBeVisible();
    await settle(page);
    await page.mouse.click(10, 410);
    await expect(chat).toBeHidden();
    await expect(badge).toBeFocused();
    await expect(filter).toHaveValue("o");
    await context.close();
  });

  test("N14: every brand row has a badge with the right count, from one thread_badges_for call", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, BHARAT);
    const calls: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/rest/v1/rpc/thread_badges_for"))
        calls.push(request.url());
    });
    await page.goto("/brands");
    const rows = page.locator("[data-brand-row]");
    await expect(rows.first()).toBeVisible();
    const n = await rows.count();
    await expect(
      page.locator("[data-brand-row] [data-badge][data-open-count]"),
    ).toHaveCount(n);
    await page.waitForTimeout(1_000);
    expect(calls).toHaveLength(1);

    // The counts, as RLS shows Bharat the open remarks on each brand.
    const expected = JSON.parse(
      sqlAs(
        BHARAT,
        `select coalesce(json_object_agg(b.slug, (select count(*) from public.threads t
            where t.record_type = 'brand' and t.record_id = b.id
              and t.status in ('open', 'answered', 'done_check', 'reopened'))), '{}')
         from public.brands b;`,
      ),
    ) as Record<string, number>;
    for (const [slug, count] of Object.entries(expected)) {
      await expect(
        page.locator(`[data-brand-row="${slug}"] [data-badge]`),
      ).toHaveAttribute("data-open-count", String(count));
    }
    expect(expected[BRAND.demoFoods.slug]).toBeGreaterThanOrEqual(1);
    await context.close();
  });

  test("N17: a half-written reply survives closing the chat", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, BHARAT);
    await page.goto("/brands");
    await badgesLoaded(page);
    const badge = badgeOf(page, "brand", BRAND.demoFoods.id);
    await badge.click();
    const chat = chatWindow(page, BRAND.demoFoods.name);
    const box = chat.getByRole("textbox", { name: "Message" });
    await box.fill("N17 half-written reply");
    await page.keyboard.press("Escape");
    await expect(chat).toBeHidden();
    await badge.click();
    await expect(chat.getByRole("textbox", { name: "Message" })).toHaveValue(
      "N17 half-written reply",
    );
    await page.reload();
    await badgesLoaded(page);
    await badgeOf(page, "brand", BRAND.demoFoods.id).click();
    await expect(chat.getByRole("textbox", { name: "Message" })).toHaveValue(
      "N17 half-written reply",
    );
    await chat.getByRole("textbox", { name: "Message" }).fill("");
    await context.close();
  });

  test("N18: two remarks from three people show as one chat in time order, with day separators, own messages on the right", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, BHARAT);
    await page.goto("/brands");
    await badgesLoaded(page);
    await badgeOf(page, "brand", BRAND.testThreads.id).click();
    const chat = chatWindow(page, BRAND.testThreads.name);
    const log = chat.getByRole("log");
    const bubbles = log.locator("[data-message-id]");
    await expect(bubbles).toHaveCount(3);
    await expect(bubbles.nth(0)).toContainText("N18 first remark");
    await expect(bubbles.nth(1)).toContainText("N18 reply");
    await expect(bubbles.nth(2)).toContainText("N18 second remark");
    await expect(bubbles.nth(0)).toHaveAttribute("data-own", "true");
    await expect(bubbles.nth(1)).toHaveAttribute("data-own", "false");
    await expect(bubbles.nth(2)).toHaveAttribute("data-own", "false");
    await expect(bubbles.nth(1)).toContainText("Esha T. · Head of Sales");
    await expect(bubbles.nth(2)).toContainText("Gauri T. · Sales Operations");
    await expect(log.getByText("Yesterday", { exact: true })).toBeVisible();
    await expect(log.getByText("Today", { exact: true })).toBeVisible();
    // Own on the right, others on the left.
    const own = (await bubbles.nth(0).locator("div").first().boundingBox())!;
    const other = (await bubbles.nth(1).locator("div").first().boundingBox())!;
    expect(own.x).toBeGreaterThan(other.x);
    await screenshot(page, "n18-one-chat");
    await context.close();
  });

  test("N2: /brands/<slug>?thread=<id> outlines the record and opens its chat", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, BHARAT);
    await page.goto(
      `/brands/${BRAND.demoFoods.slug}?thread=${seeded.demoFoods}`,
    );
    const chat = chatWindow(page, BRAND.demoFoods.name);
    await expect(chat).toBeVisible();
    await expect(chat.getByText(SECRET)).toBeVisible();
    await expect(
      page.locator(`[data-remark-anchor="brand|${BRAND.demoFoods.id}||"]`),
    ).toHaveAttribute("data-outlined", "true");
    await page.keyboard.press("Escape");
    await expect(chat).toBeHidden();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === `/brands/${BRAND.demoFoods.slug}` && url.search === "",
    );
    await context.close();
  });

  test("N3: from a deep link, someone who cannot see the record gets the no-access panel and never the text", async ({
    browser,
  }) => {
    expect(
      sqlAs(
        LOKESH,
        `select count(*) from public.brands where id = :'b'::uuid;`,
        { b: BRAND.demoFoods.id },
      ),
    ).toBe("0");
    const { context, page } = await as(browser, LOKESH);
    const bodies: Promise<string>[] = [];
    page.on("response", (response) => {
      bodies.push(response.text().catch(() => ""));
    });
    await page.goto(
      `/brands/${BRAND.demoFoods.slug}?thread=${seeded.demoFoods}`,
    );
    const panel = page.getByRole("dialog", {
      name: "No access to this remark",
    });
    await expect(panel).toBeVisible();
    await expect(
      panel.getByText("You don't have access to this remark"),
    ).toBeVisible();
    await expect(
      panel.getByRole("link", { name: "Request access" }),
    ).toHaveAttribute("href", `/no-access?brand=${BRAND.demoFoods.slug}`);
    // The page behind is outside the open window (hidden from assistive tech while it is open).
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(
      page.getByRole("heading", {
        name: "You do not have access to this brand",
      }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
    const all = await Promise.all(bodies);
    expect(all.length).toBeGreaterThan(0);
    expect(all.filter((body) => body.includes("N3 check"))).toEqual([]);
    await screenshot(page, "n3-no-access");
    await context.close();
  });

  test("N6: an overdue remark has a red badge; a reply moves it to answered and clears overdue", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, ESHA);
    await page.goto("/brands");
    await badgesLoaded(page);
    const badge = badgeOf(page, "brand", BRAND.placeholderFitness.id);
    await expect(badge).toHaveAttribute("data-tone", "alert");
    await expect(badge).toHaveAccessibleName(
      /overdue, on Placeholder Fitness$/,
    );
    await badge.click();
    const chat = chatWindow(page, BRAND.placeholderFitness.name);
    await expect(chat.getByText("N6 send the renewal numbers")).toBeVisible();
    await send(chat, "N6 the numbers are in the sheet");
    await expect(
      chat
        .locator('[data-own="true"]')
        .getByText("N6 the numbers are in the sheet")
        .last(),
    ).toBeVisible();
    await expect(chat.locator("[data-pending]")).toHaveCount(0);
    await expect
      .poll(() =>
        localSql(`select status from public.threads where id = :'t'::uuid;`, {
          t: seeded.fitness,
        }),
      )
      .toBe("answered");
    await expect(chat.getByText("Answered").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(badge).not.toHaveAttribute("data-tone", "alert");
    await context.close();
  });

  test("N13: mentioning someone who cannot see the record is blocked with the reason", async ({
    browser,
  }) => {
    const answer = sqlAs(
      ESHA,
      `select can_see from public.thread_mention_check('brand', :'b'::uuid, 'brands', array[:'p']::uuid[]);`,
      { b: BRAND.placeholderFitness.id, p: LOKESH.id },
    );
    expect(answer).toBe("f");
    const { context, page } = await as(browser, ESHA);
    await page.goto("/brands");
    await badgesLoaded(page);
    await badgeOf(page, "brand", BRAND.placeholderFitness.id).click();
    const chat = chatWindow(page, BRAND.placeholderFitness.name);
    const box = chat.getByRole("textbox", { name: "Message" });
    await box.fill("N13 please check @Lok");
    const option = chat.getByRole("option", { name: /Lokesh T\./ });
    await expect(option).toContainText("Lokesh T. can't see this record");
    await box.press("Enter");
    await expect(chat.getByRole("alert")).toHaveText(
      "Lokesh T. can't see this record",
    );
    await expect(box).toHaveValue("N13 please check @Lok");
    expect(
      localSql(
        `select count(*) from public.thread_messages where body like 'N13%';`,
      ),
    ).toBe("0");
    await box.fill("");
    await context.close();
  });

  test("N15: pinned chats stay open and live on another page; 3 fit, a 4th asks to close one", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, BHARAT);
    await page.goto("/brands");
    await badgesLoaded(page);
    for (const brand of [
      BRAND.demoFoods,
      BRAND.testThreads,
      BRAND.sampleSkincare,
    ]) {
      await badgeOf(page, "brand", brand.id).click();
      const chat = chatWindow(page, brand.name);
      await expect(chat).toBeVisible();
      await chat.getByRole("button", { name: "Pin to the dock" }).click();
      await expect(chat).toBeHidden();
      // Fold it so the next row's badge is not under the dock.
      await page
        .getByRole("region", { name: "Pinned remarks" })
        .getByRole("button", { name: `Fold ${brand.name}` })
        .click();
    }
    const dock = page.getByRole("region", { name: "Pinned remarks" });
    await expect(dock.locator("[data-dock-item]")).toHaveCount(3);
    await badgeOf(page, "brand", BRAND.mockMotors.id).click();
    const fourth = chatWindow(page, BRAND.mockMotors.name);
    await fourth.getByRole("button", { name: "Pin to the dock" }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: "The dock holds 3 chats" }),
    ).toBeVisible();
    await expect(fourth).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Keep the dock as it is" }).click();

    // A client-side move to another page: the dock stays, and stays live.
    // The brand is linked twice: in the matrix and on its card.
    await page
      .getByRole("list", { name: "Brands", exact: true })
      .getByRole("link", { name: BRAND.demoFoods.name, exact: true })
      .click();
    await expect(page).toHaveURL(
      (url) => url.pathname === `/brands/${BRAND.demoFoods.slug}`,
    );
    await expect(
      page.getByRole("heading", { level: 1, name: BRAND.demoFoods.name }),
    ).toBeVisible();
    await expect(dock.locator("[data-dock-item]")).toHaveCount(3);
    const pinned = dock.locator(`[data-dock-item="${BRAND.demoFoods.name}"]`);
    await dock
      .getByRole("button", { name: `Open ${BRAND.demoFoods.name}` })
      .click();
    await expect(pinned.getByText(SECRET)).toBeVisible();
    // Give the private channel a moment to join, then a message from someone else arrives.
    await page.waitForTimeout(2_000);
    localSql(
      `insert into public.thread_messages (thread_id, author_id, body) values (:'t'::uuid, :'a'::uuid, 'N15 live message from Esha');`,
      { t: seeded.demoFoods, a: ESHA.id },
    );
    await expect(pinned.getByText("N15 live message from Esha")).toBeVisible({
      timeout: 15_000,
    });
    await screenshot(page, "n15-dock");
    await context.close();
  });

  test("N19: a KPI tile's speech bubble opens that KPI's chat, the same on the scorecard and the Overview; the tile opens How it is measured", async ({
    browser,
  }) => {
    test.skip(
      bharatKpiCode === "",
      "no KPI is defined for the Business Head role in the seed",
    );
    const { context, page } = await as(browser, BHARAT);
    await page.goto(`/kpis?person=${BHARAT.id}`);
    const tile = page.locator(`[data-kpi-tile="${bharatKpiCode}"]`);
    await expect(tile).toBeVisible();
    await tile.locator("[data-badge]").click();
    const chat = page.getByRole("dialog", { name: /· Bharat T\.$/ });
    await expect(chat).toBeVisible();
    const label = (await chat.getByRole("heading").first().textContent()) ?? "";
    await send(chat, "N19 KPI note from the scorecard");
    await expect(
      chat
        .locator('[data-own="true"]')
        .getByText("N19 KPI note from the scorecard")
        .last(),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(chat).toBeHidden();
    expect(
      localSql(
        `select record_type || ' ' || record_id || ' ' || anchor from public.threads t
         where exists (select 1 from public.thread_messages m where m.thread_id = t.id and m.body = 'N19 KPI note from the scorecard');`,
      ),
    ).toBe(`kpi ${BHARAT.id} kpi:${bharatKpiCode}`);

    await tile.locator('button[aria-haspopup="dialog"]').click();
    const how = page.locator(`[data-kpi-window="${bharatKpiCode}"]`);
    await expect(
      how.getByRole("heading", { name: "How it is measured" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.goto("/");
    const overview = page.locator(`[data-kpi-tile="${bharatKpiCode}"]`);
    await overview.locator("[data-badge]").click();
    const same = page.getByRole("dialog", { name: label });
    await expect(
      same.getByText("N19 KPI note from the scorecard").last(),
    ).toBeVisible();
    await context.close();
  });

  test("N21: a page remark with no chosen person goes to the page owner, named with their notification preview; they get one notification and see it first", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, CHITRA);
    await page.goto("/brands");
    await expect(page.getByTestId("page-owner-line")).toHaveText(
      "Remarks here go to Bharat T. unless you pick someone else.",
    );
    await page.getByRole("button", { name: /^Remarks on this page/ }).click();
    const chat = chatWindow(page, "Brands");
    await chat.getByRole("radio", { name: "Instruction" }).click();
    await expect(chat.getByTestId("remark-owner")).toHaveText("Bharat T.");
    await expect(chat.getByTestId("notification-preview")).toHaveText(
      "Chitra T. assigned you an instruction on Brands",
    );
    await expect(chat.getByTestId("who-is-told")).toContainText(
      "Bharat T. is told at once",
    );
    await screenshot(page, "n21-new-remark");
    await send(chat, "N21 please review the brand list");
    await expect(
      chat
        .locator('[data-own="true"]')
        .getByText("N21 please review the brand list")
        .last(),
    ).toBeVisible();
    await context.close();

    const thread = localSql(
      `select t.id from public.threads t join public.thread_messages m on m.thread_id = t.id
       where m.body = 'N21 please review the brand list';`,
    );
    expect(thread).toMatch(UUID);
    expect(
      localSql(
        `select assignee_id from public.threads where id = :'t'::uuid;`,
        { t: thread },
      ),
    ).toBe(BHARAT.id);
    expect(
      localSql(
        `select count(*) from public.notifications where recipient_id = :'p'::uuid and thread_id = :'t'::uuid;`,
        {
          p: BHARAT.id,
          t: thread,
        },
      ),
    ).toBe("1");
    expect(
      localSql(
        `select title from public.notifications where recipient_id = :'p'::uuid and thread_id = :'t'::uuid;`,
        {
          p: BHARAT.id,
          t: thread,
        },
      ),
    ).toBe("Chitra T. assigned you an instruction on Brands");

    const bharat = await as(browser, BHARAT);
    await bharat.page.goto("/brands");
    await bharat.page
      .getByRole("button", { name: /^Remarks, \d+ unread$/ })
      .click();
    const list = bharat.page.getByRole("dialog", { name: "Remarks" });
    await expect(
      list.locator("[data-conversation-row]").first(),
    ).toHaveAttribute("data-conversation-row", "Brands");
    await screenshot(bharat.page, "n21-remarks-list");
    await bharat.context.close();
  });

  test("N20: the Remarks list shows every conversation the person can see and no others, its filters work, and Go to KPI docks the chat and outlines the tile", async ({
    browser,
  }) => {
    test.skip(
      eshaKpiCode === "",
      "no KPI is defined for the Head of Sales role in the seed",
    );
    // The instruction to her on Placeholder Fitness waits no more: she answered
    // it (N6 does that too, but not when this test runs without it).
    reply(ESHA, seeded.fitness, "N20 the numbers are sent");
    expect(
      localSql(`select status from public.threads where id = :'t'::uuid;`, {
        t: seeded.fitness,
      }),
    ).toBe("answered");
    // What RLS shows Esha: one conversation per record (a KPI: per tile; a page: per page).
    const expected = sqlAs(
      ESHA,
      `select coalesce(string_agg(label, '|' order by label), '') from (
         select distinct on (record_type, coalesce(record_id::text, page_key),
                             case when record_type = 'kpi' then anchor end) record_label as label
         from public.threads
         order by record_type, coalesce(record_id::text, page_key),
                  case when record_type = 'kpi' then anchor end, coalesce(last_message_at, created_at) desc) c;`,
    );
    const { context, page } = await as(browser, ESHA);
    await page.goto("/brands");
    await page.getByRole("button", { name: REMARKS_BUTTON }).click();
    const list = page.getByRole("dialog", { name: "Remarks" });
    const rows = list.locator("[data-conversation-row]");
    await expect(rows.first()).toBeVisible();
    const labels = (
      await rows.evaluateAll((els) =>
        els.map((el) => el.getAttribute("data-conversation-row") ?? ""),
      )
    )
      .sort()
      .join("|");
    expect(labels).toBe(expected.split("|").sort().join("|"));
    // Bharat's own KPI chat is on a scorecard Esha cannot see.
    expect(labels).not.toContain("· Bharat T.");

    const kpiLabel = localSql(
      `select record_label from public.threads where id = :'t'::uuid;`,
      { t: seeded.eshaKpi },
    );
    expect(kpiLabel).toMatch(/· Esha T\.$/);
    const kpiRow = list.locator(`[data-conversation-row="${kpiLabel}"]`);
    await list.getByRole("button", { name: /^KPIs/ }).click();
    await expect(kpiRow).toBeVisible();
    for (const label of await rows.evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-conversation-row")),
    )) {
      expect(
        localSql(
          `select bool_and(record_type = 'kpi') from public.threads where record_label = :'l';`,
          { l: label ?? "" },
        ),
      ).toBe("t");
    }
    await list.getByRole("button", { name: /^Waiting for me/ }).click();
    await expect(kpiRow).toBeVisible();
    await expect(
      list.locator(
        `[data-conversation-row="${BRAND.placeholderFitness.name}"]`,
      ),
    ).toHaveCount(0);
    await list.getByRole("button", { name: /^Open/ }).click();
    await expect(kpiRow).toBeVisible();
    await list.getByRole("button", { name: /^All/ }).click();
    await expect(rows).toHaveCount(expected.split("|").length);
    await kpiRow.getByRole("button").click();

    const chat = chatWindow(page, kpiLabel);
    await expect(chat.getByText("N20 why did this dip")).toBeVisible();
    await expect(
      chat.getByRole("button", { name: "Back to remarks" }),
    ).toBeVisible();
    await chat.getByRole("button", { name: "Go to KPI" }).click();
    await expect(chat).toBeHidden();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === "/kpis" && url.searchParams.get("person") === ESHA.id,
    );
    const tile = page.locator(`[data-kpi-tile="${eshaKpiCode}"]`);
    await expect(tile).toHaveAttribute("data-outlined", "true");
    await expect(
      page.locator(`[data-dock-item="${kpiLabel}"]`),
    ).toHaveAttribute("data-folded", "true");
    await screenshot(page, "n20-go-to-kpi");
    await context.close();
  });

  test("N22: a role that cannot raise typed remarks replies and becomes a watcher, but cannot start one with an owner", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, FARHAN);
    await page.goto(`/?thread=${seeded.sales}`);
    const chat = chatWindow(page, "Sales pipeline");
    await expect(chat).toBeVisible();
    await expect(chat.getByText("N22 pipeline review on Monday")).toBeVisible();
    await send(chat, "N22 I will bring the numbers");
    await expect(
      chat
        .locator('[data-own="true"]')
        .getByText("N22 I will bring the numbers")
        .last(),
    ).toBeVisible();
    await expect(chat.locator("[data-pending]")).toHaveCount(0);
    expect(
      localSql(
        `select role from public.thread_participants where thread_id = :'t'::uuid and person_id = :'p'::uuid;`,
        {
          t: seeded.sales,
          p: FARHAN.id,
        },
      ),
    ).toBe("watcher");

    await chat.getByRole("button", { name: "New remark" }).click();
    await expect(chat.getByRole("radio", { name: "Note" })).toBeEnabled();
    for (const type of [
      "Instruction",
      "Question",
      "Feedback",
      "Decision",
      "Escalation",
    ]) {
      await expect(chat.getByRole("radio", { name: type })).toBeDisabled();
    }
    await expect(
      chat.getByText(
        /Remarks with an owner and a reply-by are started by managers/,
      ),
    ).toBeVisible();
    // The database refuses it too.
    expect(
      sqlAs(
        FARHAN,
        `select can_start from public.thread_defaults('page', null, 'sales', null, 'instruction'::public.thread_type);`,
      ),
    ).toBe("f");
    await context.close();
  });

  test("P5 S-14: a sent message is corrected and removed, and reacted to, live for the other person; an open correction survives what comes in", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const first = "S-14 the shoot is on Thursday";
    const second = "S-14 the shoot is on Friday";
    const thread = startThread(BHARAT, {
      recordType: "brand",
      recordId: BRAND.mockMotors.id,
      pageKey: "brands",
      type: "note",
      body: first,
    });
    const mine = localSql(
      `select id from public.thread_messages where thread_id = :'t'::uuid and kind = 'message' order by created_at limit 1;`,
      { t: thread },
    );
    const writer = await as(browser, BHARAT);
    const reader = await as(browser, ESHA);
    for (const { page } of [writer, reader])
      await page.goto(`/brands/${BRAND.mockMotors.slug}?thread=${thread}`);
    const chat = chatWindow(writer.page, BRAND.mockMotors.name);
    const other = chatWindow(reader.page, BRAND.mockMotors.name);
    const bubble = (scope: Locator) =>
      scope.locator(`[data-message-id="${mine}"]`);
    await expect(bubble(chat).getByText(first)).toBeVisible();
    await expect(bubble(other).getByText(first)).toBeVisible();
    // Nobody is offered to change what somebody else wrote.
    await expect(
      bubble(other).getByRole("button", { name: "Edit your message" }),
    ).toHaveCount(0);
    // Give the private channels a moment to join.
    await writer.page.waitForTimeout(2_000);

    // A reaction, by name for who wrote it.
    await bubble(other)
      .getByRole("button", { name: "React to Bharat T.'s message" })
      .click();
    await bubble(other).getByRole("button", { name: "Looking" }).click();
    await expect(
      bubble(chat).getByRole("list", { name: "Reactions" }),
    ).toContainText("Esha T.", { timeout: 15_000 });

    await bubble(chat)
      .getByRole("button", { name: "Edit your message" })
      .press("Enter");
    const field = chat.getByRole("textbox", { name: "Your message" });
    await expect(field).toBeFocused();
    await field.fill(second);
    const answer = reply(ESHA, thread, "S-14 which day?");
    await expect(chat.locator(`[data-message-id="${answer}"]`)).toBeVisible({
      timeout: 15_000,
    });
    await expect(field).toHaveValue(second);

    // No connection: it says so and keeps the text.
    await writer.context.setOffline(true);
    await field.press("Enter");
    await expect(
      chat.getByRole("alert").filter({ hasText: "did not answer" }),
    ).toBeVisible();
    await expect(field).toHaveValue(second);
    await writer.context.setOffline(false);
    await field.press("Enter");
    await expect(field).toBeHidden();
    await expect(bubble(chat).getByText(second)).toBeVisible();

    await expect(bubble(other).getByText(second)).toBeVisible({
      timeout: 15_000,
    });
    await bubble(other)
      .getByRole("button", { name: "Edited (show what it said first)" })
      .click();
    await expect(
      bubble(other).getByText(`It said first: ${first}`),
    ).toBeVisible();

    // On a phone: nothing sticks out, by day.
    await writer.page.setViewportSize({ width: 375, height: 812 });
    await bubble(chat)
      .getByRole("button", { name: "Edit your message" })
      .click();
    await settle(writer.page);
    expect(
      await chat
        .getByRole("log")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
    await screenshot(writer.page, "s14-edit-375");
    await field.press("Escape");
    await expect(chat).toBeVisible();

    await bubble(chat)
      .getByRole("button", { name: "Remove your message" })
      .click();
    await bubble(chat).getByRole("button", { name: "Remove message" }).click();
    for (const scope of [chat, other])
      await expect(bubble(scope).getByText("Message removed")).toBeVisible({
        timeout: 15_000,
      });
    await expect(bubble(other).getByText(first)).toHaveCount(0);
    localSql(
      `delete from public.message_reactions where thread_id = :'t'::uuid;`,
      { t: thread },
    );
    await writer.context.close();
    await reader.context.close();
  });

  test.describe("accessibility", () => {
    test.use({ bypassCSP: true });

    test("the brands, brand and scorecard pages and the open window pass axe at desktop and 375 px, by day and by night", async ({
      browser,
    }) => {
      test.setTimeout(240_000);
      const { context, page } = await as(browser, BHARAT);
      for (const viewport of [
        { width: 1280, height: 720 },
        { width: 375, height: 812 },
      ]) {
        await page.setViewportSize(viewport);
        for (const scheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          const where = (name: string) =>
            `${name} at ${viewport.width} px by ${scheme === "dark" ? "night" : "day"}`;

          await page.goto("/brands");
          await badgesLoaded(page);
          await settle(page);
          await expectNoAxeViolations(page, where("/brands"));

          await badgeOf(page, "brand", BRAND.testThreads.id).click();
          const chat = chatWindow(page, BRAND.testThreads.name);
          await expect(chat.locator("[data-message-id]").first()).toBeVisible();
          await settle(page);
          await expectNoAxeViolations(page, where("the remark window"));
          await chat.getByRole("button", { name: "New remark" }).click();
          await settle(page);
          await expectNoAxeViolations(page, where("the new remark form"));
          await page.keyboard.press("Escape");

          await page.getByRole("button", { name: REMARKS_BUTTON }).click();
          await expect(
            page
              .getByRole("dialog", { name: "Remarks" })
              .locator("[data-conversation-row]")
              .first(),
          ).toBeVisible();
          await settle(page);
          await expectNoAxeViolations(page, where("the Remarks list"));
          await page.keyboard.press("Escape");

          await page.goto(`/brands/${BRAND.demoFoods.slug}`);
          await expect(
            page.getByRole("heading", { level: 1, name: BRAND.demoFoods.name }),
          ).toBeVisible();
          await settle(page);
          await expectNoAxeViolations(
            page,
            where(`/brands/${BRAND.demoFoods.slug}`),
          );

          await page.goto("/kpis");
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await settle(page);
          await expectNoAxeViolations(page, where("/kpis"));
          if (viewport.width === 375 && scheme === "light")
            await screenshot(page, "kpis-375");
        }
      }
      await context.close();
    });
  });
});
