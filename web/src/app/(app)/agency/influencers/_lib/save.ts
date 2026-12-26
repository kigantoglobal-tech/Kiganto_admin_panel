import { saveChanged as save, type Sent } from "../../_lib/save";
import { influencerErrorMessage } from "./errors";
import type { FormState } from "./form-state";

export { check, readForm } from "../../_lib/save";
export const BASE = "/agency/influencers";

type Form<R extends object> = Omit<
  Parameters<typeof save<R>>[2],
  "table" | "view" | "base" | "errorMessage"
> & {
  table:
    | "creators"
    | "creator_outreach"
    | "influencer_campaigns"
    | "campaign_creators";
  view?: "creators_public";
};

/** saveChanged for the influencer tables: their pages and their words. */
export const saveChanged = <R extends object>(
  sent: Sent,
  data: Record<string, unknown> & { id: string },
  form: Form<R>,
): Promise<FormState> =>
  save<R>(sent, data, {
    ...form,
    base: BASE,
    errorMessage: influencerErrorMessage,
  });
