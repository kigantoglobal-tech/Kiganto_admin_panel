import type { Metadata } from "next";
import Link from "next/link";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate } from "@/lib/format";
import {
  BackLink,
  Facts,
  LINK,
  RightsUnknown,
  TextChip,
} from "../../../influencers/_components/parts";
import { KeywordForm } from "../../_components/forms";
import {
  NotAvailable,
  PageLink,
  SeoBadge,
  seoAnchor,
  TargetChip,
} from "../../_components/parts";
import { loadKeyword, loadSiteRights } from "../../_lib/data";
import { BASE, noPosition, positionText, seoAccess } from "../../_lib/model";
import { keywordStart } from "../../_lib/start";

export const metadata: Metadata = { title: "Keyword · Kiganto OS" };

/** One keyword of one website: where it is and where it should be. */
export default async function KeywordPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!seoAccess(me.role) || !UUID.test(id))
    return <NotAvailable what="keyword" />;
  const keyword = await loadKeyword(id);
  if (keyword === "error")
    return (
      <ErrorState description="The keyword could not be loaded. Try again in a moment." />
    );
  if (!keyword) return <NotAvailable what="keyword" />;
  const { site } = keyword;
  const rights = await loadSiteRights(site.id);

  return (
    <Page data-remark-anchor={seoAnchor("keyword", id, site)}>
      <PageHead
        above={
          <BackLink href={`${BASE}?tab=keywords`}>Back to keywords</BackLink>
        }
        title={keyword.keyword}
        lede={`A search ${site.domain} should be found with, and where it stands in Google.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {keyword.active ? (
            <TargetChip keyword={keyword} />
          ) : (
            <TextChip tone="neutral">Taken off the list</TextChip>
          )}
          <SeoBadge kind="keyword" id={id} label={keyword.keyword} on={site} />
        </div>
      </PageHead>
      {rights ? null : <RightsUnknown />}
      <Card>
        <Facts
          rows={[
            [
              "Website",
              <Link
                key="site"
                href={`${BASE}/sites/${site.id}`}
                className={LINK}
              >
                {site.domain}
              </Link>,
            ],
            ["Brand", brandText(site.brand_id, site.brand?.name ?? null)],
            [
              "Position",
              keyword.current_position === null
                ? noPosition(keyword.last_checked_on)
                : `${positionText(keyword.current_position)}, ${site.gsc_property ? "the average of the 7 days to" : "typed on"} ${formatDate(keyword.last_checked_on)}`,
            ],
            ["Target", `${keyword.target_position} or better`],
            ["Priority", keyword.priority ? "Yes" : "No"],
            ["Page", <PageLink key="page" url={keyword.url} />],
          ]}
        />
        {site.gsc_property && keyword.current_position === null ? (
          <p className="text-muted-foreground max-w-prose text-sm">
            {keyword.last_checked_on
              ? "Google has not shown this website for this search since then, so it has no position now."
              : "Google has not shown this website for this search in the days that were read, or Search Console has not been read yet."}
          </p>
        ) : null}
      </Card>
      {rights?.write ? (
        <Section id="keyword-details" title="Change the keyword">
          <KeywordForm
            id={id}
            start={keywordStart(keyword)}
            lead={rights.lead}
            typed={site.gsc_property === null}
            last={
              keyword.current_position === null
                ? "None was typed yet."
                : `The last one was ${keyword.current_position}, on ${formatDate(keyword.last_checked_on)}.`
            }
          />
        </Section>
      ) : null}
    </Page>
  );
}
