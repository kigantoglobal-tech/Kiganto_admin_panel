import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Link from "next/link";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { NoAccess } from "./NoAccess";
import { StatusChip } from "./StatusChip";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

afterEach(cleanup);

describe("StatusChip", () => {
  it("shows the label from enums.ts with the status colour", () => {
    render(<StatusChip enumName="task_status" value="changes_requested" />);
    const chip = screen.getByText("Changes requested");
    expect(chip).toHaveAttribute("data-tone", "attention");
    expect(chip.querySelector("[data-dot]")).toHaveAttribute(
      "data-dot",
      "attention",
    );
    // The colour is the dot's alone; the word has the same ink in every chip.
    expect(chip.className).not.toContain("attention");
  });

  it("makes only the word Critical a red pill, and health a dot with its word", () => {
    render(
      <>
        <StatusChip enumName="severity" value="critical" />
        <StatusChip enumName="severity" value="high" />
        <StatusChip enumName="health" value="red" />
      </>,
    );
    expect(screen.getByText("Critical").className).toContain(
      "bg-status-critical/13",
    );
    expect(screen.getByText("High").className).not.toContain("critical");
    const health = screen.getByText("Red");
    expect(health).toHaveAttribute("data-tone", "critical");
    expect(health.className).not.toContain("border");
  });

  it("keeps categories grey", () => {
    render(<StatusChip enumName="social_platform" value="youtube" />);
    expect(screen.getByText("YouTube")).toHaveAttribute("data-tone", "neutral");
  });
});

describe("EmptyState", () => {
  it("says what will appear and offers the action", () => {
    render(
      <EmptyState
        title="No tasks yet"
        action={<button type="button">New task</button>}
      >
        Tasks assigned to you show here.
      </EmptyState>,
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "No tasks yet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Tasks assigned to you show here."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "New task" }),
    ).toBeInTheDocument();
  });
});

describe("NoAccess", () => {
  it("explains in plain words, as a page heading when asked", () => {
    render(
      <NoAccess headingLevel={1} actions={<Link href="/">Go to home</Link>} />,
    );
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "You do not have access to this",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Ask your team lead/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to home" }),
    ).toBeInTheDocument();
  });
});

describe("ErrorState", () => {
  it("is announced, shows no technical detail and retries", () => {
    const retry = vi.fn();
    render(<ErrorState retry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("asks the server again by default", () => {
    render(<ErrorState />);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});
