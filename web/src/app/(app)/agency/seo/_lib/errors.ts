import type { DbError } from "@/app/(app)/tasks/_lib/errors";

/**
 * Plain words for a refused SEO write (docs/09 §6). Only the database's own
 * fixed messages become text; anything else gets a general sentence (G-06).
 */
const KNOWN: readonly [RegExp, string][] = [
  [/adds and changes a site/, "The Team Lead adds and changes a website."],
  [
    /sets the target, the priority and whether/,
    "The Team Lead sets the target, the priority and whether a keyword is tracked.",
  ],
  [
    /sets the severity, the priority/,
    "The Team Lead sets the severity, the priority, the month, the owner and the due date.",
  ],
  [
    /Search Console fills it/,
    "Search Console fills the position for this website.",
  ],
  [/owner is a person who works here/, "Choose an owner who still works here."],
  [/today or earlier/, "The found and fixed days are today or earlier."],
  [/fixed_after_found/, "It cannot be fixed before it was found."],
  [/gsc_property_own/, "This property belongs to another website."],
  [/seo_sites_brand_id_domain_key/, "This brand has this website already."],
  [
    /seo_sites_domain_idx/,
    "This website has its Google properties on another brand. They are taken off there first. If you do not see that brand, ask the Digital Marketing Head.",
  ],
  [
    /seo_sites_domain_not_shared/,
    "Many websites share this ending. Enter the client's own website.",
  ],
  [
    /seo_sites_(gsc_property|ga4_property_id)_idx/,
    "This property is on another website in the panel already.",
  ],
  [/seo_keywords_site_id_keyword/, "This keyword is in the list already."],
];

export function seoErrorMessage(error: DbError | null, what: string): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) if (pattern.test(text)) return words;
  if (error?.code === "42501")
    return `You cannot make this change to this ${what}.`;
  if (error?.code === "23505") return `This ${what} is in the panel already.`;
  if (["23514", "22023", "23502", "23503"].includes(error?.code ?? ""))
    return "Some details are missing or not valid. Check the form and try again.";
  return `The ${what} could not be saved. Try again in a moment.`;
}
