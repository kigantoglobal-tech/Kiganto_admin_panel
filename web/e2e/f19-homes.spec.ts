import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Page,
} from "@playwright/test";
import {
  handoffsAccess,
  tasksAccess,
} from "../src/app/(app)/tasks/_lib/access";
import type { AppRole } from "../src/lib/enums";
import { expectNoAxeViolations } from "./helpers/axe";
import {
  isLocalDatabase,
  isLocalSupabaseUrl,
  localSql,
  requireLocalSupabaseUrl,
} from "./helpers/local-db";

// P1-T19 role homes, against local Supabase: every role lands on its home
// (role_profiles.home_page: leadership, manager, personal or admin), and a
// few numbers on the home equal the same count asked of the database as
// (every number of every home: f01-homes.spec.ts, P4-T10)
// that person (RLS applies, as PostgREST does), which is the QA SQL check of
// orchestration/reports/P1-T19-build.md.
//
// Settings (names only), as f10-updates.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People:
// - six seeded people for the roles a page owner is found by (founder,
//   business_head, operations_head, sales_head, hr, talent; threads.page_owner
//   wants exactly one person with the role, so no fixture may add a second);
// - eight fixtures of this file (ids e2e19000-...) for the other roles.
// Each test signs in BEFORE the link exists (no sign_in audit row), links
// the account (a verified Google identity, ids starting "e2e19-") and
// unlinks it at the end, so seed_shape still finds nobody linked.
// Cleanup (afterAll): the accounts, the identities and the fixtures (a
// fixture named in the append-only audit_log stays, unlinked, G-02, G-17).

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

type Layout = "leadership" | "manager" | "personal" | "admin";

interface Person {
  person: string;
  email: string;
  role: AppRole;
  layout: Layout;
  /** Fixtures only: their department code, or null (unit shared, as the seeded Portal Admin). */
  department?: string | null;
  fixture: boolean;
}

const SEEDED: Person[] = [
  ["01", "asha", "founder", "leadership"],
  ["02", "bharat", "business_head", "leadership"],
  ["04", "dev", "operations_head", "manager"],
  ["05", "esha", "sales_head", "manager"],
  ["11", "kavya", "hr", "personal"],
  ["12", "lokesh", "talent", "personal"],
].map(([n, name, role, layout]) => ({
  person: `a0000000-0000-4000-8000-0000000000${n}`,
  email: `${name}.test@kigantoglobal.test`,
  role: role as AppRole,
  layout: layout as Layout,
  fixture: false,
}));

const FIXTURES: Person[] = (
  [
    ["01", "digital_marketing_head", "manager", null],
    ["02", "team_lead", "manager", "social_media"],
    ["03", "employee", "personal", "social_media"],
    ["04", "sales_exec", "personal", "sales"],
    ["05", "sales_ops", "personal", "sales_ops"],
    ["06", "account_manager", "personal", "account_management"],
    ["07", "finance", "personal", "finance"],
    ["08", "portal_admin", "admin", null],
  ] as const
).map(([n, role, layout, department]) => ({
  person: `e2e19000-0000-4000-8000-0000000000${n}`,
  email: `e2e19.${role.replaceAll("_", "-")}@kigantoglobal.test`,
  role,
  layout,
  department,
  fixture: true,
}));

const EVERYONE = [...SEEDED, ...FIXTURES];
const byRole = (role: string) => {
  const found = EVERYONE.find((p) => p.role === role);
  if (!found) throw new Error(`no person for ${role}`);
  return found;
};

// ---------------------------------------------------------------- database

