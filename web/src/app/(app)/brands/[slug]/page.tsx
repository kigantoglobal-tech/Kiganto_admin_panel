import Link from "next/link";
import { RequestAccessPanel } from "@/components/access/RequestAccessPanel";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { BrandWork } from "../_components/BrandWork";

/**
 * One brand (docs/09 §3). A thin page for the remarks UI (P1-T10): the
 * header carries the brand's remark badge and is the anchor a deep link
 * (?thread=) scrolls to and outlines (N2). A brand RLS does not return shows
 * the no-access panel with "Request access" (F17, P1-T17): only who decides
 * is sent to the browser, never the brand's name or anything else about it
 * (N3), and the panel is the same whether or not the brand exists. The Portal
 * Admin gets the plain panel, without "Request access" (docs/04 §1).
 */
export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMe();
  const { slug } = await params;
  const query = (await searchParams) ?? {};
  const supabase = await createClient();
  const { data: brand } = await supabase
    .from("brands")
    .select("id, slug, name, status, kind, city, industry")
    .eq("slug", decodeURIComponent(slug))
    .maybeSingle();
  if (!brand) {
    return (
      <RequestAccessPanel
        scopeType="brand"
        reference={decodeURIComponent(slug)}
        canRequest={me.role !== "portal_admin"}
        actions={
          <Link
            href="/brands"
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Back to brands
          </Link>
        }
      />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <header
        className="bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4"
        data-remark-anchor={keyId({
          recordType: "brand",
          recordId: brand.id,
          pageKey: null,
          anchor: null,
        })}
      >
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold">{brand.name}</h1>
          <p className="text-muted-foreground text-sm">
            {[brand.industry, brand.city].filter(Boolean).join(" · ") ||
              "Brand"}
          </p>
        </div>
        <StatusChip enumName="brand_status" value={brand.status} />
        <ThreadBadge
          recordType="brand"
          recordId={brand.id}
          label={brand.name}
          startPageKey="brands"
          goTo={`/brands/${brand.slug}`}
          className="opacity-100"
        />
      </header>
      {/* P1-T26: the brand's AM, the Founder and the Business Head. */}
      <BrandWork
        brand={brand}
        fromParam={first(query.from)}
        toParam={first(query.to)}
      />
    </div>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
