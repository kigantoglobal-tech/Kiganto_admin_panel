import {
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import {
  type CampaignStatus,
  type CreatorStatus,
  type EntryRights,
  filesCampaigns,
  type OutreachFilter,
  type PoolRights,
  REACH_BANDS,
  type ReachBand,
  RIGHTS_SOON_DAYS,
  RIGHTS_STATUSES,
  type RightsFilter,
  type SocialPlatform,
} from "./model";

/**
 * Influencer reads, as the signed-in person (G-04, G-05): the policies decide
 * every row. null means the database could not answer. A creator's contact
 * details come only from loadContact(), which asks the database first whether
 * this person may see them (docs/04 §6).
 */

export const LIST_LIMIT = 300;

/** null: the database could not say, which is not a no. */
export async function loadPoolRights(): Promise<PoolRights | null> {
  await requireMe();
  const supabase = await createClient();
  const [outreach, edit, contacts, remarks] = await Promise.all([
    supabase.rpc("can_see_influencer_pool"),
    supabase.rpc("can_edit_influencer_pool"),
    supabase.rpc("can_see_creator_contacts"),
    supabase.rpc("can_see_page", { p_page_key: "creators" }),
  ]);
  if (outreach.error || edit.error || contacts.error || remarks.error)
    return null;
  return {
    outreach: outreach.data === true,
    edit: edit.data === true,
    contacts: contacts.data === true,
    remarks: remarks.data === true,
  };
}

export async function loadSectors(): Promise<Option[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("sectors")
    .select("id, name")
    .order("name")
    .limit(500);
  if (error || !data) return null;
  return data.map((s) => ({ id: s.id, label: s.name }));
}

// ---------------------------------------------------------------- creators

export interface Creator {
  id: string;
  name: string;
  handle: string;
  platform: SocialPlatform;
  profile_url: string | null;
  sector_id: string;
  sector: { id: string; name: string } | null;
  categories: string[] | null;
  city: string | null;
  followers: number | null;
  avg_views: number | null;
  engagement_rate: number | null;
  rate_card: unknown;
  internal_score: number | null;
  status: string | null;
  last_outreach_at: string | null;
}

export interface CreatorRow extends Creator {
  /** The campaigns with this creator that the reader sees. */
  campaigns: {
    id: string;
    campaign: { brand: { name: string } | null } | null;
  }[];
}

const CREATOR =
  "id, name, handle, platform, profile_url, sector_id, categories, city, followers, avg_views, engagement_rate, " +
  "rate_card, internal_score, status, last_outreach_at, sector:sectors(id, name)";

export interface CreatorFilters {
  sector: string | null;
  platform: SocialPlatform | null;
  reach: ReachBand | null;
}

export async function loadCreators(
  filters: CreatorFilters,
): Promise<CreatorRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase
    .from("creators")
    .select(
      `${CREATOR}, campaigns:campaign_creators(id, campaign:influencer_campaigns(brand:brands(name)))`,
    );
  if (filters.sector) query = query.eq("sector_id", filters.sector);
  if (filters.platform) query = query.eq("platform", filters.platform);
  const band = REACH_BANDS.find((b) => b.id === filters.reach);
  if (band) {
    if (band.min === null) query = query.is("followers", null);
    else query = query.gte("followers", band.min);
    if (band.below !== null) query = query.lt("followers", band.below);
  }
  const { data, error } = await query
    .order("followers", { ascending: false, nullsFirst: false })
    .order("name")
    .limit(LIST_LIMIT);
  if (error || !data) return null;
  return data as unknown as CreatorRow[];
}

export async function loadCreator(
  id: string,
): Promise<Creator | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("creators")
    .select(CREATOR)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  return data as unknown as Creator | null;
}

export interface Contact {
  contact_email: string | null;
  contact_phone: string | null;
  manager_name: string | null;
}

