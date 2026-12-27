import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrandFormState } from "../actions";
import type { BrandRecord } from "../_lib/brand-data";
import {
  ArchiveContactForm,
  ArchiveLinkForm,
  BringBackForm,
  EditBrandForm,
  NewBrandForm,
} from "./BrandEditForms";
import { Disclosure } from "./BrandForms";
import { Panel } from "./BrandParts";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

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
    addMember: act,
    endMember: act,
    reviewHealth: act,
    saveContact: act,
    saveLink: act,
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
  fireEvent.click(screen.getByRole("button", { name: button, hidden: true }));
  await waitFor(() => expect(sent).toHaveLength(before + 1));
}

beforeEach(() => {
  sent.length = 0;
  refresh.mockReset();
  answer = (values) => ({ error: "Refused", values });
});
afterEach(() => {
  cleanup();
  // What a panel said is kept for a few seconds (lib/kept-notice.ts).
  sessionStorage.clear();
});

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

// Review M-1: another form on the page refreshes it with someone else's
// change, while these fields still show the old values.
describe("a brand that changed after the form was filled", () => {
  const NEWER: BrandRecord = {
    ...BRAND,
    name: "Their name",
    notes: "Their notes",
    account_manager_id: "p9",
    manager: "Isha R.",
    updated_at: "2026-03-02T05:00:00+00:00",
  };
  const OLD = {
    seen: BRAND.updated_at,
    name: "Demo Foods",
    account_manager_id: "p8",
    notes: "Read me",
  };
  const page = (brand: BrandRecord) => (
    <Disclosure label="Edit the brand">
      <EditBrandForm brand={brand} managers={MANAGERS} />
    </Disclosure>
  );
  const load = () =>
    fireEvent.click(
      screen.getByRole("button", { name: "Load the new values", hidden: true }),
    );

  it.each([
    ["closed", false],
    ["open", true],
  ])(
    "sends the version its fields came from, when it was %s",
    async (_, open) => {
      const { container, rerender } = render(page(BRAND));
      container.querySelector("details")!.open = open;
      rerender(page(NEWER));
      container.querySelector("details")!.open = true;
      expect(screen.getByText(/cannot be saved over/)).toBeVisible();
      change(screen.getByLabelText("Client since (optional)"), "2026-02-01");
      await submit("Save brand");
      expect(sent[0]).toMatchObject(OLD);
    },
  );

  it("stays refused after a refused save, until the new values are loaded", async () => {
    answer = (values) => ({ error: "Refused", stale: true, values });
    const { rerender } = render(page(BRAND));
    change(screen.getByLabelText("Read first (optional)"), "Mine");
    await submit("Save brand");
    await screen.findByText("Refused");
    rerender(page(NEWER));
    await submit("Save brand");
    expect(sent[1]).toMatchObject({ ...OLD, notes: "Mine" });
    load();
    expect(screen.getByLabelText("Brand name")).toHaveValue("Their name");
    expect(manager()).toHaveValue("p9");
    expect(screen.getByLabelText("Read first (optional)")).toHaveValue(
      "Their notes",
    );
    expect(screen.queryByText("Refused")).not.toBeInTheDocument();
    await submit("Save brand");
    expect(sent[2]).toMatchObject({
      seen: NEWER.updated_at,
      name: "Their name",
      account_manager_id: "p9",
      notes: "Their notes",
    });
  });

  it("fetches the new values when the page does not have them yet", async () => {
    answer = (values) => ({ error: "Refused", stale: true, values });
    const { rerender } = render(page(BRAND));
    await submit("Save brand");
    await screen.findByText("Refused");
    load();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/nothing newer to load/),
    ).toBeInTheDocument();
    refresh.mockImplementation(() => rerender(page(NEWER)));
    load();
    await waitFor(() =>
      expect(screen.getByLabelText("Brand name")).toHaveValue("Their name"),
    );
  });

  it("cannot be saved while the new values load (P3-T10 review M-1)", async () => {
    let arrive = () => {};
    const { rerender } = render(page(BRAND));
    // The new brand comes with the refresh, once `arrive` is called.
    refresh.mockImplementation(async () => {
      await new Promise<void>((resolve) => (arrive = resolve));
      rerender(page(NEWER));
    });
    answer = (values) => ({ error: "Refused", stale: true, values });
    const save = () =>
      screen.getByRole("button", { name: "Save brand", hidden: true });
    await submit("Save brand");
    fireEvent.click(await screen.findByText("Load the new values"));
    await waitFor(() => expect(save()).toBeDisabled());
    await act(async () => arrive());
    await waitFor(() => expect(save()).toBeEnabled());
    expect(screen.getByLabelText("Brand name")).toHaveValue("Their name");
  });

  it("moves on with the person's own save", async () => {
    answer = (values) => ({
      saved: true,
      stored: { name: values.name, notes: values.notes, updated_at: "v2" },
    });
    const { rerender } = render(page(BRAND));
    change(screen.getByLabelText("Read first (optional)"), "Mine");
    await submit("Save brand");
    await screen.findByText("Saved.");
    rerender(page({ ...BRAND, notes: "Mine", updated_at: "v2" }));
    expect(screen.queryByText(/cannot be saved over/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Read first (optional)")).toHaveValue("Mine");
    await submit("Save brand");
    expect(sent[1]).toMatchObject({ seen: "v2", notes: "Mine" });
  });
});

// Review L-5: the form is gone with its row, so the panel says it.
describe("archiving and bringing back", () => {
  it.each([
    [
      "Archive contact",
      <ArchiveContactForm
        key="a"
        id="c1"
        name="Ravi"
        successors={null}
        last={false}
      />,
      "Ravi is archived and listed in History.",
    ],
    [
      "Archive link",
      <ArchiveLinkForm key="b" id="l1" name="Creatives" />,
      "Creatives is archived and listed in History.",
    ],
    [
      "Bring back Ravi",
      <BringBackForm key="c" kind="contact" id="c1" name="Ravi" />,
      "Ravi is back under Client contacts.",
    ],
    [
      "Bring back Creatives",
      <BringBackForm key="d" kind="link" id="l1" name="Creatives" />,
      "Creatives is back under Files and links.",
    ],
  ])(
    "%s: is said in the panel, which gets the focus",
    async (button, form, said) => {
      const panel = (row: typeof form | null) => (
        <Panel id="p" title="The panel" announces>
          {row}
        </Panel>
      );
      const { container, rerender } = render(panel(form));
      const result = container.querySelector("[data-panel-result]");
      expect(result).toHaveTextContent("");
      await submit(button);
      await screen.findByText("Refused");
      expect(result).toHaveTextContent("");
      answer = () => ({ saved: true });
      await submit(button);
      await waitFor(() => expect(result).toHaveTextContent(said));
      rerender(panel(null));
      expect(result).toHaveTextContent(said);
      expect(result).toHaveAttribute("role", "status");
      expect(screen.getByRole("heading", { name: "The panel" })).toHaveFocus();
    },
  );
});
