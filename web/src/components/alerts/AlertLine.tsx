import type { ReactNode } from "react";
import { Dot } from "@/components/data/Chip";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { enumLabel, enumTone, type EnumValue } from "@/lib/enums";
import { ruleText } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AlertLink } from "./AlertLink";
import { aboutTitle } from "./subject-names";

/**
 * One open alert in a list (docs/09 §5): what it is and whose, then "Open" at
 * the right edge. The whole line is one link; "Open" is its look, not a second
 * way in. The remark badge stands between the two, where it covers nothing.
 */
export function AlertLine({
  id,
  title,
  about,
  record,
  detail,
  severity,
  end,
  state,
  href,
  pageKey,
  className,
}: {
  id: string;
  title: string;
  /** Whose it is, in front of the title: the brand or the client. Not repeated when the title names it. */
  about?: string | null;
  /** What it is about, in front of the detail: the title of the task. */
  record?: string | null;
  detail: string | null;
  severity: EnumValue<"severity">;
  /** What follows the severity: ", raised Mon 28 Dec, 1:32 pm." */
  end?: string;
  /** A chip behind the title, when somebody is on it already. */
  state?: ReactNode;
  href: string;
  /** The page_key a remark on the alert starts with. */
  pageKey: string;
  className?: string;
}) {
  const name = ruleText(aboutTitle(title, about));
  return (
    <li
      data-alert={id}
      data-remark-anchor={keyId({
        recordType: "alert",
        recordId: id,
        pageKey: null,
        anchor: null,
      })}
      className={cn("group/badge relative py-2.5", className)}
    >
      <AlertLink
        alertId={id}
        href={href}
        className="flex min-w-0 items-center gap-3 rounded-md"
      >
        <span className="min-w-0 flex-1 pr-10 wrap-anywhere">
          <Dot
            tone={enumTone("severity", severity)}
            className="mr-2 inline-block size-2 align-middle"
          />
          <span className="text-sm font-medium">{name}</span>{" "}
          {state ? <>{state} </> : null}
          <span className="text-muted-foreground text-[13px]">
            {record ? `${record}. ` : ""}
            {detail ? `${ruleText(detail)} ` : ""}
            {enumLabel("severity", severity)}
            {end}
          </span>
        </span>{" "}
        <span
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "w-14",
          )}
        >
          Open
        </span>
      </AlertLink>
      <span className="absolute top-1/2 right-16 flex -translate-y-1/2">
        <ThreadBadge
          recordType="alert"
          recordId={id}
          label={`Alert: ${title}`}
          startPageKey={pageKey}
          goTo={href}
          place="Alerts"
        />
      </span>
    </li>
  );
}
