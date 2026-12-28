import type { AppRole } from "@/lib/enums";
import { SAVED_BEFORE_RULE } from "@/lib/once";

/**
 * Rules of the brand pages with no reads in them (docs/02 F7, docs/09 §3).
 * What a person may see or change is decided by the database (G-04); the role
 * checks here only decide which forms are offered.
 */

export type BrandKind = "client" | "internal";

/** An internal brand is Kiganto's own: tracked like a client, never billed. Q-14: the company's own branches. */
export function isInternal(kind: string): boolean {
  return kind === "internal";
}

export interface BrandTab {
  id: string;
  label: string;
}

/** The five tabs of a brand (prototype P:743). */
const GROUPS = [
  { id: "overview", label: "Overview" },
  { id: "scope", label: "Services and scope" },
  { id: "competitors", label: "Competitors and channels" },
  { id: "budget", label: "Budget plan" },
  { id: "history", label: "History" },
] as const;
type Group = (typeof GROUPS)[number]["id"];

/**
 * What stands under a tab. The id is the `?tab=` of the address: alerts,
 * messages, bookmarks and other pages use these, so an id is never taken away.
 * `department`: the part is for brands that buy a service of that team (S-13);
 * `clientOnly` parts never show for an internal brand.
 */
const PARTS: readonly (BrandTab & {
  group: Group;
  department?: string;
  clientOnly?: boolean;
})[] = [
  { id: "overview", label: "Overview", group: "overview" },
  { id: "scope", label: "Scope and this month", group: "scope" },
  { id: "work", label: "Work", group: "scope" },
  {
    id: "content",
    label: "Content",
    group: "scope",
    department: "social_media",
  },
  { id: "ads", label: "Ads", group: "scope", department: "performance_ads" },
  { id: "seo", label: "SEO", group: "scope", department: "seo" },
  {
    id: "influencers",
    label: "Influencers",
    group: "scope",
    department: "influencer",
  },
  { id: "studio", label: "Studio", group: "scope", department: "studio" },
  { id: "billing", label: "Billing", group: "scope", clientOnly: true },
  {
    id: "competitors",
    label: "Competitors and channels",
    group: "competitors",
  },
  { id: "budget", label: "Budget plan", group: "budget" },
  { id: "history", label: "History", group: "history" },
  { id: "reports", label: "Reports", group: "history", clientOnly: true },
];

/** The five tabs. Each one opens its first part, which everybody who opens the brand has. */
export function brandTabs(): BrandTab[] {
  return GROUPS.map(({ id, label }) => ({ id, label }));
}

const offered = (kind: string, hidden: readonly string[]) =>
  PARTS.filter(
    (part) =>
      !(part.clientOnly && isInternal(kind)) && !hidden.includes(part.id),
  );

/** The tab a part stands under. */
export function groupOf(part: string): string {
  return PARTS.find((one) => one.id === part)?.group ?? "overview";
}

/**
 * The parts beside the one on screen; none when it stands alone. `hidden`:
 * parts this person does not get, by role. `others` are the parts of teams
 * this brand buys nothing from (`departments`: the ones it does buy from; null
 * when that is not known, then nothing is set apart).
 */
export function brandParts(
  kind: string,
  current: string,
  hidden: readonly string[] = [],
  departments: readonly string[] | null = null,
): { parts: BrandTab[]; others: BrandTab[] } {
  const group = groupOf(current);
  const all = offered(kind, hidden).filter((part) => part.group === group);
  if (all.length < 2) return { parts: [], others: [] };
  const apart = (part: (typeof PARTS)[number]) =>
    departments !== null &&
    departments.length > 0 &&
    part.department !== undefined &&
    part.id !== current &&
    !departments.includes(part.department);
  const plain = ({ id, label }: BrandTab) => ({ id, label });
  return {
    parts: all.filter((part) => !apart(part)).map(plain),
    others: all.filter(apart).map(plain),
  };
}

/**
 * The part to show. A link to a line of the SOW opens Services and scope, one
 * with work dates and no tab Work (P1-T26), and the old "Files and links" is
 * Quick access on Overview now. An unknown part, or one this person or brand
 * does not have, opens Overview.
 */
export function pickTab(
  kind: string,
  tab: string | undefined,
  link: { workDates?: boolean; line?: boolean } = {},
  hidden: readonly string[] = [],
): string {
  // Lines of the SOW stood on Overview before.
  if (link.line && (tab ?? "overview") === "overview") return "scope";
  const wanted = tab ?? (link.workDates ? "work" : "overview");
  return offered(kind, hidden).some((part) => part.id === wanted)
    ? wanted
    : "overview";
}

/** Older than 8 days, or never made: "not reviewed" (docs/02 F7). */
export const HEALTH_STALE_DAYS = 8;

export function isHealthStale(
  updatedAt: string | null,
  now: Date = new Date(),
): boolean {
  if (!updatedAt) return true;
  return (
    now.getTime() - new Date(updatedAt).getTime() >
    HEALTH_STALE_DAYS * 86_400_000
  );
}

