import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
import {
  fromDraft,
  type Json,
  KEYS,
  limitText,
  rowToSetting,
  toDraft,
  valueText,
} from "./_lib/settings";
import { axeFindings, namesWithoutTheirText } from "../axe-testing";
import SettingsPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const saveSetting = vi.fn();
vi.mock("./actions", () => ({
  saveSetting: (input: unknown) => saveSetting(input),
}));

type Answer = { data: unknown; error: { code: string } | null };
let answers: Record<string, Answer>;
const from = vi.fn((table: string) => {
  const chain: Record<string, unknown> = {
    then: (done: (answer: Answer) => unknown) =>
      Promise.resolve(answers[table]).then(done),
  };
  for (const name of ["select", "eq", "gte", "order", "limit"])
    chain[name] = () => chain;
  return chain;
});
const rpc = vi.fn((name: string, args?: unknown) => {
  void args;
  return Promise.resolve(answers[name]);
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from, rpc }),
}));

const TIME = { type: "time" };
const row = (key: string, value: Json, rule: unknown, more: object = {}) => ({
  key,
  value,
  description: `Description of ${key}`,
  rule,
  can_edit: true,
  in_use: true,
  changed_at: null,
  changed_by: null,
  ...more,
});
const ROWS = [
  row("timezone", "Asia/Kolkata", { type: "timezone" }),
  row("digest_time", "09:00", TIME, {
    changed_at: "2026-12-26T04:30:00Z",
    changed_by: "Asha T.",
  }),
  row("client_daily_report_time", "07:30", TIME, { in_use: false }),
  row(
    "billing_rules",
    {
      min_per_deed_paise: 10_000_000,
      min_monthly_per_category_paise: 3_500_000,
    },
    {
      type: "group",
      fields: [
        {
          name: "min_monthly_per_category_paise",
          rule: { type: "money", min: 0, max: 1_000_000_000 },
        },
        {
          name: "min_per_deed_paise",
          rule: { type: "money", min: 0, max: 1_000_000_000 },
        },
      ],
    },
  ),
  row("review_sla_working_days", 1, {
    type: "number",
    min: 1,
    max: 20,
    unit: "working days",
  }),
  row(
    "joiner_tools",
    [{ code: "laptop", label: "Laptop", owner: "portal_admin" }],
    {
      type: "list",
      max: 40,
      item: {
        type: "group",
        fields: [
          { name: "code", rule: { type: "code" } },
          { name: "label", rule: { type: "text", max: 80 } },
          {
            name: "owner",
            rule: { type: "choice", options: ["portal_admin", "hr"] },
          },
        ],
      },
    },
  ),
  row(
    "meta_attribution",
    { click_days: 28, view_days: 0 },
    { type: "group", fields: [] },
    { in_use: false },
  ),
  row(
    "internal_brands_in_revenue",
    true,
    { type: "yes_no" },
    { in_use: false },
  ),
  row("a_later_key", { at: "10:00", on: true, times: 3 }, null),
];

beforeEach(() => {
  vi.clearAllMocks();
  saveSetting.mockResolvedValue({ saved: true });
  answers = {
    settings_overview: { data: ROWS, error: null },
    holidays: { data: [], error: null },
    config_changes: {
      data: [
        {
          key: "digest_time",
          id: 7,
          at: "2026-12-26T04:30:00Z",
          changed_by: "Asha T.",
          before: { key: "digest_time", value: "08:30" },
          after: { key: "digest_time", value: "09:00" },
        },
      ],
      error: null,
    },
  };
});
afterEach(cleanup);

async function renderAs(role: AppRole) {
  requireMe.mockResolvedValue(meFor(role));
  return render(await SettingsPage());
}
const card = (key: string) =>
  within(document.querySelector(`[data-setting="${key}"]`) as HTMLElement);

