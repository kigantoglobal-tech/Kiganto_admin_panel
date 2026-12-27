import { ErrorState } from "@/components/data/ErrorState";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { requireMe } from "@/lib/auth/require-me";
import { FilterLink } from "../tasks/_components/BlockerHandoffNav";
import { loadAlertBadges } from "../tasks/_shared/alert-badges";
import { NewBrandForm } from "./_components/BrandEditForms";
import { Disclosure } from "./_components/BrandForms";
import { BrandList } from "./_components/BrandList";
import { setsAccountManager } from "./_lib/brand";
import {
  BRAND_LIMIT,
  loadAccountManagers,
  loadBrands,
} from "./_lib/brand-data";

/**
 * Brands (docs/09 §3): every brand the person can read, as RLS returns them.
 * ?view=mine (the Account Manager's Get started step) shows the ones handed
 * to them.
 */
export default async function BrandsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMe();
  const mayAdd = setsAccountManager(me.role);
  const manages = me.role === "account_manager";
  const mine = manages && (await searchParams)?.view === "mine";
  const [load, managers] = await Promise.all([
    loadBrands(me, mine),
    mayAdd ? loadAccountManagers(me) : null,
  ]);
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
        {manages ? (
          <nav aria-label="Which brands" className="flex flex-wrap gap-2">
            <FilterLink href="/brands" active={!mine}>
              All I can see
            </FilterLink>
            <FilterLink href="/brands?view=mine" active={mine}>
              Brands I manage
            </FilterLink>
          </nav>
        ) : null}
      </div>
      {!mayAdd ? null : managers === null ? (
        <p role="alert" className="text-status-critical text-sm">
          The Account Managers could not be loaded, so no brand can be added
          just now.
        </p>
      ) : (
        <Disclosure label="Add a brand">
          <NewBrandForm managers={managers} />
        </Disclosure>
      )}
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
