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
    /whoever checks this work/,
    "You check this work: approve it or ask for changes once it is submitted. Everything else on it is for its approvers.",
  ],
  [
    /choose the department of the person who gets the task/,
    "Choose the department of the person who gets the task.",
  ],
  [
    /stays in Sales and Sales Operations/,
    "Somebody else gave this task to the sales people, so it stays in Sales and Sales Operations. Give a new task to another team.",
  ],
  [
    /gave this task and cancels it/,
    "You gave this task, so you can change it or cancel it. Whoever does it moves it on, and their Team Lead or head decides on it.",
  ],
  [
    /its person and its due time stay for good/,
    "The work was handed in, so its person and its due time stay. Give a new task instead.",
  ],
  [
    /due time is over already/,
    "This due time is over already. Choose a later one.",
  ],
  [
    /evidence and the progress of a task/,
    "Only the person who does this task adds its evidence and progress.",
  ],
  [
    /submitted the task does not approve it/,
    "You submitted this task, so someone else approves it.",
  ],
  [
    /SOW line cannot be used/,
    "Choose a line of this brand's SOW, or leave the SOW line empty.",
  ],
  [
    /the assignee has left|choose somebody who works here/,
    "This person has left. Choose somebody who works here.",
  ],
  [/tasks_deliverable_url_http/, "Add a full link, starting with https://"],
];

/** "tasks: this person has no department; choose one of Kiganto Agency (docs/04 §3)": the name of a branch, and no more. */
const NO_DEPARTMENT =
  /this person has no department; choose one of ([^(;:]+) \(/;

export function taskErrorMessage(error: DbError): string {
  const text = error.message ?? "";
  const branch = NO_DEPARTMENT.exec(text)?.[1];
  if (branch)
    return `This person has no department of their own. Choose one of ${branch}.`;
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
