import { Globe } from "lucide-react";
import Link from "next/link";
import { istToday } from "@/app/(app)/decisions/_lib/registers";
import { EmptyState } from "@/components/data/EmptyState";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { canAddSites, loadIssues, loadKeywords, loadSites } from "../_lib/data";
import { BASE, seoAccess } from "../_lib/model";
import { Failed, IssueList, KeywordList } from "./lists";
import { NumbersNote } from "./parts";
import { SiteTable } from "./tables";

/**
 * The SEO tab of a brand page (docs/02 F7, docs/09 §3): the brand's websites
 * with their numbers, the tracked keywords and the open issues. It reads what
 * it needs as the signed-in person, so RLS decides, and renders nothing for a
 * role without the module; the page leaves the tab out then.
 */
export async function BrandSeo({
  brand,
}: {
  brand: { id: string; name: string };
}) {
  const me = await requireMe();
  if (!seoAccess(me.role)) return null;
  const today = istToday();
  const [sites, keywords, issues, adds] = await Promise.all([
    loadSites({ brand: brand.id }),
    loadKeywords({ brand: brand.id }, "all"),
    loadIssues({ brand: brand.id }, "open", today),
    canAddSites(),
  ]);
  return (
    <section
      aria-labelledby="brand-seo-heading"
      className="flex flex-col gap-5"
      data-brand-seo={brand.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="brand-seo-heading" className="text-lg font-semibold">
          SEO
        </h2>
        {adds ? (
          <Link
            href={`${BASE}/sites/new`}
            className={buttonVariants({ variant: "outline" })}
          >
            Add website
          </Link>
        ) : null}
      </div>
      {sites === null ? (
        <Failed what="websites" />
      ) : sites.length === 0 ? (
        <EmptyState title="No website yet" icon={Globe} headingLevel={3}>
          The website of {brand.name} shows here once the SEO team adds it.
        </EmptyState>
      ) : (
        <>
          <NumbersNote />
          <SiteTable rows={sites} brand={false} />
          <h3 className="text-base font-semibold">Keywords</h3>
          <KeywordList rows={keywords} brand={false}>
            Open the website to add keywords to it.
          </KeywordList>
          <h3 className="text-base font-semibold">Open issues</h3>
          <IssueList rows={issues} today={today} brand={false}>
            Technical problems on the website show here until they are fixed.
          </IssueList>
        </>
      )}
    </section>
  );
}
