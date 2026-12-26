import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddCategoryForm, CategoryRow } from "./CategoryForms";
import {
  BriefForm,
  ChecksForm,
  HandoverForm,
  NewItemForm,
  PlanForm,
  ReviewForm,
  StageForm,
} from "./ItemForms";

const actions = vi.hoisted(() => ({
  createItem: vi.fn(),
  savePlan: vi.fn(),
  saveBrief: vi.fn(),
  moveItem: vi.fn(),
  saveFiles: vi.fn(),
  saveChecks: vi.fn(),
  recordReview: vi.fn(),
  handOver: vi.fn(),
  addCategory: vi.fn(),
  saveCategory: vi.fn(),
}));
vi.mock("../actions", () => actions);

const ID = "e2e58000-0000-4000-8000-000000000001";
const A = { id: "a", label: "Asha T." };
const B = { id: "b", label: "Bina T." };

beforeEach(() => {
  for (const action of Object.values(actions)) action.mockReset();
});
afterEach(cleanup);

const PLAN = {
  type: "photo" as const,
  category_id: null,
  owner_id: "a",
  sow_item_id: null,
  shoot_date: null,
  location: null,
  due_on: "2027-03-01",
};
const planOf = (saved: Partial<typeof PLAN> = {}) => (
  <PlanForm
    id={ID}
    current={{ ...PLAN, ...saved }}
    categories={[{ id: "c", label: "Reels" }]}
    owners={[A, B]}
    sowLines={[]}
  />
);
const plan = planOf();
const checksOf = (assetUrl: string, handoverOk: boolean) => (
  <ChecksForm
    id={ID}
    delivered
    deliveredOn="2027-03-01"
    assetUrl={assetUrl}
    checksFiles
    handoverOk={handoverOk}
    rework={false}
    reworkReason={null}
  />
);
const sent = (action: typeof actions.savePlan, call = 0) =>
  action.mock.calls[call][1] as FormData;

