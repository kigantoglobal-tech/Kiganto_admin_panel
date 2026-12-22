import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { MeUnavailableError } from "@/lib/auth/me";
import NoAccessPage from "./page";

const getMe = vi.fn();
vi.mock("@/lib/auth/me", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/me")>()),
  getMe: () => getMe(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

/** The page is <main><Suspense><NoAccessPanel/></Suspense></main>: run the panel. */
async function panel(): Promise<ReactElement> {
  const main = NoAccessPage() as ReactElement<{
    children: ReactElement<{ children: ReactElement }>;
  }>;
  const inner = main.props.children.props.children;
  return (inner.type as () => Promise<ReactElement>)();
}

beforeEach(() => {
  getMe.mockReset();
});
afterEach(cleanup);

describe("/no-access", () => {
  it("tells a session without a person that the account has no access, with Sign out", async () => {
    getMe.mockResolvedValue(null);
    render(await panel());
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "This account has no access yet",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Sign out" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Go to home" })).toBeNull();
  });

  it("tells a person with access that the page is not in their role", async () => {
    getMe.mockResolvedValue(meFor("finance"));
    render(await panel());
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "You do not have access to that page",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your role, Finance, does not include it/),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to home" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("shows the error state when the person cannot be read", async () => {
    getMe.mockImplementation(async () => {
      throw new MeUnavailableError("public.me() failed (XX000).");
    });
    render(await panel());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "could not load your account",
    );
  });
});
