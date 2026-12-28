import { adsAccess, type Platform } from "@/app/(app)/agency/ads/_lib/model";
import { contentAccess } from "@/app/(app)/agency/content/_lib/model";
import { loadSites } from "@/app/(app)/agency/seo/_lib/data";
import { seoAccess } from "@/app/(app)/agency/seo/_lib/model";
import type { ChipLink, LinkKind } from "@/components/data/LinkChips";
import type { Me } from "@/lib/auth/me";
import { enumLabel, type EnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { addDays, istToday } from "../../../updates/_lib/dates";
import { safeHref } from "../../_lib/brand";
import type { BrandRecord } from "../../_lib/brand-data";
import { loadLinks } from "../../_lib/brand-data";

/** The channel cards of a brand (prototype P:767) and its own row beside the competitors (P:768). */

export interface Channel {
  name: string;
  /** The word in the chip: how the panel is connected to it. */
  state: string;
  tone: "ok" | "attention" | "critical" | "neutral";
  /** Of the last 28 days; null: none, and `text` says why (G-10). */
  value: number | null;
  /** What the number is, or why there is none. */
  text: string;
  /** Against the 28 days before, in whole percent; null: nothing to compare with. */
  change: number | null;
  href: string | null;
}

/** Days with a number that the 28 days before need, as the SEO page has it. */
const ENOUGH = 0.75;
const DAYS = 28;

export interface ReachDay {
  date: string;
  reach: number | null;
}

/** The sum of the 28 days to the last one read, and of the 28 before them. */
export function reachOf(days: readonly ReachDay[]): {
  to: string;
  now: number;
  before: number | null;
} | null {
  const read = days.filter((day) => day.reach !== null);
  if (read.length === 0) return null;
  const to = read.reduce((last, d) => (d.date > last ? d.date : last), "");
  const from = addDays(to, 1 - DAYS);
  const start = addDays(from, -DAYS);
  const now = read.filter((d) => d.date >= from);
  const before = read.filter((d) => d.date >= start && d.date < from);
  const sum = (some: readonly ReachDay[]) =>
    some.reduce((total, d) => total + Number(d.reach), 0);
  return {
    to,
    now: sum(now),
    before: before.length >= ENOUGH * now.length ? sum(before) : null,
  };
}

/** Whole percent; null when there is nothing to compare with. */
export function changePct(now: number, before: number | null): number | null {
  return before ? Math.round(((now - before) * 100) / before) : null;
}

interface SocialAccount {
  platform: EnumValue<"social_platform">;
  connection_status: EnumValue<"connection_status"> | null;
  days: ReachDay[];
}

const SOCIAL: readonly {
  platform: SocialAccount["platform"];
  name: string;
  links: readonly LinkKind[];
}[] = [
  { platform: "instagram", name: "Instagram", links: ["instagram"] },
  {
    platform: "facebook",
    name: "Facebook",
    links: ["facebook", "meta_business_suite"],
  },
  { platform: "linkedin", name: "LinkedIn", links: ["linkedin"] },
  { platform: "youtube", name: "YouTube", links: ["youtube_studio"] },
];

/** null: the reader does not read posts and accounts; "error": could not be loaded. */
export function socialChannel(
  channel: (typeof SOCIAL)[number],
  accounts: readonly SocialAccount[] | "error" | null,
  href: string | null,
): Channel {
  const none = { value: null, change: null, href, tone: "neutral" as const };
  if (accounts === null)
    return {
      ...none,
      name: channel.name,
      state: "Not shown to you",
      text: "Your role does not read the brand's social accounts.",
    };
  if (accounts === "error")
    return {
      ...none,
      name: channel.name,
      state: "Not loaded",
      text: "Its numbers could not be loaded. Try again in a moment.",
    };
  const mine = accounts.filter((a) => a.platform === channel.platform);
  if (mine.length === 0)
    return {
      ...none,
      name: channel.name,
      state: "Not used",
      text: "No account is entered for this brand.",
    };
  const read = mine.map((account) => reachOf(account.days));
  const known = read.filter((one) => one !== null);
  const connected = mine.every((a) => a.connection_status === "connected");
  const status = mine.find((a) => a.connection_status !== "connected");
  const word = connected
    ? "Connected"
    : status?.connection_status
      ? enumLabel("connection_status", status.connection_status)
      : "Not connected";
  if (known.length === 0)
    return {
      ...none,
      name: channel.name,
      state: word,
      tone: connected ? "ok" : "attention",
      text: "No numbers read yet.",
    };
  const now = known.reduce((sum, one) => sum + one.now, 0);
  const before = known.some((one) => one.before === null)
    ? null
    : known.reduce((sum, one) => sum + (one.before ?? 0), 0);
  const to = known.map((one) => one.to).sort()[0];
  const left = mine.length - known.length;
  return {
    name: channel.name,
    state: word,
    tone: connected ? "ok" : "attention",
    value: now,
    text: `reach of each day added up, 28 days to ${formatDate(to)}${left > 0 ? `; ${left === 1 ? "1 account" : `${left} accounts`} not read yet` : ""}`,
    change: changePct(now, before),
    href,
  };
}

export async function loadChannels(
  me: Me,
  brand: Pick<BrandRecord, "id">,
): Promise<Channel[]> {
  const supabase = await createClient();
  const [accounts, sites, links] = await Promise.all([
    !contentAccess(me.role)
      ? null
      : supabase
          .from("social_accounts")
          .select(
            "platform, connection_status, days:social_metrics_daily(date, reach)",
          )
          .eq("brand_id", brand.id)
          .gte("days.date", addDays(istToday(), -2 * DAYS - 7))
          .limit(50),
    seoAccess(me.role) ? loadSites({ brand: brand.id }) : ("hidden" as const),
    loadLinks(me, brand.id),
  ]);
  const hrefOf = (kinds: readonly LinkKind[]) => {
    const link = kinds
      .map((kind) => (links ?? []).find((one: ChipLink) => one.kind === kind))
      .find(Boolean);
    return safeHref(link?.url);
  };
  const social =
    accounts === null
      ? null
      : accounts.error
        ? ("error" as const)
        : ((accounts.data ?? []) as unknown as SocialAccount[]);
  const [instagram, facebook, linkedin, youtube] = SOCIAL.map((channel) =>
    socialChannel(channel, social, hrefOf(channel.links)),
  );
  return [
    instagram,
    facebook,
    {
      name: "WhatsApp",
      state: "Not counted",
      tone: "neutral",
      value: null,
      text: "The panel does not count WhatsApp conversations.",
      change: null,
      href: null,
    },
    linkedin,
    youtube,
    googleChannel(sites, hrefOf(["search_console", "google_analytics"])),
  ];
}

/** Clicks from Google search, as on the SEO page. */
export function googleChannel(
  sites: Awaited<ReturnType<typeof loadSites>> | "hidden",
  href: string | null,
): Channel {
  const none = {
    name: "Google",
    tone: "neutral" as const,
    value: null,
    change: null,
    href,
  };
  if (sites === "hidden")
    return {
      ...none,
      state: "Not shown to you",
      text: "Your role does not read the brand's SEO numbers.",
    };
  if (sites === null)
    return {
      ...none,
      state: "Not loaded",
      text: "Its numbers could not be loaded. Try again in a moment.",
    };
  if (sites.length === 0)
    return {
      ...none,
      state: "Not used",
      text: "No website is entered for this brand.",
    };
  const read = sites.flatMap((site) =>
    site.numbers && site.numbers.clicks !== null
      ? [{ ...site.numbers, clicks: site.numbers.clicks }]
      : [],
  );
  if (read.length === 0)
    return {
      ...none,
      state: "Not read yet",
      tone: "attention",
      text: "No clicks from Search Console read yet.",
    };
  const now = read.reduce((sum, n) => sum + Number(n.clicks), 0);
  const before = read.some((n) => n.clicks_before === null)
    ? null
    : read.reduce((sum, n) => sum + Number(n.clicks_before), 0);
  const left = sites.length - read.length;
  const to = read.map((n) => n.search_to ?? "").sort()[0];
  return {
    ...none,
    state: "Connected",
    tone: "ok",
    value: now,
    text: `clicks from search, 28 days${to ? ` to ${formatDate(to)}` : ""}${left > 0 ? `; ${left === 1 ? "1 website" : `${left} websites`} not read yet` : ""}`,
    change: changePct(now, before),
  };
}

// ------------------------------------------------------------------ own row

/** What the brand itself runs, in the words of the competitor table. null: not known or not shown. */
export interface OwnRow {
  meta: number | null;
  google: number | null;
  formats: string[] | null;
  channels: string[] | null;
  /** Published posts of the last 28 days, for each week, with one decimal. */
  posts: number | null;
}

/** As the platforms name an ad that can run: Meta "active", Google "enabled". */
const RUNNING = ["active", "enabled"];
const AD_LIMIT = 1000;

export async function loadOwnRow(
  me: Me,
  brand: Pick<BrandRecord, "id">,
): Promise<OwnRow> {
  const supabase = await createClient();
  const ads = adsAccess(me.role);
  const content = contentAccess(me.role);
  const since = `${addDays(istToday(), -DAYS)}T00:00:00+05:30`;
  const [accounts, creatives, social, posts] = await Promise.all([
    ads
      ? supabase
          .from("ad_accounts")
          .select("platform, last_synced_at")
          .eq("brand_id", brand.id)
          .is("archived_at", null)
      : null,
    ads
      ? supabase
          .from("ad_creatives")
          .select("format, account:ad_accounts!inner(platform, brand_id)")
          .eq("account.brand_id", brand.id)
          .is("account.archived_at", null)
          .in("status", RUNNING)
          .limit(AD_LIMIT)
      : null,
    content
      ? supabase
          .from("social_accounts")
          .select("platform")
          .eq("brand_id", brand.id)
      : null,
    content
      ? supabase
          .from("content_items")
          .select("id", { count: "exact", head: true })
          .eq("brand_id", brand.id)
          .gte("published_at", since)
      : null,
  ]);
  const running = (creatives?.data ?? []) as unknown as {
    format: EnumValue<"creative_format"> | null;
    account: { platform: Platform };
  }[];
  const read =
    accounts && !accounts.error && creatives && !creatives.error
      ? (accounts.data as {
          platform: Platform;
          last_synced_at: string | null;
        }[])
      : null;
  /** Only when every account of the platform was read, and there is one. */
  const count = (platform: Platform) => {
    const mine = (read ?? []).filter((a) => a.platform === platform);
    return mine.length === 0 ||
      mine.some((a) => a.last_synced_at === null) ||
      running.length >= AD_LIMIT
      ? null
      : running.filter((ad) => ad.account.platform === platform).length;
  };
  const formats = [
    ...new Set(
      running.flatMap((ad) =>
        ad.format ? [enumLabel("creative_format", ad.format)] : [],
      ),
    ),
  ].sort();
  const used = [
    ...new Set(
      ((social?.data ?? []) as { platform: SocialAccount["platform"] }[]).map(
        (a) => enumLabel("social_platform", a.platform),
      ),
    ),
  ].sort();
  return {
    meta: count("meta"),
    google: count("google"),
    formats: formats.length > 0 ? formats : null,
    channels: used.length > 0 ? used : null,
    // No account and no post: the panel does not follow this brand's posts, and 0 would say it posts nothing.
    posts:
      posts &&
      !posts.error &&
      posts.count !== null &&
      (posts.count > 0 || used.length > 0)
        ? Math.round((posts.count * 10) / (DAYS / 7)) / 10
        : null,
  };
}