describe("/admin/settings", () => {
  it.each(["team_lead", "hr", "finance"] as const)(
    "%s: no access, and nothing is read",
    async (role) => {
      await renderAs(role);
      expect(
        screen.getByText("You do not have access to this"),
      ).toBeInTheDocument();
      expect(rpc).not.toHaveBeenCalled();
      expect(from).not.toHaveBeenCalled();
    },
  );

  it("shows the meaning, the limits, the effect and the last change", async () => {
    await renderAs("founder");
    const digest = card("digest_time");
    expect(digest.getByLabelText("Morning digest")).toHaveValue("09:00");
    expect(digest.getByText(/, by Asha T\./)).toBeInTheDocument();
    expect(digest.getByText(/8:30 am/)).toBeInTheDocument();
    expect(
      card("review_sla_working_days").getByText("1 to 20 working days"),
    ).toBeInTheDocument();
    expect(
      card("client_daily_report_time").getByText("Not used yet:"),
    ).toBeInTheDocument();
    expect(
      card("review_sla_working_days").getByText(/never changed/),
    ).toBeInTheDocument();
    expect(
      card("holidays").getByText(/No holiday from today on is recorded/),
    ).toBeInTheDocument();
  });

  it("what nothing reads is said to be fixed, and has no field (audit A-10)", async () => {
    await renderAs("founder");
    for (const [key, text] of [
      ["meta_attribution", /7 days after a click and 1 day after a view/],
      ["internal_brands_in_revenue", /They never count in revenue/],
    ] as const) {
      const own = card(key);
      expect(own.getByText(text)).toBeInTheDocument();
      expect(own.queryByRole("button")).toBeNull();
      expect(own.queryByRole("textbox")).toBeNull();
      expect(own.queryByText("Affects:")).toBeNull();
      expect(own.queryByText("Not used yet:")).toBeNull();
      // Not the stored value, which is not what holds.
      expect(own.queryByText("Now:")).toBeNull();
    }
  });

  it("the Business Head reads the log too, so the earlier changes are asked for (note 15)", async () => {
    await renderAs("business_head");
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      "settings_overview",
      "config_changes",
    ]);
    expect(card("digest_time").getByText(/, by Asha T\./)).toBeInTheDocument();
  });

  it("a key someone may not change has its value and no field", async () => {
    answers.settings_overview.data = ROWS.map((item) => ({
      ...item,
      can_edit: item.key === "joiner_tools",
    }));
    await renderAs("portal_admin");
    const digest = card("digest_time");
    expect(digest.queryByRole("button")).toBeNull();
    expect(digest.getByText("9:00 am")).toBeInTheDocument();
    expect(
      card("joiner_tools").getByRole("button", {
        name: "Save Tools for new joiners",
      }),
    ).toBeInTheDocument();
  });

  it("an unknown key shows its description and fields made from its value", async () => {
    await renderAs("founder");
    const later = card("a_later_key");
    expect(later.getByText("Description of a_later_key")).toBeInTheDocument();
    fireEvent.change(later.getByLabelText("At"), {
      target: { value: "11:15" },
    });
    fireEvent.click(later.getByLabelText("On"));
    fireEvent.click(later.getByRole("button", { name: "Save A later key" }));
    await waitFor(() =>
      expect(saveSetting).toHaveBeenCalledWith({
        key: "a_later_key",
        value: { at: "11:15", on: false, times: 3 },
        seen: { at: "10:00", on: true, times: 3 },
        confirmed: false,
      }),
    );
  });

  it("amounts are typed in rupees and sent in paise; what is no amount is not sent", async () => {
    await renderAs("founder");
    const money = card("billing_rules");
    const field = money.getByLabelText("A month, for each service (₹)");
    expect(field).toHaveValue("35000");
    fireEvent.change(field, { target: { value: "lots" } });
    const save = money.getByRole("button", {
      name: "Save Smallest deal amounts",
    });
    fireEvent.click(save);
    expect(await money.findByRole("alert")).toHaveTextContent(
      "must be an amount in rupees",
    );
    expect(saveSetting).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "40,000" } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(saveSetting).toHaveBeenCalledWith(
        expect.objectContaining({
          value: {
            min_monthly_per_category_paise: 4_000_000,
            min_per_deed_paise: 10_000_000,
          },
        }),
      ),
    );
  });

  it("shows the database's reason and keeps what was typed", async () => {
    saveSetting.mockResolvedValue({
      error: "The value must be a whole number from 1 to 20 working days.",
    });
    await renderAs("founder");
    const own = card("review_sla_working_days");
    const field = own.getByLabelText("Time to review submitted work");
    fireEvent.change(field, { target: { value: "99" } });
    fireEvent.click(own.getByRole("button"));
    expect(await own.findByRole("alert")).toHaveTextContent("from 1 to 20");
    expect(field).toHaveValue("99");
  });

  it("a list gets and loses entries", async () => {
    await renderAs("founder");
    const tools = card("joiner_tools");
    fireEvent.click(tools.getByRole("button", { name: "Add an entry" }));
    const second = within(tools.getByRole("group", { name: "Entry 2" }));
    fireEvent.change(second.getByLabelText("Code"), {
      target: { value: "figma" },
    });
    fireEvent.change(second.getByLabelText("Name"), {
      target: { value: "Figma seat" },
    });
    fireEvent.click(tools.getByRole("button", { name: "Remove entry 1" }));
    fireEvent.click(
      tools.getByRole("button", { name: "Save Tools for new joiners" }),
    );
    await waitFor(() =>
      expect(saveSetting).toHaveBeenCalledWith(
        expect.objectContaining({
          value: [
            { code: "figma", label: "Figma seat", owner: "portal_admin" },
          ],
        }),
      ),
    );
  });

  it("an open field never writes over a newer value", async () => {
    const view = await renderAs("founder");
    fireEvent.change(card("digest_time").getByLabelText("Morning digest"), {
      target: { value: "10:00" },
    });
    answers.settings_overview.data = [row("digest_time", "08:00", TIME)];
    view.rerender(await SettingsPage());
    const digest = card("digest_time");
    expect(digest.getByLabelText("Morning digest")).toHaveValue("10:00");
    expect(
      digest.getByText(/changed after the fields here were filled in/),
    ).toBeInTheDocument();
    fireEvent.click(
      digest.getByRole("button", { name: "Save Morning digest" }),
    );
    // Sent with the value it was filled from, so the database refuses it.
    await waitFor(() =>
      expect(saveSetting).toHaveBeenCalledWith({
        key: "digest_time",
        value: "10:00",
        seen: "09:00",
        confirmed: false,
      }),
    );
    fireEvent.click(
      digest.getByRole("button", { name: "Load the new values" }),
    );
    expect(digest.getByLabelText("Morning digest")).toHaveValue("08:00");
  });

  it("the time zone is asked about once more", async () => {
    saveSetting
      .mockResolvedValueOnce({ confirm: true })
      .mockResolvedValueOnce({ saved: true });
    await renderAs("founder");
    const zone = card("timezone");
    fireEvent.change(zone.getByLabelText("Time zone"), {
      target: { value: "Europe/London" },
    });
    fireEvent.click(zone.getByRole("button", { name: "Save Time zone" }));
    const question = await zone.findByRole("group", {
      name: "Change Time zone?",
    });
    expect(question).toHaveTextContent("moves every cut-off");
    fireEvent.click(zone.getByRole("button", { name: "Change it" }));
    await waitFor(() =>
      expect(saveSetting).toHaveBeenLastCalledWith(
        expect.objectContaining({ value: "Europe/London", confirmed: true }),
      ),
    );
  });

  it("the opening day is a day, asked about once more, and may be empty", async () => {
    const DAY = {
      type: "date",
      earliest: "2020-01-01",
      days_ahead: 366,
      empty: true,
    };
    answers.settings_overview.data = [row("panel_opened_on", "", DAY)];
    saveSetting
      .mockResolvedValueOnce({ confirm: true })
      .mockResolvedValueOnce({ saved: true });
    await renderAs("business_head");
    const opened = card("panel_opened_on");
    const field = opened.getByLabelText("Day the panel was opened");
    expect(field).toHaveAttribute("type", "date");
    expect(field).toHaveValue("");
    fireEvent.change(field, { target: { value: "2027-01-04" } });
    fireEvent.click(
      opened.getByRole("button", { name: "Save Day the panel was opened" }),
    );
    expect(
      await opened.findByRole("group", {
        name: "Change Day the panel was opened?",
      }),
    ).toHaveTextContent("everybody owes a daily update");
    fireEvent.click(opened.getByRole("button", { name: "Change it" }));
    await waitFor(() =>
      expect(saveSetting).toHaveBeenLastCalledWith(
        expect.objectContaining({ value: "2027-01-04", confirmed: true }),
      ),
    );
    // Who only reads it: the day in words, or that there is none.
    expect(valueText({ type: "date" }, "2027-01-04")).toMatch(/4 Jan/);
    expect(valueText({ type: "date" }, "")).toBe("Not set");
    // Taken out again: an empty text, not a missing value.
    expect(fromDraft({ type: "date" }, "")).toEqual({ value: "" });
  });

  it("the way to all changes stays when no earlier change is at hand", async () => {
    answers.config_changes.data = [];
    await renderAs("founder");
    expect(
      card("digest_time").getByRole("link", {
        name: "All changes in the audit log: Morning digest",
        hidden: true,
      }),
    ).toHaveAttribute("href", "/admin/audit?table=settings&record=digest_time");
  });

  it("every field and button has one name of its own, and axe agrees", async () => {
    const { container } = await renderAs("founder");
    const review = card("review_sla_working_days");
    expect(
      review.getAllByLabelText("Time to review submitted work"),
    ).toHaveLength(1);
    expect(
      review.getByRole("textbox", { name: "Time to review submitted work" }),
    ).toBeInTheDocument();
    container.querySelectorAll("details").forEach((item) => (item.open = true));
    expect(namesWithoutTheirText(container)).toEqual([]);
    expect(await axeFindings(container)).toEqual([]);
  });

  it("says when the settings cannot be read", async () => {
    answers.settings_overview = { data: null, error: { code: "57014" } };
    await renderAs("founder");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The settings could not be loaded",
    );
  });
});

