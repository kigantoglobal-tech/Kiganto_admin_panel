import type { RegisterFormState } from "@/app/(app)/blockers/actions";

/** A stored row as the text its form is filled from. The page fills the form with it and the action compares with it. */
export type Start = Record<string, string>;

/** What the actions of the agency pages answer; read by saved-form.tsx and by save.ts. */
export interface FormState extends RegisterFormState {
  /** Somebody changed a field this save would change; `latest` is the row now, as form text. */
  stale?: boolean;
  latest?: Start;
  /** What the save stored, as form text: the form goes on from here. */
  stored?: Start;
  /** Not saved yet: a question to answer first. The form sends `value` back as "confirm" when the answer is yes. */
  ask?: { question: string; value: string };
  /** Neither saved nor refused. */
  note?: string;
}

/** The value a field was opened with is sent under this plus its name. */
export const WAS = "was:";
