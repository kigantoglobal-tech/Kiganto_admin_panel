import { LockKeyhole } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface NoAccessProps {
  title?: string;
  /** Why, and what the person can do about it. */
  children?: ReactNode;
  /** Links or buttons: back home, sign out. */
  actions?: ReactNode;
  /**
   * The "Request access" form with its reason (F17, components/access):
   * shown full width under the explanation, above the actions.
   */
  request?: ReactNode;
  /** 1 on the /no-access page, 2 inside a page. */
  headingLevel?: 1 | 2;
  className?: string;
}

/**
 * The shared no-access panel (docs/09 §5). It only explains: the database
 * decides access (G-04), so this is shown when it returned nothing for the
 * person, never instead of asking it.
 */
export function NoAccess({
  title = "You do not have access to this",
  children = "Your role does not include this page, or the record is not shared with you. Ask your team lead if you need it.",
  actions,
  request,
  headingLevel = 2,
  className,
}: NoAccessProps) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <section
      aria-labelledby="no-access-heading"
      data-plain=""
      className={cn(
        "bg-card text-card-foreground mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-xl border p-6 text-center shadow-sm sm:p-8",
        className,
      )}
    >
      <span className="bg-selected text-link flex size-11 items-center justify-center rounded-full">
        <LockKeyhole aria-hidden="true" className="size-5" />
      </span>
      <Heading id="no-access-heading" className="text-xl font-semibold">
        {title}
      </Heading>
      <div className="text-muted-foreground text-sm">{children}</div>
      {request ? <div className="w-full text-left">{request}</div> : null}
      {actions ? (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {actions}
        </div>
      ) : null}
    </section>
  );
}
