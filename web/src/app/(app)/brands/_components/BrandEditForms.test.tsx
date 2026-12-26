import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrandFormState } from "../actions";
import type { BrandRecord } from "../_lib/brand-data";
import { EditBrandForm, NewBrandForm } from "./BrandEditForms";

const sent: Record<string, string>[] = [];
let answer: (values: Record<string, string>) => BrandFormState;
vi.mock("../actions", () => {
  const act = async (_previous: BrandFormState, data: FormData) => {
    const values = Object.fromEntries(data) as Record<string, string>;
    sent.push(values);
    return answer(values);
  };
  return {
    createBrand: act,
    saveBrand: act,
    setContactArchived: act,
    setLinkArchived: act,
  };
});

// Fictional (G-13).
const BRAND: BrandRecord = {
  id: "b1",
  slug: "demo-foods",
  name: "Demo Foods",
  kind: "client",
  status: "active",
  health: null,
  health_reason: null,
  health_updated_at: null,
  industry: null,
  city: null,
  website: null,
  client_since: "2026-01-05",
  next_review_on: null,
  drive_folder_url: null,
  notes: "Read me",
  manager: "Harish T.",
  account_manager_id: "p8",
  updated_at: "2026-03-01T05:00:00.123456+00:00",
};
const MANAGERS = [
  { id: "p8", label: "Harish T." },
  { id: "p9", label: "Isha R." },
];

const manager = () => screen.getByLabelText("Account Manager");
const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
async function submit(button: string) {
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(sent).toHaveLength(before + 1));
}

beforeEach(() => {
  sent.length = 0;
  answer = (values) => ({ error: "Refused", values });
});
afterEach(cleanup);

describe("adding a brand", () => {
  it("keeps every choice after a refusal, then links to the new brand", async () => {
    render(<NewBrandForm managers={MANAGERS} />);
    change(screen.getByLabelText("Brand name"), "Demo Lab");
    change(manager(), "p9");
    change(screen.getByLabelText("Kind"), "internal");
    await submit("Add brand");
    await screen.findByText("Refused");
    expect(screen.getByLabelText("Brand name")).toHaveValue("Demo Lab");
    expect(manager()).toHaveValue("p9");
    expect(screen.getByLabelText("Kind")).toHaveValue("internal");
    answer = () => ({
      saved: true,
      created: { slug: "demo-lab", name: "Demo Lab" },
    });
    await submit("Add brand");
    expect(
      await screen.findByRole("link", { name: "Open Demo Lab" }),
    ).toHaveAttribute("href", "/brands/demo-lab");
    expect(sent[1]).toMatchObject({
      account_manager_id: "p9",
      kind: "internal",
    });
    // Ready for the next one.
    expect(screen.getByLabelText("Brand name")).toHaveValue("");
    expect(manager()).toHaveValue("");
  });
});

describe("editing a brand", () => {
  it("shows the stored values and sends back which version was seen", async () => {
    render(<EditBrandForm brand={BRAND} managers={MANAGERS} />);
    expect(manager()).toHaveValue("p8");
    change(screen.getByLabelText("Read first (optional)"), "");
    await submit("Save brand");
    expect(sent[0]).toMatchObject({
      id: "b1",
      seen: BRAND.updated_at,
      account_manager_id: "p8",
      client_since: "2026-01-05",
      notes: "",
    });
  });

  it("has no Account Manager field for someone who does not set it", () => {
    render(<EditBrandForm brand={BRAND} managers={null} />);
    expect(screen.getByLabelText("Brand name")).toHaveValue("Demo Foods");
    expect(screen.queryByLabelText("Account Manager")).not.toBeInTheDocument();
  });

  it("keeps an Account Manager who has left until another is chosen", () => {
    render(<EditBrandForm brand={BRAND} managers={[MANAGERS[1]]} />);
    expect(manager()).toHaveValue("p8");
    expect(
      screen.getByText("Harish T. (no longer an Account Manager here)"),
    ).toBeInTheDocument();
  });
});
