import { ErrorState } from "@/components/data/ErrorState";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { requireMe } from "@/lib/auth/require-me";
import { loadAlertBadges } from "../tasks/_shared/alert-badges";
import { BrandList } from "./_components/BrandList";
import { BRAND_LIMIT, loadBrands } from "./_lib/brand-data";

/** Brands (docs/09 §3): every brand the person can read, as RLS returns them. */
export default async function BrandsPage() {
  const me = await requireMe();
  const load = await loadBrands(me);
  if (!load) return <ErrorState title="Brands could not be loaded" />;
  const alerts = await loadAlertBadges(
    "brand",
    load.brands.map((b) => b.id),
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Brands</h1>
        <PageRemarksBar pageKey="brands" />
      </div>
      <BrandList
        brands={load.brands.map((b) => ({ ...b, alerts: alerts.get(b.id) }))}
      />
      {load.cut ? (
        <p className="text-muted-foreground text-sm">
          Showing the first {BRAND_LIMIT} brands by name. Search finds the rest.
        </p>
      ) : null}
    </div>
  );
}
