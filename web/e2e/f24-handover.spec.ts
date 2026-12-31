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

// P4-T09 (docs/02 F24, docs/04 §7), against local Supabase:
// 1. HR sets a Team Lead's last working day. The page says what is still with them and wants it confirmed.
//    Nobody gets a form for themselves; an employee gets no access to either page.
// 2. The Business Head finds them on Handover, gives everything to the next Team Lead and checks: one task
//    cannot go, because the next one reviews it. Without it the rest moves, with one message, and it is all
//    in the history. The next Team Lead then has the work.
// 3. The Business Head changes a person's role; the page shows who did it. HR marks the first one as left, and
//    their open page asks them to sign in again; then the Business Head takes it back, because HR may not give
//    a Team Lead's post.
// 4. Both pages pass axe and do not scroll sideways at 375 px, also with one very long word.
//
// Settings (names only), as f21-people.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local only),
// NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD, E2E_DATABASE_URL
// (local only), E2E_PSQL (optional).
//
// People: five fixtures made for this file (e2e79000-...), in their own department. Cleanup: the accounts are
// unlinked and deleted, the people marked as left, their tasks cancelled and the department without a lead;
// nothing is deleted from a business table (G-17), so the lines in handovers stay. Fictional data only (G-13).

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
  role: string;
}
const fixture = (n: number, key: string, role: string): Person => ({
  id: `e2e79000-0000-4000-8000-00000000000${n}`,
  email: `e2e79.${key}@kigantoglobal.test`,
  name: `E2E79 ${key}`,
  role,
});
const HEAD = fixture(1, "head", "business_head");
const HR = fixture(2, "hr", "hr");
const LEAVER = fixture(3, "leaver", "team_lead");
const NEXT = fixture(4, "next", "team_lead");
const EMPLOYEE = fixture(5, "employee", "employee");
const PEOPLE = [HEAD, HR, LEAVER, NEXT, EMPLOYEE];
const DESK = { code: "e2e79_desk", name: "E2E79 desk" };

const RUN = Date.now().toString(36);
const LONG_WORD = "E2E79".repeat(24);
const TASK = { key: `E2E79-A-${RUN}`, title: `E2E79 plan ${LONG_WORD}` };
const REVIEWED = { key: `E2E79-B-${RUN}`, title: "E2E79 reviewed by the next" };

