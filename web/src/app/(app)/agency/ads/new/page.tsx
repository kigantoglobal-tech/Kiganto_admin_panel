import type { Metadata } from "next";
import Link from "next/link";
import { one, type SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { NewAccountForm } from "../_components/forms";
import { TEXT_LINK } from "../_components/tables";
import { loadBrands } from "../_lib/data";
import { entersAccounts } from "../_lib/model";

export const metadata: Metadata = { title: "Add an ad account · Kiganto OS" };

/** /agency/ads/new: enters a client's ad account by its number (docs/02 F12, docs/08). */
export default async function NewAdAccountPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const may = entersAccounts(me.role);
  const [brands, params] = await Promise.all([
    may ? loadBrands() : [],
    searchParams,
  ]);
  const wanted = one(params.brand);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Link href="/agency/ads" className={`w-fit text-sm ${TEXT_LINK}`}>
          Back to Ads
        </Link>
        <h1 className="text-2xl font-semibold">Add an ad account</h1>
      </div>
      {!may ? (
        <NoAccess>
          The Performance Ads team enters ad accounts, on the brands they work
          on.
        </NoAccess>
      ) : brands === null ? (
        <ErrorState description="The brands could not be loaded. Try again in a moment." />
      ) : (
        <NewAccountForm
          brands={brands}
          brandId={brands.find((b) => b.id === wanted)?.id}
          limits={me.role !== "employee"}
        />
      )}
    </div>
  );
}
