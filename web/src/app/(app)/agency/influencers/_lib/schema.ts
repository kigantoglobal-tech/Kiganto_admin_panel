import { z } from "zod";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { ENUM_VALUES } from "@/lib/enums";
import { parseRupees } from "@/lib/format";
import {
  CAMPAIGN_STATUSES,
  holdsContact,
  HTTPS_LINK,
  RATE_FORMATS,
} from "./model";

/** What each influencer form sends. An empty field is null: missing stays missing (G-10). */
const blank = (value: string) => (value.trim() === "" ? null : value.trim());
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const id = z.string().regex(UUID, "Reload the page and try again.");
const optionalDay = z
  .string()
  .default("")
  .transform(blank)
  .refine((v) => v === null || DAY.test(v), "Pick a date.");
const text = (max: number) =>
  z
    .string()
    .max(max, `At most ${max.toLocaleString("en-IN")} characters.`)
    .default("")
    .transform(blank);
/** Text more people read than may read contact details (docs/04 §6). */
const NO_CONTACT =
  "Leave out email addresses and phone numbers. They go in the contact details.";
const openText = (max: number) =>
  text(max).refine((v) => v === null || !holdsContact(v), NO_CONTACT);
const required = (words: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, words)
    .max(max, `At most ${max.toLocaleString("en-IN")} characters.`)
    .refine((v) => !holdsContact(v), NO_CONTACT);
const link = text(2000).refine(
  (v) => v === null || HTTPS_LINK.test(v),
  "Add a full link, starting with https://, with no password in it.",
);
const rupees = z
  .string()
  .default("")
  .transform((value, ctx) => {
    if (value.trim() === "") return null;
    const paise = parseRupees(value);
    if (paise === null || paise < 0) {
      ctx.addIssue({
        code: "custom",
        message: "Enter an amount in rupees, such as 1,25,000.",
      });
      return z.NEVER;
    }
    return paise;
  });
const count = z
  .string()
  .default("")
  .transform((value, ctx) => {
    const plain = value.replace(/[,\s]/g, "");
    if (plain === "") return null;
    const n = Number(plain);
    if (!/^\d+$/.test(plain) || !Number.isSafeInteger(n)) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a whole number, such as 45,000.",
      });
      return z.NEVER;
    }
    return n;
  });
const decimal = (min: number, max: number, places: number, words: string) =>
  z
    .string()
    .default("")
    .transform((value, ctx) => {
      if (value.trim() === "") return null;
      const n = Number(value.trim());
      if (
        !new RegExp(`^\\d+(\\.\\d{1,${places}})?$`).test(value.trim()) ||
        n < min ||
        n > max
      ) {
        ctx.addIssue({ code: "custom", message: words });
        return z.NEVER;
      }
      return n;
    });

// ---------------------------------------------------------------- creators

