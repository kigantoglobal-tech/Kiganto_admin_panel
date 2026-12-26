import type { DbError } from "@/app/(app)/tasks/_lib/errors";

/**
 * Plain words for a refused influencer write (docs/09 §6). Only the
 * database's own fixed messages become text; anything else gets a general
 * sentence, so no name, handle or contact detail from the database reaches
 * the page (G-06).
 */
const LINK = "Add a full link, starting with https://, with no password in it.";

const KNOWN: readonly [RegExp, string][] = [
  [/_url_https/, LINK],
  [
    /handle only, not an address/,
    "Enter the handle only, such as @name, not a link or an email address.",
  ],
  [
    /scores a creator and marks one/,
    "Only the Team Lead scores a creator or marks one do not use.",
  ],
  [/follow-up is today or later/, "A follow-up is today or later."],
  [
    /who contacted whom and when/,
    "Who contacted whom and when does not change. Log another contact.",
  ],
  [
    /campaign stays on its brand/,
    "A campaign stays on its brand. Cancel it and add it to the other brand.",
  ],
  [/owner is a person who works here/, "Choose an owner who still works here."],
  [/ends_after_start/, "The end date is on or after the start date."],
  [
    /campaign is over/,
    "This campaign is done or cancelled. Set it back to planning or live before adding creators.",
  ],
  [
    /creator is marked do not use/,
    "This creator is marked do not use, so they cannot join a campaign.",
  ],
  [
    /records only the client's answer/,
    "You record the client's answer: accepted or rejected. The Influencer team makes the other changes.",
  ],
  [
    /not the next step/,
    "The creator cannot move there from here. Reload the page to see where they are now.",
  ],
  [
    /agreed fee comes first/,
    "The Team Lead agrees the fee first. Enter 0 when nothing is paid.",
  ],
  [
    /it is paid; take the payment back/,
    "The fee is paid. Choose Not paid yet before changing it.",
  ],
  [/say when the content is due/, "Say when the content is due."],
  [
    /Team Lead corrects the due and received days/,
    "The content is in, so only the Team Lead corrects the due and received days.",
  ],
  [/content came today or earlier/, "The content came today or earlier."],
  [/approves the content first/, "The Team Lead approves the content first."],
  [
    /Team Lead agrees the fee and approves/,
    "Only the Team Lead sets the fee, approves the content and confirms the disclosure.",
  ],
  [
    /stays as approved from live on/,
    "The post is live, so what they post stays as approved.",
  ],
  [/link to the live post/, "Add the link to the live post."],
  [
    /come once the post is live/,
    "The link, the disclosure check and the results come once the post is live.",
  ],
];

export function influencerErrorMessage(
  error: DbError | null,
  what: string,
): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) if (pattern.test(text)) return words;
  if (error?.code === "42501")
    return `You cannot make this change to this ${what}.`;
  if (error?.code === "23505")
    return /campaign_creators/.test(text)
      ? "This creator is already in the campaign."
      : "This creator is already in the list: the same handle on the same platform.";
  if (["23514", "22023", "23502", "23503"].includes(error?.code ?? ""))
    return "Some details are missing or not valid. Check the form and try again.";
  return `The ${what} could not be saved. Try again in a moment.`;
}
