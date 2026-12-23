import { ErrorState } from "@/components/data/ErrorState";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { BrandList, type BrandRow } from "./_components/BrandList";

/**
 * Brands (docs/09 §3): every brand the person can read, as RLS returns them.
 * A thin list for the remarks UI (P1-T10); the full brand pages come later.
 */
export default async function BrandsPage() {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    .select("id, slug, name, status, account_manager_id")
    .order("name")
    .limit(500);
  if (error) return <ErrorState title="Brands could not be loaded" />;
  const managerIds = [
    ...new Set((data ?? []).map((b) => b.account_manager_id).filter(Boolean)),
  ];
  const { data: people } = managerIds.length
    ? await supabase
        .from("people")
        .select("id, display_name, full_name")
        .in("id", managerIds)
    : { data: [] };
  const names = new Map(
    (people ?? []).map((p) => [p.id, p.display_name || p.full_name]),
  );
  const brands: BrandRow[] = (data ?? []).map((b) => ({
    id: b.id,
    slug: b.slug,
    name: b.name,
    status: b.status,
    manager: names.get(b.account_manager_id) ?? null,
  }));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Brands</h1>
        <PageRemarksBar pageKey="brands" />
      </div>
      <BrandList brands={brands} />
    </div>
  );
}
