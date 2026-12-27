import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import { axeFindings, namesWithoutTheirText } from "../axe-testing";
import { savedText } from "./_lib/rules";
import AlertRulesPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const saveRule = vi.fn();
vi.mock("./actions", () => ({ saveRule: (input: unknown) => saveRule(input) }));

type Answer = { data: unknown; error: { code: string } | null };
let answers: Record<string, Answer>;
const from = vi.fn((table: string) => {
  const chain: Record<string, unknown> = {
    then: (done: (answer: Answer) => unknown) =>
      Promise.resolve(answers[table]).then(done),
  };
  for (const name of ["select", "eq", "order", "limit"])
    chain[name] = () => chain;
  return chain;
});
const rpc = vi.fn((name: string) => Promise.resolve(answers[name]));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from, rpc }),
}));

const ALL = ["enabled", "severity", "params", "escalation", "manual_resolve"];
const overview = (code: string, name: string, more: object = {}) => ({
  code,
  name,
  enabled: true,
  severity: "high",
  params: { days: 3 },
  param_defaults: { days: 3 },
  escalation: null,
  escalation_in_force: [{ level: 3, to: ["business_head"], after_hours: 72 }],
  manual_resolve: false,
  schedule: "Every 15 min",
  runs: true,
  run_bucket: "15m",
  can_edit: true,
  editable_columns: ALL,
  ...more,
});
const state = (code: string, more: object = {}) => ({
  code,
  first_also: ["team_lead"],
  standard_ladder: [
    {
      level: 3,
      to: ["business_head"],
      after_hours: { param: "days", times: 24 },
    },
  ],
  limits: { days: { min: 1, max: 365, unit: "days" } },
  open_count: 2,
  changed_at: null,
  changed_by: null,
  ...more,
});

beforeEach(() => {
  vi.clearAllMocks();
  saveRule.mockResolvedValue({ saved: true });
  answers = {
    alert_rules_overview: {
      data: [
        overview("task_blocked", "Task blocked too long"),
        overview("creative_fatigue", "Creative fatigued", {
          runs: false,
          run_bucket: null,
        }),
      ],
      error: null,
    },
    alert_rules_state: {
      data: [
        state("task_blocked", {
          changed_at: "2026-12-26T04:30:00Z",
          changed_by: "Dev Test",
        }),
        state("creative_fatigue", { open_count: 0 }),
      ],
      error: null,
    },
    config_changes: {
      data: [
        {
          key: "task_blocked",
          id: 1,
          at: "2026-12-26T04:30:00Z",
          before: { code: "task_blocked", params: { days: 4 } },
          after: { code: "task_blocked", params: { days: 3 } },
          changed_by: "Dev Test",
        },
      ],
      error: null,
    },
  };
});
afterEach(cleanup);

async function renderAs(role: AppRole, params: object = {}) {
  requireMe.mockResolvedValue(meFor(role));
  return render(
    await AlertRulesPage({ searchParams: Promise.resolve({ ...params }) }),
  );
}
const element = (code: string) =>
  document.querySelector(`[data-rule="${code}"]`) as HTMLElement;
const row = (code: string) => within(element(code));
const preview = (code: string) =>
  element(code).querySelector("[data-preview]")?.textContent;

