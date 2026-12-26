import Link from "next/link";
import {
  LINK,
  NUM,
  ROW,
  TableFrame,
  TD,
  TextChip,
} from "@/app/(app)/agency/influencers/_components/parts";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { StatusChip } from "@/components/data/StatusChip";
import { formatDate } from "@/lib/format";
import type { Issue, Keyword, SiteRef, SiteRow } from "../_lib/data";
import {
  BASE,
  countText,
  isOverdue,
  monthText,
  partsText,
  positionText,
} from "../_lib/model";
import { DataUntil, Figure, SeoBadge, seoAnchor, TargetChip } from "./parts";

const MUTED = "text-muted-foreground block text-xs";

export function SiteTable({
  rows,
  brand = true,
}: {
  rows: SiteRow[];
  /** False on a brand's own page. */
  brand?: boolean;
}) {
  return (
    <TableFrame
      caption="Websites, the last 28 days with data"
      head={[
        ...(brand ? ["Brand"] : []),
        "Website",
        "#Clicks",
        "#Impressions",
        "#Average position",
        "Search data to",
        "#Organic sessions",
        "#Key events",
        "Visits data to",
        "Keywords at target",
        "Open issues",
        "Owner",
        "[Remarks]",
      ]}
    >
      {rows.map((row) => {
        const n = row.numbers;
        const name = brandText(row.brand_id, row.brand?.name ?? null);
        const link = (text: string) => (
          <Link
            href={`${BASE}/sites/${row.id}`}
            className={`font-medium ${LINK}`}
          >
            {text}
          </Link>
        );
        return (
          <tr
            key={row.id}
            data-site={row.id}
            data-remark-anchor={seoAnchor("site", row.id, row)}
            className={ROW}
          >
            {brand ? <td className={TD}>{name}</td> : null}
            <td className={TD}>{link(row.domain)}</td>
            <td className={`${TD} ${NUM}`}>
              <Figure
                now={n?.clicks}
                before={n?.clicks_before}
                text={countText}
              />
            </td>
            <td className={`${TD} ${NUM}`}>
              <Figure
                now={n?.impressions}
                before={n?.impressions_before}
                text={countText}
              />
            </td>
            <td className={`${TD} ${NUM}`}>
              <Figure
                now={n?.avg_position}
                before={n?.avg_position_before}
                better="lower"
                text={positionText}
              />
            </td>
            <td className={`${TD} whitespace-nowrap`}>
              <DataUntil
                day={n?.search_to}
                days={n?.search_days}
                property={row.gsc_property}
              />
            </td>
            <td className={`${TD} ${NUM}`}>
              <Figure
                now={n?.sessions}
                before={n?.sessions_before}
                text={countText}
              />
            </td>
            <td className={`${TD} ${NUM}`}>
              <Figure
                now={n?.conversions}
                before={n?.conversions_before}
                text={partsText}
              />
            </td>
            <td className={`${TD} whitespace-nowrap`}>
              <DataUntil
                day={n?.visits_to}
                days={n?.visits_days}
                property={row.ga4_property_id}
              />
            </td>
            <td className={`${TD} whitespace-nowrap`}>
              <TargetCount numbers={n} />
            </td>
            <td className={`${TD} whitespace-nowrap`}>
              {n ? n.issues_open || "None" : "Not loaded"}
              {n && n.issues_overdue > 0 ? (
                <span className="text-status-critical block text-xs font-medium">
                  {n.issues_overdue} overdue
                </span>
              ) : null}
            </td>
            <td className={TD}>{row.owner?.name ?? "No owner yet"}</td>
            <td className={TD}>
              <SeoBadge kind="site" id={row.id} label={row.domain} on={row} />
            </td>
          </tr>
        );
      })}
    </TableFrame>
  );
}

/** SEO-04 in words: a keyword without a position is said, not counted as below target. */
export function TargetCount({ numbers: n }: { numbers: SiteRow["numbers"] }) {
  if (!n) return <>Not loaded</>;
  if (n.keywords === 0) return <>No keywords yet</>;
  return (
    <>
      {n.keywords_at_target} of {n.keywords}
      {n.keywords_unknown > 0 ? (
        <span className={MUTED}>{n.keywords_unknown} without a position</span>
      ) : null}
    </>
  );
}

