import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BrandName } from "./Brand";
import { ThemeToggle } from "./ThemeToggle";

export interface Step {
  title: string;
  text: string;
}

/**
 * The page of somebody who is not in yet (docs/09 §2): what to do on the left,
 * how it goes on in numbered steps on the right, below each other on a narrow
 * screen. Used by /login and by /no-access for an account without a person.
 * Put it in a <main> that is a flex column.
 */
export function SplitPage({
  headingId,
  title,
  lede,
  children,
  stepsTitle,
  steps,
}: {
  headingId?: string;
  title: string;
  lede: ReactNode;
  /** The button, and what went wrong. */
  children: ReactNode;
  stepsTitle: string;
  steps: readonly Step[];
}) {
  return (
    <div className="grid flex-1 min-[961px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <ThemeToggle className="absolute top-3 right-4" />
      <div className="flex min-w-0 flex-col gap-4.5 px-[clamp(16px,4vw,56px)] py-[clamp(24px,5vw,64px)]">
        <BrandName />
        <h1
          id={headingId}
          className="mt-6 text-[clamp(28px,3.4vw,40px)] leading-[1.1] font-semibold tracking-[-1px]"
        >
          {title}
        </h1>
        <div className="text-muted-foreground max-w-[72ch] text-base">
          {lede}
        </div>
        {children}
      </div>
      <section
        aria-labelledby="steps-heading"
        className="bg-card border-t px-[clamp(16px,4vw,48px)] py-[clamp(24px,5vw,56px)] min-[961px]:border-t-0 min-[961px]:border-l"
      >
        <h2
          id="steps-heading"
          className="pr-12 text-xl leading-tight font-semibold tracking-[-0.4px]"
        >
          {stepsTitle}
        </h2>
        <ol role="list" className="mt-3.5">
          {steps.map((step, at) => (
            <li
              key={step.title}
              className="not-last:before:bg-input relative grid grid-cols-[32px_minmax(0,1fr)] gap-3.5 pb-4 not-last:before:absolute not-last:before:top-8 not-last:before:bottom-0 not-last:before:left-[15px] not-last:before:w-px"
            >
              <span
                className={cn(
                  "flex size-8 items-center justify-center rounded-full border text-[13px] font-semibold",
                  at === 0
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-surface-2 border-line",
                )}
              >
                {at + 1}
              </span>
              <span className="min-w-0">
                <span className="block font-medium">{step.title}</span>
                <span className="text-muted-foreground block text-sm">
                  {step.text}
                </span>
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
