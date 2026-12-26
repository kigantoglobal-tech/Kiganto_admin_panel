import type { Metadata } from "next";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { BackLink } from "../../influencers/_components/parts";
import { NewPostForm } from "../_components/forms";
import { ContentNoAccess } from "../_components/parts";
import { loadOptions } from "../_lib/data";
import { addDays, isDay, isTeamLead, writesContent } from "../_lib/model";

export const metadata: Metadata = { title: "New post · Kiganto OS" };

/** A new post starts as an idea (docs/02 F11). Which brands take it, the database decides. */
export default async function NewPostPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!writesContent(me.role)) return <ContentNoAccess />;
  const params = await searchParams;
  const brand = one(params.brand);
  const day = one(params.day);
  const options = await loadOptions();
  if (!options)
    return (
      <ErrorState description="The form could not be loaded. Try again in a moment." />
    );
  return (
    <div className="flex flex-col gap-6">
      <div>
        <BackLink href="/agency/content">Back to the calendar</BackLink>
        <h1 className="mt-1 text-2xl font-semibold">New post</h1>
      </div>
      <NewPostForm
        brands={options.brands}
        owners={isTeamLead(me.role) ? options.owners : null}
        brandId={brand && UUID.test(brand) ? brand : null}
        plannedAt={`${isDay(day) ? day : addDays(istToday(), 7)}T18:00`}
      />
    </div>
  );
}
