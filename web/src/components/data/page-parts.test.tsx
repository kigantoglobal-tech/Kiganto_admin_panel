import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { axeFindings } from "@/app/(app)/admin/axe-testing";
import { Bar, BarLine } from "./Bar";
import { Figure, Figures } from "./Figures";
import { Page, PageHead } from "./Page";
import { pillClass } from "./pill";
import { Section } from "./Section";
import { Table, Td, Th } from "./Table";

afterEach(cleanup);

describe("Figures", () => {
  it("links each number to its list, with what is seen as the name", () => {
    render(
      <Figures label="Today">
        <Figure
          value={3}
          label="Overdue"
          href="/tasks?view=overdue"
          tone="critical"
          countKey="overdue"
        />
        <Figure value={0} label="Blocked" tone="critical" countKey="blocked" />
        <Figure value="₹4.2L" label="Ad spend" note="1 without an amount" />
      </Figures>,
    );
    const strip = within(screen.getByRole("group", { name: "Today" }));
    const link = strip.getByRole("link", { name: "3 Overdue" });
    expect(link).toHaveAttribute("href", "/tasks?view=overdue");
    expect(link).toHaveAttribute("data-count", "overdue");
    expect(link).toHaveAttribute("data-value", "3");
    expect(strip.getByText("3").className).toContain("text-status-critical");
    // Nothing blocked is no alarm.
    expect(strip.getByText("0").className).not.toContain("critical");
    expect(strip.getByText("1 without an amount")).toBeInTheDocument();
  });

  it("says what is missing in words, never as 0 (G-10)", () => {
    render(
      <Figures label="Numbers">
        <Figure value={null} label="Alerts" countKey="alerts" />
        <Figure words="Not measured yet" label="On time" />
        <Figure value={200} more label="Tasks" />
      </Figures>,
    );
    expect(screen.getByText("Not loaded").parentElement).toHaveAttribute(
      "data-value",
      "",
    );
    expect(screen.getByText("Not measured yet")).toBeInTheDocument();
    expect(screen.getByText("200+")).toBeInTheDocument();
    expect(screen.queryByText("0")).toBeNull();
  });
});

describe("a page of these parts", () => {
  it("has one title, its line, named sections and tables, and passes axe", async () => {
    const { container } = render(
      <main>
        <Page data-test="x">
          <PageHead
            title="Brands"
            lede="Every client brand, its health and who looks after it."
            actions={<button type="button">New brand</button>}
          />
          <Section id="gaps" title="Department gaps" card={false}>
            <Table label="Department gaps" stack>
              <thead>
                <tr>
                  <Th>Department</Th>
                  <Th num>Overdue</Th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <Td l="Department">SEO</Td>
                  <Td l="Overdue" num>
                    1
                  </Td>
                </tr>
              </tbody>
            </Table>
          </Section>
          <Section id="notes" title="Notes" lede="From the last review.">
            <BarLine label="SEO" percent={50} text="1 of 2" />
          </Section>
        </Page>
      </main>,
    );
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    // The section and the frame of its table.
    expect(
      screen.getAllByRole("region", { name: "Department gaps" }),
    ).toHaveLength(2);
    const notes = screen.getByRole("region", { name: "Notes" });
    // The heading stands above the card, not in it.
    const card = notes.querySelector("[data-card]")!;
    expect(card).not.toContainElement(
      within(notes).getByRole("heading", { level: 2 }),
    );
    expect(card).toHaveTextContent("1 of 2");
    const cell = screen.getByRole("cell", { name: "1" });
    expect(cell).toHaveAttribute("data-l", "Overdue");
    expect(cell).toHaveAttribute("data-num", "");
    expect(container.querySelector("table")).toHaveAttribute("data-stack");
    expect(await axeFindings(container)).toEqual([]);
  });
});

describe("Bar and pill", () => {
  it("leaves the space of an unknown share empty and never leaves its track", () => {
    const { container, rerender } = render(<Bar percent={null} />);
    expect(container.firstElementChild).toHaveClass("invisible");
    rerender(<Bar percent={140} />);
    expect(container.querySelector("[style]")).toHaveStyle({ width: "100%" });
  });

  it("fills only the current pill", () => {
    expect(pillClass(true)).toContain("bg-accent border-input");
    expect(pillClass()).toContain("border-transparent");
  });
});
