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

// Independent QA and security checks of the remarks UI (P1-T10 review).
// Written by the reviewer, not the builder. Runs after n-threads.spec.ts with
// --workers=1 (the file name sorts after it), against local Supabase only.
//
// People: Asha (founder), Harish (account manager) and one person who cannot
// read Mock Motors, chosen at run time from Nikhil, Meera and Kavya. None of
// them is used by n-threads.spec.ts. Identity ids start with "e2eq10-".
// Cleanup: every person is unlinked and their test account removed; remarks
// stay until the next `supabase db reset` (G-17).

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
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
const ASHA = P("01", "Asha");
const HARISH = P("08", "Harish");
const CANDIDATES = [P("14", "Nikhil"), P("13", "Meera"), P("11", "Kavya")];

const MOTORS = {
  id: "b0000000-0000-4000-8000-000000000004",
  slug: "mock-motors",
  name: "Mock Motors",
};
const SKINCARE = {
  id: "b0000000-0000-4000-8000-000000000003",
  slug: "sample-skincare",
  name: "Sample Skincare",
};

const SECRET = "QA10 secret: the Mock Motors pricing sheet moves on Friday";
const XSS_BODY =
  'QA10 xss <img src=x onerror="window.__qaXss=1"><script>window.__qaXss=2</script> [click](javascript:window.__qaXss=3) javascript:window.__qaXss=4 https://example.invalid/ok';
const XSS_NAME = '<img src=x onerror="window.__qaXss=5">report.pdf';
const PAGE_SECRET = "QA10 page secret on the sales page";

// ---------------------------------------------------------------- database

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

function refused(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch {
    return true;
  }
}

