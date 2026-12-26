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
  /** The last day of approved leave they are on now, for those who may see it. */
  awayUntil?: string | null;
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
  | { ok: true; kinds: KindResult[] }
  /** slow: the database stopped it by the clock, and nothing of it was kept. */
  | { ok: false; error: string; slow?: boolean };

/** What the database takes in one go; the board sends more in parts (parts.ts). */
export const MOVE_LIMIT = 100;
/** How many of a kind the page shows at a time. */
export const SHOWN_LIMIT = 300;

const moveSchema = z.object({
  kind: z.string().regex(/^[a-z_]{1,40}$/),
  id: z.guid(),
  to: z.guid().nullable(),
});

export const handOverSchema = z.object({
  person: z.guid(),
  moves: z.array(moveSchema).min(1).max(MOVE_LIMIT),
  check: z.boolean(),
  /** Moves of earlier parts that a check builds on. */
  before: z.array(moveSchema).max(MOVE_LIMIT).default([]),
  last: z.boolean().default(true),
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
  // An interview is called off to be booked again; a cover ends.
  const groupOf = (m: Move) =>
    m.to ?? (m.kind === "interview" ? "called off" : "ends");
  const groups = [...new Set(moves.map(groupOf))];
  return groups.map((to) => ({
    who:
      to === "ends"
        ? "Ends today"
        : to === "called off"
          ? "Called off, to be booked again"
          : (receivers.find((r) => r.id === to)?.name ?? "Someone else"),
    what: sections
      .flatMap((s) => {
        const n = moves.filter(
          (m) => m.kind === s.kind && groupOf(m) === to,
        ).length;
        return n > 0 ? [countText(n, s)] : [];
      })
      .join(", "),
  }));
}

/** One full stop at the end, whether the database's sentence has it or not. */
export function stop(text: string): string {
  return /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;
}

export function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
