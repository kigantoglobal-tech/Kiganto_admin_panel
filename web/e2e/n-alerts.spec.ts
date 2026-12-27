import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// P4-T12 the alert window (docs/03 §5, docs/09 AlertPopover). The alert engine
// raises task_blocked on a task of this file. Its owner opens it from the bell
// and by link, takes it, snoozes it, comments and makes a task; their Team Lead
// acts on it at the same time and resolves it (the rule is set to need a person
// here, and set back afterwards); everything is in its history. Someone it is
// not shared with gets the plain message.
//
// Settings (names only): as f14-client-issues.spec.ts.
// Fixtures of this file (ids e2e72000-...); identity ids start with "e2e72-".
// Cleanup (afterAll, local database only): the tasks, the alerts this file's
// run of the engine raised, their remarks and notifications, the accounts and
// links. Rows named in the append-only audit_log stay, unlinked (G-02, G-17).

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
  person: string;
  email: string;
  role: "team_lead" | "employee" | "talent";
  department: string;
  display: string;
  manager: string | null;
}

const LEAD: Person = {
  person: "e2e72000-0000-4000-8000-000000000001",
  email: "e2e72.lead@kigantoglobal.test",
  role: "team_lead",
  department: "social_media",
  display: "E2E72 Lead",
  manager: null,
};
const WORKER: Person = {
  person: "e2e72000-0000-4000-8000-000000000002",
  email: "e2e72.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  display: "E2E72 Worker",
  manager: LEAD.person,
};
const OUTSIDER: Person = {
  person: "e2e72000-0000-4000-8000-000000000003",
  email: "e2e72.outsider@kigantoglobal.test",
  role: "talent",
  department: "hr",
  display: "E2E72 Outsider",
  manager: null,
};
const PEOPLE = [LEAD, WORKER, OUTSIDER];
const TASK = {
  id: "e2e72000-0000-4000-8000-0000000000a1",
  key: "QAW-72",
  title: "E2E72 blocked poster",
};
const TITLE = `Task blocked: ${TASK.key}`;
const COMMENT = "E2E72 the client has the file, I called them";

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

function addFixture(who: Person) {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id,
                                employment_status, created_at)
     select :'person', :'email', :'name' || ' Fixture', :'name', :'role'::public.app_role, d.unit_id, d.id,
            nullif(:'manager', '')::uuid, 'active', now() - interval '20 days'
     from public.departments d where d.code = :'department'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.display,
      role: who.role,
      department: who.department,
      manager: who.manager ?? "",
    },
  );
}

/** Blocked five days ago: past the rule's three. */
function addTask() {
  localSql(
    `insert into public.tasks (id, key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status,
                               blocked_reason, blocked_needed_from, effort, created_at, updated_at)
     select :'task'::uuid, :'key', :'title', d.id, d.unit_id, :'lead'::uuid, :'worker'::uuid,
            now() + interval '20 days', 'blocked', 'Waiting for the logo', :'lead'::uuid, 's',
            now() - interval '9 days', now() - interval '5 days'
     from public.departments d where d.code = 'social_media';`,
    {
      task: TASK.id,
      key: TASK.key,
      title: TASK.title,
      lead: LEAD.person,
      worker: WORKER.person,
    },
  );
}

function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  // Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id.
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e72-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e72-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e72-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person' or record_id = :'person');`,
    { person: who.person, email: who.email },
  );
}

/** Set when this file runs the engine: alerts it raised on other people's tasks go too. */
let ranAt = "2000-01-01T00:00:00Z";

function removeData() {
  localSql(
    `update public.alert_rules set manual_resolve = false where code = 'task_blocked';
     create temp table e2e72 as
       select id, task_id from public.alerts
       where record_id = :'task'::uuid or (rule_code = 'task_blocked' and first_seen_at = :'at'::timestamptz);
     create temp table e2e72_threads as
       select id from public.threads where record_type = 'alert' and record_id in (select id from e2e72);
     delete from public.notifications where alert_id in (select id from e2e72)
       or thread_id in (select id from e2e72_threads) or recipient_id::text like 'e2e72000-%';
     delete from public.thread_participants where thread_id in (select id from e2e72_threads);
     delete from public.thread_messages where thread_id in (select id from e2e72_threads);
     delete from public.threads where id in (select id from e2e72_threads);
     delete from public.alert_events where alert_id in (select id from e2e72);
     delete from public.alerts where id in (select id from e2e72);
     delete from public.task_events where task_id = :'task'::uuid or task_id in (select task_id from e2e72);
     delete from public.tasks where id = :'task'::uuid or id in (select task_id from e2e72);`,
    { task: TASK.id, at: ranAt },
  );
}

