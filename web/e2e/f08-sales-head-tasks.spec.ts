import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// F8, Q-50: the Head of Sales gives a task to somebody of another team, changes
// and cancels it, and sees no other task of that person; and answers a handoff
// to Sales Operations. Settings and the way
// of signing in as f08-tasks.spec.ts. Label e2e81: two people of this file, so
// that the seeded ones are left alone.

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? "";
const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";

requireLocalSupabaseUrl(SUPABASE_URL);

const ready =
  isLocalSupabaseUrl(SUPABASE_URL) &&
  PUBLISHABLE_KEY !== "" &&
  TEST_PASSWORD.length >= 12 &&
  process.env.KIGANTO_TEST_SIGN_IN === "on" &&
  isLocalDatabase(DATABASE_URL);

const HEAD = {
  person: "e2e81000-0000-4000-8000-000000000001",
  email: "e2e81.head@kigantoglobal.test",
  role: "sales_head",
  department: "sales",
  display: "E2E81 Head",
};
const WORKER = {
  person: "e2e81000-0000-4000-8000-000000000002",
  email: "e2e81.worker@kigantoglobal.test",
  role: "employee",
  department: "seo",
  display: "E2E81 Worker",
};
type Person = typeof HEAD;
const TITLE = "E2E81 list the pages the client asked about";
const OTHER = "E2E81 a task somebody else gave";

function addPerson(who: Person) {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select :'person', :'email', :'display' || ' Fixture', :'display', :'role'::public.app_role, d.unit_id, d.id, 'active'
     from public.departments d where d.code = :'department'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    who,
  );
}

/** The audit log names them, so they may have to stay: without a sign-in, and as people who left. */
function removePerson(who: Person) {
  localSql(
    `update public.people set auth_user_id = null, first_sign_in_at = null, employment_status = 'exited' where id = :'person';
     delete from auth.identities where provider_id like 'e2e81-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');`,
    { person: who.person, email: who.email },
  );
}

function removeTasks() {
  localSql(
    `create temp table e2e81_tasks as select id from public.tasks where assignee_id in (:'head', :'worker') or assigned_by = :'head';
     delete from public.handoffs where requested_by in (:'head', :'worker');
     delete from public.task_events where task_id in (select id from e2e81_tasks);
     delete from public.tasks where id in (select id from e2e81_tasks);
     delete from public.notifications where recipient_id in (:'head', :'worker') or actor_id in (:'head', :'worker');`,
    { head: HEAD.person, worker: WORKER.person },
  );
}

