import type { Metadata } from "next";
import type { SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { PlatformPage } from "../_components/PlatformPage";

export const metadata: Metadata = { title: "Meta Ads · Kiganto OS" };

/** /agency/ads/meta: every brand's Meta Ads account today. */
export default async function MetaAdsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireMe();
  return PlatformPage({ platform: "meta", searchParams });
}
