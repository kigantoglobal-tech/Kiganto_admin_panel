import { z } from "zod";
import type { AppRole } from "@/lib/enums";

/**
 * Handover (docs/02 F24): the shapes the page and the board share. The kinds,
 * who may receive them and who may move them come from the database
 * (private.handover_kinds); nothing here decides access (G-04).
 */

export interface HandoverPerson {
  id: string;
  name: string;
  role: AppRole;
  department: string | null;
  /** Has left, or the last day has passed. */
  cannotSignIn: boolean;
  /** Only for HR, the Founder and the Business Head. */
  lastDay: string | null;
  open: number;
}

export interface HandoverRecord {
  id: string;
  label: string;
  detail: string | null;
  link: string | null;
}

/** set, member, report: goes to someone. end: only ends. follow: moves with something else. */
export type How = "set" | "member" | "report" | "end" | "follow";

export interface HandoverSection {
  kind: string;
  one: string;
  many: string;
  how: How;
  /** Counted by the system; null when the reader sees only what they can open. */
  total: number | null;
  /** Null: anyone who works here. */
  roles: AppRole[] | null;
  who: string;
  records: HandoverRecord[];
}

export interface Receiver {
  id: string;
  name: string;
  role: AppRole;
}

export interface Move {
  kind: string;
  id: string;
  /** Null for a cover, which ends. */
  to: string | null;
}

export interface KindResult {
  kind: string;
  moved: number;
  problems: { id: string; why: string }[];
}

export type HandOverResult =
  { ok: true; kinds: KindResult[] } | { ok: false; error: string };

/** What the database takes in one go. */
export const MOVE_LIMIT = 300;

export const handOverSchema = z.object({
  person: z.guid(),
  moves: z
    .array(
      z.object({
        kind: z.string().regex(/^[a-z_]{1,40}$/),
        id: z.guid(),
        to: z.guid().nullable(),
      }),
    )
    .min(1)
    .max(MOVE_LIMIT),
  check: z.boolean(),
});

export function countText(
  n: number,
  words: Pick<HandoverSection, "one" | "many">,
): string {
  return `${n} ${n === 1 ? words.one : words.many}`;
}

/** Open things that need a new owner. */
export function openTotal(
  sections: readonly Pick<HandoverSection, "how" | "total">[],
): number {
  return sections
    .filter((s) => s.how !== "follow" && s.how !== "end")
    .reduce((sum, s) => sum + (s.total ?? 0), 0);
}

export const keyOf = (kind: string, id: string) => `${kind}:${id}`;

/** Ticked records and who they go to. */
export type Plan = Readonly<Record<string, Move>>;

/**
 * Gives the ticked records to someone. A kind that person's role does not
 * take is left out and counted, so the page can say so; covers end.
 */
export function assign(
  plan: Plan,
  ticked: ReadonlySet<string>,
  sections: readonly HandoverSection[],
  receiver: Receiver | null,
): { plan: Plan; set: number; left: { kind: string; count: number }[] } {
  const next: Record<string, Move> = { ...plan };
  let set = 0;
  const left: { kind: string; count: number }[] = [];
  for (const section of sections) {
    let skipped = 0;
    for (const { id } of section.records) {
      const key = keyOf(section.kind, id);
      if (!ticked.has(key) || section.how === "follow") continue;
      if (section.how === "end") {
        next[key] = { kind: section.kind, id, to: null };
        set++;
      } else if (
        receiver &&
        (section.roles === null || section.roles.includes(receiver.role))
      ) {
        next[key] = { kind: section.kind, id, to: receiver.id };
        set++;
      } else skipped++;
    }
    if (skipped > 0) left.push({ kind: section.kind, count: skipped });
  }
  return { plan: next, set, left };
}

/** The moves of a plan that are still on the page, in the page's order. */
export function movesOf(
  plan: Plan,
  sections: readonly HandoverSection[],
): Move[] {
  return sections.flatMap((section) =>
    section.records.flatMap(({ id }) => {
      const move = plan[keyOf(section.kind, id)];
      return move ? [move] : [];
    }),
  );
}

/** "Ravi T.: 3 tasks, 1 brand as Account Manager" for each receiver. */
export function planText(
  moves: readonly Move[],
  sections: readonly HandoverSection[],
  receivers: readonly Receiver[],
): { who: string; what: string }[] {
  const people = [...new Set(moves.map((m) => m.to))];
  return people.map((to) => ({
    who: to
      ? (receivers.find((r) => r.id === to)?.name ?? "Someone else")
      : "Ends today",
    what: sections
      .flatMap((s) => {
        const n = moves.filter((m) => m.kind === s.kind && m.to === to).length;
        return n > 0 ? [countText(n, s)] : [];
      })
      .join(", "),
  }));
}

export function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
