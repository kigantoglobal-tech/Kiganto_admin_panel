import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const saveTarget = vi.fn();
const saveWeights = vi.fn();
vi.mock("../actions", () => ({
  saveTarget: (...args: unknown[]) => saveTarget(...args),
  saveWeights: (...args: unknown[]) => saveWeights(...args),
  setCounting: async () => ({}),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const { TargetForm, WeightsForm } = await import("./KpiForms");
afterEach(cleanup);

const target = (over: Record<string, string> = {}) => (
  <TargetForm
    code="BH-03"
    name="Handoffs"
    unit="pct"
    scope="role"
    earliest="2026-12-21"
    lastMeasured="50%"
    start={{
      target: "80",
      baseline: "60",
      from: "2026-12-21",
      version: "v1",
      ...over,
    }}
  />
);
const seen = (form: HTMLElement) =>
  form.querySelector<HTMLInputElement>('input[name="seen"]')!.value;

it("an open target form keeps the version it was filled from when the page gets a newer one", async () => {
  const { rerender } = render(target());
  const form = screen.getByRole("form", { name: "Target of Handoffs" });
  fireEvent.change(screen.getByLabelText("Target in percent"), {
    target: { value: "85" },
  });
  rerender(target({ target: "95", version: "v2" }));
  expect(seen(form)).toBe("v1");
  expect(screen.getByLabelText("Target in percent")).toHaveValue("85");
  expect(screen.getByText(/cannot be saved over/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Load the new values" }));
  expect(seen(form)).toBe("v2");
  expect(screen.getByLabelText("Target in percent")).toHaveValue("95");
});

it("the person's own save moves the version on", async () => {
  saveTarget.mockResolvedValue({
    saved: true,
    stored: { version: "v2", target: "85", baseline: "60", from: "2026-12-21" },
  });
  render(target());
  const form = screen.getByRole("form", { name: "Target of Handoffs" });
  await act(async () => fireEvent.submit(form));
  await waitFor(() => expect(seen(form)).toBe("v2"));
  expect(screen.getByText("Saved.")).toBeInTheDocument();
});

it("counts the weights while they are typed", () => {
  render(
    <WeightsForm
      role="business_head"
      department={null}
      label="Business Head"
      rows={[
        { code: "BH-01", name: "Delivery", weight: 40 },
        { code: "BH-02", name: "Updates", weight: null },
      ]}
    />,
  );
  expect(screen.getByRole("status")).toHaveTextContent("add up to 40 of 100");
  fireEvent.input(screen.getByLabelText("BH-02 Updates"), {
    target: { value: "60" },
  });
  expect(screen.getByRole("status")).toHaveTextContent("add up to 100 of 100");
  expect(seen(screen.getByRole("form"))).toBe('{"BH-01":40,"BH-02":null}');
});