const profile = {
  name: required("Enter the creator's name.", 120),
  handle: required("Enter the handle.", 80).refine(
    (v) => /^@*[^@/\s]+$/.test(v),
    "Enter the handle only, such as @name, not a link or an email address.",
  ),
  platform: z.enum(ENUM_VALUES.social_platform, "Choose a platform."),
  profile_url: link,
  sector_id: z.string().regex(UUID, "Choose a sector."),
  categories: openText(300).transform((v) => {
    const tags = [
      ...new Set(
        (v ?? "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ];
    return tags.length > 0 ? tags : null;
  }),
  city: openText(80),
  followers: count,
  avg_views: count,
  engagement_rate: decimal(0, 100, 2, "Enter a percent from 0 to 100."),
  rate_reel: rupees,
  rate_story: rupees,
  rate_post: rupees,
  rate_video: rupees,
};
const contact = {
  contact_email: text(200).refine(
    (v) => v === null || z.email().safeParse(v).success,
    "Enter a full email address, or leave it empty.",
  ),
  contact_phone: text(30).refine(
    (v) => v === null || /^\+?[0-9][0-9 ()-]{5,}$/.test(v),
    "Enter a phone number, or leave it empty.",
  ),
  manager_name: openText(120),
};

export type Rates = Record<
  `rate_${(typeof RATE_FORMATS)[number]["id"]}`,
  number | null
>;

/** The four rate fields as the stored card, over the keys the form does not show. */
export function rateCardOf(
  rates: Rates,
  stored: Record<string, number> = {},
): Record<string, number> | null {
  const card = { ...stored };
  for (const { id: format } of RATE_FORMATS) {
    const paise = rates[`rate_${format}`];
    if (paise === null) delete card[format];
    else card[format] = paise;
  }
  return Object.keys(card).length > 0 ? card : null;
}

export const newCreatorSchema = z.object({ ...profile, ...contact });
export const profileSchema = z.object({ id, ...profile });
export const contactSchema = z.object({ id, ...contact });
export const assessSchema = z.object({
  id,
  internal_score: decimal(1, 5, 1, "Enter a score from 1 to 5, such as 4.5."),
  status: z.enum(["active", "do_not_use"], "Choose one."),
});

// ---------------------------------------------------------------- outreach

export const logOutreachSchema = z.object({
  creator_id: id,
  // "", "brand:<id>" or "campaign:<id>"
  about: z
    .string()
    .default("")
    .refine(
      (v) =>
        v === "" ||
        (/^(brand|campaign):/.test(v) &&
          UUID.test(v.slice(v.indexOf(":") + 1))),
      "Choose from the list.",
    ),
  channel: z.enum(
    ENUM_VALUES.contact_channel,
    "Choose how you contacted them.",
  ),
  follow_up_on: optionalDay,
});
export const updateOutreachSchema = z.object({
  id,
  responded: z
    .literal("on")
    .optional()
    .transform((v) => v === "on"),
  follow_up_on: optionalDay,
  outcome: openText(500),
});

// ---------------------------------------------------------------- campaigns

const campaign = {
  name: required("Give the campaign a name.", 160),
  objective: openText(500),
  budget: rupees,
  start_on: optionalDay,
  end_on: optionalDay,
  owner_id: z
    .string()
    .default("")
    .transform(blank)
    .refine((v) => v === null || UUID.test(v), "Choose from the list."),
};
const ordered = (v: { start_on: string | null; end_on: string | null }) =>
  !v.start_on || !v.end_on || v.end_on >= v.start_on;
const ORDERED = {
  path: ["end_on"],
  message: "The end date is on or after the start date.",
};
export const newCampaignSchema = z
  .object({ brand_id: z.string().regex(UUID, "Choose a brand."), ...campaign })
  .refine(ordered, ORDERED);
export const campaignSchema = z
  .object({
    id,
    ...campaign,
    status: z.enum(
      CAMPAIGN_STATUSES.map((s) => s.id),
      "Choose a status.",
    ),
  })
  .refine(ordered, ORDERED);

// ---------------------------------------------------------------- a creator in a campaign

export const addCreatorSchema = z.object({
  campaign_id: id,
  creator_id: z.string().regex(UUID, "Choose a creator."),
});
export const moveSchema = z.object({
  id,
  from: z.enum(ENUM_VALUES.creator_status),
  to: z.enum(ENUM_VALUES.creator_status),
  // What the page said they post, so an approval is of what the person saw.
  deliverables: z.string().max(4000).default(""),
});
export const goLiveSchema = z.object({
  id,
  live_url: link.refine((v) => v !== null, "Add the link to the live post."),
});
export const planSchema = z.object({
  id,
  deliverables: openText(1000),
  due_on: optionalDay,
  received_on: optionalDay,
});
export const feeSchema = z.object({ id, fee: rupees });
export const disclosureSchema = z.object({
  id,
  disclosure: z
    .enum(["", "yes", "no"], "Choose one.")
    .transform((v) => (v === "" ? null : v === "yes")),
  // The post the page showed, so the check is of what the person saw.
  seen: z.string().min(1).max(2000),
});
export const resultsSchema = z.object({
  id,
  live_url: link.refine((v) => v !== null, "Add the link to the live post."),
  reach: count,
  engagements: count,
  clicks: count,
  leads: count,
});
export const rightsSchema = z.object({
  id,
  usage_rights_until: optionalDay,
  rights_doc_url: link,
});
