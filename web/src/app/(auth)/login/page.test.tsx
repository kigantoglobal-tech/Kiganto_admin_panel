import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import LoginPage from "./page";

vi.mock("./google-sign-in-button", () => ({
  GoogleSignInButton: () => <button type="button">Sign in with Google</button>,
}));
vi.mock("./login-error", () => ({ LoginError: () => null }));
afterEach(cleanup);

it("signs in on the left and says in four steps how access is decided on the right", () => {
  render(
    <LoginPage
      params={Promise.resolve({})}
      searchParams={Promise.resolve({})}
    />,
  );
  expect(
    screen.getByRole("heading", {
      level: 1,
      name: "Sign in with your company email",
    }),
  ).toBeInTheDocument();
  const steps = screen.getByRole("region", {
    name: "How the panel decides who you are",
  });
  expect(within(steps).getAllByRole("listitem")).toHaveLength(4);
  // Google only: no field that would tell a stranger who works here.
  expect(screen.queryByRole("textbox")).toBeNull();
});
