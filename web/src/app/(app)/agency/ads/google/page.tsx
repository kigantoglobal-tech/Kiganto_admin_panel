import type { Metadata } from "next";
import type { SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { PlatformPage } from "../_components/PlatformPage";

export const metadata: Metadata = { title: "Google Ads · Kiganto OS" };

/** /agency/ads/google: every brand's Google Ads account today. */
export default async function GoogleAdsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireMe();
  return PlatformPage({ platform: "google", searchParams });
}
