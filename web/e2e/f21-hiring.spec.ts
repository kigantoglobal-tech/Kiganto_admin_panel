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

// P4-T07 (docs/02 F21 hiring, docs/04 §3 note 9), against local Supabase:
// 1. A Team Lead raises a requisition that a capacity alert filled in, and cannot approve it. The Business
//    Head approves it.
// 2. Talent opens it, adds a candidate and moves them to the hiring Team Lead, who accepts them for an
//    interview. The Team Lead never gets the email.
// 3. Talent books the interview with the Team Lead and HR: a meeting without the candidate's name. HR reads
//    the Team Lead's feedback only after sending their own.
// 4. The offer, the answer and the joining day, as HR records them.
// 5. An employee gets no hiring page and no name, also not on the calendar.
// 6. Every page passes axe and does not scroll sideways at 375 px, with one very long word in the name.
//
// Settings (names only), as f21-people.spec.ts: NEXT_PUBLIC_SUPABASE_URL (local only),
// NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD, E2E_DATABASE_URL
// (local only), E2E_PSQL (optional).
//
// People: five fixtures made for this file (e2e67000-...), in their own department. Cleanup: the accounts are
// unlinked and deleted, the people marked as left, the alert cleared, the meetings and requisitions cancelled
// and the candidates' details cleared; nothing is deleted from a business table (G-17). Fictional data only,
// addresses end in .test (G-13); never salary, bank, PAN or Aadhaar.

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
  id: `e2e67000-0000-4000-8000-00000000000${n}`,
  email: `e2e67.${key}@kigantoglobal.test`,
  name: `E2E67 ${key}`,
  role,
});
const HEAD = fixture(1, "head", "business_head");
const HR = fixture(2, "hr", "hr");
const LEAD = fixture(3, "lead", "team_lead");
const TALENT = fixture(4, "talent", "talent");
const EMPLOYEE = fixture(5, "employee", "employee");
const PEOPLE = [HEAD, HR, LEAD, TALENT, EMPLOYEE];
const DESK = { code: "e2e67_desk", name: "E2E67 desk" };

const RUN = Date.now().toString(36);
const ROLE = `E2E67 editor ${RUN}`;
/** One word that fits no phone. */
const CANDIDATE = `E2E67cand${"x".repeat(60)}${RUN}`;
const EMAIL = `e2e67.cand.${RUN}@example.test`;
const LEAD_WORDS = `E2E67 good reel ${RUN}`;
const HR_WORDS = `E2E67 calm and clear ${RUN}`;

/** A day in India, `offset` days from today. */
const day = (offset: number) =>
  new Date(Date.now() + 330 * 60_000 + offset * 86_400_000)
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
    [LEAD.id]: HEAD.id,
    [TALENT.id]: HEAD.id,
    [EMPLOYEE.id]: LEAD.id,
  };
  for (const who of PEOPLE)
    localSql(
      `insert into public.people (id, work_email, full_name, display_name, role, unit_id, department_id,
                                  manager_id, employment_status, working_days, designation)
       select :'id', :'email', :'name', :'name', :'role', d.unit_id, d.id,
              coalesce(nullif(:'manager', '')::uuid,
                       (select f.id from public.people f where f.role = 'founder' and f.employment_status = 'active'
                        order by f.created_at limit 1)),
              'active', '{1,2,3,4,5,6}', 'E2E67 editor'
       from public.departments d where d.code = :'code'
       on conflict (id) do update set employment_status = 'active', exit_on = null, auth_user_id = null;`,
      { ...who, manager: manager[who.id] ?? "", code: DESK.code },
    );
}

/** The episode a rule run would raise for the employee; the engine itself is tested in pgTAP. */
function raiseCapacityAlert() {
  localSql(
    `insert into public.alerts (rule_code, dedupe_key, record_type, record_id, department_id, owner_id, severity,
                                title, detail, link_path)
     select 'capacity_overload', 'capacity_overload:' || :'person', 'person', :'person', d.id, :'lead', 'low',
            'Person overloaded: ' || :'name', 'Open work has been above 120% of the weekly capacity for 2 weeks.',
            '/people/' || :'person'
     from public.departments d where d.code = :'code';`,
    {
      person: EMPLOYEE.id,
      name: EMPLOYEE.name,
      lead: LEAD.id,
      code: DESK.code,
    },
  );
}

