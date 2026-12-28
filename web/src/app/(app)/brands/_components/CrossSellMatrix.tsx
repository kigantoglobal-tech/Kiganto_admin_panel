import Link from "next/link";
import { Chip } from "@/components/data/Chip";
import { ErrorState } from "@/components/data/ErrorState";
import { Section } from "@/components/data/Section";
import { Table, Td, Th } from "@/components/data/Table";
import type { BrandCardRow } from "@/components/home/data";
import { formatDate, formatRupees, formatRupeesCompact } from "@/lib/format";
import { BRANCHES, shortName } from "@/lib/units";
import {
  type Bought,
  type BrandFacts,
  type BrandFees,
  COLUMNS,
  type MatrixAccess,
  outcomeWord,
  type Pitch,
  pitchOf,
  underMinimum,
  unitFee,
} from "../_lib/list-model";
import { PitchCell } from "./PitchForms";

/**
 * Which brand buys what, and what to offer next (P:1302). The four brand
 * columns of the Agency are its teams. A press on Pitch logs it for today;
 * the log is below. Sales Operations read no contracts, fees or pitches
 * (docs/04): they see the four branches of each brand, as on its card.
 */
export function CrossSellMatrix({
  access,
  brands,
  facts,
  pitches,
  departments,
  minimum,
}: {
  access: MatrixAccess;
  /** Client brands that have not left. null: could not be read. */
  brands: readonly BrandCardRow[] | null;
  facts: ReadonlyMap<string, BrandFacts> | null;
  pitches: readonly Pitch[] | null;
  /** departments.id by code. */
  departments: ReadonlyMap<string, string>;
  /** settings.billing_rules, in paise. */
  minimum: number | null;
}) {
  const all = access.sees === "all";
  return (
    <Section
      id="cross-sell"
      title="Cross-sell matrix"
      card={false}
      className="scroll-mt-20"
    >
      {!brands || (all && !facts) ? (
        <ErrorState description="The matrix could not be loaded. Try again in a moment." />
      ) : brands.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {access.managed
            ? "You are not the Account Manager of a client brand yet."
            : "No client brands yet."}
        </p>
      ) : (
        <>
          <Table label="Brands and what they buy">
            <thead>
              <tr>
                <Th>Brand</Th>
                {all
                  ? COLUMNS.map((column) => (
                      <Th key={column.department}>{column.head}</Th>
                    ))
                  : BRANCHES.map(({ code }) => (
                      <Th key={code}>{shortName(code)}</Th>
                    ))}
                {all ? (
                  <>
                    <Th num>Monthly</Th>
                    <Th>Billing rule</Th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {brands.map((brand) => (
                <tr key={brand.id} data-matrix={brand.slug}>
                  <th scope="row" className="text-left font-normal">
                    <Link
                      href={`/brands/${encodeURIComponent(brand.slug)}`}
                      className="text-link underline-offset-4 hover:underline"
                    >
                      {brand.name}
                    </Link>
                  </th>
                  {all ? (
                    <Row
                      brand={brand}
                      facts={facts!.get(brand.id) ?? NOTHING}
                      pitches={pitches}
                      departments={departments}
                      logs={access.logs}
                      minimum={minimum}
                    />
                  ) : (
                    BRANCHES.map(({ code }) => (
                      <Td key={code}>
                        {brand.units.includes(code) ? <On>On</On> : <None />}
                      </Td>
                    ))
                  )}
                </tr>
              ))}
            </tbody>
          </Table>
          {all && pitches === null ? (
            <p role="alert" className="text-sm">
              The pitches could not be loaded, so none can be logged here just
              now.
            </p>
          ) : null}
          <p className="text-muted-foreground text-[13px]">
            {!all
              ? "The branches that work for each brand today. Fees and pitches are not shown to your role."
              : access.logs
                ? "Press Pitch to log that you offered a service today. The log below shows who pitched what, when, and the outcome."
                : "The log below shows who pitched what, when, and the outcome."}
          </p>
        </>
      )}
    </Section>
  );
}

const NOTHING: BrandFacts = {
  bought: [],
  fees: { monthly: null, missing: 0, units: {} },
};

function Row({
  brand,
  facts,
  pitches,
  departments,
  logs,
  minimum,
}: {
  brand: BrandCardRow;
  facts: BrandFacts;
  pitches: readonly Pitch[] | null;
  departments: ReadonlyMap<string, string>;
  logs: boolean;
  minimum: number | null;
}) {
  return (
    <>
      {COLUMNS.map((column) => {
        const { department } = column;
        const bought = facts.bought.filter(
          (b) => b.service.department?.code === department,
        );
        const departmentId = departments.get(department);
        const pitch = pitches ? pitchOf(pitches, brand.id, department) : null;
        return (
          <Td key={department} data-column={department}>
            {bought.length > 0 ? (
              <BoughtCell bought={bought} names={column.unit !== "agency"} />
            ) : pitches === null ? (
              <None />
            ) : (
              <PitchCell
                brand={{ id: brand.id, name: brand.name }}
                departmentId={logs ? (departmentId ?? null) : null}
                what={column.name}
                pitch={
                  pitch
                    ? {
                        id: pitch.id,
                        outcome: pitch.outcome,
                        word: outcomeWord(pitch.outcome),
                        about: `Pitched by ${pitch.pitcher ?? "someone you cannot see"} on ${formatDate(pitch.pitched_on)}`,
                      }
                    : null
                }
              />
            )}
          </Td>
        );
      })}
      <Td num>
        <Monthly fees={facts.fees} />
      </Td>
      <Td>
        <Rule facts={facts} minimum={minimum} />
      </Td>
    </>
  );
}

const CELL =
  "bg-accent inline-block max-w-44 rounded-md px-2 py-0.5 text-[13px]";

function On({ children }: { children: React.ReactNode }) {
  return <span className={CELL}>{children}</span>;
}

function None() {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden="true">—</span>
      <span className="sr-only">Not taken</span>
    </span>
  );
}

