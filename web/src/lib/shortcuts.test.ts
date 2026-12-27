// @vitest-environment node
import { expect, it } from "vitest";
import { remarksButton } from "./shortcuts";

it("the search window can be rendered on the server, where there is no page yet (/?tour=1)", () => {
  expect(remarksButton(null)).toBeNull();
});
