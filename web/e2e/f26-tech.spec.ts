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

// P4-T08, docs/02 F26 AI and Tech, against local Supabase:
//   the Tech Team Lead files a project, plans a milestone, adds the developer
//   and asks for the proposal's approval; the Business Head returns it with a
//   reason, then approves it from the list; the lead marks it sent there. The developer files a
//   defect (due by its severity), fixes it, and files a release and an
//   incident; the lead closes the defect and names the release. A password in
//   a text is refused and the form keeps its values. On /projects/[code] the
//   developer hands the milestone in and the lead accepts it. A person from HR
//   sees no access. Pages are checked with axe, and at 375 px nothing scrolls sideways.
//
// Settings (names only), as f20-billing.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People and the project are this file's own (ids e2e68000-..., names E2E68).
// Cleanup (afterAll, local database only) removes them; people the append-only
// audit log names stay, unlinked and exited.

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
  role: "business_head" | "team_lead" | "employee" | "hr";
  department: string;
  name: string;
  display: string;
}
const fixture = (
  n: number,
  role: Person["role"],
  department: string,
  word: string,
): Person => ({
  person: `e2e68000-0000-4000-8000-00000000000${n}`,
  email: `e2e68.${word.toLowerCase()}@kigantoglobal.test`,
  role,
  department,
  name: `E2E68 ${word} Fixture`,
  display: `E2E68 ${word}`,
});
const HEAD = fixture(1, "business_head", "management", "Head");
const LEAD = fixture(2, "team_lead", "tech", "Lead");
const DEV = fixture(3, "employee", "tech", "Dev");
const HR = fixture(4, "hr", "hr", "People");
const EVERYONE = [HEAD, LEAD, DEV, HR];
const PROJECT = "E2E68 Demo store";
const DEFECT = "E2E68 Cart total is wrong";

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
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, employment_status)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id, 'active'
     from public.departments d where d.code = :'dept'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      dept: who.department,
    },
  );
}

