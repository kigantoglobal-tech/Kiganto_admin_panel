import { Inbox, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  /** What will appear here, e.g. "No tasks yet". */
  title: string;
  /** How to add it, or when it will appear (docs/09 §1 empty states). */
  children?: ReactNode;
  /** A button or link that adds the first one. */
  action?: ReactNode;
  icon?: LucideIcon;
  headingLevel?: 2 | 3;
  className?: string;
}

/** The shared empty state (docs/09 §5). Missing data is never shown as zero (G-10). */
export function EmptyState({
  title,
  children,
  action,
  icon: Icon = Inbox,
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div
      data-plain=""
      className={cn(
        "flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      <span className="bg-selected text-link flex size-10 items-center justify-center rounded-full">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <Heading className="text-base font-semibold">{title}</Heading>
      {children ? (
        <div className="text-muted-foreground max-w-md text-sm">{children}</div>
      ) : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}