/** What pg_cron does every 15 minutes, for this rule only. */
function runRule() {
  ranAt = localSql(`select now()::text;`, {});
  localSql(`select alerts.run('15m', :'at'::timestamptz, 'task_blocked');`, {
    at: ranAt,
  });
}

function alertId(): string {
  const id = localSql(
    `select id from public.alerts where rule_code = 'task_blocked' and record_id = :'task'::uuid;`,
    { task: TASK.id },
  );
  expect(id).toMatch(UUID);
  return id;
}

async function signIn(
  browser: Browser,
  request: APIRequestContext,
  who: Person,
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  return page;
}

const alertWindow = (page: Page) => page.getByRole("dialog", { name: TITLE });
const history = (page: Page, kind: string) =>
  alertWindow(page).locator(`[data-alert-event="${kind}"]`);

test.describe("N alerts: the alert window", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeData();
    for (const who of [...PEOPLE].reverse()) unlink(who);
    for (const who of PEOPLE) addFixture(who);
    addTask();
    localSql(
      `update public.alert_rules set manual_resolve = true where code = 'task_blocked';`,
      {},
    );
  });
  test.afterAll(() => {
    removeData();
    for (const who of [...PEOPLE].reverse()) unlink(who);
  });

  test("raised, opened, taken, snoozed, commented, made a task, resolved; two people at once; no access", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const worker = await signIn(browser, request, WORKER);
    const lead = await signIn(browser, request, LEAD);
    const outsider = await signIn(browser, request, OUTSIDER);
    runRule(); // after the sign-ins: only people with a login are told
    const id = alertId();

    // 1. From the bell, inside its own window; the page does not move.
    await worker.goto("/calendar");
    await expect(
      worker.locator("[data-notification-bell][data-live]"),
    ).toHaveCount(1);
    await worker.locator("[data-notification-bell]").click();
    await worker
      .getByRole("list", { name: "Latest notifications" })
      .getByRole("button", { name: new RegExp(TITLE) })
      .first()
      .click();
    await expect(alertWindow(worker)).toContainText("High");
    await expect(alertWindow(worker)).toContainText(TASK.title);
    await expect(alertWindow(worker)).toContainText(`${WORKER.display} (you)`);
    await alertWindow(worker)
      .getByRole("button", { name: "Back to notifications" })
      .click();
    await expect(
      worker.getByRole("list", { name: "Latest notifications" }),
    ).toBeVisible();
    await worker.keyboard.press("Escape");
    await expect(worker).toHaveURL((url) => url.pathname === "/calendar");

    // 2. By link, over the page of the task; Escape closes it and cleans the address.
    await worker.goto(`/tasks/${TASK.key}?alert=${id}`);
    await expect(alertWindow(worker)).toBeVisible();
    await worker.keyboard.press("Escape");
    await expect(alertWindow(worker)).toHaveCount(0);
    await expect(worker).toHaveURL((url) => url.search === "");
    await expect(
      worker.getByRole("heading", { level: 1 }).filter({ visible: true }),
    ).toContainText(TASK.title);
    // The task's own strip has it, and the menu counts what waits for them.
    await expect(
      worker
        .getByRole("region", { name: "Alerts on this task" })
        .filter({ visible: true })
        .locator(`[data-alert="${id}"]`),
    ).toBeVisible();
    await expect(
      worker
        .getByRole("navigation", { name: "Main", exact: true })
        .getByRole("link", { name: "Tasks", exact: true }),
    ).toHaveAccessibleDescription(/waiting for you/);

    // 3. From the badge of the task. The Team Lead has it open too, by link.
    await lead.goto(`/tasks?alert=${id}`);
    const theirs = alertWindow(lead);
    await theirs.getByRole("button", { name: "Snooze" }).click();
    await worker
      .getByRole("button", {
        name: `1 open alert on ${TASK.key}, highest high`,
      })
      .filter({ visible: true })
      .click();
    const mine = alertWindow(worker);
    await mine.getByRole("button", { name: "I'm on it" }).click();
    await expect(mine.getByLabel("What are you doing about it?")).toBeFocused();
    await worker.keyboard.type("Asking for the logo again");
    await mine.getByRole("button", { name: "I'm on it" }).click();
    await expect(mine).toContainText("You are on it.");
    await expect(history(worker, "acknowledged")).toContainText(
      "Asking for the logo again",
    );

    // 4. Two at once: the Team Lead looked at it as it was, and changes nothing.
    await theirs.getByRole("button", { name: /^In 1 hour/ }).click();
    await expect(theirs).toContainText("Someone changed this alert");
    await expect(theirs).toContainText(
      `${WORKER.display} is on it: Asking for the logo again`,
    );
    // Now over the alert as it is.
    await theirs.getByRole("button", { name: /^In 1 hour/ }).click();
    await expect(theirs).toContainText("The alert is snoozed.");
    await expect(history(lead, "snoozed")).toContainText(LEAD.display);

    // 5. A comment, in the alert's own thread.
    await theirs.getByRole("button", { name: "Comment" }).click();
    const thread = lead.getByRole("dialog", { name: `Alert: ${TITLE}` });
    await thread.getByRole("textbox", { name: "New remark" }).fill(COMMENT);
    await lead.keyboard.press("Enter");
    await expect(
      thread.locator('[data-own="true"]', { hasText: COMMENT }),
    ).toBeVisible();
    await thread.getByRole("button", { name: "Back to the alert" }).click();
    await expect(theirs).toBeVisible();

    // 6. A task from it, linked both ways.
    await theirs.getByRole("button", { name: "Create task" }).click();
    await theirs.getByLabel("Title").fill("E2E72 get the logo");
    await theirs.getByRole("button", { name: "Create task" }).click();
    await expect(theirs).toContainText("The task is made.");
    expect(
      localSql(
        `select t.title || '|' || t.source from public.tasks t join public.alerts a on a.task_id = t.id and t.source_ref = a.id
         where a.id = :'id'::uuid;`,
        { id },
      ),
    ).toBe("E2E72 get the logo|alert");

    // 7. Accessible, and no wider than a phone.
    await lead.goto(`/tasks?alert=${id}`);
    await expect(theirs).toBeVisible();
    for (const width of [1280, 375]) {
      await lead.setViewportSize({ width, height: 812 });
      await expectNoAxeViolations(lead, `the alert window at ${width}`);
      for (const kind of ["Change the snooze", "Hand over", "Resolve"]) {
        await theirs.getByRole("button", { name: kind, exact: true }).click();
        // "Hand over" waits for the list of people; axe must not see the button while it comes to life.
        await expect(theirs.locator('button[type="submit"]')).toBeEnabled();
        await expectNoAxeViolations(
          lead,
          `the alert window, ${kind}, ${width}`,
        );
        await theirs.getByRole("button", { name: "Cancel" }).click();
      }
      expect(
        await lead.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
        "no sideways scrolling",
      ).toBeLessThanOrEqual(0);
      expect(
        await theirs.evaluate(
          (el) =>
            [el, ...el.querySelectorAll("*")].filter(
              (x) =>
                x.scrollWidth > x.clientWidth + 1 &&
                getComputedStyle(x).overflowX === "auto",
            ).length,
        ),
        "nor inside the window",
      ).toBe(0);
    }
    await lead.setViewportSize({ width: 1280, height: 900 });

    // The Inbox's Alerts tab has it for its owner, and opens it.
    await worker.goto("/inbox?tab=alerts");
    const row = worker.locator(`[data-my-alert="${id}"]`);
    await row.click();
    await expect(alertWindow(worker)).toBeVisible();
    await worker.keyboard.press("Escape");
    await expect(row).toBeFocused();

    // 8. Resolved, with a reason.
    await theirs.getByRole("button", { name: "Resolve", exact: true }).click();
    await theirs.getByLabel("How was it fixed?").fill("The logo came");
    await theirs.getByRole("button", { name: "Resolve the alert" }).click();
    await expect(theirs).toContainText("The alert is closed.");
    await expect(theirs).toContainText(
      new RegExp(`${LEAD.display} resolved it on .*: The logo came`),
    );
    await expect(theirs.getByRole("button", { name: "Hand over" })).toHaveCount(
      0,
    );
    for (const kind of [
      "raised",
      "acknowledged",
      "snoozed",
      "task_made",
      "resolved",
    ])
      await expect(history(lead, kind), kind).toHaveCount(1);

    // 9. The Alerts tab holds it no more (other alerts of the engine may be there).
    await worker.reload();
    await expect(
      worker
        .locator("[data-my-alert]")
        .or(worker.getByText("No open alerts"))
        .first(),
    ).toBeVisible();
    await expect(row).toHaveCount(0);

    // 10. Not shared with this person: the plain message, on any page, and nothing of the task.
    await outsider.goto(`/calendar?alert=${id}`);
    const refused = outsider.getByRole("dialog", {
      name: "No access to this alert",
    });
    await expect(refused).toContainText("You can't open this alert");
    await expect(outsider.locator("body")).not.toContainText(TASK.key);
    await expectNoAxeViolations(outsider, "the alert window, no access");
    await refused.getByRole("button", { name: "Close" }).click();
    await expect(refused).toHaveCount(0);
    await expect(
      outsider.getByRole("heading", { name: "Calendar", level: 1 }),
    ).toBeVisible();
    await expect(outsider).toHaveURL((url) => url.search === "");
  });
});
