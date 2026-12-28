import type { BrandAlert } from "@/app/(app)/brands/_lib/brand-data";
import {
  person as personRef,
  PERSON_EMBED,
  type PersonEmbed,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import type { ChipLink } from "@/components/data/LinkChips";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import {
  type Account,
  type AccountState,
  isGone,
  type Period,
  type Row,
  type Sums,
  type Total,
} from "./model";
import { type DayNumbers, type Now, nowOf } from "./today";

/** Reads of the Ads pages (P3-T04), as the signed-in person (G-04, G-05). null: could not be loaded. */

const ACCOUNT =
  "id, brand_id, platform, external_id, name, currency, time_zone, connection_status, objective, daily_cap, " +
  "monthly_budget, roas_floor, cpl_target, cpa_target, owner_id, last_synced_at, last_error, history_read_at, " +
  `archived_at, brand:brands!ad_accounts_brand_id_fkey(slug, name, manager:people!brands_account_manager_id_fkey(${PERSON_EMBED})), ` +
  `owner:people!ad_accounts_owner_id_fkey(${PERSON_EMBED})`;

type Stored = Omit<Account, "owner"> & { owner: PersonEmbed | null };
const toAccount = ({ owner, ...row }: Stored): Account => ({
  ...row,
  owner: personRef(owner)?.name ?? null,
});

/** Every account this person reads, or a brand's, with its state now and its sums over one period. */
export async function loadAccounts(
  period: Period,
  brandId?: string,
): Promise<Row[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase.from("ad_accounts").select(ACCOUNT);
  if (brandId) query = query.eq("brand_id", brandId);
  const brand = brandId ? { p_brand_id: brandId } : {};
  const [accounts, states, totals] = await Promise.all([
    query.order("created_at", { ascending: true }),
    supabase.rpc("ads_accounts", brand),
    supabase.rpc("ads_totals", brand).eq("period", period),
  ]);
  if (accounts.error) return null;
  const state = new Map(
    ((states.data ?? []) as AccountState[]).map((s) => [s.ad_account_id, s]),
  );
  const total = new Map(
    ((totals.data ?? []) as Total[]).map((t) => [t.ad_account_id, t]),
  );
  const byName = (row: Row) => row.account.brand?.name ?? "￿";
  return ((accounts.data ?? []) as unknown as Stored[])
    .map(toAccount)
    .map((account) => ({
      account,
      state: state.get(account.id) ?? null,
      total: total.get(account.id) ?? null,
    }))
    .sort((a, b) => byName(a).localeCompare(byName(b)));
}

export interface OneAccount {
  account: Account;
  state: AccountState | null;
  /** Of every period. */
  totals: Total[];
  alerts: BrandAlert[] | null;
  /** Offer the forms; the policies and column guards decide. */
  writes: boolean;
  limits: boolean;
}

export async function loadAccount(
  id: string,
): Promise<OneAccount | "error" | null> {
  await requireMe();
  const supabase = await createClient();
  const found = await supabase
    .from("ad_accounts")
    .select(ACCOUNT)
    .eq("id", id)
    .maybeSingle();
  if (found.error) return "error";
  if (!found.data) return null;
  const account = toAccount(found.data as unknown as Stored);
  const [states, totals, alerts, writes, limits] = await Promise.all([
    supabase
      .rpc("ads_accounts", { p_brand_id: account.brand_id })
      .eq("ad_account_id", id),
    supabase.rpc("ads_totals", { p_ad_account_id: id }),
    supabase
      .from("alerts")
      .select("id, title, detail, severity, state, first_seen_at")
      .eq("record_type", "ad_account")
      .eq("record_id", id)
      .in("state", ["open", "acknowledged", "snoozed"])
      .order("first_seen_at", { ascending: true })
      .limit(20),
    supabase.rpc("can_edit_ad_account", { p_ad_account_id: id }),
    supabase.rpc("can_set_ad_limits", { p_brand_id: account.brand_id }),
  ]);
  return {
    account,
    state: ((states.data ?? []) as AccountState[])[0] ?? null,
    totals: (totals.data ?? []) as Total[],
    alerts: alerts.error ? null : ((alerts.data ?? []) as BrandAlert[]),
    writes: !writes.error && writes.data === true,
    limits: !limits.error && limits.data === true,
  };
}

/** Accounts asked for in one address, so that it does not become too long. */
const PER_READ = 100;

/**
 * What the board of today needs beside loadAccounts: the numbers of today so
 * far and of the last 7 whole days, of the accounts in use.
 */
export async function loadToday(rows: readonly Row[]): Promise<Now[]> {
  await requireMe();
  const used = rows.filter((row) => row.account.archived_at === null);
  if (used.length === 0) return [];
  const supabase = await createClient();
  // Each account has a today of its own, by its time zone.
  const dates = [...new Set(used.flatMap((row) => row.state?.today ?? []))];
  const parts = Array.from(
    { length: Math.ceil(used.length / PER_READ) },
    (_, i) => used.slice(i * PER_READ, (i + 1) * PER_READ),
  );
  const [week, ...days] = await Promise.all([
    supabase.rpc("ads_totals", {}).eq("period", "last_7"),
    ...parts.map((part) =>
      supabase
        .from("ad_metrics_daily")
        .select(
          "ad_account_id, date, spend, impressions, clicks, results, leads, purchases, revenue",
        )
        .in(
          "ad_account_id",
          part.map((row) => row.account.id),
        )
        .in("date", dates)
        .is("campaign_id", null),
    ),
  ]);
  const totals = new Map(
    ((week.data ?? []) as Total[]).map((t) => [t.ad_account_id, t]),
  );
  const read = days.every((part) => !part.error);
  const today = new Map(
    days
      .flatMap((part) => (part.data ?? []) as DayNumbers[])
      .map((day) => [`${day.ad_account_id} ${day.date}`, day]),
  );
  return used.map((row) =>
    nowOf(
      row,
      read
        ? (today.get(`${row.account.id} ${row.state?.today}`) ?? null)
        : "failed",
      totals.get(row.account.id) ?? null,
    ),
  );
}

export interface Day {
  ad_account_id: string;
  date: string;
  spend: number | null;
}

/** The accounts' own totals of the days between two dates. A day without a row did not run. */
export async function loadDays(
  ids: readonly string[],
  from: string,
  to: string,
): Promise<Day[] | null> {
  await requireMe();
  if (ids.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ad_metrics_daily")
    .select("ad_account_id, date, spend")
    .in("ad_account_id", ids)
    .is("campaign_id", null)
    .gte("date", from)
    .lte("date", to);
  return error ? null : ((data ?? []) as Day[]);
}

/** The brand's own addresses, for the row of link buttons; none when they cannot be read. */
export async function loadLinks(brandId: string): Promise<ChipLink[]> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("brand_links")
    .select("id, kind, label, url")
    .eq("brand_id", brandId)
    .is("archived_at", null)
    .order("created_at");
  return (data ?? []) as ChipLink[];
}

export interface Asked {
  id: string;
  ad_creative_id: string;
  status: EnumValue<"handoff_status">;
  created_at: string;
}

/** The day a tired ad has to be replaced by when Studio is asked today, from the settings; null: not known. */
export async function loadReplacementDue(): Promise<string | null> {
  await requireMe();
  const supabase = await createClient();
  // Not in the generated types yet (20261228083000): drop "as never" when they are made again.
  const { data } = await supabase.rpc("ad_replacement_due" as never);
  return (data as string | null) ?? null;
}

/** The newest request to Studio for each of these ads, of those this person reads. */
export async function loadAsked(
  ads: readonly string[],
): Promise<Map<string, Asked>> {
  await requireMe();
  if (ads.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase
    .from("handoffs")
    .select("id, ad_creative_id, status, created_at")
    .in("ad_creative_id", ads)
    .order("created_at", { ascending: true });
  // The later one takes the place of the one before.
  return new Map(
    ((data ?? []) as Asked[]).map((asked) => [asked.ad_creative_id, asked]),
  );
}

export interface Campaign {
  id: string;
  external_id: string;
  name: string | null;
  status: string | null;
  planned_launch_on: string | null;
  launched_on: string | null;
  priority: boolean | null;
  /** null: it did not run in the period, or its days were not read. */
  sums: Sums | null;
}

export const CAMPAIGN_LIMIT = 200;

export async function loadCampaigns(
  id: string,
  period: Period,
): Promise<{ rows: Campaign[]; cut: boolean } | null> {
  await requireMe();
  const supabase = await createClient();
  const [campaigns, totals] = await Promise.all([
    supabase
      .from("ad_campaigns")
      .select(
        "id, external_id, name, status, planned_launch_on, launched_on, priority",
      )
      .eq("ad_account_id", id)
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase
      .rpc("ads_totals", { p_ad_account_id: id, p_by_campaign: true })
      .eq("period", period),
  ]);
  if (campaigns.error || totals.error) return null;
  const sums = new Map(
    ((totals.data ?? []) as Total[]).map((t) => [t.campaign_id, t]),
  );
  const rows = ((campaigns.data ?? []) as Omit<Campaign, "sums">[])
    .map((c) => ({ ...c, sums: sums.get(c.id) ?? null }))
    .filter((c) => c.sums || !isGone(c.status))
    // What spent most first; then the priority ones that did not run.
    .sort(
      (a, b) =>
        (b.sums?.spend ?? -1) - (a.sums?.spend ?? -1) ||
        Number(b.priority ?? false) - Number(a.priority ?? false),
    );
  return {
    rows: rows.slice(0, CAMPAIGN_LIMIT),
    cut: rows.length > CAMPAIGN_LIMIT,
  };
}

export interface Ad {
  id: string;
  external_ad_id: string;
  name: string | null;
  format: EnumValue<"creative_format"> | null;
  status: string | null;
  spend_28d: number | null;
  results_28d: number | null;
  ctr_28d: number | null;
  frequency_7d: number | null;
  ctr_change_pct: number | null;
  fatigued: boolean | null;
  /** The Studio item it was made from. */
  studio_item_id: string | null;
  /** null while studio_item_id is set: this person may not read the item (G-10). */
  studio_item: { id: string; title: string } | null;
}

export const AD_LIMIT = 100;

/** Tired ads first, then what spent most. */
export async function loadAds(
  id: string,
): Promise<{ rows: Ad[]; cut: boolean } | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ad_creatives")
    .select(
      "id, external_ad_id, name, format, status, spend_28d, results_28d, ctr_28d, frequency_7d, ctr_change_pct, fatigued, " +
        "studio_item_id, studio_item:studio_items(id, title)",
    )
    .eq("ad_account_id", id)
    .or("status.is.null,status.not.in.(archived,deleted,removed)")
    .order("fatigued", { ascending: false, nullsFirst: false })
    .order("spend_28d", { ascending: false, nullsFirst: false })
    .limit(AD_LIMIT + 1);
  if (error) return null;
  const rows = (data ?? []) as unknown as Ad[];
  return { rows: rows.slice(0, AD_LIMIT), cut: rows.length > AD_LIMIT };
}

export interface Change {
  id: string;
  campaign_id: string | null;
  campaign: string | null;
  change: string;
  reason: string;
  expected_effect: string | null;
  result: string | null;
  at: string;
  updated_at: string;
  changed_by: string | null;
  by: string | null;
}

export const LOG_LIMIT = 50;

export async function loadChanges(
  id: string,
): Promise<{ rows: Change[]; cut: boolean } | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ad_change_log")
    .select(
      "id, campaign_id, change, reason, expected_effect, result, at, updated_at, changed_by, " +
        "campaign:ad_campaigns!ad_change_log_campaign_id_fkey(name, external_id), " +
        `person:people!ad_change_log_changed_by_fkey(${PERSON_EMBED})`,
    )
    .eq("ad_account_id", id)
    .order("at", { ascending: false })
    .limit(LOG_LIMIT + 1);
  if (error) return null;
  const rows = (data ?? []) as unknown as (Omit<Change, "campaign" | "by"> & {
    campaign: { name: string | null; external_id: string } | null;
    person: PersonEmbed | null;
  })[];
  return {
    rows: rows.slice(0, LOG_LIMIT).map(({ campaign, person, ...row }) => ({
      ...row,
      campaign: campaign ? (campaign.name ?? campaign.external_id) : null,
      by: personRef(person)?.name ?? null,
    })),
    cut: rows.length > LOG_LIMIT,
  };
}

