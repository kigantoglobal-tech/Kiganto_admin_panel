import type { AppRole } from "@/lib/enums";

/**
 * Who may see and do what, as docs/04 §3 has it, in plain words. The cells are
 * the ones of that table, letter for letter: matrix.test.ts reads the document
 * and fails when one differs, so this page cannot tell another story than the
 * rules do. The database decides (RLS, G-04); nothing is changed here.
 */

/** The columns of the table in docs/04 §3, in its order. */
export const COLUMNS = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "sales_exec",
  "sales_ops",
  "account_manager",
  "team_lead",
  "employee",
  "hr",
  "talent",
  "finance",
  "portal_admin",
] as const satisfies readonly AppRole[];

export const NONE = "—";

/** What a cell of docs/04 §3 says, for somebody who does not know its letters. */
export const WORDS: Readonly<Record<string, string>> = {
  [NONE]: "Nothing",
  R: "Sees all",
  RW: "Sees and changes all",
  S: "Sees their area",
  "S W": "Sees and changes their area",
  O: "Sees their own",
  "O W": "Sees and changes their own",
  "S, assign": "Sees their area, adds people to a brand",
  "brief only": "Sees the brief of a deal",
  "R, own W": "Sees all, writes their own",
  "S, own W": "Sees their area, writes their own",
  "RW, approve": "Sees and changes all, approves",
  "S, mark sent": "Sees their area, marks as sent",
  "RW, send": "Sees and changes all, sends",
  "S, send": "Sees their area, sends",
  "S W, send": "Sees and changes their area, sends",
  "R, O W": "Sees all, writes their own",
  "O W, brand lines": "Writes their own, sees the time on their clients",
  "submitted or missing": "Sees who has sent one, not what it says",
  "flag only": "Sees only whether the documents are complete",
  "S W targets": "Sees their area, sets targets",
  "R, no money": "Sees all but amounts of money",
  "RW, not their own": "Sees and changes all, never their own",
  "S decide": "Decides for their area",
  "R, offer answer and joining":
    "Sees all, records the answer to an offer and the joining",
  raise: "Raises them",
  "on what they can see, plus threads they are in":
    "On what they can open, and in conversations they are in",
  "those they are in, and no others": "Only the chats they are in",
  "R all": "Sees all",
  "integration only": "Sees those of connections and imports",
  "RW (no business thresholds)": "Sees and changes all but business limits",
  "RW, import all but people_private":
    "Sees and sets up all, loads all but private details",
  "import brand members": "Loads who is on a brand",
  "import brands, brand members, contracts":
    "Loads brands, who is on them, and contracts",
  "import people, people costs, holidays":
    "Loads people, their costs, holidays",
  "import billing, people costs": "Loads bills and people's costs",
  "connect, choose, stop; start their own":
    "Connects sheets and stops them, starts those that act for them",
  "start and stop a tab that acts for them":
    "Starts and stops a sheet that acts for them",
};

export interface Row {
  /** The name of the row in docs/04 §3. */
  module: string;
  /** What people call it. */
  name: string;
  /** What the letters leave out, from the notes of docs/04 §3 and §6. */
  note?: string;
  /** The cells in the order of COLUMNS, or one for every role. */
  cells: readonly string[] | string;
}

const _ = NONE;

