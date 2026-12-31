import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FirstStep } from "./FirstStep";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
afterEach(cleanup);

it("puts the second step in place of the first, so that Cancel leaves the form", () => {
  render(
    <FirstStep action="/tech/defects/new" aria-label="Choose the project">
      <select name="project" defaultValue="TE-1">
        <option value="TE-1">Shop & app</option>
      </select>
      <button type="submit">Next</button>
    </FirstStep>,
  );
  expect(fireEvent.submit(screen.getByRole("form"))).toBe(false);
  expect(router.replace).toHaveBeenCalledWith("/tech/defects/new?project=TE-1");
  expect(router.push).not.toHaveBeenCalled();
});
