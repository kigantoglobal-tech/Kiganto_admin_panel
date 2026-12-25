import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrandFormState } from "../actions";
import { LinkForm, MemberForm } from "./BrandForms";

// React resets a form after its action. A dropdown must then show what was
// chosen (refused) or what was stored (saved), never its first value (QA D2).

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
    };
    const { rerender } = render(<LinkForm brandId="b1" link={link} />);
    choose("Platform", "other");
    await submit("Save link");
    await screen.findByText("Saved.");
    // The page comes back with the stored row.
    rerender(<LinkForm brandId="b1" link={{ ...link, kind: "other" }} />);
    expect(screen.getByLabelText("Platform")).toHaveValue("other");
    await submit("Save link");
    expect(sent.map((v) => v.kind)).toEqual(["other", "other"]);
  });
});
