import { Bug, KeyRound } from "lucide-react";
import type { ReactNode } from "react";
import { CutNote } from "@/app/(app)/agency/influencers/_components/parts";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import {
  type Issue,
  type Keyword,
  KEYWORD_LIMIT,
  LIST_LIMIT,
} from "../_lib/data";
import {
  type KeywordFilter,
  keywordMatches,
  type KeywordSort,
  sortKeywords,
} from "../_lib/model";
import { IssueTable, KeywordTable } from "./tables";

/** The keyword and issue lists, as the SEO page, a website and the brand's tab show them. */

export function Failed({ what }: { what: string }) {
  return (
    <ErrorState
      description={`The ${what} could not be loaded. Try again in a moment.`}
    />
  );
}

export function KeywordList({
  rows,
  filter = "all",
  sort = "position",
  brand,
  children,
}: {
  rows: Keyword[] | null;
  filter?: KeywordFilter;
  sort?: KeywordSort;
  brand?: boolean;
  /** What to do when there are none. */
  children: ReactNode;
}) {
  if (rows === null) return <Failed what="keywords" />;
  const shown = sortKeywords(
    rows.filter((k) => keywordMatches(k, filter)),
    sort,
  );
  // Said also when nothing matches: the match may be among the rest.
  const cut =
    rows.length >= KEYWORD_LIMIT ? (
      <p className="text-muted-foreground text-sm" role="status">
        There are more keywords than one list can hold. This one looks at the
        first {KEYWORD_LIMIT}, from A to Z. Open a website to see its own.
      </p>
    ) : null;
  if (shown.length === 0)
    return (
      <>
        {cut}
        <EmptyState
          title={
            filter === "all" ? "No keywords" : "No keywords match this filter"
          }
          icon={KeyRound}
          headingLevel={3}
        >
          {children}
        </EmptyState>
      </>
    );
  return (
    <>
      {cut}
      <KeywordTable rows={shown} brand={brand} />
    </>
  );
}

export function IssueList({
  rows,
  today,
  title = "No open issues",
  brand,
  children,
}: {
  rows: Issue[] | null;
  today: string;
  title?: string;
  brand?: boolean;
  children: ReactNode;
}) {
  if (rows === null) return <Failed what="issues" />;
  if (rows.length === 0)
    return (
      <EmptyState title={title} icon={Bug} headingLevel={3}>
        {children}
      </EmptyState>
    );
  return (
    <>
      {rows.length >= LIST_LIMIT ? <CutNote limit={LIST_LIMIT} /> : null}
      <IssueTable rows={rows} today={today} brand={brand} />
    </>
  );
}
