import { Clapperboard } from "lucide-react";
import Link from "next/link";
import { istToday } from "@/app/(app)/decisions/_lib/registers";
import { StudioBoard } from "@/app/(app)/studio/_components/Board";
import {
  BOARD_LIMIT,
  DELIVERED_DAYS,
  loadBoard,
} from "@/app/(app)/studio/_lib/data";
import { studioAccess } from "@/app/(app)/studio/_lib/model";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";

/** The brand's part of the production board (docs/02 F13). Read only: items are worked on under Studio. */
export async function BrandStudio({
  brand,
}: {
  brand: { id: string; name: string };
}) {
  const me = await requireMe();
  if (!studioAccess(me.role)) return null;
  const today = istToday();
  const items = await loadBoard(
    {
      brand: brand.id,
      category: null,
      owner: null,
      type: null,
      stage: null,
      late: false,
    },
    today,
  );
  const alerts = items
    ? await loadAlertBadges(
        "studio_item",
        items.map((item) => item.id),
      )
    : new Map();
  return (
    <section aria-labelledby="brand-studio" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="brand-studio" className="text-lg font-semibold">
          Studio
        </h2>
        <Link
          href={`/studio?brand=${brand.id}`}
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Open the board
        </Link>
      </div>
      {items === null ? (
        <ErrorState description="The studio items could not be loaded. Try again in a moment." />
      ) : items.length === 0 ? (
        <EmptyState title="No studio work now" icon={Clapperboard}>
          Open items for {brand.name}, and those delivered in the last{" "}
          {DELIVERED_DAYS} days, show here.
        </EmptyState>
      ) : (
        <>
          <StudioBoard
            items={items}
            stage={null}
            today={today}
            alerts={alerts}
          />
          <p className="text-muted-foreground text-xs">
            {items.length >= BOARD_LIMIT
              ? `Showing the first ${BOARD_LIMIT} items by due date. `
              : ""}
            Delivered items stay here for {DELIVERED_DAYS} days.
          </p>
        </>
      )}
    </section>
  );
}
