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

// P1-T16 registers, against local Supabase:
//   1. F9/F8 blockers: an employee raises a blocker on their task, writes a
//      remark on it, and the Team Lead turns that remark's message into a task
//      (public.promote_thread); a second try opens the same task; the Team Lead
//      then names the owner and next step.
//   2. F22 decisions: the Account Manager raises a decision for the Business
//      Head, and the Business Head decides it.
//
// Settings (names only), as f08-tasks.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local
// only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: four fixtures of this file (ids e2e16000-...), so the seeded people
// other files link are left alone: a Team Lead and an employee of Social
// media, an Account Manager and a Business Head. Each signs in BEFORE it is
// linked, as in shell.spec.ts. Identity ids start with "e2e16-".
//
// Cleanup (afterAll, local database only): the fixtures' remarks, tasks,
// blockers and decisions, the test accounts and the links. The append-only
// audit_log names the fixtures, so they stay, unlinked (as f08-tasks does).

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
  role: "team_lead" | "employee" | "account_manager" | "business_head";
  department: string;
  name: string;
  display: string;
}

const LEAD: Person = {
  person: "e2e16000-0000-4000-8000-000000000001",
  email: "e2e16.lead@kigantoglobal.test",
  role: "team_lead",
  department: "social_media",
  name: "E2E16 Lead Fixture",
  display: "E2E16 Lead",
};
const WORKER: Person = {
  person: "e2e16000-0000-4000-8000-000000000002",
  email: "e2e16.worker@kigantoglobal.test",
  role: "employee",
  department: "social_media",
  name: "E2E16 Worker Fixture",
  display: "E2E16 Worker",
};
const AM: Person = {
  person: "e2e16000-0000-4000-8000-000000000003",
  email: "e2e16.am@kigantoglobal.test",
  role: "account_manager",
  department: "account_management",
  name: "E2E16 Account Fixture",
  display: "E2E16 Account",
};
const BH: Person = {
  person: "e2e16000-0000-4000-8000-000000000004",
  email: "e2e16.bh@kigantoglobal.test",
  role: "business_head",
  department: "management",
  name: "E2E16 Head Fixture",
  display: "E2E16 Head",
};
const STUDIO_LEAD: Person = {
  person: "e2e16000-0000-4000-8000-000000000005",
  email: "e2e16.studio@kigantoglobal.test",
  role: "team_lead",
  department: "studio",
  name: "E2E16 Studio Fixture",
  display: "E2E16 Studio",
};
const EVERYONE = [LEAD, WORKER, AM, BH, STUDIO_LEAD];

const TASK_TITLE = "E2E16 design the April carousel";
const IMPACT = "E2E16 the carousel waits for the client's logo files";
const REMARK =
  "E2E16 ask the client for the logo pack\nThey promised it last week";
const DECISION = "E2E16 move Demo Foods to a quarterly report";
const FOLLOW_UP = "E2E16 write the one-page note";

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
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                                manager_id, employment_status)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id,
            case when :'role' = 'employee' then :'lead'::uuid end, 'active'
     from public.departments d where d.code = :'dept'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      dept: who.department,
      lead: LEAD.person,
    },
  );
}

