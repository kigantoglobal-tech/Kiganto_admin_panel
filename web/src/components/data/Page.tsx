import type { ReactNode } from "react";
import { PageName } from "@/components/layout/page-name";
import { cn } from "@/lib/utils";

/** The stack of a page: 36 px between its sections. PageHead comes first. */
export function Page({
  className,
  children,
  ...rest
}: {
  className?: string;
  children: ReactNode;
} & { [data: `data-${string}`]: string | undefined }) {
  return (
    <div {...rest} className={cn("flex min-w-0 flex-col gap-9", className)}>
      {children}
    </div>
  );
}

/**
 * The top of a page (docs/09 §1): the title and one line that says what the
 * page is for. The line is not optional: a page that cannot say it is not
 * finished.
 */
export function PageHead({
  title,
  lede,
  above,
  actions,
  children,
}: {
  title: ReactNode;
  /** One or two plain sentences: what is on the page, and what one does here. */
  lede: ReactNode;
  /** Over the title: the page bar, or the way back to the list. */
  above?: ReactNode;
  /** The button that starts something new, to the right of the title. */
  actions?: ReactNode;
  /** Under the line: chips and facts of a record, tabs. */
  children?: ReactNode;
}) {
  return (
    // Page puts 36 px below; the prototype has 22 under the head.
    <div className="-mb-3.5 flex min-w-0 flex-col gap-2">
      {typeof title === "string" ? <PageName name={title} /> : null}
      {above}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <h1 className="max-w-full min-w-0 text-2xl font-semibold wrap-anywhere">
          {title}
        </h1>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>
      <div className="text-muted-foreground max-w-[72ch] text-base">{lede}</div>
      {children ? (
        <div className="flex min-w-0 flex-col gap-2 pt-2">{children}</div>
      ) : null}
    </div>
  );
}