/** Contact details, or "hidden" for a role that may not read them (docs/04 §6). null: could not be read. */
export async function loadContact(
  id: string,
): Promise<Contact | "hidden" | null> {
  await requireMe();
  const supabase = await createClient();
  const allowed = await supabase.rpc("can_see_creator_contacts");
  if (allowed.error) return null;
  if (allowed.data !== true) return "hidden";
  const { data, error } = await supabase
    .from("creators_public")
    .select("contact_email, contact_phone, manager_name")
    .eq("id", id)
    .maybeSingle();
  if (error || !data) return null;
  return data as unknown as Contact;
}

// ---------------------------------------------------------------- outreach

export interface OutreachRow {
  id: string;
  at: string;
  channel: EnumValue<"contact_channel"> | null;
  responded: boolean | null;
  responded_at: string | null;
  outcome: string | null;
  follow_up_on: string | null;
  creator: { id: string; name: string } | null;
  brand_id: string | null;
  brand: { name: string } | null;
  campaign_id: string | null;
  campaign: { id: string; name: string } | null;
  by: PersonRef | null;
}

const OUTREACH =
  "id, at, channel, responded, responded_at, outcome, follow_up_on, brand_id, campaign_id, " +
  "creator:creators(id, name), brand:brands(name), campaign:influencer_campaigns(id, name), " +
  `by:people!creator_outreach_by_id_fkey(${PERSON_EMBED})`;

type RawOutreach = Omit<OutreachRow, "by"> & { by: PersonEmbed | null };

export async function loadOutreach(
  scope: { creator: string } | { filter: OutreachFilter },
  today: string,
): Promise<OutreachRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase.from("creator_outreach").select(OUTREACH);
  let order: "at" | "follow_up_on" = "at";
  if ("creator" in scope) query = query.eq("creator_id", scope.creator);
  else if (scope.filter === "closed") query = query.not("outcome", "is", null);
  else if (scope.filter !== "all") {
    query = query.is("outcome", null);
    if (scope.filter === "due") {
      query = query.lte("follow_up_on", today);
      order = "follow_up_on";
    } else query = query.eq("responded", scope.filter === "replied");
  }
  const { data, error } = await query
    .order(order, { ascending: order === "follow_up_on" })
    .limit(LIST_LIMIT);
  if (error || !data) return null;
  return (data as unknown as RawOutreach[]).map((row) => ({
    ...row,
    by: person(row.by),
  }));
}

/**
 * The contacts in this creator's log that the person may still change: one
 * about a brand they are not on is refused (creator_outreach_update). null:
 * the database could not say.
 */
export async function loadChangeable(
  creatorId: string,
  rows: readonly Pick<OutreachRow, "id" | "brand_id" | "campaign_id">[],
): Promise<string[] | null> {
  await requireMe();
  const supabase = await createClient();
  const about = (row: (typeof rows)[number]) =>
    `${row.brand_id ?? ""}|${row.campaign_id ?? ""}`;
  const subjects = new Map(rows.map((row) => [about(row), row]));
  const answers = await Promise.all(
    [...subjects].map(async ([key, row]) => {
      const { data, error } = await supabase.rpc("can_link_outreach", {
        p_creator_id: creatorId,
        // null is what the function takes for "no brand"; the types say string.
        p_brand_id: row.brand_id as string,
        p_campaign_id: row.campaign_id as string,
      });
      return { key, may: data === true, failed: error !== null };
    }),
  );
  if (answers.some((a) => a.failed)) return null;
  const may = new Set(answers.filter((a) => a.may).map((a) => a.key));
  return rows.filter((row) => may.has(about(row))).map((row) => row.id);
}

