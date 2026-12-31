import {
  type APIRequestContext,
  type Browser,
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

// P4-T04, docs/02 F19 KPIs, targets and weights, against local Supabase:
//   the Business Head sets the weights of Talent Management (90 is refused,
//   100 is saved), a target with a baseline, and starts counting the KPI; a
//   form from before that does not overwrite it. The talent person's scorecard
//   then judges the running week, while last week stays tracking only. An
//   employee sees a KPI that does not count as "Tracking only", its formula,
//   who fills what, its periods and records, and answers a remark that opens
//   on that KPI of that person. HR is told that a KPI made of money is not
//   shown. The Performance page (P5-L5): the Business Head sees the score of
//   the member, the Team Lead the table without it or its rates, the
//   member only their own KPIs. The Team Lead sets a target for their person, and adds a milestone
//   to a project outside AI and Tech. Pages are checked with axe, and at
//   375 px nothing scrolls sideways.
//
// Settings (names only), as f20-billing.spec.ts: NEXT_PUBLIC_SUPABASE_URL
// (local only), NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on,
// E2E_TEST_PASSWORD, E2E_DATABASE_URL (local only), E2E_PSQL (optional).
//
// People, the project and the measurements are this file's own (ids
// e2e64000-..., names E2E64); the weights of Talent Management are empty
// before and after. Cleanup (afterAll, local database only) removes them;
// people the append-only audit log names stay, unlinked and exited.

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
  role: "business_head" | "team_lead" | "employee" | "hr" | "talent";
  department: string;
  name: string;
  display: string;
  manager: string | null;
}
const id = (n: number) =>
  `e2e64000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fixture = (
  n: number,
  role: Person["role"],
  department: string,
  word: string,
  manager: string | null = null,
): Person => ({
  person: id(n),
  email: `e2e64.${word.toLowerCase()}@kigantoglobal.test`,
  role,
  department,
  name: `E2E64 ${word} Fixture`,
  display: `E2E64 ${word}`,
  manager,
});
const HEAD = fixture(1, "business_head", "management", "Head");
const LEAD = fixture(2, "team_lead", "seo", "Lead");
const MEMBER = fixture(3, "employee", "seo", "Member", LEAD.person);
const HR = fixture(4, "hr", "hr", "People");
const TALENT = fixture(5, "talent", "talent", "Talent");
const EVERYONE = [HEAD, LEAD, MEMBER, HR, TALENT];
const PROJECT = { id: id(20), code: "E2E64-1" };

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
    `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id, manager_id, employment_status)
     select :'person', :'email', :'name', :'display', :'role'::public.app_role, d.unit_id, d.id, nullif(:'manager', '')::uuid, 'active'
     from public.departments d where d.code = :'dept'
     on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
    {
      person: who.person,
      email: who.email,
      name: who.name,
      display: who.display,
      role: who.role,
      dept: who.department,
      manager: who.manager ?? "",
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
     values ('e2e64-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e64-' || :'user',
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
    `update public.people set auth_user_id = null, first_sign_in_at = null, manager_id = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e64-%'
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

/**
 * The rows a nightly run would have written: TAL-01 for the talent person, this
 * week and last week; EMP-01 for the member, last week and the one before,
 * the later one from incomplete data; the deals total of a week long ago.
 */
function addMeasurements() {
  localSql(
    `insert into public.kpi_measurements (id, kpi_code, subject_type, subject_id, period_start, period_end, numerator, denominator, actual_value, source_record_ids, data_complete)
     select v.id::uuid, v.code, v.kind, v.owner::uuid, p.period_start, p.period_end, v.num, v.den, v.val, v.src, v.ok
     from (values
       ('e2e64000-0000-4000-8000-000000000011', 'TAL-01', 'person', :'talent', 7, 3, 4, 75, null::uuid[], true),
       ('e2e64000-0000-4000-8000-000000000012', 'TAL-01', 'person', :'talent', 0, 1, 2, 50, null, true),
       ('e2e64000-0000-4000-8000-000000000013', 'EMP-01', 'person', :'member', 14, 2, 5, 40, null, true),
       ('e2e64000-0000-4000-8000-000000000014', 'EMP-01', 'person', :'member', 7, 3, 4, 75, array['e2e64000-0000-4000-8000-000000000099'::uuid], false),
       ('e2e64000-0000-4000-8000-000000000015', 'FND-04', 'unit', :'unit', 7, 55000000, null, 55000000, null, true)) v(id, code, kind, owner, ago, num, den, val, src, ok)
     cross join lateral kpi.period_of('week', work.local_date(now()) - v.ago) p
     on conflict do nothing;`,
    { talent: TALENT.person, member: MEMBER.person, unit: agencyUnit() },
  );
}
const agencyUnit = () =>
  localSql(`select id from public.business_units where code = 'agency';`, {});

function addProject() {
  localSql(
    `insert into public.projects (id, code, name, kind, unit_id, department_id, owner_id, status)
     select :'id', :'code', 'E2E64 Search launch', 'campaign', d.unit_id, d.id, :'owner', 'active'
     from public.departments d where d.code = 'seo'
     on conflict (id) do nothing;`,
    { id: PROJECT.id, code: PROJECT.code, owner: MEMBER.person },
  );
}

/** What this file leaves in business tables. Local database only. */
function removeData() {
  localSql(
    `create temp table e2e64_threads as
       select id from public.threads where record_id::text like 'e2e64000-%';
     delete from public.notifications where recipient_id::text like 'e2e64000-%'
        or thread_id in (select id from e2e64_threads) or record_id::text like 'e2e64000-%';
     delete from public.thread_participants where thread_id in (select id from e2e64_threads);
     delete from public.thread_messages where thread_id in (select id from e2e64_threads);
     delete from public.threads where id in (select id from e2e64_threads);
     delete from public.kpi_measurements where id::text like 'e2e64000-%';
     delete from kpi.people_work where person_id::text like 'e2e64000-%';
     delete from public.kpi_targets where created_by::text like 'e2e64000-%';
     update public.kpi_definitions set weight = null, active = false where role = 'talent';
     delete from public.milestones where project_id::text like 'e2e64000-%';
     delete from public.project_members where project_id::text like 'e2e64000-%';
     delete from public.projects where id::text like 'e2e64000-%';`,
    {},
  );
}

/** The first sign-in of a person links them; a later one of the same run opens their home. */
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
  const linked = localSql(
    `select auth_user_id is not null from public.people where id = :'person';`,
    { person: who.person },
  );
  await expect(page).toHaveURL(
    (url) => url.pathname === (linked === "t" ? "/" : "/no-access"),
  );
  if (linked !== "t") link(who);
}

async function newPage(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  return context.newPage();
}

/**
 * Next keeps the page that was left in the document, hidden, so a locator by
 * attribute or text can find both copies.
 */
const seen = (locator: Locator) => locator.filter({ visible: true });
const tileOf = (page: Page, code: string) =>
  seen(page.locator(`[data-kpi-tile="${code}"]`));
/** Opens the window of a tile: how it is measured, its target, period and weight. */
async function openTile(page: Page, code: string) {
  await tileOf(page, code).locator('button[aria-haspopup="dialog"]').click();
  const window = page.locator(`[data-kpi-window="${code}"]`);
  await expect(window).toBeVisible();
  return window;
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

const talentState = () =>
  localSql(
    `select string_agg(concat_ws(':', code, trim_scale(weight), active), ' ' order by code)
     from public.kpi_definitions where role = 'talent' and weight is not null;`,
    {},
  );
const targetsOf = (code: string, scope: string) =>
  localSql(
    `select string_agg(concat_ws(':', trim_scale(target_value), trim_scale(baseline_value)), ' ' order by effective_from)
     from public.kpi_targets where kpi_code = :'code' and scope_type = :'scope' and created_by::text like 'e2e64000-%';`,
    { code, scope },
  );

test.describe("F19 KPIs, targets and weights", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    removeData();
    for (const who of [...EVERYONE].reverse()) unlink(who);
    for (const who of EVERYONE) addFixture(who);
    addMeasurements();
    addProject();
  });
  test.afterAll(() => {
    removeData();
    for (const who of [...EVERYONE].reverse()) unlink(who);
  });

  test("weights and a target make a KPI count from this week on; an old form does not overwrite", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const head = await newPage(browser);
    const talent = await newPage(browser);
    await signInAndLink(head, request, HEAD);
    await signInAndLink(talent, request, TALENT);

    // 1. Nothing is set: tracking only, with its period and no target.
    await talent.goto("/kpis");
    const tile = tileOf(talent, "TAL-01");
    await expect(tile.getByText("50%", { exact: true })).toBeVisible();
    await expect(tile.getByText("1 of 2", { exact: true })).toBeVisible();
    await expect(tile.getByText("Live", { exact: true })).toBeVisible();
    const first = await openTile(talent, "TAL-01");
    await expect(first.getByText("Tracking only")).toBeVisible();
    await expect(first.getByText(/still running/)).toBeVisible();
    await expect(first.getByText("Down from 75%")).toBeVisible();
    await expect(first.getByText(/No target/)).toBeVisible();
    await expectNoAxeViolations(talent, "the window of a KPI tile");
    await talent.keyboard.press("Escape");
    await expect(first).toBeHidden();
    await expect(
      tileOf(talent, "TAL-02").getByText("Not measured yet"),
    ).toBeVisible();
    await expect(
      talent.getByRole("link", { name: "Targets and weights" }),
    ).toHaveCount(0);
    await expectNoAxeViolations(talent, "/kpis");

    // 2. Weights: 90 is refused with the sum, 100 is saved in one go.
    await head.goto("/kpis?tab=targets&for=role:talent");
    await expect(head.getByLabel("Targets for", { exact: true })).toHaveValue(
      "role:talent",
    );
    const weights = head.getByRole("form", { name: /^Weights of/ });
    await weights.getByLabel(/^TAL-01 /).fill("60");
    await weights.getByLabel(/^TAL-02 /).fill("30");
    await expect(
      weights.getByText("The weights add up to 90 of 100."),
    ).toBeVisible();
    await weights.getByRole("button", { name: "Save weights" }).click();
    await expect(weights.getByRole("alert")).toContainText(
      "The weights add up to 90. They have to add up to exactly 100",
    );
    await weights.getByLabel(/^TAL-02 /).fill("40");
    await weights.getByRole("button", { name: "Save weights" }).click();
    await expect.poll(talentState).toBe("TAL-01:60:f TAL-02:40:f");

    // 3. It cannot count without a target; with target and baseline it does.
    const row = head.locator('[data-target-row="TAL-01"]');
    const start = row.getByRole("button", { name: /^Start counting/ });
    await start.click();
    await expect(row.getByRole("alert")).toContainText(
      "Set a target and a baseline",
    );
    const older = await head.context().newPage();
    await older.goto("/kpis?tab=targets&for=role:talent");
    await row.getByText("Set a target", { exact: true }).click();
    const target = row.getByRole("form", { name: /^Target of/ });
    await target.getByLabel("Target in percent", { exact: true }).fill("80");
    await target.getByLabel("Baseline in percent", { exact: true }).fill("70");
    await target.getByRole("button", { name: "Save target" }).click();
    await expect.poll(() => targetsOf("TAL-01", "role")).toBe("80:70");
    await start.click();
    await expect.poll(talentState).toBe("TAL-01:60:t TAL-02:40:f");
    await expect(row.getByText("Counts", { exact: true })).toBeVisible();

    // 4. The tab that was open before does not overwrite the new target.
    const olderRow = older.locator('[data-target-row="TAL-01"]');
    await olderRow.getByText("Set a target", { exact: true }).click();
    const olderForm = olderRow.getByRole("form", { name: /^Target of/ });
    // Checked here, where nothing was pressed yet: a button that is just off is still fading.
    await expectNoAxeViolations(older, "/kpis?tab=targets");
    await olderForm.getByLabel("Target in percent", { exact: true }).fill("10");
    await olderForm.getByRole("button", { name: "Save target" }).click();
    await expect(olderForm.getByRole("alert")).toContainText(
      "Somebody else changed this",
    );
    expect(targetsOf("TAL-01", "role")).toBe("80:70");

    // 5. This week is judged; last week stays what it was.
    await talent.reload();
    await expect(tile.getByText("Below target so far")).toBeVisible();
    const judged = await openTile(talent, "TAL-01");
    await expect(
      judged.getByText(/Target at least 80% · weight 60/),
    ).toBeVisible();
    await talent.keyboard.press("Escape");
    await expect(judged).toBeHidden();
    await talent.getByRole("link", { name: "Last finished period" }).click();
    await expect(talent).toHaveURL(/period=finished/);
    await expect(tile.getByText("75%", { exact: true })).toBeVisible();
    // The tile of last week leads to last week, not to the running one.
    const last = await openTile(talent, "TAL-01");
    await expect(last.getByText("Tracking only")).toBeVisible();
    await last.getByRole("link", { name: /^What / }).click();
    await expect(talent).toHaveURL(
      (url) =>
        url.pathname === `/kpis/TAL-01/person/${TALENT.person}` &&
        url.searchParams.get("period") === "finished",
    );
    const number = talent.getByRole("region", { name: "The number" });
    await expect(number.getByText("75%", { exact: true })).toBeVisible();
    await talent
      .getByRole("navigation", { name: "Which period" })
      .getByRole("link", { name: "Latest period" })
      .click();
    await expect(number.getByText("50%", { exact: true })).toBeVisible();
    await expect(
      talent.getByRole("table", { name: /period by period/ }).getByRole("row", {
        name: /50%/,
      }),
    ).toContainText("80%");
    await expectFitsPhone(talent, "/kpis");
    await expectFitsPhone(head, "/kpis?tab=targets&for=role:talent");
  });

  test("one KPI: formula, who fills it, records, periods and its remark; money is not shown to HR; a milestone outside AI and Tech", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    const lead = await newPage(browser);
    const member = await newPage(browser);
    const hr = await newPage(browser);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(member, request, MEMBER);
    await signInAndLink(hr, request, HR);

    // 1. The Team Lead opens their person's scorecard from the picker.
    await lead.goto(`/kpis?person=${LEAD.person}`);
    await lead
      .getByLabel("Scorecard of", { exact: true })
      .selectOption(`person:${MEMBER.person}`);
    await lead.getByRole("button", { name: "Show", exact: true }).click();
    await expect(
      lead.getByRole("heading", {
        level: 1,
        name: `${MEMBER.display}'s scorecard`,
      }),
    ).toBeVisible();
    const tile = tileOf(lead, "EMP-01");
    await expect(tile.getByText("Data incomplete")).toBeVisible();
    const window = await openTile(lead, "EMP-01");
    await expect(window.getByText("Tracking only")).toBeVisible();
    await window.getByRole("link", { name: /^What / }).click();
    const path = `/kpis/EMP-01/person/${MEMBER.person}`;
    await expect(lead).toHaveURL((url) => url.pathname === path);

    // 2. What it is made of.
    await expect(
      lead.getByRole("table", { name: /and who fills it$/ }),
    ).toContainText("Team Lead");
    await expect(
      lead.getByRole("table", { name: /period by period/ }),
    ).toContainText("40%");
    await expect(lead.getByRole("img", { name: /2 periods/ })).toBeVisible();
    await expect(
      seen(
        lead.getByText(/1 of these you may not open, so they are only counted/),
      ),
    ).toBeVisible();
    await expect(
      seen(lead.getByText(/Some records were left out/)),
    ).toBeVisible();
    await expectNoAxeViolations(lead, "/kpis/[code]");
    await expectFitsPhone(lead, path);

    // 3. A question on this KPI: the link in the notification opens it here.
    await lead.goto(path);
    await lead.locator('[data-badge^="kpi|"]').first().click();
    const chat = lead.getByRole("dialog", {
      name: new RegExp(`· ${MEMBER.display}$`),
    });
    await chat.getByRole("radio", { name: "Question" }).click();
    const box = chat.getByRole("textbox", { name: /^(Message|New remark)$/ });
    await box.fill("E2E64 what held this up?");
    await box.press("Enter");
    await expect(chat.locator('[data-own="true"]')).toContainText(
      "E2E64 what held this up?",
    );
    const link = localSql(
      `select link_path || '?' || link_query from public.notifications
       where recipient_id = :'person' and kind = 'remark_assigned';`,
      { person: MEMBER.person },
    );
    expect(link.startsWith(`${path}?thread=`)).toBe(true);
    await member.goto(link);
    await expect(
      member.getByRole("dialog").getByText("E2E64 what held this up?"),
    ).toBeVisible();
    await expect(member).toHaveURL((url) => url.pathname === path);

    // 4. The Team Lead sets a target for this person, not for themself.
    await lead.goto(`/kpis?tab=targets&for=person:${MEMBER.person}`);
    const row = lead.locator('[data-target-row="EMP-01"]');
    await expect(
      row.getByRole("button", { name: /^Start counting/ }),
    ).toHaveCount(0);
    await row.getByText("Set a target", { exact: true }).click();
    const target = row.getByRole("form", { name: /^Target of/ });
    await target
      .getByLabel("Target in percent", { exact: true })
      .fill("ninety");
    await target.getByRole("button", { name: "Save target" }).click();
    await expect(target).toContainText("Use a number");
    await target.getByLabel("Target in percent", { exact: true }).fill("90");
    await target.getByRole("button", { name: "Save target" }).click();
    await expect.poll(() => targetsOf("EMP-01", "person")).toBe("90");
    await expect(
      lead.locator(`option[value="person:${LEAD.person}"]`),
    ).toHaveCount(0);

    // 5. Nobody else's scorecard for the member; no money for HR.
    await member.goto(`/kpis?person=${LEAD.person}`);
    await expect(
      member.getByRole("heading", {
        name: "You do not have access to this scorecard",
      }),
    ).toBeVisible();
    await hr.goto(`/kpis/FND-04/unit/${agencyUnit()}`);
    await expect(
      hr.getByText("Not shown to you", { exact: true }),
    ).toBeVisible();
    await expect(hr.getByText("₹5,50,000")).toHaveCount(0);

    // 6. A milestone on a project outside AI and Tech, for whoever may.
    await lead.goto(`/projects/${PROJECT.code}`);
    await lead.getByText("Add a milestone", { exact: true }).first().click();
    const milestone = form(lead, "Add a milestone");
    await milestone.getByLabel("Milestone", { exact: true }).fill("E2E64 Live");
    await milestone.getByLabel("Due", { exact: true }).fill("2030-01-15");
    await milestone.getByRole("button", { name: "Add milestone" }).click();
    await expect(
      lead.getByRole("table", { name: "Milestones, earliest first" }),
    ).toContainText("E2E64 Live");
    await expectFitsPhone(lead, `/projects/${PROJECT.code}`);
    await member.goto(`/projects/${PROJECT.code}`);
    await expect(
      member.getByRole("heading", { level: 2, name: "Milestones" }),
    ).toBeVisible();
    await expect(form(member, "Add a milestone")).toHaveCount(0);
  });

  test("Performance: the Business Head sees the score of a person, the Team Lead the people without a trace of it, the person neither", async ({
    browser,
    request,
  }) => {
    test.setTimeout(240_000);
    // What a nightly run would have written: 80, 90, 90 and 75%, and less in the 30 days before.
    localSql(
      `insert into kpi.people_work (person_id, part, from_day, to_day, tasks_due, closure_num, closure_den, on_time_num, updates_num, updates_den, quality_num, quality_den, unknown)
       select :'member'::uuid, v.part, work.local_date(now()) - v.ago, work.local_date(now()) - v.ago + 29, 10, 40, 50, v.o, 18, 20, 3, 4, 0
       from (values ('now', 30, 9), ('before', 60, 8)) v(part, ago, o)
       on conflict (person_id, part) do nothing;
       update public.people set daily_update_required = true where id = :'member';`,
      { member: MEMBER.person },
    );
    const head = await newPage(browser);
    const lead = await newPage(browser);
    const member = await newPage(browser);
    await signInAndLink(head, request, HEAD);
    await signInAndLink(lead, request, LEAD);
    await signInAndLink(member, request, MEMBER);
    const rowOf = (page: Page) =>
      seen(page.locator(`[data-person-row="${MEMBER.person}"]`));

    // 1. The Business Head: the score, its trend and the note how it is made.
    await head.goto("/kpis");
    await expect(
      head.getByRole("heading", { level: 1, name: "Performance" }),
    ).toBeVisible();
    await expect(rowOf(head).getByText("84", { exact: true })).toBeVisible();
    await expect(rowOf(head).getByText("Up 3 points")).toBeVisible();
    await expect(rowOf(head)).toContainText("18 of 20");
    await expect(head.getByText(/^Score = 30% task closure/)).toBeVisible();
    await expectNoAxeViolations(head, "/kpis, the table with scores");

    // 2. A row opens in place, with the person's own KPIs.
    await rowOf(head).getByRole("link", { name: MEMBER.display }).click();
    await expect(head).toHaveURL(
      (url) => url.searchParams.get("open") === MEMBER.person,
    );
    await expect(
      head.getByRole("heading", { name: "Employee scorecard" }),
    ).toBeVisible();
    await expect(tileOf(head, "EMP-09")).toBeVisible();
    await expectFitsPhone(head, `/kpis?open=${MEMBER.person}`);

    // 3. The Team Lead: tasks, today's update and the review; no score, and none of the rates it is made of.
    await lead.goto("/kpis?sort=-score");
    await expect(rowOf(lead)).toBeVisible();
    await expect(rowOf(lead)).not.toContainText(/84|18 of 20|%/);
    await expect(
      lead.getByRole("columnheader", {
        name: /^(Score|Task closure|On time|Daily updates|Quality)/,
      }),
    ).toHaveCount(0);
    await expect(lead.getByText(/Average score|Below 75/)).toHaveCount(0);

    // 4. The person: their own KPIs, no table.
    await member.goto("/kpis");
    await expect(
      member.getByRole("heading", { level: 1, name: "Your scorecard" }),
    ).toBeVisible();
    await expect(tileOf(member, "EMP-08")).toBeVisible();
    await expect(member.getByText(/Average score|84/)).toHaveCount(0);
    await expect(member.locator('[data-kpi-tile^="SEO-"]')).toHaveCount(0);
    await expectFitsPhone(member, "/kpis");
  });
});
