import { Handshake, Megaphone, Plus, ScrollText, Star } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  istToday,
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES, isEnumValue } from "@/lib/enums";
import { CutNote, InfluencerNoAccess, LEDE } from "./_components/parts";
import {
  CampaignTable,
  CreatorTable,
  OutreachTable,
  RightsTable,
} from "./_components/tables";
import {
  canFileCampaigns,
  LIST_LIMIT,
  loadAboutOptions,
  loadCampaigns,
  loadCreators,
  loadOutreach,
  loadPoolRights,
  loadRights,
  loadSectors,
} from "./_lib/data";
import {
  CAMPAIGN_STATUSES,
  influencerAccess,
  OUTREACH_FILTERS,
  REACH_BANDS,
  RIGHTS_FILTERS,
} from "./_lib/model";
import {
  type CreatorFilters,
  matches,
  RANK_WORDS,
  ranked,
  topOfSectors,
} from "./_lib/rank";

export const metadata: Metadata = { title: "Influencers · Kiganto OS" };

const BASE = "/agency/influencers";
const TABS = [
  { id: "creators", label: "Creators" },
  { id: "outreach", label: "Outreach" },
  { id: "campaigns", label: "Campaigns" },
  { id: "rights", label: "Usage rights" },
] as const;

/**
 * /agency/influencers (docs/02 F13, docs/09 §4): the creator database, the
 * outreach log, campaigns and usage rights. Tabs and filters live in the URL.
 * RLS decides every row: the Influencer department, the DMH, the Founder, the
 * Business Head and the Head of Sales read the whole database; the others the
 * campaigns of their brands and the creators in them.
 */
export default async function InfluencersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!influencerAccess(me.role)) return <InfluencerNoAccess />;
  const [rights, files, params] = await Promise.all([
    loadPoolRights(),
    canFileCampaigns(),
    searchParams,
  ]);
  if (!rights)
    return (
      <Page>
        <PageHead title="Influencers" lede={LEDE} />
        <Failed what="influencer lists" />
      </Page>
    );
  const tabs = TABS.filter((t) => t.id !== "outreach" || rights.outreach);
  const first = rights.outreach ? "creators" : "campaigns";
  const tab = tabs.find((t) => t.id === one(params.tab))?.id ?? first;
  const today = istToday();

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="creators" />}
        title="Influencers"
        lede={LEDE}
        actions={
          <>
            {files ? (
              <Link
                href={`${BASE}/campaigns/new`}
                className={buttonVariants({ variant: "outline" })}
              >
                <Plus aria-hidden="true" />
                New campaign
              </Link>
            ) : null}
            {rights.edit ? (
              <Link href={`${BASE}/creators/new`} className={buttonVariants()}>
                <Plus aria-hidden="true" />
                New creator
              </Link>
            ) : null}
          </>
        }
      >
        <nav aria-label="Influencer lists" className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <Link
              key={t.id}
              href={`${BASE}?tab=${t.id}`}
              aria-current={t.id === tab ? "page" : undefined}
              className={pillClass(t.id === tab)}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </PageHead>
      <div className="flex min-w-0 flex-col gap-4">
        {tab === "creators" ? (
          <Creators
            filters={readFilters(params)}
            edits={rights.edit}
            all={rights.outreach}
            remarks={rights.remarks}
          />
        ) : tab === "outreach" ? (
          <Outreach
            state={one(params.state)}
            today={today}
            remarks={rights.remarks}
          />
        ) : tab === "campaigns" ? (
          <Campaigns
            status={one(params.status)}
            brand={
              UUID.test(one(params.brand) ?? "") ? one(params.brand)! : null
            }
            files={files}
          />
        ) : (
          <Rights state={one(params.state)} today={today} />
        )}
      </div>
    </Page>
  );
}

