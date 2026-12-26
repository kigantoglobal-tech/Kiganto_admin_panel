import type { DbError } from "../../_lib/save";

/**
 * Plain words for a refused content write (docs/09 §6). Only the database's own fixed messages
 * (20261226180000_33_content.sql) become text; anything else gets a general sentence, so no database detail reaches
 * the page (G-06).
 */
const LINK = "Add a full link, starting with https://, with no password in it.";

const KNOWN: readonly [RegExp, string][] = [
  [/_url_https/, LINK],
  [
    /before QC has passed/,
    "QC has not passed yet, so the post cannot be scheduled or published.",
  ],
  [
    /QC comes before the client/,
    "QC comes first. A Team Lead who did not work on the post fills the checklist.",
  ],
  [
    /did not work on the post does its QC/,
    "You worked on this post, so someone else does its QC.",
  ],
  [
    /did not work on the post reviews it/,
    "You worked on this post, so someone else reviews it.",
  ],
  [
    /not the one you checked|not the one you saw/,
    "The post was changed after you opened it. Load the page again and look at it once more.",
  ],
  [
    /checklist is not in use/,
    "The checklist was changed meanwhile. Load the page again.",
  ],
  [
    /QC passes when every point/,
    "QC passes when every point is yes, or does not apply where that is allowed. If something is wrong, ask for changes.",
  ],
  [
    /QC has passed already/,
    "QC has passed already. Load the page again to see it.",
  ],
  [
    /QC is done while the post/,
    "QC is done while the post is at internal review. Load the page again to see where it is now.",
  ],
  [
    /no caption and no creative/,
    "There is no caption and no creative to check yet.",
  ],
  [
    /say why QC comes after/,
    "Say why QC comes after the post was scheduled or went out.",
  ],
  [/starts as an idea or a brief/, "A new post starts as an idea or a brief."],
  [
    /others file content as its owner/,
    "You can add posts for yourself. The Team Lead gives them to others.",
  ],
  [
    /owner and the designer are delivery people|owner is a delivery person/,
    "Choose someone from the delivery teams who still works here.",
  ],
  [
    /the post is live, so what went out/,
    "The post is live, so what went out and its planned time stay as they were.",
  ],
  [
    /only the Team Lead takes back or corrects/,
    "Only the Team Lead takes a link back or corrects when a post went live.",
  ],
  [/went live now or earlier/, "A post went live now or earlier."],
  [
    /link is on another post/,
    "This link is on another post already. Each post has its own.",
  ],
  [
    /mark the post as published/,
    "Mark the post as published to record when it went live.",
  ],
  [
    /live without QC/,
    "The post is live without QC. The Team Lead checks it first, or takes the link back.",
  ],
  [
    /goes on without the client/,
    "The client has not answered yet. Only the Team Lead goes on without the answer.",
  ],
  [
    /only the Team Lead cancels/,
    "Only the Team Lead cancels a post, opens it again or takes back that it was published.",
  ],
  [
    /not the next status|reviewed while it is at internal review|recorded while it is at client review|is live already/,
    "The post has moved on since you opened the page. Load it again to see where it is now.",
  ],
  [
    /client's answer is recorded by the brand/,
    "The brand's Account Manager records the client's answer.",
  ],
  [
    /Account Manager records the client's answer/,
    "You record the client's answer. The Social team makes the other changes.",
  ],
  [
    /choose the account first/,
    "Choose the account first, under Edit the post. Without it the post counts in no plan and has no figures.",
  ],
  [
    /without a checklist in use/,
    "One checklist has to be in use. Take another one into use instead.",
  ],
  [/say what to change/, "Say what to change."],
  [
    /1 to 40 different points/,
    "Write 1 to 40 points, one on each line, and at least one that has to be yes.",
  ],
  [/a checklist has a name/, "Enter a name of up to 120 characters."],
  [
    /Team Lead adds an account/,
    "The Team Lead adds an account and sets its plan and owner.",
  ],
  [/enter the handle/, "Enter the handle, such as @name."],
  [/planned posts a month/, "Planned posts a month are 0 to 500."],
  [
    /an account keeps its brand/,
    "This account has been read already, so its handle stays. Add the other account instead.",
  ],
  [
    /social_accounts_one_handle|social_accounts_platform_handle/,
    "This account is in the panel already.",
  ],
  [/qc_templates_one_in_use/, "Another checklist is in use already."],
];

export function contentErrorMessage(
  error: DbError | null,
  what: string,
): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) if (pattern.test(text)) return words;
  if (error?.code === "42501")
    return `You cannot make this change to this ${what}.`;
  if (["23514", "22023", "23502", "23503"].includes(error?.code ?? ""))
    return "Some details are missing or not valid. Check the form and try again.";
  return `The ${what} could not be saved. Try again in a moment.`;
}
