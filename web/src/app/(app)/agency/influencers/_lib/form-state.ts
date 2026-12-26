import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import type { Start } from "./start";

/** What the influencer actions answer; read by the forms and by save.ts. */
export interface FormState extends RegisterFormState {
  /** Somebody changed a field this save would change; `latest` is the row now, as form text. */
  stale?: boolean;
  latest?: Start;
  /** What the save stored, as form text: the form goes on from here. */
  stored?: Start;
  /** Neither saved nor refused. */
  note?: string;
}

/** The value a field was opened with is sent under this plus its name. */
export const WAS = "was:";
