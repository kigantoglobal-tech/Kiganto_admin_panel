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

// QA for P1-T14 (independent of f08-tasks.spec.ts): the /tasks and /projects
// pages as a Team Lead and as the Portal Admin, against local Supabase.
//   - Portal Admin: the no-access panel on /tasks, /tasks/new, /tasks/[key],
//     /projects and /projects/[code];
//   - Team Lead: my tasks (empty state), team tasks (table and board), the
//     review queue, a task that is not found, the projects list (rupees with
//     Indian grouping) and a project's page; keyboard reach of the view links;
//     axe on each; screenshots in orchestration/reports/P1-T14/.
// Settings as f08-tasks.spec.ts (names only). Fixture ids start e2ea1400-.
// Cleanup (afterAll, local database only): the fixtures' tasks and project,
// the test accounts and links; people with audit rows stay, unlinked.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const TEST_SIGN_IN_ON = process.env.KIGANTO_TEST_SIGN_IN === "on";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHOTS = "../orchestration/reports/P1-T14";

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
  role: "team_lead" | "portal_admin";
  name: string;
  display: string;
}

const LEAD: Person = {
  person: "e2ea1400-0000-4000-8000-000000000001",
  email: "qa14.lead@kigantoglobal.test",
  role: "team_lead",
  name: "QA14 Lead Fixture",
  display: "QA14 Lead",
};
const ADMIN: Person = {
  person: "e2ea1400-0000-4000-8000-000000000002",
  email: "qa14.admin@kigantoglobal.test",
  role: "portal_admin",
  name: "QA14 Admin Fixture",
  display: "QA14 Admin",
};
const PROJECT = "QAP14-001";
const JAI = "a0000000-0000-4000-8000-000000000010";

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

function addFixtures() {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select :'lead', :'lead_email', 'QA14 Lead Fixture', 'QA14 Lead', 'team_lead', d.unit_id, d.id, 'active'
     from public.departments d where d.code = 'social_media'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;
     insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select :'admin', :'admin_email', 'QA14 Admin Fixture', 'QA14 Admin', 'portal_admin', p.unit_id, null, 'active'
     from public.people p where p.id = 'a0000000-0000-4000-8000-000000000014'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;
     insert into public.projects (id, code, name, kind, owner_id, unit_id, department_id, status, value, description)
     select 'e2ea1400-0000-4000-8000-0000000000a1', :'project', 'QA14 launch campaign', 'campaign', :'lead', d.unit_id, d.id,
            'build', 12500000, 'Fictional QA project.'
     from public.departments d where d.code = 'social_media';
     insert into public.tasks (id, key, title, department_id, unit_id, project_id, assigned_by, assignee_id, due_at, status,
                               blocked_reason, blocked_needed_from, submitted_at)
     select v.id::uuid, v.k, v.t, d.id, d.unit_id, 'e2ea1400-0000-4000-8000-0000000000a1', :'lead', :'jai',
            now() + interval '3 days', v.s::public.task_status, v.br, case when v.br is null then null else :'lead'::uuid end,
            case when v.s = 'submitted' then now() end
     from public.departments d,
          (values ('e2ea1400-0000-4000-8000-0000000000b1', 'QAK-1', 'QA14 submitted caption set', 'submitted', null),
                  ('e2ea1400-0000-4000-8000-0000000000b2', 'QAK-2', 'QA14 blocked landing page brief', 'blocked', 'Waiting for the brand logo'),
                  ('e2ea1400-0000-4000-8000-0000000000b3', 'QAK-3', 'QA14 assigned reel script', 'assigned', null)) v(id, k, t, s, br)
     where d.code = 'social_media';`,
    {
      lead: LEAD.person,
      lead_email: LEAD.email,
      admin: ADMIN.person,
      admin_email: ADMIN.email,
      project: PROJECT,
      jai: JAI,
    },
  );
}

function removeFixtures() {
  localSql(
    `delete from public.task_events where task_id::text like 'e2ea1400-%';
     delete from public.reviews where record_type = 'task' and record_id::text like 'e2ea1400-%';
     delete from public.tasks where id::text like 'e2ea1400-%';
     delete from public.projects where id::text like 'e2ea1400-%';`,
  );
}

function authUser(who: Person): string {
  return localSql(`select id from auth.users where lower(email) = :'email';`, {
    email: who.email,
  });
}

function link(who: Person) {
  const user = authUser(who);
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2eq14-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2eq14-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: who.email },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null where id = :'person';
     delete from auth.identities where provider_id like 'e2eq14-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.notifications where recipient_id = :'person' or actor_id = :'person';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');`,
    { person: who.person, email: who.email },
  );
}

async function signIn(page: Page, request: APIRequestContext, who: Person) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2Ftasks");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

