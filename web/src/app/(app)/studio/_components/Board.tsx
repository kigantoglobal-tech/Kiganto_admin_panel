import Link from "next/link";
import { dayText } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import type { StudioItem } from "../_lib/data";
import {
  beforeProduction,
  BOARD_STAGES,
  briefMissing,
  isLate,
  type StudioStage,
} from "../_lib/model";

export function DueText({
  item,
  today,
}: {
  item: Pick<StudioItem, "stage" | "due_on" | "delivered_on">;
  today: string;
}) {
  if (item.stage === "delivered")
    return <>Delivered {dayText(item.delivered_on, "on a day not recorded")}</>;
  return isLate(item, today) ? (
    <span className="text-status-critical font-medium">
      Due {dayText(item.due_on)}, late
    </span>
  ) : (
    <>Due {dayText(item.due_on)}</>
  );
}

/** Where the brief stands, for an item that has not started production. */
function BriefText({ item }: { item: StudioItem }) {
  if (!beforeProduction(item.stage) || item.stage === "cancelled") return null;
  if (item.brief_ready)
    return <span className="text-status-ok text-xs">Brief ready</span>;
  const missing = briefMissing(item);
  return (
    <span className="text-status-attention text-xs">
      {missing.length > 0
        ? `Brief needs: ${missing.join(", ").toLowerCase()}`
        : "Brief to be confirmed"}
    </span>
  );
}

function Card({
  item,
  today,
  alert,
}: {
  item: StudioItem;
  today: string;
  alert?: AlertBadgeCount;
}) {
  return (
    <li
      data-studio-item={item.id}
      className="group/badge bg-card flex flex-col gap-1 rounded-lg border p-3 text-[13px]"
    >
      <span>
        <Link
          href={`/studio/${item.id}`}
          className="font-medium underline-offset-4 hover:underline"
        >
          {item.title}
        </Link>{" "}
        <span className={BEHIND_TEXT}>
          <ThreadBadge
            recordType="studio_item"
            recordId={item.id}
            label={item.title}
            startPageKey="studio"
            goTo={`/studio/${item.id}`}
            place="Kiganto Studio"
            follows
          />
          <AlertBadge label={item.title} count={alert} />
        </span>
      </span>
      <span className="text-muted-foreground text-xs">
        {brandText(item.brand_id, item.brand?.name ?? null)} ·{" "}
        {item.category?.name ?? enumLabel("studio_type", item.type)}
      </span>
      <span className="text-muted-foreground text-xs">
        {item.owner?.name ?? "Owner hidden"} ·{" "}
        <DueText item={item} today={today} />
      </span>
      <BriefText item={item} />
      {item.updated_by_name ? (
        <span className="text-muted-foreground text-xs">
          Updated by {item.updated_by_name}
        </span>
      ) : null}
    </li>
  );
}

/** The production board: one column per stage (docs/02 F13), or the one stage asked for. */
export function StudioBoard({
  items,
  stage,
  today,
  alerts,
}: {
  items: StudioItem[];
  stage: StudioStage | null;
  today: string;
  alerts: Map<string, AlertBadgeCount>;
}) {
  const stages: readonly StudioStage[] = stage ? [stage] : BOARD_STAGES;
  return (
    <ScrollRegion label="Production board" className="flex gap-3 pb-2">
      {stages.map((column) => {
        const cards = items.filter((item) => item.stage === column);
        const label = enumLabel("studio_stage", column);
        return (
          <section
            key={column}
            aria-label={`${label}, ${cards.length}`}
            className="bg-surface-2 flex w-64 shrink-0 flex-col gap-2 rounded-xl border p-2.5"
          >
            <h2 className="text-muted-foreground px-1 text-xs font-semibold">
              {label} <span className="tabular-nums">{cards.length}</span>
            </h2>
            {cards.length === 0 ? (
              <p className="text-muted-foreground px-1 text-xs">
                Nothing here.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cards.map((item) => (
                  <Card
                    key={item.id}
                    item={item}
                    today={today}
                    alert={alerts.get(item.id)}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </ScrollRegion>
  );
}