function startThread(
  who: Person,
  input: {
    recordType: string;
    recordId: string | null;
    pageKey: string;
    type: string;
    body: string;
  },
): string {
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
       p_anchor => null, p_type => :'ty'::public.thread_type, p_body => :'body');`,
    {
      rt: input.recordType,
      rid: input.recordId ?? "",
      pk: input.pageKey,
      ty: input.type,
      body: input.body,
    },
  );
  expect(id, `start_thread as ${who.name}`).toMatch(UUID);
  return id;
}

function reply(
  who: Person,
  threadId: string,
  body: string,
  attachments = "",
): string {
  const found = localSql(
    `select id from public.thread_messages where thread_id = :'t'::uuid and body = :'body' limit 1;`,
    { t: threadId, body },
  );
  if (UUID.test(found)) return found;
  const id = sqlAs(
    who,
    `insert into public.thread_messages (thread_id, author_id, body, attachments)
     values (:'t'::uuid, :'author'::uuid, :'body', nullif(:'att', '')::jsonb) returning id;`,
    { t: threadId, author: who.id, body, att: attachments },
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
     values ('e2eq10-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2eq10-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2eq10-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.id, email: who.email },
  );
}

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
  viewport = { width: 1280, height: 800 },
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    storageState: sessions.get(who.id),
    viewport,
  });
  const page = await context.newPage();
  return { context, page };
}

async function settle(page: Page) {
  await page.waitForFunction(
    () =>
      document.querySelector("[data-starting-style], [data-ending-style]") ===
        null &&
      document
        .getAnimations()
        .every(
          (a) =>
            a.playState !== "running" ||
            a.effect?.getTiming().iterations === Infinity,
        ),
  );
}

function badge(page: Page, recordType: string, recordId: string): Locator {
  return page.locator(`[data-badge="${recordType}|${recordId}||"]`).first();
}

async function badgesLoaded(page: Page) {
  await expect(page.locator("[data-badge]").first()).toHaveAttribute(
    "data-open-count",
    /\d+/,
  );
}

/** The element that scrolls the page: the window or the shell's main. */
async function scrollState(page: Page) {
  return page.evaluate(() => ({
    window: window.scrollY,
    main: document.getElementById("main")?.scrollTop ?? 0,
  }));
}

// ---------------------------------------------------------------- tests

test.describe("remarks review (P1-T10 QA)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  let OUTSIDER: Person = CANDIDATES[0];
  const ids = {
    motors: "",
    secretMsg: "",
    harishReply: "",
    xssMsg: "",
    page: "",
  };

  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(240_000);
    const folder = info.outputPath("sessions");
    mkdirSync(folder, { recursive: true });
    for (const who of [ASHA, HARISH, ...CANDIDATES])
      await prepareSession(browser, who, folder);

    const outsider = CANDIDATES.find(
      (c) =>
        sqlAs(c, `select count(*) from public.brands where id = :'b'::uuid;`, {
          b: MOTORS.id,
        }) === "0" && sqlAs(c, `select public.can_see_page('sales');`) === "f",
    );
    expect(
      outsider,
      "someone who cannot read Mock Motors or Sales",
    ).toBeTruthy();
    OUTSIDER = outsider!;
    expect(
      sqlAs(
        HARISH,
        `select count(*) from public.brands where id = :'b'::uuid;`,
        {
          b: MOTORS.id,
        },
      ),
    ).toBe("1");

    ids.motors = startThread(ASHA, {
      recordType: "brand",
      recordId: MOTORS.id,
      pageKey: "brands",
      type: "note",
      body: SECRET,
    });
    ids.secretMsg = localSql(
      `select id from public.thread_messages where thread_id = :'t'::uuid order by created_at limit 1;`,
      { t: ids.motors },
    );
    ids.xssMsg = reply(
      ASHA,
      ids.motors,
      XSS_BODY,
      JSON.stringify([
        { name: XSS_NAME, url: "https://example.invalid/r.pdf" },
      ]),
    );
    ids.harishReply = reply(
      HARISH,
      ids.motors,
      "QA10 Harish answers on the right",
    );
    ids.page = startThread(ASHA, {
      recordType: "page",
      recordId: null,
      pageKey: "sales",
      type: "note",
      body: PAGE_SECRET,
    });
  });

  test.afterAll(() => {
    for (const who of [ASHA, HARISH, ...CANDIDATES]) unlink(who);
  });

  test("Q1 window: 540 px and centred at 1280, a 90% sheet at 375; the page never moves and typed input stays", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, HARISH);
    await page.goto("/brands");
    await badgesLoaded(page);
    // Make the page long enough to scroll, then scroll it a little.
    await page.evaluate(() => {
      const pad = document.createElement("div");
      pad.style.height = "2400px";
      pad.dataset.qaPad = "";
      document.getElementById("main")?.appendChild(pad);
    });
    await page.evaluate(() => {
      window.scrollTo(0, 60);
      const main = document.getElementById("main");
      if (main) main.scrollTop = 60;
    });
    const filter = page.getByRole("searchbox", { name: "Search brands" });
    await filter.fill("Mo");
    // The cards stand below the matrix: bring the badge in sight first, so the click itself does not scroll.
    await badge(page, "brand", MOTORS.id).evaluate((el) =>
      el.scrollIntoView({ block: "center" }),
    );
    const before = await scrollState(page);
    const path = new URL(page.url()).pathname;

    await badge(page, "brand", MOTORS.id).click();
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    await expect(chat.locator("[data-message-id]").first()).toBeVisible();
    await settle(page);
    const box = (await chat.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(Math.round(box.width)).toBe(540);
    expect(Math.abs(box.x + box.width / 2 - vp.width / 2)).toBeLessThanOrEqual(
      1,
    );
    expect(
      Math.abs(box.y + box.height / 2 - vp.height / 2),
    ).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(700);
    // Light backdrop, not an opaque one.
    const backdrop = await page.evaluate(() => {
      const el = document.querySelector<HTMLElement>("[data-remark-window]")
        ?.previousElementSibling as HTMLElement | null;
      return el ? getComputedStyle(el).backgroundColor : null;
    });
    expect(backdrop).toMatch(/rgba\(0, 0, 0, 0\.2\)|oklab|color-mix|rgba/);
    expect(await scrollState(page)).toEqual(before);
    expect(new URL(page.url()).pathname).toBe(path);

    // A half-typed message survives a backdrop click and a reopen.
    await chat
      .getByRole("textbox", { name: "Message" })
      .fill("QA10 draft kept");
    await page.mouse.click(10, vp.height - 10);
    await expect(chat).toBeHidden();
    expect(await scrollState(page)).toEqual(before);
    await expect(filter).toHaveValue("Mo");
    const trail: string[] = [];
    const note = async (step: string) => {
      const s = await scrollState(page);
      const pad = await page.evaluate(
        () => document.querySelector("[data-qa-pad]") !== null,
      );
      const active = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        return a
          ? `${a.tagName}${a.getAttribute("aria-label") ? `[${a.getAttribute("aria-label")}]` : ""}`
          : "none";
      });
      trail.push(
        `${step}: window=${s.window} main=${s.main} pad=${pad} active=${active}`,
      );
    };
    await note("closed by backdrop");
    await settle(page);
    await note("settled after close");
    // A DOM click, so Playwright's own scroll-into-view cannot move the page.
    await badge(page, "brand", MOTORS.id).evaluate((el) =>
      (el as HTMLElement).click(),
    );
    await note("reopened (DOM click)");
    await expect(
      page.getByRole("dialog", { name: MOTORS.name }).getByRole("textbox", {
        name: "Message",
      }),
    ).toHaveValue("QA10 draft kept");
    await note("draft shown");
    await settle(page);
    await note("settled");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await note("closed by Esc");
    await expect(filter).toHaveValue("Mo");
    test.info().annotations.push({
      type: "scroll trail",
      description: trail.join(" | "),
    });
    console.log(`Q1 scroll trail: ${trail.join(" | ")}`);
    expect.soft(await scrollState(page), trail.join(" | ")).toEqual(before);

    // Phone: a sheet at 90% of the height, at the bottom.
    await page.setViewportSize({ width: 375, height: 812 });
    await badge(page, "brand", MOTORS.id).click();
    const sheet = page.getByRole("dialog", { name: MOTORS.name });
    await expect(sheet.locator("[data-message-id]").first()).toBeVisible();
    await settle(page);
    const s = (await sheet.boundingBox())!;
    expect(Math.round(s.width)).toBe(375);
    expect(Math.abs(s.height - 0.9 * 812)).toBeLessThanOrEqual(1);
    expect(Math.abs(s.y + s.height - 812)).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    // Clean the draft so later tests start empty.
    await context.close();
  });

  test("Q2 own messages on the right, others on the left with a name", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, HARISH);
    await page.goto("/brands");
    await badgesLoaded(page);
    await badge(page, "brand", MOTORS.id).click();
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    const mine = chat.locator(`[data-message-id="${ids.harishReply}"]`);
    const theirs = chat.locator(`[data-message-id="${ids.secretMsg}"]`);
    await expect(mine).toHaveAttribute("data-own", "true");
    await expect(theirs).toHaveAttribute("data-own", "false");
    await expect(theirs.getByTestId("author")).toHaveText(ASHA.name);
    await expect(mine.getByTestId("author")).toHaveCount(0);
    const list = (await chat
      .locator("[aria-label^='Messages on']")
      .first()
      .boundingBox())!;
    const mineBubble = (await mine
      .locator("div.rounded-\\[14px\\]")
      .boundingBox())!;
    const theirBubble = (await theirs
      .locator("div.rounded-\\[14px\\]")
      .boundingBox())!;
    // Own bubble hugs the right edge, the other the left.
    expect(
      list.x + list.width - (mineBubble.x + mineBubble.width),
    ).toBeLessThan(40);
    expect(theirBubble.x - list.x).toBeLessThan(60);
    expect(mineBubble.x).toBeGreaterThan(theirBubble.x);
    await context.close();
  });

  test("Q3 Go to closes the window, docks the chat folded, navigates and outlines the record", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, HARISH);
    await page.goto("/brands");
    await badgesLoaded(page);
    await badge(page, "brand", MOTORS.id).click();
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    await expect(chat.locator("[data-message-id]").first()).toBeVisible();
    // Opening alone never navigates.
    expect(new URL(page.url()).pathname).toBe("/brands");
    await chat.getByRole("button", { name: "Go to brand" }).click();
    await expect(chat).toBeHidden();
    await expect(page).toHaveURL(
      (u) => u.pathname === `/brands/${MOTORS.slug}`,
    );
    // The record's element on the page Go to opened: the brand header.
    const anchor = page.locator(
      `header[data-remark-anchor="brand|${MOTORS.id}||"]`,
    );
    await expect(anchor).toHaveAttribute("data-outlined", "true");
    await expect
      .poll(() => anchor.evaluate((el) => (el as HTMLElement).style.outline))
      .toContain("2px solid");
    await expect(
      page.locator(`[data-dock-item="${MOTORS.name}"]`),
    ).toHaveAttribute("data-folded", "true");
    // The outline goes after about 2 seconds.
    await expect(anchor).not.toHaveAttribute("data-outlined", "true", {
      timeout: 4_000,
    });
    await context.close();
  });

  test("Q4 deep links: ?thread= and &msg= open the chat; bad, doubled or foreign ids open nothing or the no-access panel", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, HARISH);
    await page.goto(`/brands?thread=${ids.motors}&msg=${ids.secretMsg}`);
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    await expect(
      chat.locator(`[data-message-id="${ids.secretMsg}"]`),
    ).toBeVisible();
    await expect(
      page.locator(`[data-remark-anchor="brand|${MOTORS.id}||"]`),
    ).toHaveAttribute("data-outlined", "true");
    // Closing removes the link from the address, the page stays.
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(
      (u) => u.pathname === "/brands" && !u.search.includes("thread"),
    );

    // Upper-case ids are the same remark.
    await page.goto(`/brands?thread=${ids.motors.toUpperCase()}`);
    await expect(page.getByRole("dialog", { name: MOTORS.name })).toBeVisible();
    await page.keyboard.press("Escape");

    for (const bad of [
      "?thread=javascript:alert(1)",
      `?thread=${ids.motors}&thread=${ids.motors}`,
      "?thread=%2F%2Fevil.example",
      "?thread=../../etc",
    ]) {
      await page.goto(`/brands${bad}`);
      await badgesLoaded(page);
      await page.waitForTimeout(600);
      await expect(page.getByRole("dialog"), bad).toHaveCount(0);
      expect(new URL(page.url()).host, bad).toBe("127.0.0.1:3000");
    }

    // An id that does not exist reads as no access.
    await page.goto(`/brands?thread=00000000-0000-4000-8000-00000000dead`);
    await expect(
      page.getByRole("dialog", { name: "No access to this remark" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // ?alert= opens the alert window (P4-T12), also beside ?thread=. The id of
    // a remark is no alert: the plain message, and closing it cleans the address.
    for (const query of [
      `?alert=${ids.motors}`,
      `?thread=${ids.motors}&alert=${ids.motors}`,
    ]) {
      await page.goto(`/brands${query}`);
      const refused = page.getByRole("dialog", {
        name: "No access to this alert",
      });
      await expect(refused).toContainText("You can't open this alert");
      await expect(page.getByRole("dialog")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page).toHaveURL(
        (u) => u.pathname === "/brands" && u.search === "",
      );
    }
    await context.close();
  });

  test("Q5 a refused person: no-access panel from a link and on the pages, and no remark text or label in any response", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, OUTSIDER);
    const bodies: string[] = [];
    page.on("response", async (r) => {
      const type = r.headers()["content-type"] ?? "";
      if (/json|text|x-component/.test(type)) {
        try {
          bodies.push(await r.text());
        } catch {
          // navigation raced the read
        }
      }
    });
    for (const id of [ids.motors, ids.page]) {
      await page.goto(`/?thread=${id}&msg=${ids.secretMsg}`);
      const panel = page.getByRole("dialog", {
        name: "No access to this remark",
      });
      await expect(panel).toBeVisible();
      // The home names no record, so there is nothing to ask for from here (S-12).
      await expect(
        panel.getByRole("link", { name: "Request access" }),
      ).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
    await page.goto(`/brands/${MOTORS.slug}`);
    await expect(
      page.getByRole("heading", {
        name: "You do not have access to this brand",
      }),
    ).toBeVisible();
    const seesScorecard =
      sqlAs(
        OUTSIDER,
        `select public.can_see_kpi_scope('person', :'p'::uuid);`,
        { p: HARISH.id },
      ) === "t";
    if (!seesScorecard) {
      await page.goto(`/kpis?person=${HARISH.id}`);
      await expect(
        page.getByRole("heading", {
          name: "You do not have access to this scorecard",
        }),
      ).toBeVisible();
    }
    await page.goto(`/kpis?person=not-a-uuid`);
    await expect(
      page.getByRole("heading", {
        name: "You do not have access to this scorecard",
      }),
    ).toBeVisible();
    await page.waitForTimeout(500);
    const all = bodies.join("\n");
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain(PAGE_SECRET);
    expect(all).not.toContain("QA10 xss");
    expect(all).not.toContain("Mock Motors pricing");
    // The brand's own name is not sent either (the brand page answered no access).
    expect(all.includes(`"name":"${MOTORS.name}"`)).toBe(false);
    await context.close();
  });

  test("Q6 badges on every brand row, the brand header and every KPI tile (scorecard and Overview)", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, HARISH);
    await page.goto("/brands");
    await badgesLoaded(page);
    const rows = page.locator("[data-brand-row]");
    const n = await rows.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i += 1) {
      await expect(rows.nth(i).locator("[data-badge^='brand|']")).toHaveCount(
        1,
      );
    }
    await expect(badge(page, "brand", MOTORS.id)).toHaveAttribute(
      "data-open-count",
      /^[1-9]/,
    );
    await page.goto(`/brands/${MOTORS.slug}`);
    await expect(
      page.locator(`header [data-badge="brand|${MOTORS.id}||"]`),
    ).toHaveCount(1);

    const role = localSql(`select role from public.people where id = :'p';`, {
      p: HARISH.id,
    });
    const kpis = Number(
      localSql(
        `select count(*) from public.kpi_definitions where role = :'r'::public.app_role and department_code is null and not retired;`,
        {
          r: role,
        },
      ),
    );
    for (const where of [`/kpis?person=${HARISH.id}`, "/"]) {
      await page.goto(where);
      const tiles = page.locator("[data-kpi-tile]");
      if (kpis === 0) {
        await expect(tiles).toHaveCount(0);
        continue;
      }
      await expect(tiles).toHaveCount(kpis);
      for (let i = 0; i < kpis; i += 1) {
        await expect(
          tiles.nth(i).locator(`[data-badge^="kpi|${HARISH.id}||kpi:"]`),
        ).toHaveCount(1);
      }
    }
    await context.close();
  });

  test("Q7 empty and error states", async ({ browser }) => {
    const { context, page } = await as(browser, HARISH);
    await page.goto("/brands");
    await badgesLoaded(page);
    await badge(page, "brand", SKINCARE.id).click({ force: true });
    const empty = page.getByRole("dialog", { name: SKINCARE.name });
    await expect(empty.getByText("No remarks here yet")).toBeVisible();
    await page.keyboard.press("Escape");

    await page.route(/\/rest\/v1\/thread_messages\?/, (r) =>
      r.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
    );
    await badge(page, "brand", MOTORS.id).click();
    const broken = page.getByRole("dialog", { name: MOTORS.name });
    await expect(
      broken.getByText("The conversation could not be loaded"),
    ).toBeVisible();
    await expect(broken.getByText(SECRET)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.unroute(/\/rest\/v1\/thread_messages\?/);

    // Badges keep the page usable when their call fails.
    await page.route(/\/rest\/v1\/rpc\/thread_badges_for/, (r) =>
      r.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
    );
    await page.goto("/brands");
    await expect(page.locator("[data-brand-row]").first()).toBeVisible();
    await expect(page.locator("[data-badge]").first()).toBeAttached();
    await page.unroute(/\/rest\/v1\/rpc\/thread_badges_for/);

    // The Remarks list error state.
    await page.route(/\/rest\/v1\/threads\?/, (r) =>
      r.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
    );
    await page
      .getByRole("button", { name: /^Remarks(, \d+ unread)?$/ })
      .click();
    await expect(
      page
        .getByRole("dialog", { name: "Remarks" })
        .getByText("Your remarks could not be loaded"),
    ).toBeVisible();
    await context.close();
  });

  test("Q8 keyboard only: Tab to a badge, Enter opens, focus stays in the window, Esc closes and focus returns", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, HARISH);
    await page.goto("/brands");
    await badgesLoaded(page);
    const target = `brand|${MOTORS.id}||`;
    let found = false;
    for (let i = 0; i < 300 && !found; i += 1) {
      await page.keyboard.press("Tab");
      found = await page.evaluate(
        (t) => document.activeElement?.getAttribute("data-badge") === t,
        target,
      );
    }
    expect(found, "the Mock Motors badge is reachable with Tab").toBe(true);
    await page.keyboard.press("Enter");
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    await expect(chat.locator("[data-message-id]").first()).toBeVisible();
    const firstFocus = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return a
        ? `${a.tagName}${a.getAttribute("aria-label") ? `[${a.getAttribute("aria-label")}]` : ""}`
        : "none";
    });
    console.log(`Q8 focus after opening with Enter: ${firstFocus}`);
    // docs/03 §2 Accessibility: "Focus starts in the composer".
    await expect
      .soft(chat.getByRole("textbox", { name: "Message" }), firstFocus)
      .toBeFocused();
    const outside: string[] = [];
    for (const key of [
      ...Array(30).fill("Tab"),
      ...Array(15).fill("Shift+Tab"),
    ]) {
      await page.keyboard.press(key);
      const where = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a) return "none";
        if (a.closest("[data-remark-window]")) return "in";
        if (a.hasAttribute("data-base-ui-focus-guard")) return "guard";
        return a.outerHTML.slice(0, 80);
      });
      if (where !== "in") outside.push(`${key}: ${where}`);
    }
    expect(outside, "focus left the window").toEqual([]);
    // Reply and send with the keyboard.
    await chat.getByRole("textbox", { name: "Message" }).focus();
    await page.keyboard.type("QA10 sent with the keyboard");
    await page.keyboard.press("Enter");
    await expect(chat.getByText("QA10 sent with the keyboard")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(chat).toBeHidden();
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.getAttribute("data-badge")),
      )
      .toBe(target);
    await context.close();
  });

  test("Q9 security: message bodies and file names render as text, links are https only", async ({
    browser,
  }) => {
    // The database refuses a non-https link and a file of another remark.
    expect(
      refused(() =>
        reply(
          ASHA,
          ids.motors,
          "QA10 js link",
          JSON.stringify([{ name: "x", url: "javascript:alert(1)" }]),
        ),
      ),
      "javascript: link refused",
    ).toBe(true);
    expect(
      refused(() =>
        reply(
          ASHA,
          ids.motors,
          "QA10 foreign path",
          JSON.stringify([
            {
              name: "y.pdf",
              path: `thread/${ids.page}/00000000-0000-4000-8000-000000000001/y.pdf`,
            },
          ]),
        ),
      ),
      "a file not attached to this remark refused",
    ).toBe(true);

    const { context, page } = await as(browser, HARISH);
    await page.goto(`/brands?thread=${ids.motors}`);
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    const msg = chat.locator(`[data-message-id="${ids.xssMsg}"]`);
    await expect(msg).toBeVisible();
    await expect(msg).toContainText('<img src=x onerror="window.__qaXss=1">');
    await expect(msg).toContainText("<script>");
    await expect(msg.locator("img, script")).toHaveCount(0);
    const hrefs = await chat
      .locator("a")
      .evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    expect(
      hrefs.filter((h) => !/^https:\/\//.test(h) && h !== "/no-access"),
    ).toEqual([]);
    const file = msg.getByRole("link", { name: XSS_NAME });
    await expect(file).toHaveAttribute("href", "https://example.invalid/r.pdf");
    await expect(file).toHaveAttribute("rel", /noopener/);
    await expect(file).toHaveAttribute("rel", /noreferrer/);
    expect(
      await page.evaluate(() => (window as { __qaXss?: number }).__qaXss),
    ).toBeUndefined();
    await context.close();
  });

  test("Q13 round 2 L-1: A's draft, the session ends without the sign-out form, B signs in on the same browser and never sees it", async ({
    browser,
  }) => {
    const { readFileSync } = await import("node:fs");
    const cookiesOf = (who: Person) =>
      (
        JSON.parse(readFileSync(sessions.get(who.id)!, "utf8")) as {
          cookies: Parameters<BrowserContext["addCookies"]>[0];
        }
      ).cookies;
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    await context.addCookies(cookiesOf(ASHA));
    const page = await context.newPage();
    await page.goto("/brands");
    await badgesLoaded(page);
    // A draft from before round 2 (no person in the key) must go too.
    await page.evaluate(() =>
      localStorage.setItem(
        "kiganto.remarks.draft.brand|legacy||",
        "QA10 legacy draft",
      ),
    );
    await badge(page, "brand", MOTORS.id).click();
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    await chat
      .getByRole("textbox", { name: "Message" })
      .fill("QA10 Asha's private draft");
    await page.keyboard.press("Escape");
    const draftKeys = () =>
      page.evaluate(() =>
        Object.keys(localStorage).filter((k) =>
          k.startsWith("kiganto.remarks.draft."),
        ),
      );
    expect(
      (await draftKeys()).some((k) => k.includes(`${ASHA.id}:`)),
      "A's draft is stored under A",
    ).toBe(true);

    // The session ends without the sign-out form: the cookies just go.
    await context.clearCookies();
    await context.addCookies(cookiesOf(HARISH));
    await page.goto("/brands");
    await badgesLoaded(page);
    const left = await draftKeys();
    expect(left.filter((k) => !k.includes(`${HARISH.id}:`))).toEqual([]);
    const all = await page.evaluate(() => JSON.stringify(localStorage));
    expect(all).not.toContain("QA10 Asha's private draft");
    expect(all).not.toContain("QA10 legacy draft");
    await badge(page, "brand", MOTORS.id).click();
    await expect(
      page
        .getByRole("dialog", { name: MOTORS.name })
        .getByRole("textbox", { name: "Message" }),
    ).toHaveValue("");
    const dock = await page.evaluate(() =>
      Object.keys(sessionStorage).filter((k) =>
        k.startsWith("kiganto.remarks.dock"),
      ),
    );
    expect(dock.filter((k) => !k.endsWith(HARISH.id))).toEqual([]);
    await context.close();
  });

  test("Q14 round 2: Reopen shows whenever thread_rights.can_reopen is true, for a watcher too", async ({
    browser,
  }) => {
    const body = "QA10 question to reopen";
    let id = localSql(
      `select t.id from public.threads t join public.thread_messages m on m.thread_id = t.id
       where m.body = :'body' limit 1;`,
      { body },
    );
    if (!UUID.test(id)) {
      id = sqlAs(
        ASHA,
        `select public.start_thread(
           p_record_type => 'brand', p_record_id => :'b'::uuid, p_page_key => 'brands',
           p_anchor => null, p_type => 'question'::public.thread_type, p_body => :'body',
           p_assignee_id => :'owner'::uuid);`,
        // Asha owns it herself, so Harish is only a watcher.
        { b: MOTORS.id, body, owner: ASHA.id },
      );
    }
    expect(id).toMatch(UUID);
    sqlAs(
      ASHA,
      `update public.threads set status = 'resolved' where id = :'t'::uuid and status <> 'resolved';`,
      { t: id },
    );
    sqlAs(
      HARISH,
      `insert into public.thread_participants (thread_id, person_id, role)
       values (:'t'::uuid, :'p'::uuid, 'watcher') on conflict do nothing;`,
      { t: id, p: HARISH.id },
    );
    expect(
      sqlAs(
        HARISH,
        `select is_raiser::text || is_assignee::text || can_reopen::text from public.thread_rights(:'t'::uuid);`,
        { t: id },
      ),
      "a watch-only person: not raiser, not owner, may reopen",
    ).toBe("falsefalsetrue");
    const { context, page } = await as(browser, HARISH);
    await page.goto(`/brands?thread=${id}`);
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    await expect(chat.getByRole("button", { name: "Reopen" })).toBeVisible();
    await context.close();
  });

  test("Q10 security: Realtime joins private thread topics with the user's token; read receipts never selected; sign-out leaves every channel", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, HARISH);
    const sent: string[] = [];
    const sockets: { closed: boolean }[] = [];
    page.on("websocket", (ws) => {
      if (!ws.url().includes("/realtime/")) return;
      const s = { closed: false };
      sockets.push(s);
      ws.on("framesent", (f) => {
        if (typeof f.payload === "string") sent.push(f.payload);
      });
      ws.on("close", () => {
        s.closed = true;
      });
    });
    const participantSelects: string[] = [];
    const participantBodies: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/rest/v1/thread_participants"))
        participantSelects.push(
          new URL(r.url()).searchParams.get("select") ?? "",
        );
    });
    page.on("response", async (r) => {
      if (r.url().includes("/rest/v1/thread_participants")) {
        try {
          participantBodies.push(await r.text());
        } catch {
          // ignore
        }
      }
    });

    await page.goto(`/brands?thread=${ids.motors}`);
    const chat = page.getByRole("dialog", { name: MOTORS.name });
    await expect(chat.locator("[data-message-id]").first()).toBeVisible();
    await expect
      .poll(() => sent.some((s) => s.includes('"phx_join"')))
      .toBe(true);

    const joins = sent
      .map((s) => {
        try {
          return JSON.parse(s) as unknown;
        } catch {
          return null;
        }
      })
      .map((m) =>
        Array.isArray(m)
          ? { topic: m[2], event: m[3], payload: m[4] }
          : (m as { topic?: string; event?: string; payload?: unknown } | null),
      )
      .filter((m) => m?.event === "phx_join") as {
      topic: string;
      payload: { config?: { private?: boolean }; access_token?: string };
    }[];
    expect(joins.length).toBeGreaterThan(0);
    for (const j of joins) {
      // P1-T11 adds one private channel per person; it may only ever be the
      // signed-in person's own topic. Every other join is a thread topic.
      if (j.topic.startsWith("realtime:person:")) {
        expect(j.topic, "only one's own person channel").toBe(
          `realtime:person:${HARISH.id}`,
        );
      } else if (j.topic.startsWith("realtime:live:")) {
        // P5-LIVE: one empty hint for each kind of page, private as well.
        expect(j.topic).toMatch(/^realtime:live:[a-z_]+$/);
      } else {
        expect(j.topic).toMatch(
          /^realtime:thread:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        );
      }
      expect(j.payload.config?.private, j.topic).toBe(true);
      const token = j.payload.access_token ?? "";
      expect(token, "joined with a token").not.toBe("");
      expect(token, "not the publishable key").not.toBe(PUBLISHABLE_KEY);
      const claims = JSON.parse(
        Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
      ) as { role?: string };
      expect(
        claims.role,
        "the first join already carries the user's token",
      ).toBe("authenticated");
    }

    expect(participantSelects.length).toBeGreaterThan(0);
    for (const s of participantSelects) {
      expect(s).not.toMatch(/last_read_at|muted|\*/);
    }
    for (const b of participantBodies) {
      expect(b).not.toMatch(/last_read_at|"muted"/);
    }

    // Sign out from the account menu: every channel is left and the socket closes.
    await page.keyboard.press("Escape");
    const before = sent.length;
    await page.getByRole("button", { name: /account menu for/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL((u) => !u.pathname.startsWith("/brands"));
    const after = sent.slice(before).join("\n");
    const closed = sockets.every((s) => s.closed);
    expect(
      closed || after.includes('"phx_leave"'),
      "channels left on sign-out",
    ).toBe(true);
    const leftovers = await page.evaluate(() =>
      Object.keys(localStorage).filter((k) =>
        k.startsWith("kiganto.remarks.draft."),
      ),
    );
    expect(leftovers).toEqual([]);
    await context.close();
    // The session is gone; later tests sign in as Asha.
    unlink(HARISH);
  });

  test("Q12 malformed slugs and codes on the thin pages answer without a server error", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, ASHA);
    for (const path of [
      "/brands/%25E0%25A4",
      "/brands/%25",
      "/kpis/%25",
      "/kpis/%25E0",
    ]) {
      const response = await page.goto(path);
      expect(response?.status() ?? 0, path).toBeLessThan(500);
    }
    await context.close();
  });

  test.describe("accessibility", () => {
    test.use({ bypassCSP: true });
    test("Q11 axe: the no-access window, an empty chat and the dock at 1280 and 375 px, light and dark", async ({
      browser,
    }) => {
      test.setTimeout(180_000);
      const { context, page } = await as(browser, ASHA);
      for (const viewport of [
        { width: 1280, height: 800 },
        { width: 375, height: 812 },
      ]) {
        await page.setViewportSize(viewport);
        for (const scheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          const where = (n: string) =>
            `${n} at ${viewport.width} px, ${scheme}`;
          await page.goto(
            `/brands?thread=00000000-0000-4000-8000-00000000dead`,
          );
          await expect(
            page.getByRole("dialog", { name: "No access to this remark" }),
          ).toBeVisible();
          await settle(page);
          await expectNoAxeViolations(page, where("the no-access window"));
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
          await settle(page);

          await badgesLoaded(page);
          await badge(page, "brand", SKINCARE.id).click({ force: true });
          const empty = page.getByRole("dialog", { name: SKINCARE.name });
          await expect(empty.getByText("No remarks here yet")).toBeVisible();
          await settle(page);
          await expectNoAxeViolations(page, where("an empty chat"));
          await empty.getByRole("button", { name: "Pin to the dock" }).click();
          await page.keyboard.press("Escape");
          await expect(
            page.locator(`[data-dock-item="${SKINCARE.name}"]`),
          ).toBeVisible();
          await settle(page);
          await expectNoAxeViolations(page, where("the dock"));
          await page
            .locator(`[data-dock-item="${SKINCARE.name}"]`)
            .getByRole("button", { name: /^Close/ })
            .first()
            .click();
        }
      }
      await context.close();
    });
  });
});
