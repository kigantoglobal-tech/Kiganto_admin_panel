import { Megaphone } from "lucide-react";
import Link from "next/link";
import { CutNote } from "@/app/(app)/agency/influencers/_components/parts";
import { CampaignTable } from "@/app/(app)/agency/influencers/_components/tables";
import {
  LIST_LIMIT,
  loadCampaigns,
} from "@/app/(app)/agency/influencers/_lib/data";
import { influencerAccess } from "@/app/(app)/agency/influencers/_lib/model";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";

/** The brand's influencer campaigns, newest first (docs/02 F13). Read only: they are worked on under Influencers. */
export async function BrandInfluencers({
  brand,
}: {
  brand: { id: string; name: string };
}) {
  const me = await requireMe();
  if (!influencerAccess(me.role)) return null;
  const rows = await loadCampaigns(null, brand.id);
  return (
    <section
      aria-labelledby="brand-influencers"
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="brand-influencers" className="text-lg font-semibold">
          Influencer campaigns
        </h2>
        <Link
          href={`/agency/influencers?tab=campaigns&brand=${brand.id}`}
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Open the campaigns
        </Link>
      </div>
      {rows === null ? (
        <ErrorState description="The campaigns could not be loaded. Try again in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState title="No influencer campaigns yet" icon={Megaphone}>
          Campaigns for {brand.name} show here once the Influencer team adds
          them.
        </EmptyState>
      ) : (
        <>
          {rows.length >= LIST_LIMIT ? <CutNote limit={LIST_LIMIT} /> : null}
          <CampaignTable rows={rows} />
        </>
      )}
    </section>
  );
}
