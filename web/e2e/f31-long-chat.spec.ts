import {
  type APIRequestContext,
  type Browser,
  expect,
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

// A really long chat in a real browser (docs/03 §2; P5-T01, web, M-1 and R-1 to
// R-4): the web tests work with made-up heights, so where the reader is on the
// screen is only true here. 1,300 messages on one remark.
//
// Local database only; everything it makes carries e2e90 and is removed again.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  process.env.KIGANTO_TEST_SIGN_IN === "on" &&
  isLocalDatabase(process.env.E2E_DATABASE_URL ?? "");

const READER = "e2e90000-0000-4000-8000-000000000001";
const WRITER = "e2e90000-0000-4000-8000-000000000002";
const BRAND = "e2e90000-0000-4000-8000-000000000100";
const THREAD = "e2e90000-0000-4000-8000-000000000200";
const EMAIL = "e2e90.reader@kigantoglobal.test";
const COUNT = 1_300;

/** The message with this number, 1 the oldest. */
const message = (n: number) =>
  `e2e90000-0000-4000-9000-${String(n).padStart(12, "0")}`;

function unlink() {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from public.person_setup_steps where person_id = :'person';
     delete from auth.identities where provider_id like 'e2e90-%';
     delete from auth.users where lower(email) = :'email';`,
    { person: READER, email: EMAIL },
  );
}

function removeRecords() {
  localSql(
    `delete from public.notifications where thread_id = :'thread' or recipient_id::text like 'e2e90000-%';
     delete from public.thread_participants where thread_id = :'thread';
     delete from public.thread_messages where thread_id = :'thread';
     delete from public.threads where id = :'thread';
     delete from public.brand_members where brand_id = :'brand';
     delete from public.brands where id = :'brand';`,
    { thread: THREAD, brand: BRAND },
  );
}

function addRecords() {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select v.id::uuid, v.email, v.name, v.name, v.role::public.app_role, d.unit_id, d.id, 'active'
     from (values (:'reader', :'email', 'E2E90 Reader', 'account_manager'),
                  (:'writer', 'e2e90.writer@kigantoglobal.test', 'E2E90 Writer', 'team_lead')) v(id, email, name, role)
     join public.departments d on d.code = 'social_media'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;
     insert into public.brands (id, slug, name, kind, status, account_manager_id)
     values (:'brand', 'e2e90-brand', 'E2E90 Brand', 'client', 'active', :'reader');
     insert into public.threads (id, record_type, record_id, page_key, record_label, brand_id, type, status, created_by, created_at, last_message_at)
     values (:'thread', 'brand', :'brand', 'brand:e2e90-brand', 'E2E90 Brand', :'brand', 'note', 'open', :'writer', now() - interval '3 days', now());
     insert into public.thread_messages (id, thread_id, author_id, body, created_at)
     select ('e2e90000-0000-4000-9000-' || lpad(n::text, 12, '0'))::uuid, :'thread', :'writer', 'E2E90 message ' || n || '.',
            now() - make_interval(mins => :'count'::int - n + 1)
     from generate_series(1, :'count'::int) n;`,
    {
      reader: READER,
      writer: WRITER,
      email: EMAIL,
      brand: BRAND,
      thread: THREAD,
      count: String(COUNT),
    },
  );
}

/** What the reader has read: everything up to this message. */
function readUpTo(n: number) {
  localSql(
    `insert into public.thread_participants (thread_id, person_id, role, last_read_at)
     select :'thread', :'reader', 'watcher', created_at from public.thread_messages where id = :'message'
     on conflict (thread_id, person_id) do update set last_read_at = excluded.last_read_at;`,
    { thread: THREAD, reader: READER, message: message(n) },
  );
}

/** Somebody else writes. */
function say(n: number) {
  localSql(
    `insert into public.thread_messages (id, thread_id, author_id, body) values (:'id', :'thread', :'writer', :'body');`,
    {
      id: message(n),
      thread: THREAD,
      writer: WRITER,
      body: `E2E90 message ${n}.`,
    },
  );
}

