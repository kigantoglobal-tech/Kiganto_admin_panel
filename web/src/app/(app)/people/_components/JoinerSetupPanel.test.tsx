import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JoinerSheet, PanelOptions } from "./JoinerSetupPanel.data";
import {
  blockingChecks,
  checklistOf,
  defaultsFor,
  domainOk,
  dueText,
  emptyForm,
  isDirectRole,
  formFromRow,
  hasPrivate,
  istLocalToIso,
  isoToIstLocal,
  JOINER_STEPS,
  joinerFormSchema,
  parseChecks,
  PRIVATE_KEYS,
  requestKindsFor,
  rowFromForm,
  scorecardOf,
  suggestDisplayName,
} from "./JoinerSetupPanel.schema";
import {
  AUTOSAVE_MS,
  JoinerSetupPanel,
  suggestedManager,
} from "./JoinerSetupPanel";

const saveJoinerDraft = vi.fn();
const saveJoinerPrivate = vi.fn();
const loadJoinerPrivateStatus = vi.fn();
const checkJoinerEmail = vi.fn();
const createJoiner = vi.fn();
const cancelJoiner = vi.fn();
const tickJoinerItem = vi.fn();
const readJoinerSheet = vi.fn();
vi.mock("./JoinerSetupPanel.actions", () => ({
  saveJoinerDraft: (input: unknown) => saveJoinerDraft(input),
  checkJoinerEmail: (input: unknown) => checkJoinerEmail(input),
  createJoiner: (input: unknown) => createJoiner(input),
  cancelJoiner: (input: unknown) => cancelJoiner(input),
  tickJoinerItem: (input: unknown) => tickJoinerItem(input),
  readJoinerSheet: (input: unknown) => readJoinerSheet(input),
  saveJoinerPrivate: (input: unknown) => saveJoinerPrivate(input),
  loadJoinerPrivateStatus: (input: unknown) => loadJoinerPrivateStatus(input),
}));
const replace = vi.fn();
const refresh = vi.fn();
const push = vi.fn();
// One object for every render, as Next.js has it.
const router = { replace, refresh, push };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams("joiner=x"),
  unstable_rethrow: () => {},
  unstable_isUnrecognizedActionError: () => false,
}));
vi.mock("@/lib/connection", () => ({ checkSession: async () => "ok" }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
}));

// Fictional ids and people (G-13).
const SHEET_ID = "f9100000-0000-4000-8000-000000000001";
const UNIT = "b1000000-0000-4000-8000-000000000001";
const DEPT = "c1000000-0000-4000-8000-000000000001";
const OPTIONS: PanelOptions = {
  units: [{ id: UNIT, name: "Agency", head_person_id: "p3" }],
  departments: [
    {
      id: DEPT,
      code: "social_media",
      name: "Social media",
      unit_id: UNIT,
      lead_person_id: "p9",
    },
  ],
  people: [
    {
      id: "p3",
      name: "Head T.",
      role: "digital_marketing_head",
      department_id: null,
      unit_id: UNIT,
    },
    {
      id: "p9",
      name: "Lead T.",
      role: "team_lead",
      department_id: DEPT,
      unit_id: UNIT,
    },
  ],
  scopes: [],
  tools: [{ code: "laptop", label: "Laptop", owner: "portal_admin" }],
  policies: ["Code of conduct"],
  roleProfiles: [
    {
      role: "team_lead",
      capacity_points_per_week: 12,
      daily_update_required: true,
      kpi_codes: ["TL-01"],
      items: [
        { item: "Laptop ready", owner: "portal_admin", days: 0 },
        { item: "First tasks set", owner: "manager", days: 2 },
      ],
      steps: ["Check your profile"],
    },
    {
      role: "employee",
      capacity_points_per_week: 24,
      daily_update_required: true,
      kpi_codes: ["EMP-01"],
      items: [],
      steps: [],
    },
  ],
  kpis: [
    {
      code: "TL-01",
      name: "Tasks on time",
      role: "team_lead",
      department_code: null,
    },
    {
      code: "SOC-01",
      name: "Posts on schedule",
      role: "team_lead",
      department_code: "social_media",
    },
    {
      code: "ADS-01",
      name: "Accounts within cap",
      role: "team_lead",
      department_code: "performance_ads",
    },
    {
      code: "EMP-01",
      name: "First pass",
      role: "employee",
      department_code: null,
    },
  ],
};
const DOMAIN_OK = {
  code: "domain",
  ok: true,
  blocking: true,
  text: "Domain allowed",
};

