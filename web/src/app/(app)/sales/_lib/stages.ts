import { type EnumValue, isEnumValue } from "@/lib/enums";
import { istDateKey } from "@/lib/format";

export type Stage = EnumValue<"opp_stage">;

/** The pipeline in order (docs/02 F3). Lost and nurture are exits. */
export const PIPELINE: readonly Stage[] = [
  "lead",
  "contacted",
  "c1",
  "c2",
  "growth_plan",
  "proposal",
  "negotiation",
  "pro_forma",
  "payment",
  "sow",
  "onboarding",
  "active",
  "review",
];

export type Show = "open" | "won" | "lost" | "nurture" | "all";

export const SHOWS: readonly {
  id: Show;
  label: string;
  stages: readonly Stage[];
  empty: string;
  hint: string;
}[] = [
  {
    id: "open",
    label: "Open deals",
    stages: PIPELINE.slice(0, 11),
    empty: "No open deals you can see",
    hint: "Leads and deals show here until they are active, lost or put aside for later.",
  },
  {
    id: "won",
    label: "Active clients",
    stages: ["active", "review"],
    empty: "No active clients yet",
    hint: "A deal shows here once its onboarding is finished.",
  },
  {
    id: "lost",
    label: "Lost",
    stages: ["lost"],
    empty: "No lost deals",
    hint: "Lost deals show here with the reason and the stage they were lost at.",
  },
  {
    id: "nurture",
    label: "Nurture",
    stages: ["nurture"],
    empty: "No deals put aside for later",
    hint: "Deals to follow up on a later date show here.",
  },
  {
    id: "all",
    label: "All",
    stages: [...PIPELINE, "lost", "nurture"],
    empty: "No deals you can see",
    hint: "Every lead and deal in your scope shows here.",
  },
];

/** Whole calendar days in India since the deal entered its stage; null when that is not recorded (G-10). */
export function daysInStage(
  enteredAt: string | null,
  now: Date,
): number | null {
  if (!enteredAt) return null;
  const day = (key: string) => Date.parse(`${key}T00:00:00Z`) / 86_400_000;
  return Math.max(0, day(istDateKey(now)) - day(istDateKey(enteredAt)));
}

export function daysText(days: number | null): string {
  if (days === null) return "Days in stage not recorded";
  if (days === 0) return "Since today";
  return days === 1 ? "1 day in stage" : `${days} days in stage`;
}

export interface StageCheck {
  stage: Stage;
  /** The database's plain reason; null when the deal can move there. */
  blocked: string | null;
}

/**
 * The stage the picker starts on: the next one in order. Negotiation is
 * optional, so a proposal goes on to pro forma. A lost or nurtured deal has
 * no next stage: the person chooses.
 */
export function nextStage(stage: Stage): Stage | null {
  if (stage === "proposal") return "pro_forma";
  const at = PIPELINE.indexOf(stage);
  return at === -1 ? null : (PIPELINE[at + 1] ?? null);
}

/** What happens to leave a stage (wording from the prototype's pipeline). */
export const TO_LEAVE: Readonly<Record<Stage, string>> = {
  lead: "Name an owner and make the first contact.",
  contacted: "Collect the basic requirement and plan the C1 call.",
  c1: "Hold the C1 call and complete its form.",
  c2: "Hold the C2 call with the Team Leads and complete its form.",
  growth_plan: "Present the growth plan to the client and record the date.",
  proposal: "Send the proposal and book the follow-up.",
  negotiation: "Log each change as a new proposal version.",
  pro_forma: "Send the pro forma invoice for the agreed scope.",
  payment: "Final invoice paid and the sales deed signed.",
  sow: "Write the SOW with the Team Leads, get it approved by the Business Head or the Founder, then get the client's signature.",
  onboarding: "Finish the onboarding checklist.",
  active: "The brand is live.",
  review: "Hold the account review.",
  lost: "Choose a stage to open the deal again.",
  nurture: "Follow up on the planned date, then choose a stage.",
};

export interface NextStep {
  label: string;
  /** A section of the opportunity page. */
  href?: string;
  /** A stage to choose first. */
  stage?: Stage;
}

/** What to do about a refused move: the section that fixes it, or the stage that comes first. */
export function nextStepFor(message: string): NextStep | undefined {
  const first = /^Move the deal to (.+) first\.$/.exec(message);
  if (first) {
    const value = first[1].toLowerCase().replace(/ /g, "_");
    return isEnumValue("opp_stage", value)
      ? { label: `Choose ${first[1]}`, stage: value }
      : undefined;
  }
  // P2-T05: the onboarding gates (their sentences may name an item, a SOW or a contract too).
  if (/onboarding checklist|Link the deal to/.test(message))
    return { label: "Go to onboarding", href: "#onboarding" };
  if (
    /^(Name the|The) Account Manager of this deal|^Check the company name/.test(
      message,
    )
  )
    return { label: "Go to details", href: "#details" };
  if (/^No contract recorded/.test(message))
    return { label: "Go to contract", href: "#contracts" };
  if (/\bC[12]\b/.test(message))
    return { label: "Go to calls", href: "#calls" };
  if (/growth plan/i.test(message))
    return { label: "Go to growth plan", href: "#growth-plan" };
  // The contract is not what was approved (private.contract_blocker); these name the SOW too.
  if (/^The [a-z ]+ (on|of) the contract\b|^The contract of/.test(message))
    return { label: "Go to contract", href: "#contracts" };
  if (/\bSOW\b/.test(message)) return { label: "Go to SOW", href: "#sow" };
  if (/proposal/i.test(message))
    return { label: "Go to proposals", href: "#proposals" };
  return undefined;
}
