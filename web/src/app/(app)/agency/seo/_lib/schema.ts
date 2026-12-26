import { z } from "zod";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { ENUM_VALUES } from "@/lib/enums";
import { WEB_LINK } from "./model";

/** What each SEO form sends. An empty field is null: missing stays missing (G-10). The database holds the same rules. */
const blank = (value: string) => (value.trim() === "" ? null : value.trim());
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const id = z.string().regex(UUID, "Reload the page and try again.");
const day = z
  .string()
  .default("")
  .transform(blank)
  .refine((v) => v === null || DAY.test(v), "Pick a date.");
const owner_id = z
  .string()
  .default("")
  .transform(blank)
  .refine((v) => v === null || UUID.test(v), "Choose from the list.");
const ticked = z
  .literal("on")
  .optional()
  .transform((v) => v === "on");

// ---------------------------------------------------------------- sites

/** "https://www.Example.com/en" is the website example.com. */
export const websiteOf = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\.|[/?#].*$/g, "");
const WEBSITE = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,}$/;

/** As Search Console names a property: the host in small letters, an address with its closing slash. */
export function propertyOf(value: string): string {
  const [, host, path] =
    /^((?:https?:\/\/)?[^/]*)(.*)$/i.exec(value.trim()) ?? [];
  const start = (host ?? "").toLowerCase();
  return start + (path || (start.startsWith("http") ? "/" : ""));
}
const PROPERTY =
  /^(?:sc-domain:([a-z0-9.-]+)|https?:\/\/([a-z0-9.-]+)(?::[0-9]{1,5})?\/(?:[^?#\s]*\/)?)$/;
const hostOf = (property: string) => {
  const match = PROPERTY.exec(property);
  return match ? (match[1] ?? match[2] ?? null) : null;
};

const site = {
  domain: z
    .string()
    .transform(websiteOf)
    .refine(
      (v) => WEBSITE.test(v) && v.length <= 253,
      "Enter the website, such as example.com.",
    ),
  gsc_property: z
    .string()
    .default("")
    .transform((v) => (v.trim() === "" ? null : propertyOf(v)))
    .refine(
      (v) => v === null || hostOf(v) !== null,
      "Copy it from Search Console: sc-domain:example.com, or a full address that ends with /.",
    ),
  ga4_property_id: z
    .string()
    .default("")
    .transform((v) => blank(v.trim().replace(/^properties\//, "")))
    .refine(
      (v) => v === null || /^[1-9]\d{3,14}$/.test(v),
      "Enter the property ID: a number such as 123456789, not the G- measurement ID.",
    ),
  owner_id,
};
/** The property is that of this website, or of a part of it (www.example.com). */
const own = (v: { domain: string; gsc_property: string | null }) => {
  const host = v.gsc_property === null ? null : hostOf(v.gsc_property);
  return host === null || `.${host}`.endsWith(`.${v.domain}`);
};
const OWN = {
  path: ["gsc_property"],
  message: "This property belongs to another website.",
};
export const newSiteSchema = z
  .object({ brand_id: z.string().regex(UUID, "Choose a brand."), ...site })
  .refine(own, OWN);
export const siteSchema = z.object({ id, ...site }).refine(own, OWN);

// ---------------------------------------------------------------- keywords

/** Search Console keeps searches in small letters with single spaces. */
export const keywordOf = (value: string): string =>
  value.trim().replace(/\s+/g, " ").toLowerCase();

const keyword = {
  keyword: z
    .string()
    .transform(keywordOf)
    .refine((v) => v !== "", "Enter the keyword.")
    .refine((v) => v.length <= 120, "At most 120 characters."),
  url: z
    .string()
    .max(2000, "At most 2,000 characters.")
    .default("")
    .transform(blank)
    .refine(
      (v) => v === null || WEB_LINK.test(v),
      "Add a full link, starting with https://, with no password in it.",
    ),
  target_position: z
    .string()
    .default("10")
    .refine(
      (v) => /^([1-9]\d?|100)$/.test(v.trim()),
      "Enter a whole number from 1 to 100. 1 is the top.",
    )
    .transform(Number),
  priority: ticked,
};
export const newKeywordSchema = z.object({ site_id: id, ...keyword });
export const keywordSchema = z.object({
  id,
  ...keyword,
  active: z
    .enum(["yes", "no"])
    .default("yes")
    .transform((v) => v === "yes"),
  current_position: z
    .string()
    .default("")
    .refine(
      (v) => v.trim() === "" || /^[1-9]\d{0,2}(\.\d{1,2})?$/.test(v.trim()),
      "Enter a position from 1, such as 4 or 4.5.",
    )
    .transform((v) => (v.trim() === "" ? null : Number(v))),
});

// ---------------------------------------------------------------- issues

const issue = {
  title: z
    .string()
    .trim()
    .min(1, "Say what is wrong.")
    .max(200, "At most 200 characters."),
  severity: z.enum(ENUM_VALUES.severity, "Choose one.").default("medium"),
  priority: ticked,
  /** A month field sends 2026-12; the database keeps its first day. */
  agreed_for_month: z
    .string()
    .default("")
    .refine(
      (v) => v.trim() === "" || /^\d{4}-(0[1-9]|1[0-2])$/.test(v.trim()),
      "Pick a month, such as 2026-12.",
    )
    .transform((v) => (v.trim() === "" ? null : `${v.trim()}-01`)),
  owner_id,
  due_on: day,
  found_on: day,
};
export const newIssueSchema = z.object({ site_id: id, ...issue });
export const issueSchema = z.object({
  id,
  ...issue,
  status: z.enum(ENUM_VALUES.seo_issue_status, "Choose a status."),
  fixed_on: day,
});