/** Also at the start: an earlier try may have stopped halfway. */
function tidyUp() {
  localSql(
    `update public.alerts set state = 'auto_resolved', resolved_at = now()
      where record_id::text like 'e2e67000-%' and state in ('open', 'acknowledged', 'snoozed');
     update public.meetings set status = 'cancelled' where organizer_id::text like 'e2e67000-%' and status = 'scheduled';
     select count(private.clear_candidate(c.id)) from public.candidates c join public.requisitions r on r.id = c.requisition_id
      where r.requested_by::text like 'e2e67000-%';
     update public.requisitions set status = 'cancelled', closed_at = now()
      where requested_by::text like 'e2e67000-%' and status <> 'cancelled';`,
    {},
  );
}

function unlink(who: Person) {
  localSql(
    `update public.people set auth_user_id = null where id = :'person';
     delete from auth.identities where provider_id like 'e2e67-%'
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
     values ('e2e67-' || :'user', :'user'::uuid,
             jsonb_build_object('iss', 'https://accounts.google.com', 'sub', 'e2e67-' || :'user',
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

async function fits(page: Page, where: string) {
  await expectNoAxeViolations(page, where);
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

/** The chip in the page's header. */
const chip = (page: Page, word: string) =>
  page.locator("header").getByText(word, { exact: true });

/** One step on the candidate page; `more` fills what the step asks for. */
async function moveTo(
  page: Page,
  to: string,
  more: (form: Locator) => Promise<void> = async () => {},
) {
  const form = page.getByRole("form", { name: "Move the candidate" });
  const step = form.getByLabel("Move to", { exact: true });
  const move = form.getByRole("button", { name: "Move", exact: true });
  // The page may still be waking up: a choice made before that is not seen, and the button stays off.
  await expect(async () => {
    await step.selectOption("");
    await step.selectOption({ label: to });
    await expect(move).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await more(form);
  await move.click();
  await expect(chip(page, to)).toBeVisible();
}

test.describe("P4-T07 hiring (F21)", () => {
  test.skip(
    !ready,
    "needs Supabase, KIGANTO_TEST_SIGN_IN=on, E2E_TEST_PASSWORD and the local E2E_DATABASE_URL",
  );

  test.beforeAll(() => {
    makeFixtures();
    tidyUp();
    raiseCapacityAlert();
  });
  test.afterAll(() => {
    tidyUp();
    for (const who of PEOPLE) unlink(who);
    localSql(
      `update public.people set employment_status = 'exited' where id::text like 'e2e67000-%';`,
      {},
    );
  });

  test("from a capacity alert to the day someone joins", async ({
    browser,
  }) => {
    test.setTimeout(420_000);

    // 1. The requisition, filled in from the alert, without who is overloaded.
    const lead = await signInAs(browser, LEAD);
    await lead.goto("/hiring");
    await expect(
      lead.getByRole("heading", { level: 1, name: "Hiring", exact: true }),
    ).toBeVisible();
    await lead
      .getByRole("link", { name: `Raise a requisition for ${DESK.name}` })
      .click();
    const raise = lead.getByRole("form", { name: "Raise a requisition" });
    await expect(raise.getByLabel("Role", { exact: true })).toHaveValue(
      "E2E67 editor",
    );
    const why = raise.getByLabel("Why this hire is needed");
    await expect(why).toHaveValue(
      `Capacity alert for 1 person in ${DESK.name}: Open work has been above 120% of the weekly capacity for 2 weeks.`,
    );
    await expect(why).not.toHaveValue(new RegExp(EMPLOYEE.name));
    await fits(lead, "new requisition");
    await raise.getByLabel("Role", { exact: true }).fill(ROLE);
    await raise.getByLabel("Skills needed").fill("Expected CTC 6 LPA");
    await raise.getByRole("button", { name: "Send for approval" }).click();
    await expect(
      raise.getByText("Salary does not go in the panel. Leave it out.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(raise.getByLabel("Role", { exact: true })).toHaveValue(ROLE);
    await raise.getByLabel("Skills needed").fill("Premiere");
    await raise.getByRole("button", { name: "Send for approval" }).click();
    await expect(lead).toHaveURL(/\/hiring\/[0-9a-f-]{36}$/);
    const requisition = new URL(lead.url()).pathname;
    await expect(chip(lead, "Waiting for approval")).toBeVisible();
    await expect(lead.getByRole("button", { name: /^Approve/ })).toHaveCount(0);

    // The Business Head approves.
    const head = await signInAs(browser, HEAD);
    await head.goto(requisition);
    await fits(head, "requisition to approve");
    await head.getByRole("button", { name: `Approve, ${ROLE}` }).click();
    await expect(chip(head, "Approved")).toBeVisible();
    await expect(head.locator("[data-event]")).toHaveCount(2);

    // 2. Talent opens it and adds a candidate.
    const talent = await signInAs(browser, TALENT);
    await talent.goto(requisition);
    await talent.getByRole("button", { name: `Open, ${ROLE}` }).click();
    await expect(chip(talent, "Open")).toBeVisible();
    await talent.getByText("Add a candidate", { exact: true }).click();
    const add = talent.getByRole("form", { name: "Add a candidate" });
    await add.getByLabel("Name", { exact: true }).fill(CANDIDATE);
    await add.getByLabel("Email", { exact: true }).fill(EMAIL);
    await add.getByLabel("Agreed on", { exact: true }).fill(day(0));
    await add.getByRole("button", { name: "Add candidate" }).click();
    await expect(add.getByText("Added.", { exact: true })).toBeVisible();
    await fits(talent, "requisition with a candidate");
    await talent.getByRole("link", { name: CANDIDATE, exact: true }).click();
    await expect(talent).toHaveURL(/\/hiring\/candidates\/[0-9a-f-]{36}$/);
    const candidate = new URL(talent.url()).pathname;
    await expect(talent.getByText(EMAIL, { exact: true })).toBeVisible();
    await moveTo(talent, "Screened");

    // The first page: how many are at which step, and the next step in the row.
    await talent.goto("/hiring");
    const funnel = talent
      .getByRole("table", { name: "Requisitions by step" })
      .getByRole("row")
      .filter({ hasText: ROLE });
    await expect(funnel.locator('[data-l="Sourced"]')).toHaveText("1");
    const inList = talent
      .getByRole("table", { name: "Candidates and their stage" })
      .getByRole("row")
      .filter({ hasText: CANDIDATE });
    await fits(talent, "hiring");
    await inList
      .getByRole("button", { name: `Move to Shortlisted, ${CANDIDATE}` })
      .click();
    await expect(inList).toHaveAttribute("data-stage", "shortlisted");
    await expect(funnel.locator('[data-l="Shortlisted"]')).toHaveText("1");
    await talent.goto(candidate);
    await expect(chip(talent, "Shortlisted")).toBeVisible();
    await moveTo(talent, "Submitted");

    // The board.
    await talent.goto("/hiring?tab=candidates");
    await expect(
      talent
        .locator('[data-stage="submitted"]')
        .getByRole("link", { name: CANDIDATE, exact: true }),
    ).toBeVisible();
    await fits(talent, "candidate board");
    await talent.goto("/hiring?tab=candidates&view=list");
    await expect(
      talent.getByRole("table", { name: "Candidates and their stage" }),
    ).toContainText(CANDIDATE);
    await fits(talent, "candidate list");

    // The Team Lead was told without a name, and is never sent the email.
    expect(
      localSql(
        `select count(*) filter (where title like 'A candidate is ready for you%') || ' ' ||
                count(*) filter (where concat_ws(' ', title, body, link_path, link_query) like '%' || :'name' || '%')
         from public.notifications where recipient_id::text like 'e2e67000-%';`,
        { name: CANDIDATE },
      ),
    ).toMatch(/^[1-9]\d* 0$/);
    await lead.goto(candidate);
    await expect(
      lead.getByRole("heading", { level: 1, name: CANDIDATE, exact: true }),
    ).toBeVisible();
    expect(await lead.content()).not.toContain(EMAIL);
    await fits(lead, "candidate for the Team Lead");
    await moveTo(lead, "Interview", (form) =>
      form.getByLabel("Hold the interview by").fill(day(5)),
    );

    // 3. The interview: booked by Talent, with the Team Lead and HR.
    const hr = await signInAs(browser, HR);
    await talent.goto(candidate);
    const waiting = talent.locator('[data-interview][data-status="waiting"]');
    await waiting.getByText("Book it", { exact: true }).click();
    const book = waiting.getByRole("form", { name: "Book the interview" });
    await expect(book.getByLabel(EMPLOYEE.name)).toHaveCount(0);
    await book.getByLabel("Starts", { exact: true }).fill(`${day(1)}T11:00`);
    await book.getByLabel("Ends", { exact: true }).fill(`${day(1)}T11:30`);
    await book.getByLabel(LEAD.name, { exact: true }).check();
    await book.getByLabel(HR.name, { exact: true }).check();
    await fits(talent, "booking an interview");
    await book.getByRole("button", { name: "Book the interview" }).click();
    const booked = talent.locator('[data-interview][data-status="scheduled"]');
    await expect(booked).toContainText("Booked");
    await expect(booked).toContainText("Tell the candidate yourself");
    await booked.getByRole("link", { name: "Open in the calendar" }).click();
    await expect(
      talent.getByRole("heading", {
        level: 1,
        name: `Interview: ${ROLE}`,
        exact: true,
      }),
    ).toBeVisible();
    // Loaded anew: after a click the page before is still in the document, unseen, with the name in it.
    await talent.goto(new URL(talent.url()).pathname);
    await expect(
      talent.getByRole("heading", {
        level: 1,
        name: `Interview: ${ROLE}`,
        exact: true,
      }),
    ).toBeVisible();
    expect(await talent.content()).not.toContain(CANDIDATE);
    await expect(
      talent.getByRole("link", { name: "Open the candidate and feedback" }),
    ).toHaveAttribute("href", candidate);

    // The hour passes.
    localSql(
      `update public.meetings set starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour'
       where organizer_id = :'talent' and status = 'scheduled';`,
      { talent: TALENT.id },
    );
    await lead.goto("/hiring?tab=interviews");
    await expect(
      lead.getByText("1 interview waits for your feedback.", { exact: true }),
    ).toBeVisible();
    await fits(lead, "my interviews");
    await lead.getByRole("link", { name: CANDIDATE, exact: true }).click();
    const feedback = async (page: Page, choice: string, words: string) => {
      const form = page.getByRole("form", { name: "Your feedback" });
      await form.getByLabel("Recommendation").selectOption({ label: choice });
      await form.getByLabel("What you saw").fill(words);
      await form.getByRole("button", { name: "Send feedback" }).click();
      await expect(page.getByText(words, { exact: true })).toBeVisible();
    };
    await feedback(lead, "Yes", LEAD_WORDS);
    await hr.goto(candidate);
    await expect(hr.getByText(/You read it after sending yours/)).toBeVisible();
    expect(await hr.content()).not.toContain(LEAD_WORDS);
    await feedback(hr, "Strong yes", HR_WORDS);
    await expect(hr.getByText(LEAD_WORDS, { exact: true })).toBeVisible();
    await fits(hr, "candidate with feedback");

    // 4. The offer, the answer, the day.
    await talent.goto(candidate);
    await moveTo(talent, "Offer");
    await hr.goto(candidate);
    await moveTo(hr, "Accepted", (form) =>
      form.getByLabel("Joins on").fill(day(0)),
    );
    await expect(
      hr.getByRole("link", { name: "Start the joiner sheet" }),
    ).toHaveAttribute("href", "/people?joiner=new");
    await moveTo(hr, "Joined");
    await expect(hr.locator("[data-history]")).toHaveCount(8);

    // 5. Someone without a part in hiring.
    const employee = await signInAs(browser, EMPLOYEE);
    for (const path of ["/hiring", requisition, candidate, "/hiring/new"]) {
      await employee.goto(path);
      await expect(
        employee.getByRole("heading", {
          level: 2,
          name: "Hiring is not shared with you",
          exact: true,
        }),
      ).toBeVisible();
      expect(await employee.content()).not.toContain(CANDIDATE);
    }
    await expect(
      employee.getByRole("link", { name: "Hiring", exact: true }),
    ).toHaveCount(0);
    await fits(employee, "hiring for an employee");
    await employee.goto("/calendar");
    expect(await employee.content()).not.toContain(ROLE);
  });
});
