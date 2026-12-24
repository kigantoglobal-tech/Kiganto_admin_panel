import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JoinerSheet, PanelOptions } from "./JoinerSetupPanel.data";
import {
  blockingChecks,
  emptyForm,
  formFromRow,
  hasPrivate,
  istLocalToIso,
  isoToIstLocal,
  joinerFormSchema,
  parseChecks,
  PRIVATE_KEYS,
  requestKindsFor,
  rowFromForm,
  suggestDisplayName,
} from "./JoinerSetupPanel.schema";
import {
  AUTOSAVE_MS,
  JoinerSetupPanel,
  suggestedManager,
} from "./JoinerSetupPanel";

const saveJoinerDraft = vi.fn();
const checkJoinerEmail = vi.fn();
const createJoiner = vi.fn();
const cancelJoiner = vi.fn();
const tickJoinerItem = vi.fn();
vi.mock("./JoinerSetupPanel.actions", () => ({
  saveJoinerDraft: (input: unknown) => saveJoinerDraft(input),
  checkJoinerEmail: (input: unknown) => checkJoinerEmail(input),
  createJoiner: (input: unknown) => createJoiner(input),
  cancelJoiner: (input: unknown) => cancelJoiner(input),
  tickJoinerItem: (input: unknown) => tickJoinerItem(input),
}));
const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, refresh }),
}));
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
    { id: DEPT, name: "Social media", unit_id: UNIT, lead_person_id: "p9" },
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
};

function sheetWith(blocking: number): JoinerSheet {
  return {
    id: SHEET_ID,
    status: "draft",
    step: 8,
    form: {
      ...emptyForm(),
      work_email: "new.lead@kigantoglobal.test",
      full_name: "New Lead",
      role: "team_lead",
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
    },
    personId: null,
    createdPersonAt: null,
    cancelledReason: null,
    updatedAt: "2026-12-24T05:00:00Z",
  };
}

beforeEach(() => {
  for (const fn of [
    saveJoinerDraft,
    checkJoinerEmail,
    createJoiner,
    cancelJoiner,
    tickJoinerItem,
    replace,
    refresh,
  ]) {
    fn.mockReset();
  }
  checkJoinerEmail.mockResolvedValue({ ok: true, checks: [] });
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
});

describe("the joiner form schema (security M1)", () => {
  it("has no field for the private step, and refuses one", () => {
    const shape = Object.keys(joinerFormSchema.shape);
    for (const key of PRIVATE_KEYS) expect(shape).not.toContain(key);
    const sneaky = { ...emptyForm(), personal_phone: "+91 00000 11111" };
    expect(joinerFormSchema.safeParse(sneaky).success).toBe(false);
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
      sheet_setup_by: "odd",
      draft: {
        designation: "Executive",
        capacity_points_per_week: "lots",
        personal_phone: "+91 00000 11111",
      },
    });
    expect(form.designation).toBe("Executive");
    expect(form.capacity_points_per_week).toBe(20);
    expect(form.sheet_setup_by).toBe("hr");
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
      vi.advanceTimersByTime(AUTOSAVE_MS + 10);
    });
    expect(saveJoinerDraft).toHaveBeenCalledTimes(1);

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
        sheet={sheetWith(1)}
        progress={null}
        canEdit
        closeHref="/people"
      />,
    );
    const create = screen.getByRole("button", { name: "Create" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Fix 1 check first")).toBeTruthy();
    expect(screen.getByText(/Pick a manager/)).toBeTruthy();
  });

  it("waits for the save, then sends the private step with Create only", async () => {
    vi.useFakeTimers();
    const sheet = sheetWith(0);
    saveJoinerDraft.mockResolvedValue({
      ok: true,
      id: SHEET_ID,
      checks: sheet.checks,
      savedAt: "2026-12-24T05:01:00Z",
    });
    createJoiner.mockResolvedValue({ ok: true, personId: "p-new" });
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheet}
        progress={null}
        canEdit
        closeHref="/people"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^2 Private/ }));
    fireEvent.change(screen.getByLabelText(/Personal phone/), {
      target: { value: "+91 00000 11111" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^8 Review/ }));
    const create = screen.getByRole("button", { name: "Create" });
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

  it("shows HR's work only to HR", () => {
    render(
      <JoinerSetupPanel
        options={OPTIONS}
        sheet={sheetWith(0)}
        progress={null}
        canEdit={false}
        closeHref="/people"
      />,
    );
    expect(screen.getByText(/Only HR fills in joiner sheets/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Create" })).toBeNull();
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
        closeHref="/people"
      />,
    );
    expect(screen.getByText("Reason: Offer withdrawn")).toBeTruthy();
  });
});
