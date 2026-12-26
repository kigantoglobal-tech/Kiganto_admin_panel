import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrandFormState } from "../actions";
import type { BrandContact } from "../_lib/brand-data";
import {
  ContactForm,
  EndMemberForm,
  HealthForm,
  LinkForm,
  MemberForm,
} from "./BrandForms";

// React resets a form after its action. A dropdown must then show what was
// chosen (refused) or what was stored (saved), never its first value (QA D2).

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
    addMember: act,
    endMember: act,
    reviewHealth: act,
    saveContact: act,
    saveLink: act,
  };
});

const refuse = (values: Record<string, string>) => ({
  error: "Refused",
  values,
});
const save = () => ({ saved: true });
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
async function submit(button: string) {
  const before = sent.length;
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitFor(() => expect(sent).toHaveLength(before + 1));
  await screen.findByRole("button", { name: button });
}

beforeEach(() => {
  sent.length = 0;
  answer = refuse;
});
afterEach(cleanup);

describe("the dropdowns after a save", () => {
  it("adding a link: the platform stays when the address is refused, and is sent again", async () => {
    render(<LinkForm brandId="b1" />);
    choose("Platform", "other");
    choose("Address", "https://a.example");
    await submit("Add link");
    await screen.findByText("Refused");
    expect(screen.getByLabelText("Platform")).toHaveValue("other");
    // A second refusal of the same choice keeps it too.
    await submit("Add link");
    expect(screen.getByLabelText("Platform")).toHaveValue("other");
    answer = save;
    await submit("Add link");
    expect(sent.map((v) => v.kind)).toEqual(["other", "other", "other"]);
    await screen.findByText("Saved.");
    expect(screen.getByLabelText("Platform")).toHaveValue("drive_folder");
  });

  it("adding a person: the person and the role stay when it is refused", async () => {
    render(
      <MemberForm
        brandId="b1"
        people={[
          { id: "p1", label: "Test One" },
          { id: "p2", label: "Test Two" },
        ]}
        roles={["executor", "reviewer"]}
        today="2026-03-10"
      />,
    );
    choose("Person", "p2");
    choose("Role on the brand", "reviewer");
    await submit("Add to the brand");
    await screen.findByText("Refused");
    expect(screen.getByLabelText("Person")).toHaveValue("p2");
    expect(screen.getByLabelText("Role on the brand")).toHaveValue("reviewer");
  });

  it("editing a link: the stored platform shows after it is saved", async () => {
    answer = save;
    const link = {
      id: "l1",
      kind: "drive_folder" as const,
      label: "Creatives",
      url: "https://a.example",
      updated_at: "v1",
    };
    answer = () => ({
      saved: true,
      stored: { kind: "other", updated_at: "v2" },
    });
    const { rerender } = render(<LinkForm brandId="b1" link={link} />);
    choose("Platform", "other");
    await submit("Save link");
    await screen.findByText("Saved.");
    // The page comes back with the stored row.
    rerender(
      <LinkForm
        brandId="b1"
        link={{ ...link, kind: "other", updated_at: "v2" }}
      />,
    );
    expect(screen.getByLabelText("Platform")).toHaveValue("other");
    await submit("Save link");
    expect(sent.map((v) => v.kind)).toEqual(["other", "other"]);
    // A save of one's own moves the version on.
    expect(sent.map((v) => v.seen)).toEqual(["v1", "v2"]);
  });
});

// The page refreshes after every other save on it: a form filled before that
// must send the version its fields came from (review M-1).
describe("a form filled before someone else's change", () => {
  const contact: BrandContact = {
    id: "c1",
    name: "Test Contact",
    designation: null,
    email: null,
    phone: null,
    is_primary: false,
    is_decision_maker: null,
    is_billing: null,
    is_approver: null,
    receives_daily_report: null,
    whatsapp_opt_in: null,
    whatsapp_opt_in_at: null,
    updated_at: "v1",
  };
  const link = {
    id: "l1",
    kind: "other" as const,
    label: "Old",
    url: "https://a.example",
    updated_at: "v1",
  };
  const health = {
    id: "b1",
    health: "amber" as const,
    health_reason: "Old",
    health_updated_at: "v1",
  };
  const member = {
    id: "m1",
    person: "Test One",
    from: "2026-01-01",
    today: "2026-03-10",
  };
  const cases = [
    {
      what: "a contact",
      old: <ContactForm brandId="b1" contact={contact} />,
      newer: (
        <ContactForm
          brandId="b1"
          contact={{ ...contact, is_primary: true, updated_at: "v2" }}
        />
      ),
      button: "Save contact",
      before: { seen: "v1" },
      after: { seen: "v2", is_primary: "on" },
    },
    {
      what: "a link",
      old: <LinkForm brandId="b1" link={link} />,
      newer: (
        <LinkForm
          brandId="b1"
          link={{ ...link, label: "New", updated_at: "v2" }}
        />
      ),
      button: "Save link",
      before: { seen: "v1", label: "Old" },
      after: { seen: "v2", label: "New" },
    },
    {
      what: "the health",
      old: <HealthForm brand={health} />,
      newer: (
        <HealthForm
          brand={{
            ...health,
            health: "red",
            health_reason: "New",
            health_updated_at: "v2",
          }}
        />
      ),
      button: "Save review",
      before: { seen: "v1", health: "amber", reason: "Old" },
      after: { seen: "v2", health: "red", reason: "New" },
    },
    {
      what: "a last day",
      old: <EndMemberForm {...member} ended="2026-02-01" />,
      newer: <EndMemberForm {...member} ended="2026-02-20" />,
      button: "Save last day",
      before: { ended: "2026-02-01", to_date: "2026-02-01" },
      after: { ended: "2026-02-20", to_date: "2026-02-20" },
    },
  ];
  it.each(cases)(
    "$what: sends the old version until the new values are loaded",
    async ({ old, newer, button, before, after }) => {
      const { rerender } = render(old);
      rerender(newer);
      expect(screen.getByText(/cannot be saved over/)).toBeInTheDocument();
      await submit(button);
      expect(sent[0]).toMatchObject(before);
      fireEvent.click(
        screen.getByRole("button", { name: "Load the new values" }),
      );
      expect(screen.getByText("The new values are loaded.")).toHaveFocus();
      expect(screen.queryByText("Refused")).not.toBeInTheDocument();
      await submit(button);
      expect(sent[1]).toMatchObject(after);
    },
  );
});
