import type { ReactNode } from "react";
import { GOOGLE_ADS, META } from "@/components/data/platform-drawings";
import type { NavLink } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { BranchMark } from "./BranchMark";
import { NAV_ICONS } from "./nav-icons";

/**
 * The colour of each menu entry, by its id. The first block is the
 * prototype's (P:395-416); the pages it does not have take free hues. The
 * four branches have theirs in globals.css (BranchMark.tsx). Two are lighter
 * by night, where the prototype's blue is too dark for an icon.
 */
export const NAV_COLOURS: Readonly<Record<string, string>> = {
  home: "[--c:#2f5bff] dark:[--c:#6d8bff]",
  inbox: "[--c:#f5a524]",
  tasks: "[--c:#4ea7fc]",
  updates: "[--c:#2dd4bf]",
  calendar: "[--c:#f2994a]",
  brands: "[--c:#e3b341]",
  sales: "[--c:#27a644]",
  content: "[--c:#e1306c]",
  ads: "[--c:#eb5757]",
  "meta-ads": "[--c:#0866ff] dark:[--c:#4b91ff]",
  "google-ads": "[--c:#4285f4]",
  seo: "[--c:#34d399]",
  influencers: "[--c:#f2c94c]",
  decisions: "[--c:#84cc16]",
  departments: "[--c:#3b82c4]",
  people: "[--c:#f472b6]",
  kpis: "[--c:#22d3ee]",
  hiring: "[--c:#d6589d]",
  roles: "[--c:#94a3b8]",
  "people-roles": "[--c:#38bdf8]",
  audit: "[--c:#a1a1aa]",

  projects: "[--c:#8b7cf6]",
  handoffs: "[--c:#6b8afd]",
  blockers: "[--c:#f0645a]",
  billing: "[--c:#10b981]",
  reports: "[--c:#a78bfa]",
  weekly: "[--c:#14b8a6]",
  handover: "[--c:#c084fc]",
  "access-requests": "[--c:#fb923c]",
  delegation: "[--c:#64a0c8]",
  "admin-settings": "[--c:#8d99ae]",
  "alert-rules": "[--c:#f59e0b]",
  "role-profiles": "[--c:#818cf8]",
  integrations: "[--c:#4ade80]",
  "google-sheets": "[--c:#0f9d58]",
  "sync-runs": "[--c:#5eead4]",
  imports: "[--c:#60a5fa]",
};

/**
 * The colour itself is too light for an icon by day: --icp mixes black into
 * it (60 % by day, none at night). NavMark.test.ts measures both looks.
 */
export const TINT =
  "bg-[color-mix(in_srgb,var(--c)_16%,transparent)] text-[color-mix(in_srgb,var(--c)_var(--icp),#000)]";
export const FILLED =
  "bg-[color-mix(in_srgb,var(--c)_var(--icp),#000)] text-sidebar";

/** The two entries with the drawing of a platform instead of a lucide icon. */
const DRAWINGS: Readonly<Record<string, ReactNode>> = {
  "meta-ads": META,
  "google-ads": GOOGLE_ADS,
};

/**
 * The small coloured square of a menu entry with its icon (docs/09 §2), filled
 * on the current page. The name always stands beside it: the colour says
 * nothing a word does not.
 */
export function NavMark({
  link,
  current = false,
  small = false,
}: {
  link: Pick<NavLink, "id" | "icon" | "branch">;
  current?: boolean;
  /** 18 px, for an entry under another one. */
  small?: boolean;
}) {
  if (link.branch) return <BranchMark branch={link.branch} current={current} />;
  const Icon = NAV_ICONS[link.icon];
  return (
    <span
      aria-hidden="true"
      data-mark={link.id}
      data-small={small ? "" : undefined}
      className={cn(
        "group/mark flex shrink-0 items-center justify-center",
        small ? "size-4.5 rounded-[5px]" : "size-5.5 rounded-md",
        // Google's mark has three colours of its own: a quiet ground, never a filled one.
        link.id === "google-ads"
          ? "ring-input bg-white ring-1 ring-inset"
          : cn(NAV_COLOURS[link.id], current ? FILLED : TINT),
      )}
    >
      {DRAWINGS[link.id] ?? <Icon className={small ? "size-3" : "size-3.5"} />}
    </span>
  );
}
