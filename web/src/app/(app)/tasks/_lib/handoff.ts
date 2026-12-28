/** How public.end_ad_request begins the reason of a request for a new ad that nobody needs any more. */
const ENDED = "No longer needed: ";

/** Closed because nobody needed it, by either side; not refused by the other department. */
export const isEnded = (row: {
  status: string;
  decline_reason?: string | null;
}): boolean =>
  row.status === "declined" && (row.decline_reason ?? "").startsWith(ENDED);
