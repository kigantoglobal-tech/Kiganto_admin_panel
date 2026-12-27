import type { AxeFinding } from "./axe";

// What a11y.spec.ts looks for on a page, apart from the browser itself, so
// that src/a11y-helpers.test.tsx can check it (P5-T02).

/** One page as one role saw it. */
export interface Look {
  as: string;
  path: string;
  faults: string[];
}

/**
 * Runs in the page: what makes it wider than the screen. Empty when nothing
 * does; else the elements that stick out, the outermost ones, not those that
 * scroll or are cut off inside a frame of their own.
 */
export function sideways(): string[] {
  const root = document.documentElement;
  const width = root.clientWidth;
  if (root.scrollWidth <= width) return [];
  const describe = (e: Element) =>
    `<${e.tagName.toLowerCase()} class="${(e.getAttribute("class") ?? "").slice(0, 80)}"> "${(e.textContent ?? "").trim().replaceAll("\n", " ").slice(0, 40)}"`;
  const kept = (e: Element): boolean => {
    for (let p = e.parentElement; p && p !== root; p = p.parentElement)
      if (p !== document.body && getComputedStyle(p).overflowX !== "visible")
        return true;
    return false;
  };
  const out = [...document.body.querySelectorAll("*")].filter((e) => {
    const box = e.getBoundingClientRect();
    return box.width > 0 && box.right > width + 1 && !kept(e);
  });
  const outer = out.filter((e) => !out.includes(e.parentElement as Element));
  return [
    `${root.scrollWidth} px wide on a screen of ${width} px`,
    ...outer.slice(0, 3).map(describe),
  ];
}

/** A finding of axe in one line: rule, how many, where, why. */
export function axeLine(finding: AxeFinding, width: number): string {
  const where = finding.targets.slice(0, 3).join(" | ");
  const more =
    finding.targets.length > 3 ? ` and ${finding.targets.length - 3} more` : "";
  return `axe at ${width} px: ${finding.rule} (${finding.help}) on ${where}${more}. ${finding.reasons.slice(0, 2).join(" / ")}`;
}

/** What the page shows instead of itself. */
export interface State {
  headings: number;
  noAccess: string | null;
  error: string | null;
  /** The address after the page was there. */
  at: string;
  /** Refused by the content security policy: "directive: what". */
  refused: readonly string[];
  /** thread_badges_for calls from opening the page until it was looked at. */
  badgeCalls: number;
}

/** docs/07 §10: the badges of a page are one call. */
export const BADGE_CALLS = 1;

export function stateFaults(
  visit: { path: string; sendsOn?: boolean; noAccess?: boolean },
  state: State,
): string[] {
  const faults: string[] = [];
  if (!visit.sendsOn && state.at !== visit.path)
    faults.push(`opened ${state.at} instead`);
  if (state.headings !== 1)
    faults.push(`${state.headings} visible level 1 headings, not one`);
  if (state.noAccess !== null && !visit.noAccess)
    faults.push(`shows no access: "${state.noAccess}"`);
  if (state.error !== null) faults.push(`shows an error: "${state.error}"`);
  for (const refused of new Set(state.refused))
    faults.push(`the content security policy refused ${refused}`);
  if (state.badgeCalls > BADGE_CALLS)
    faults.push(
      `${state.badgeCalls} calls for the remark badges, not ${BADGE_CALLS} (docs/07 §10)`,
    );
  return faults;
}

/** Every fault of every page, for one message at the end. */
export function report(looks: readonly Look[]): string {
  const bad = looks.filter((look) => look.faults.length > 0);
  if (bad.length === 0) return "";
  const count = bad.reduce((sum, look) => sum + look.faults.length, 0);
  return [
    `${count} ${count === 1 ? "fault" : "faults"} on ${bad.length} of ${looks.length} pages:`,
    ...bad.flatMap((look) => [
      `${look.path} (${look.as})`,
      ...look.faults.map((fault) => `  - ${fault}`),
    ]),
  ].join("\n");
}