describe("the words and the values", () => {
  const seed = readFileSync(
    resolve(__dirname, "../../../../../../supabase/seed/reference.sql"),
    "utf8",
  );
  const seeded = [
    ...seed.matchAll(
      /insert into public\.settings \(key, value, description\) values \('([a-z0-9_]+)', '(.*?)'::jsonb, /g,
    ),
  ].map(([, key, value]) => ({
    key,
    value: JSON.parse(value.replaceAll("''", "'")) as Json,
  }));

  it("reads the seed, and has words for the keys of today", () => {
    // Not every key: one that a later task adds shows by its description.
    expect(seeded.length).toBeGreaterThanOrEqual(25);
    expect(seeded.filter(({ key }) => key in KEYS)).toHaveLength(27);
  });

  it.each(seeded)("$key: the fields give back the stored value", (item) => {
    const setting = rowToSetting({
      ...row(item.key, item.value, null),
    });
    expect(fromDraft(setting.rule, toDraft(setting.rule, item.value))).toEqual({
      value: item.value,
    });
    expect(valueText(setting.rule, item.value)).not.toMatch(/undefined|NaN/);
  });

  it("a part the rule does not know yet gets a field too", () => {
    const setting = rowToSetting(
      row(
        "quiet_hours",
        { start: "21:00", weekend: true },
        { type: "group", fields: [{ name: "start", rule: TIME }] },
      ),
    );
    expect(toDraft(setting.rule, setting.value)).toEqual({
      start: "21:00",
      weekend: true,
    });
  });

  it("a stored value of another shape than its rule is shown, not lost", () => {
    const setting = rowToSetting(row("billing_rules", "x", { type: "yes_no" }));
    expect(setting.rule).toEqual({ type: "text", max: 2000 });
  });

  it("an empty list or null is typed as JSON", () => {
    const { rule } = rowToSetting(row("later", [], null));
    expect(fromDraft(rule, "[1")).toEqual({
      problem: "The value is not valid JSON.",
    });
    expect(fromDraft(rule, "[1]")).toEqual({ value: [1] });
  });

  it("limits in words", () => {
    expect(limitText({ type: "money", min: 0, max: 1_000_000_000 })).toBe(
      "₹0 to ₹1,00,00,000",
    );
    expect(limitText({ type: "number" })).toBe("");
  });
});