describe("a form follows the saved values (Q-1, Q-2)", () => {
  it("shows the owner another lead chose, and keeps its own message", async () => {
    actions.savePlan.mockResolvedValue({ saved: true });
    const { rerender } = render(plan);
    fireEvent.change(screen.getByLabelText("Delivery due"), {
      target: { value: "2027-03-05" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await screen.findByText("Saved.");
    rerender(planOf({ due_on: "2027-03-05" }));
    expect(screen.getByText("Saved.")).toBeVisible();
    expect(screen.getByLabelText("Delivery due")).toHaveValue("2027-03-05");
    rerender(planOf({ due_on: "2027-03-05", owner_id: "b" }));
    expect(screen.getByLabelText("Owner")).toHaveValue("b");
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await waitFor(() => expect(actions.savePlan).toHaveBeenCalledTimes(2));
    expect(sent(actions.savePlan, 1).get("owner_id")).toBe("b");
  });

  it("drops what a refused save had sent once the saved values change", async () => {
    actions.savePlan.mockImplementation(async (_state, data: FormData) => ({
      error: "No.",
      values: Object.fromEntries(data) as Record<string, string>,
    }));
    const { rerender } = render(plan);
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await screen.findByText("No.");
    rerender(planOf({ owner_id: "b" }));
    expect(screen.getByLabelText("Owner")).toHaveValue("b");
  });

  it("keeps the values it was filled with while the choices are open", () => {
    render(plan);
    fireEvent.change(screen.getByLabelText("Owner"), {
      target: { value: "b" },
    });
    const seen = new FormData(screen.getByRole<HTMLFormElement>("form")).get(
      "seen",
    );
    expect(JSON.parse(String(seen))).toEqual(PLAN);
  });

  it("unticks the files check when new files cleared it", async () => {
    actions.saveChecks.mockResolvedValue({ saved: true });
    const { rerender } = render(checksOf("https://drive.example/a", false));
    const box = () =>
      screen.getByLabelText("Files are named, organised and shared");
    fireEvent.click(box());
    fireEvent.click(screen.getByRole("button", { name: "Save checks" }));
    await screen.findByText("Saved.");
    rerender(checksOf("https://drive.example/a", true));
    expect(box()).toBeChecked();
    rerender(checksOf("https://drive.example/b", false));
    expect(box()).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Save checks" }));
    await waitFor(() => expect(actions.saveChecks).toHaveBeenCalledTimes(2));
    expect(sent(actions.saveChecks, 1).has("handover_ok")).toBe(false);
  });

  it("asks for the decision again when the files change, and keeps the note", () => {
    const review = (assetUrl: string) => (
      <ReviewForm id={ID} client={false} assetUrl={assetUrl} />
    );
    const { rerender } = render(review("https://drive.example/a"));
    fireEvent.change(screen.getByLabelText("Decision"), {
      target: { value: "approved" },
    });
    fireEvent.change(screen.getByLabelText("What to change"), {
      target: { value: "Nice crop" },
    });
    rerender(review("https://drive.example/b"));
    expect(screen.getByLabelText("Decision")).toHaveValue("");
    expect(screen.getByLabelText("What to change")).toHaveValue("Nice crop");
  });
});

describe("a chosen value stays after the action", () => {
  it.each([
    ["saved", { saved: true }],
    ["refused", { error: "No.", values: {} }],
  ])("keeps the plan's selects when it is %s", async (_word, answer) => {
    actions.savePlan.mockResolvedValue(answer);
    render(plan);
    fireEvent.change(screen.getByLabelText("Owner"), {
      target: { value: "b" },
    });
    fireEvent.change(screen.getByLabelText("Type"), {
      target: { value: "design" },
    });
    fireEvent.change(screen.getByLabelText("Category"), {
      target: { value: "c" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save plan" }));
    await screen.findByText("saved" in answer ? "Saved." : "No.");
    expect(screen.getByLabelText("Owner")).toHaveValue("b");
    expect(screen.getByLabelText("Type")).toHaveValue("design");
    expect(screen.getByLabelText("Category")).toHaveValue("c");
    const sent = actions.savePlan.mock.calls[0][1] as FormData;
    expect(sent.get("owner_id")).toBe("b");
    expect(sent.get("id")).toBe(ID);
  });

  it("keeps the checkboxes, ticked and unticked", async () => {
    actions.saveChecks.mockResolvedValue({ saved: true });
    render(
      <ChecksForm
        id={ID}
        delivered
        deliveredOn="2027-03-01"
        assetUrl="https://drive.example/a"
        checksFiles
        handoverOk
        rework={false}
        reworkReason={null}
      />,
    );
    const files = screen.getByLabelText(
      "Files are named, organised and shared",
    );
    const rework = screen.getByLabelText(/^Needed rework/);
    fireEvent.click(files);
    fireEvent.click(rework);
    fireEvent.click(screen.getByRole("button", { name: "Save checks" }));
    await screen.findByText("Saved.");
    expect(files).not.toBeChecked();
    expect(rework).toBeChecked();
  });

  it("does not offer or send the files check to someone who did the work", async () => {
    actions.saveChecks.mockResolvedValue({ saved: true });
    render(
      <ChecksForm
        id={ID}
        delivered
        deliveredOn="2027-03-01"
        assetUrl="https://drive.example/a"
        checksFiles={false}
        handoverOk
        rework={false}
        reworkReason={null}
      />,
    );
    expect(screen.queryByLabelText(/^Files are named/)).toBeNull();
    expect(screen.getByText(/someone else checks its files/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Save checks" }));
    await screen.findByText("Saved.");
    const sent = actions.saveChecks.mock.calls[0][1] as FormData;
    expect(sent.has("checks_files")).toBe(false);
  });

  it("keeps the brief confirmation when it is refused", async () => {
    actions.saveBrief.mockResolvedValue({
      error: "The brief is not complete.",
    });
    render(
      <BriefForm
        id={ID}
        title="Shoot"
        shotListUrl={null}
        ready={false}
        canConfirm
      />,
    );
    const box = screen.getByRole("checkbox");
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save brief" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("not complete");
    expect(box).toBeChecked();
  });

  it("keeps a category's switch", async () => {
    actions.saveCategory.mockResolvedValue({ saved: true });
    render(
      <CategoryRow
        category={{ id: ID, code: "reel", name: "Reels", active: true }}
      />,
    );
    fireEvent.click(screen.getByLabelText("In use"));
    fireEvent.click(screen.getByRole("button", { name: "Save Reels" }));
    await screen.findByText("Saved.");
    expect(screen.getByLabelText("In use")).not.toBeChecked();
  });
});

describe("what the forms send and show", () => {
  it("sends the stage of the button pressed", async () => {
    actions.moveItem.mockResolvedValue({ saved: true });
    render(<StageForm id={ID} to={["edit", "cancelled"]} />);
    expect(
      screen.getByRole("button", { name: "Cancel item" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Move to edit" }));
    await waitFor(() => expect(actions.moveItem).toHaveBeenCalled());
    expect((actions.moveItem.mock.calls[0][1] as FormData).get("to")).toBe(
      "edit",
    );
  });

  it("gives an employee no owner choice: the item is theirs", () => {
    const form = (picksOwner: boolean) => (
      <NewItemForm
        brands={[]}
        categories={[]}
        owners={[A, B]}
        me="b"
        picksOwner={picksOwner}
      />
    );
    const { container, rerender } = render(form(false));
    expect(screen.queryByLabelText("Owner")).toBeNull();
    expect(container.querySelector('input[name="owner_id"]')).toHaveValue("b");
    rerender(form(true));
    expect(screen.getByLabelText("Owner")).toHaveValue("b");
  });

  it("asks the Account Manager what the client said, without a score", () => {
    const { rerender } = render(<ReviewForm id={ID} client assetUrl={null} />);
    expect(screen.getByLabelText("What the client said")).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Score/)).toBeNull();
    rerender(<ReviewForm id={ID} client={false} assetUrl={null} />);
    expect(screen.getByLabelText(/^Score/)).toBeInTheDocument();
  });

  it("ties a refused field to its message", async () => {
    actions.handOver.mockResolvedValue({
      fields: { to_department_id: "Choose the receiving department." },
    });
    render(<HandoverForm id={ID} departments={[A]} />);
    fireEvent.click(screen.getByRole("button", { name: "Hand over" }));
    await screen.findByText("Choose the receiving department.");
    expect(screen.getByLabelText("Next team")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("adds a category", async () => {
    actions.addCategory.mockResolvedValue({ saved: true });
    render(<AddCategoryForm />);
    fireEvent.change(screen.getByLabelText("New category"), {
      target: { value: "Unboxing" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add category" }));
    await screen.findByText("Saved.");
    expect((actions.addCategory.mock.calls[0][1] as FormData).get("name")).toBe(
      "Unboxing",
    );
  });
});
