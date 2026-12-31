import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PeopleDialog, type PeopleTask } from "./PeopleDialog";

const direct = vi.fn(async (id: string) => `chat-with-${id}`);
const group = vi.fn(async (name: string, people: readonly string[]) =>
  [name, ...people].join("|"),
);
const add = vi.fn(async (chat: string, people: readonly string[]) => {
  void [chat, people];
});
const colleague = (id: string, name: string, about: string) => ({
  id,
  name,
  about,
  words: `${name} ${about}`.toLowerCase(),
});
vi.mock("./data", () => ({
  ChatsError: Error,
  loadColleagues: async () => [
    colleague("p2", "Jai T.", "Employee · SEO"),
    colleague("p3", "Harish T.", "Account Manager"),
    colleague("p4", "Isha T.", "Team Lead · Social media"),
  ],
  startDirectChat: (id: string) => direct(id),
  startGroupChat: (name: string, people: readonly string[]) =>
    group(name, people),
  addToChat: (chat: string, people: readonly string[]) => add(chat, people),
}));

const done = vi.fn();
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);
async function open(task: PeopleTask) {
  render(
    <PeopleDialog task={task} meId="p1" onClose={() => {}} onDone={done} />,
  );
  const box = within(await screen.findByRole("dialog"));
  await box.findByRole("list", { name: "Colleagues" });
  return box;
}

it("one person is a chat of two", async () => {
  const box = await open({ kind: "new" });
  fireEvent.click(box.getByRole("button", { name: /^Jai T/ }));
  expect(box.queryByRole("textbox", { name: "Group name" })).toBeNull();
  fireEvent.click(box.getByRole("button", { name: "Start chat" }));
  await waitFor(() => expect(done).toHaveBeenCalledWith("chat-with-p2"));
  expect(group).not.toHaveBeenCalled();
});

it("more are a group, which needs a name", async () => {
  const box = await open({ kind: "new" });
  const search = box.getByRole("searchbox", { name: "Search people" });
  for (const text of ["harish", "social"]) {
    fireEvent.change(search, { target: { value: text } });
    fireEvent.keyDown(search, { key: "Enter" });
  }
  expect(
    within(box.getByRole("list", { name: "Chosen" })).getAllByRole("listitem"),
  ).toHaveLength(2);
  const name = box.getByRole("textbox", { name: "Group name" });
  fireEvent.submit(name.closest("form")!);
  expect(await box.findByRole("alert")).toHaveTextContent(
    "Give the group a name.",
  );
  expect(name).toHaveFocus();
  fireEvent.change(name, { target: { value: "Diwali plan" } });
  fireEvent.click(box.getByRole("button", { name: "Make group" }));
  await waitFor(() => expect(done).toHaveBeenCalledWith("Diwali plan|p3|p4"));
  expect(direct).not.toHaveBeenCalled();
});

it("adding says that the old messages are read too, and leaves out who is in it", async () => {
  const box = await open({
    kind: "add",
    chatId: "c1",
    name: "Diwali plan",
    inside: ["p1", "p2"],
  });
  expect(
    box.getByText(/can read everything that was written in this group before/),
  ).toBeInTheDocument();
  expect(box.queryByRole("button", { name: /^Jai T/ })).toBeNull();
  fireEvent.click(box.getByRole("button", { name: /^Harish T/ }));
  fireEvent.click(box.getByRole("button", { name: "Add to group" }));
  await waitFor(() => expect(add).toHaveBeenCalledWith("c1", ["p3"]));
  expect(done).toHaveBeenCalledWith("c1");
});

it("a refusal keeps what was chosen", async () => {
  direct.mockRejectedValueOnce(new Error("Jai T. cannot use the panel."));
  const box = await open({ kind: "new" });
  fireEvent.click(box.getByRole("button", { name: /^Jai T/ }));
  fireEvent.click(box.getByRole("button", { name: "Start chat" }));
  expect(await box.findByRole("alert")).toHaveTextContent(
    "Jai T. cannot use the panel.",
  );
  expect(done).not.toHaveBeenCalled();
  expect(box.getByRole("list", { name: "Chosen" })).toBeInTheDocument();
});