/** Only known values are used; anything else in the URL is ignored. */
function readFilters(
  params: Record<string, string | string[] | undefined>,
): CreatorFilters {
  const sector = one(params.sector) ?? "";
  const platform = one(params.platform) ?? "";
  return {
    sector: UUID.test(sector) ? sector : null,
    platform: isEnumValue("social_platform", platform) ? platform : null,
    reach: REACH_BANDS.find((b) => b.id === one(params.reach))?.id ?? null,
  };
}

/** Chips for a list with one filter; the first choice is the plain list. */
function Chips({
  label,
  tab,
  name,
  options,
  value,
  keep = "",
}: {
  label: string;
  tab: string;
  name: string;
  options: readonly Option[];
  value: string;
  /** Another filter of the address that stays, e.g. "&brand=...". */
  keep?: string;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {options.map((o) => (
        <Link
          key={o.id}
          href={`${BASE}?tab=${tab}${o.id === "all" ? "" : `&${name}=${o.id}`}${keep}`}
          aria-current={o.id === value ? "page" : undefined}
          className={pillClass(o.id === value)}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}

function Failed({ what }: { what: string }) {
  return (
    <ErrorState
      description={`The ${what} could not be loaded. Try again in a moment.`}
    />
  );
}

function Rows({ count, children }: { count: number; children: ReactNode }) {
  return (
    <>
      {count >= LIST_LIMIT ? <CutNote limit={LIST_LIMIT} /> : null}
      {children}
    </>
  );
}

async function Creators({
  filters,
  edits,
  all,
  remarks,
}: {
  filters: CreatorFilters;
  edits: boolean;
  /** Reads the whole creator database, not only the creators in their brands' campaigns. */
  all: boolean;
  remarks: boolean;
}) {
  const [found, sectors, about] = await Promise.all([
    loadCreators(),
    loadSectors(),
    edits ? loadAboutOptions() : null,
  ]);
  const everyone = found?.rows ?? [];
  const rows = ranked(everyone.filter((row) => matches(row, filters)));
  const filtered = Object.values(filters).some(Boolean);
  const inSector = (id: string) =>
    everyone.filter((row) => row.sector_id === id).length;
  return (
    <>
      <FilterBar
        action={BASE}
        label="Choose a sector"
        keep={{
          tab: "creators",
          platform: filters.platform,
          reach: filters.reach,
        }}
        filters={[
          {
            name: "sector",
            label: "Sector",
            all: found
              ? `All sectors (${everyone.length} ${everyone.length === 1 ? "creator" : "creators"})`
              : "All sectors",
            options: (sectors ?? []).map((s) => ({
              id: s.id,
              label: found ? `${s.label} (${inSector(s.id)})` : s.label,
            })),
            value: filters.sector,
          },
        ]}
      >
        <FilterBar
          action={BASE}
          label="Filter creators"
          keep={{ tab: "creators", sector: filters.sector }}
          filters={[
            {
              name: "platform",
              label: "Platform",
              all: "All platforms",
              options: ENUM_VALUES.social_platform.map((p) => ({
                id: p,
                label: enumLabel("social_platform", p),
              })),
              value: filters.platform,
            },
            {
              name: "reach",
              label: "Reach (followers)",
              all: "Any reach",
              options: REACH_BANDS,
              value: filters.reach,
            },
          ]}
        />
      </FilterBar>
      {sectors === null ? (
        <p role="alert" className="text-muted-foreground text-sm">
          The sectors could not be loaded. Reload the page to try again.
        </p>
      ) : null}
      {found === null ? (
        <Failed what="creators" />
      ) : rows.length === 0 ? (
        <EmptyState
          title={filtered ? "No creators match these filters" : "No creators"}
          icon={Star}
        >
          {filtered
            ? "Clear a filter to see more."
            : edits
              ? "Use New creator to add the first one."
              : all
                ? "The Influencer team adds them. They show here as the database grows."
                : "Creators show here once they are in a campaign of a brand you see."}
        </EmptyState>
      ) : (
        <>
          {rows.length > LIST_LIMIT ? <CutNote limit={LIST_LIMIT} /> : null}
          <CreatorTable
            rows={rows.slice(0, LIST_LIMIT)}
            // Only who reads every creator can be told who is the best of a sector.
            top={all && !found.cut ? topOfSectors(everyone) : new Set()}
            about={edits ? (about ?? "failed") : null}
            remarks={remarks}
          />
          <p className="text-muted-foreground max-w-[90ch] text-[13px]">
            {RANK_WORDS} Campaigns are the ones you see, so the order can differ
            from person to person.
          </p>
        </>
      )}
    </>
  );
}

async function Outreach({
  state,
  today,
  remarks,
}: {
  state: string | undefined;
  today: string;
  remarks: boolean;
}) {
  const filter = OUTREACH_FILTERS.find((f) => f.id === state)?.id ?? "all";
  const rows = await loadOutreach({ filter }, today);
  return (
    <>
      <Chips
        label="Filter outreach"
        tab="outreach"
        name="state"
        options={OUTREACH_FILTERS}
        value={filter}
      />
      {rows === null ? (
        <Failed what="outreach" />
      ) : rows.length === 0 ? (
        <EmptyState
          title={
            filter === "due"
              ? "No follow-up is due"
              : filter === "all"
                ? "No outreach logged yet"
                : "No outreach at this stage"
          }
          icon={Handshake}
        >
          Open a creator and use Log outreach each time you contact them.
        </EmptyState>
      ) : (
        <Rows count={rows.length}>
          <OutreachTable rows={rows} today={today} remarks={remarks} />
        </Rows>
      )}
    </>
  );
}

async function Campaigns({
  status,
  brand,
  files,
}: {
  status: string | undefined;
  /** One brand's campaigns: the link of the brand page. */
  brand: string | null;
  files: boolean;
}) {
  const filter = CAMPAIGN_STATUSES.find((s) => s.id === status)?.id ?? null;
  const rows = await loadCampaigns(filter, brand);
  return (
    <>
      <Chips
        label="Filter campaigns"
        tab="campaigns"
        name="status"
        options={[{ id: "all", label: "All" }, ...CAMPAIGN_STATUSES]}
        value={filter ?? "all"}
        keep={brand ? `&brand=${brand}` : ""}
      />
      {brand ? (
        <p className="text-sm">
          Campaigns of one brand.{" "}
          <Link
            href={`${BASE}?tab=campaigns`}
            className="text-link underline underline-offset-4"
          >
            Show all brands
          </Link>
        </p>
      ) : null}
      {rows === null ? (
        <Failed what="campaigns" />
      ) : rows.length === 0 ? (
        <EmptyState
          title={
            filter
              ? "No campaigns with this status"
              : brand
                ? "No campaigns for this brand yet"
                : "No campaigns yet"
          }
          icon={Megaphone}
        >
          {files
            ? "Use New campaign to add one on a brand you work on."
            : "Campaigns show here for the brands you see."}
        </EmptyState>
      ) : (
        <Rows count={rows.length}>
          <CampaignTable rows={rows} />
        </Rows>
      )}
    </>
  );
}

async function Rights({
  state,
  today,
}: {
  state: string | undefined;
  today: string;
}) {
  const filter = RIGHTS_FILTERS.find((f) => f.id === state)?.id ?? "all";
  const rows = await loadRights(filter, today);
  return (
    <>
      <Chips
        label="Filter usage rights"
        tab="rights"
        name="state"
        options={RIGHTS_FILTERS}
        value={filter}
      />
      {rows === null ? (
        <Failed what="usage rights" />
      ) : rows.length === 0 ? (
        <EmptyState
          title={
            filter === "all"
              ? "No contracted creators yet"
              : "No usage rights match this filter"
          }
          icon={ScrollText}
        >
          Usage rights show here once a creator is contracted in a campaign.
        </EmptyState>
      ) : (
        <Rows count={rows.length}>
          <RightsTable rows={rows} today={today} caption="Usage rights" />
        </Rows>
      )}
    </>
  );
}
