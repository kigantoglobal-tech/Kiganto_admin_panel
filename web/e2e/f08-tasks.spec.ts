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

// F8 tasks (P1-T14): assign -> acknowledge -> start -> submit -> changes
// requested -> rework -> submit -> approve on /tasks, against local Supabase.
//
// Settings (names only), as shell.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local
// only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: two fixtures of this file in the seeded Social media department
// (ids e2e14000-...), so the seeded Isha and Jai that shell.spec.ts links
// are left alone when the files run in parallel:
// - a Team Lead whose home department is Social media (a Team Lead's home
//   department is in its scope, private.work_department_ids), who assigns
//   and reviews;
// - an employee of Social media, the assignee.
// Each account signs in BEFORE it is linked (no sign_in audit row), as in
// shell.spec.ts. Identity ids start with "e2e14-".
//
// Cleanup (afterAll, local database only): the fixtures' tasks with their
// task_events and reviews, the test accounts and the links. The fixtures
// act on tasks, so the append-only audit_log names them and they stay,
// unlinked (as f-imports.spec.ts does, G-02, G-17).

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
  role: "team_lead" | "employee" | "hr" | "talent";
  /** Social media unless said otherwise. */
  department?: string;
  name: string;
  display: string;
}

const LEAD: Person = {
  person: "e2e14000-0000-4000-8000-000000000001",
  email: "e2e14.lead@kigantoglobal.test",
  role: "team_lead",
  name: "E2E Lead Fixture",
  display: "E2E Lead",
};
const WORKER: Person = {
  person: "e2e14000-0000-4000-8000-000000000002",
  email: "e2e14.worker@kigantoglobal.test",
  role: "employee",
  name: "E2E Worker Fixture",
  display: "E2E Worker",
};

/** HR checks the work of Talent (Q-48). */
const HR: Person = {
  person: "e2e14000-0000-4000-8000-000000000003",
  email: "e2e14.hr@kigantoglobal.test",
  role: "hr",
  department: "hr",
  name: "E2E HR Fixture",
  display: "E2E HR",
};
const RECRUITER: Person = {
  person: "e2e14000-0000-4000-8000-000000000004",
  email: "e2e14.talent@kigantoglobal.test",
  role: "talent",
  department: "talent",
  name: "E2E Talent Fixture",
  display: "E2E Talent",
};

