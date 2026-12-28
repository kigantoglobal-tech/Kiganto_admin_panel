import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
vi.mock("../actions", () => ({}));
const { ShortWeights } = await import("./TargetsTab");
afterEach(cleanup);

it("says when the stored weights do not add up to 100, and nothing when they do or there are none", () => {
  const show = (...weights: (number | null)[]) => {
    cleanup();
    render(<ShortWeights rows={weights.map((weight) => ({ weight }))} />);
    return screen.queryByRole("note")?.textContent ?? null;
  };
  expect(show(50, 30, null)).toMatch(/^These weights add up to 80, not 100/);
  expect(show(33.33, 33.33, 33.34)).toBeNull();
  expect(show(null, null)).toBeNull();
});