/** "On", or what is bought of a branch with one team; below it why it does not run today. */
function BoughtCell({ bought, names }: { bought: Bought[]; names: boolean }) {
  const list = bought.map((b) => b.service.name).join(", ");
  const waits = bought.every((b) => b.waits !== null) ? bought[0].waits : null;
  return (
    <span className="flex flex-col items-start gap-0.5" title={list}>
      <On>
        {!names ? "On" : bought.length > 2 ? `${bought.length} services` : list}
        {!names || bought.length > 2 ? (
          <span className="sr-only">: {list}</span>
        ) : null}
      </On>
      {waits ? (
        <span className="text-muted-foreground text-xs">{waits}</span>
      ) : null}
    </span>
  );
}

function Monthly({ fees }: { fees: BrandFees }) {
  return (
    <>
      {fees.monthly === null ? (
        <span className="text-muted-foreground text-[13px]">
          {fees.missing === 0 && Object.keys(fees.units).length === 0
            ? "None today"
            : "Not recorded"}
        </span>
      ) : (
        <span title={formatRupees(fees.monthly)}>
          {formatRupeesCompact(fees.monthly)}
        </span>
      )}
      {fees.monthly !== null && fees.missing > 0 ? (
        <span className="text-muted-foreground block text-xs">
          {fees.missing} without a fee
        </span>
      ) : null}
    </>
  );
}

/** Each branch against the smallest monthly amount. It informs and blocks nothing (Q-15). */
function Rule({
  facts,
  minimum,
}: {
  facts: BrandFacts;
  minimum: number | null;
}) {
  const shares = Object.values(facts.fees.units);
  const quiet = (words: string) => (
    <span className="text-muted-foreground text-[13px]">{words}</span>
  );
  if (shares.length === 0) return quiet("Nothing runs today");
  if (minimum === null) return quiet("No minimum set");
  const low = underMinimum(facts.fees, minimum);
  const unknown = shares.filter((share) => share === null).length;
  if (low.length > 0)
    return (
      <Chip
        tone="attention"
        data-under-minimum=""
        className="max-w-64 shrink whitespace-normal"
      >
        <span>
          {low.map(({ unit, fee }) => unitFee(unit, fee)).join(", ")} under{" "}
          {formatRupees(minimum, { paise: "never" })}
        </span>
      </Chip>
    );
  if (unknown > 0) return quiet("Some fees not recorded");
  if (facts.fees.monthly === null) return quiet("No monthly fee");
  return <Chip tone="ok">OK</Chip>;
}
