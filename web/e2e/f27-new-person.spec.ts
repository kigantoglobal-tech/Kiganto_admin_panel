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

// P1-T20 (docs/02 F27), against local Supabase:
// 1. HR adds a new Employee (a people row, onboarding, joining today):
//    setup.apply_role makes their get-started steps, joiner checklist, the
//    manager's "set their first tasks" and the welcome.
// 2. They sign in for the first time and see only their own work plus the
//    Get started list; a step links to its page and can be ticked.
// 3. They become a Team Lead: access moves at once (the department's tasks),
//    their old work is listed for handover (public.handover_items, which the
//    Handover page of P4-T09 reads), and the Team Lead's steps appear.
//
// Settings (names only), as f19-homes.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People: one fixture (id e2e27000-...-01), linked to a test account before
// its first sign-in so the sign-in is their first (people.first_sign_in_at).
// Cleanup (afterAll): the account, the identity, the fixture's steps,
// checklist, notifications and tasks; the fixture itself stays, unlinked,
// once the append-only audit_log names it (G-02, G-17).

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

const JOINER = {
  person: "e2e27000-0000-4000-8000-000000000001",
  email: "e2e27.joiner@kigantoglobal.test",
};
const ISHA = "a0000000-0000-4000-8000-000000000009"; // Team Lead, social media (seed)
const JAI = "a0000000-0000-4000-8000-000000000010"; // Employee, social media (seed)
const OWN_TASK = "e2e27000-0000-4000-8000-0000000000b1";
const COLLEAGUE_TASK = "e2e27000-0000-4000-8000-0000000000b2";

// ---------------------------------------------------------------- database

function removeData() {
  localSql(
    `update public.people set auth_user_id = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e27-%';
     delete from auth.users where lower(email) = :'email';
     delete from public.task_events where task_id in (:'own', :'colleague');
     delete from public.tasks where id in (:'own', :'colleague');
     delete from public.person_setup_steps where person_id = :'person';
     delete from public.employee_onboarding_items where person_id = :'person';
     delete from public.notifications where recipient_id = :'person'
        or (recipient_id = :'isha' and title like 'E2E27 %');
     delete from public.people where id = :'person'
       and not exists (select 1 from public.audit_log where actor_id = :'person');`,
    {
      person: JOINER.person,
      email: JOINER.email,
      own: OWN_TASK,
      colleague: COLLEAGUE_TASK,
      isha: ISHA,
    },
  );
}

/** HR's Create, as the database sees it: one people row, onboarding, joining today. */
function addJoiner() {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                                manager_id, joined_on)
     select :'person', :'email', 'E2E27 New Joiner', 'E2E27 Joiner', 'employee', d.unit_id, d.id,
            :'isha', (now() at time zone 'Asia/Kolkata')::date
     from public.departments d where d.code = 'social_media'
     on conflict (id) do nothing;`,
    { person: JOINER.person, email: JOINER.email, isha: ISHA },
  );
  // A fixture left from an earlier local run (named in audit_log, so kept):
  // back to a fresh joiner, set up again.
  localSql(
    `update public.people set role = 'employee', employment_status = 'onboarding', first_sign_in_at = null,
                              welcome_sent_at = null, setup_completed_at = null
     where id = :'person' and (role <> 'employee' or first_sign_in_at is not null);
     select setup.apply_role(:'person', 'insert')
     where not exists (select 1 from public.employee_onboarding_items where person_id = :'person');`,
    { person: JOINER.person },
  );
  localSql(
    `insert into public.tasks (id, title, department_id, unit_id, assigned_by, assignee_id, status, due_at)
     select v.id::uuid, v.title, d.id, d.unit_id, :'isha', v.who::uuid, 'assigned', now() + interval '3 days'
     from public.departments d,
          (values (:'own', 'E2E27 first week task', :'person'),
                  (:'colleague', 'E2E27 colleague task', :'jai')) v(id, title, who)
     where d.code = 'social_media';`,
    {
      own: OWN_TASK,
      colleague: COLLEAGUE_TASK,
      person: JOINER.person,
      isha: ISHA,
      jai: JAI,
    },
  );
}

function taskKey(id: string): string {
  return localSql(`select key from public.tasks where id = :'id';`, { id });
}

function link() {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: JOINER.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e27-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e27-' || :'user',
                                'email', :'email', 'email_verified', true),
             'google', now(), now(), now());`,
    { user, email: JOINER.email },
  );
}

/** One query as the joiner (role authenticated, their JWT subject): RLS decides. */
function sqlAsJoiner(query: string): string {
  const out = localSql(
    `begin;
     \\o /dev/null
     select set_config('request.jwt.claims',
       json_build_object('sub', (select auth_user_id from public.people where id = :'as_person'),
                         'role', 'authenticated')::text, true);
     \\o
     set local role authenticated;
     ${query}
     commit;`,
    { as_person: JOINER.person },
  );
  return out.split("\n").filter(Boolean).pop() ?? "";
}

// ---------------------------------------------------------------- browser

