/** The steps a new project can start with (settings.project_steps, Q-33). Pure. */

const WORDS = "no one two three four five six seven eight nine ten".split(" ");

/** "Start with the five steps" */
export function stepsOffer(count: number): string {
  return `Start with the ${WORDS[count] ?? count} step${count === 1 ? "" : "s"}`;
}

const DAY = 86_400_000;

/**
 * A day for each step, spread evenly from the start to the end (both are
 * YYYY-MM-DD and count), the last one on the end. Calendar days: a proposal the
 * person checks, no working-day maths (G-09). None while either is unknown.
 */
export function suggestedDays(
  start: string,
  end: string,
  count: number,
): string[] {
  const from = Date.parse(`${start}T00:00:00Z`);
  const days = Math.round((Date.parse(`${end}T00:00:00Z`) - from) / DAY) + 1;
  if (!(days >= 1)) return [];
  return Array.from({ length: count }, (_, i) =>
    new Date(from + (Math.ceil(((i + 1) * days) / count) - 1) * DAY)
      .toISOString()
      .slice(0, 10),
  );
}

/** The names from the setting; one that is not a list of names offers no steps. */
export function readSteps(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter(
        (name): name is string => typeof name === "string" && !!name.trim(),
      )
    : [];
}