function sheetWith(
  blocking: number,
  role: JoinerSheet["form"]["role"] = "team_lead",
): JoinerSheet {
  return {
    id: SHEET_ID,
    status: "draft",
    step: 7,
    form: {
      ...emptyForm(),
      work_email: "new.lead@kigantoglobal.test",
      full_name: "New Lead",
      role,
      department_id: DEPT,
      manager_id: "p3",
      joining_on: "2027-01-04",
    },
    checks: {
      items: [
        {
          code: "domain",
          ok: true,
          blocking: true,
          text: "Domain allowed",
        },
        {
          code: "manager",
          ok: blocking === 0,
          blocking: true,
          text: blocking === 0 ? "Manager set" : "Pick a manager",
        },
      ],
      approvers: [],
      blocking,
      direct: isDirectRole(role),
      sheet_approver_id: isDirectRole(role) ? null : "p2",
      sheet_approver_name: isDirectRole(role) ? null : "Bharat T.",
    },
    personId: null,
    createdPersonAt: null,
    cancelledReason: null,
    updatedAt: "2026-12-24T05:00:00Z",
    approverId: null,
    submittedAt: null,
    decidedAt: null,
    decisionNote: null,
  };
}

beforeEach(() => {
  for (const fn of [
    saveJoinerDraft,
    checkJoinerEmail,
    createJoiner,
    cancelJoiner,
    tickJoinerItem,
    readJoinerSheet,
    saveJoinerPrivate,
    loadJoinerPrivateStatus,
    replace,
    refresh,
    push,
  ]) {
    fn.mockReset();
  }
  checkJoinerEmail.mockResolvedValue({ ok: true, checks: [DOMAIN_OK] });
  saveJoinerDraft.mockResolvedValue({
    ok: true,
    id: SHEET_ID,
    checks: null,
    savedAt: "2026-12-24T05:00:00Z",
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the joiner form schema (security M1)", () => {
  it("has no field for the private step, and refuses one", () => {
    const shape = Object.keys(joinerFormSchema.shape);
    for (const key of PRIVATE_KEYS) expect(shape).not.toContain(key);
    const sneaky = { ...emptyForm(), personal_phone: "+91 00000 11111" };
    expect(joinerFormSchema.safeParse(sneaky).success).toBe(false);
  });

  it("has seven steps and no Google Sheet step or field (P1-T25, panel only)", () => {
    expect(JOINER_STEPS.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(JOINER_STEPS.map((s) => s.key)).toEqual([
      "person",
      "private",
      "job",
      "work",
      "daily",
      "week",
      "review",
    ]);
    expect(Object.keys(joinerFormSchema.shape)).not.toContain("sheet_setup_by");
    const stray = { ...emptyForm(), sheet_setup_by: "hr" };
    expect(joinerFormSchema.safeParse(stray).success).toBe(false);
    expect(rowFromForm(emptyForm(), 9)).not.toHaveProperty("sheet_setup_by");
    expect(rowFromForm(emptyForm(), 9).step).toBe(7);
  });

  it("writes a row whose draft holds no private key", () => {
    const row = rowFromForm(
      {
        ...emptyForm(),
        work_email: " New.Lead@KigantoGlobal.test ",
        full_name: " New Lead ",
        intro_meeting_at: "2027-01-04T10:30",
      },
      3,
    );
    expect(row.work_email).toBe("new.lead@kigantoglobal.test");
    expect(row.full_name).toBe("New Lead");
    expect(row.intro_meeting_at).toBe("2027-01-04T05:00:00.000Z");
    for (const key of PRIVATE_KEYS) expect(row.draft).not.toHaveProperty(key);
    expect(row.draft).toHaveProperty("designation");
  });

  it("reads a saved row field by field, dropping odd values and any private key", () => {
    const form = formFromRow({
      work_email: "a@kigantoglobal.test",
      full_name: "A",
      role: "employee",
      department_id: DEPT,
      manager_id: null,
      joining_on: "2027-01-04",
      tools: ["laptop"],
      policies: null,
      intro_meeting_at: "2027-01-04T05:00:00Z",
      buddy_id: null,
      welcome_note: null,
      draft: {
        designation: "Executive",
        capacity_points_per_week: "lots",
        personal_phone: "+91 00000 11111",
      },
    });
    expect(form.designation).toBe("Executive");
    expect(form.capacity_points_per_week).toBe(20);
    // Panel only (P1-T25): the form has no Google Sheet choice.
    expect(form).not.toHaveProperty("sheet_setup_by");
    expect(form.intro_meeting_at).toBe("2027-01-04T10:30");
    expect(form).not.toHaveProperty("personal_phone");
  });

  it("converts IST wall time both ways", () => {
    expect(istLocalToIso("2027-01-04T00:15")).toBe("2027-01-03T18:45:00.000Z");
    expect(isoToIstLocal("2027-01-03T18:45:00.000Z")).toBe("2027-01-04T00:15");
    expect(istLocalToIso("")).toBeNull();
    expect(isoToIstLocal(null)).toBe("");
  });

  it("suggests a display name and the requests each role may ask for", () => {
    expect(suggestDisplayName("Asha  Rao")).toBe("Asha R.");
    expect(suggestDisplayName("Asha")).toBe("Asha");
    expect(requestKindsFor("team_lead")).toEqual(["department_lead"]);
    expect(requestKindsFor("sales_exec")).toEqual([]);
    // The role gives the units (Q-35): nobody asks for them.
    expect(requestKindsFor("operations_head")).toEqual([]);
    expect(requestKindsFor("")).toEqual([]);
  });

  it("parses the stored checks and lists the ones that block Create", () => {
    const checks = parseChecks({
      items: [
        { code: "a", ok: false, blocking: true, text: "A" },
        { code: "b", ok: false, blocking: false, text: "B" },
        { code: "c", ok: true, blocking: true, text: "C" },
      ],
      approvers: "odd",
      blocking: 1,
    });
    expect(checks?.approvers).toEqual([]);
    expect(blockingChecks(checks).map((c) => c.code)).toEqual(["a"]);
    expect(parseChecks(null)).toBeNull();
  });

  it("knows the roles HR adds alone, and each role's step 5 defaults", () => {
    expect(
      ["employee", "sales_exec", "talent"].every((r) =>
        isDirectRole(r as never),
      ),
    ).toBe(true);
    expect(isDirectRole("team_lead")).toBe(false);
    expect(isDirectRole("finance")).toBe(false);
    expect(isDirectRole("")).toBe(false);
    expect(defaultsFor("team_lead", OPTIONS.roleProfiles)).toEqual({
      capacity_points_per_week: 12,
      daily_update_required: true,
    });
    expect(
      defaultsFor("hr", OPTIONS.roleProfiles).capacity_points_per_week,
    ).toBe(20);
  });

  it("reads the domain check of the typed email, live or saved (security L-1)", () => {
    const saved = {
      email: "a@kigantoglobal.test",
      checks: { items: [DOMAIN_OK], approvers: [], blocking: 0 },
    };
    expect(domainOk("A@kigantoglobal.test ", null, saved)).toBe(true);
    expect(domainOk("b@gmail.test", null, saved)).toBeNull();
    expect(
      domainOk(
        "b@gmail.test",
        { email: "b@gmail.test", checks: [{ ...DOMAIN_OK, ok: false }] },
        saved,
      ),
    ).toBe(false);
  });

  it("knows when private details were typed", () => {
    expect(
      hasPrivate({
        personal_email: "",
        personal_phone: " ",
        date_of_birth: "",
        emergency_contact: "",
      }),
    ).toBe(false);
    expect(
      hasPrivate({
        personal_email: "",
        personal_phone: "+91 00000 11111",
        date_of_birth: "",
        emergency_contact: "",
      }),
    ).toBe(true);
  });
});

describe("the preview of what Create makes", () => {
  it("the scorecard: the role's, a Team Lead's also those of their department", () => {
    const lead = { role: "team_lead" as const, department_id: DEPT };
    expect(scorecardOf(lead, OPTIONS)).toEqual([
      "Tasks on time",
      "Posts on schedule",
    ]);
    expect(scorecardOf({ ...lead, department_id: "" }, OPTIONS)).toEqual([
      "Tasks on time",
    ]);
    expect(
      scorecardOf({ role: "employee", department_id: DEPT }, OPTIONS),
    ).toEqual(["First pass"]);
    // Not read is not "none" (G-10).
    expect(scorecardOf(lead, { ...OPTIONS, kpis: null })).toBeNull();
    expect(scorecardOf(lead, { ...OPTIONS, roleProfiles: [] })).toBeNull();
  });

  it("the checklist: the role's items, one for each tool, and the Google account once", () => {
    const form = { role: "team_lead" as const, tools: ["laptop"] };
    expect(checklistOf(form, OPTIONS)?.map((l) => l.item)).toEqual([
      "Laptop ready",
      "First tasks set",
      "Access: Laptop",
      "Confirm the Google Workspace account exists (IT asked)",
    ]);
    const known = OPTIONS.roleProfiles.map((p) => ({
      ...p,
      items: [
        { item: "Google Workspace account created", owner: "hr", days: 0 },
      ],
    }));
    expect(
      checklistOf(form, { ...OPTIONS, roleProfiles: known })?.map(
        (l) => l.item,
      ),
    ).toEqual(["Google Workspace account created", "Access: Laptop"]);
    expect(checklistOf(form, { ...OPTIONS, roleProfiles: [] })).toBeNull();
    expect([0, 1, 2, -1].map(dueText)).toEqual([
      "Joining day",
      "1 working day after",
      "2 working days after",
      "1 working day before",
    ]);
  });
});

describe("suggestedManager", () => {
  it("suggests the department lead for an employee, the unit head for a Team Lead", () => {
    expect(
      suggestedManager(
        { role: "employee", department_id: DEPT, unit_id: "" },
        OPTIONS,
      ),
    ).toBe("p9");
    expect(
      suggestedManager(
        { role: "team_lead", department_id: DEPT, unit_id: "" },
        OPTIONS,
      ),
    ).toBe("p3");
  });
});

describe("JoinerSetupPanel", () => {
  it("autosaves the form but never sends the private step", async () => {
    vi.useFakeTimers();
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={null}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    expect(
      screen.getByRole("complementary", { name: /New joiner/ }),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Work email/), {
      target: { value: "new.lead@kigantoglobal.test" },
    });
    fireEvent.change(screen.getByLabelText(/Full name/), {
      target: { value: "New Lead" },
    });
    expect(
      (screen.getByLabelText(/Display name/) as HTMLInputElement).value,
    ).toBe("New L.");
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_MS + 10);
    });
    expect(saveJoinerDraft).toHaveBeenCalledTimes(1);
    // The list behind the panel shows the new sheet.
    expect(refresh).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    expect(
      screen.getByText(/Never enter salary, bank, PAN or Aadhaar/),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Personal phone/), {
      target: { value: "+91 00000 11111" },
    });
    fireEvent.change(screen.getByLabelText(/Emergency contact/), {
      target: { value: "Fictional Contact" },
    });
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_MS + 10);
    });
    expect(saveJoinerDraft.mock.calls.length).toBeGreaterThanOrEqual(2);
    for (const [input] of saveJoinerDraft.mock.calls) {
      const text = JSON.stringify(input);
      expect(text).not.toContain("00000 11111");
      expect(text).not.toContain("Fictional Contact");
    }
  });

  it("keeps Create off while a check blocks it, and says why", () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheetWith(1, "employee")}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    const create = screen.getByRole("button", { name: "Create New" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Fix 1 check first")).toBeTruthy();
    expect(screen.getByText(/Pick a manager/)).toBeTruthy();
  });

  it("waits for the save, then sends the private step with Create only", async () => {
    vi.useFakeTimers();
    const sheet = sheetWith(0, "employee");
    saveJoinerDraft.mockResolvedValue({
      ok: true,
      id: SHEET_ID,
      checks: sheet.checks,
      savedAt: "2026-12-24T05:01:00Z",
    });
    createJoiner.mockResolvedValue({
      ok: true,
      personId: "p-new",
      sent: false,
    });
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheet}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    fireEvent.change(screen.getByLabelText(/Personal phone/), {
      target: { value: "+91 00000 11111" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^7 Review/ }));
    const create = screen.getByRole("button", { name: "Create New" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Saving the draft…")).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_MS + 10);
    });
    expect((create as HTMLButtonElement).disabled).toBe(false);
    await act(async () => {
      fireEvent.click(create);
    });
    expect(createJoiner).toHaveBeenCalledWith({
      id: SHEET_ID,
      seen: "2026-12-24T05:01:00Z",
      private: {
        personal_email: "",
        personal_phone: "+91 00000 11111",
        date_of_birth: "",
        emergency_contact: "",
      },
    });
    for (const [input] of saveJoinerDraft.mock.calls) {
      expect(JSON.stringify(input)).not.toContain("00000 11111");
    }
    expect(replace).toHaveBeenCalledWith(`/people?joiner=${SHEET_ID}`, {
      scroll: false,
    });
    expect(refresh).toHaveBeenCalled();
  });

  it("the review names who owns what, and says who is told when", () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheetWith(0)}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    const table = within(
      screen.getByRole("table", { name: "Joiner checklist" }),
    );
    const row = table.getByText("First tasks set").closest("tr");
    expect(row).toHaveTextContent("Head T.");
    expect(row).toHaveTextContent("2 working days after");
    expect(
      within(screen.getByRole("list", { name: "KPI scorecard" }))
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Tasks on time", "Posts on schedule"]);
    // A Team Lead is approved first: nothing is said to happen on Create.
    expect(
      screen.getByText(
        "Everything below happens when Bharat T. approves this sheet.",
      ),
    ).toBeTruthy();
    expect(screen.getAllByText("On the approval").length).toBeGreaterThan(0);
    expect(screen.queryByText("On Create")).toBeNull();
  });

  it("ticks a step only when nothing red is left in it; private details only once typed", () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheetWith(1, "employee")}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    const steps = () =>
      within(screen.getByRole("navigation", { name: "Joiner sheet steps" }))
        .getAllByRole("button")
        .map((b) => /, done$/.test(b.textContent ?? ""));
    // Person is fine, Private is empty, Job lacks a manager.
    expect(steps()).toEqual([true, false, false, true, true, true, false]);
    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    fireEvent.change(screen.getByLabelText(/Personal phone/), {
      target: { value: "+91 00000 11111" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^7 Review/ }));
    expect(steps()[1]).toBe(true);
  });

  it("Next and Back lead the focus to the title of the step", () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={{ ...sheetWith(0, "employee"), step: 6 }}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(
      screen.getByRole("heading", { level: 3, name: "Review" }),
    ).toHaveFocus();
    // The same place under the mouse: Create waits for the save, so a double click does not press it.
    expect(screen.getByRole("button", { name: "Create New" })).toBeDisabled();
  });

  it("shows HR's work only to HR", () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheetWith(0)}
        progress={null}
        canEdit={false}
        privateDetails={false}
        closeHref="/people"
      />,
    );
    expect(screen.getByText(/Only HR fills in joiner sheets/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create New" })).toBeNull();
  });

  it("shows a cancelled sheet with its reason", () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={{
          ...sheetWith(0),
          status: "cancelled",
          cancelledReason: "Offer withdrawn",
        }}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    expect(screen.getByText("Reason: Offer withdrawn")).toBeTruthy();
  });

  it("never stores a work email on a domain that is not allowed (security L-1)", async () => {
    vi.useFakeTimers();
    checkJoinerEmail.mockResolvedValue({
      ok: true,
      checks: [{ ...DOMAIN_OK, ok: false, text: "Use a company domain" }],
    });
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={null}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    fireEvent.change(screen.getByLabelText(/Work email/), {
      target: { value: "someone@gmail.test" },
    });
    fireEvent.change(screen.getByLabelText(/Full name/), {
      target: { value: "Home Address" },
    });
    await act(async () => {
      vi.advanceTimersByTime(600);
    });
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_MS + 10);
    });
    expect(saveJoinerDraft).not.toHaveBeenCalled();
    expect(
      screen.getByText("Not saved: the work email needs an allowed domain"),
    ).toBeTruthy();
  });

  it("sends a Team Lead for approval, without the private step (H-1)", async () => {
    vi.useFakeTimers();
    const sheet = sheetWith(0, "team_lead");
    saveJoinerDraft.mockResolvedValue({
      ok: true,
      id: SHEET_ID,
      checks: sheet.checks,
      savedAt: "2026-12-24T05:01:00Z",
    });
    createJoiner.mockResolvedValue({ ok: true, personId: null, sent: true });
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheet}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    expect(
      screen.getByText(/Create sends this sheet to Bharat T\. to approve/),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create New" })).toBeNull();
    // Panel only (P1-T25): seven steps, and the review names no Google Sheet.
    const steps = screen.getByRole("navigation", {
      name: "Joiner sheet steps",
    });
    expect(within(steps).getAllByRole("button").length).toBe(7);
    expect(screen.queryByText(/google sheet/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    expect(screen.getByText(/You add these after the approval/)).toBeTruthy();
    expect(screen.queryByLabelText(/Personal phone/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^7 Review/ }));
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_MS + 10);
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Send for approval" }),
      );
    });
    expect(createJoiner).toHaveBeenCalledWith({
      id: SHEET_ID,
      seen: "2026-12-24T05:01:00Z",
      private: {
        personal_email: "",
        personal_phone: "",
        date_of_birth: "",
        emergency_contact: "",
      },
    });
    expect(replace).toHaveBeenCalledWith(`/people?joiner=${SHEET_ID}`, {
      scroll: false,
    });
  });

  it("lets the Business Head create any role at once, without a field for the private details (P2-T11)", async () => {
    vi.useFakeTimers();
    const sheet = sheetWith(0, "team_lead");
    saveJoinerDraft.mockResolvedValue({
      ok: true,
      id: SHEET_ID,
      checks: sheet.checks,
      savedAt: "2026-12-24T05:01:00Z",
    });
    createJoiner.mockResolvedValue({ ok: true, personId: "p9", sent: false });
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheet}
        progress={null}
        canEdit
        privateDetails={false}
        closeHref="/people"
      />,
    );
    expect(screen.queryByText(/to approve/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    expect(screen.getByText(/HR adds the private details after/)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^7 Review/ }));
    await act(async () => {
      vi.advanceTimersByTime(AUTOSAVE_MS + 10);
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create New" }));
    });
    expect(createJoiner).toHaveBeenCalledWith({
      id: SHEET_ID,
      seen: "2026-12-24T05:01:00Z",
      private: {
        personal_email: "",
        personal_phone: "",
        date_of_birth: "",
        emergency_contact: "",
      },
    });
  });

  it("shows a sheet waiting for approval as frozen, with its approver", () => {
    render(
      <JoinerSetupPanel
        options={{
          ...OPTIONS,
          people: [
            ...OPTIONS.people,
            {
              id: "p2",
              name: "Bharat T.",
              role: "business_head",
              department_id: null,
              unit_id: UNIT,
            },
          ],
        }}
        sheet={{
          ...sheetWith(0),
          status: "submitted",
          approverId: "p2",
          submittedAt: "2026-12-24T05:00:00Z",
        }}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    expect(screen.getByText(/Sent to Bharat T\. for approval/)).toBeTruthy();
    expect(screen.queryByLabelText(/Work email/)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Cancel this joiner sheet" }),
    ).toBeTruthy();
  });

  it("shows the approver's note on a declined sheet", () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={{ ...sheetWith(0), decisionNote: "Check the joining date" }}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    expect(screen.getByText(/Check the joining date/)).toBeTruthy();
  });

  it("saves what is pending before Save and close (QA D-2)", async () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheetWith(0, "employee")}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^1 Person/ }));
    fireEvent.change(screen.getByLabelText(/^Location/), {
      target: { value: "Pune" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save and close" }));
    });
    expect(saveJoinerDraft).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(saveJoinerDraft.mock.calls[0])).toContain("Pune");
    expect(replace).toHaveBeenCalledWith("/people", { scroll: false });
  });

  it("warns before typed private details are lost on close (QA D-2)", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheetWith(0, "employee")}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    fireEvent.change(screen.getByLabelText(/Personal phone/), {
      target: { value: "+91 00000 11111" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Close the panel" }));
    });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();
  });

  it("takes step 5 from the role profile and keeps the lead request on their own department (QA L-1, L-2)", async () => {
    const DEPT2 = "c1000000-0000-4000-8000-000000000002";
    render(
      <JoinerSetupPanel
        options={{
          ...OPTIONS,
          departments: [
            ...OPTIONS.departments,
            {
              id: DEPT2,
              code: "seo",
              name: "Seo",
              unit_id: UNIT,
              lead_person_id: null,
            },
          ],
        }}
        sheet={{
          ...sheetWith(0, "employee"),
          form: {
            ...sheetWith(0, "employee").form,
            capacity_points_per_week: 24,
          },
        }}
        progress={null}
        canEdit
        privateDetails
        closeHref="/people"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^3 Job/ }));
    fireEvent.change(screen.getByLabelText(/^Role/), {
      target: { value: "team_lead" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^4 Work setup/ }));
    fireEvent.click(
      screen.getByLabelText(/Make them the lead of Social media/),
    );
    fireEvent.click(screen.getByRole("button", { name: /^3 Job/ }));
    fireEvent.change(screen.getByLabelText(/^Department/), {
      target: { value: DEPT2 },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save and close" }));
    });
    const sent = saveJoinerDraft.mock.calls.at(-1)?.[0] as {
      form: { capacity_points_per_week: number; requests: unknown[] };
    };
    expect(sent.form.capacity_points_per_week).toBe(12);
    expect(sent.form.requests).toEqual([
      { kind: "department_lead", scope_id: DEPT2 },
    ]);
  });

  const panel = (sheet: JoinerSheet | null) => (
    <JoinerSetupPanel
      options={OPTIONS}
      sheet={sheet}
      progress={null}
      canEdit
      privateDetails
      closeHref="/people"
    />
  );
  const typeLocation = async (value: string) => {
    fireEvent.change(screen.getByLabelText(/^Location/), { target: { value } });
    await act(async () => vi.advanceTimersByTime(AUTOSAVE_MS + 10));
  };
  const sent = (n: number) =>
    saveJoinerDraft.mock.calls.at(n)?.[0] as Record<string, unknown>;

  it("each save names the version of the one before, also after the page was read again", async () => {
    vi.useFakeTimers();
    const sheet = { ...sheetWith(0, "employee"), step: 1 };
    const { rerender } = render(panel(sheet));
    saveJoinerDraft.mockResolvedValue({
      ok: true,
      id: SHEET_ID,
      checks: null,
      savedAt: "2026-12-24T05:02:00.123456+00:00",
    });
    await typeLocation("Pune");
    expect(sent(-1)).toMatchObject({ seen: sheet.updatedAt });
    // Somebody else saved since: the refresh brings their version, not to this form.
    rerender(panel({ ...sheet, updatedAt: "2026-12-24T06:00:00Z" }));
    await typeLocation("Delhi");
    expect(sent(-1)).toMatchObject({
      seen: "2026-12-24T05:02:00.123456+00:00",
    });
    expect(sent(-1)).not.toHaveProperty("unsure");
  });

  it("a sheet changed meanwhile: says so, keeps what was typed, saves nothing until the new values are loaded", async () => {
    vi.useFakeTimers();
    const sheet = { ...sheetWith(0, "employee"), step: 1 };
    render(panel(sheet));
    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    fireEvent.change(screen.getByLabelText(/Personal phone/), {
      target: { value: "+91 00000 11111" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^1 Person/ }));
    saveJoinerDraft.mockResolvedValue({
      ok: false,
      conflict: true,
      message: "Isha T. changed this sheet.",
    });
    await typeLocation("Pune");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Isha T. changed this sheet.",
    );
    const before = saveJoinerDraft.mock.calls.length;
    await typeLocation("Pune office");
    expect(saveJoinerDraft).toHaveBeenCalledTimes(before);
    expect(screen.getByLabelText(/^Location/)).toHaveValue("Pune office");
    fireEvent.click(screen.getByRole("button", { name: /^7 Review/ }));
    expect(screen.getByRole("button", { name: "Create New" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^1 Person/ }));

    readJoinerSheet.mockResolvedValue({
      ok: true,
      sheet: {
        ...sheet,
        updatedAt: "2026-12-24T06:00:00.111111+00:00",
        form: { ...sheet.form, location: "Mumbai" },
      },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Load the new values" }),
      );
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText(/^Location/)).toHaveValue("Mumbai");
    saveJoinerDraft.mockResolvedValue({
      ok: true,
      id: SHEET_ID,
      checks: null,
      savedAt: "2026-12-24T06:05:00.222222+00:00",
    });
    await typeLocation("Goa");
    expect(sent(-1)).toMatchObject({
      seen: "2026-12-24T06:00:00.111111+00:00",
    });
    // The private step was not part of it.
    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    expect(screen.getByLabelText(/Personal phone/)).toHaveValue(
      "+91 00000 11111",
    );
  });

  it("a save without an answer is told to the next one, which may find its own change", async () => {
    vi.useFakeTimers();
    render(panel({ ...sheetWith(0, "employee"), step: 1 }));
    saveJoinerDraft.mockRejectedValueOnce(new Error("offline"));
    await typeLocation("Pune");
    await typeLocation("Delhi");
    expect(sent(-1)).toMatchObject({ unsure: true });
    await typeLocation("Goa");
    expect(sent(-1)).not.toHaveProperty("unsure");
  });

  it("cancels the version that is shown, and says when it is another one now", async () => {
    render(panel({ ...sheetWith(0), status: "submitted", updatedAt: "v1" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Cancel this joiner sheet" }),
    );
    fireEvent.change(screen.getByLabelText("Why is it cancelled?"), {
      target: { value: "Offer withdrawn" },
    });
    cancelJoiner.mockResolvedValue({
      ok: false,
      conflict: true,
      message: "Bharat T. created the person from this sheet.",
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel the sheet" }));
    });
    expect(cancelJoiner).toHaveBeenCalledWith({
      id: SHEET_ID,
      seen: "v1",
      reason: "Offer withdrawn",
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/created the person/);
  });
});
