import { expect, test, type Page } from "@playwright/test";
import type { AxeResults, Result, RunOptions } from "axe-core";

// Accessibility checks for the e2e tests (docs/09 §7, G-14: WCAG 2.2 AA).
// axe-core is a devDependency at the version eslint-plugin-jsx-a11y already
// used (4.14.1); its script is injected into the page under test. The axe
// self-check, axe.spec.ts, proves the check finds known violations.
//
// The script goes in as an inline <script>, which the content security policy
// allows (src/lib/security-headers.ts, P5-T01), so no test has to bypass it.

const AXE_SCRIPT = require.resolve("axe-core/axe.min.js");

/** WCAG 2.0, 2.1 and 2.2, levels A and AA. */
export const WCAG_TAGS = [
  "wcag2a",
  "wcag2aa",
  "wcag21a",
  "wcag21aa",
  "wcag22a",
  "wcag22aa",
] as const;

export interface AxeFinding {
  rule: string;
  impact: string | null;
  help: string;
  targets: string[];
  /** Why axe decided as it did, once each (from its check messages). */
  reasons: string[];
}

interface Axe {
  run(context: Document, options: RunOptions): Promise<AxeResults>;
}

/**
 * Runs axe with the WCAG A and AA rules on the page as it is now. Violations
 * fail; "incomplete" is what axe could not decide alone (needs a person).
 */
export async function axeCheck(
  page: Page,
): Promise<{ violations: AxeFinding[]; incomplete: AxeFinding[] }> {
  if (!(await page.evaluate(() => "axe" in window))) {
    await page.addScriptTag({ path: AXE_SCRIPT });
  }
  return page.evaluate(
    async (tags) => {
      const { axe } = window as unknown as { axe: Axe };
      const results = await axe.run(document, {
        runOnly: { type: "tag", values: tags },
        resultTypes: ["violations", "incomplete"],
      });
      const findings = (list: Result[]) =>
        list.map((result) => ({
          rule: result.id,
          impact: result.impact ?? null,
          help: result.help,
          targets: result.nodes.map((node) => node.target.join(" ")),
          reasons: [
            ...new Set(
              result.nodes.flatMap((node) =>
                [...node.any, ...node.all, ...node.none].map(
                  (check) => check.message,
                ),
              ),
            ),
          ],
        }));
      return {
        violations: findings(results.violations),
        incomplete: findings(results.incomplete),
      };
    },
    [...WCAG_TAGS],
  );
}

/** Every axe violation of the WCAG A and AA rules on the page as it is now. */
export async function axeViolations(page: Page): Promise<AxeFinding[]> {
  return (await axeCheck(page)).violations;
}

/**
 * Fails, listing every rule and element, if axe finds any violation. What
 * axe left for a person to decide is noted on the test (annotation and log
 * line "axe incomplete"), so the report can list it.
 */
export async function expectNoAxeViolations(page: Page, where: string) {
  // Scrolled, any control can be half under the bar at the top and then reads as too small to touch.
  await page.evaluate(() => window.scrollTo(0, 0));
  // A colour that is still fading reads as too little contrast.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const { violations, incomplete } = await axeCheck(page);
  if (incomplete.length > 0) {
    const description = `${where}: ${incomplete
      .map(
        (finding) =>
          `${finding.rule} (${finding.targets.length}: ${finding.targets.join(" | ")}; why: ${finding.reasons.join(" / ")})`,
      )
      .join("; ")}`;
    test.info().annotations.push({ type: "axe incomplete", description });
    console.log(`axe incomplete, for a person to check: ${description}`);
  }
  expect(violations, `axe on ${where}`).toEqual([]);
}