/** A day in India, some days from now, YYYY-MM-DD. */
const dayFromNow = (days: number) =>
  new Date(Date.now() + 330 * 60_000 + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

// ---------------------------------------------------------------- database

function makeFixtures() {
  localSql(
    `insert into public.departments (unit_id, code, name)
     select u.id, :'code', :'name' from public.business_units u where u.code = 'agency'
     on conflict (code) do nothing;`,
    DESK,
  );
  const manager: Record<string, string> = {
    [HR.id]: HEAD.id,
    [LEAVER.id]: HEAD.id,
    [NEXT.id]: HEAD.id,
    [EMPLOYEE.id]: LEAVER.id,
  };
  for (const who of PEOPLE)
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                                  manager_id, employment_status)
       select :'id', :'email', :'name', :'name', :'role', d.unit_id, d.id, nullif(:'manager', '')::uuid, 'active'
       from public.departments d where d.code = :'code'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null,
         role = excluded.role, manager_id = excluded.manager_id;`,
      { ...who, manager: manager[who.id] ?? "", code: DESK.code },
    );
  localSql(
    `update public.departments set lead_person_id = :'lead' where code = :'code';`,
    { lead: LEAVER.id, code: DESK.code },
  );
  for (const [task, reviewer] of [
    [TASK, ""],
    [REVIEWED, NEXT.id],
  ] as const)
    localSql(
      `insert into public.tasks (key, title, department_id, assigned_by, assignee_id, reviewer_id, due_at, status)
       select :'key', :'title', d.id, :'by', :'to', nullif(:'reviewer', '')::uuid, now() + interval '5 days', 'assigned'
       from public.departments d where d.code = :'code';`,
      {
        ...task,
        by: HEAD.id,
        to: LEAVER.id,
        reviewer,
        code: DESK.code,
      },
    );
}

function cleanUp() {
  localSql(
    `update public.departments set lead_person_id = null where code = :'code';
     update public.tasks set status = 'cancelled', cancelled_reason = 'E2E79 clean up'
      where key like 'E2E79-%' and status <> 'cancelled';`,
    { code: DESK.code },
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e79-%'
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
     values ('e2e79-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e79-' || :'user',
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

// ---------------------------------------------------------------- browser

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

/** Signs in before the link exists, then links (as a first Google sign-in would). */
async function signInAs(browser: Browser, who: Person): Promise<Page> {
  unlink(who);
  const context = await browser.newContext();
  const page = await context.newPage();
  await ensureTestAccount(context.request, who.email);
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

/** Buttons fade when they are switched on again; axe would measure the fading colour. */
async function settled(page: Page) {
  await page.evaluate(async () => {
    await Promise.all(
      document.getAnimations().map((a) => a.finished.catch(() => null)),
    );
  });
}

async function fitsPhone(page: Page, where: string) {
  await page.setViewportSize({ width: 375, height: 812 });
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      { message: `${where} does not scroll sideways at 375 px` },
    )
    .toBe(true);
  await expectNoAxeViolations(page, `${where} at 375 px`);
  await page.setViewportSize({ width: 1280, height: 800 });
}

test.describe("P4-T09 handover, and people and roles (F24)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "default" });

  test.beforeAll(() => {
    cleanUp();
    makeFixtures();
  });
  test.afterAll(() => {
    for (const who of PEOPLE) unlink(who);
    cleanUp();
    localSql(
      `update public.people set employment_status = 'exited' where id::text like 'e2e79000-%';`,
      {},
    );
  });

  test("a Team Lead leaves: last day, handover with a check, role change, exit and back", async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    // ---- an employee opens neither page
    const employee = await signInAs(browser, EMPLOYEE);
    for (const path of [
      "/handover",
      `/handover?person=${LEAVER.id}`,
      `/admin/people-roles?person=${LEAVER.id}`,
    ]) {
      await employee.goto(path);
      await expect(
        employee.getByRole("heading", {
          name: "You do not have access to this",
        }),
      ).toBeVisible();
      await expect(employee.getByText(TASK.key)).toHaveCount(0);
    }
    await employee.context().close();

    // ---- HR sets the last day
    const hr = await signInAs(browser, HR);
    await hr.goto(`/people/${LEAVER.id}`);
    await hr.getByRole("link", { name: "Role, manager and last day" }).click();
    await expect(
      hr.getByRole("heading", { level: 2, name: LEAVER.name }),
    ).toBeVisible();
    const work = hr.getByRole("region", { name: "Still with them" });
    await expect(work).toContainText("1 department to lead");
    await expect(work).toContainText("2 tasks");
    const leaving = hr.getByRole("region", {
      name: "Leaving",
      exact: true,
    });
    await leaving
      .getByLabel("Last working day", { exact: true })
      .fill(dayFromNow(14));
    await leaving.getByRole("button", { name: "Save the last day" }).click();
    await expect(leaving.getByRole("alert")).toContainText("still has");
    await leaving.getByRole("checkbox", { name: /still with/ }).check();
    await leaving.getByRole("button", { name: "Save the last day" }).click();
    await expect(
      leaving.getByText("Saved. Their access ends after that day."),
    ).toBeVisible();
    await expect(
      hr.getByRole("region", { name: "Who changed what" }),
    ).toContainText(HR.name);
    await hr.reload();
    await expect(leaving.getByText(/Access ends by itself/)).toBeVisible();
    await expectNoAxeViolations(hr, "people and roles");
    await fitsPhone(hr, "people and roles, one person");
    await hr.goto("/admin/people-roles?q=E2E79");
    await expect(
      hr
        .getByRole("table", { name: "People and roles" })
        .getByRole("link", { name: LEAVER.name }),
    ).toBeVisible();
    await fitsPhone(hr, "people and roles");
    await hr.goto(`/admin/people-roles?person=${HR.id}`);
    await expect(hr.getByText(/Nobody changes their own role/)).toBeVisible();
    await expect(
      hr.getByRole("button", { name: "Save role and place" }),
    ).toHaveCount(0);
    // HR is told how many tasks there are, not which.
    await hr.goto(`/handover?person=${LEAVER.id}`);
    await expect(hr.getByRole("region", { name: "Tasks (2)" })).toContainText(
      "You cannot open them",
    );
    await expect(hr.getByText(TASK.key)).toHaveCount(0);

    // ---- the Business Head hands over
    const head = await signInAs(browser, HEAD);
    await head.goto("/handover");
    await head
      .getByRole("table", { name: "Leaving" })
      .getByRole("link", { name: LEAVER.name })
      .click();
    await expect(head.getByRole("region", { name: "Tasks (2)" })).toContainText(
      TASK.key,
    );
    await fitsPhone(head, "handover of one person");
    await head.getByRole("button", { name: "Tick everything" }).click();
    await head
      .getByLabel("Give the ticked ones to")
      .selectOption({ label: `${NEXT.name} (Team Lead)` });
    await head.getByRole("button", { name: /^Set \(/ }).click();
    await head.getByRole("button", { name: "Check", exact: true }).click();
    await expect(
      head.getByRole("heading", { name: "Checked: some of it cannot move" }),
    ).toBeVisible();
    const blocked = head
      .getByRole("listitem")
      .filter({ hasText: REVIEWED.key });
    await expect(blocked).toContainText("reviews this task");
    expect(
      localSql(
        `select count(*) from public.tasks where assignee_id = :'id' and key like 'E2E79-%' and status <> 'cancelled';`,
        {
          id: LEAVER.id,
        },
      ),
    ).toBe("2");
    await blocked.getByRole("button", { name: /^Take back/ }).click();
    await head.getByRole("button", { name: "Check", exact: true }).click();
    await expect(
      head.getByRole("heading", { name: "Checked: all of it can move" }),
    ).toBeVisible();
    await expect(
      head.getByRole("button", { name: "Hand over", exact: true }),
    ).toBeEnabled();
    await settled(head);
    await expectNoAxeViolations(head, "handover, checked");
    await head.getByRole("button", { name: "Hand over", exact: true }).click();
    await expect(
      head.getByRole("heading", { name: "Handed over", exact: true }),
    ).toBeVisible();
    await expect(
      head.getByRole("region", { name: "Handed over before" }),
    ).toContainText(`1 task to ${NEXT.name}`);
    await expect(head.getByRole("region", { name: "Tasks (1)" })).toContainText(
      REVIEWED.key,
    );
    expect(
      localSql(
        `select (select lead_person_id = :'id' from public.departments where code = :'code') and
                (select manager_id = :'id' from public.people where id = :'employee') and
                (select count(*) = 1 from public.notifications where recipient_id = :'id' and title like '%handed you work%');`,
        { id: NEXT.id, code: DESK.code, employee: EMPLOYEE.id },
      ),
    ).toBe("t");

    // ---- a role change, with its history
    await head.goto(`/admin/people-roles?person=${EMPLOYEE.id}`);
    await head.getByLabel("Role", { exact: true }).selectOption("talent");
    await head.getByRole("button", { name: "Save role and place" }).click();
    await expect(head.getByText("Saved. They are told.")).toBeVisible();
    await expect(
      head.getByRole("region", { name: "Who changed what" }),
    ).toContainText("Role: Employee to Talent");

    // ---- the exit, and back
    const leaver = await signInAs(browser, LEAVER);
    await leaver.goto("/tasks");
    await expect(leaver.getByRole("heading", { level: 1 })).toBeVisible();
    await hr.goto(`/admin/people-roles?person=${LEAVER.id}`);
    const out = hr.getByRole("region", {
      name: "Leaving",
      exact: true,
    });
    await out.getByLabel("Last working day", { exact: true }).fill("");
    await out.getByRole("checkbox", { name: /already left/ }).check();
    await out.getByRole("checkbox", { name: /still with/ }).check();
    await out.getByRole("button", { name: "Save the last day" }).click();
    await expect(out.getByText("Saved. Their access has ended.")).toBeVisible();
    await leaver.goto("/tasks");
    await expect(leaver).toHaveURL((url) =>
      ["/login", "/no-access"].includes(url.pathname),
    );
    await leaver.context().close();
    await hr.goto("/handover");
    await expect(
      hr
        .getByRole("table", { name: /Can no longer sign in/ })
        .getByRole("link", { name: LEAVER.name }),
    ).toBeVisible();
    await hr.goto(`/admin/people-roles?person=${LEAVER.id}`);
    // A Team Lead's post is not HR's to give back (docs/04 §7).
    await expect(
      hr.getByText(/Only the Business Head or the Founder brings them back/),
    ).toBeVisible();
    await expect(
      hr.getByRole("button", { name: "They work here again" }),
    ).toHaveCount(0);
    await hr.context().close();
    await head.goto(`/admin/people-roles?person=${LEAVER.id}`);
    await head.getByRole("button", { name: "They work here again" }).click();
    await expect(head.getByText("Taken back. They can sign in.")).toBeVisible();
    await head.context().close();
  });
});
