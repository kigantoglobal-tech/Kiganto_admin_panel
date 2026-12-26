import type { DbError } from "@/app/(app)/tasks/_lib/errors";

/**
 * Plain words for a refused Studio write (docs/09 §6). Only the database's own
 * fixed messages (20261225180000_29_studio.sql) become text; anything else
 * gets a general sentence, so no database detail reaches the page (G-06).
 */
const LINK = "Add a full link, starting with https://, with no password in it.";

const KNOWN: readonly [RegExp, string][] = [
  [/_url_https/, LINK],
  [
    /files items for themselves/,
    "You can add items for yourself. Your Team Lead gives work to others.",
  ],
  [
    /only the Team Lead changes the category/,
    "Only the Team Lead changes the category, type, owner, dates, location, handover check and rework.",
  ],
  [
    /owner is a delivery person/,
    "Choose an owner from the delivery teams who still works here.",
  ],
  [
    /choose a category from the current list/,
    "Choose a category from the current list.",
  ],
  [
    /the brief is not complete/,
    "The brief is not complete. Fill what is missing first.",
  ],
  [
    /production has started/,
    "Production has started, so the brief stays confirmed.",
  ],
  [
    /this is not the next stage/,
    "The item cannot move to that stage from here. Reload the page to see where it is now.",
  ],
  [
    /only the Team Lead cancels/,
    "Only the Team Lead cancels an item or opens it again.",
  ],
  [
    /brief must be ready before production/,
    "Confirm the brief before production starts.",
  ],
  [
    /link to the final files/,
    "Add the link to the final files before delivering.",
  ],
  [
    /delivery day is today or earlier/,
    "The delivery day is today or an earlier day.",
  ],
  [
    /corrects the delivery day/,
    "Only the Team Lead corrects the delivery day.",
  ],
  [
    /handover is checked once/,
    "The handover is checked once the item is delivered.",
  ],
  [/say why it needed rework/, "Say why it needed rework."],
  [
    /client's answer is recorded while/,
    "The client's answer is recorded while the item is at client review.",
  ],
  [
    /recorded by the brand's Account Manager/,
    "The brand's Account Manager records the client's answer.",
  ],
  [
    /reviewed while it is at internal review/,
    "An item is reviewed while it is at internal review.",
  ],
  [
    /need an internal approval/,
    "Someone who did not work on this item approves these files first, in internal review.",
  ],
  [
    /someone who did not work on the item reviews it/,
    "You worked on this item, so someone else reviews it.",
  ],
  [
    /someone who did not work on the item checks/,
    "You worked on this item, so someone else checks its files.",
  ],
  [
    /no final files to approve/,
    "Add the link to the final files before approving.",
  ],
  [
    /files are fixed from client review on/,
    "The files are fixed from client review on. Send the item back through Changes to replace them.",
  ],
  [
    /these files are handed over/,
    "These files are handed over. Move the item back to Changes before replacing them.",
  ],
  [
    /save the new files first/,
    "Save the new files link first, then check the files.",
  ],
  [
    /stays on its brand/,
    "An item stays on its brand. Cancel it and add it to the other brand.",
  ],
  [
    /keeps its brand and leaves Studio/,
    "This handoff carries a Studio item, so its brand and the team it comes from stay as they are.",
  ],
  [
    /not the ones you saw/,
    "The final files changed after you opened this page. Reload it and look at the new files first.",
  ],
  [
    /already handed to that team/,
    "This item is already handed to that team, and that handoff is still open.",
  ],
  [/say what to change/, "Say what to change."],
  [
    /once it is delivered and its files are checked/,
    "Hand over the item once it is delivered and its files are checked.",
  ],
];

export function studioErrorMessage(
  error: DbError | null,
  what: string,
): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) {
    if (pattern.test(text)) return words;
  }
  if (error?.code === "42501") {
    return what === "handoff"
      ? "You cannot ask for a handoff on this brand. Ask its Account Manager to request it."
      : `You cannot make this change to this ${what}.`;
  }
  if (error?.code === "23505") return "That name or code is already in use.";
  if (
    error?.code === "23514" ||
    error?.code === "22023" ||
    error?.code === "23502"
  ) {
    return "Some details are missing or not valid. Check the form and try again.";
  }
  return `The ${what} could not be saved. Try again in a moment.`;
}
