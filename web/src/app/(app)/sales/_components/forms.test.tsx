import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onceId } from "@/lib/once";
import type { Saved } from "../_lib/errors";
import { ActionButton } from "./ActionButton";
import { DRAFT_EVERY, RecordForm } from "./RecordForm";
import { SowApproval } from "./SowApproval";
import { StageMover } from "./StageMover";

const refresh = vi.fn();
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh }),
}));

beforeEach(() => refresh.mockReset());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const FIELDS = [
  {
    name: "source",
    label: "Source",
    type: "select" as const,
    options: [
      { value: "website", label: "Website" },
      { value: "referral", label: "Referral" },
      { value: "event", label: "Event" },
    ],
  },
  { name: "city", label: "City" },
];

function form(action: () => Promise<Saved>, extra = {}) {
  return (
    <RecordForm
      title="Details"
      fields={FIELDS}
      initial={{ source: "website", city: "Pune" }}
      base="b1"
      action={action}
      submitLabel="Save"
      {...extra}
    />
  );
}
const fill = () => {
  fireEvent.change(screen.getByLabelText("Source"), {
    target: { value: "event" },
  });
  fireEvent.change(screen.getByLabelText("City"), {
    target: { value: "Kochi" },
  });
};
const chooseSource = (value: string) =>
  fireEvent.change(screen.getByLabelText("Source"), { target: { value } });
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

