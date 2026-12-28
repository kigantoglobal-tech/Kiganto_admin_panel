import { Check } from "lucide-react";
import { enumLabel } from "@/lib/enums";
import { cn } from "@/lib/utils";
import type { DealPage } from "../../_lib/data";
import { dealSteps, type StepState } from "../../_lib/overview-model";

/** Read out after the name of the step; the look says the same to the eye. */
const SAID: Readonly<Record<StepState, string>> = {
  done: "passed",
  now: "",
  skipped: "not recorded",
  to_come: "to come",
};

/** The way of a deal, from lead to review, with the step it stands on marked. */
export function Steps({ page }: { page: DealPage }) {
  const { deal, moves } = page;
  const lost = deal.stage === "lost";
  const stopped = lost || deal.stage === "nurture";
  return (
    <ol
      aria-label="Steps of this deal"
      className="flex flex-wrap items-center gap-x-1.5 gap-y-2"
    >
      {dealSteps(deal, moves).map(({ stage, state }) => (
        <li
          key={stage}
          data-step={stage}
          data-state={state}
          aria-current={state === "now" ? "step" : undefined}
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px]",
            state === "now"
              ? lost
                ? "border-status-critical/40 bg-status-critical/13 text-status-critical-text font-medium"
                : stopped
                  ? "border-foreground font-medium"
                  : "bg-primary text-primary-foreground border-primary font-medium"
              : state === "done"
                ? "bg-accent text-foreground"
                : "text-muted-foreground border-dashed",
          )}
        >
          {state === "done" ? (
            <Check aria-hidden="true" className="text-status-ok size-3.5" />
          ) : null}
          {enumLabel("opp_stage", stage)}
          {state === "now" ? (
            stopped ? (
              <span> · {lost ? "stopped here" : "put aside here"}</span>
            ) : null
          ) : (
            <span className={state === "skipped" ? undefined : "sr-only"}>
              {" "}
              {SAID[state]}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