/** A stored address as a link target: https (or http for an old website) only, never javascript: or data:. */
export function safeHref(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** The same rule as the database's brand_links_https_only: https, a host, no user name or password, no spaces. */
export function isHttpsAddress(value: string): boolean {
  return /^https:\/\/[^/?#@\s\\]+([/?#]\S*)?$/i.test(value);
}

/**
 * Roles that assign people to brands in their own area (docs/04 §3 note 4).
 * For them the page asks the database person by person what to offer
 * (loadTeamChoices), instead of offering everybody and refusing some.
 */
const AREA_ROLES: readonly AppRole[] = [
  "operations_head",
  "digital_marketing_head",
  "team_lead",
];

export function assignsInArea(role: AppRole): boolean {
  return AREA_ROLES.includes(role);
}

/** Who adds a brand and sets its Account Manager (docs/04 §3; brands_insert and guard_account_manager decide). */
export function setsAccountManager(role: AppRole): boolean {
  return ["founder", "business_head", "sales_head"].includes(role);
}

/** Plain words for a refused brand write. Only the database's own fixed messages are matched (G-06). */
const KNOWN: readonly [RegExp, string][] = [
  SAVED_BEFORE_RULE,
  [
    /There is already a brand with this name/,
    "There is already a brand with this name. Open it from the list, or give this one a name that tells them apart.",
  ],
  [/Give the brand a name/, "Enter the brand's name."],
  [
    /The Account Manager has left|names only an Account Manager/,
    "This person cannot be the Account Manager. Choose someone from the list.",
  ],
  [
    /Choose who becomes the day-to-day contact/,
    "Choose who becomes the day-to-day contact. If the list is not shown, reload the page.",
  ],
  [
    /This is the only contact/,
    "This is the only contact now. Reload the page, then confirm that the brand will have none.",
  ],
  [
    /Choose another day-to-day contact first/,
    "The brand needs a day-to-day contact. Tick that box on another contact first.",
  ],
  [
    /agreement to WhatsApp messages was for the old number/,
    'The agreement to WhatsApp messages was for the old number. Untick "Agreed to WhatsApp messages" and save. Tick it again once they agree for the new number.',
  ],
  [
    /said STOP on WhatsApp after that consent/,
    "This number said STOP on WhatsApp after that agreement. Ask them again before you tick it.",
  ],
  [
    /This is archived/,
    "This has been archived. Reload the page; it can be brought back from History.",
  ],
  [
    /A last day that has passed/,
    "A last day that has passed can only be moved to another day before today. If they are back on the brand, add them again.",
  ],
  [
    /No live contract line of your unit or department/,
    "No live contract line of your unit or department on this brand yet. Ask the Business Head to add this person, or add the contract first.",
  ],
  [
    /brand_health_reason|brands_health_reason_given|Say why the brand/,
    "Say why the brand is amber or red.",
  ],
  [
    /A new colour needs a new reason/,
    "Say why the brand has this colour now. The reason for the old colour does not count.",
  ],
  [
    /brand_members_ends_after_start/,
    "The end date is before the day they started.",
  ],
  [
    /brand_links_https_only/,
    "Use a full https address with no user name or password in it.",
  ],
  [
    /brand_members_brand_id_person_id_department_id/,
    "This person is already on the brand for their department.",
  ],
];

export function brandErrorMessage(
  error: { code?: string | null; message?: string | null } | null,
): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) if (pattern.test(text)) return words;
  if (error?.code === "42501")
    return "You cannot make this change on this brand.";
  if (["23514", "22023", "23502"].includes(error?.code ?? ""))
    return "Some details are missing or not valid. Check the form and try again.";
  return "This could not be saved. Try again in a moment.";
}

/** How this month's SOW lines of a brand stand (P2-T04, public.brands_delivery). */
export interface BrandDelivery {
  behind: number;
  open: number;
  done: number;
  not_counted: number;
}

/**
 * The words of a brand's delivery on /brands (P4-T10). "none": no line this
 * month; null: it could not be loaded; "hidden": Sales Ops do not see the SOW
 * (docs/04 §3). Nothing to say is null.
 */
export function deliveryText(
  delivery: BrandDelivery | "none" | "hidden" | null,
  kind: string,
): { text: string; behind: boolean } | null {
  if (delivery === "hidden") return null;
  if (delivery === null)
    return { text: "This month's delivery could not be loaded", behind: false };
  if (delivery === "none")
    return isInternal(kind)
      ? null
      : { text: "No deliverables this month", behind: false };
  const { behind, open, done, not_counted } = delivery;
  const parts = [
    `${done} of ${behind + open + done + not_counted} done`,
    behind > 0 ? `${behind} behind` : "",
    not_counted > 0 ? `${not_counted} not counted yet` : "",
  ].filter(Boolean);
  return { text: `This month: ${parts.join(", ")}`, behind: behind > 0 };
}