describe("RecordForm", () => {
  it("shows who is busy, asks for a reason, and sends it with what was shown", async () => {
    const sent: Record<string, string>[] = [];
    const action = async (values: Record<string, string>): Promise<Saved> => {
      sent.push(values);
      return sent.length === 1
        ? {
            ok: false,
            error: "Not saved yet",
            clashes: { lines: ["Harish T. is busy"], seen: "[1]" },
          }
        : { ok: true };
    };
    render(
      <RecordForm
        title="Details"
        fields={FIELDS}
        base="b1"
        action={action}
        submitLabel="Save"
      />,
    );
    save();
    expect(await screen.findByText("Harish T. is busy")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Reason to save it anyway"), {
      target: { value: "Only then" },
    });
    save();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]).not.toHaveProperty("clash_seen");
    expect(sent[1]).toMatchObject({
      clash_reason: "Only then",
      clash_seen: "[1]",
    });
    await waitFor(() =>
      expect(screen.queryByText("Harish T. is busy")).toBeNull(),
    );
  });
  it("asks a field only when another one calls for it, and sends it empty otherwise", async () => {
    const action = vi.fn(async (): Promise<Saved> => ({ ok: true }));
    const fields = [
      FIELDS[0],
      { ...FIELDS[1], when: { field: "source", in: ["event"] } },
    ];
    const { unmount } = render(
      form(action, { fields, initial: { source: "website" } }),
    );
    expect(screen.queryByLabelText("City")).toBeNull();
    chooseSource("event");
    fireEvent.change(screen.getByLabelText("City"), {
      target: { value: "Kochi" },
    });
    chooseSource("website");
    save();
    await waitFor(() =>
      expect(action).toHaveBeenCalledWith(
        { source: "website", city: "" },
        "b1",
      ),
    );
    unmount();
    // A stored value is never hidden.
    render(form(action, { fields }));
    expect(screen.getByLabelText("City")).toHaveValue("Pune");
  });
  it("keeps the chosen option and the text after a refused save, and says where to go", async () => {
    const action = vi.fn(async (): Promise<Saved> => ({
      ok: false,
      error: "Complete the C1 form first.",
      fields: { city: "Add a real city." },
      next: { label: "Go to calls", href: "#calls" },
    }));
    render(form(action));
    fill();
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Complete the C1 form first.",
    );
    expect(screen.getByLabelText("Source")).toHaveValue("event");
    expect(screen.getByLabelText("City")).toHaveValue("Kochi");
    expect(screen.getByLabelText("City")).toHaveAccessibleDescription(
      "Add a real city.",
    );
    expect(screen.getByRole("link", { name: "Go to calls" })).toHaveAttribute(
      "href",
      "#calls",
    );
    expect(refresh).not.toHaveBeenCalled();
  });

  it("keeps the chosen option after a successful save", async () => {
    const action = vi.fn(async (): Promise<Saved> => ({
      ok: true,
      message: "Done.",
      base: "b2",
    }));
    render(form(action));
    fill();
    save();
    expect(await screen.findByText("Done.")).toBeInTheDocument();
    expect(screen.getByLabelText("Source")).toHaveValue("event");
    expect(action).toHaveBeenCalledWith(
      { source: "event", city: "Kochi" },
      "b1",
    );
    // The next save goes on from the version this one made.
    // The button reads "Saving" until the first save is all the way through.
    await screen.findByRole("button", { name: "Save" });
    save();
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(action).toHaveBeenLastCalledWith(expect.anything(), "b2");
  });

  it("keeps the text when the save fails altogether", async () => {
    render(
      form(async () => {
        throw new Error("network");
      }),
    );
    fill();
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "may or may not have been saved. Nothing you typed is lost.",
    );
    expect(screen.getByLabelText("City")).toHaveValue("Kochi");
  });

  it("a form that adds a record sends its id, the same one after a lost answer", async () => {
    const sent: Record<string, string>[] = [];
    const answers = [
      () => Promise.reject(new Error("network")),
      async () => ({ ok: true }) as const,
      async () => ({ ok: true }) as const,
    ];
    const action = async (values?: Record<string, string>) => {
      sent.push(values ?? {});
      return answers[sent.length - 1]();
    };
    render(form(action as () => Promise<Saved>, { adds: true }));
    // The button says "Saving" until the answer is there.
    const press = async () =>
      fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    fill();
    await press();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "it is not saved twice",
    );
    await press();
    await waitFor(() => expect(sent).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await press();
    await waitFor(() => expect(sent).toHaveLength(3));
    const ids = sent.map((values) => onceId(values).id);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  describe("when someone else changes the record while the form is open", () => {
    const at = (
      base: string,
      initial: Record<string, string>,
      action: (values: object, base: string | null) => Promise<Saved>,
      extra = {},
    ) => form(action as () => Promise<Saved>, { base, initial, ...extra });
    const refuse = () =>
      vi.fn(async (): Promise<Saved> => ({ ok: false, error: "Changed." }));
    const typeCity = (value: string) =>
      fireEvent.change(screen.getByLabelText("City"), { target: { value } });

    it("never saves a typed field over their change: it sends the version it was typed over, and shows their value", async () => {
      const action = refuse();
      const { rerender } = render(
        at("b1", { source: "website", city: "Pune" }, action),
      );
      typeCity("Kochi");
      rerender(at("b2", { source: "website", city: "Delhi" }, action));
      expect(screen.getByLabelText("City")).toHaveValue("Kochi");
      expect(screen.getByRole("status")).toHaveTextContent("City: Delhi");
      save();
      await waitFor(() =>
        expect(action).toHaveBeenCalledWith(
          { source: "website", city: "Kochi" },
          "b1",
        ),
      );
      // Their value replaces the typed one only when asked, and then the save is over the new version.
      await screen.findByRole("button", { name: "Save" });
      fireEvent.click(
        screen.getByRole("button", { name: "Load the new values" }),
      );
      expect(screen.getByLabelText("City")).toHaveValue("Delhi");
      expect(screen.getByText("The new values are loaded.")).toBeVisible();
      typeCity("Agra");
      save();
      await waitFor(() =>
        expect(action).toHaveBeenLastCalledWith(
          { source: "website", city: "Agra" },
          "b2",
        ),
      );
    });

    it("follows their change in a field nobody typed in, and saves over the new version", async () => {
      const action = refuse();
      const { rerender } = render(
        at("b1", { source: "website", city: "Pune" }, action),
      );
      typeCity("Kochi");
      rerender(at("b2", { source: "referral", city: "Pune" }, action));
      expect(
        screen.queryByRole("button", { name: "Load the new values" }),
      ).toBeNull();
      save();
      await waitFor(() =>
        expect(action).toHaveBeenCalledWith(
          { source: "referral", city: "Kochi" },
          "b2",
        ),
      );
    });

    it("keeps the warning for text put away with Not now, and sends no draft of it", async () => {
      vi.useFakeTimers();
      const draft = vi.fn(async (): Promise<Saved> => ({ ok: true }));
      const extra = { openLabel: "Open", draft };
      const { rerender } = render(at("b1", { city: "Pune" }, vi.fn(), extra));
      const open = () =>
        fireEvent.click(screen.getByRole("button", { name: "Open" }));
      open();
      typeCity("Kochi");
      fireEvent.click(screen.getByRole("button", { name: "Not now" }));
      await act(() => vi.advanceTimersByTimeAsync(DRAFT_EVERY * 2));
      expect(draft).not.toHaveBeenCalled();
      rerender(at("b2", { city: "Delhi" }, vi.fn(), extra));
      open();
      expect(screen.getByLabelText("City")).toHaveValue("Kochi");
      expect(
        screen.getByRole("button", { name: "Load the new values" }),
      ).toBeVisible();
      // Typing on does not draft over their value either.
      typeCity("Kochi West");
      await act(() => vi.advanceTimersByTimeAsync(DRAFT_EVERY + 100));
      expect(draft).not.toHaveBeenCalled();
    });

    it("does not take its own draft for someone else's change", async () => {
      vi.useFakeTimers();
      const draft = vi.fn(async (): Promise<Saved> => ({
        ok: true,
        base: "b2",
      }));
      const action = refuse();
      const { rerender } = render(
        at("b1", { source: "website", city: "Pune" }, action, { draft }),
      );
      typeCity("Kochi");
      await act(() => vi.advanceTimersByTimeAsync(DRAFT_EVERY + 100));
      typeCity("Kochi West");
      const theirs = () =>
        screen.queryByRole("button", { name: "Load the new values" });
      expect(theirs()).toBeNull();
      // The page catches up with the draft, then with someone else's change of another field.
      rerender(
        at("b2", { source: "website", city: "Kochi" }, action, { draft }),
      );
      expect(theirs()).toBeNull();
      rerender(at("b3", { source: "event", city: "Kochi" }, action, { draft }));
      expect(theirs()).toBeNull();
      await act(async () => save());
      expect(action).toHaveBeenLastCalledWith(
        { source: "event", city: "Kochi West" },
        "b3",
      );
      rerender(at("b4", { source: "event", city: "Delhi" }, action, { draft }));
      expect(theirs()).not.toBeNull();
    });
  });

  it("saves a draft 5 seconds after a change", async () => {
    vi.useFakeTimers();
    const draft = vi.fn(async (): Promise<Saved> => ({ ok: true, base: "b2" }));
    render(form(vi.fn(), { draft }));
    fill();
    await act(() => vi.advanceTimersByTimeAsync(DRAFT_EVERY - 100));
    expect(draft).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(draft).toHaveBeenCalledExactlyOnceWith(
      { source: "event", city: "Kochi" },
      "b1",
    );
    expect(screen.getByRole("status")).toHaveTextContent("Draft saved at");
  });
});

