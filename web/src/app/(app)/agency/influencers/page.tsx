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
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES, isEnumValue } from "@/lib/enums";
import { CutNote, InfluencerNoAccess, LINK } from "./_components/parts";
import {
  CampaignTable,
  CreatorTable,
  OutreachTable,
  RightsTable,
} from "./_components/tables";
import {
  canFileCampaigns,
  type CreatorFilters,
  LIST_LIMIT,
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
      <div className="flex flex-col gap-5">
        <h1 className="text-2xl font-semibold">Influencers</h1>
        <Failed what="influencer lists" />
      </div>
    );
  const tabs = TABS.filter((t) => t.id !== "outreach" || rights.outreach);
  const first = rights.outreach ? "creators" : "campaigns";
  const tab = tabs.find((t) => t.id === one(params.tab))?.id ?? first;
  const today = istToday();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Influencers</h1>
        <div className="flex flex-wrap items-center gap-2">
          <PageRemarksBar pageKey="creators" />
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
        </div>
      </div>
      <nav aria-label="Influencer lists" className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <FilterLink
            key={t.id}
            href={`${BASE}?tab=${t.id}`}
            active={t.id === tab}
          >
            {t.label}
          </FilterLink>
        ))}
      </nav>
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
          brand={UUID.test(one(params.brand) ?? "") ? one(params.brand)! : null}
          files={files}
        />
      ) : (
        <Rights state={one(params.state)} today={today} />
      )}
    </div>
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

function Filter({
  name,
  label,
  all,
  options,
  value,
}: {
  name: string;
  label: string;
  all: string;
  options: readonly Option[];
  value: string | null;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`filter-${name}`} className="text-xs font-medium">
        {label}
      </label>
      <select
        id={`filter-${name}`}
        name={name}
        defaultValue={value ?? ""}
        className={`${INPUT} max-w-56`}
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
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
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <FilterLink
          key={o.id}
          href={`${BASE}?tab=${tab}${o.id === "all" ? "" : `&${name}=${o.id}`}${keep}`}
          active={o.id === value}
        >
          {o.label}
        </FilterLink>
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
  const [rows, sectors] = await Promise.all([
    loadCreators(filters),
    loadSectors(),
  ]);
  const filtered = Object.values(filters).some(Boolean);
  return (
    <>
      <form
        key={JSON.stringify(filters)}
        method="get"
        action={BASE}
        aria-label="Filter creators"
        className="flex flex-wrap items-end gap-3"
      >
        <input type="hidden" name="tab" value="creators" />
        <Filter
          name="sector"
          label="Sector"
          all="All sectors"
          options={sectors ?? []}
          value={filters.sector}
        />
        <Filter
          name="platform"
          label="Platform"
          all="All platforms"
          options={ENUM_VALUES.social_platform.map((p) => ({
            id: p,
            label: enumLabel("social_platform", p),
          }))}
          value={filters.platform}
        />
        <Filter
          name="reach"
          label="Reach (followers)"
          all="Any reach"
          options={REACH_BANDS}
          value={filters.reach}
        />
        <Button type="submit" variant="outline">
          Apply filters
        </Button>
        {filtered ? (
          <Link
            href={`${BASE}?tab=creators`}
            className={`text-sm leading-9 ${LINK}`}
          >
            Clear filters
          </Link>
        ) : null}
      </form>
      {sectors === null ? (
        <p role="alert" className="text-muted-foreground text-sm">
          The sectors could not be loaded. Reload the page to try again.
        </p>
      ) : null}
      {rows === null ? (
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
        <Rows count={rows.length}>
          <CreatorTable rows={rows} remarks={remarks} />
        </Rows>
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
