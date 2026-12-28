import { CardGrid } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { Card, Section } from "@/components/data/Section";
import { BRANCHES } from "@/lib/units";
import type { CatalogueService } from "../_lib/list-model";
import { BranchDot } from "./OverviewBlocks";

/**
 * What Kiganto sells, by branch, and how many of the client brands the reader
 * opens buy it today (P:780). "Not sold yet" is said only by somebody who sees
 * every brand; for the others it is "None of your brands".
 */
export function Catalogue({
  services,
  counts,
  everyBrand,
}: {
  /** null: could not be read. */
  services: readonly CatalogueService[] | null;
  /** By services.id; "hidden": contracts are not shown to this person. */
  counts: ReadonlyMap<string, number> | "hidden" | null;
  everyBrand: boolean;
}) {
  if (!services)
    return (
      <Section id="catalogue" title="Service catalogue" card={false}>
        <ErrorState description="The services could not be loaded. Try again in a moment." />
      </Section>
    );
  const words = (id: string) => {
    if (!counts || counts === "hidden") return null;
    const n = counts.get(id) ?? 0;
    if (n > 0) return n === 1 ? "1 brand" : `${n} brands`;
    return everyBrand ? "Not sold yet" : "None of your brands";
  };
  return (
    <Section id="catalogue" title="Service catalogue" card={false}>
      <CardGrid label="Services by branch">
        {BRANCHES.map(({ code, name }) => {
          // A service that is not offered any more stays while somebody buys it.
          const mine = services.filter(
            (s) =>
              s.unit === code &&
              (s.active || (counts instanceof Map && counts.has(s.id))),
          );
          return (
            <Card key={code}>
              <h3 className="text-base font-semibold">
                <BranchDot branch={code} />
                {name}
              </h3>
              {mine.length === 0 ? (
                <p className="text-muted-foreground text-[13px]">
                  No services recorded.
                </p>
              ) : (
                <ul className="divide-y text-sm" aria-label={name}>
                  {mine.map((service) => (
                    <li
                      key={service.id}
                      data-service={service.code}
                      className="flex items-baseline justify-between gap-x-3 py-2"
                    >
                      <span className="min-w-0">{service.name}</span>
                      <span className="text-muted-foreground shrink-0 text-right text-[13px]">
                        {words(service.id)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </CardGrid>
      <p className="text-muted-foreground text-[13px]">
        {counts === "hidden"
          ? "How many brands buy a service is not shown to your role."
          : counts === null
            ? "How many brands buy each service could not be loaded. Try again in a moment."
            : "Client brands you can open, counted by the contracts that run today. Open a brand and choose Services and scope for what it bought."}
      </p>
    </Section>
  );
}
