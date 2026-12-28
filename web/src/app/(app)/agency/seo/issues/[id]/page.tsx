import type { Metadata } from "next";
import Link from "next/link";
import { istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate } from "@/lib/format";
import {
  BackLink,
  Facts,
  LINK,
  RightsUnknown,
} from "../../../influencers/_components/parts";
import { loadCampaignOptions as loadBrandsAndOwners } from "../../../influencers/_lib/data";
import { withCurrent } from "../../../influencers/_lib/model";
import { IssueForm } from "../../_components/forms";
import { NotAvailable, SeoBadge, seoAnchor } from "../../_components/parts";
import { DueText } from "../../_components/tables";
import { loadIssue, loadSiteRights } from "../../_lib/data";
import { BASE, monthText, seoAccess } from "../../_lib/model";
import { issueStart } from "../../_lib/start";

export const metadata: Metadata = { title: "SEO issue · Kiganto OS" };

/** One technical issue: who fixes it, by when, and where it stands. */
export default async function IssuePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!seoAccess(me.role) || !UUID.test(id))
    return <NotAvailable what="issue" />;
  const issue = await loadIssue(id);
  if (issue === "error")
    return (
      <ErrorState description="The issue could not be loaded. Try again in a moment." />
    );
  if (!issue) return <NotAvailable what="issue" />;
  const { site } = issue;
  const rights = await loadSiteRights(site.id);
  const options = rights?.lead ? await loadBrandsAndOwners() : null;

  return (
    <Page data-remark-anchor={seoAnchor("issue", id, site)}>
      <PageHead
        above={<BackLink href={`${BASE}?tab=issues`}>Back to issues</BackLink>}
        title={issue.title}
        lede={`A technical problem on ${site.domain}: who fixes it, by when, and where it stands.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip
            enumName="seo_issue_status"
            value={issue.status ?? "open"}
          />
          <SeoBadge kind="issue" id={id} label={issue.title} on={site} />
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
              "Severity",
              <StatusChip
                key="severity"
                enumName="severity"
                value={issue.severity ?? "medium"}
              />,
            ],
            [
              "Owner",
              issue.owner?.name ??
                (issue.owner_id ? "Owner hidden" : "No owner yet"),
            ],
            ["Due", <DueText key="due" issue={issue} today={istToday()} />],
            [
              "Agreed for",
              issue.agreed_for_month
                ? `${monthText(issue.agreed_for_month)}${issue.priority ? ", priority" : ""}`
                : "Not agreed yet",
            ],
            ["Found", formatDate(issue.found_on, { missing: "Not recorded" })],
            ["Fixed", formatDate(issue.fixed_on, { missing: "Not fixed yet" })],
          ]}
        />
      </Card>
      {rights?.write ? (
        <Section id="issue-details" title="Change the issue">
          {rights.lead && !options ? (
            <ErrorState description="The form could not be loaded. Try again in a moment." />
          ) : (
            <IssueForm
              id={id}
              start={issueStart(issue)}
              lead={rights.lead}
              owners={withCurrent(
                options?.owners ?? [],
                issue.owner && {
                  id: issue.owner.id,
                  label: issue.owner.name,
                },
              )}
            />
          )}
        </Section>
      ) : null}
    </Page>
  );
}