async function shot(page: Page, name: string) {
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.describe("QA P1-T14 pages", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    removeFixtures();
    for (const who of [LEAD, ADMIN]) unlink(who);
    addFixtures();
  });
  test.afterAll(() => {
    removeFixtures();
    for (const who of [LEAD, ADMIN]) unlink(who);
  });

  // P1-T14 round 2b (decision D9 (a)): every role sees the tasks assigned to it, but only the docs/04 §3
  // writers file tasks. The Portal Admin gets My tasks (none of the QA14 fixtures is theirs), no New task,
  // the no-access panel on /tasks/new, "Task not found" on a task it cannot see, and no projects.
  test("Portal Admin: own tasks only, files none, no projects", async ({
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const page = await newPage(browser);
    await signIn(page, request, ADMIN);
    await page.goto("/tasks");
    await expect(
      page.getByRole("heading", { level: 1, name: "Tasks" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /^Open/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("link", { name: "Team tasks" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "New task" })).toHaveCount(0);
    await expect(page.getByText("QA14 submitted caption set")).toHaveCount(0);
    await page.goto("/tasks/QAK-1");
    await expect(
      page.getByRole("heading", { level: 2, name: "Task not found" }),
    ).toBeVisible();
    await expect(page.getByText("QA14 submitted caption set")).toHaveCount(0);
    for (const path of ["/tasks/new", "/projects", `/projects/${PROJECT}`]) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: "You do not have access to this",
        }),
        path,
      ).toBeVisible();
      await expect(page.getByText("QA14 submitted caption set")).toHaveCount(0);
      await expect(page.getByText("QA14 launch campaign")).toHaveCount(0);
    }
    await page.goto("/tasks");
    await expectNoAxeViolations(page, "/tasks as Portal Admin");
    await shot(page, "admin-tasks-own");
    await page.goto(`/projects/${PROJECT}`);
    await shot(page, "admin-project-no-access");
    await page.context().close();
  });

  test("Team Lead: views, board, review queue, not found, projects; keyboard; axe", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const page = await newPage(browser);
    await signIn(page, request, LEAD);

    // My tasks: the lead has none of its own: the empty state, in words.
    await page.goto("/tasks?view=mine");
    await expect(page.getByText("No open tasks for you")).toBeVisible();
    await expectNoAxeViolations(page, "/tasks empty");
    await shot(page, "lead-my-tasks-empty");

    // Keyboard: Tab reaches the view links; Enter follows "Team tasks".
    let reached = false;
    for (let i = 0; i < 60 && !reached; i += 1) {
      await page.keyboard.press("Tab");
      reached = await page.evaluate(
        () => document.activeElement?.textContent?.trim() === "Team tasks",
      );
    }
    expect(reached, "Tab reaches the Team tasks link").toBe(true);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/view=team/);
    const table = page.getByRole("table", { name: "Team tasks" });
    await expect(table).toBeVisible();
    for (const key of ["QAK-1", "QAK-2", "QAK-3"]) {
      await expect(table.locator(`tr[data-task-key="${key}"]`)).toBeVisible();
    }
    await expect(
      page.getByRole("button", {
        name: "Remarks on QAK-2 · QA14 blocked landing page brief",
      }),
    ).toBeVisible();
    await expectNoAxeViolations(page, "/tasks team table");
    await shot(page, "lead-team-table");

    // Board: one region per stage, cards in the right columns.
    await page.getByRole("link", { name: "Show as board" }).click();
    await expect(page).toHaveURL(/layout=board/);
    await expect(
      page
        .getByRole("region", { name: /^Blocked, / })
        .getByText("QAK-2")
        .first(),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: /^In review, / })
        .getByText("QAK-1")
        .first(),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: /^To start, / })
        .getByText("QAK-3")
        .first(),
    ).toBeVisible();
    await expectNoAxeViolations(page, "/tasks team board");
    await shot(page, "lead-team-board");

    // Review queue: only the submitted task.
    await page.goto("/tasks?view=review");
    const queue = page.getByRole("table", { name: "Team tasks: In review" });
    await expect(queue.locator('tr[data-task-key="QAK-1"]')).toBeVisible();
    await expect(queue.locator('tr[data-task-key="QAK-2"]')).toHaveCount(0);
    await expectNoAxeViolations(page, "/tasks review");
    await shot(page, "lead-review-queue");

    // A blocked task's page: the reason and who can unblock it, in words.
    await page.goto("/tasks/QAK-2");
    await expect(page.getByRole("status")).toContainText(
      "Blocked: Waiting for the brand logo. Needed from QA14 Lead.",
    );
    await expect(page.getByText("Not reviewed yet.")).toBeVisible();
    await expectNoAxeViolations(page, "/tasks/QAK-2");
    await shot(page, "lead-task-blocked");

    // Not found: the same panel for missing and hidden.
    await page.goto("/tasks/KG-99999999");
    await expect(
      page.getByRole("heading", { level: 2, name: "Task not found" }),
    ).toBeVisible();
    await shot(page, "lead-task-not-found");

    // New task: every field has a label; the Portal Admin case is above.
    await page.goto("/tasks/new");
    await expect(page.getByLabel("Title (required)")).toBeVisible();
    await expect(page.getByLabel("Assignee (required)")).toBeVisible();
    await expectNoAxeViolations(page, "/tasks/new");
    await shot(page, "lead-new-task");

    // Projects: the list (no value column for a Team Lead, docs/04 §6); the page lists its tasks.
    await page.goto("/projects");
    const projects = page.getByRole("table", { name: "Projects" });
    await expect(projects).toContainText("QA14 launch campaign");
    // P1-T14 round 2b (docs/04 §6): a Team Lead sees the project without its value.
    await expect(
      projects.getByRole("columnheader", { name: "Value" }),
    ).toHaveCount(0);
    await expect(projects).not.toContainText("₹1,25,000");
    await expectNoAxeViolations(page, "/projects");
    await shot(page, "lead-projects");
    await page
      .getByRole("link", { name: new RegExp(PROJECT) })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`/projects/${PROJECT}$`));
    await expect(
      page.getByRole("list", { name: "Project tasks, nearest due first" }),
    ).toContainText("QAK-1");
    await expectNoAxeViolations(page, `/projects/${PROJECT}`);
    await shot(page, "lead-project-detail");
    await page.goto("/projects/QAP14-404");
    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "You do not have access to this project",
      }),
    ).toBeVisible();
    await page.context().close();
  });
});