function Where({ site, brand }: { site: SiteRef; brand: boolean }) {
  return (
    <span className={MUTED}>
      {site.domain}
      {brand
        ? ` · ${brandText(site.brand_id, site.brand?.name ?? null)}`
        : null}
    </span>
  );
}

export function KeywordTable({
  rows,
  brand = true,
}: {
  rows: Keyword[];
  brand?: boolean;
}) {
  return (
    <TableFrame
      caption="Keywords"
      head={[
        "Keyword",
        "#Position",
        "#Target",
        "Against the target",
        "Last found in the days to",
        "Priority",
        "[Remarks]",
      ]}
    >
      {rows.map((row) => (
        <tr
          key={row.id}
          data-keyword={row.id}
          data-remark-anchor={seoAnchor("keyword", row.id, row.site)}
          className={ROW}
        >
          <td className={`${TD} max-w-72 min-w-40 wrap-anywhere`}>
            <Link
              href={`${BASE}/keywords/${row.id}`}
              className={`font-medium ${LINK}`}
            >
              {row.keyword}
            </Link>
            <Where site={row.site} brand={brand} />
          </td>
          <td className={`${TD} ${NUM}`}>
            {row.current_position === null
              ? "None"
              : positionText(row.current_position)}
          </td>
          <td className={`${TD} ${NUM}`}>{row.target_position}</td>
          <td className={TD}>
            <TargetChip keyword={row} />
          </td>
          <td className={`${TD} whitespace-nowrap`}>
            {formatDate(row.last_checked_on, { missing: "Never" })}
          </td>
          <td className={TD}>{row.priority ? "Yes" : "No"}</td>
          <td className={TD}>
            <SeoBadge
              kind="keyword"
              id={row.id}
              label={row.keyword}
              on={row.site}
            />
          </td>
        </tr>
      ))}
    </TableFrame>
  );
}

export function DueText({
  issue,
  today,
}: {
  issue: Pick<Issue, "status" | "due_on">;
  today: string;
}) {
  if (!issue.due_on) return <>No due date</>;
  const late = isOverdue(issue, today);
  return (
    <span className={late ? "text-status-critical font-medium" : undefined}>
      {formatDate(issue.due_on)}
      {late ? ", overdue" : ""}
    </span>
  );
}

export function IssueTable({
  rows,
  today,
  brand = true,
}: {
  rows: Issue[];
  today: string;
  brand?: boolean;
}) {
  return (
    <TableFrame
      caption="Issues"
      head={[
        "Issue",
        "Severity",
        "Status",
        "Owner",
        "Due",
        "Agreed for",
        "[Remarks]",
      ]}
    >
      {rows.map((row) => (
        <tr
          key={row.id}
          data-issue={row.id}
          data-remark-anchor={seoAnchor("issue", row.id, row.site)}
          className={ROW}
        >
          <td className={`${TD} max-w-96 min-w-48 wrap-anywhere`}>
            <Link
              href={`${BASE}/issues/${row.id}`}
              className={`font-medium ${LINK}`}
            >
              {row.title}
            </Link>
            <Where site={row.site} brand={brand} />
          </td>
          <td className={TD}>
            <StatusChip enumName="severity" value={row.severity ?? "medium"} />
          </td>
          <td className={TD}>
            <StatusChip
              enumName="seo_issue_status"
              value={row.status ?? "open"}
            />
          </td>
          <td className={TD}>
            {row.owner?.name ??
              (row.owner_id ? "Owner hidden" : "No owner yet")}
          </td>
          <td className={`${TD} whitespace-nowrap`}>
            <DueText issue={row} today={today} />
          </td>
          <td className={`${TD} whitespace-nowrap`}>
            {row.agreed_for_month
              ? monthText(row.agreed_for_month)
              : "Not agreed yet"}{" "}
            {row.priority ? <TextChip tone="info">Priority</TextChip> : null}
          </td>
          <td className={TD}>
            <SeoBadge
              kind="issue"
              id={row.id}
              label={row.title}
              on={row.site}
            />
          </td>
        </tr>
      ))}
    </TableFrame>
  );
}