async function signIn(browser: Browser, request: APIRequestContext) {
  const signUp = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: EMAIL, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  if (!signUp.ok())
    expect(((await signUp.json()) as { error_code?: string }).error_code).toBe(
      "user_already_exists",
    );
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(EMAIL);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: EMAIL },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e90-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e90-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: EMAIL },
  );
  return page;
}

const open = (query = "") => `/brands/e2e90-brand?thread=${THREAD}${query}`;
const log = (page: Page) =>
  page.getByRole("log").filter({ visible: true }).first();
const line = (page: Page, n: number) =>
  log(page).getByText(`E2E90 message ${n}.`, { exact: true });

test.describe("a chat with 1,300 messages", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  let page: Page;
  test.beforeAll(async ({ browser, request }) => {
    test.setTimeout(120_000);
    removeRecords();
    unlink();
    addRecords();
    page = await signIn(browser, request);
  });
  test.afterAll(async () => {
    await page?.context().close();
    removeRecords();
    unlink();
  });

  test("opens at the newest message and says what is unread further up", async () => {
    readUpTo(COUNT - 340);
    await page.goto(open());
    await expect(line(page, COUNT)).toBeInViewport();
    await expect(line(page, 1)).toHaveCount(0);
    const further = page.getByRole("button", {
      name: /unread messages further up/,
    });
    await expect(further).toBeVisible();
    await expectNoAxeViolations(page, "a long chat, unread further up");
    await further.click();
    await expect(line(page, COUNT - 339)).toBeInViewport();
    await expect(further).toHaveCount(0);
  });

  test("shows older messages and keeps the reader's place", async () => {
    readUpTo(COUNT);
    await page.goto(open());
    await expect(line(page, COUNT)).toBeInViewport();
    const older = page.getByRole("button", { name: "Show older messages" });
    await older.scrollIntoViewIfNeeded();
    // The oldest line on the screen now.
    const first = COUNT - 199;
    await expect(line(page, first)).toBeInViewport();
    const before = await line(page, first).boundingBox();
    await older.click();
    await expect(line(page, first - 100)).toHaveCount(1);
    const after = await line(page, first).boundingBox();
    // It stays where it was, give or take the button.
    expect(Math.abs((after?.y ?? 0) - (before?.y ?? 9_999))).toBeLessThan(80);
  });

  test("a new message does not move somebody who reads further up", async () => {
    readUpTo(COUNT);
    await page.goto(open());
    await expect(line(page, COUNT)).toBeInViewport();
    await line(page, COUNT - 100).scrollIntoViewIfNeeded();
    await expect(line(page, COUNT)).not.toBeInViewport();
    say(COUNT + 1);
    const news = page.getByRole("button", { name: "New messages" });
    await expect(news).toBeVisible();
    await expect(line(page, COUNT - 100)).toBeInViewport();
    await news.click();
    await expect(line(page, COUNT + 1)).toBeInViewport();
    // At the end, the next one is seen as it comes.
    say(COUNT + 2);
    await expect(line(page, COUNT + 2)).toBeInViewport();
  });

  test("a link opens on its message, however far back", async () => {
    await page.goto(open(`&msg=${message(40)}`));
    await expect(line(page, 40)).toBeInViewport();
    await page.goto(open(`&msg=${message(700)}`));
    await expect(line(page, 700)).toBeInViewport();
    await expect(line(page, 40)).not.toBeInViewport();
  });

  test("fits a phone", async () => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(open());
    await expect(log(page)).toBeVisible();
    const tooWide = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(tooWide).toBeLessThanOrEqual(0);
    await expectNoAxeViolations(page, "a long chat at 375 px");
    await page.setViewportSize({ width: 1280, height: 900 });
  });
});
