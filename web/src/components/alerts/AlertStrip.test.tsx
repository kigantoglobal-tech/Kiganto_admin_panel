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

it("shows the first three alerts of a record, and the rest one press away", () => {
  render(strip([1, 2, 3, 4, 5].map(alert)));
  const region = screen.getByRole("region", { name: "Alerts on this task" });
  expect(region).toContainElement(
    screen.getByRole("link", { name: /^Alert 1/ }),
  );
  expect(screen.getByRole("link", { name: /^Alert 1/ })).toHaveAttribute(
    "href",
    "/tasks/KG-1?alert=a1",
  );
  const more = screen.getByText("2 more alerts").closest("details");
  expect(more).not.toHaveAttribute("open");
  expect(more).toContainElement(screen.getByText("Alert 5"));
  expect(more).not.toContainElement(screen.getByText("Alert 3"));
});

it("is not there without an alert", () => {
  const { container } = render(strip([]));
  expect(container).toBeEmptyDOMElement();
});
