import axe from "axe-core";

/**
 * For the page tests of the admin pages: axe on the rendered markup, with the
 * tags of e2e/helpers/axe.ts. What needs a layout (colours, sizes) is left to
 * the browser tests; names, roles and labels are found here already.
 */
export async function axeFindings(container: Element): Promise<string[]> {
  const { violations } = await axe.run(container, {
    runOnly: {
      type: "tag",
      values: [
        "wcag2a",
        "wcag2aa",
        "wcag21a",
        "wcag21aa",
        "wcag22a",
        "wcag22aa",
      ],
    },
    rules: {
      "color-contrast": { enabled: false },
      "target-size": { enabled: false },
    },
  });
  return violations.flatMap((rule) =>
    rule.nodes.map((node) => `${rule.id}: ${node.html.slice(0, 160)}`),
  );
}

/**
 * WCAG 2.5.3: what a link or button shows is part of its name. axe needs a
 * layout to judge this one, so it is checked here by hand.
 */
export function namesWithoutTheirText(container: Element): string[] {
  const text = (element: Element) => {
    const copy = element.cloneNode(true) as Element;
    copy
      .querySelectorAll('.sr-only, [aria-hidden="true"]')
      .forEach((hidden) => hidden.remove());
    return (copy.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  };
  return [...container.querySelectorAll("a[aria-label], button[aria-label]")]
    .filter(
      (element) =>
        !element
          .getAttribute("aria-label")!
          .toLowerCase()
          .includes(text(element)),
    )
    .map((element) => element.outerHTML.slice(0, 200));
}
