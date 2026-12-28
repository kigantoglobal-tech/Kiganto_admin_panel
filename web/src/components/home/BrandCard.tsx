import Link from "next/link";
import { Card } from "@/components/data/Section";
import { LinkChips } from "@/components/data/LinkChips";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatRupeesCompact } from "@/lib/format";
import { BRANCHES, shortName } from "@/lib/units";
import { cn } from "@/lib/utils";
import type { BrandCardRow } from "./data";
import { plural } from "./model";

type Ads = NonNullable<BrandCardRow["ads"]>;

/** "Meta 3.10×, Google 2.40×": each platform by itself, because they count differently (docs/02 F12). */
function byPlatform<P extends NonNullable<Ads["sales"] | Ads["leads"]>[number]>(
  parts: readonly P[] | null,
  text: (part: P) => string | null,
  none: string,
): string | null {
  if (!parts?.some((part) => text(part) !== null)) return null;
  return parts
    .map((part) => {
      const partly =
        part.counted > 0 && part.counted < part.accounts
          ? ` (${part.counted} of ${part.accounts} accounts)`
          : "";
      const word = text(part) ?? (part.counted === 0 ? "not read" : none);
      return `${part.platform === "meta" ? "Meta" : "Google"} ${word}${partly}`;
    })
    .join(", ");
}

/** What the ad accounts did, each part only as far as it was read (G-10): "of ₹25,000 cap", "ROAS last 7 days: Meta 3.10×, Google 2.40×". */
export function adsWords(ads: Ads): { spend: string | null; rest: string } {
  const parts: string[] = [];
  if (ads.cap !== null)
    parts.push(`of ${formatRupeesCompact(ads.cap)} daily cap`);
  else if (ads.no_cap > 0)
    parts.push(`no cap on ${plural(ads.no_cap, "account")}`);
  if (ads.spend_today !== null && ads.not_read > 0)
    parts.push(`${plural(ads.not_read, "account")} not read`);
  if (ads.other_currency > 0 && ads.accounts > 0)
    parts.push(`${plural(ads.other_currency, "account")} in another currency`);
  const roas = byPlatform(
    ads.sales,
    (part) => (part.roas === null ? null : `${part.roas.toFixed(2)}×`),
    "no spend",
  );
  if (roas) parts.push(`ROAS last 7 days: ${roas}`);
  const lead = byPlatform(
    ads.leads,
    (part) => (part.cost === null ? null : formatRupeesCompact(part.cost)),
    "no leads",
  );
  if (lead) parts.push(`cost per lead last 7 days: ${lead}`);
  return {
    spend:
      ads.spend_today === null ? null : formatRupeesCompact(ads.spend_today),
    rest: parts.join(" · "),
  };
}

/**
 * One brand (P:1221): its health, the branches that work for it, ads and
 * posts as far as the person reads them, and a button to every account. Never
 * a fee. Also for /brands.
 */
export function BrandCard({
  brand,
  headingLevel = 3,
}: {
  brand: BrandCardRow;
  headingLevel?: 2 | 3;
}) {
  const Heading = `h${headingLevel}` as const;
  const href = `/brands/${encodeURIComponent(brand.slug)}`;
  const ads = brand.ads ? adsWords(brand.ads) : null;
  const works = BRANCHES.filter(({ code }) => brand.units.includes(code));
  return (
    <Card className="group/badge">
      <div
        data-brand-card={brand.slug}
        className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-1"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Heading className="min-w-0 text-base font-semibold wrap-anywhere">
            <Link
              href={href}
              className="underline-offset-4 hover:underline focus-visible:underline"
            >
              {brand.name}
            </Link>
          </Heading>
          <ThreadBadge
            recordType="brand"
            recordId={brand.id}
            label={brand.name}
            startPageKey={`brand:${brand.slug}`}
            goTo={href}
            follows
            className="-my-1"
          />
        </span>
        {brand.health ? (
          <StatusChip
            enumName="health"
            value={brand.health}
            className="text-[13px]"
          />
        ) : (
          <span className="text-muted-foreground text-[13px]">
            Not reviewed
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
        <span className="sr-only">
          {works.length > 0
            ? `Works with ${works.map((branch) => branch.name).join(", ")}.`
            : "No branch works for it today."}
        </span>
        {BRANCHES.map((branch) => (
          <span
            key={branch.code}
            aria-hidden="true"
            className={cn(
              "rounded border px-1.5 text-[11px] leading-[18px] font-semibold",
              brand.units.includes(branch.code)
                ? "bg-surface-4 border-line text-foreground"
                : "border-input text-tertiary",
            )}
          >
            {shortName(branch.code)}
          </span>
        ))}
        <span className="text-muted-foreground basis-full text-[13px]">
          {[
            brand.category,
            brand.account_manager
              ? `AM ${brand.account_manager}`
              : "No Account Manager",
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      {ads ? (
        <p className="text-muted-foreground text-[13px]">
          Ads today:{" "}
          {ads.spend === null ? (
            brand.ads?.accounts === 0 ? (
              "not in rupees"
            ) : (
              "not read in the last 3 hours"
            )
          ) : (
            <b className="text-foreground font-medium">{ads.spend}</b>
          )}
          {ads.rest
            ? `${ads.spend !== null && ads.rest.startsWith("of ") ? " " : " · "}${ads.rest}`
            : ""}
        </p>
      ) : null}
      {brand.content && brand.content.planned > 0 ? (
        <p className="text-muted-foreground text-[13px]">
          Content this month:{" "}
          <b className="text-foreground font-medium">
            {brand.content.published}
          </b>{" "}
          of {brand.content.planned} published
        </p>
      ) : null}
      <LinkChips label={`Links of ${brand.name}`} links={brand.links} />
    </Card>
  );
}
