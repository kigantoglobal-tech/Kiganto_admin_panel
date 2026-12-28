import Link from "next/link";
import type { ReactNode } from "react";
import { safeHref } from "@/app/(app)/brands/_lib/brand";
import { ENUM_VALUES, enumLabel, type EnumValue } from "@/lib/enums";
import { cn } from "@/lib/utils";
import { GOOGLE_ADS, META } from "./platform-drawings";

export type LinkKind = EnumValue<"link_kind">;

/**
 * The square of each platform: its own colour, the same by day and by night,
 * so these are the only fixed colours here. White letters on it are 4.5:1 or
 * more (LinkChips.test.tsx measures them).
 */
export const PLATFORM_MARKS: Readonly<
  Record<LinkKind, { mark: ReactNode; colour: string }>
> = {
  meta_ads_manager: { mark: META, colour: "bg-[#0866ff]" },
  google_ads: { mark: GOOGLE_ADS, colour: "bg-[#ffffff]" },
  meta_business_suite: { mark: META, colour: "bg-[#0866ff]" },
  instagram: { mark: "IG", colour: "bg-[#c13584]" },
  facebook: { mark: "f", colour: "bg-[#0866ff]" },
  youtube_studio: { mark: "YT", colour: "bg-[#d91f16]" },
  linkedin: { mark: "in", colour: "bg-[#0a66c2]" },
  google_analytics: { mark: "GA", colour: "bg-[#a85600]" },
  search_console: { mark: "SC", colour: "bg-[#1e7e34]" },
  drive_folder: { mark: "D", colour: "bg-[#18753a]" },
  website: { mark: "W", colour: "bg-[#62666d]" },
  crm: { mark: "C", colour: "bg-[#5b4fc7]" },
  brand_guidelines: { mark: "B", colour: "bg-[#7a4b00]" },
  other: { mark: "L", colour: "bg-[#62666d]" },
};

/** The platforms a brand usually has (P:497): a missing one can be offered. */
export const USUAL_LINKS: readonly LinkKind[] = [
  "meta_ads_manager",
  "google_ads",
  "meta_business_suite",
  "instagram",
  "linkedin",
  "youtube_studio",
  "google_analytics",
  "search_console",
  "drive_folder",
  "website",
];

const CHIP =
  "inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[13px] font-medium pointer-coarse:min-h-10";

/** The coloured square of a platform. The name always stands beside it. */
export function PlatformMark({ kind }: { kind: LinkKind }) {
  const { mark, colour } = PLATFORM_MARKS[kind];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-4.5 shrink-0 items-center justify-center rounded-sm text-[10px] leading-none font-semibold text-white",
        colour,
      )}
    >
      {mark}
    </span>
  );
}

export interface ChipLink {
  id: string;
  kind: LinkKind;
  /** The brand's own name for it; without one, the name of the platform. */
  label?: string | null;
  url: string;
}

/**
 * The addresses of a brand as buttons with the platform's mark (P:1220). They
 * open in a new tab. With `add`, a platform without a link is a dashed "+ name"
 * that leads to the form; without it, it is left out. Only http and https
 * addresses become links. The drive folder and the website that are kept on
 * the brand itself are passed like any other link.
 */
export function LinkChips({
  label,
  links,
  add,
  className,
}: {
  /** Names the list, e.g. "Links of Veda Naturals". */
  label: string;
  links: readonly ChipLink[];
  /** Only for who may add links. `kinds`: which to offer, else the usual ones. */
  add?: { href: string; kinds?: readonly LinkKind[] };
  className?: string;
}) {
  const place = (kind: LinkKind) => ENUM_VALUES.link_kind.indexOf(kind);
  const sorted = links.toSorted((a, b) => place(a.kind) - place(b.kind));
  const has = new Set(links.map((link) => link.kind));
  const missing = add
    ? (add.kinds ?? USUAL_LINKS).filter((kind) => !has.has(kind))
    : [];
  if (sorted.length + missing.length === 0) return null;
  return (
    <ul
      role="list"
      aria-label={label}
      className={cn("flex flex-wrap gap-1.5", className)}
    >
      {sorted.map((link) => {
        const name = link.label || enumLabel("link_kind", link.kind);
        const href = safeHref(link.url);
        return (
          <li key={link.id} className="max-w-full">
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(CHIP, "border-input bg-muted hover:bg-accent")}
              >
                <PlatformMark kind={link.kind} />
                <span className="min-w-0">
                  {name} <span className="sr-only">(opens in a new tab)</span>
                </span>
              </a>
            ) : (
              <span className={cn(CHIP, "border-input text-muted-foreground")}>
                <PlatformMark kind={link.kind} />
                <span className="min-w-0">
                  {name} (the saved address is not a web address)
                </span>
              </span>
            )}
          </li>
        );
      })}
      {add
        ? missing.map((kind) => (
            <li key={kind} className="max-w-full">
              <Link
                href={add.href}
                className={cn(
                  CHIP,
                  "border-input text-tertiary hover:bg-accent border-dashed",
                )}
              >
                <span aria-hidden="true">+</span>
                <span className="min-w-0">
                  <span className="sr-only">Add</span>{" "}
                  {enumLabel("link_kind", kind)}
                </span>
              </Link>
            </li>
          ))
        : null}
    </ul>
  );
}
