import Link from "next/link";
import { redirect } from "next/navigation";
import { RequestAccessPanel } from "@/components/access/RequestAccessPanel";
import {
  BrandBilling,
  showsBrandBilling,
} from "@/app/(app)/billing/_components/BrandBilling";
import { adsAccess, periodOf } from "@/app/(app)/agency/ads/_lib/model";
import { influencerAccess } from "@/app/(app)/agency/influencers/_lib/model";
import { BrandSeo } from "@/app/(app)/agency/seo/_components/BrandSeo";
import { seoAccess } from "@/app/(app)/agency/seo/_lib/model";
import { BrandReports } from "@/app/(app)/reports/_components/BrandReports";
import { studioAccess } from "@/app/(app)/studio/_lib/model";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { BrandAlerts, BrandHeader } from "../_components/BrandHeader";
import { BrandContent, showsBrandContent } from "../_components/BrandContent";
import { BrandHistory } from "../_components/BrandHistory";
import { BrandInfluencers } from "../_components/BrandInfluencers";
import { BrandLinks } from "../_components/BrandLinks";
import { BrandOverview } from "../_components/BrandOverview";
import { BrandTabs } from "../_components/BrandParts";
import { BrandStudio } from "../_components/BrandStudio";
import { BrandWork } from "../_components/BrandWork";
import { brandTabs, pickTab } from "../_lib/brand";
import { loadBrand, loadBrandHeader, mayEditBrand } from "../_lib/brand-data";
import { AdsTab } from "./_components/Ads";
import { BudgetTab } from "./_components/Budget";
import { CompetitorsTab } from "./_components/Competitors";

/**
 * One brand (docs/02 F7, docs/09 §3): header, this brand's alerts and the
 * tabs. The header carries the brand's remark badge and is the anchor a deep
 * link (?thread=) scrolls to and outlines (N2). A brand RLS does not return
 * shows the no-access panel with "Request access" (F17, P1-T17): only who
 * decides is sent to the browser, never the brand's name or anything else
 * about it (N3), and the panel is the same whether or not the brand exists.
 * An id in place of the slug (the links of alerts and notifications) opens the
 * same page at its slug with the query kept, or the same no-access panel.
 * The Portal Admin gets the plain panel, without "Request access" (docs/04 §1).
 */
export default async function BrandPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMe();
  const slug = decodeURIComponent((await params).slug);
  const query = (await searchParams) ?? {};
  const brand = await loadBrand(me, slug);
  if (brand === "error")
    return <ErrorState title="This brand could not be loaded" />;
  if (!brand) {
    return (
      <RequestAccessPanel
        scopeType="brand"
        reference={slug}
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
  if (slug !== brand.slug) {
    const kept = new URLSearchParams(
      Object.entries(query).flatMap(([name, value]) =>
        [value ?? []].flat().map((one) => [name, one]),
      ),
    ).toString();
    redirect(
      `/brands/${encodeURIComponent(brand.slug)}${kept ? `?${kept}` : ""}`,
    );
  }
  const from = first(query.from);
  const to = first(query.to);
  const [header, mayEdit] = await Promise.all([
    loadBrandHeader(me, brand.id),
    mayEditBrand(me, brand.id),
  ]);
  // Also hidden from a member who may not read this brand's contracts and
  // invoices (a former Account Manager): the tab would say there are none.
  // Ads is hidden from the roles docs/04 §3 gives no ads: it would look empty.
  const hidden = [
    ...(showsBrandBilling(me.role, brand.kind) && header.contracts !== "hidden"
      ? []
      : ["billing"]),
    ...(adsAccess(me.role) ? [] : ["ads"]),
    // Sales Ops and Finance read brands but not the agency's work (docs/04 §3).
    ...(seoAccess(me.role) ? [] : ["seo"]),
    ...(showsBrandContent(me.role) ? [] : ["content"]),
    ...(influencerAccess(me.role) ? [] : ["influencers"]),
    ...(studioAccess(me.role) ? [] : ["studio"]),
  ];
  const tab = pickTab(
    brand.kind,
    first(query.tab),
    Boolean(from || to),
    hidden,
  );
  return (
    <div className="flex flex-col gap-6">
      <BrandHeader brand={brand} data={header} />
      <BrandAlerts
        slug={brand.slug}
        view={tab === "work" ? { tab, from, to } : { tab }}
        alerts={header.alerts}
      />
      <BrandTabs
        slug={brand.slug}
        tabs={brandTabs(brand.kind, false, hidden)}
        current={tab}
      />
      {/* A later tab: turn it on in _lib/brand.ts and add its panel here. */}
      {tab === "overview" ? (
        <BrandOverview
          me={me}
          brand={brand}
          mayEdit={mayEdit}
          issueParam={first(query.issue)}
          lineParam={first(query.line)}
        />
      ) : null}
      {/* P1-T26: the brand's AM, the Founder and the Business Head; others get the tasks they can read. */}
      {tab === "work" ? (
        <BrandWork brand={brand} fromParam={from} toParam={to} />
      ) : null}
      {tab === "content" ? <BrandContent brand={brand} /> : null}
      {tab === "seo" ? (
        <BrandSeo brand={{ id: brand.id, name: brand.name }} />
      ) : null}
      {tab === "ads" ? (
        <AdsTab brand={brand} period={periodOf(first(query.period))} />
      ) : null}
      {tab === "influencers" ? <BrandInfluencers brand={brand} /> : null}
      {tab === "studio" ? <BrandStudio brand={brand} /> : null}
      {tab === "competitors" ? <CompetitorsTab brand={brand} /> : null}
      {tab === "budget" ? <BudgetTab brand={brand} /> : null}
      {tab === "reports" ? <BrandReports brand={brand} /> : null}
      {tab === "billing" ? (
        <BrandBilling
          brand={{
            id: brand.id,
            slug: brand.slug,
            name: brand.name,
            kind: brand.kind,
            status: brand.status,
          }}
        />
      ) : null}
      {tab === "links" ? (
        <BrandLinks me={me} brand={brand} mayEdit={mayEdit} />
      ) : null}
      {tab === "history" ? (
        <BrandHistory me={me} brand={brand} mayEdit={mayEdit} />
      ) : null}
    </div>
  );
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