async function signIn(page: Page, request: APIRequestContext, who: Person) {
  const response = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: who.email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  if (!response.ok())
    expect(
      ((await response.json()) as { error_code?: string }).error_code,
    ).toBe("user_already_exists");
  await page.goto("/login/test?next=%2Ftasks");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  // Stands in for a first Google sign-in.
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     select 'e2e81-' || u.id, u.id,
            jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e81-' || u.id, 'email', :'email', 'email_verified', true),
            'google', now(), now(), now()
     from auth.users u where lower(u.email) = :'email';`,
    { email: who.email },
  );
}

test.describe("F8: the Head of Sales gives tasks (Q-50)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeTasks();
    for (const who of [HEAD, WORKER]) {
      removePerson(who);
      addPerson(who);
    }
    localSql(
      `insert into public.tasks (key, title, department_id, unit_id, assigned_by, assignee_id, due_at, status)
       select '', :'title', p.department_id, p.unit_id, p.id, p.id, now() + interval '2 days', 'assigned'
       from public.people p where p.id = :'worker';`,
      { title: OTHER, worker: WORKER.person },
    );
  });
  test.afterAll(() => {
    removeTasks();
    for (const who of [HEAD, WORKER]) removePerson(who);
  });

  test("to another team, with its department; changes and cancels it, and sees no other task of that person", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, request, HEAD);

    await page.goto("/tasks/new");
    await page.getByLabel("Title (required)").fill(TITLE);
    const assignee = page.getByLabel("Assignee (required)");
    await page.getByLabel("Find by name or department").fill("e2e81 w");
    await expect(page.getByText("1 person in the list below.")).toBeVisible();
    await assignee.selectOption({ label: WORKER.display });
    await expect(
      page.getByLabel("Department (required)").locator("option:checked"),
    ).toHaveText("SEO");
    await expectNoAxeViolations(page, "/tasks/new for the Head of Sales");
    await page.getByRole("button", { name: "Create task" }).click();
    await expect(page).toHaveURL(/\/tasks\/KG-\d+$/);
    await expect(
      page.getByRole("heading", { level: 1 }).filter({ visible: true }),
    ).toContainText(TITLE);

    // Theirs to change and to cancel; the work and the decision are not.
    await page.getByText("Edit the task", { exact: true }).click();
    const edit = page.getByRole("form", { name: "Edit the task" });
    await edit
      .getByLabel("Priority", { exact: true })
      .selectOption({ label: "High" });
    await edit.getByRole("button", { name: "Save the task" }).click();
    await expect(edit.getByText("Saved.")).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Change the status" })
        .getByRole("button"),
    ).toHaveText(["Cancel task"]);

    await page.goto("/tasks?view=team");
    await expect(page.getByRole("link", { name: "New task" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Recurring work" }),
    ).toHaveCount(0);
    await expect(page.getByText(TITLE)).not.toHaveCount(0);
    await expect(page.getByText(OTHER)).toHaveCount(0);

    const key = localSql(
      `select key from public.tasks where title = :'title';`,
      {
        title: TITLE,
      },
    );
    await page.goto(`/tasks/${key}`);
    await page.getByRole("button", { name: "Cancel task" }).click();
    const why = page.getByRole("form", { name: "Why is it cancelled?" });
    await why.getByLabel("Reason for cancelling (required)").fill("E2E81 done");
    await why.getByRole("button", { name: "Cancel task" }).click();
    await expect(
      page.locator("[data-task-status]").filter({ visible: true }),
    ).toHaveText("Cancelled");
    expect(
      localSql(
        `select t.status || ' ' || t.priority || ' ' || d.code from public.tasks t
         join public.departments d on d.id = t.department_id where t.title = :'title';`,
        { title: TITLE },
      ),
    ).toBe("cancelled high seo");
  });

  test("answers a handoff to Sales Operations, with the task for one of their people", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    removePerson(HEAD);
    addPerson(HEAD);
    const id = localSql(
      `insert into public.handoffs (from_department_id, to_department_id, requested_by, due_on, status)
       select p.department_id, d.id, p.id, current_date + 5, 'requested'
       from public.people p, public.departments d where p.id = :'worker' and d.code = 'sales_ops'
       returning id;`,
      { worker: WORKER.person },
    ).split("\n")[0];
    await signIn(page, request, HEAD);

    await page.goto("/handoffs?side=incoming");
    await expect(page.locator(`a[href="/handoffs/${id}"]`)).not.toHaveCount(0);
    await page.goto(`/handoffs/${id}`);
    const form = page.getByRole("form", { name: "Move the handoff" });
    const who = form.getByLabel("Who does it");
    // Only the people of the two departments.
    await expect(
      who.locator("option", { hasText: WORKER.display }),
    ).toHaveCount(0);
    await who.selectOption({ label: HEAD.display });
    await form.getByLabel("Task title").fill("E2E81 check the lead list");
    await expectNoAxeViolations(page, "/handoffs/[id] for the Head of Sales");
    await form.getByRole("button", { name: "Accept" }).click();
    await expect
      .poll(() =>
        localSql(
          `select h.status || ' ' || d.code || ' ' || (h.accepted_by = :'head') || ' ' || (t.assignee_id = :'head')
           from public.handoffs h join public.tasks t on t.id = h.task_id
           join public.departments d on d.id = t.department_id where h.id = :'id';`,
          { id, head: HEAD.person },
        ),
      )
      .toBe("accepted sales_ops true true");
    await expect(page.getByRole("button", { name: "Mark done" })).toBeVisible();
  });
});