export interface Check {
  id: string;
  checked_on: string;
  pixel_ok: boolean | null;
  capi_ok: boolean | null;
  events_ok: boolean | null;
  notes: string | null;
  by: string | null;
}

export const CHECK_LIMIT = 13;

/** Newest first. */
export async function loadChecks(id: string): Promise<Check[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tracking_checks")
    .select(
      "id, checked_on, pixel_ok, capi_ok, events_ok, notes, " +
        `person:people!tracking_checks_checked_by_fkey(${PERSON_EMBED})`,
    )
    .eq("ad_account_id", id)
    .order("checked_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(CHECK_LIMIT);
  if (error) return null;
  return (
    (data ?? []) as unknown as (Omit<Check, "by"> & {
      person: PersonEmbed | null;
    })[]
  ).map(({ person, ...row }) => ({
    ...row,
    by: personRef(person)?.name ?? null,
  }));
}

/** Who can have an account's alerts: the people on its brand now, because they can open it. */
export async function loadOwners(brandId: string): Promise<Option[]> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("brand_members")
    .select(
      `person:people!brand_members_person_id_fkey(${PERSON_EMBED}, employment_status)`,
    )
    .eq("brand_id", brandId)
    .is("to_date", null);
  const people = new Map<string, string>();
  for (const row of (data ?? []) as unknown as {
    person: (PersonEmbed & { employment_status: string }) | null;
  }[]) {
    const who = personRef(row.person);
    if (who && row.person?.employment_status !== "exited")
      people.set(who.id, who.name);
  }
  return [...people]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Studio items of the brand an ad can come from, the newest first: the database takes no other brand's. */
export async function loadStudioItems(
  brandId: string,
): Promise<Option[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("studio_items")
    .select("id, title, due_on")
    .eq("brand_id", brandId)
    .neq("stage", "cancelled")
    .order("due_on", { ascending: false })
    .limit(200);
  return error
    ? null
    : ((data ?? []) as { id: string; title: string; due_on: string }[]).map(
        (item) => ({
          id: item.id,
          label: `${item.title}, due ${formatDate(item.due_on)}`,
        }),
      );
}

/** Brands an account can be entered on: those this person opens and that have not left. */
export async function loadBrands(): Promise<Option[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    .select("id, name")
    .neq("status", "churned")
    .order("name", { ascending: true })
    .limit(1000);
  return error
    ? null
    : ((data ?? []) as { id: string; name: string }[]).map((b) => ({
        id: b.id,
        label: b.name,
      }));
}

/** May this person enter an account on this brand, and set its caps and targets? */
export async function loadBrandRights(
  brandId: string,
): Promise<{ writes: boolean; limits: boolean }> {
  await requireMe();
  const supabase = await createClient();
  const [writes, limits] = await Promise.all([
    supabase.rpc("can_edit_brand_work", {
      p_brand_id: brandId,
      p_department_code: "performance_ads",
    }),
    supabase.rpc("can_set_ad_limits", { p_brand_id: brandId }),
  ]);
  return {
    writes: !writes.error && writes.data === true,
    limits: !limits.error && limits.data === true,
  };
}
