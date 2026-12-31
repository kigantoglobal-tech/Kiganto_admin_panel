import Link from "next/link";
import {
  LINK,
  TextChip,
} from "@/app/(app)/agency/influencers/_components/parts";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { LinkChips } from "@/components/data/LinkChips";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { formatDate } from "@/lib/format";
import type { Issue, Keyword, SiteRef, SiteRow } from "../_lib/data";
import {
  BASE,
  countText,
  isOverdue,
  monthText,
  positionText,
  toolLinks,
} from "../_lib/model";
import { DataUntil, Figure, SeoBadge, seoAnchor, TargetChip } from "./parts";

const MUTED = "text-muted-foreground block text-xs";

const LATE = "text-status-critical text-xs font-medium";

/**
 * The websites (prototype P:1380). Impressions, sessions, key events and the owner stand on the website's own page.
 * On a phone each row is a block.
 */
export function SiteTable({
  rows,
  brand = true,
}: {
  rows: SiteRow[];
  /** False on a brand's own page. */
  brand?: boolean;
}) {
  const first = brand ? "Brand and website" : "Website";
  return (
    <Table label="Websites, the last 28 days with data" stack>
      <thead>
        <tr>
          <Th>{first}</Th>
          <Th num>Clicks, 28 days</Th>
          <Th num>Keywords at target</Th>
          <Th num>Priority issues open</Th>
          <Th>Next action</Th>
          <Th>Open</Th>
          <Th>
            <span className="sr-only">Remarks</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const n = row.numbers;
          return (
            <tr
              key={row.id}
              data-site={row.id}
              data-remark-anchor={seoAnchor("site", row.id, row)}
              className="align-top"
            >
              <Td l={first}>
                {brand ? (
                  row.brand ? (
                    <Link
                      href={`/brands/${row.brand.slug}?tab=seo`}
                      className={`block w-fit py-0.5 font-medium wrap-anywhere ${LINK}`}
                    >
                      {row.brand.name}
                    </Link>
                  ) : (
                    <span className="block">
                      {brandText(row.brand_id, null)}
                    </span>
                  )
                ) : null}
                <Link
                  href={`${BASE}/sites/${row.id}`}
                  className={`block w-fit py-0.5 ${LINK}`}
                >
                  {row.domain}
                </Link>
              </Td>
              <Td num l="Clicks, 28 days">
                <Figure
                  now={n?.clicks}
                  before={n?.clicks_before}
                  percent
                  text={countText}
                />
                {/* Without a day there is nothing more to say than "No data yet". */}
                {!row.gsc_property || n?.search_to ? (
                  <span className={MUTED}>
                    {row.gsc_property ? "to " : "Search Console: "}
                    <DataUntil
                      day={n?.search_to}
                      days={n?.search_days}
                      property={row.gsc_property}
                    />
                  </span>
                ) : null}
              </Td>
              <Td num l="Keywords at target">
                <TargetCount numbers={n} />
                {n && n.avg_position !== null ? (
                  <span className={MUTED}>
                    average position {positionText(n.avg_position)}
                  </span>
                ) : null}
              </Td>
              <Td num l="Priority issues open">
                {row.priorities.length}
                {n && n.issues_open > 0 ? (
                  <span className={MUTED}>{n.issues_open} open in all</span>
                ) : null}
                {n && n.issues_overdue > 0 ? (
                  <span className={`block ${LATE}`}>
                    {n.issues_overdue} overdue
                  </span>
                ) : null}
              </Td>
              <Td l="Next action">
                <NextAction site={row} />
              </Td>
              <Td l="Open">{tools(row)}</Td>
              <Td>
                <SeoBadge kind="site" id={row.id} label={row.domain} on={row} />
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}

function tools(site: SiteRow) {
  const links = toolLinks(site);
  return links.length > 0 ? (
    <LinkChips label={`Tools of ${site.domain}`} links={links} />
  ) : (
    "No link saved"
  );
}

/** The oldest open priority issue, and whose it is. */
function NextAction({ site }: { site: SiteRow }) {
  const next = site.priorities[0];
  if (!next)
    return (
      <span className="text-muted-foreground">
        {site.numbers && site.numbers.issues_open > 0
          ? "No issue is marked as priority"
          : "No issue open"}
      </span>
    );
  return (
    <>
      <Link
        href={`${BASE}/issues/${next.id}`}
        className={`wrap-anywhere ${LINK}`}
      >
        {next.title}
      </Link>
      <span className={MUTED}>
        {next.owner?.name ?? (next.owner_id ? "Owner hidden" : "No owner yet")}
        {next.due_on ? `, due ${formatDate(next.due_on)}` : ""}
      </span>
    </>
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
    <Table label="Keywords" stack>
      <thead>
        <tr>
          <Th>Keyword</Th>
          <Th num>Position</Th>
          <Th num>Target</Th>
          <Th>Against the target</Th>
          <Th>Last found in the days to</Th>
          <Th>Priority</Th>
          <Th>
            <span className="sr-only">Remarks</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.id}
            data-keyword={row.id}
            data-remark-anchor={seoAnchor("keyword", row.id, row.site)}
            className="align-top"
          >
            <Td l="Keyword" className="max-w-72 wrap-anywhere sm:min-w-40">
              <Link
                href={`${BASE}/keywords/${row.id}`}
                className={`font-medium ${LINK}`}
              >
                {row.keyword}
              </Link>
              <Where site={row.site} brand={brand} />
            </Td>
            <Td num l="Position">
              {row.current_position === null
                ? "None"
                : positionText(row.current_position)}
            </Td>
            <Td num l="Target">
              {row.target_position}
            </Td>
            <Td l="Against the target">
              <TargetChip keyword={row} />
            </Td>
            <Td l="Last found in the days to" className="sm:whitespace-nowrap">
              {formatDate(row.last_checked_on, { missing: "Never" })}
            </Td>
            <Td l="Priority">{row.priority ? "Yes" : "No"}</Td>
            <Td>
              <SeoBadge
                kind="keyword"
                id={row.id}
                label={row.keyword}
                on={row.site}
              />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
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
    <Table label="Issues" stack>
      <thead>
        <tr>
          <Th>Issue</Th>
          <Th>Severity</Th>
          <Th>Status</Th>
          <Th>Owner</Th>
          <Th>Due</Th>
          <Th>Agreed for</Th>
          <Th>
            <span className="sr-only">Remarks</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.id}
            data-issue={row.id}
            data-remark-anchor={seoAnchor("issue", row.id, row.site)}
            className="align-top"
          >
            <Td l="Issue" className="max-w-96 wrap-anywhere sm:min-w-48">
              <Link
                href={`${BASE}/issues/${row.id}`}
                className={`font-medium ${LINK}`}
              >
                {row.title}
              </Link>
              <Where site={row.site} brand={brand} />
            </Td>
            <Td l="Severity">
              <StatusChip
                enumName="severity"
                value={row.severity ?? "medium"}
              />
            </Td>
            <Td l="Status">
              <StatusChip
                enumName="seo_issue_status"
                value={row.status ?? "open"}
              />
            </Td>
            <Td l="Owner">
              {row.owner?.name ??
                (row.owner_id ? "Owner hidden" : "No owner yet")}
            </Td>
            <Td l="Due" className="sm:whitespace-nowrap">
              <DueText issue={row} today={today} />
            </Td>
            <Td l="Agreed for" className="sm:whitespace-nowrap">
              {row.agreed_for_month
                ? monthText(row.agreed_for_month)
                : "Not agreed yet"}{" "}
              {row.priority ? <TextChip tone="info">Priority</TextChip> : null}
            </Td>
            <Td>
              <SeoBadge
                kind="issue"
                id={row.id}
                label={row.title}
                on={row.site}
              />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