const TITLE = "E2E14 write the March caption set";
/** Recurring work of this file; every name starts so. */
const RECURRING = "E2E14 weekly tracking check";
/** Its client: the lead of the fixtures and the lead of the department have it. */
const CLIENT = {
  id: "e2e14000-0000-4000-8000-0000000000b1",
  name: "E2E14 client",
};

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
     from public.departments d where d.code = :'department'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      department: who.department ?? "social_media",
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
     values ('e2e14-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e14-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e14-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');`,
    { person: who.person, email: who.email },
  );
}

/** What this file leaves in business tables: the fixtures' tasks, their history and reviews. */
function removeTaskData() {
  localSql(
    `create temp table e2e14_tasks as
       select id from public.tasks
       where assigned_by in (:'lead', :'worker') or assignee_id in (:'lead', :'worker');
     delete from public.reviews where record_type = 'task' and record_id in (select id from e2e14_tasks);
     delete from public.task_events where task_id in (select id from e2e14_tasks);
     delete from public.tasks where id in (select id from e2e14_tasks);
     delete from public.notifications where recipient_id in (:'lead', :'worker') or actor_id in (:'lead', :'worker');
     create temp table e2e14_templates as select id from public.task_templates where name like 'E2E14%';
     delete from public.task_events where task_id in (
       select id from public.tasks where template_id in (select id from e2e14_templates));
     delete from public.tasks where template_id in (select id from e2e14_templates);
     delete from public.task_templates where id in (select id from e2e14_templates);
     delete from public.brand_members where brand_id = :'client'::uuid;
     delete from public.brands where id = :'client'::uuid;`,
    { lead: LEAD.person, worker: WORKER.person, client: CLIENT.id },
  );
}

/**
 * Runs SQL as the signed-in person (role authenticated, their JWT subject),
 * the way PostgREST does, so RLS and the guards apply. Returns the error
 * text, or "" when the statement went through.
 */
function asPerson(
  who: Person,
  sql: string,
  vars: Record<string, string> = {},
): string {
  try {
    localSql(
      `begin;
       set local role authenticated;
       select set_config('request.jwt.claims',
                         json_build_object('sub', :'user', 'role', 'authenticated')::text, true);
       ${sql};
       commit;`,
      { ...vars, user: authUser(who) },
    );
    return "";
  } catch (error) {
    const stderr = (error as { stderr?: string }).stderr ?? String(error);
    return stderr;
  }
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Ftasks");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  await page.goto("/tasks");
  await expect(
    page.getByRole("heading", { level: 1, name: "Tasks" }),
  ).toBeVisible();
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

async function move(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
}

async function expectStatus(page: Page, label: string) {
  await expect(
    page.locator("[data-task-status]").filter({ visible: true }),
  ).toHaveText(label);
}

test.describe("F8 tasks", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeTaskData();
    for (const who of [LEAD, WORKER]) unlink(who);
    addFixture(LEAD);
    addFixture(WORKER);
  });
  test.afterAll(() => {
    removeTaskData();
    for (const who of [WORKER, LEAD, RECRUITER, HR]) unlink(who);
  });

  test("assign, acknowledge, submit, changes requested, approve; first_pass; the assignee cannot move due_at", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const lead = await newPage(browser);
    const worker = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(worker, request, WORKER);

    // 0. Above the list: the common fields, and the new task is open in the list (P:1442, P:1235).
    await lead.getByRole("link", { name: "New task" }).click();
    const card = lead.getByRole("region", { name: "New task" });
    await card.getByLabel("Title (required)").fill(`${TITLE} (own)`);
    await expect(card.getByLabel("Expected outcome")).toBeHidden();
    await card.getByRole("button", { name: "More fields" }).click();
    await card.getByLabel("Expected outcome").fill("The list of posts.");
    await expectNoAxeViolations(lead, "/tasks?new=1");
    await card.getByRole("button", { name: "Create task" }).click();
    await expect(lead).toHaveURL(/\/tasks\?view=mine&open=KG-\d+$/);
    const opened = lead.locator("[data-task-opened]").filter({ visible: true });
    await expect(opened).toContainText("The list of posts.");
    await expect(opened).toContainText("Filed and assigned");
    await opened.getByRole("button", { name: "Start work" }).click();
    await expect(opened).toContainText("Status: Assigned to In progress");
    await expectNoAxeViolations(lead, "/tasks with an open row");
    // The search finds it by its title, and a word that is nowhere finds nothing.
    const search = lead.getByRole("searchbox", {
      name: "Search task, brand or person",
    });
    await search.fill("caption set (own)");
    await expect(lead).toHaveURL(/q=caption/);
    await expect(
      lead.getByRole("link", { name: `${TITLE} (own)` }),
    ).toBeVisible();
    await search.fill("E2E14 no such thing");
    await expect(lead.getByText("No tasks match these filters")).toBeVisible();

    // 1. The Team Lead assigns a task (docs/02 F8); the database gives the key.
    await lead.goto("/tasks/new");
    await expect(
      lead.getByRole("heading", { level: 1, name: "New task" }),
    ).toBeVisible();
    await expectNoAxeViolations(lead, "/tasks/new");
    await lead.getByLabel("Title (required)").fill(TITLE);
    await lead
      .getByLabel("Expected outcome")
      .fill("Twelve captions, approved tone, in the brand sheet.");
    await expect(lead.getByLabel("Department (required)")).toHaveValue(
      /[0-9a-f-]{36}/,
    );
    await lead
      .getByLabel("Assignee (required)")
      .selectOption({ label: WORKER.display });
    await lead.getByLabel("Priority (required)").selectOption("high");
    // The seeded lead of the department has no login, so the reviewer is named.
    await lead
      .getByLabel("Reviewer", { exact: true })
      .selectOption({ label: LEAD.display });
    // Without a connection the form stays as it is (P5, S-1).
    const create = lead.getByRole("button", { name: "Create task" });
    const refusal = lead
      .getByRole("alert")
      .filter({ hasText: "Nothing you typed is lost." });
    await lead.context().setOffline(true);
    await create.click();
    await expect(refusal).toBeVisible();
    await expect(lead.getByLabel("Title (required)")).toHaveValue(TITLE);
    await expect(lead.getByLabel("Priority (required)")).toHaveValue("high");
    await lead.context().setOffline(false);
    await expect(lead.locator("[data-connection]")).toBeEmpty();
    // The save arrives and only its answer is lost: pressing again opens that
    // task and makes no second one.
    const isForm = (url: URL) => url.pathname === "/tasks/new";
    let dropped = 0;
    await lead.route(isForm, async (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      await route.fetch({ maxRedirects: 0 });
      dropped += 1;
      await route.abort("connectionreset");
    });
    await create.click();
    await expect.poll(() => dropped).toBe(1);
    await expect(create).toBeEnabled();
    await expect(refusal).toBeVisible();
    await lead.unroute(isForm);
    await create.click();
    await expect(lead).toHaveURL(/\/tasks\/KG-\d+$/);
    expect(
      localSql(
        `select count(*) from public.tasks where title = :'title' and assigned_by = :'lead';`,
        { title: TITLE, lead: LEAD.person },
      ),
    ).toBe("1");
    const key = decodeURIComponent(
      new URL(lead.url()).pathname.split("/").pop() ?? "",
    );
    await expect(lead.getByRole("heading", { level: 1 })).toContainText(TITLE);
    await expectStatus(lead, "Assigned");
    await expect(
      lead.getByRole("button", { name: `Remarks on ${key} · ${TITLE}` }),
    ).toBeVisible();
    const taskId = localSql(`select id from public.tasks where key = :'key';`, {
      key,
    });
    expect(taskId).toMatch(UUID);
    expect(
      localSql(
        `select assigned_by || ' ' || assignee_id || ' ' || status from public.tasks where id = :'id';`,
        {
          id: taskId,
        },
      ),
    ).toBe(`${LEAD.person} ${WORKER.person} assigned`);

    // The Team Lead moves the due time and the priority; the history says so.
    await lead.getByText("Edit the task", { exact: true }).click();
    const edit = lead.getByRole("form", { name: "Edit the task" });
    await expect(edit.getByLabel("Assignee", { exact: true })).toHaveValue(
      WORKER.person,
    );
    const later = localSql(`select (current_date + 9)::text || 'T17:45';`);
    await edit.getByLabel("Due (IST)", { exact: true }).fill(later);
    await edit
      .getByLabel("Priority", { exact: true })
      .selectOption({ label: "Normal" });
    await expectNoAxeViolations(lead, "/tasks/[key] edit");
    await edit.getByRole("button", { name: "Save the task" }).click();
    await expect(edit.getByRole("status")).toHaveText("Saved.");
    expect(
      localSql(
        `select to_char(t.due_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI') || ' ' || t.priority || ' '
                || (select string_agg(kind, ',' order by kind) from public.task_events e where e.task_id = t.id)
         from public.tasks t where t.id = :'id';`,
        { id: taskId },
      ),
    ).toBe(`${later} normal due_at,priority`);

    // 2. The assignee's bell says so (docs/03 §6), and they find it in My tasks and work it through to submitted.
    await worker.goto("/tasks");
    await expect(
      worker.locator("[data-notification-bell][data-live]"),
    ).toHaveCount(1, { timeout: 15_000 });
    await worker.locator("[data-notification-bell]").click();
    const bell = worker.locator("[data-bell-window]");
    await bell
      .getByRole("button", {
        name: new RegExp(`${LEAD.display} gave you a task: ${key} · ${TITLE}`),
      })
      .first()
      .click();
    await bell.getByRole("link", { name: "Go to", exact: true }).click();
    await expect(worker).toHaveURL(new RegExp(`/tasks/${key}$`));
    await worker.goto("/tasks");
    const row = worker.locator(`tr[data-task-key="${key}"]`);
    await expect(row).toContainText(TITLE);
    await expectNoAxeViolations(worker, "/tasks");
    await row.getByRole("link", { name: key }).click();
    await expect(worker).toHaveURL(new RegExp(`/tasks/${key}$`));
    await expect(
      worker.getByText("Edit the task", { exact: true }),
    ).toHaveCount(0);
    await move(worker, "Acknowledge");
    await expectStatus(worker, "Acknowledged");
    await move(worker, "Start work");
    await expectStatus(worker, "In progress");
    // The assignee is never offered the decision.
    await expect(worker.getByRole("button", { name: "Approve" })).toHaveCount(
      0,
    );
    await move(worker, "Submit for review");
    const submit = worker.getByRole("form", { name: "Submit for review" });
    await submit
      .getByLabel("Evidence link (optional)")
      .fill("https://example.com/e2e14/captions-v1");
    await submit.getByRole("button", { name: "Submit for review" }).click();
    await expectStatus(worker, "Submitted");
    await expectNoAxeViolations(worker, "/tasks/[key] submitted");

    // 3. The assignee cannot move due_at (docs/04 §4), whatever path it takes.
    const dueBefore = localSql(
      `select due_at from public.tasks where id = :'id';`,
      { id: taskId },
    );
    const refused = asPerson(
      WORKER,
      `update public.tasks set due_at = due_at + interval '3 days' where id = :'id'`,
      { id: taskId },
    );
    expect(refused).toMatch(
      /does not move the due date|row-level security|permission/,
    );
    expect(
      localSql(`select due_at from public.tasks where id = :'id';`, {
        id: taskId,
      }),
    ).toBe(dueBefore);

    // 4. The Team Lead asks for changes: a note is required.
    await lead.goto("/tasks?view=review");
    await expect(lead.locator(`tr[data-task-key="${key}"]`)).toBeVisible();
    await lead.goto(`/tasks/${key}`);
    await expectStatus(lead, "Submitted");
    await move(lead, "Request changes");
    const changes = lead.getByRole("form", { name: "What should change?" });
    await changes.getByRole("button", { name: "Request changes" }).click();
    // The browser refuses the empty required note; nothing moved.
    await expectStatus(lead, "Submitted");
    await changes
      .getByLabel("Note for the assignee (required)")
      .fill("Shorten captions 4 and 9.");
    await changes.getByRole("button", { name: "Request changes" }).click();
    await expectStatus(lead, "Changes requested");
    await expect(lead.getByText("Round 1")).toBeVisible();
    await expect(
      lead.getByText("Shorten captions 4 and 9.").first(),
    ).toBeVisible();

    // 5. The assignee reworks and submits again.
    await worker.reload();
    await expectStatus(worker, "Changes requested");
    await move(worker, "Start the changes");
    await expectStatus(worker, "In progress");
    await move(worker, "Submit for review");
    await worker
      .getByRole("form", { name: "Submit for review" })
      .getByRole("button", { name: "Submit for review" })
      .click();
    await expectStatus(worker, "Submitted");

    // 6. The Team Lead approves with a score.
    await lead.reload();
    await move(lead, "Approve");
    const approve = lead.getByRole("form", { name: "Approve this task" });
    await approve.getByLabel("Quality score (optional)").selectOption("4");
    await approve.getByRole("button", { name: "Approve" }).click();
    await expectStatus(lead, "Approved");
    await expect(lead.getByText("No, changes were requested")).toBeVisible();
    await expectNoAxeViolations(lead, "/tasks/[key] approved");

    // first_pass is false (changes were requested first), set by the database.
    expect(
      localSql(
        `select first_pass || ' ' || (approved_at is not null) || ' ' || (reviewed_at < approved_at)
           || ' ' || (acknowledged_at is not null) || ' ' || (started_at is not null)
         from public.tasks where id = :'id';`,
        { id: taskId },
      ),
    ).toBe("false true true true true");
    expect(
      localSql(
        `select string_agg(round || ':' || decision || ':' || coalesce(score::text, '-'), ',' order by round)
         from public.reviews where record_type = 'task' and record_id = :'id';`,
        { id: taskId },
      ),
    ).toBe("1:changes_requested:-,2:approved:4");
    expect(
      localSql(
        `select string_agg(to_value, ',' order by at) from public.task_events
         where task_id = :'id' and kind = 'status';`,
        { id: taskId },
      ),
    ).toBe(
      "acknowledged,in_progress,submitted,changes_requested,in_progress,submitted,approved",
    );

    // Each step told the one who had to act next, and nobody about their own (docs/03 §6).
    expect(
      localSql(
        `select string_agg(case n.recipient_id when :'lead'::uuid then 'lead' else 'worker' end || ' ' || n.kind, ', ' order by n.created_at)
         from public.notifications n where n.record_type = 'task' and n.record_id = :'id';`,
        { id: taskId, lead: LEAD.person },
      ),
    ).toBe(
      "worker task_assigned, lead task_submitted, worker task_returned, lead task_submitted, worker task_approved",
    );

    // 7. A task approved at its first review gets first_pass true (same rules, through task_move).
    const second = localSql(
      `insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, priority, effort, due_at, status)
       select '', 'E2E14 second task', d.id, d.unit_id, :'lead', :'worker', 'normal', 's',
              now() + interval '2 days', 'assigned'
       from public.departments d where d.code = 'social_media'
       returning id;`,
      { lead: LEAD.person, worker: WORKER.person },
    );
    expect(second).toMatch(UUID);
    for (const to of ["in_progress", "submitted"]) {
      expect(
        asPerson(WORKER, `select * from public.task_move(:'id', :'to')`, {
          id: second,
          to,
        }),
      ).toBe("");
    }
    expect(
      asPerson(
        LEAD,
        `select * from public.task_move(:'id', 'approved', null, null, 5)`,
        { id: second },
      ),
    ).toBe("");
    expect(
      localSql(`select first_pass from public.tasks where id = :'id';`, {
        id: second,
      }),
    ).toBe("t");

    // 8. A recurring task that came to the lead of the department is handed on before anybody starts it.
    const recurring = localSql(
      `insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status, source)
       select '', 'E2E14 recurring task', d.id, d.unit_id, :'lead', :'lead', now() + interval '2 days', 'assigned', 'recurring'
       from public.departments d where d.code = 'social_media'
       returning key;`,
      { lead: LEAD.person },
    );
    await lead.goto(`/tasks/${recurring}`);
    await lead
      .getByText("Hand the task to somebody else", { exact: true })
      .click();
    const hand = lead.getByRole("form", { name: "Hand on the task" });
    await hand
      .getByLabel("Assignee", { exact: true })
      .selectOption({ label: WORKER.display });
    await hand.getByRole("button", { name: "Hand it on" }).click();
    await expect
      .poll(() =>
        localSql(`select assignee_id from public.tasks where key = :'key';`, {
          key: recurring,
        }),
      )
      .toBe(WORKER.person);

    await lead.context().close();
    await worker.context().close();
  });

  // Who checks the regular work (Q-48, docs/04 §3 note 26).
  test("HR checks a task of Talent, in time, and cannot change anything else on it", async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    for (const who of [LEAD, HR, RECRUITER]) {
      unlink(who);
      addFixture(who);
    }
    const add = (title: string, assignee: Person) =>
      localSql(
        `insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status, submitted_at)
         select '', :'title', p.department_id, p.unit_id, :'lead', p.id, now() + interval '2 days', 'submitted', now()
         from public.people p where p.id = :'assignee'
         returning key;`,
        { title, lead: LEAD.person, assignee: assignee.person },
      ).split("\n")[0];
    const key = add("E2E14 bring the open positions up to date", RECRUITER);
    // Somebody else's work, of a department HR does not check.
    addFixture(WORKER);
    const other = add("E2E14 not for HR", WORKER);

    const hr = await newPage(browser);
    await signInAndLink(hr, request, HR);
    await hr.goto("/tasks?view=team&show=review");
    const row = hr.locator(`tr[data-task-key="${key}"]`);
    await expect(row).toBeVisible();
    await expect(
      row.getByText(/^Counts as closed in time only if it is approved by/),
    ).toBeVisible();
    await expect(hr.locator(`tr[data-task-key="${other}"]`)).toHaveCount(0);
    await expect(hr.getByRole("link", { name: "New task" })).toHaveCount(0);
    expect(
      asPerson(
        HR,
        `update public.tasks set title = 'E2E14 changed' where key = :'key'`,
        { key },
      ),
    ).toMatch(/changes nothing else on it/);

    await hr.goto(`/tasks/${key}`);
    await expect(hr.getByRole("button", { name: "Cancel task" })).toHaveCount(
      0,
    );
    await move(hr, "Approve");
    await hr
      .getByRole("form", { name: "Approve this task" })
      .getByRole("button", { name: "Approve" })
      .click();
    await expectStatus(hr, "Approved");
    await hr.context().close();
  });

  // Recurring work (docs/02 F8, /tasks?tab=templates). The dates on the page
  // are the web's own; the last part compares them with the job itself.
  test("a Team Lead sets up recurring work; the job makes the dates the page showed; an employee only reads", async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const HERE = "/tasks?tab=templates";
    for (const who of [LEAD, WORKER]) unlink(who);
    addFixture(LEAD);
    addFixture(WORKER);
    localSql(
      `insert into public.brands (id, slug, name, kind, status, account_manager_id)
       select :'client', 'e2e14-client', :'name', 'client', 'active', p.id
       from public.people p where p.role = 'account_manager' order by p.id limit 1;
       insert into public.brand_members (brand_id, person_id, role_on_brand)
       select :'client', x.id, 'team_lead' from (
         select :'lead'::uuid as id
         union select d.lead_person_id from public.departments d where d.code = 'social_media') x;`,
      { client: CLIENT.id, name: CLIENT.name, lead: LEAD.person },
    );
    const lead = await newPage(browser);
    await signInAndLink(lead, request, LEAD);

    // 1. Added in plain words. Nothing is sent while a day is missing.
    await lead.goto(`${HERE}&open=new`);
    const form = lead.getByRole("form", { name: "Add recurring work" });
    await form.getByLabel("Name (required)").fill(RECURRING);
    await form
      .getByLabel("Department (required)")
      .selectOption({ label: "Social media" });
    await form.getByLabel("How often (required)").selectOption("week");
    await form.getByLabel("Task 1 (required)").fill("E2E14 check the tracking");
    await form.getByRole("button", { name: "Add recurring work" }).click();
    await expect(form.getByText("Choose at least one day.")).toBeVisible();
    await expect(form.getByLabel("Name (required)")).toHaveValue(RECURRING);
    await form.getByRole("checkbox", { name: "Tuesday" }).check();
    // With its client and instructions. The database refuses a time at night.
    await form
      .getByLabel("Brand (optional)")
      .selectOption({ label: CLIENT.name });
    await form
      .getByLabel("Instructions (optional)")
      .fill("E2E14 open the sheet");
    await form.getByLabel("Due time (optional)").fill("23:00");
    await form.getByRole("button", { name: "Add recurring work" }).click();
    await expect(
      form.getByText(/^Choose a time in the working day/),
    ).toBeVisible();
    await expect(form.getByLabel("Instructions (optional)")).toHaveValue(
      "E2E14 open the sheet",
    );
    await form.getByLabel("Due time (optional)").fill("15:00");
    await form.getByRole("button", { name: "Add recurring work" }).click();
    await expect(lead.getByText(/^Added[.]/)).toBeVisible();
    const id = localSql(
      `select id from public.task_templates where name = :'name';`,
      { name: RECURRING },
    );
    expect(id).toMatch(UUID);
    expect(
      localSql(
        `select recurrence || ' ' || active || ' ' || (created_by = :'lead') from public.task_templates where id = :'id';`,
        { id, lead: LEAD.person },
      ),
    ).toBe("FREQ=WEEKLY;BYDAY=TU true true");
    expect(
      localSql(
        `select (brand_id = :'client') || ' ' || due_time || ' ' || instructions from public.task_templates where id = :'id';`,
        { id, client: CLIENT.id },
      ),
    ).toBe("true 15:00:00 E2E14 open the sheet");

    // 2. Changed over a newer row: refused, and what was typed stays.
    await lead.getByRole("link", { name: `Change ${RECURRING}` }).click();
    const change = lead.getByRole("form", { name: "Change recurring work" });
    await change.getByLabel("How often (required)").selectOption("day");
    localSql(
      `update public.task_templates set items = items || '[{"title": "E2E14 second"}]' where id = :'id';`,
      { id },
    );
    await change.getByRole("button", { name: "Save changes" }).click();
    await expect(change.getByText(/^Nothing was changed[.]/)).toBeVisible();
    await expect(change.getByLabel("How often (required)")).toHaveValue("day");
    await change.getByRole("button", { name: "Load the new values" }).click();
    await expect(change.getByLabel("Task 2 (required)")).toHaveValue(
      "E2E14 second",
    );
    await change.getByLabel("How often (required)").selectOption("day");
    await change.getByRole("button", { name: "Save changes" }).click();
    await expect(change.getByText("Saved.")).toBeVisible();

    // 3. The job makes tasks on exactly the dates the page shows. It is held to
    //    this template, for a lead that is the one of the department, and undone.
    await lead.goto(HERE);
    const card = lead.locator(`[data-template="${id}"]`);
    const shown = await card
      .locator("[data-next-dates]")
      .getAttribute("data-next-dates");
    const made = localSql(
      `begin;
       update public.task_templates set active = false where id <> :'id';
       select tasks.create_recurring((now() at time zone 'Asia/Kolkata')::date + 1) > 0;
       select string_agg(day, ' ' order by day) from (
         select distinct to_char(t.due_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day
         from public.tasks t where t.template_id = :'id' order by 1 limit 3) d;
       select string_agg(distinct (t.brand_id = :'client') || ' ' || t.description || ' '
                                  || to_char(t.due_at at time zone 'Asia/Kolkata', 'HH24:MI'), ', ')
       from public.tasks t where t.template_id = :'id';
       rollback;`,
      { id, client: CLIENT.id },
    );
    // Every working day, due the same day: the due days are the dates. Each has the client, the instructions and the time.
    expect(made).toBe(`t\n${shown}\ntrue E2E14 open the sheet 15:00`);
    expect(shown?.split(" ")).toHaveLength(3);

    // A paused client stops it, and the page says so until the client goes on.
    const client = (status: string) =>
      localSql(
        `update public.brands set status = :'status'::public.brand_status where id = :'client';`,
        { status, client: CLIENT.id },
      );
    client("paused");
    await lead.reload();
    await expect(
      card.getByText(/^Nothing is created: the client is paused/),
    ).toBeVisible();
    client("active");
    await lead.reload();
    await expect(card.getByText(/next dates/)).toBeVisible();

    // 4. Off and on again.
    const active = () =>
      localSql(`select active from public.task_templates where id = :'id';`, {
        id,
      });
    await card.getByRole("button", { name: `Switch off ${RECURRING}` }).click();
    await expect(card.getByText(/^Switched off/)).toBeVisible();
    expect(active()).toBe("f");
    await card.getByRole("button", { name: `Switch on ${RECURRING}` }).click();
    await expect(card.getByText(/next dates/)).toBeVisible();
    expect(active()).toBe("t");

    // 5. Given to one person instead of the lead: the page says who gets it and who checks it, and the job does the same.
    await lead.getByRole("link", { name: `Change ${RECURRING}` }).click();
    await change
      .getByLabel("Who gets the tasks (required)")
      .selectOption("person");
    await change
      .getByLabel("Person (required)")
      .selectOption({ label: `${WORKER.display} (Employee)` });
    // The client is the department's; the worker does not have it, so the task is internal.
    await change.getByLabel("Brand (optional)").selectOption("");
    // For every Account Manager: not a Team Lead's choice.
    await expect(
      change
        .getByLabel("Who gets the tasks (required)")
        .locator('option[value="brand_managers"]'),
    ).toHaveCount(0);
    await change.getByRole("button", { name: "Save changes" }).click();
    await expect(change.getByText("Saved.")).toBeVisible();
    await lead.goto(HERE);
    await expect(
      card.getByText(`Goes to ${WORKER.display}. ${LEAD.display} checks it.`, {
        exact: true,
      }),
    ).toBeVisible();
    expect(
      localSql(
        `begin;
         update public.task_templates set active = false where id <> :'id';
         select tasks.create_recurring((now() at time zone 'Asia/Kolkata')::date + 1) > 0;
         select string_agg(distinct (t.assignee_id = :'worker') || ' ' || (t.reviewer_id = :'lead'), ', ')
         from public.tasks t where t.template_id = :'id';
         rollback;`,
        { id, worker: WORKER.person, lead: LEAD.person },
      ),
    ).toBe("t\ntrue true");

    // 6. An employee of the department reads it, and the database refuses a change.
    const worker = await newPage(browser);
    await signInAndLink(worker, request, WORKER);
    await worker.goto(`${HERE}&open=${id}`);
    await expect(
      worker.locator(`[data-template="${id}"]`).getByText("E2E14 second"),
    ).toBeVisible();
    await expect(worker.getByRole("main").getByRole("form")).toHaveCount(0);
    await expect(
      worker.getByRole("link", { name: "Add recurring work" }),
    ).toHaveCount(0);
    asPerson(
      WORKER,
      `update public.task_templates set active = false where id = :'id'`,
      { id },
    );
    expect(active()).toBe("t");

    await lead.context().close();
    await worker.context().close();
  });
});