/** Stands in for a first Google sign-in: the linking trigger sets people.auth_user_id. */
function link(who: Person) {
  const user = localSql(
    `select id from auth.users where lower(email) = :'email';`,
    { email: who.email },
  );
  expect(user).toMatch(UUID);
  localSql(
    `insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values ('e2e68-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e68-' || :'user',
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
     delete from auth.identities where provider_id like 'e2e68-%'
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
    `create temp table e2e68_projects as
       select id from public.projects where name like 'E2E68 %';
     create temp table e2e68_threads as
       select id from public.threads where record_type = 'project'
         and record_id in (select id from e2e68_projects);
     delete from public.notifications where recipient_id::text like 'e2e68000-%'
        or thread_id in (select id from e2e68_threads)
        or record_id in (select id from e2e68_projects);
     delete from public.thread_participants where thread_id in (select id from e2e68_threads);
     delete from public.thread_messages where thread_id in (select id from e2e68_threads);
     delete from public.threads where id in (select id from e2e68_threads);
     delete from public.evaluations where project_id in (select id from e2e68_projects);
     delete from public.incidents where project_id in (select id from e2e68_projects);
     delete from public.releases where project_id in (select id from e2e68_projects);
     delete from public.defects where project_id in (select id from e2e68_projects);
     delete from public.milestones where project_id in (select id from e2e68_projects);
     delete from public.project_members where project_id in (select id from e2e68_projects);
     delete from public.projects where id in (select id from e2e68_projects);`,
    {},
  );
}

async function signInAndLink(
  page: Page,
  request: APIRequestContext,
  who: Person,
) {
  await ensureTestAccount(request, who.email);
  await page.goto("/login/test?next=%2F");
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

const form = (page: Page, name: string) =>
  page.getByRole("form", { name, exact: true });

/** At 375 px only a table's own box may scroll sideways, never the page. */
async function expectFitsPhone(page: Page, path: string) {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const wider = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(wider, `${path} scrolls sideways at 375 px`).toBeLessThanOrEqual(0);
  await expectNoAxeViolations(page, `${path} at 375 px`);
  await page.setViewportSize({ width: 1280, height: 900 });
}

const projectState = () =>
  localSql(
    `select concat_ws('|', status, coalesce(approved_by::text, '-'), (waiting_since is not null)::text)
     from public.projects where name = :'name';`,
    { name: PROJECT },
  );
const defectState = () =>
  localSql(
    `select concat_ws('|', d.status, d.severity, (d.due_on = private.defect_due_on(d.reported_on, d.created_at, d.severity))::text,
                      (d.resolved_on is not null)::text)
     from public.defects d where d.title = :'title';`,
    { title: DEFECT },
  );

const milestoneState = () =>
  localSql(
    `select concat_ws('|', m.status, coalesce(m.accepted_by::text, '-'), (m.accepted_at is not null)::text)
     from public.milestones m where m.name = :'name';`,
    { name: "E2E68 Beta" },
  );

test.describe("F26 AI and Tech", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
    for (const who of EVERYONE) addFixture(who);
  });
  test.afterAll(() => {
    removeData();
    for (const who of EVERYONE) unlink(who);
  });

  test("proposal approved and sent, defect fixed and closed, incident traced to its release", async ({
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    const head = await newPage(browser);
    const lead = await newPage(browser);
    const dev = await newPage(browser);
    const hr = await newPage(browser);
    await signInAndLink(head, request, HEAD);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(dev, request, DEV);
    await signInAndLink(hr, request, HR);

    // 1. HR has no projects (docs/04 §3).
    await hr.goto("/tech");
    await expect(
      hr.getByRole("heading", { name: "You do not have access to this" }),
    ).toBeVisible();

    // 2. The Team Lead files the project. A password in the scope is refused,
    //    and the form keeps what was chosen.
    await lead.goto("/tech");
    await expectNoAxeViolations(lead, "/tech");
    await lead.getByRole("link", { name: "New project" }).click();
    const add = form(lead, "New project");
    await expect(add.getByLabel("Team", { exact: true })).toHaveValue("tech");
    await add.getByLabel("Project name", { exact: true }).fill(PROJECT);
    await add
      .getByLabel("What it is", { exact: true })
      .selectOption({ label: "Website" });
    await add
      .getByLabel("Project owner", { exact: true })
      .selectOption({ label: DEV.display });
    await add
      .getByLabel("Scope (optional)", { exact: true })
      .fill("Admin password: Fictional-1234");
    await expectNoAxeViolations(lead, "/tech/projects/new");
    await add.getByRole("button", { name: "Add project" }).click();
    await expect(add.getByRole("alert")).toContainText("password, key, login");
    await expect(add.getByLabel("Project owner", { exact: true })).toHaveValue(
      DEV.person,
    );
    await add
      .getByLabel("Scope (optional)", { exact: true })
      .fill("A small online store.");
    await add.getByRole("button", { name: "Add project" }).click();
    await expect(lead).toHaveURL(/\/tech\/projects\/PRJ-\d{4,}$/);
    const path = new URL(lead.url()).pathname;
    await expectNoAxeViolations(lead, "/tech/projects/[code]");
    // The menu marks the branch the project is of; the other one is not theirs.
    const menu = lead.getByRole("navigation", { name: "Main", exact: true });
    await expect(
      menu.getByRole("link", { name: "Kiganto Tech", exact: true }),
    ).toHaveAttribute("aria-current", "page");
    await expect(
      menu.getByRole("link", { name: "Kiganto AI", exact: true }),
    ).toHaveCount(0);
    await expect(
      lead
        .getByRole("link", { name: "Back to Kiganto Tech", exact: true })
        .filter({ visible: true }),
      // The list as it was left, so with its filters if there were any.
    ).toHaveAttribute("href", /^\/tech(\?|$)/);

    // 3. A milestone, then the approval: returned with a reason, asked again.
    await lead.getByText("Add a milestone", { exact: true }).first().click();
    const milestone = form(lead, "Add a milestone");
    await milestone.getByLabel("Milestone", { exact: true }).fill("E2E68 Beta");
    await milestone.getByLabel("Due", { exact: true }).fill("2030-01-15");
    await milestone.getByRole("button", { name: "Add milestone" }).click();
    await expect(
      lead.locator("li[data-milestone-id]", { hasText: "E2E68 Beta" }),
    ).toBeVisible();

    const ask = form(lead, "Ask for the approval");
    await ask
      .getByLabel("Approver", { exact: true })
      .selectOption({ label: HEAD.display });
    await ask.getByRole("button", { name: "Send for approval" }).click();
    await expect.poll(projectState).toBe("awaiting_approval|-|true");
    await expect(
      lead.getByRole("button", { name: "Mark the proposal sent" }),
    ).toHaveCount(0);

    await head.goto(path);
    const decide = form(head, "Decide on the proposal");
    await decide
      .getByLabel("Decision", { exact: true })
      .selectOption({ label: "Return to drafting" });
    await decide.getByRole("button", { name: "Save decision" }).click();
    await expect(decide).toContainText("Say what to change.");
    await expect(decide.getByLabel("Decision", { exact: true })).toHaveValue(
      "return",
    );
    await decide
      .getByLabel("What to change (when you return it)", { exact: true })
      .fill("E2E68 add the hosting cost");
    await decide.getByRole("button", { name: "Save decision" }).click();
    await expect.poll(projectState).toBe("proposal_drafting|-|false");

    await lead.goto(path);
    await ask
      .getByLabel("Approver", { exact: true })
      .selectOption({ label: HEAD.display });
    await ask.getByRole("button", { name: "Send for approval" }).click();
    await expect.poll(projectState).toBe("awaiting_approval|-|true");
    // This time from the list: the row says since when it waits and for whom,
    // and the button opens what is approved.
    const code = decodeURIComponent(path.split("/").pop() ?? "");
    const row = (page: Page) =>
      page.locator(`tr[data-project-code="${code}"]`).filter({ visible: true });
    await head.goto("/tech");
    await expect(row(head)).toContainText(`Since today · ${HEAD.display}`);
    await expect(
      head.getByRole("group", { name: "Kiganto Tech in numbers" }),
    ).toContainText("Waiting for approval");
    await row(head)
      .getByRole("button", { name: `Approve proposal of ${code}` })
      .click();
    const proposal = head.getByRole("dialog", { name: PROJECT });
    await expect(proposal).toContainText("A small online store.");
    await expectNoAxeViolations(head, "/tech approving a proposal");
    await proposal
      .getByRole("button", { name: "Approve", exact: true })
      .click();
    await expect
      .poll(projectState)
      .toBe(`awaiting_approval|${HEAD.person}|false`);
    await expect(row(head)).toContainText("approved, not sent");
    await lead.goto(path);
    await expect(
      lead.getByText(`Approved by ${HEAD.display}`, { exact: false }),
    ).toBeVisible();
    // The step is in the row too; a Team Lead reads no value (docs/04 §6).
    await lead.goto("/tech");
    await expect(
      lead.getByRole("columnheader", { name: "Value", exact: true }),
    ).toHaveCount(0);
    await row(lead)
      .getByRole("button", { name: "Mark the proposal sent" })
      .click();
    await expect.poll(projectState).toBe(`proposal_sent|${HEAD.person}|false`);

    // 4. The developer, the project's owner, files a defect: due by its severity.
    await dev.goto(`${path}`);
    await dev.getByRole("link", { name: "New defect" }).click();
    const defect = form(dev, "New defect");
    await defect.getByLabel("What goes wrong", { exact: true }).fill(DEFECT);
    await defect
      .getByLabel("Severity", { exact: true })
      .selectOption({ label: "Critical" });
    await expectNoAxeViolations(dev, "/tech/defects/new");
    await defect.getByRole("button", { name: "Add defect" }).click();
    await expect(dev).toHaveURL(/\/tech\/defects\/[0-9a-f-]{36}$/);
    const defectPath = new URL(dev.url()).pathname;
    expect(defectState()).toBe("open|critical|true|false");
    await expect(
      form(dev, "Change the details").getByLabel("Severity", { exact: true }),
    ).toHaveCount(0);
    await dev.getByRole("button", { name: "Mark fixed" }).click();
    await expect.poll(defectState).toBe("fixed|critical|true|true");

    // 5. A release, and the incident it caused; the lead names the release.
    await dev.goto(path);
    await dev.getByRole("link", { name: "New release" }).click();
    const release = form(dev, "New release");
    await release.getByLabel("Version", { exact: true }).fill("E2E68-1.0");
    await release.getByRole("button", { name: "Add release" }).click();
    await expect(dev).toHaveURL(/\/tech\/releases\/[0-9a-f-]{36}$/);
    const releasePath = new URL(dev.url()).pathname;
    await expect(dev.getByText("No problem recorded")).toBeVisible();
    await dev.goto(path);
    await dev.getByRole("link", { name: "New incident" }).click();
    const incident = form(dev, "New incident");
    await incident
      .getByLabel("Severity", { exact: true })
      .selectOption({ label: "High" });
    await incident.getByRole("button", { name: "Add incident" }).click();
    await expect(dev).toHaveURL(/\/tech\/incidents\/[0-9a-f-]{36}$/);
    await expect(dev.getByText("Not restored yet").first()).toBeVisible();
    await lead.goto(new URL(dev.url()).pathname);
    const trace = form(lead, "Change the details");
    await trace
      .getByLabel("Release that caused it (optional)", { exact: true })
      .selectOption({ label: "E2E68-1.0" });
    await trace.getByRole("button", { name: "Save changes" }).click();
    await expect(trace.getByRole("status")).toHaveText("Saved.");
    await lead.goto(releasePath);
    await expect(
      lead.getByText("Caused an incident", { exact: true }),
    ).toBeVisible();

    // 6. The lead closes the defect, and confirms the documentation.
    await lead.goto(defectPath);
    await expectNoAxeViolations(lead, "/tech/defects/[id]");
    await lead
      .getByRole("button", { name: "Close, the fix is checked" })
      .click();
    await expect.poll(defectState).toBe("closed|critical|true|true");
    await lead.goto(path);
    const docs = form(lead, "Documentation");
    await docs.getByRole("checkbox").check();
    await docs.getByRole("button", { name: "Save documentation" }).click();
    await expect(docs.getByRole("status")).toHaveText("Saved.");
    await expect(docs.getByRole("checkbox")).toBeChecked();

    // 7. The milestone, on the project's own page: the developer owns the project
    // and hands it in; the lead accepts it, the developer is not offered that.
    const steps = (page: Page) => form(page, "Move the milestone E2E68 Beta");
    await dev.goto(`/projects/${code}`);
    await steps(dev).getByRole("button", { name: "Hand in" }).click();
    await expect.poll(milestoneState).toBe("submitted|-|false");
    await expect(
      steps(dev).getByRole("button", { name: "In progress" }),
    ).toBeVisible();
    await expect(
      steps(dev).getByRole("button", { name: "Accept", exact: true }),
    ).toHaveCount(0);
    await lead.goto(`/projects/${code}`);
    await expectNoAxeViolations(lead, "/projects/[code]");
    await steps(lead)
      .getByRole("button", { name: "Accept", exact: true })
      .click();
    await expect.poll(milestoneState).toBe(`accepted|${LEAD.person}|true`);

    // Kiganto AI has the same lists of its own: a Tech project is not in them.
    await lead.goto("/ai");
    await expect(
      lead.getByRole("heading", { level: 1, name: "Kiganto AI", exact: true }),
    ).toBeVisible();
    await expect(lead.locator(`tr[data-project-code="${code}"]`)).toHaveCount(
      0,
    );

    // 8. The lists take their filters from the address; at 375 px they fit.
    await lead.goto(`/tech?tab=defects&project=${code}&state=closed`);
    await expect(
      lead.locator("tr[data-defect-id]", { hasText: DEFECT }),
    ).toHaveCount(1);
    await lead.goto(`/tech?tab=defects&project=${code}&state=open`);
    await expect(
      lead.getByRole("heading", { name: "No defects match these filters" }),
    ).toBeVisible();
    for (const place of [
      "/tech",
      `/tech?tab=defects&project=${code}`,
      `/projects/${code}`,
      path,
      defectPath,
    ])
      await expectFitsPhone(lead, place);
  });
});
