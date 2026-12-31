import { expect, type Page } from "@playwright/test";

/**
 * What lies over something else on the page, and what sticks out of it: the
 * boxes of all visible words, buttons, links and fields are measured, and two
 * of them may not cross unless one stands in the other. The top bar and the
 * bottom bar lie over the page on purpose, so each layer is measured by itself.
 */
function measure(): string[] {
  interface Box {
    el: Element;
    name: string;
    words: boolean;
    layer: Element | null;
    left: number;
    right: number;
    top: number;
    bottom: number;
  }
  const KPI = '[data-badge^="kpi"], [data-badge^="kpi"] *';
  const boxes: Box[] = [];
  const found = new Set<string>();
  const short = (text: string | null | undefined) =>
    (text ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const add = (el: Element, rect: DOMRect, name: string, words: boolean) => {
    let { left, right, top, bottom } = rect;
    let layer: Element | null = null;
    let scrolls = false;
    for (let at: Element | null = el; at; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (Number(style.opacity) === 0 || style.clipPath !== "none") return;
      if (at !== document.body && at !== document.documentElement) {
        const frame = at.getBoundingClientRect();
        if (style.overflowX !== "visible") {
          if (/auto|scroll/.test(style.overflowX)) scrolls = true;
          left = Math.max(left, frame.left);
          right = Math.min(right, frame.right);
        }
        if (style.overflowY !== "visible") {
          top = Math.max(top, frame.top);
          bottom = Math.min(bottom, frame.bottom);
        }
      }
      if (style.position === "fixed" || style.position === "sticky") {
        layer = at;
        break;
      }
    }
    if (right - left < 2 || bottom - top < 2) return;
    if (right > innerWidth + 1 && !scrolls)
      found.add(`sticks out of the page: ${name}`);
    boxes.push({ el, name, words, layer, left, right, top, bottom });
  };
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const el = texts.currentNode.parentElement;
    if (!el || !short(texts.currentNode.textContent)) continue;
    if (el.closest("script, style, noscript, option, title")) continue;
    if (!el.checkVisibility({ visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    // The letters themselves, without the free room of the line.
    const size = parseFloat(getComputedStyle(el).fontSize);
    for (const line of range.getClientRects()) {
      const free = Math.max(0, line.height - size) / 2;
      add(
        el,
        new DOMRect(line.x, line.y + free, line.width, line.height - 2 * free),
        `"${short(texts.currentNode.textContent)}"`,
        true,
      );
    }
  }
  for (const el of document.querySelectorAll(
    "a, button, input:not([type=hidden]), select, textarea, summary",
  )) {
    // A link in a sentence is measured by its words.
    if (getComputedStyle(el).display === "inline") continue;
    if (!el.checkVisibility({ visibilityProperty: true })) continue;
    const name = short(el.getAttribute("aria-label") ?? el.textContent);
    add(
      el,
      el.getBoundingClientRect(),
      `${el.tagName.toLowerCase()} "${name}"`,
      false,
    );
  }
  boxes.sort((a, b) => a.top - b.top);
  boxes.forEach((a, index) => {
    for (const b of boxes.slice(index + 1)) {
      if (b.top >= a.bottom) break;
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el))
        continue;
      // The remark button in the corner of a KPI tile: on the tile, but not on its words.
      if (!a.words && !b.words && [a, b].some(({ el }) => el.matches(KPI)))
        continue;
      const wide = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const high = Math.min(a.bottom, b.bottom) - b.top;
      // Borders may share a line, and small print may stand close.
      const least = a.words && b.words ? 3 : a.words || b.words ? 1 : 2;
      if (wide >= 3 && high >= least) found.add(`${a.name} lies on ${b.name}`);
    }
  });
  if (document.documentElement.scrollWidth > innerWidth + 1)
    found.add(`the page is ${document.documentElement.scrollWidth} px wide`);
  return [...found];
}

export async function expectNothingOverlaps(page: Page, where: string) {
  expect(await page.evaluate(measure), where).toEqual([]);
}
