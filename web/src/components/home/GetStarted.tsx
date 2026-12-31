import {
  ChevronDown,
  CircleCheck,
  CircleDashed,
  SkipForward,
} from "lucide-react";
import Link from "next/link";
import { Bar } from "@/components/data/Bar";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format";
import { GetStartedStepControls } from "./GetStartedStep";
import { NotLoaded } from "./parts";

/**
 * Get started (P1-T20, docs/02 F27 row 8): the person's own setup steps from
 * their role profile, on top of their home page from the first sign-in. Each
 * step links to the exact page; the first daily update, notifications and
 * policies tick themselves. One slim line that opens, so the numbers stay on
 * top of the page. Shown while any step is open; gone once every step is done
 * or skipped.
 *
 * Read as the person (person_setup_steps policy: their own steps). Links are
 * rendered only as <Link> to an app path the database has checked (P1-T19
 * I-5: person_setup_steps_link_path_check), and checked again here.
 */

export interface SetupStepRow {
  id: string;
  step_code: string;
  label: string;
  link_path: string;
  required: boolean | null;
  due_on: string | null;
  done_at: string | null;
  skipped_reason: string | null;
}

/** Steps only the database ticks (setup.fact_steps in 06_triggers_people). */
export const SELF_TICKING_STEPS: readonly string[] = [
  "first_update",
  "policies",
];

/** The database's app-path rule, again: a link is drawn only to a path inside Kiganto OS. */
export function isStepLink(path: string): boolean {
  return (
    /^\/[A-Za-z0-9._~&+,;=:@%?#/-]*$/.test(path) &&
    !path.includes("//") &&
    !/javascript:/i.test(path)
  );
}

export function stepProgress(steps: readonly SetupStepRow[]) {
  const required = steps.filter((s) => s.required !== false);
  const requiredDone = required.filter(
    (s) => s.done_at !== null || s.skipped_reason !== null,
  ).length;
  const open = steps.filter(
    (s) => s.done_at === null && s.skipped_reason === null,
  ).length;
  return {
    required: required.length,
    requiredDone,
    open,
    complete: requiredDone === required.length,
  };
}

export async function GetStarted({ today }: { today: string }) {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("person_setup_steps")
    .select(
      "id, step_code, label, link_path, required, due_on, done_at, skipped_reason",
    )
    .eq("person_id", me.person.id)
    .order("created_at")
    .order("step_code");

  if (error) {
    return (
      <section aria-label="Get started" data-home-section="get-started">
        <NotLoaded what="Your get-started steps" />
      </section>
    );
  }
  const steps = (data ?? []) as SetupStepRow[];
  const progress = stepProgress(steps);
  if (steps.length === 0 || progress.open === 0) return null;
  const closed = steps.length - progress.open;

  return (
    <section aria-labelledby="home-get-started" data-home-section="get-started">
      <Card tight className="gap-0 py-0">
        <details className="group/steps">
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm [&::-webkit-details-marker]:hidden">
            <h2 id="home-get-started" className="font-medium">
              Get started
            </h2>
            <span className="text-muted-foreground text-[13px]">
              {closed} of {steps.length} done
            </span>
            <Bar
              percent={(closed / steps.length) * 100}
              className="max-w-40 flex-1"
            />
            <span className="text-link ml-auto inline-flex items-center gap-1 text-[13px]">
              <span className="group-open/steps:hidden">Show the steps</span>
              <span className="hidden group-open/steps:inline">
                Hide the steps
              </span>
              <ChevronDown
                aria-hidden="true"
                className="size-4 group-open/steps:rotate-180"
              />
            </span>
          </summary>
          <p className="text-muted-foreground border-t pt-2 text-[13px]">
            {progress.complete
              ? "Your required steps are done. The optional ones are here when you want them."
              : `${progress.requiredDone} of ${progress.required} required steps done.`}
          </p>
          <ol className="flex flex-col divide-y">
            {steps.map((step) => {
              const done = step.done_at !== null;
              const skipped = !done && step.skipped_reason !== null;
              const overdue =
                !done &&
                !skipped &&
                step.due_on !== null &&
                step.due_on < today;
              const Icon = done
                ? CircleCheck
                : skipped
                  ? SkipForward
                  : CircleDashed;
              return (
                <li
                  key={step.id}
                  data-step={step.step_code}
                  data-step-state={done ? "done" : skipped ? "skipped" : "open"}
                  className="flex flex-wrap items-start justify-between gap-2 py-2"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <Icon
                      aria-hidden="true"
                      className={
                        done
                          ? "text-status-ok mt-0.5 size-4 shrink-0"
                          : "text-muted-foreground mt-0.5 size-4 shrink-0"
                      }
                    />
                    <div className="flex min-w-0 flex-col">
                      {isStepLink(step.link_path) && !done && !skipped ? (
                        <Link
                          href={step.link_path}
                          className="text-link text-sm font-medium underline-offset-4 hover:underline focus-visible:underline"
                        >
                          {step.label}
                        </Link>
                      ) : (
                        <span
                          className={
                            done || skipped
                              ? "text-muted-foreground text-sm line-through"
                              : "text-sm font-medium"
                          }
                        >
                          {step.label}
                        </span>
                      )}
                      <span className="text-muted-foreground text-xs">
                        {step.required === false ? "Optional" : "Required"}
                        {skipped
                          ? `. Skipped: ${step.skipped_reason}`
                          : done
                            ? ". Done"
                            : step.due_on
                              ? `. ${overdue ? "Was due" : "Due"} ${formatDate(step.due_on)}`
                              : null}
                      </span>
                    </div>
                  </div>
                  {skipped ? null : (
                    <GetStartedStepControls
                      stepId={step.id}
                      label={step.label}
                      done={done}
                      optional={step.required === false}
                      selfTicking={SELF_TICKING_STEPS.includes(step.step_code)}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </details>
      </Card>
    </section>
  );
}
