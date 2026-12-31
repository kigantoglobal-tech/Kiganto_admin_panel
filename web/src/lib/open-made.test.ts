// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isFormPage, openMade } from "./open-made";

const from = vi.hoisted(() => ({ page: null as string | null }));
const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(from.page ? { referer: from.page } : {}),
}));

const HOST = "https://panel.test";
beforeEach(() => {
  from.page = null;
  redirect.mockReset();
  redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
});

describe("isFormPage", () => {
  it.each([
    ["/tasks/new", true],
    ["/tasks/new?brand=1", true],
    ["/tasks?view=team&new=1", true],
    ["/brands?add=1", true],
    ["/tasks?tab=templates&open=new", true],
    ["/agency/content", false],
    ["/people?tab=reviews", false],
    ["/tasks?open=KG-1", false],
  ])("%s: %s", (path, is) => expect(isFormPage(HOST + path)).toBe(is));
  it("is not sure without an address", () => {
    expect(isFormPage(null)).toBe(false);
    expect(isFormPage("nonsense")).toBe(false);
  });
});

describe("openMade", () => {
  it("puts the record in place of the page that was only its form", async () => {
    from.page = `${HOST}/tasks/new`;
    await expect(openMade("/tasks/KG-1")).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect.mock.calls).toEqual([["/tasks/KG-1", "replace"]]);
  });
  it("leaves a list with a form on it in the history", async () => {
    from.page = `${HOST}/agency/content`;
    await expect(openMade("/agency/content/1")).rejects.toThrow();
    expect(redirect.mock.calls).toEqual([["/agency/content/1"]]);
  });
});
