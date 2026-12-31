import type { AppRole } from "@/lib/enums";
import { flattenNav, navForRole } from "@/lib/nav";
import { isTop } from "@/lib/top";

/** /admin/roles is read by the Founder and the Business Head (docs/09 §4, as its entry in lib/nav.ts). */
export const rolesAccess = isTop;

export interface RoleWords {
  /** The reach of docs/04 §1, in one line. */
  sees: string;
  does: string;
  may: string;
  /** The home of the role: docs/04 §2. */
  home: string;
}

/** The roles in words: the prototype's (P:376), corrected to docs/04 §1 to §3 and §7. */
export const ROLE_WORDS: Readonly<Record<AppRole, RoleWords>> = {
  founder: {
    sees: "The whole company. Of the private details of people only whether the documents are complete.",
    does: "Sets direction and priorities, looks after the health of the company, and steps in when a decision or an escalation needs it.",
    may: "Assign, change, approve and decide everything, their own work too, but never their own leave or review. Only the Founder makes somebody Founder or Business Head, and approves who becomes HR.",
    home: "The company today by branch, monthly fees, pitch next, sales calls, alerts, what needs attention, decisions and department gaps.",
  },
  business_head: {
    sees: "The whole company but the private details of people. A request to HR about the Business Head is read by the Founder.",
    does: "Runs the branches and the shared functions, keeps promises to clients visible, and turns priorities into work with an owner.",
    may: "Assign, change, approve and decide everything, their own work too, but never their own leave or review. Makes somebody HR only with the Founder's approval.",
    home: "The company today by branch, monthly fees, pitch next, sales calls, alerts, what needs attention, decisions and department gaps.",
  },
  digital_marketing_head: {
    sees: "Kiganto Agency: its departments, its people and the brands with an Agency service. No fees and no deals.",
    does: "Looks after the results of Agency clients, campaigns that need more than one department, and reports. Each Team Lead stays the head of their department.",
    may: "Assign Agency work, add Agency people to its brands, set caps and budgets of ad accounts, send client reports, raise decisions.",
    home: "Brands with a button to every account, alerts, what needs attention, next meetings, decisions raised and department gaps.",
  },
  operations_head: {
    sees: "All four branches: their departments, tasks, projects and brands. No contracts, bills, deals or hiring.",
    does: "Keeps the rhythm across the departments and clears handoffs between teams, without taking over from the Team Leads.",
    may: "Assign work and add people to brands in all four branches, move handoffs and blockers, raise decisions.",
    home: "Brands with a button to every account, alerts, what needs attention, next meetings, decisions raised and department gaps.",
  },
  sales_head: {
    sees: "Every deal, every brand and its contract, and the people in sales and account management.",
    does: "Looks after leads, sales calls, proposals and contracts, and knows where every deal is and who has it.",
    may: "Create and route leads, set the Account Manager of a brand, write contracts, log pitches, raise decisions. A SOW is approved by the Founder or the Business Head.",
    home: "Brands with a button to every account, sales calls today and tomorrow, alerts, what needs attention and decisions raised.",
  },
  sales_exec: {
    sees: "Their own deals and calls. No brands and no fees.",
    does: "Takes sales calls and moves their own deals forward.",
    may: "Change their own deals and calls.",
    home: "Sales calls today and tomorrow, alerts, their own work and next meetings.",
  },
  sales_ops: {
    sees: "Every deal, without contract fees, and every brand.",
    does: "Keeps the data of leads clean, sends each one to the right person and runs the follow-up queue.",
    may: "Route leads and correct deals.",
    home: "Brands, sales calls today and tomorrow, alerts, their own work and next meetings.",
  },
  account_manager: {
    sees: "Their own brands with fees, bills, work and reports, and the deals they are on.",
    does: "Is the link between the client and the company: calls, proposals, start of a client, daily and monthly reports.",
    may: "Take sales calls, move their deals, write the SOW, mark a bill as sent, record what the client answered, send client reports, log pitches, raise decisions.",
    home: "Their brands with a button to every account, sales calls today and tomorrow, alerts, their own work and next meetings.",
  },
  team_lead: {
    sees: "One whole department: its people, tasks and projects, and the brands it works for.",
    does: "Is the head of the department and answers for its work, reviews, updates and KPIs.",
    may: "Assign and review the department's work, add its people to its brands, set KPI targets, decide leave and access requests, ask for a new hire, raise decisions.",
    home: "Brands with a button to every account, alerts, what needs attention, next meetings, decisions raised and what waits for their decision.",
  },
  employee: {
    sees: "Their own work, and the brands and projects they are on.",
    does: "Does the work given to them, keeps tasks and brands up to date, and reports a blocker early.",
    may: "Move their own tasks and work items, hand in evidence, raise blockers.",
    home: "Their brands with a button to every account, alerts, their own work and next meetings.",
  },
  hr: {
    sees: "Every person with private details and costs, leave, requests, reviews, and scorecards without amounts of money. No clients and no deals.",
    does: "Looks after joining, leave, reviews, policies and what people ask HR.",
    may: "Add and change people within limits, run reviews, decide leave, record the answer to an offer and the joining. Never their own.",
    home: "Alerts, their own work, next meetings and what waits for their decision.",
  },
  talent: {
    sees: "Open positions, candidates, interviews and offers.",
    does: "Runs approved hiring from the first contact to the handover to HR.",
    may: "Move candidates through the steps and book interviews. A position is approved by the Founder or the Business Head.",
    home: "Alerts, their own work and next meetings.",
  },
  finance: {
    sees: "Every contract, bill and payment, what people cost, and brands and deals to go with them.",
    does: "Bills clients, records payments and follows up what is late.",
    may: "Write bills, credit notes and payments, the number, tax rate and payment terms of a contract, and what people cost.",
    home: "Alerts, their own work and next meetings.",
  },
  portal_admin: {
    sees: "Who can sign in and with which role, connections, imports and settings. No client, task or HR content.",
    does: "Looks after sign-in, connections, imports and settings.",
    may: "Set up connections and change settings, but no business limits. Changes nobody's role.",
    home: "People who never signed in, the newest changes of the audit log, alerts and their scorecard.",
  },
};

/** The names of a role's menu, as lib/nav.ts gives it to them. */
export function pagesOf(role: AppRole): string[] {
  return flattenNav(navForRole(role)).map((link) => link.label);
}

/** A Team Lead and an employee also get the page of their own department. */
export const byDepartment = (role: AppRole) =>
  role === "team_lead" || role === "employee";

/** What holds for everybody, whatever their role (docs/04 §1, §3 note 15, §5, §7). */
export const FOR_EVERYBODY: readonly string[] = [
  "Role, department, manager and brand teams decide together what somebody opens. A change counts at once.",
  "A request that somebody approves opens one more brand or project for a set time, and ends by itself.",
  "Whoever covers for somebody away decides in their place what the cover names, for that time.",
  "Nobody deletes a record: it is cancelled or taken off, and the audit log keeps who did it.",
  "Nobody can look at the panel as somebody else.",
  "Passwords, card, bank, PAN and Aadhaar numbers are never kept in the panel.",
];
