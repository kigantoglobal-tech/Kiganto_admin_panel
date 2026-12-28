import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PageHead } from "@/components/data/Page";
import { navForRole } from "@/lib/nav";
import { Crumbs } from "./Crumbs";

vi.mock("next/navigation", () => ({
  usePathname: () => "/brands/demo-foods",
}));
afterEach(cleanup);

const page = (title: string | null) => (
  <>
    <Crumbs entries={navForRole("founder")} />
    {title ? <PageHead title={title} lede="One brand." /> : null}
  </>
);
const way = () => screen.getByRole("navigation", { name: "Breadcrumb" });

it("the way back ends with the title of the page, and forgets it with the page", () => {
  const { rerender } = render(page("Demo Foods"));
  expect(way()).toHaveTextContent("Brands/Demo Foods");
  rerender(page("Demo Hotels"));
  expect(way()).toHaveTextContent("Brands/Demo Hotels");
  rerender(page(null));
  expect(way()).toHaveTextContent("Brands/Brand");
});