describe("StageMover", () => {
  const checks = [
    { stage: "contacted" as const, blocked: null },
    {
      stage: "onboarding" as const,
      blocked: "SOW version 1 is not approved yet.",
    },
    { stage: "lost" as const, blocked: null },
  ];

  it("says why a stage is not ready and where to fix it", () => {
    render(<StageMover stage="lead" checks={checks} action={vi.fn()} />);
    expect(screen.getByLabelText("Move to")).toHaveValue("contacted");
    fireEvent.change(screen.getByLabelText("Move to"), {
      target: { value: "onboarding" },
    });
    expect(
      screen.getByText(/Not ready yet: SOW version 1 is not approved yet\./),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to SOW" })).toHaveAttribute(
      "href",
      "#sow",
    );
  });

  it("keeps the stage, the note and the reason after a refusal", async () => {
    const action = vi.fn(async (): Promise<Saved> => ({
      ok: false,
      error: "Not yet.",
    }));
    render(<StageMover stage="lead" checks={checks} action={action} />);
    fireEvent.change(screen.getByLabelText("Move to"), {
      target: { value: "lost" },
    });
    fireEvent.change(screen.getByLabelText("Note"), {
      target: { value: "Spoke today" },
    });
    fireEvent.change(screen.getByLabelText("Why was it lost? (required)"), {
      target: { value: "Chose a rival" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Move deal" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not yet.");
    expect(action).toHaveBeenCalledWith({
      stage: "lost",
      seen_stage: "lead",
      note: "Spoke today",
      lost_reason: "Chose a rival",
      nurture_until: "",
    });
    expect(screen.getByLabelText("Move to")).toHaveValue("lost");
    expect(screen.getByLabelText("Note")).toHaveValue("Spoke today");
    expect(screen.getByLabelText("Why was it lost? (required)")).toHaveValue(
      "Chose a rival",
    );
  });
});

describe("StageMover, when the deal moves", () => {
  const checks = (["contacted", "c1", "c2"] as const).map((stage) => ({
    stage,
    blocked: null,
  }));
  const moved = async (): Promise<Saved> => ({
    ok: true,
    message: "Deal moved.",
  });

  it("offers the next stage after its own move", async () => {
    const { rerender } = render(
      <StageMover stage="lead" checks={checks} action={moved} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Move deal" }));
    await screen.findByText("Deal moved.");
    rerender(<StageMover stage="contacted" checks={checks} action={moved} />);
    expect(screen.getByLabelText("Move to")).toHaveValue("c1");
    expect(screen.queryByText(/Someone moved this deal/)).toBeNull();
  });

  it("chooses nothing after someone else's move, keeps the note, and says so", () => {
    const { rerender } = render(
      <StageMover stage="lead" checks={checks} action={moved} />,
    );
    fireEvent.change(screen.getByLabelText("Note"), {
      target: { value: "Spoke today" },
    });
    rerender(<StageMover stage="contacted" checks={checks} action={moved} />);
    expect(screen.getByLabelText("Move to")).toHaveValue("");
    expect(screen.getByLabelText("Note")).toHaveValue("Spoke today");
    expect(
      screen.getByText(/Someone moved this deal to Contacted/),
    ).toBeInTheDocument();
  });
});

describe("ActionButton with a question", () => {
  it("does nothing until the question is answered with yes", async () => {
    const action = vi.fn(async (): Promise<Saved> => ({ ok: true }));
    render(
      <ActionButton
        label="New SOW version"
        confirm={{ text: "Version 1 is signed.", yes: "Yes, start" }}
        action={action}
      />,
    );
    const ask = () =>
      fireEvent.click(screen.getByRole("button", { name: "New SOW version" }));
    ask();
    expect(screen.getByText("Version 1 is signed.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText("Version 1 is signed.")).toBeNull();
    expect(action).not.toHaveBeenCalled();
    ask();
    fireEvent.click(screen.getByRole("button", { name: "Yes, start" }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });
});

describe("SowApproval", () => {
  const seen = { monthly_value: 12_500_000, start_on: "2026-02-01" };
  const approve = () =>
    fireEvent.click(screen.getByRole("button", { name: "Approve SOW" }));

  it("sends back exactly the values on the screen", async () => {
    const action = vi.fn(async () => ({ ok: true as const }));
    render(<SowApproval seen={seen} names={{}} action={action} />);
    expect(screen.getByText(/1,25,000/)).toBeInTheDocument();
    approve();
    expect(await screen.findByText("SOW approved.")).toBeInTheDocument();
    expect(action).toHaveBeenCalledExactlyOnceWith(seen);
  });

  it("shows the new values after a change, and approves them only on a new click", async () => {
    const now = { ...seen, monthly_value: 9_000_000 };
    const action = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "This SOW changed.", now })
      .mockResolvedValueOnce({ ok: true });
    render(<SowApproval seen={seen} names={{}} action={action} />);
    approve();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This SOW changed.",
    );
    expect(screen.getByText(/90,000/)).toBeInTheDocument();
    expect(screen.queryByText(/1,25,000/)).toBeNull();
    expect(screen.getAllByText(/· Changed/)).toHaveLength(1);
    expect(action).toHaveBeenCalledTimes(1);
    await screen.findByRole("button", { name: "Approve SOW" });
    approve();
    expect(await screen.findByText("SOW approved.")).toBeInTheDocument();
    expect(action).toHaveBeenLastCalledWith(now);
  });

  it("makes a contract that is not at the approved price or term stand out", () => {
    render(
      <SowApproval
        seen={{
          ...seen,
          contract_fee_differs: true,
          contract_term_differs: false,
        }}
        names={{}}
        action={vi.fn()}
      />,
    );
    expect(screen.getByText(/^Different: the contract fee/)).toHaveClass(
      "text-status-critical",
      "font-semibold",
    );
    expect(screen.getByText("No difference")).not.toHaveClass(
      "text-status-critical",
    );
  });

  it("does not swap the values when the page refreshes behind it", async () => {
    const action = vi.fn(async () => ({ ok: true as const }));
    const { rerender } = render(
      <SowApproval seen={seen} names={{}} action={action} />,
    );
    rerender(
      <SowApproval
        seen={{ ...seen, monthly_value: 9_000_000 }}
        names={{}}
        action={action}
      />,
    );
    expect(screen.getByText(/1,25,000/)).toBeInTheDocument();
    approve();
    await waitFor(() => expect(action).toHaveBeenCalledWith(seen));
  });
});
