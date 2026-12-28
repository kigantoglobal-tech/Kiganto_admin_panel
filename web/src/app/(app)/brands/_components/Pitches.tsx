import Link from "next/link";
import { Chip } from "@/components/data/Chip";
import { ErrorState } from "@/components/data/ErrorState";
import { Card, Section } from "@/components/data/Section";
import { Table, Td, Th } from "@/components/data/Table";
import { SaidArea } from "@/components/forms/SaidArea";
import type { AppRole, Tone } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import {
  type CatalogueService,
  changesPitch,
  COLUMNS,
  columnName,
  inLogOrder,
  type MatrixAccess,
  outcomeWord,
  type Pitch,
} from "../_lib/list-model";
import { Disclosure } from "./BrandForms";
import { LogPitchForm, OutcomeButtons } from "./PitchForms";

/** Rows shown at once; the rest is folded in below. */
const SHOWN = 10;

const TONE: Readonly<Record<Pitch["outcome"], Tone>> = {
  waiting: "attention",
  accepted: "ok",
  declined: "neutral",
  cancelled: "neutral",
};

/** Who offered what to whom, and what came of it (P:1303). For who reads fees (docs/04 note 24). */
export function PitchLog({
  me,
  access,
  pitches,
  brands,
  services,
  today,
}: {
  me: { role: AppRole; personId: string };
  access: MatrixAccess;
  /** null: could not be read. */
  pitches: readonly Pitch[] | null;
  /** The brands one can be logged for. */
  brands: { id: string; name: string }[];
  services: readonly CatalogueService[];
  today: string;
}) {
  const rows = pitches ? inLogOrder(pitches) : [];
  const options = COLUMNS.flatMap(({ department, name }) => {
    const mine = services.filter(
      (s) => s.active && s.department?.code === department,
    );
    return mine.length > 0
      ? [{ group: name, departmentId: mine[0].department!.id, services: mine }]
      : [];
  });
  return (
    <Section id="pitch-log" title="Pitch log" card={false}>
      <SaidArea place="brands-pitches">
        {!pitches ? (
          <ErrorState description="The pitches could not be loaded. Try again in a moment." />
        ) : rows.length === 0 ? (
          <Card>
            <p className="text-muted-foreground text-sm">
              No pitches logged yet.
            </p>
          </Card>
        ) : (
          <>
            <PitchTable
              label="Pitches and their outcome"
              rows={rows.slice(0, SHOWN)}
              me={me}
            />
            {rows.length > SHOWN ? (
              <Disclosure label={`Show ${rows.length - SHOWN} more`}>
                <PitchTable
                  label="More pitches"
                  rows={rows.slice(SHOWN)}
                  me={me}
                />
              </Disclosure>
            ) : null}
          </>
        )}
        {access.logs && brands.length > 0 && options.length > 0 ? (
          <Disclosure label="Log a pitch with a note">
            <Card>
              <LogPitchForm
                brands={brands}
                options={options.map((option) => ({
                  ...option,
                  services: option.services.map(({ id, name }) => ({
                    id,
                    name,
                  })),
                }))}
                today={today}
              />
            </Card>
          </Disclosure>
        ) : null}
      </SaidArea>
    </Section>
  );
}

function PitchTable({
  label,
  rows,
  me,
}: {
  label: string;
  rows: readonly Pitch[];
  me: { role: AppRole; personId: string };
}) {
  return (
    <Table label={label} stack>
      <thead>
        <tr>
          {["Brand", "Service", "Pitched by", "When", "Outcome"].map((head) => (
            <Th key={head}>{head}</Th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((pitch) => {
          const what = pitch.service ?? columnName(pitch.department);
          const brand = pitch.brand?.name ?? "A brand you cannot open";
          const may = changesPitch(me, pitch);
          return (
            <tr key={pitch.id} data-pitch-row={pitch.id}>
              <Td l="Brand">
                {pitch.brand ? (
                  <Link
                    href={`/brands/${encodeURIComponent(pitch.brand.slug)}`}
                    className="text-link underline-offset-4 hover:underline"
                  >
                    {brand}
                  </Link>
                ) : (
                  brand
                )}
              </Td>
              <Td l="Service">
                {what}
                {pitch.note ? (
                  <span className="text-muted-foreground block max-w-72 text-[13px] whitespace-pre-line">
                    {pitch.note}
                  </span>
                ) : null}
              </Td>
              <Td l="Pitched by">
                {pitch.pitcher ?? "Someone you cannot see"}
              </Td>
              <Td l="When">
                <span className="whitespace-nowrap">
                  {formatDate(pitch.pitched_on)}
                </span>
              </Td>
              <Td l="Outcome">
                <span className="flex flex-col items-start gap-1.5">
                  {pitch.outcome !== "waiting" || !may ? (
                    <Chip tone={TONE[pitch.outcome]}>
                      {outcomeWord(pitch.outcome)}
                    </Chip>
                  ) : null}
                  {pitch.outcome !== "waiting" && pitch.outcome_at ? (
                    <span className="text-muted-foreground text-[13px]">
                      {pitch.answered_by ?? "Someone you cannot see"},{" "}
                      {formatDate(pitch.outcome_at)}
                    </span>
                  ) : null}
                  {may ? (
                    <OutcomeButtons
                      id={pitch.id}
                      outcome={pitch.outcome}
                      about={`${what} to ${brand}`}
                    />
                  ) : null}
                </span>
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