describe("/admin/alert-rules", () => {
  it.each(["team_lead", "operations_head"] as const)(
    "%s: no access, and nothing is read",
    async (role) => {
      await renderAs(role);
      expect(
        screen.getByText("You do not have access to this"),
      ).toBeInTheDocument();
      expect(rpc).not.toHaveBeenCalled();
    },
  );

  it("shows what a rule watches, its state and its history", async () => {
    await renderAs("founder", { rule: "task_blocked" });
    expect(element("task_blocked").querySelector("details")).toHaveAttribute(
      "open",
    );
    const blocked = row("task_blocked");
    expect(blocked.getByText("2 open")).toBeInTheDocument();
    expect(blocked.getByText(/blocked for too long/)).toBeInTheDocument();
    expect(blocked.getByText("Every 15 minutes")).toBeInTheDocument();
    expect(blocked.getByText(/before the alert: 4 → 3/)).toBeInTheDocument();
    expect(preview("task_blocked")).toBe(
      "The person the task is assigned to and the Team Lead are told at once, the Business Head after 3 days.",
    );
    expect(
      row("creative_fatigue").getByText("Not running yet"),
    ).toBeInTheDocument();
    // Nothing runs, so there is no count to show (G-10).
    expect(row("creative_fatigue").queryByText("None open")).toBeNull();
    expect(screen.getByText("1 of 2 rules are on and running.")).toBeVisible();
  });

  it("the sentence follows the typing, for standard steps and own ones", async () => {
    await renderAs("founder");
    const blocked = row("task_blocked");
    fireEvent.change(blocked.getByLabelText("Days blocked before the alert"), {
      target: { value: "5" },
    });
    expect(preview("task_blocked")).toContain("the Business Head after 5 days");
    fireEvent.click(
      blocked.getByLabelText("Use the standard steps of this rule"),
    );
    fireEvent.click(blocked.getByLabelText("Use step 1"));
    const first = within(blocked.getByRole("group", { name: "Step 1" }));
    fireEvent.click(first.getByLabelText("Operations Head"));
    expect(preview("task_blocked")).toContain(
      "the Operations Head after 1 working day",
    );
    fireEvent.click(
      blocked.getByRole("button", { name: "Save Task blocked too long" }),
    );
    await waitFor(() =>
      expect(saveRule).toHaveBeenCalledWith(
        expect.objectContaining({
          code: "task_blocked",
          values: expect.objectContaining({
            params: { days: 5 },
            escalation: [
              { level: 1, to: ["operations_head"], after_working_days: 1 },
              { level: 3, to: ["business_head"], after_hours: 120 },
            ],
          }),
        }),
      ),
    );
  });

  it("switching a high rule off is asked once more", async () => {
    saveRule
      .mockResolvedValueOnce({ confirm: true })
      .mockResolvedValueOnce({ confirm: true })
      .mockResolvedValueOnce({ saved: true });
    await renderAs("founder");
    const blocked = row("task_blocked");
    const save = () =>
      fireEvent.click(
        blocked.getByRole("button", { name: "Save Task blocked too long" }),
      );
    fireEvent.click(blocked.getByLabelText("Switched on"));
    expect(preview("task_blocked")).toContain("Nobody is told");
    save();
    const question = await blocked.findByRole("group", {
      name: "Switch off Task blocked too long?",
    });
    expect(question).toHaveTextContent("its 2 open alerts close");
    fireEvent.click(blocked.getByRole("button", { name: "Keep it on" }));
    expect(
      blocked.queryByRole("group", {
        name: "Switch off Task blocked too long?",
      }),
    ).toBeNull();
    expect(saveRule).toHaveBeenCalledTimes(1);
    save();
    fireEvent.click(
      await blocked.findByRole("button", { name: "Switch it off" }),
    );
    await waitFor(() =>
      expect(saveRule).toHaveBeenLastCalledWith(
        expect.objectContaining({ confirmed: true }),
      ),
    );
  });

  // Review M-4: Postgres orders the parts of a step in its own way.
  it("after one's own save the form does not say that someone changed the rule", async () => {
    const own = [{ level: 1, to: ["hr"], after_hours: 4 }];
    const fromPostgres = (days: number) => ({
      params: { days },
      enabled: true,
      severity: "high",
      escalation: [{ to: ["hr"], level: 1, after_hours: 4 }],
      manual_resolve: false,
    });
    const rules = (days: number) => [
      overview("task_blocked", "Task blocked too long", {
        ...fromPostgres(days),
        escalation_in_force: own,
      }),
    ];
    answers.alert_rules_overview.data = rules(3);
    const view = await renderAs("founder");
    saveRule.mockResolvedValue({
      saved: true,
      stored: { value: savedText(fromPostgres(5)) },
    });
    fireEvent.change(
      row("task_blocked").getByLabelText("Days blocked before the alert"),
      { target: { value: "5" } },
    );
    fireEvent.click(
      row("task_blocked").getByRole("button", {
        name: "Save Task blocked too long",
      }),
    );
    await row("task_blocked").findByText(/^Saved\./);
    answers.alert_rules_overview.data = rules(5);
    view.rerender(await AlertRulesPage({ searchParams: Promise.resolve({}) }));
    expect(
      row("task_blocked").queryByText(/This was changed after/),
    ).toBeNull();
    // Someone else's change is still noticed.
    answers.alert_rules_overview.data = rules(6);
    view.rerender(await AlertRulesPage({ searchParams: Promise.resolve({}) }));
    expect(
      row("task_blocked").getByText(/This was changed after/),
    ).toBeInTheDocument();
  });

  it("names hold what is shown, and axe agrees", async () => {
    const { container } = await renderAs("founder");
    container.querySelectorAll("details").forEach((item) => (item.open = true));
    fireEvent.click(
      row("task_blocked").getByLabelText("Use the standard steps of this rule"),
    );
    expect(
      row("task_blocked").getByRole("link", {
        name: "All changes in the audit log: Task blocked too long",
      }),
    ).toBeInTheDocument();
    expect(namesWithoutTheirText(container)).toEqual([]);
    expect(await axeFindings(container)).toEqual([]);
  });

  it("a threshold outside its limits is refused with the limits", async () => {
    await renderAs("founder");
    const blocked = row("task_blocked");
    fireEvent.change(blocked.getByLabelText("Days blocked before the alert"), {
      target: { value: "400" },
    });
    fireEvent.click(
      blocked.getByRole("button", { name: "Save Task blocked too long" }),
    );
    expect(await blocked.findByRole("alert")).toHaveTextContent(
      "Days blocked before the alert: enter a whole number, 1 to 365 days.",
    );
    expect(saveRule).not.toHaveBeenCalled();
  });

  it("the Portal Admin gets on, off and limits of its rules, and reads the others", async () => {
    answers.alert_rules_overview.data = [
      overview("work_sheet_sync_failed", "Google Sheet cannot be read", {
        severity: "medium",
        params: { runs: 3 },
        param_defaults: { runs: 3 },
        editable_columns: ["enabled", "params"],
      }),
      overview("task_blocked", "Task blocked too long", {
        can_edit: false,
        editable_columns: [],
      }),
    ];
    answers.alert_rules_state.data = [
      state("work_sheet_sync_failed", {
        limits: { runs: { min: 1, max: 50, unit: "times" } },
      }),
      state("task_blocked", { open_count: null }),
    ];
    await renderAs("portal_admin");
    const own = row("work_sheet_sync_failed");
    expect(own.getByLabelText("Switched on")).toBeInTheDocument();
    expect(own.getByLabelText("Failed reads in a row")).toHaveValue("3");
    expect(own.queryByLabelText("Severity")).toBeNull();
    expect(own.queryByText("Who is told later")).toBeNull();
    const other = row("task_blocked");
    expect(other.queryByRole("button")).toBeNull();
    expect(other.getByText("Open alerts: not shown to you")).toBeVisible();
    expect(other.getByText(/3 \(1 to 365 days\)/)).toBeInTheDocument();
  });

  it("a rule of a later task shows under Other", async () => {
    answers.alert_rules_overview.data = [overview("later_rule", "Later rule")];
    answers.alert_rules_state.data = [state("later_rule")];
    await renderAs("founder");
    expect(
      screen.getByRole("heading", { level: 2, name: "Other" }),
    ).toBeInTheDocument();
    expect(row("later_rule").getByLabelText("Days")).toHaveValue("3");
  });

  it("says when the rules cannot be read", async () => {
    answers.alert_rules_state = { data: null, error: { code: "57014" } };
    await renderAs("founder");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The alert rules could not be loaded",
    );
  });
});
