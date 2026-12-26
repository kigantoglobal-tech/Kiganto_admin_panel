import { toRupeesString } from "@/lib/format";
import { RATE_FORMATS, rateCard } from "./model";

/**
 * The stored row as the text its form is filled from. The page fills the form
 * with it and the action compares with it (save.ts), so both read a stored
 * value the same way.
 */
export type Start = Record<string, string>;

const text = (value: string | number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);
const rupees = (paise: number | null | undefined) =>
  paise === null || paise === undefined ? "" : toRupeesString(paise);

type Nullable<T> = { [K in keyof T]: T[K] | null };

export function profileStart(
  row: {
    name: string;
    handle: string;
    platform: string;
    sector_id: string;
    categories: string[] | null;
    rate_card: unknown;
  } & Nullable<{
    profile_url: string;
    city: string;
    followers: number;
    avg_views: number;
    engagement_rate: number;
  }>,
): Start {
  const card = rateCard(row.rate_card);
  return {
    name: row.name,
    handle: row.handle,
    platform: row.platform,
    profile_url: text(row.profile_url),
    sector_id: row.sector_id,
    categories: (row.categories ?? []).join(", "),
    city: text(row.city),
    followers: text(row.followers),
    avg_views: text(row.avg_views),
    engagement_rate: text(row.engagement_rate),
    ...Object.fromEntries(
      RATE_FORMATS.map((f) => [`rate_${f.id}`, rupees(card[f.id])]),
    ),
  };
}

export const contactStart = (
  row: Nullable<{
    contact_email: string;
    contact_phone: string;
    manager_name: string;
  }>,
): Start => ({
  contact_email: text(row.contact_email),
  contact_phone: text(row.contact_phone),
  manager_name: text(row.manager_name),
});

export const assessStart = (
  row: Nullable<{ internal_score: number; status: string }>,
): Start => ({
  internal_score: text(row.internal_score),
  status: row.status ?? "active",
});

export const outreachStart = (
  row: Nullable<{ responded: boolean; follow_up_on: string; outcome: string }>,
): Start => ({
  responded: row.responded ? "on" : "",
  follow_up_on: text(row.follow_up_on),
  outcome: text(row.outcome),
});

export const campaignStart = (
  row: { name: string } & Nullable<{
    objective: string;
    budget: number;
    start_on: string;
    end_on: string;
    owner_id: string;
    status: string;
  }>,
): Start => ({
  name: row.name,
  objective: text(row.objective),
  budget: rupees(row.budget),
  start_on: text(row.start_on),
  end_on: text(row.end_on),
  owner_id: text(row.owner_id),
  status: row.status ?? "planning",
});

export const planStart = (
  row: Nullable<{ deliverables: string; due_on: string; received_on: string }>,
): Start => ({
  deliverables: text(row.deliverables),
  due_on: text(row.due_on),
  received_on: text(row.received_on),
});

export const feeStart = (row: { fee: number | null }): Start => ({
  fee: rupees(row.fee),
});

export const resultsStart = (
  row: Nullable<{
    live_url: string;
    reach: number;
    engagements: number;
    clicks: number;
    leads: number;
  }>,
): Start => ({
  live_url: text(row.live_url),
  reach: text(row.reach),
  engagements: text(row.engagements),
  clicks: text(row.clicks),
  leads: text(row.leads),
});

export const rightsStart = (
  row: Nullable<{ usage_rights_until: string; rights_doc_url: string }>,
): Start => ({
  usage_rights_until: text(row.usage_rights_until),
  rights_doc_url: text(row.rights_doc_url),
});

/** The disclosure check, and the post it is about. */
export const checkStart = (
  row: Nullable<{ disclosure_ok: boolean; live_url: string }>,
): Start => ({
  disclosure:
    row.disclosure_ok === null ? "" : row.disclosure_ok ? "yes" : "no",
  live_url: text(row.live_url),
});
