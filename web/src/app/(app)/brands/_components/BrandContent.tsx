import { Images } from "lucide-react";
import Link from "next/link";
import { DayList } from "@/app/(app)/agency/content/_components/parts";
import { loadPosts, POST_LIMIT } from "@/app/(app)/agency/content/_lib/data";
import {
  addDays,
  contentAccess,
  writesContent,
} from "@/app/(app)/agency/content/_lib/model";
import { istToday } from "@/app/(app)/decisions/_lib/registers";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";

/** The Content tab is for the roles that read posts (docs/04 §3); RLS decides every row. */
export const showsBrandContent = contentAccess;

/** Days before and after today that the tab shows; the calendar has the rest. */
const BACK = 14;
const AHEAD = 30;

/** The brand's posts around today (P3-T05, docs/02 F11). */
export async function BrandContent({
  brand,
}: {
  brand: { id: string; name: string };
}) {
  const me = await requireMe();
  if (!showsBrandContent(me.role)) return null;
  const today = istToday();
  const posts = await loadPosts(
    {
      brand: brand.id,
      platform: null,
      account: null,
      owner: null,
      status: null,
    },
    { from: addDays(today, -BACK), to: addDays(today, AHEAD) },
  );
  const alerts = posts
    ? await loadAlertBadges(
        "content_item",
        posts.map((post) => post.id),
      )
    : new Map();
  return (
    <section aria-labelledby="brand-content" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="brand-content" className="text-lg font-semibold">
          Content
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/agency/content?brand=${brand.id}`}
            className="text-link text-sm underline-offset-4 hover:underline"
          >
            Open the calendar
          </Link>
          {writesContent(me.role) ? (
            <Link
              href={`/agency/content/new?brand=${brand.id}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              New post
            </Link>
          ) : null}
        </div>
      </div>
      {posts === null ? (
        <ErrorState description="The posts could not be loaded. Try again in a moment." />
      ) : posts.length === 0 ? (
        <EmptyState title="No posts around today" icon={Images}>
          Posts planned from {BACK} days ago to {AHEAD} days ahead show here.
        </EmptyState>
      ) : (
        <>
          <DayList
            posts={posts}
            alerts={alerts}
            now={new Date()}
            brand={false}
          />
          <p className="text-muted-foreground text-xs">
            {posts.length >= POST_LIMIT
              ? `Showing the first ${POST_LIMIT}. `
              : ""}
            From {BACK} days ago to {AHEAD} days ahead.
          </p>
        </>
      )}
    </section>
  );
}
