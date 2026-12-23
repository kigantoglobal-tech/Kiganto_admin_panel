import { expect, test } from "@playwright/test";
import { axeViolations, expectNoAxeViolations } from "./axe";

// The axe self-check: the helper must find violations that are known to be
// there, so the shell's axe test cannot pass by checking nothing.
test.describe("the axe check", () => {
  test("finds known violations and fails on them", async ({ page }) => {
    await page.setContent(`<!doctype html>
      <html>
        <head><title>Known violations</title></head>
        <body>
          <main>
            <h1>Probe</h1>
            <img src="data:,">
            <a href="/" aria-label="Kiganto OS home">
              <span aria-hidden="true">K</span>
              <span aria-hidden="true">Company OS</span>
            </a>
            <p style="color: #aaaaaa; background: #ffffff">Faint text</p>
          </main>
        </body>
      </html>`);
    const rules = (await axeViolations(page)).map((finding) => finding.rule);
    expect(rules).toEqual(
      expect.arrayContaining([
        "html-has-lang", // WCAG 2.0 A
        "image-alt", // WCAG 2.0 A
        "color-contrast", // WCAG 2.0 AA
        "label-content-name-mismatch", // WCAG 2.1 A (QA D1)
      ]),
    );
    await expect(expectNoAxeViolations(page, "the probe page")).rejects.toThrow(
      "axe on the probe page",
    );
  });

  test("passes a page with none", async ({ page }) => {
    await page.setContent(`<!doctype html>
      <html lang="en">
        <head><title>Clean</title></head>
        <body><main><h1>Clean</h1><p>Plain text.</p></main></body>
      </html>`);
    await expectNoAxeViolations(page, "the clean page");
  });
});