async function ensureTestAccount(request: APIRequestContext) {
  const response = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${PUBLISHABLE_KEY}`,
      "Content-Type": "application/json",
    },
    data: { email: JOINER.email, password: TEST_PASSWORD },
    failOnStatusCode: false,
  });
  if (response.ok()) return;
  const body = (await response.json()) as { error_code?: string };
  expect(body.error_code, "sign-up of the joiner").toBe("user_already_exists");
}

async function signIn(page: Page) {
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(JOINER.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(
    page.locator("[data-home-page]").getByRole("heading", { level: 1 }),
  ).toBeVisible();
}

test.describe("P1-T20 a new person", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  test.describe.configure({ mode: "serial" });

  test.beforeAll(() => {
    removeData();
    addJoiner();
  });
  test.afterAll(() => removeData());

  test("adding the person sets them up from the role profile", () => {
    expect(
      localSql(
        `select count(*) from public.person_setup_steps where person_id = :'person';`,
        { person: JOINER.person },
      ),
    ).toBe(
      localSql(
        `select jsonb_array_length(get_started_steps) from public.role_profiles where role = 'employee';`,
      ),
    );
    expect(
      localSql(
        `select count(*) from public.employee_onboarding_items where person_id = :'person';`,
        { person: JOINER.person },
      ),
    ).toBe(
      localSql(
        `select jsonb_array_length(joiner_items) from public.role_profiles where role = 'employee';`,
      ),
    );
    expect(
      localSql(
        `select string_agg(kind, ',' order by kind) from public.notifications
         where recipient_id = :'person' or (recipient_id = :'isha' and title like 'E2E27 %');`,
        { person: JOINER.person, isha: ISHA },
      ),
    ).toBe("new_joiner,welcome");
  });

  test("their first sign-in: their own work and the Get started list", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await ensureTestAccount(request);
    link();
    await signIn(page);

    expect(
      localSql(
        `select (first_sign_in_at is not null) || ' ' || count(s.*) filter (where s.due_on is null)
         from public.people p left join public.person_setup_steps s on s.person_id = p.id
         where p.id = :'person' group by p.first_sign_in_at;`,
        { person: JOINER.person },
      ),
      "the first sign-in gives every step a due date",
    ).toBe("true 0");

    const list = page.locator('[data-home-section="get-started"]');
    await expect(list).toBeVisible();
    // One slim line that opens.
    await expect(list.locator("[data-step]").first()).toBeHidden();
    await list.getByText("Show the steps").click();
    await expect(list.locator("[data-step]").first()).toBeVisible();
    await expect(list.locator("[data-step]")).toHaveCount(
      Number(
        localSql(
          `select count(*) from public.person_setup_steps where person_id = :'person';`,
          { person: JOINER.person },
        ),
      ),
    );
    const profile = localSql(
      `select label || '|' || link_path from public.person_setup_steps
       where person_id = :'person' and step_code = 'profile';`,
      { person: JOINER.person },
    ).split("|");
    await expect(list.getByRole("link", { name: profile[0] })).toHaveAttribute(
      "href",
      profile[1],
    );
    await expectNoAxeViolations(page, "home with Get started");

    // Only their own work: their task, not their colleague's.
    await expect(page.locator('[data-count="my-open"]')).toHaveAttribute(
      "data-value",
      "1",
    );
    // My tasks lists their own task; Team tasks lists only other people's,
    // and the colleague's task is in neither.
    await page.goto("/tasks?view=mine");
    await expect(
      page.locator(`[data-task-key="${taskKey(OWN_TASK)}"]`).first(),
    ).toBeVisible();
    await expect(
      page.locator(`[data-task-key="${taskKey(COLLEAGUE_TASK)}"]`),
    ).toHaveCount(0);
    await page.goto("/tasks?view=team");
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(
      page.locator(`[data-task-key="${taskKey(COLLEAGUE_TASK)}"]`),
    ).toHaveCount(0);

    // Ticking a step: the database stamps it.
    await page.goto("/");
    await list.getByText("Show the steps").click();
    await list
      .getByRole("button", { name: `Mark done: ${profile[0]}` })
      .click();
    await expect(list.locator('[data-step="profile"]')).toHaveAttribute(
      "data-step-state",
      "done",
    );
    expect(
      localSql(
        `select done_at is not null from public.person_setup_steps
         where person_id = :'person' and step_code = 'profile';`,
        { person: JOINER.person },
      ),
    ).toBe("t");
  });

  test("made a Team Lead: access moves at once and their old work is listed for handover", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await signIn(page);
    localSql(
      `update public.people set role = 'team_lead', employment_status = 'active' where id = :'person';`,
      { person: JOINER.person },
    );

    // Access: the department's tasks, with no other change and no new sign-in.
    await page.goto("/tasks?view=team");
    await expect(
      page.locator(`[data-task-key="${taskKey(COLLEAGUE_TASK)}"]`).first(),
    ).toBeVisible();

    // Handover: their open work as they (and their line) read it.
    expect(
      sqlAsJoiner(
        `select string_agg(kind || ' ' || label, ', ' order by label) from public.handover_items('${JOINER.person}');`,
      ),
    ).toBe(`task ${taskKey(OWN_TASK)}`);
    expect(
      localSql(
        `select string_agg(title, ' | ' order by title) from public.notifications
         where kind = 'role_changed' and (recipient_id = :'person' or recipient_id = :'isha')
           and created_at > now() - interval '10 minutes';`,
        { person: JOINER.person, isha: ISHA },
      ),
    ).toContain("Your role is now Team Lead");

    // The Team Lead's own steps join the list.
    await page.goto("/");
    const list = page.locator('[data-home-section="get-started"]');
    await list.getByText("Show the steps").click();
    await expect(list.locator('[data-step="team"]')).toBeVisible();
    await expectNoAxeViolations(page, "home after the role change");
  });
});
