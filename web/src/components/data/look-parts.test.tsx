import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  axeFindings,
  namesWithoutTheirText,
} from "@/app/(app)/admin/axe-testing";
import { ENUM_VALUES } from "@/lib/enums";
import { CardGrid, Cols } from "./Cols";
import { FormActions, FormCard, FormGrid, FormWide } from "./FormCard";
import { type ChipLink, LinkChips, PLATFORM_MARKS } from "./LinkChips";

afterEach(cleanup);

describe("Cols", () => {
  it("shows both columns, the main one first", () => {
    const { container } = render(
      <Cols main={<p>List</p>} side={<p>Form</p>} />,
    );
    expect(container.textContent).toBe("ListForm");
    expect(container.firstElementChild!.className).toContain("lg:grid-cols-");
  });

  it("gives the main column the whole width when there is nothing beside it", () => {
    const { container } = render(<Cols main={<p>List</p>} side={null} />);
    expect(container.firstElementChild!.children).toHaveLength(1);
    expect(container.firstElementChild!.className).not.toContain("lg:");
  });
});

describe("CardGrid", () => {
  it("is a named list with one entry a card, and none for what is left out", () => {
    render(
      <CardGrid label="Brands">
        {["Veda", "Urban"].map((name) => (
          <article key={name}>{name}</article>
        ))}
        {null}
      </CardGrid>,
    );
    const list = screen.getByRole("list", { name: "Brands" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("FormCard", () => {
  const card = (
    <FormCard title="Log a pitch" lede="The brand's team sees it." id="pitch">
      <form aria-label="Log a pitch">
        <FormGrid>
          <label>
            Service
            <input name="service" />
          </label>
          <FormWide>
            <label>
              Note
              <textarea name="note" />
            </label>
          </FormWide>
          <FormActions>
            <button type="submit">Save the pitch</button>
          </FormActions>
        </FormGrid>
      </form>
    </FormCard>
  );

  it("is a region with the title as its name and an anchor", async () => {
    const { container } = render(<main>{card}</main>);
    const region = screen.getByRole("region", { name: "Log a pitch" });
    expect(region).toHaveAttribute("id", "pitch");
    expect(
      within(region).getByRole("heading", { level: 3, name: "Log a pitch" }),
    ).toBeInTheDocument();
    expect(await axeFindings(container)).toEqual([]);
  });
});

const LINKS: ChipLink[] = [
  {
    id: "1",
    kind: "website",
    label: "Shop",
    url: "https://veda.example.com/shop",
  },
  { id: "2", kind: "instagram", url: "https://www.instagram.com/veda" },
  { id: "3", kind: "other", label: "Old", url: "javascript:alert(1)" },
];

describe("LinkChips", () => {
  it("links to every address in a new tab, in the order of the platforms", () => {
    render(<LinkChips label="Links of Veda" links={LINKS} />);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://www.instagram.com/veda",
      "https://veda.example.com/shop",
    ]);
    expect(links[0]).toHaveAccessibleName("Instagram (opens in a new tab)");
    expect(links[1]).toHaveAccessibleName("Shop (opens in a new tab)");
    for (const a of links) {
      expect(a).toHaveAttribute("target", "_blank");
      expect(a.getAttribute("rel")).toContain("noopener");
    }
  });

  it("never links to anything but a web address", () => {
    render(<LinkChips label="Links of Veda" links={LINKS} />);
    expect(screen.getByText(/^Old/)).toHaveTextContent(
      "the saved address is not a web address",
    );
    expect(document.querySelector('[href^="javascript"]')).toBeNull();
  });

  it("offers what is missing only to who may add it", async () => {
    const { container, rerender } = render(
      <LinkChips label="Links of Veda" links={LINKS} />,
    );
    expect(screen.queryByRole("link", { name: /^Add/ })).toBeNull();
    rerender(
      <main>
        <LinkChips
          label="Links of Veda"
          links={LINKS}
          add={{ href: "/brands/veda?edit=links" }}
        />
      </main>,
    );
    expect(
      screen.getByRole("link", { name: "Add Google Ads" }),
    ).toHaveAttribute("href", "/brands/veda?edit=links");
    expect(screen.queryByRole("link", { name: "Add Instagram" })).toBeNull();
    expect(screen.getAllByRole("link", { name: /^Add/ })).toHaveLength(8);
    expect(await axeFindings(container)).toEqual([]);
    expect(namesWithoutTheirText(container)).toEqual([]);
  });

  it("is nothing at all without a link", () => {
    const { container } = render(
      <LinkChips label="Links of Veda" links={[]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("white letters are 4.5:1 or more on every platform's colour", () => {
    const light = (hex: string) =>
      [1, 3, 5]
        .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    for (const kind of ENUM_VALUES.link_kind) {
      const { mark, colour } = PLATFORM_MARKS[kind];
      if (typeof mark !== "string") continue;
      const hex = /#[0-9a-f]{6}/.exec(colour)![0];
      expect(1.05 / (light(hex) + 0.05), kind).toBeGreaterThanOrEqual(4.5);
    }
  });
});
