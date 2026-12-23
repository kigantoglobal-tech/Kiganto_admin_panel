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

// The notifications UI (P1-T11): docs/03 N4, N5, N16 and N23, the Inbox keys,
// Settings (preferences, quiet hours, devices and the push subscription
// route), and axe on /inbox, /settings and the bell, against local Supabase.
//
// People: two fictional fixture people of this file only, so it runs beside
// the other files (which use the 14 seeded people): Aarav, a Team Lead in
// Social Media, and Bina, an Employee who reports to him. They are added as
// postgres (as f-imports does), sign in once through the test sign-in
// (KIGANTO_TEST_SIGN_IN=on, never in production) before their account is
// linked, then are linked. Identity ids start with "e2e11-".
//
// Cleanup: both are unlinked and their test accounts deleted. The people rows,
// remarks, notifications and the push subscription rows written here stay
// until the next `supabase db reset` (no delete on business tables, G-17).

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const SCREENSHOTS = process.env.E2E_INBOX_SCREENSHOTS ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BELL = /^Notifications(, \d+ new)?$/;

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
  role: string;
  manager: string | null;
}

const AARAV: Person = {
  id: "e2e11000-0000-4000-8000-000000000001",
  email: "e2e11.aarav@kigantoglobal.test",
  name: "Aarav E.",
  role: "team_lead",
  manager: "a0000000-0000-4000-8000-000000000003",
};
const BINA: Person = {
  id: "e2e11000-0000-4000-8000-000000000002",
  email: "e2e11.bina@kigantoglobal.test",
  name: "Bina E.",
  role: "employee",
  manager: AARAV.id,
};
const PEOPLE = [AARAV, BINA];

const BODY = {
  c1: "N23 heron: why did the reel count dip this week",
  c2: "N23 kestrel: my notes for the weekly tasks",
  c3: "N23 osprey: send the caption sheet by noon",
  bReply: "N23 reply from the Inbox: the dip was the holiday",
};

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