/** What an outreach can be about: open campaigns, then brands (values as logOutreachSchema reads them). */
export async function loadAboutOptions(): Promise<Option[] | null> {
  await requireMe();
  const supabase = await createClient();
  const [campaigns, brands] = await Promise.all([
    supabase
      .from("influencer_campaigns")
      .select("id, name, brand:brands(name)")
      .in("status", ["planning", "live"])
      .order("name")
      .limit(500),
    supabase.from("brands").select("id, name").order("name").limit(1000),
  ]);
  if (campaigns.error || brands.error) return null;
  const rows = (campaigns.data ?? []) as unknown as {
    id: string;
    name: string;
    brand: { name: string } | null;
  }[];
  return [
    ...rows.map((c) => ({
      id: `campaign:${c.id}`,
      label: c.brand ? `${c.name} (${c.brand.name})` : c.name,
    })),
    ...(brands.data ?? []).map((b) => ({ id: `brand:${b.id}`, label: b.name })),
  ];
}

// ---------------------------------------------------------------- campaigns

export interface Campaign {
  id: string;
  name: string;
  objective: string | null;
  budget: number | null;
  start_on: string | null;
  end_on: string | null;
  status: string | null;
  brand_id: string;
  brand: { id: string; slug: string; name: string } | null;
  owner_id: string | null;
  owner: PersonRef | null;
}
export interface CampaignRow extends Campaign {
  creators: { status: CreatorStatus }[];
}

const CAMPAIGN =
  "id, name, objective, budget, start_on, end_on, status, brand_id, owner_id, brand:brands(id, slug, name), " +
  `owner:people!influencer_campaigns_owner_id_fkey(${PERSON_EMBED})`;
type Raw<T> = Omit<T, "owner"> & { owner: PersonEmbed | null };

export async function loadCampaigns(
  status: CampaignStatus | null,
): Promise<CampaignRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase
    .from("influencer_campaigns")
    .select(`${CAMPAIGN}, creators:campaign_creators(status)`);
  if (status) query = query.eq("status", status);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error || !data) return null;
  return (data as unknown as Raw<CampaignRow>[]).map((row) => ({
    ...row,
    owner: person(row.owner),
  }));
}

export async function loadCampaign(
  id: string,
): Promise<Campaign | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("influencer_campaigns")
    .select(CAMPAIGN)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  if (!data) return null;
  const row = data as unknown as Raw<Campaign>;
  return { ...row, owner: person(row.owner) };
}

/** What this person may do on the campaign, as the database answers it (G-04). null: it could not say. */
export async function loadCampaignRights(
  campaignId: string,
): Promise<EntryRights | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const [write, client] = await Promise.all([
    supabase.rpc("can_edit_influencer_campaign", { p_campaign_id: campaignId }),
    supabase.rpc("can_approve_campaign_creator", { p_campaign_id: campaignId }),
  ]);
  if (write.error || client.error) return null;
  const writes = write.data === true;
  return {
    write: writes,
    client: client.data === true,
    teamLead: writes && me.role === "team_lead",
    lead: writes && me.role !== "employee",
  };
}

/**
 * Who sees New campaign: the roles of docs/04 §3, and the Business Head and
 * the Founder as soon as the database lets them write this work (P2-T11).
 */
export async function canFileCampaigns(): Promise<boolean> {
  const me = await requireMe();
  if (filesCampaigns(me.role)) return true;
  if (me.role !== "business_head" && me.role !== "founder") return false;
  const supabase = await createClient();
  const brand = await supabase
    .from("brands")
    .select("id")
    .limit(1)
    .maybeSingle();
  if (!brand.data) return false;
  const { data } = await supabase.rpc("can_edit_brand_work", {
    p_brand_id: brand.data.id,
    p_department_code: "influencer",
  });
  return data === true;
}

export interface CampaignOptions {
  brands: Option[];
  owners: Option[];
}
export async function loadCampaignOptions(): Promise<CampaignOptions | null> {
  await requireMe();
  const supabase = await createClient();
  const [brands, owners] = await Promise.all([
    supabase.from("brands").select("id, name").order("name").limit(1000),
    supabase
      .from("people")
      .select(PERSON_EMBED)
      .in("role", ["digital_marketing_head", "team_lead", "employee"])
      .neq("employment_status", "exited")
      .order("full_name")
      .limit(1000),
  ]);
  if (brands.error || owners.error) return null;
  return {
    brands: (brands.data ?? []).map((b) => ({ id: b.id, label: b.name })),
    owners: ((owners.data ?? []) as unknown as PersonEmbed[]).map((p) => ({
      id: p.id,
      label: p.display_name || p.full_name,
    })),
  };
}

