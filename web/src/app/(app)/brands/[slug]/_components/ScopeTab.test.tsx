import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServiceLine } from "../../_lib/brand-data";
import type { ScopeLine } from "./ScopeData";
import { ScopeTable } from "./ScopeTab";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("./Deliverables", () => ({ DeliverablesSection: () => null }));
afterEach(cleanup);

// Fictional (G-13).
const LINE: ScopeLine = {
  id: "l1",
  deliverable: "Reels",
  quantity_per_month: 8,
  unit: "videos",
  service: { code: "video_production", name: "Video production" },
  branch: "studio",
  department: "Studio",
  lead: "Kunal T.",
};
const service = (code: string, name: string, unit: string): ServiceLine => ({
  code,
  name,
  unit,
  department: null,
  monthly_fee: null,
});
const SERVICES = [
  service("video_production", "Video production", "studio"),
  service("seo_ai_search", "SEO and AI search", "agency"),
];
const show = (over: Partial<Parameters<typeof ScopeTable>[0]> = {}) => {
  cleanup();
  render(
    <ScopeTable
      lines={[LINE]}
      services={SERVICES}
      month={[]}
      record={null}
      {...over}
    />,
  );
  return screen.getAllByRole("row").slice(1);
};

describe("what was agreed", () => {
  it("lists the lines by branch, and a bought service without one as not recorded", () => {
    const [seo, video] = show();
    expect(seo).toHaveTextContent(
      "Kiganto AgencySEO and AI searchNot recorded",
    );
    expect(video).toHaveTextContent(
      "Kiganto StudioVideo productionReels: 8 videosStudio · Kunal T.",
    );
    expect(video).toHaveTextContent("Not planned this month");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("offers to record a missing scope to who may, only where one is missing", () => {
    const [seo, video] = show({ record: "/sales/D-1#sow" });
    expect(
      within(seo).getByRole("link", {
        name: "Record scope of SEO and AI search",
      }),
    ).toHaveAttribute("href", "/sales/D-1#sow");
    expect(within(video).queryByRole("link")).toBeNull();
    show({ services: [SERVICES[0]], record: "/sales/D-1#sow" });
    expect(screen.queryByText("Change")).toBeNull();
  });

  it("never reads a month that did not load as nothing planned", () => {
    expect(show({ month: null })[1]).toHaveTextContent("Could not be loaded");
  });
});