function addPerson(who: Person) {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
     select :'person'::uuid, :'email', :'full', :'name', :'role'::public.app_role, u.id, d.id, :'manager'::uuid, 'active'
     from public.business_units u join public.departments d on d.unit_id = u.id
     where u.code = 'agency' and d.code = 'social_media'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null,
       manager_id = excluded.manager_id, role = excluded.role;
     -- No quiet hours, so toasts show whatever the hour of the run (the default is 21:00 to 08:00 IST).
     insert into public.person_settings (person_id, quiet_start, quiet_end)
     values (:'person'::uuid, '00:00', '00:00')
     on conflict (person_id) do update set quiet_start = '00:00', quiet_end = '00:00';`,
    {
      person: who.id,
      email: who.email,
      full: who.name.replace(" E.", " E2e"),
      name: who.name,
      role: who.role,
      manager: who.manager ?? "",
    },
  );
}

function startThread(
  who: Person,
  input: {
    anchor: string | null;
    recordType: string;
    recordId: string | null;
    pageKey: string;
    type: string;
    body: string;
    assignee?: string | null;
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
     values ('e2e11-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e11-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e11-%'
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

function bell(page: Page): Locator {
  return page.getByRole("button", { name: BELL });
}

function bellWindow(page: Page): Locator {
  return page.locator("[data-bell-window]");
}

/**
 * Opens the bell once the shell is live: the bell sets data-live after
 * hydration (and the dock's first read), so the click is never lost. One
 * click only: a window that closes again on its own is a bug to see here.
 */
async function openBell(page: Page): Promise<Locator> {
  await expect(page.locator("[data-notification-bell][data-live]")).toHaveCount(
    1,
    { timeout: 15_000 },
  );
  await bell(page).click();
  const win = bellWindow(page);
  await expect(
    win.getByRole("heading", { name: "Notifications" }),
  ).toBeVisible();
  return win;
}

async function unseenOnBell(page: Page): Promise<number> {
  const name = (await bell(page).getAttribute("aria-label")) ?? "";
  const m = /, (\d+) new$/.exec(name);
  return m ? Number(m[1]) : 0;
}

function row(page: Page, label: string): Locator {
  return page
    .getByRole("list", { name: "Conversations" })
    .getByRole("button", { name: new RegExp(`^${escape(label)}`) });
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function send(scope: Locator, text: string) {
  const box = scope.getByRole("textbox", { name: /^(Message|New remark)$/ });
  await box.fill(text);
  await box.press("Enter");
}

/** POST /api/push/subscribe from the page itself (the browser sets Origin and Sec-Fetch-Site). */
async function pushRoute(page: Page, body: unknown): Promise<number> {
  return page.evaluate(async (payload) => {
    const response = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "manual",
    });
    return response.status;
  }, body);
}

// ---------------------------------------------------------------- the tests

test.describe("notifications and the Inbox (P1-T11)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // The tests share the two people and what they write: one at a time, in order.
  test.describe.configure({ mode: "default", timeout: 90_000 });

  const seeded = { c1: "", c2: "", c3: "" };
  const label = { c1: "", c2: "", c3: "" };
  let kpi = ["", "", ""];

  function ensureC1(): string {
    seeded.c1 = startThread(AARAV, {
      recordType: "kpi",
      recordId: BINA.id,
      pageKey: "performance",
      anchor: `kpi:${kpi[0]}`,
      type: "question",
      body: BODY.c1,
      assignee: BINA.id,
    });
    label.c1 = localSql(
      `select record_label from public.threads where id = :'t'::uuid;`,
      { t: seeded.c1 },
    );
    return seeded.c1;
  }

  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(180_000);
    for (const who of PEOPLE) addPerson(who);
    const folder = info.outputPath("sessions");
    mkdirSync(folder, { recursive: true });
    for (const who of PEOPLE) await prepareSession(browser, who, folder);
    kpi = localSql(
      `select string_agg(code, ',' order by code) from (
         select code from public.kpi_definitions where role = 'employee' order by code limit 3) k;`,
    ).split(",");
    expect(kpi, "three KPIs for the Employee role in the seed").toHaveLength(3);

    // C2: a note Bina writes on the Tasks page (I raised; not a KPI).
    seeded.c2 = startThread(BINA, {
      recordType: "page",
      recordId: null,
      pageKey: "tasks",
      anchor: null,
      type: "note",
      body: BODY.c2,
    });
    // C3: an instruction to Bina on her third KPI, past its reply-by (overdue).
    seeded.c3 = startThread(AARAV, {
      recordType: "kpi",
      recordId: BINA.id,
      pageKey: "performance",
      anchor: `kpi:${kpi[2]}`,
      type: "instruction",
      body: BODY.c3,
      assignee: BINA.id,
    });
    localSql(
      `update public.threads set status = 'open', due_at = now() - interval '3 hours' where id = :'t'::uuid;`,
      { t: seeded.c3 },
    );
    for (const k of ["c2", "c3"] as const) {
      label[k] = localSql(
        `select record_label from public.threads where id = :'t'::uuid;`,
        { t: seeded[k] },
      );
    }
    // Two grouped updates and one more, for Updates (written as the system writes them).
    if (
      localSql(
        `select count(*) from public.notifications where recipient_id = :'b'::uuid and group_key = 'e2e11:sheet';`,
        { b: BINA.id },
      ) === "0"
    ) {
      localSql(
        `insert into public.notifications (recipient_id, kind, reason, title, body, link_path, priority, group_key, created_at)
         values (:'b'::uuid, 'sheet_ready', 'review', 'Your Google Sheet has a new column', 'HR added Client calls.', '/tasks', 'normal', 'e2e11:sheet', now() - interval '20 minutes'),
                (:'b'::uuid, 'sheet_ready', 'review', 'Your Google Sheet has a new column', 'HR added Shoot days.', '/tasks', 'normal', 'e2e11:sheet', now() - interval '19 minutes'),
                (:'b'::uuid, 'new_joiner', 'review', 'Someone joins your team on Monday', null, '/people', 'normal', null, now() - interval '18 minutes');`,
        { b: BINA.id },
      );
    }
  });

  test.afterAll(() => {
    for (const who of PEOPLE) unlink(who);
  });

  test("N4: an assigned remark makes exactly one notification, for the assignee only; the bell and a toast update within 2 seconds without a reload; Open shows the chat on the page", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, BINA);
    await page.goto("/");
    await expect(bell(page)).toBeVisible();
    // The bell has read its first answer (the count, or none).
    await page.waitForFunction(() =>
      document.querySelector("[data-notification-bell]"),
    );
    await page.evaluate(() => {
      (window as unknown as { e2eMarker: string }).e2eMarker = "same page";
    });
    // Give the person channel a moment to join, then let Aarav assign the remark.
    await page.waitForTimeout(1500);
    const before = await unseenOnBell(page);
    const already = UUID.test(
      localSql(
        `select t.id from public.threads t join public.thread_messages m on m.thread_id = t.id where m.body = :'b' limit 1;`,
        { b: BODY.c1 },
      ),
    );
    // Record every toast as it appears: psql calls block this process, and a toast lives 6 s.
    await page.evaluate(() => {
      const w = window as unknown as { e2eToasts?: string[] };
      w.e2eToasts = [];
      new MutationObserver(() => {
        document.querySelectorAll("[data-toast]").forEach((el) => {
          const text = el.textContent ?? "";
          if (!w.e2eToasts!.includes(text)) w.e2eToasts!.push(text);
        });
      }).observe(document.body, { childList: true, subtree: true });
    });
    ensureC1();
    // From here: the remark is committed (psql has returned).
    const t0 = Date.now();
    if (!already) {
      await expect(bell(page)).toHaveAttribute(
        "aria-label",
        `Notifications, ${before + 1} new`,
        { timeout: 2_000 },
      );
      console.log(`[N4] bell updated after ${Date.now() - t0} ms`);
      const title = localSql(
        `select title from public.notifications where thread_id = :'t'::uuid and recipient_id = :'b'::uuid and kind = 'remark_assigned';`,
        { t: seeded.c1, b: BINA.id },
      );
      const toast = page.locator("[data-toast]").filter({ hasText: title });
      await expect
        .poll(
          () =>
            page.evaluate(
              () =>
                (window as unknown as { e2eToasts?: string[] }).e2eToasts ?? [],
            ),
          { timeout: 2_000 },
        )
        .toContainEqual(expect.stringContaining(title));
      expect(
        await page.evaluate(
          () => (window as unknown as { e2eMarker?: string }).e2eMarker,
        ),
      ).toBe("same page");
      const url = page.url();
      if (await toast.isVisible()) {
        await toast.getByRole("button", { name: "Open" }).click();
        const chat = page.getByRole("dialog", { name: label.c1 });
        await expect(chat.getByText(BODY.c1)).toBeVisible();
        expect(page.url()).toBe(url);
        await screenshot(page, "n4-toast-open");
        await page.keyboard.press("Escape");
        await expect(chat).toBeHidden();
      } else {
        // The toast timed out while psql held this process; N16 covers opening from the bell.
        test.info().annotations.push({
          type: "note",
          description: "toast gone before Open",
        });
      }
    }
    expect(
      localSql(
        `select count(*) filter (where recipient_id = :'b'::uuid) || '/' || count(*) filter (where recipient_id = :'a'::uuid)
         from public.notifications where thread_id = :'t'::uuid and kind = 'remark_assigned';`,
        { t: seeded.c1, a: AARAV.id, b: BINA.id },
      ),
    ).toBe("1/0");
    expect(
      localSql(
        `select count(*) from public.notifications where thread_id = :'t'::uuid and recipient_id = :'a'::uuid;`,
        { t: seeded.c1, a: AARAV.id },
      ),
    ).toBe("0");
    await context.close();
  });

  test("N16: a bell line opens the chat on the current page, with a back arrow to the list; Go to KPI opens the scorecard with the tile outlined", async ({
    browser,
  }) => {
    ensureC1();
    const { context, page } = await as(browser, BINA);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    const url = page.url();
    const win = await openBell(page);
    await expect(
      win.getByRole("heading", { name: "Notifications" }),
    ).toBeVisible();
    await settle(page);
    const box = await win.boundingBox();
    expect(Math.round(box!.width)).toBe(440);
    await page.mouse.move(0, 0);
    await expectNoAxeViolations(page, "the bell window");
    await screenshot(page, "n16-bell");
    const title = localSql(
      `select title from public.notifications where thread_id = :'t'::uuid and recipient_id = :'b'::uuid and kind = 'remark_assigned';`,
      { t: seeded.c1, b: BINA.id },
    );
    const line = win.getByRole("button", {
      name: new RegExp(`^Assigned\\b.*${escape(title)}`),
    });
    await line.first().click();
    await expect(win.getByText(BODY.c1)).toBeVisible();
    expect(page.url()).toBe(url);
    await win.getByRole("button", { name: "Back to remarks" }).click();
    await expect(
      win.getByRole("heading", { name: "Notifications" }),
    ).toBeVisible();
    await line.first().click();
    await expect(win.getByText(BODY.c1)).toBeVisible();
    await win.getByRole("button", { name: "Go to KPI" }).click();
    await expect(win).toBeHidden();
    await expect(page).toHaveURL(
      (u) => u.pathname === "/kpis" && u.searchParams.get("person") === BINA.id,
    );
    await expect(
      page.locator(`[data-kpi-tile="${kpi[0]}"][data-outlined="true"]`).first(),
    ).toBeVisible();
    await context.close();
  });

  test("N5: five replies within 10 minutes are one grouped line in the bell and one row with 5 unread in the Inbox", async ({
    browser,
  }) => {
    // Bina has read C3 so far; then Aarav sends five replies. Once only: a
    // retry finds them and must not mark them read again.
    if (
      localSql(
        `select count(*) from public.thread_messages where thread_id = :'t'::uuid and body like 'N5 reply%';`,
        { t: seeded.c3 },
      ) === "0"
    ) {
      sqlAs(BINA, `select public.mark_threads_read(array[:'t'::uuid]);`, {
        t: seeded.c3,
      });
      for (let n = 1; n <= 5; n += 1)
        reply(AARAV, seeded.c3, `N5 reply ${n}: one more caption`);
    }
    const groups = localSql(
      `select count(distinct group_key) || '/' || count(*) from public.notifications
       where thread_id = :'t'::uuid and recipient_id = :'b'::uuid and kind = 'remark_reply';`,
      { t: seeded.c3, b: BINA.id },
    );
    expect(groups).toBe("1/5");

    const { context, page } = await as(browser, BINA);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    const win = await openBell(page);
    const grouped = win.getByRole("button", { name: /, 5 updates, unread/ });
    await expect(grouped).toHaveCount(1);
    await expect(grouped).toContainText("(5)");
    await page.keyboard.press("Escape");

    await page.goto("/inbox");
    const c3 = row(page, label.c3);
    await expect(c3).toHaveAccessibleName(
      new RegExp(`^${escape(label.c3)}\\s?, 5 unread`),
      { timeout: 15_000 },
    );
    await expect(c3.locator("[data-unread]")).toHaveText("5");
    await context.close();
  });

  test("N23: the list beside the chat; opening marks read and highlights the row; a reply tells Aarav and updates the preview; search and every filter narrow; on 390 px they take turns", async ({
    browser,
  }) => {
    ensureC1();
    // C3 must be unread for the filters below, whatever N5 (or a retry) left:
    // when nothing on it is unread for Bina, Aarav nudges it once more.
    if (
      localSql(
        `select count(*) from public.notifications
         where thread_id = :'t'::uuid and recipient_id = :'b'::uuid and read_at is null and done_at is null;`,
        { t: seeded.c3, b: BINA.id },
      ) === "0"
    )
      reply(
        AARAV,
        seeded.c3,
        `N23 nudge ${Date.now()}: the caption sheet, please`,
      );
    const { context, page } = await as(browser, BINA);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/inbox");
    const list = page.getByRole("list", { name: "Conversations" });
    await expect(list).toBeVisible();
    await expect(page.getByText("Pick a conversation")).toBeVisible();
    // G-10 (QA D2): counts only once they are known, never "0 unread" while loading.
    const summary = page.locator("[data-inbox-summary]");
    await expect(summary).toHaveAttribute("data-inbox-summary", "ready");
    await expect(summary).toHaveText(/^\d+ unread · \d+ waiting for you$/);

    // Every conversation Bina can read, and no other.
    const expected = Number(
      sqlAs(
        BINA,
        `select count(distinct (record_type, coalesce(record_id::text, page_key), case when record_type = 'kpi' then anchor end)) from public.threads;`,
      ),
    );
    await expect(list.getByRole("button")).toHaveCount(expected);

    const c1 = row(page, label.c1);
    await c1.click();
    await expect(c1).toHaveAttribute("aria-current", "true");
    const pane = page.getByRole("region", { name: "Chat" });
    await expect(pane.getByText(BODY.c1)).toBeVisible();
    const listBox = await list.boundingBox();
    const paneBox = await pane.boundingBox();
    expect(listBox!.x + listBox!.width).toBeLessThanOrEqual(paneBox!.x + 1);
    expect(Math.round(listBox!.width)).toBeGreaterThanOrEqual(330);
    await expect(
      page.getByRole("complementary", { name: "Details" }),
    ).toBeVisible();
    await expect
      .poll(
        () =>
          localSql(
            `select count(*) from public.notifications where thread_id = :'t'::uuid and recipient_id = :'b'::uuid and read_at is null;`,
            { t: seeded.c1, b: BINA.id },
          ),
        { timeout: 5_000 },
      )
      .toBe("0");
    await expect(c1).not.toHaveAccessibleName(/unread/);
    await page.mouse.move(0, 0);
    await expectNoAxeViolations(page, "/inbox with a chat open");
    await screenshot(page, "n23-inbox");

    // A reply from the Inbox tells Aarav and becomes the row's preview.
    await send(pane, BODY.bReply);
    // .last(): a retry finds the reply of the attempt before in the same chat.
    await expect(pane.getByText(BODY.bReply).last()).toBeVisible();
    await expect
      .poll(
        () =>
          localSql(
            `select count(*) from public.notifications n join public.thread_messages m on m.thread_id = n.thread_id
             where n.thread_id = :'t'::uuid and n.recipient_id = :'a'::uuid and m.body = :'body';`,
            { t: seeded.c1, a: AARAV.id, body: BODY.bReply },
          ),
        { timeout: 5_000 },
      )
      .not.toBe("0");
    await expect(c1.locator("[data-preview]")).toContainText(
      "N23 reply from the Inbox",
    );

    // Search: a record name, and a word only in an older message (found in the database).
    const search = page.getByRole("searchbox", {
      name: "Search chats and messages",
    });
    await search.fill("tasks");
    await expect(list.getByRole("button")).toHaveCount(1);
    await expect(row(page, label.c2)).toBeVisible();
    await search.fill("heron");
    await expect(row(page, label.c1)).toBeVisible();
    await expect(list.getByRole("button")).toHaveCount(1);
    await search.fill("");
    await expect(list.getByRole("button")).toHaveCount(expected);

    // Every filter narrows the list to what it says, and its count matches.
    const filters = page.getByRole("group", { name: "Filter conversations" });
    const want: Record<string, string[]> = {
      Unread: [label.c3],
      // C1 was answered by Bina's reply above; C3 still waits for her.
      "Waiting for me": [label.c3],
      "I raised": [label.c2],
      Overdue: [label.c3],
      KPIs: [label.c1, label.c3],
    };
    for (const [name, labels] of Object.entries(want)) {
      const chip = filters.getByRole("button", {
        name: new RegExp(`^${name} \\d+$`),
      });
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      for (const l of labels) await expect(row(page, l)).toBeVisible();
      const count = Number(/(\d+)$/.exec((await chip.textContent()) ?? "")![1]);
      await expect(list.getByRole("button")).toHaveCount(count);
      expect(count).toBeLessThan(expected);
      if (name === "I raised") await expect(row(page, label.c1)).toHaveCount(0);
      if (name === "Overdue") await expect(row(page, label.c1)).toHaveCount(0);
      if (name === "KPIs") await expect(row(page, label.c2)).toHaveCount(0);
    }
    await filters.getByRole("button", { name: /^All \d+$/ }).click();

    // A phone: the list and the chat take turns, with a back arrow.
    // C1 is still open, so the chat fills the screen first.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByRole("region", { name: "Chat" }).getByText(BODY.c1),
    ).toBeVisible();
    await expect(list).toBeHidden();
    await page.getByRole("button", { name: "Back to remarks" }).click();
    await expect(list).toBeVisible();
    await expect(page.getByRole("region", { name: "Chat" })).toBeHidden();
    await row(page, label.c2).click();
    await expect(
      page.getByRole("region", { name: "Chat" }).getByText(BODY.c2),
    ).toBeVisible();
    await expect(list).toBeHidden();
    await screenshot(page, "n23-phone-chat");
    await page.getByRole("button", { name: "Back to remarks" }).click();
    await expect(list).toBeVisible();
    await context.close();
  });

  test("Inbox keys: / goes to search and keys never fire in it; J, K and Enter open; U marks unread; in Updates E marks done and H snoozes", async ({
    browser,
  }) => {
    ensureC1();
    const { context, page } = await as(browser, BINA);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/inbox");
    const list = page.getByRole("list", { name: "Conversations" });
    await expect(list).toBeVisible();
    const rows = list.getByRole("button");

    await page.keyboard.press("/");
    const search = page.getByRole("searchbox", {
      name: "Search chats and messages",
    });
    await expect(search).toBeFocused();
    await page.keyboard.type("jk");
    await expect(search).toHaveValue("jk");
    await expect(list.locator("[data-cursor]")).toHaveCount(0);
    await search.fill("");
    await page.getByRole("heading", { name: "Inbox" }).click();

    await page.keyboard.press("j");
    await expect(rows.nth(0)).toBeFocused();
    await page.keyboard.press("j");
    await expect(rows.nth(1)).toBeFocused();
    await page.keyboard.press("k");
    await expect(rows.nth(0)).toBeFocused();
    // Opening can move the row (unread rows sort first): follow it by its id.
    const opened =
      (await rows.nth(0).getAttribute("data-conversation-row")) ?? "";
    const openedRow = list.locator(`[data-conversation-row="${opened}"]`);
    await page.keyboard.press("Enter");
    await expect(openedRow).toHaveAttribute("aria-current", "true");

    // U: the conversation's newest notification is unread again (once opening has marked it read).
    await expect
      .poll(() =>
        localSql(
          `select count(*) from public.notifications where recipient_id = :'b'::uuid and thread_id is not null and read_at is null;`,
          { b: BINA.id },
        ),
      )
      .toBe("0");
    await openedRow.focus();
    await page.keyboard.press("u");
    await expect(openedRow).toHaveAccessibleName(/, \d+ unread/);

    // Updates: J, E (done) and H (snooze).
    await page.getByRole("tab", { name: /^Updates/ }).click();
    const updates = page.getByRole("list", { name: "Updates" });
    const sheet = updates.getByRole("button", {
      name: /Your Google Sheet has a new column \(2\)\s?, 2 updates/,
    });
    await expect(sheet).toBeVisible();
    await page.getByRole("heading", { name: "Inbox" }).click();
    await page.keyboard.press("j");
    const first = updates.locator("[data-update-row]").first();
    await expect(first).toBeFocused();
    const firstKey = (await first.getAttribute("data-update-row")) ?? "";
    await page.keyboard.press("e");
    await expect(
      updates.locator(`[data-update-row="${firstKey}"]`),
    ).toHaveCount(0);
    await page.keyboard.press("h");
    const snooze = page.getByRole("dialog", { name: "Snooze until" });
    await expect(snooze).toBeVisible();
    await page.mouse.move(0, 0);
    await expectNoAxeViolations(page, "the snooze window");
    await snooze.getByRole("button", { name: /^In 1 hour/ }).click();
    await expect(snooze).toBeHidden();
    await expect
      .poll(() =>
        localSql(
          `select count(*) filter (where done_at is not null) || '/' ||
                  count(*) filter (where snoozed_until > now() + interval '50 minutes')
           from public.notifications where recipient_id = :'b'::uuid and thread_id is null;`,
          { b: BINA.id },
        ),
      )
      .toMatch(/^[1-9]\d*\/[1-9]\d*$/);
    await context.close();
  });

  test("Settings: preferences, quiet hours and devices are the person's own rows; the push route stores, renews and expires a subscription and refuses other sites and other people's endpoints", async ({
    browser,
  }) => {
    const { context, page } = await as(browser, BINA);
    await page.goto("/settings");
    await expect(
      page.getByRole("heading", { name: "Settings", level: 1 }),
    ).toBeVisible();
    // No VAPID key in CI or here: push is not set up, and nothing asks for permission.
    await expect(page.locator("[data-push-state]")).toHaveAttribute(
      "data-push-state",
      /^(not_set_up|unsupported)$/,
    );

    const replyPush = page.getByRole("checkbox", {
      name: "Reply on a remark: Push",
    });
    await expect(replyPush).toBeChecked();
    await replyPush.uncheck();
    await expect(page.getByText("Saved.")).toBeVisible();
    expect(
      localSql(
        `select push::text || '/' || in_app::text from public.notification_preferences where person_id = :'b'::uuid and kind = 'remark_reply';`,
        { b: BINA.id },
      ),
    ).toBe("false/true");
    await expect(
      page.getByRole("checkbox", { name: /^Escalation: Push/ }),
    ).toBeDisabled();
    await expect(
      page.getByRole("checkbox", { name: /^Work approved: Push/ }),
    ).toBeDisabled();

    await page.getByLabel("From", { exact: true }).fill("22:00");
    await page.getByLabel("To", { exact: true }).fill("07:00");
    await page.getByRole("button", { name: "Save quiet hours" }).click();
    await expect(page.getByText("Quiet hours saved.")).toBeVisible();
    expect(
      localSql(
        `select quiet_start::text || '-' || quiet_end::text from public.person_settings where person_id = :'b'::uuid;`,
        { b: BINA.id },
      ),
    ).toBe("22:00:00-07:00:00");
    // Back to no quiet hours for a rerun of the toast test.
    localSql(
      `update public.person_settings set quiet_start = '00:00', quiet_end = '00:00' where person_id = :'b'::uuid;`,
      { b: BINA.id },
    );
    await page.mouse.move(0, 0);
    await expectNoAxeViolations(page, "/settings");

    // The route, as the browser calls it.
    // Push endpoints must be on a known push service (PUSH_HOSTS; the route and the database check it).
    const endpoint = `https://fcm.googleapis.com/fcm/send/e2e11-${Date.now()}`;
    const keys = {
      p256dh: `B${"Q".repeat(86)}`,
      auth: "e2e11authsecret_x" + "y".repeat(5),
    };
    expect(
      await pushRoute(page, {
        action: "subscribe",
        endpoint: `https://push.e2e11.test/send/${Date.now()}`,
        keys,
      }),
    ).toBe(400);
    expect(await pushRoute(page, { action: "subscribe", endpoint, keys })).toBe(
      200,
    );
    expect(
      localSql(
        `select person_id::text || '/' || coalesce(expired_at::text, 'active') from public.push_subscriptions where endpoint = :'e';`,
        { e: endpoint },
      ),
    ).toBe(`${BINA.id}/active`);
    await page.reload();
    const device = page
      .locator("[data-device]")
      .filter({ has: page.locator('[data-device-state="active"]') });
    await expect(device.first()).toBeVisible();

    // Another person cannot take this endpoint over.
    const other = await as(browser, AARAV);
    await other.page.goto("/settings");
    expect(
      await pushRoute(other.page, { action: "subscribe", endpoint, keys }),
    ).toBe(409);
    await other.context.close();

    // The database itself refuses a host that is not a push service (the check holds for every writer).
    expect(
      localSql(
        `do $$ begin
           update public.push_subscriptions set endpoint = 'https://push.e2e11.test/x' where endpoint = '${endpoint}';
           raise exception 'not refused';
         exception when check_violation then null; end $$; select 'refused';`,
      ),
    ).toBe("refused");

    // Another site cannot call the route at all.
    const crossSite = await page.request.post("/api/push/subscribe", {
      headers: { origin: "https://evil.test", "sec-fetch-site": "cross-site" },
      data: { action: "subscribe", endpoint: `${endpoint}-x`, keys },
      failOnStatusCode: false,
      maxRedirects: 0,
    });
    expect(crossSite.status()).toBe(403);

    // Turning it off marks the row expired; it is never deleted.
    expect(await pushRoute(page, { action: "unsubscribe", endpoint })).toBe(
      200,
    );
    expect(
      localSql(
        `select count(*) || '/' || count(expired_at) from public.push_subscriptions where endpoint = :'e';`,
        { e: endpoint },
      ),
    ).toBe("1/1");
    await page.reload();
    await expect(
      page.locator('[data-device-state="expired"]').first(),
    ).toHaveText("Expired");
    await screenshot(page, "settings");
    await context.close();
  });
});
