import { mkdirSync, readFileSync } from "node:fs";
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

// Chats between people (docs/03 §4, Q-51) in two real browsers: a direct chat
// and a named group, a message that arrives for the other person without a
// reload, the unread count, rename, leave, a link to a chat of others, phone
// width and axe. Who reads what in the database: tests/chats/01_chats.test.sql.
//
// Three fictional people of this file only (e2e82). They are unlinked at the
// end; their chats stay until the next `supabase db reset` (G-17).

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

const person = (n: number, name: string, role: string) => ({
  id: `e2e82000-0000-4000-8000-00000000000${n}`,
  email: `e2e82.${name.toLowerCase()}@kigantoglobal.test`,
  name: `${name} E82`,
  role,
});
const TARA = person(1, "Tara", "team_lead");
const UMA = person(2, "Uma", "employee");
/** In no chat of theirs, though they may do everything else. */
const VEER = person(3, "Veer", "business_head");
const PEOPLE = [TARA, UMA, VEER];
type Person = (typeof PEOPLE)[number];
const GROUP = "E2E 82 Diwali plan";

function addPerson(who: Person) {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select :'person'::uuid, :'email', :'name', :'name', :'role'::public.app_role, u.id, d.id, 'active'
     from public.business_units u join public.departments d on d.unit_id = u.id
     where u.code = 'agency' and d.code = 'social_media'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    { person: who.id, email: who.email, name: who.name, role: who.role },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e82-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.id, email: who.email },
  );
}

function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e82-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e82-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
}

const sessions = new Map<string, string>();

async function prepareSession(browser: Browser, who: Person, folder: string) {
  unlink(who);
  const context = await browser.newContext();
  const signUp = await context.request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: who.email, password: TEST_PASSWORD },
  });
  expect(signUp.ok(), `sign-up of ${who.email}`).toBe(true);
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

async function inbox(
  browser: Browser,
  who: Person,
  at = "/inbox",
  options: Parameters<Browser["newContext"]>[0] = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    storageState: sessions.get(who.id),
    ...options,
  });
  const page = await context.newPage();
  await page.goto(at);
  return { context, page };
}

const row = (page: Page, name: string): Locator =>
  page
    .getByRole("list", { name: "Conversations" })
    .getByRole("button", { name: new RegExp(`^${name}`) });
const pane = (page: Page): Locator =>
  page.locator("[data-chat]").filter({ visible: true });

async function pick(page: Page, names: string[]): Promise<Locator> {
  await page.getByRole("button", { name: "New chat" }).click();
  const dialog = page.getByRole("dialog", { name: "New chat" });
  const search = dialog.getByRole("searchbox", { name: "Search people" });
  for (const name of names) {
    await search.fill(name);
    await dialog.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  }
  return dialog;
}

async function send(scope: Locator, text: string) {
  const box = scope.getByRole("textbox", { name: "Message" });
  await box.fill(text);
  await box.press("Enter");
  await expect(scope.locator('[data-own="true"]').last()).toContainText(text);
  await expect(scope.locator("[data-pending]")).toHaveCount(0);
}

