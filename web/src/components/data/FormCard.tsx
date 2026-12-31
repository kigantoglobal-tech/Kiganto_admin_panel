import { type ReactNode, useId } from "react";
import { cn } from "@/lib/utils";

/**
 * A form on a white card with its title. The form itself stays the page's
 * own: put the <form> inside, and a FormGrid inside that. No "use client"
 * here, so a server page and a client form can both use these.
 */
export function FormCard({
  title,
  lede,
  headingLevel = 3,
  id,
  className,
  children,
}: {
  title: string;
  /** One or two sentences: what happens with what is entered. */
  lede?: ReactNode;
  /** 3 under the h2 of a section, 2 when the card is the section. */
  headingLevel?: 2 | 3;
  /** The anchor of the card, for a button elsewhere that leads to it. */
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  const own = useId();
  const headingId = `${id ?? own}-title`;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn(
        "bg-card flex min-w-0 flex-col gap-4 rounded-xl border p-5",
        className,
      )}
    >
      <div className="flex flex-col gap-1">
        <Heading id={headingId} className="text-base font-semibold">
          {title}
        </Heading>
        {lede ? (
          <div className="text-muted-foreground max-w-prose text-sm">
            {lede}
          </div>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** The fields of a form in up to three columns of at least 220 px; one on a phone. */
export function FormGrid({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(220px,30%)),1fr))] items-start gap-3.5",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Inside a FormGrid: one field over the whole width, such as a long text. */
export function FormWide({ children }: { children: ReactNode }) {
  return <div className="col-span-full min-w-0">{children}</div>;
}

/** The buttons of a form and what was said after saving, at the end of a FormGrid or on their own. */
export function FormActions({ children }: { children: ReactNode }) {
  return (
    <div className="col-span-full flex flex-wrap items-center gap-2">
      {children}
    </div>
  );
}
