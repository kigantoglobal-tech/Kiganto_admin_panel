import Link from "next/link";
import { Table, Td, Th } from "@/components/data/Table";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import { formatRupeesCompact } from "@/lib/format";
import { isBranch, shortName } from "@/lib/units";
import { loadCrossSell, PITCH_WORDS } from "./data";
import { plural } from "./model";
import { HomeSection, NotLoaded } from "./parts";

const branch = (code: string) => (isBranch(code) ? shortName(code) : code);
const branches = (codes: readonly string[]) =>
  codes.map(branch).join(", ") || "None";

/** "studio:ad_creatives" as "Studio: ad creatives to replace tired ads". A rule without words here is left out. */
export function pitchText(ideas: readonly string[]): string {
  return ideas
    .flatMap((idea) =>
      PITCH_WORDS[idea]
        ? [`${branch(idea.split(":")[0])}: ${PITCH_WORDS[idea]}`]
        : [],
    )
    .join("; ");
}

/**
 * "Pitch next" (P:1287): client brands that miss a branch, the highest fee
 * first, with what the rules of private.pitch_ideas suggest. The Founder's and
 * the Business Head's only.
 */
export async function CrossSell() {
  await requireMe();
  const loaded = await loadCrossSell();
  if (loaded === "none" || loaded?.total === 0) return null;
  return (
    <HomeSection
      id="pitch"
      title={
        loaded
          ? `Pitch next: ${plural(loaded.total, "brand")} missing a branch`
          : "Pitch next"
      }
      card={!loaded}
      seeAll={{
        href: "/brands#cross-sell",
        label: "Cross-sell matrix",
        button: true,
      }}
    >
      {!loaded ? (
        <NotLoaded what="The brands to pitch" />
      ) : (
        <Table label="Brands and what to pitch" stack>
          <thead>
            <tr>
              {["Brand", "Takes", "Missing", "Suggested pitch"].map((head) => (
                <Th key={head}>{head}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loaded.rows.map((row) => (
              <tr key={row.brand_id} data-pitch={row.slug}>
                <Td l="Brand">
                  <span className="group/badge flex items-center gap-2">
                    <Link
                      href={`/brands/${encodeURIComponent(row.slug)}`}
                      className="text-link underline-offset-4 hover:underline"
                    >
                      {row.name}
                    </Link>
                    <ThreadBadge
                      recordType="brand"
                      recordId={row.brand_id}
                      label={row.name}
                      startPageKey={`brand:${row.slug}`}
                      goTo={`/brands/${encodeURIComponent(row.slug)}`}
                      follows
                    />
                  </span>
                  <span className="text-muted-foreground block text-[13px]">
                    {row.monthly_fee === null
                      ? "No fee recorded"
                      : `${formatRupeesCompact(row.monthly_fee)} a month${row.fee_missing ? ", some fees not recorded" : ""}`}
                  </span>
                </Td>
                <Td l="Takes">{branches(row.takes)}</Td>
                <Td l="Missing">{branches(row.missing)}</Td>
                <Td l="Suggested pitch">
                  <span className="text-muted-foreground text-[13px]">
                    {pitchText(row.ideas) || "No suggestion from the rules"}
                  </span>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </HomeSection>
  );
}