test.describe("chats between people (Q-51)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // One story of three people, in order.
  test.describe.configure({ mode: "serial", timeout: 120_000 });

  test.beforeAll(async ({ browser }, info) => {
    test.setTimeout(180_000);
    const folder = info.outputPath("sessions");
    mkdirSync(folder, { recursive: true });
    for (const who of PEOPLE) {
      addPerson(who);
      await prepareSession(browser, who, folder);
    }
    // A second run on the same database starts without the group of the first.
    localSql(
      `update public.chat_members set left_at = now() where person_id::text like 'e2e82000-%'
         and chat_id in (select id from public.chats where kind = 'group');`,
    );
  });
  test.afterAll(() => {
    for (const who of PEOPLE) unlink(who);
    // A second Business Head would leave the pages of the Business Head without an owner (n-threads N21).
    localSql(
      `update public.people set employment_status = 'exited', exit_on = current_date - 1 where id = :'person';`,
      { person: VEER.id },
    );
  });

  test("a message to a colleague arrives in their open Inbox, with a count", async ({
    browser,
  }) => {
    const tara = await inbox(browser, TARA);
    const uma = await inbox(browser, UMA);
    await expect(
      uma.page.getByRole("heading", { level: 1, name: "Inbox" }),
    ).toBeVisible();

    const dialog = await pick(tara.page, [UMA.name]);
    await expectNoAxeViolations(tara.page, "the New chat window");
    await dialog.getByRole("button", { name: "Start chat" }).click();
    const chat = pane(tara.page);
    await expect(
      chat.getByText("Only the people in this chat can read it."),
    ).toBeVisible();
    const text = `Can you look at the reel? ${Date.now()}`;
    await send(chat, text);

    // No reload: the hint on Uma's channel brings it, unread.
    const line = row(uma.page, TARA.name);
    await expect(line).toContainText(text, { timeout: 15_000 });
    await expect(line).toHaveAccessibleName(/unread/);
    await line.click();
    await expect(
      pane(uma.page).locator('[data-own="false"]').last(),
    ).toContainText(text);
    await expect(line).not.toHaveAccessibleName(/unread/);

    // The answer arrives in the open chat.
    await send(pane(uma.page), "On it");
    await expect(chat.locator('[data-own="false"]').last()).toContainText(
      "On it",
      { timeout: 15_000 },
    );
    await expectNoAxeViolations(tara.page, "an open chat");

    // A file, with the real Storage and the real attachment-check function: only here is it seen that both know chats.
    const name = "e2e82-plan.pdf";
    const content = `%PDF-1.7\n% ${text}\n%%EOF\n`;
    await chat.locator('input[type="file"]').setInputFiles({
      name,
      mimeType: "application/pdf",
      buffer: Buffer.from(content, "utf8"),
    });
    await expect(
      chat.getByRole("list", { name: "Files to send" }).getByText(name),
    ).toBeVisible({ timeout: 30_000 });
    await send(chat, "The plan");
    const arrived = pane(uma.page).getByRole("button", { name });
    await expect(arrived).toBeVisible({ timeout: 15_000 });
    const [download] = await Promise.all([
      uma.page.waitForEvent("download"),
      arrived.click(),
    ]);
    expect(readFileSync(await download.path(), "utf8")).toBe(content);
    await tara.context.close();
    await uma.context.close();
  });

  test("a group has a name, its owner renames it, and who leaves reads it no more", async ({
    browser,
  }) => {
    const tara = await inbox(browser, TARA);
    const dialog = await pick(tara.page, [UMA.name, "Jai T"]);
    await dialog.getByRole("textbox", { name: "Group name" }).fill(GROUP);
    await dialog.getByRole("button", { name: "Make group" }).click();
    const chat = pane(tara.page);
    await expect(chat.getByRole("heading", { name: GROUP })).toBeVisible();
    await send(chat, "Who takes the photos?");
    const address = new URL(tara.page.url());
    expect(address.searchParams.get("chat")).toMatch(UUID);

    const uma = await inbox(browser, UMA);
    await row(uma.page, GROUP).click();
    await expect(
      pane(uma.page).getByText("Who takes the photos?"),
    ).toBeVisible();

    const details = tara.page.getByRole("complementary", { name: "Details" });
    await details.getByRole("button", { name: "Rename" }).click();
    await details
      .getByRole("textbox", { name: "Group name" })
      .fill(`${GROUP} 2027`);
    await details.getByRole("button", { name: "Save" }).click();
    await expect(
      pane(uma.page).getByRole("heading", { name: `${GROUP} 2027` }),
    ).toBeVisible({ timeout: 15_000 });

    const own = uma.page.getByRole("complementary", { name: "Details" });
    await expect(own.getByRole("button", { name: "Rename" })).toHaveCount(0);
    await own.getByRole("button", { name: "Leave group" }).click();
    await expectNoAxeViolations(uma.page, "leaving a group");
    await own.getByRole("button", { name: "Leave group" }).click();
    await expect(row(uma.page, GROUP)).toHaveCount(0);
    await expect(chat.getByText(/^Uma E82 left\./)).toBeVisible({
      timeout: 15_000,
    });

    // Its address opens nothing for her any more, nor for the Business Head.
    const link = `/inbox?chat=${address.searchParams.get("chat")}`;
    const veer = await inbox(browser, VEER, link);
    await uma.page.goto(link);
    for (const page of [uma.page, veer.page]) {
      await expect(page.getByText("You cannot open this chat")).toBeVisible();
      await expect(page.getByText("Who takes the photos?")).toHaveCount(0);
      await expect(page.getByText(GROUP)).toHaveCount(0);
    }
    for (const { context } of [tara, uma, veer]) await context.close();
  });

  test("on a phone the list and the chat take turns", async ({ browser }) => {
    const { context, page } = await inbox(browser, UMA, "/inbox", {
      viewport: { width: 375, height: 700 },
    });
    await page.getByRole("button", { name: /^People \d/ }).click();
    await row(page, TARA.name).click();
    await expect(page.getByRole("tablist", { name: "Inbox" })).toHaveCount(0);
    await send(pane(page), "From the phone");
    await pane(page).getByRole("button", { name: "Details" }).click();
    const details = page.getByRole("dialog", { name: "Details" });
    await expect(details.getByRole("button", { name: "Mute" })).toBeVisible();
    await expectNoAxeViolations(page, "the details on a phone");
    await details.getByRole("button", { name: "Close" }).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      "the page does not scroll sideways",
    ).toBe(true);
    await pane(page).getByRole("button", { name: "Back" }).click();
    await expect(row(page, TARA.name)).toBeFocused();

    // The longest name, without a space, stands in the first line of the group.
    const dialog = await pick(page, [TARA.name, "Jai T"]);
    await dialog
      .getByRole("textbox", { name: "Group name" })
      .fill("E2E82".padEnd(80, "x"));
    await dialog.getByRole("button", { name: "Make group" }).click();
    await expect(pane(page).getByText(/made the group with/)).toBeVisible();
    await pane(page).getByRole("button", { name: "Details" }).click();
    await details.getByRole("button", { name: "Rename" }).click();
    await details
      .getByRole("textbox", { name: "Group name" })
      .fill("E2E82".padEnd(80, "y"));
    await details.getByRole("button", { name: "Save" }).click();
    await details.getByRole("button", { name: "Close" }).click();
    await expect(pane(page).getByText(/renamed the group to/)).toBeVisible();
    expect(
      await pane(page)
        .getByRole("log")
        .evaluate((log) => log.scrollWidth <= log.clientWidth),
      "the messages do not scroll sideways",
    ).toBe(true);
    await context.close();
  });
});