function authUser(who: Person): string {
  return localSql(`select id from auth.users where lower(email) = :'email';`, {
    email: who.email,
  });
}

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(who: Person) {
  const user = authUser(who);
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e16-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e16-' || :'user',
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

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e16-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');
     -- A fixture the audit log keeps must not count as a second Business Head
     -- (threads.page_owner needs exactly one) or as anyone with access.
     update public.people set employment_status = 'exited', exit_on = current_date - 1
     where id = :'person';`,
    { person: who.person, email: who.email },
  );
}

/** What this file leaves in business tables. Local database only. */
function removeData() {
  localSql(
    `create temp table e2e16_people (id uuid);
     insert into e2e16_people values (:'a'), (:'b'), (:'c'), (:'d'), (:'e');
     delete from public.handoffs where requested_by in (select id from e2e16_people)
        or accepted_by in (select id from e2e16_people);
     create temp table e2e16_tasks as
       select id from public.tasks
       where assigned_by in (select id from e2e16_people) or assignee_id in (select id from e2e16_people);
     create temp table e2e16_threads as
       select id from public.threads
       where record_id in (select id from e2e16_tasks)
          or id in (select thread_id from public.thread_messages where author_id in (select id from e2e16_people));
     delete from public.notifications where thread_id in (select id from e2e16_threads)
        or recipient_id in (select id from e2e16_people);
     delete from public.message_reactions where message_id in
       (select id from public.thread_messages where thread_id in (select id from e2e16_threads));
     delete from public.thread_messages where thread_id in (select id from e2e16_threads);
     delete from public.thread_participants where thread_id in (select id from e2e16_threads);
     delete from public.threads where id in (select id from e2e16_threads);
     delete from public.blockers where raised_by in (select id from e2e16_people)
        or task_id in (select id from e2e16_tasks);
     delete from public.decisions where owner_id in (select id from e2e16_people)
        or decider_id in (select id from e2e16_people);
     delete from public.reviews where record_type = 'task' and record_id in (select id from e2e16_tasks);
     delete from public.task_events where task_id in (select id from e2e16_tasks);
     delete from public.tasks where id in (select id from e2e16_tasks);`,
    {
      a: LEAD.person,
      b: WORKER.person,
      c: AM.person,
      d: BH.person,
      e: STUDIO_LEAD.person,
    },
  );
}

/** Runs SQL as the signed-in person (role authenticated, their JWT subject); returns its last output. */
function asPerson(
  who: Person,
  sql: string,
  vars: Record<string, string> = {},
): string {
  return localSql(
    `begin;
     set local role authenticated;
     select set_config('request.jwt.claims',
                       json_build_object('sub', :'user', 'role', 'authenticated')::text, true) \\g /dev/null
     ${sql};
     commit;`,
    { ...vars, user: authUser(who) },
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  const linked =
    localSql(
      `select (auth_user_id is not null)::text from public.people where id = :'person';`,
      { person: who.person },
    ) === "true";
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  if (linked) {
    await expect(page).toHaveURL(
      (url) =>
        url.pathname !== "/no-access" && !url.pathname.startsWith("/login"),
    );
    return;
  }
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

test.describe("P1-T16 handoffs, blockers and decisions", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
    for (const who of EVERYONE) addFixture(who);
  });
  test.afterAll(() => {
    removeData();
    for (const who of [...EVERYONE].reverse()) unlink(who);
  });

  test("raise a blocker, then promote its remark to a task", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const lead = await newPage(browser);
    const worker = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(worker, request, WORKER);

    // The Team Lead's task for the employee (as the Team Lead, so P1-T14's rules apply).
    const key = asPerson(
      LEAD,
      `insert into public.tasks (title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
       select :'title', d.id, d.unit_id, :'lead', :'worker', 'assigned', now() + interval '3 days'
       from public.departments d where d.code = 'social_media'
       returning key`,
      { title: TASK_TITLE, lead: LEAD.person, worker: WORKER.person },
    )
      .split("\n")
      .find((line) => /^KG-\d+$/.test(line.trim()))
      ?.trim();
    expect(key).toMatch(/^KG-\d+$/);
    const taskId = localSql(`select id from public.tasks where key = :'key';`, {
      key: key!,
    });

    // 1. The employee raises a blocker on it.
    await worker.goto(`/blockers/new?task=${taskId}`);
    await expect(
      worker.getByRole("heading", { level: 1, name: "Raise blocker" }),
    ).toBeVisible();
    await expect(worker.getByLabel("Blocked task")).toHaveValue(taskId);
    await worker.getByLabel("What it stops").fill(IMPACT);
    await worker
      .getByLabel("Needed from (optional)")
      .selectOption({ label: LEAD.display });
    await expectNoAxeViolations(worker, "/blockers/new");
    await worker.getByRole("button", { name: "Raise blocker" }).click();
    await expect(worker).toHaveURL(/\/blockers\/[0-9a-f-]{36}$/);
    const blockerId = new URL(worker.url()).pathname.split("/").pop()!;
    await expect(
      worker.getByRole("heading", { level: 1, name: IMPACT }),
    ).toBeVisible();
    await expect(
      worker.getByText("Missing owner, next action, review date").first(),
    ).toBeVisible();
    expect(
      localSql(
        `select raised_by || ' ' || status || ' ' || coalesce(resolved_at::text, 'none') from public.blockers where id = :'id';`,
        { id: blockerId },
      ),
    ).toBe(`${WORKER.person} open none`);

    // The blocker's remark: a note by the employee on the task, anchored to the blocker.
    asPerson(
      WORKER,
      `select public.start_thread('task', :'task'::uuid, 'tasks', 'blocker:' || :'blocker', 'note', :'body')`,
      { task: taskId, blocker: blockerId, body: REMARK },
    );

    // 2. The Team Lead sees the blocker in the register and opens its remark.
    await lead.goto("/blockers");
    const row = lead.locator(`tr[data-blocker-id="${blockerId}"]`);
    await expect(row).toContainText(IMPACT);
    await expect(row).toContainText("No owner");
    await expectNoAxeViolations(lead, "/blockers");
    await row.getByRole("link", { name: IMPACT }).click();
    await expect(lead).toHaveURL(new RegExp(`/blockers/${blockerId}$`));
    await expectNoAxeViolations(lead, "/blockers/[id]");
    await lead
      .locator(`[data-badge="task|${taskId}||blocker:${blockerId}"]`)
      .first()
      .click();
    const chat = lead.getByRole("dialog");
    await expect(chat.getByText("They promised it last week")).toBeVisible();

    // 3. Make a task from the message (docs/03 §3).
    await chat
      .getByRole("button", { name: /^Make a task from/ })
      .first()
      .click();
    const form = chat.getByRole("form", { name: "Make a task" });
    await expect(form.getByLabel("Task title")).toHaveValue(
      "E2E16 ask the client for the logo pack",
    );
    await form.getByRole("button", { name: "Make task" }).click();
    const done = chat
      .getByRole("status")
      .filter({ hasText: "made from this message" });
    await expect(done).toBeVisible();
    const made = localSql(
      `select key || ' ' || status || ' ' || source || ' ' || assigned_by || ' ' || assignee_id
       from public.tasks where source_ref = (select id from public.threads where anchor = 'blocker:' || :'blocker');`,
      { blocker: blockerId },
    );
    const [newKey, ...rest] = made.split(" ");
    expect(newKey).toMatch(/^KG-\d+$/);
    expect(rest.join(" ")).toBe(
      `assigned remark ${LEAD.person} ${WORKER.person}`,
    );
    expect(
      localSql(
        `select count(*) from public.thread_messages m join public.threads t on t.id = m.thread_id
         where t.anchor = 'blocker:' || :'blocker' and m.kind = 'system' and m.system_event = 'promoted_task';`,
        { blocker: blockerId },
      ),
    ).toBe("1");
    await expect(
      chat.getByText(`made task ${newKey} from a message`),
    ).toBeVisible();

    // Its assignee is told, once (docs/03 §6 task_assigned).
    expect(
      localSql(
        `select count(*) || ' ' || max(n.link_path) from public.notifications n
         where n.recipient_id = :'worker' and n.kind = 'task_assigned' and n.title like '%' || :'key' || ' ·%';`,
        { worker: WORKER.person, key: newKey },
      ),
    ).toBe(`1 /tasks/${newKey}`);

    // From a link on any page, Go to opens the blocker the remark is on, not its list (N16).
    await worker.goto(
      `/updates?thread=${localSql(`select id from public.threads where anchor = 'blocker:' || :'blocker';`, { blocker: blockerId })}`,
    );
    await worker
      .getByRole("dialog")
      .getByRole("button", { name: "Go to task" })
      .click();
    await expect(worker).toHaveURL(new RegExp(`/blockers/${blockerId}$`));

    // A second try gives the same task (one per message and kind).
    await done.getByRole("button", { name: "Close", exact: true }).click();
    await chat
      .getByRole("button", { name: /^Make a task from/ })
      .first()
      .click();
    await chat
      .getByRole("form", { name: "Make a task" })
      .getByRole("button", { name: "Make task" })
      .click();
    await expect(
      chat
        .getByRole("status")
        .filter({ hasText: "already made from this message" }),
    ).toBeVisible();
    expect(
      localSql(
        `select count(*) from public.tasks where source_ref = (select id from public.threads where anchor = 'blocker:' || :'blocker');`,
        { blocker: blockerId },
      ),
    ).toBe("1");

    // Open the new task from the chat (the window folds into the dock).
    await chat
      .locator("[data-promoted]")
      .getByRole("button", { name: `Open ${newKey}` })
      .click();
    await expect(lead).toHaveURL(new RegExp(`/tasks/${newKey}$`));
    await expect(lead.getByRole("heading", { level: 1 })).toContainText(
      "E2E16 ask the client for the logo pack",
    );

    // 4. The Team Lead names the owner and the next step.
    await lead.goto(`/blockers/${blockerId}`);
    const manage = lead.getByRole("form", { name: "Manage the blocker" });
    await manage
      .getByLabel("Owner", { exact: true })
      .selectOption({ label: LEAD.display });
    await manage
      .getByLabel("Next action", { exact: true })
      .fill(`Chase the logo pack (${newKey})`);
    await manage
      .getByLabel("Next review", { exact: true })
      .fill(localSql(`select (current_date + 3)::text;`));
    await manage.getByRole("button", { name: "Save blocker" }).click();
    await expect(
      lead.getByRole("status").filter({ hasText: "Saved." }),
    ).toBeVisible();
    await lead.reload();
    await expect(lead.getByText("On track").first()).toBeVisible();
  });

  test("a decision opened by the AM, then decided by the BH", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const am = await newPage(browser);
    const bh = await newPage(browser);
    await signInAndLink(am, request, AM);
    await signInAndLink(bh, request, BH);

    // 1. The AM raises it for the Business Head.
    await am.goto("/decisions/new");
    await expect(
      am.getByRole("heading", { level: 1, name: "Raise decision" }),
    ).toBeVisible();
    await am.getByLabel("Decision needed").fill(DECISION);
    await am
      .getByLabel("Context (optional)")
      .fill("The client reads the monthly report late every time.");
    await am
      .getByLabel("Recommendation (optional)")
      .fill("Quarterly, with a one-page monthly note.");
    await am
      .getByLabel("Decider")
      .selectOption({ label: `${BH.display} (Business Head)` });
    await am
      .getByLabel("Needed by")
      .fill(localSql(`select (current_date + 5)::text;`));
    await expectNoAxeViolations(am, "/decisions/new");
    await am.getByRole("button", { name: "Raise decision" }).click();
    await expect(am).toHaveURL(/\/decisions\/[0-9a-f-]{36}$/);
    const decisionId = new URL(am.url()).pathname.split("/").pop()!;
    await expect(
      am.getByRole("heading", { level: 1, name: DECISION }),
    ).toBeVisible();
    await expect(
      am.getByText("The Founder or the Business Head decides this."),
    ).toBeVisible();
    await expect(am.getByRole("button", { name: "Decide" })).toHaveCount(0);
    expect(
      localSql(
        `select owner_id || ' ' || decider_id || ' ' || status || ' ' || coalesce(decided_at::text, 'none') from public.decisions where id = :'id';`,
        { id: decisionId },
      ),
    ).toBe(`${AM.person} ${BH.person} open none`);
    // Whoever opens the register reads and writes the remarks on it (page key "decisions").
    await am.goto("/decisions");
    await am.getByRole("button", { name: /^Remarks on this page/ }).click();
    await expect(
      am.getByRole("dialog", { name: "Reviews and decisions" }),
    ).toBeVisible();
    await am.keyboard.press("Escape");
    // Who may set status and decision in the database is P1-T04b's column guard
    // (status and decision @founder/bh); the page offers the AM no decision.

    // 2. The Business Head finds it waiting on them and decides.
    await bh.goto("/decisions?who=decider");
    const row = bh.locator(`tr[data-decision-id="${decisionId}"]`);
    await expect(row).toContainText(DECISION);
    await expect(row).toContainText(AM.display);
    await expectNoAxeViolations(bh, "/decisions");
    await expect(row).toContainText(
      "The client reads the monthly report late every time.",
    );
    // The short form opens in the row (P:1469).
    await row.getByRole("link", { name: /^Mark decided/ }).click();
    await expect(bh).toHaveURL(new RegExp(`decide=${decisionId}`));
    await bh
      .getByLabel("What was decided")
      .fill("Quarterly report from April, monthly one-page note.");
    await expectNoAxeViolations(bh, "/decisions with an open form");
    await bh.getByRole("button", { name: "Decide", exact: true }).click();
    // It left the list of what waits; a line says so and leads to its page.
    const answered = bh
      .getByRole("status")
      .filter({ hasText: `Decided: ${DECISION}` });
    await expect(answered).toBeVisible();
    await answered.getByRole("link", { name: DECISION }).click();
    await expect(bh).toHaveURL(new RegExp(`/decisions/${decisionId}$`));
    await expect(bh.getByLabel("What was decided")).toHaveValue(
      "Quarterly report from April, monthly one-page note.",
    );
    await expectNoAxeViolations(bh, "/decisions/[id]");
    expect(
      localSql(
        `select status || ' ' || decision from public.decisions where id = :'id';`,
        { id: decisionId },
      ),
    ).toBe("decided Quarterly report from April, monthly one-page note.");

    // A follow-up task of it, linked both ways (KPI BH-06).
    await bh.getByRole("link", { name: "Create follow-up task" }).click();
    await expect(
      bh.getByRole("heading", { level: 1, name: "New task" }),
    ).toBeVisible();
    await expect(bh.getByLabel("Expected outcome")).toHaveValue(
      "Quarterly report from April, monthly one-page note.",
    );
    await bh.getByLabel("Title (required)").fill(FOLLOW_UP);
    await bh
      .getByLabel("Department (required)")
      .selectOption({ label: "Social media" });
    await expectNoAxeViolations(bh, "/tasks/new?decision");
    await bh.getByRole("button", { name: "Create task" }).click();
    await expect(bh).toHaveURL(/\/tasks\/KG-\d+$/);
    await bh.getByRole("link", { name: `Decision: ${DECISION}` }).click();
    await expect(bh).toHaveURL(new RegExp(`/decisions/${decisionId}$`));
    await expect(
      bh.getByRole("link", { name: new RegExp(FOLLOW_UP) }),
    ).toBeVisible();
    expect(
      localSql(
        `select source || ' ' || source_ref from public.tasks where title = :'title';`,
        { title: FOLLOW_UP },
      ),
    ).toBe(`decision ${decisionId}`);

    // 3. The AM sees the answer on the decision's page.
    await am.goto(`/decisions/${decisionId}`);
    await expect(
      am.getByText("Quarterly report from April, monthly one-page note."),
    ).toBeVisible();
  });

  test("F9: a handoff is requested, then declined with a reason by the receiving Team Lead", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const lead = await newPage(browser);
    const studio = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(studio, request, STUDIO_LEAD);

    // 1. Social media asks Studio (docs/02 F9 step 1).
    await lead.goto("/handoffs/new");
    await expect(
      lead.getByRole("heading", { level: 1, name: "Request handoff" }),
    ).toBeVisible();
    await expect(lead.getByLabel("Asking department")).toHaveValue(
      /[0-9a-f-]{36}/,
    );
    await lead
      .getByLabel("Receiving department")
      .selectOption({ label: "Studio" });
    await lead
      .getByLabel("Agreed date")
      .fill(localSql(`select (current_date + 4)::text;`));
    await expectNoAxeViolations(lead, "/handoffs/new");
    await lead.getByRole("button", { name: "Request handoff" }).click();
    await expect(lead).toHaveURL(/\/handoffs\/[0-9a-f-]{36}$/);
    const handoffId = new URL(lead.url()).pathname.split("/").pop()!;
    await expect(
      lead.getByRole("heading", { level: 1, name: "Social media to Studio" }),
    ).toBeVisible();
    await expectNoAxeViolations(lead, "/handoffs/[id] requested");
    expect(
      localSql(
        `select requested_by || ' ' || status || ' ' || coalesce(decline_reason, 'none') from public.handoffs where id = :'id';`,
        { id: handoffId },
      ),
    ).toBe(`${LEAD.person} requested none`);

    // 2. The receiving Team Lead finds it waiting, and declines with a reason (step 2).
    await studio.goto("/handoffs?side=incoming");
    const row = studio.locator(`tr[data-handoff-id="${handoffId}"]`);
    await expect(row).toBeVisible();
    await expectNoAxeViolations(studio, "/handoffs");
    await row.getByRole("link").first().click();
    await expect(studio).toHaveURL(new RegExp(`/handoffs/${handoffId}$`));
    const move = studio.getByRole("form", { name: "Move the handoff" });
    await move.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(
      move.getByText("Say why you decline it (docs/02 F9)."),
    ).toBeVisible();
    await expect(
      move.getByLabel("Reason for declining", { exact: true }),
    ).toHaveAttribute("aria-invalid", "true");
    expect(
      localSql(`select status from public.handoffs where id = :'id';`, {
        id: handoffId,
      }),
    ).toBe("requested");
    await move
      .getByLabel("Reason for declining", { exact: true })
      .fill("E2E16 Studio is booked until April");
    await expectNoAxeViolations(studio, "/handoffs/[id] decline");
    await move.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(studio.getByText("This handoff is declined.")).toBeVisible();
    await expect(
      studio.getByText("E2E16 Studio is booked until April"),
    ).toBeVisible();
    expect(
      localSql(
        `select status || ' ' || decline_reason from public.handoffs where id = :'id';`,
        { id: handoffId },
      ),
    ).toBe("declined E2E16 Studio is booked until April");

    // The requester sees the answer and the reason.
    await lead.reload();
    await expect(
      lead.getByText("E2E16 Studio is booked until April"),
    ).toBeVisible();

    // 3. Asked again, and accepted for a person: the task is made in the same step, once.
    const second = asPerson(
      LEAD,
      `insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on, status)
       select f.id, t.id, :'lead', current_date + 6, 'requested'
       from public.departments f, public.departments t where f.code = 'social_media' and t.code = 'studio'
       returning id`,
      { lead: LEAD.person },
    )
      .split("\n")
      .find((line) => UUID.test(line.trim()))!
      .trim();
    await studio.goto(`/handoffs/${second}`);
    const accept = studio.getByRole("form", { name: "Move the handoff" });
    await accept
      .getByLabel("Who does it", { exact: true })
      .selectOption({ label: STUDIO_LEAD.display });
    await accept
      .getByLabel("Task title", { exact: true })
      .fill("E2E16 film the clips");
    await expectNoAxeViolations(studio, "/handoffs/[id] accept");
    await accept.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(
      studio.getByRole("link", { name: /E2E16 film the clips/ }),
    ).toBeVisible();
    await expect(
      studio.getByRole("form", { name: "Make the task for this handoff" }),
    ).toHaveCount(0);
    expect(
      localSql(
        `select h.status || ' ' || (t.assignee_id = :'studio') || ' ' || (t.department_id = h.to_department_id) || ' '
                || to_char(t.due_at at time zone 'Asia/Kolkata', 'HH24:MI') || ' ' || (h.due_on = (t.due_at at time zone 'Asia/Kolkata')::date)
         from public.handoffs h join public.tasks t on t.id = h.task_id where h.id = :'id';`,
        { id: second, studio: STUDIO_LEAD.person },
      ),
    ).toBe("accepted true true 19:30 true");
  });
});