function addFixture(who: Person) {
  localSql(
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                                employment_status)
     select :'person', :'email', 'E2E19 ' || :'role' || ' fixture', 'E2E19 ' || :'role', :'role'::public.app_role,
            coalesce(d.unit_id, u.id), d.id, 'active'
     from public.business_units u
     left join public.departments d on d.code = nullif(:'department', '')
     where u.code = case when :'role' = 'digital_marketing_head' then 'agency' else 'shared' end
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      role: who.role,
      department: who.department ?? "",
    },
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
     values ('e2e19-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e19-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e19-%'
       and user_id in (select id from auth.users where lower(email) = :'email');
     delete from auth.users where lower(email) = :'email';`,
    { person: who.person, email: who.email },
  );
  if (who.fixture) {
    localSql(
      `delete from public.people where id = :'person'
         and not exists (select 1 from public.audit_log where actor_id = :'person');`,
      { person: who.person },
    );
  }
}

/**
 * An Employee who has used the panel for two weeks and wrote no update: from
 * their first sign-in on, the panel counts as opened (work.panel_opened_on).
 * Everybody else here is as old as the test run and owes nothing before
 * tomorrow: without this person HR's board would have nothing to count.
 */
const LONG_HERE: Person = {
  person: "e2e19000-0000-4000-8000-000000000009",
  email: "e2e19.long-here@kigantoglobal.test",
  role: "employee",
  layout: "personal",
  department: "social_media",
  fixture: true,
};

/** Added by HR before the panel was opened, and never signed in: missing all the same. */
const NEVER_HERE: Person = {
  ...LONG_HERE,
  person: "e2e19000-0000-4000-8000-000000000010",
  email: "e2e19.never-here@kigantoglobal.test",
};

function addLongHere() {
  addFixture(LONG_HERE);
  addFixture(NEVER_HERE);
  localSql(
    `update public.people set created_at = now() - interval '20 days', first_sign_in_at = now() - interval '14 days'
     where id = :'person';
     update public.people set created_at = now() - interval '20 days', first_sign_in_at = null
     where id = :'never';`,
    { person: LONG_HERE.person, never: NEVER_HERE.person },
  );
}

/** Records of people stay (G-02): afterwards these two have left, and the panel was not opened by them. */
function removeLongHere() {
  localSql(
    `update public.people set employment_status = 'exited', first_sign_in_at = null
     where id in (:'person', :'never');`,
    { person: LONG_HERE.person, never: NEVER_HERE.person },
  );
}

/** One query as the linked person (role authenticated, their JWT subject): RLS decides, as on the page. */
function sqlAs(who: Person, query: string): string {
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
    { as_person: who.person },
  );
  return out.split("\n").filter(Boolean).pop() ?? "";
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

async function openHome(
  browser: Browser,
  request: APIRequestContext,
  who: Person,
): Promise<Page> {
  unlink(who);
  if (who.fixture) addFixture(who);
  await ensureTestAccount(request, who.email);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  const page = await context.newPage();
  await page.goto("/login/test?next=%2F");
  await page.getByLabel("Test account email").fill(who.email);
  await page.getByLabel("Password").fill(TEST_PASSWORD);
  await page
    .getByRole("button", { name: "Sign in with a test account" })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/no-access");
  link(who);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 1, name: "Home" }),
  ).toBeVisible();
  return page;
}

async function shown(page: Page, key: string): Promise<string> {
  // While the page streams in, a hidden copy of a section stands beside the one that is shown.
  const tile = page.locator(`[data-count="${key}"]`).filter({ visible: true });
  await expect(tile).toHaveCount(1);
  return (await tile.getAttribute("data-value")) ?? "";
}

// The open-task rule of the home and of the alert engine's task_overdue rule.
const OPEN = "status not in ('approved', 'closed', 'cancelled')";

test.describe("P1-T19 role homes", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );
  // One person signed in at a time: the seeded people are linked and unlinked in turn.
  // Not "serial": there the first role that fails hides every role after it.
  test.describe.configure({ mode: "default" });

  test.afterAll(() => {
    for (const who of EVERYONE) unlink(who);
  });

  for (const who of EVERYONE) {
    test(`${who.role} lands on the ${who.layout} home`, async ({
      browser,
      request,
    }) => {
      const page = await openHome(browser, request, who);
      try {
        await expect(page.locator(`[data-home="${who.layout}"]`)).toBeVisible();
        await expect(
          page.locator(`[data-home-page="home/${who.role}"]`),
        ).toHaveCount(1);
        await expect(page.locator("[data-home-fallback]")).toHaveCount(0);
        // Own tasks for everyone (D9: the Portal Admin too, My tasks only),
        // the same count the database gives them.
        expect(await shown(page, "my-open")).toBe(
          sqlAs(
            who,
            `select count(*) from public.tasks where assignee_id = '${who.person}' and ${OPEN};`,
          ),
        );
        // Round 2 (M-1, M-2): no section that links to a page the role
        // cannot open. Team work only when /tasks gives more than My tasks;
        // blockers and handoffs only for the roles that open those pages.
        await expect(
          page.locator('[data-home-section="team-work"]'),
        ).toHaveCount(
          tasksAccess(who.role) !== "own" && who.layout === "manager" ? 1 : 0,
        );
        // P4-T10: the Founder and Business Head have both among the numbers of "Work across the company".
        const handoffs =
          handoffsAccess(who.role) &&
          who.layout !== "admin" &&
          who.layout !== "leadership";
        await expect(
          page.locator('[data-home-section="handoffs"]'),
        ).toHaveCount(handoffs ? 1 : 0);
        await expect(
          page.locator(
            '[data-home-section="blockers-mine"], [data-home-section="blockers-all"], [data-home-section="blockers-age"]',
          ),
        ).toHaveCount(handoffs ? 1 : 0);
        if (who.layout === "admin") {
          // No business records for the Portal Admin (docs/04 §1).
          await expect(
            page.locator('[data-home-section="team-updates"]'),
          ).toHaveCount(0);
        }
        if (who.layout === "leadership") {
          await expect(
            page.locator('[data-home-section="units"] [data-unit]'),
          ).toHaveCount(4);
        } else {
          await expect(page.locator('[data-home-section="units"]')).toHaveCount(
            0,
          );
        }
      } finally {
        await page.context().close();
        unlink(who);
      }
    });
  }

  test("Operations Head: team work counts are the ones RLS gives them", async ({
    browser,
    request,
  }) => {
    const ops = byRole("operations_head");
    const page = await openHome(browser, request, ops);
    try {
      expect(await shown(page, "team-overdue")).toBe(
        sqlAs(
          ops,
          `select count(*) from public.tasks where assignee_id <> '${ops.person}' and ${OPEN} and due_at < now();`,
        ),
      );
      expect(await shown(page, "team-review")).toBe(
        sqlAs(
          ops,
          `select count(*) from public.tasks where assignee_id <> '${ops.person}' and status in ('submitted', 'under_review');`,
        ),
      );
      await expectNoAxeViolations(page, "/ Operations Head home");
    } finally {
      await page.context().close();
      unlink(ops);
    }
  });

  test("HR: my task counts and the everyone board, status only", async ({
    browser,
    request,
  }) => {
    const hr = byRole("hr");
    addLongHere();
    const page = await openHome(browser, request, hr);
    try {
      expect(await shown(page, "my-overdue")).toBe(
        sqlAs(
          hr,
          `select count(*) from public.tasks where assignee_id = '${hr.person}' and ${OPEN} and due_at < now();`,
        ),
      );
      expect(await shown(page, "my-waiting-approval")).toBe(
        sqlAs(
          hr,
          `select count(*) from public.tasks where assignee_id = '${hr.person}' and status in ('submitted', 'under_review');`,
        ),
      );
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: "Updates today, everyone",
        }),
      ).toBeVisible();
      expect(await shown(page, "board-missing")).toBe(
        sqlAs(
          hr,
          `select count(*) from public.daily_update_board(work.local_date(now()), work.local_date(now()))
           where person_id <> '${hr.person}' and status = 'missing';`,
        ),
      );
      // Two weeks here and no update: whatever day of the week it is, some are missing.
      expect(Number(await shown(page, "board-missing-7d"))).toBeGreaterThan(0);
      // Whoever was added and never signed in is among them (user decision, 2026-12-27).
      expect(
        Number(
          sqlAs(
            hr,
            `select count(*) from public.daily_update_board(work.local_date(now()) - 6, work.local_date(now()))
             where person_id = '${NEVER_HERE.person}' and status = 'missing';`,
          ),
        ),
      ).toBeGreaterThan(0);
      await expectNoAxeViolations(page, "/ HR home");
    } finally {
      await page.context().close();
      unlink(hr);
      removeLongHere();
    }
  });
});