export const MATRIX: readonly Row[] = [
  {
    module: "Home dashboards",
    name: "Overview",
    note: "A number counts only records the person may open.",
    cells: ["R", "R", "S", "S", "S", "O", "S", "S", "S", "O", "S", "S", "S", "S"], // prettier-ignore
  },
  {
    module: "Brands",
    name: "Brands",
    note: "The two heads and Team Leads add people of their area to a brand; they do not change the brand itself.",
    cells: ["RW", "RW", "S, assign", "S, assign", "RW", _, "R", "S W", "S, assign", "S", _, _, "R", _], // prettier-ignore
  },
  {
    module: "Sales pipeline",
    name: "Sales pipeline",
    note: "Sales Operations see every deal, but no contract fees.",
    cells: ["RW", "RW", _, _, "RW", "O W", "RW", "S W", "brief only", _, _, _, "R", _], // prettier-ignore
  },
  {
    module: "Contracts and fees",
    name: "Contracts and fees",
    note: "Finance changes the number, the tax rate and the payment terms of a contract. Everybody else on a brand sees which services it has, never the amounts.",
    cells: ["RW", "RW", _, _, "RW", _, _, "S", _, _, _, _, "RW", _], // prettier-ignore
  },
  {
    module: "Pitches",
    name: "Pitches",
    cells: ["RW", "RW", _, _, "R, own W", _, _, "S, own W", _, _, _, _, "R", _], // prettier-ignore
  },
  {
    module: "SOW",
    name: "Scope of work (SOW)",
    note: "It holds no price. The amount of a deal is not approved by anyone.",
    cells: ["RW, approve", "RW, approve", "S", "S", "R", _, _, "S W", "S W", "S", _, _, "R", _], // prettier-ignore
  },
  {
    module: "Invoices and payments",
    name: "Invoices and payments",
    cells: ["RW", "RW", _, _, "R", _, _, "S, mark sent", _, _, _, _, "RW", _], // prettier-ignore
  },
  {
    module: "Tasks and projects",
    name: "Tasks and projects",
    note: "A task can be given to anybody. Whoever has nothing here still opens the tasks given to them. The Head of Sales gives tasks to every team, changes those and the ones of Sales and Sales Operations, and only reads projects.",
    cells: ["RW", "RW", "S W", "S W", "S W", "O", "O", "S W", "S W", "O W", _, _, _, _], // prettier-ignore
  },
  {
    module: "Checking tasks",
    name: "Checking tasks",
    note: "Approving the work of others or asking for changes, never their own. The Head of Sales does it for Sales and Sales Operations, HR for Talent, and HR changes nothing else on these tasks. The Business Head checks whoever has no Team Lead or head.",
    cells: ["RW, approve", "RW, approve", "S decide", "S decide", "S decide", _, _, "S decide", "S decide", _, "S decide", _, _, _], // prettier-ignore
  },
  {
    module: "Content, ads, SEO, influencer, studio",
    name: "Content, ads, SEO, influencers and Studio",
    note: "Caps and budgets of an ad account are set by the Team Lead, the Digital Marketing Head, the Business Head and the Founder. The panel never changes a campaign.",
    cells: ["RW", "RW", "S W", "S", "R", _, _, "S", "S W", "S W", _, _, _, _], // prettier-ignore
  },
  {
    module: "Client reports",
    name: "Client reports",
    note: "People write the summary. Every number comes from the panel.",
    cells: ["RW, send", "RW, send", "S, send", "S", "R", _, "R", "S W, send", "S W", "S", _, _, "R", _], // prettier-ignore
  },
  {
    module: "Daily updates",
    name: "Daily updates",
    note: "Everybody but the Portal Admin writes their own. What it says is read by its author, the managers above them, the Business Head and the Founder.",
    cells: ["R, O W", "R, O W", "S", "S", "S", "O W", "O W", "O W, brand lines", "S", "O W", "submitted or missing", "O W", "O W", _], // prettier-ignore
  },
  {
    module: "Weekly summaries",
    name: "Weekly summaries",
    cells: ["RW", "RW", "S", "S", "S", _, _, _, "S W", _, _, _, _, _], // prettier-ignore
  },
  {
    module: "People directory",
    name: "People",
    note: "That somebody is on notice or on leave is shown to HR, the Business Head and the Founder.",
    cells: ["RW", "RW", "R", "R", "R", "R", "R", "R", "R", "R", "RW", "R", "R", "R"], // prettier-ignore
  },
  {
    module: "People private",
    name: "Private details of people",
    cells: ["flag only", _, _, _, _, _, _, _, _, _, "RW", _, _, _], // prettier-ignore
  },
  {
    module: "People costs",
    name: "What people cost",
    cells: ["RW", "RW", _, _, _, _, _, _, _, _, "RW", _, "RW", _], // prettier-ignore
  },
  {
    module: "KPIs and targets",
    name: "KPIs and targets",
    note: "The total score of a person is seen by the Founder, the Business Head and HR only. Nobody sees their own.",
    cells: ["RW", "RW", "S", "S", "S", "O", "O", "O", "S W targets", "O", "R, no money", "O", "O", "O"], // prettier-ignore
  },
  {
    module: "Holidays",
    name: "Holidays",
    cells: ["RW", "RW", "R", "R", "R", "R", "R", "R", "R", "R", "RW", "R", "R", "R"], // prettier-ignore
  },
  {
    module: "Performance reviews",
    name: "Performance reviews",
    note: "A person reads their review once it is shared with them.",
    cells: ["RW, not their own", "RW, not their own", "S", _, "S", "O", "O", "O", "S W", "O", "RW", "O", "O", _], // prettier-ignore
  },
  {
    module: "Leave, HR requests",
    name: "Leave and requests to HR",
    note: "Nobody decides their own. A request about the Business Head is read by the Founder and by who wrote it.",
    cells: ["RW, not their own", "RW, not their own", _, _, _, "O", "O", "O", "S decide", "O", "RW", "O", "O", _], // prettier-ignore
  },
  {
    module: "Hiring",
    name: "Hiring",
    note: "The hiring Team Lead does not see a candidate's email.",
    cells: ["RW, approve", "RW, approve", _, _, _, _, _, _, "S W", _, "R, offer answer and joining", "RW", _, _], // prettier-ignore
  },
  {
    module: "Decisions",
    name: "Decisions",
    note: "They are decided by the Founder and the Business Head.",
    cells: ["RW", "RW", "raise", "raise", "raise", _, _, "raise", "raise", _, _, _, _, _], // prettier-ignore
  },
  {
    module: "Remarks",
    name: "Remarks",
    cells: "on what they can see, plus threads they are in",
  },
  {
    module: "Chats between people",
    name: "Chats between people",
    cells: "those they are in, and no others",
    note: "Only the people in a chat read it. Not even the Founder.",
  },
  {
    module: "Alerts",
    name: "Alerts",
    cells: ["R all", "R all", "S", "S", "S", "O", "O", "O", "S", "O", "S", "S", "S", "integration only"], // prettier-ignore
  },
  {
    module: "Settings, alert thresholds",
    name: "Settings and limits of alerts",
    cells: ["RW", "RW", _, _, _, _, _, _, _, _, _, _, _, "RW (no business thresholds)"], // prettier-ignore
  },
  {
    module: "Integrations, imports, sync runs",
    name: "Connections, imports and sync runs",
    note: "Every row of a file is written as the person who loads it, so nobody loads more than they may enter by hand. Nobody reads a stored key.",
    cells: [
      "RW, import all but people_private",
      "RW, import all but people_private",
      "import brand members",
      "import brand members",
      "import brands, brand members, contracts",
      _,
      _,
      "import brand members",
      "import brand members",
      _,
      "import people, people costs, holidays",
      _,
      "import billing, people costs",
      "RW",
    ],
  },
  {
    module: "Google Sheets, live",
    name: "Google Sheets that are read live",
    note: "Whoever can edit the sheet in Google writes with the rights of the person it acts for, and no more. Only that person can start it. Private details and staff costs only from a sheet shared with nobody else.",
    cells: [
      "connect, choose, stop; start their own",
      "connect, choose, stop; start their own",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "start and stop a tab that acts for them",
      "connect, choose, stop; start their own",
    ],
  },
  {
    module: "Audit log",
    name: "Audit log",
    note: "The Portal Admin sees the changes of the panel's own tables. Nobody changes or deletes an entry.",
    cells: ["R", "R", _, _, _, _, _, _, _, _, _, _, _, "R"], // prettier-ignore
  },
];

/** The cell of a role, as docs/04 writes it. */
export function cellOf(row: Row, role: AppRole): string {
  return typeof row.cells === "string"
    ? row.cells
    : row.cells[(COLUMNS as readonly AppRole[]).indexOf(role)];
}
