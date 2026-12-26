import type {
  HandOverResult,
  HandoverSection,
  KindResult,
  Move,
} from "./model";

/**
 * A hand-over goes to the database in parts: it stops a statement after 8
 * seconds, and what a record costs depends on who moves it. The first part is
 * small and says how fast it goes; the next ones aim at two seconds.
 */
export const FIRST_PART = 25;
export const LARGEST_PART = 100;
const SMALLEST_PART = 5;
const AIM_MS = 2000;

/** Later kinds build on these (a new lead may review, a brand member may own an issue). */
const FIRST_KINDS = [
  "department",
  "unit",
  "report",
  "brand",
  "brand_member",
  "project",
  "project_member",
];

export type Send = (part: {
  moves: Move[];
  before: Move[];
  last: boolean;
}) => Promise<HandOverResult>;

export interface PartsResult {
  /** Every kind once. After a check a kind with a problem moves nothing at all. */
  kinds: KindResult[];
  /** Handed over (or, after a check, looked at). */
  done: Move[];
  /** Set when it stopped before the end: the rest was not reached. */
  error?: string;
}

export async function inParts(
  moves: readonly Move[],
  check: boolean,
  send: Send,
  progress: (done: number, total: number) => void,
  now: () => number = () => performance.now(),
): Promise<PartsResult> {
  const kinds = new Map<string, KindResult>();
  const done: Move[] = [];
  let size = FIRST_PART;
  let at = 0;
  while (at < moves.length) {
    const part = moves.slice(at, at + size);
    progress(at, moves.length);
    const started = now();
    let answer: HandOverResult;
    try {
      answer = await send({
        moves: part,
        before: check
          ? moves
              .slice(0, at)
              .filter((m) => FIRST_KINDS.includes(m.kind))
              .slice(0, LARGEST_PART)
          : [],
        last: at + part.length >= moves.length,
      });
    } catch {
      answer = {
        ok: false,
        error:
          "The connection broke, so the last part may or may not have gone. The lists below show it after the page is loaded again.",
      };
    }
    if (!answer.ok) {
      // Stopped by the clock: nothing of this part was kept, so a smaller one is safe.
      if (answer.slow && part.length > SMALLEST_PART) {
        size = Math.max(SMALLEST_PART, Math.floor(part.length / 2));
        continue;
      }
      return {
        kinds: [...kinds.values()],
        done,
        error: answer.slow
          ? "It takes too long right now. Choose fewer, or try again later."
          : answer.error,
      };
    }
    for (const next of answer.kinds) {
      const was = kinds.get(next.kind) ?? {
        kind: next.kind,
        moved: 0,
        problems: [],
      };
      kinds.set(next.kind, {
        kind: next.kind,
        moved: was.moved + next.moved,
        problems: [...was.problems, ...next.problems],
      });
      if (check || next.problems.length === 0)
        done.push(...part.filter((m) => m.kind === next.kind));
    }
    at += part.length;
    const took = Math.max(1, now() - started);
    size = Math.min(
      LARGEST_PART,
      Math.max(SMALLEST_PART, Math.floor((part.length * AIM_MS) / took)),
    );
  }
  return {
    kinds: [...kinds.values()].map((k) =>
      check && k.problems.length > 0 ? { ...k, moved: 0 } : k,
    ),
    done,
  };
}

/** What a check found able to move: a kind with a problem stays as a whole. */
export function movableOf(
  moves: readonly Move[],
  kinds: readonly KindResult[],
): Move[] {
  const stays = new Set(
    kinds.filter((k) => k.problems.length > 0).map((k) => k.kind),
  );
  return moves.filter((m) => !stays.has(m.kind));
}

/** "40 of 120 were handed over: 30 tasks, 10 brands." */
export function howFar(
  done: readonly Move[],
  total: number,
  sections: readonly Pick<HandoverSection, "kind" | "one" | "many">[],
): string {
  if (done.length === 0) return `None of the ${total} was handed over.`;
  const what = sections.flatMap((s) => {
    const n = done.filter((m) => m.kind === s.kind).length;
    return n > 0 ? [`${n} ${n === 1 ? s.one : s.many}`] : [];
  });
  return `${done.length} of ${total} were handed over: ${what.join(", ")}. The others are where they were.`;
}
