import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AlertStrip, type StripAlert } from "./AlertStrip";

vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));
afterEach(cleanup);

const alert = (n: number): StripAlert => ({
  id: `a${n}`,
  title: `Alert ${n}`,
  detail: "Due two days ago",
  severity: "high",
  state: n === 2 ? "acknowledged" : "open",
  first_seen_at: "2026-12-20T05:00:00Z",
});
const strip = (alerts: StripAlert[]) => (
  <AlertStrip
    label="Alerts on this task"
    alerts={alerts}
    hrefOf={(id) => `/tasks/KG-1?alert=${id}`}
    pageKey="tasks"
  />
);

it("shows the first four alerts of a record, and the rest one press away", () => {
  render(strip([1, 2, 3, 4, 5].map(alert)));
  const region = screen.getByRole("region", { name: "Alerts on this task" });
  expect(region).toContainElement(
    screen.getByRole("link", { name: /^Alert 1/ }),
  );
  expect(screen.getByRole("link", { name: /^Alert 1/ })).toHaveAttribute(
    "href",
    "/tasks/KG-1?alert=a1",
  );
  const more = screen.getByText("1 more alert").closest("details");
  expect(more).not.toHaveAttribute("open");
  expect(more).toContainElement(screen.getByText("Alert 5"));
  expect(more).not.toContainElement(screen.getByText("Alert 4"));
  expect(region).toHaveTextContent("5 alerts on this task");
  // The severity is said in words: a dot alone says nothing to many.
  expect(screen.getByRole("link", { name: /^Alert 1/ })).toHaveAccessibleName(
    /High, raised .* Open$/,
  );
});

it("counts one in the singular, says whose it is, and more than it read as more", () => {
  const one = render(strip([{ ...alert(1), about: "Demo Foods" }]));
  expect(screen.getByRole("region")).toHaveTextContent(
    /^1 alert on this task\s*Demo Foods: Alert 1/,
  );
  one.unmount();
  render(
    <AlertStrip
      label="Alerts on this page"
      alerts={[alert(1)]}
      hrefOf={() => "/"}
      pageKey="tasks"
      more
    />,
  );
  expect(screen.getByRole("region")).toHaveTextContent(
    /^More than 1 alerts on this page/,
  );
});

it("is not there without an alert", () => {
  const { container } = render(strip([]));
  expect(container).toBeEmptyDOMElement();
});

it("puts one alert before the title on a phone, and says there how many more", () => {
  render(strip([1, 2, 3].map(alert)));
  const row = (id: string) =>
    document.querySelector(`[data-alert="${id}"]`)!.className;
  expect(row("a1")).not.toContain("max-sm:hidden");
  expect(row("a2")).toContain("max-sm:hidden");
  // Three fit on a wide screen, so there is nothing to open there.
  const more = screen.getByText("2 more alerts").closest("details");
  expect(more).toHaveClass("sm:hidden");
});

it("names the task and the brand once, and ends a name with one full stop", () => {
  render(
    strip([
      {
        ...alert(1),
        title: "Brand turned red: Demo Foods",
        about: "Demo Foods",
        detail: "Account Manager Dev S..",
      },
      { ...alert(4), title: "Task overdue: KG-1", record: "Write the brief" },
    ]),
  );
  expect(screen.getByRole("link", { name: /^Brand/ })).toHaveTextContent(
    /^Brand turned red: Demo Foods Account Manager Dev S\. High, raised/,
  );
  expect(screen.getByRole("link", { name: /^Task/ })).toHaveTextContent(
    /^Task overdue: KG-1 Write the brief\. Due two days ago High/,
  );
});
