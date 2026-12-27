import {
  unstable_isUnrecognizedActionError,
  unstable_rethrow,
} from "next/navigation";
import { checkSession } from "./connection";
import { nextOnceId, ONCE, REPEAT, SENT, sentText } from "./once";

/**
 * Every call of a Server Action goes through keepTyped (forms with
 * useActionState) or answerOr (every other call). Without them a call that
 * never gets an answer throws the page into its error state and what was
 * typed is gone (P5, finding S-1). src/keep-typed.test.ts fails on a bare one.
 */

/**
 * What a second press does when the first one did arrive:
 * - "look": it may save a second record, so the person looks first (the default);
 * - "once": it adds a record, and the action inserts it with onceId() (once.ts);
 * - "harmless": it changes nothing more, or the database refuses it.
 */
export type Again = "look" | "once" | "harmless";

const LOST =
  "The server did not answer, so this may or may not have been saved. Nothing you typed is lost.";
const FAILED =
  "Something went wrong on the server, so this may or may not have been saved. Nothing you typed is lost.";
const NEXT_STEP: Record<Again, string> = {
  look: "Before you press again, look in a new tab whether it is there already: pressing again could save it twice.",
  once: "Press again in a moment: it is not saved twice.",
  harmless: "Press again in a moment: it is not saved twice.",
};
export const SIGNED_OUT =
  "You are signed out, so this could not be saved. Nothing you typed is lost: sign in again in a new tab, then come back and press again.";
export const UPDATED =
  "Kiganto OS was updated while this page was open, so this was not saved. Copy what you typed, load the page again and save it there.";
/** For a read that got no answer. */
export const NOT_LOADED =
  "The server did not answer, so this could not be loaded. Try again in a moment.";

/**
 * The words for a call that was not answered. What Next.js throws to move the
 * page (redirect, not found and the like) is not one: it is thrown on.
 */
export async function noAnswer(error: unknown, again: Again): Promise<string> {
  unstable_rethrow(error);
  // First: a signed-out save fails in several ways, none of which says so.
  if ((await checkSession()) === "signed-out") return SIGNED_OUT;
  if (unstable_isUnrecognizedActionError(error)) return UPDATED;
  // The server answers its own error with a digest; a broken connection has none.
  const failed =
    typeof (error as { digest?: unknown } | null)?.digest === "string";
  return `${failed ? FAILED : LOST} ${NEXT_STEP[again]}`;
}

/** Refusals of the two usual shapes, for answerOr. */
export const asMessage = (message: string) => ({ ok: false as const, message });
export const asError = (error: string) => ({ ok: false as const, error });

/** Awaits one call of a Server Action; `lost` makes its answer when none came. */
export async function answerOr<T>(
  call: Promise<T>,
  lost: (text: string) => NoInfer<T>,
  again: Again = "look",
): Promise<T> {
  try {
    return await call;
  } catch (error) {
    return lost(await noAnswer(error, again));
  }
}

/** The part of a form's state that this needs; every form state has it. */
interface FormAnswer {
  error?: string | null;
  values?: Record<string, string>;
}

/** What was sent, as the actions give it back. Boxes with one name are joined by spaces. */
function valuesOf(data: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const name of new Set(data.keys()))
    if (!name.startsWith("$"))
      values[name] = data
        .getAll(name)
        .filter((value) => typeof value === "string")
        .join(" ");
  return values;
}

/** The action of a useActionState form: without an answer it is an error with the typed values. */
export function keepTyped<S extends FormAnswer>(
  action: (previous: S, data: FormData) => Promise<S>,
  again: Again = "look",
): (previous: S, data: FormData) => Promise<S> {
  return async (previous, data) => {
    const { [SENT]: _, ...typed } = previous.values ?? {};
    const sent = again === "once" ? sentText(data) : "";
    if (again === "once")
      data.set(ONCE, nextOnceId(previous.values ?? {}, sent, previous.error));
    if (typed[REPEAT]) data.set(REPEAT, typed[REPEAT]);
    const next = await answerOr(
      action(previous.values ? { ...previous, values: typed } : previous, data),
      // Every other part of a form state is optional.
      (error) =>
        ({
          error,
          values: { ...valuesOf(data), [REPEAT]: "yes" },
        }) satisfies FormAnswer as FormAnswer as S,
      again,
    );
    // Compared with the next press here, not with what the server gives back:
    // that has other line ends and one value of each name.
    return again === "once" && next.values
      ? { ...next, values: { ...next.values, [SENT]: sent } }
      : next;
  };
}
