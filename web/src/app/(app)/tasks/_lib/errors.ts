/**
 * Plain words for a refused task write (docs/09 §6: "Add a reason for
 * blocking", not "Invalid input"). Only the database's own fixed messages
 * (06_triggers_work, guard_tasks) are turned into text; anything else gets a
 * general sentence, so no database detail reaches the page (G-06).
 */
export interface DbError {
  code?: string | null;
  message?: string | null;
}

const KNOWN: readonly [RegExp, string][] = [
  [
    /add a reason for blocking/,
    "Add a reason for blocking and the person who can unblock it.",
  ],
  [/add a reason for cancelling/, "Add a reason for cancelling."],
  [/add a note saying what to change/, "Add a note saying what to change."],
  [
    /worked on the task as its assignee/,
    "You worked on this task as its assignee, so someone else decides its review.",
  ],
  [
    /does not move the due date|due date is frozen/,
    "Only the people who approve this task can change its due date.",
  ],
  [
    /does not reassign the task/,
    "Only the people who approve this task can hand it to someone else.",
  ],
  [
    /moves a task only through the work steps/,
    "As the assignee you move the task through the work steps; approving and cancelling are for its approvers.",
  ],
  [/a closed task is final/, "A closed task cannot be changed."],
  [
    /approved task only moves to closed/,
    "An approved task can only be closed, and a cancelled one is re-opened as assigned.",
  ],
  [/the score is 1 to 5/, "The score is 1 to 5."],
  [
    /approved or sent back for changes only after it is submitted/,
    "A task is approved or sent back for changes only after it is submitted.",
  ],
  [
    /does not file tasks/,
    "Your role does not file tasks. Ask your lead to add it.",
  ],
  [
    /changes only the tasks assigned to it/,
    "You can change only the tasks assigned to you.",
  ],
  [
    /submitted the task does not approve it/,
    "You submitted this task, so someone else approves it.",
  ],
  [
    /no task is assigned to the Founder/,
    "The Founder reads tasks only, so a task cannot be assigned to the Founder.",
  ],
  [
    /no task is reviewed by the Founder/,
    "The Founder reads tasks only, so the Founder cannot be a task's reviewer.",
  ],
  [/the Founder reads tasks only/, "The Founder reads tasks only."],
  [
    /SOW line cannot be used/,
    "Choose a line of this brand's SOW, or leave the SOW line empty.",
  ],
  [/tasks_deliverable_url_http/, "Add a full link, starting with https://"],
];

export function taskErrorMessage(error: DbError): string {
  const text = error.message ?? "";
  for (const [pattern, words] of KNOWN) {
    if (pattern.test(text)) return words;
  }
  if (error.code === "42501") {
    return "You cannot make this change to this task.";
  }
  if (error.code === "23505") {
    return "A task with this key already exists. Try again.";
  }
  if (error.code === "23514" || error.code === "22023") {
    return "Some details are missing or not valid. Check the form and try again.";
  }
  return "The task could not be saved. Try again in a moment.";
}