// ---------------------------------------------------------------- creators in a campaign

export interface Entry {
  id: string;
  campaign_id: string;
  creator_id: string;
  creator: {
    id: string;
    name: string;
    handle: string;
    platform: SocialPlatform;
    status: string | null;
  } | null;
  status: CreatorStatus;
  fee: number | null;
  deliverables: string | null;
  due_on: string | null;
  received_on: string | null;
  live_url: string | null;
  disclosure_ok: boolean | null;
  approved: boolean | null;
  usage_rights_until: string | null;
  rights_doc_url: string | null;
  reach: number | null;
  engagements: number | null;
  clicks: number | null;
  leads: number | null;
}

const ENTRY =
  "id, campaign_id, creator_id, status, fee, deliverables, due_on, received_on, live_url, disclosure_ok, approved, " +
  "usage_rights_until, rights_doc_url, reach, engagements, clicks, leads, creator:creators(id, name, handle, platform, status)";

export async function loadEntries(campaignId: string): Promise<Entry[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("campaign_creators")
    .select(ENTRY)
    .eq("campaign_id", campaignId)
    .order("created_at")
    .limit(500);
  if (error || !data) return null;
  return data as unknown as Entry[];
}

export async function loadEntry(
  campaignId: string,
  id: string,
): Promise<Entry | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("campaign_creators")
    .select(ENTRY)
    .eq("id", id)
    .eq("campaign_id", campaignId)
    .maybeSingle();
  if (error) return "error";
  return data as unknown as Entry | null;
}

export interface EntryOfCampaign extends Entry {
  campaign: {
    id: string;
    name: string;
    brand_id: string;
    brand: { id: string; slug: string; name: string } | null;
  } | null;
}
const ENTRY_WITH_CAMPAIGN = `${ENTRY}, campaign:influencer_campaigns(id, name, brand_id, brand:brands(id, slug, name))`;

/** The campaigns a creator is in, as far as the reader sees them. */
export async function loadCreatorEntries(
  creatorId: string,
): Promise<EntryOfCampaign[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("campaign_creators")
    .select(ENTRY_WITH_CAMPAIGN)
    .eq("creator_id", creatorId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !data) return null;
  return data as unknown as EntryOfCampaign[];
}

/** Usage rights from the contract on, the earliest end first; a missing end date comes before all. */
export async function loadRights(
  filter: RightsFilter,
  today: string,
): Promise<EntryOfCampaign[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase
    .from("campaign_creators")
    .select(ENTRY_WITH_CAMPAIGN)
    .in("status", [...RIGHTS_STATUSES]);
  if (filter === "missing") query = query.is("usage_rights_until", null);
  if (filter === "ended") query = query.lt("usage_rights_until", today);
  if (filter === "soon") {
    const last = new Date(`${today}T00:00:00Z`);
    last.setUTCDate(last.getUTCDate() + RIGHTS_SOON_DAYS);
    query = query
      .gte("usage_rights_until", today)
      .lte("usage_rights_until", last.toISOString().slice(0, 10));
  }
  const { data, error } = await query
    .order("usage_rights_until", { ascending: true, nullsFirst: true })
    .limit(LIST_LIMIT);
  if (error || !data) return null;
  return data as unknown as EntryOfCampaign[];
}

/** Creators the reader may add: readable, in use, and not in the campaign yet. */
export async function loadCreatorChoices(
  taken: readonly string[],
): Promise<Option[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("creators")
    .select("id, name, handle, platform")
    .eq("status", "active")
    .order("name")
    .limit(1000);
  if (error || !data) return null;
  return data
    .filter((c) => !taken.includes(c.id))
    .map((c) => ({ id: c.id, label: `${c.name} (${c.handle})` }));
}
