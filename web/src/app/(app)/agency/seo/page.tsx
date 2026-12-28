import { Globe, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  istToday,
  one,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { EmptyState } from "@/components/data/EmptyState";
import { Page, PageHead } from "@/components/data/Page";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { CutNote } from "../influencers/_components/parts";
import { Failed, IssueList, KeywordList } from "./_components/lists";
import { LEDE, NumbersNote, SeoNoAccess } from "./_components/parts";
import { SiteTable } from "./_components/tables";
import {
  canAddSites,
  LIST_LIMIT,
  loadIssues,
  loadKeywords,
  loadSites,
} from "./_lib/data";
import {
  BASE,
  ISSUE_FILTERS,
  KEYWORD_FILTERS,
  KEYWORD_SORTS,
  seoAccess,
  SITE_SORTS,
  sortSites,
} from "./_lib/model";

export const metadata: Metadata = { title: "SEO · Kiganto OS" };

const TABS = [
  { id: "sites", label: "Websites" },
  { id: "keywords", label: "Keywords" },
  { id: "issues", label: "Issues" },
] as const;

/** The choice in the URL if it is one we know, else the first. */
const pick = <T extends string>(
  options: readonly { id: T }[],
  value: string | string[] | undefined,
): T => options.find((o) => o.id === one(value))?.id ?? options[0].id;

/**
 * /agency/seo (docs/02 F13, docs/09 §4): each brand's website with its search
 * and visit numbers, the keywords with their targets, and the technical
 * issues. Tabs, filters and order live in the URL. RLS decides every row
 * (docs/04 §3): the SEO department all websites, the others those of the
 * brands they work on.
 */
export default async function SeoPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!seoAccess(me.role)) return <SeoNoAccess />;
  const [adds, params] = await Promise.all([canAddSites(), searchParams]);
  const tab = pick(TABS, params.tab);

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="seo" />}
        title="SEO"
        lede={LEDE}
        actions={
          adds ? (
            <Link href={`${BASE}/sites/new`} className={buttonVariants()}>
              <Plus aria-hidden="true" />
              Add website
            </Link>
          ) : null
        }
      >
        <nav aria-label="SEO lists" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <FilterLink
              key={t.id}
              href={`${BASE}?tab=${t.id}`}
              active={t.id === tab}
            >
              {t.label}
            </FilterLink>
          ))}
        </nav>
      </PageHead>
      <div className="flex min-w-0 flex-col gap-3">
        {tab === "sites" ? (
          <Sites sort={pick(SITE_SORTS, params.sort)} adds={adds} />
        ) : tab === "keywords" ? (
          <Keywords
            state={pick(KEYWORD_FILTERS, params.state)}
            sort={pick(KEYWORD_SORTS, params.sort)}
          />
        ) : (
          <Issues state={pick(ISSUE_FILTERS, params.state)} />
        )}
      </div>
    </Page>
  );
}

function Chips({
  label,
  options,
  value,
  href,
}: {
  label: string;
  options: readonly { id: string; label: string }[];
  value: string;
  href: (id: string) => string;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {options.map((o) => (
        <FilterLink key={o.id} href={href(o.id)} active={o.id === value}>
          {o.label}
        </FilterLink>
      ))}
    </nav>
  );
}

async function Sites({
  sort,
  adds,
}: {
  sort: (typeof SITE_SORTS)[number]["id"];
  adds: boolean;
}) {
  const rows = await loadSites(null);
  if (rows === null) return <Failed what="websites" />;
  if (rows.length === 0)
    return (
      <EmptyState title="No websites yet" icon={Globe}>
        {adds
          ? "Use Add website to enter a brand's website and its Google properties."
          : "The SEO Team Lead adds them. The websites of the brands you see show here."}
      </EmptyState>
    );
  return (
    <>
      <Chips
        label="Order of the websites"
        options={SITE_SORTS}
        value={sort}
        href={(id) => `${BASE}?tab=sites&sort=${id}`}
      />
      {rows.length >= LIST_LIMIT ? <CutNote limit={LIST_LIMIT} /> : null}
      <SiteTable rows={sortSites(rows, sort)} />
      <NumbersNote />
    </>
  );
}

async function Keywords({
  state,
  sort,
}: {
  state: (typeof KEYWORD_FILTERS)[number]["id"];
  sort: (typeof KEYWORD_SORTS)[number]["id"];
}) {
  const rows = await loadKeywords(null, state);
  const href = (s: string, o: string) =>
    `${BASE}?tab=keywords&state=${s}&sort=${o}`;
  return (
    <>
      <Chips
        label="Filter keywords"
        options={KEYWORD_FILTERS}
        value={state}
        href={(id) => href(id, sort)}
      />
      <Chips
        label="Order of the keywords"
        options={KEYWORD_SORTS}
        value={sort}
        href={(id) => href(state, id)}
      />
      <KeywordList rows={rows} filter={state} sort={sort}>
        Open a website to add keywords to it.
      </KeywordList>
    </>
  );
}

async function Issues({
  state,
}: {
  state: (typeof ISSUE_FILTERS)[number]["id"];
}) {
  const today = istToday();
  const rows = await loadIssues(null, state, today);
  return (
    <>
      <Chips
        label="Filter issues"
        options={ISSUE_FILTERS}
        value={state}
        href={(id) => `${BASE}?tab=issues&state=${id}`}
      />
      <IssueList
        rows={rows}
        today={today}
        title={
          state === "open" ? "No open issues" : "No issues match this filter"
        }
      >
        Open a website to add an issue to it.
      </IssueList>
    </>
  );
}
