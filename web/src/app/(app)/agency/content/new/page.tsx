import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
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
    <Page>
      <PageHead
        above={
          <CancelLink
            href="/agency/content"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Cancel
          </CancelLink>
        }
        title="New post"
        lede="It starts as an idea on the brand's calendar. The account, the creative and the SOW line follow on its own page."
      />
      <Card>
        <NewPostForm
          brands={options.brands}
          owners={isTeamLead(me.role) ? options.owners : null}
          brandId={brand && UUID.test(brand) ? brand : null}
          plannedAt={`${isDay(day) ? day : addDays(istToday(), 7)}T18:00`}
        />
      </Card>
    </Page>
  );
}
