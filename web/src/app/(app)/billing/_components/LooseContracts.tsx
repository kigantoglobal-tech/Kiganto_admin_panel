import {
  pricingFields,
  pricingValues,
} from "@/app/(app)/sales/_components/contract-fields";
import { money, words } from "@/app/(app)/sales/_components/fields";
import {
  type FieldSpec,
  RecordForm,
} from "@/app/(app)/sales/_components/RecordForm";
import {
  earns,
  NO_TERMS,
  performanceText,
} from "@/app/(app)/sales/_lib/performance";
import { StatusChip } from "@/components/data/StatusChip";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees } from "@/lib/format";
import { correctContract, correctContractService } from "../contract-actions";
import type { ContractWriter } from "../_lib/access";
import { endHint } from "../_lib/life";
import {
  feesApart,
  type LooseContract,
  type LooseLine,
} from "../_lib/contracts";

const NUMBER: FieldSpec = { name: "number", label: "Contract number" };
const FEES: FieldSpec[] = [
  { name: "monthly_fee", label: "Monthly fee (rupees)", type: "money" },
  { name: "one_time_fee", label: "One-time fee (rupees)", type: "money" },
];
/** The last day of a contract that ended here stays: only reopening it changes that. */
const salesFields = (row: LooseContract): FieldSpec[] => [
  NUMBER,
  ...pricingFields(row.performance_terms),
  { name: "start_on", label: "Start date", type: "date", required: true },
  ...(row.ended_at === null
    ? [
        {
          name: "end_on",
          label: "End date",
          type: "date" as const,
          hint: endHint(row),
        },
      ]
    : []),
  { name: "term_months", label: "Committed months", type: "number" },
  ...FEES,
];
const TERMS: FieldSpec[] = [
  {
    name: "gst_rate",
    label: "GST (percent)",
    type: "number",
    required: true,
    hint: "From 0 to 40.",
  },
  {
    name: "payment_terms_days",
    label: "Days to pay after the invoice",
    type: "number",
    required: true,
    hint: "From 0 to 180.",
  },
];
const fieldsOf = (writer: ContractWriter, row: LooseContract): FieldSpec[] =>
  writer === "finance"
    ? [NUMBER, ...TERMS]
    : [...salesFields(row), ...(writer === "all" ? TERMS : [])];
const LINE: FieldSpec[] = [
  ...FEES,
  { name: "start_on", label: "Start date", type: "date" },
  { name: "end_on", label: "End date", type: "date" },
];

const day = (value: string | null, missing: string) =>
  formatDate(value, { year: "always", missing });

/**
 * The contracts of clients from before the panel. They have no deal, whose
 * page edits every other contract, so a mistake in them is corrected here.
 */
export function LooseContracts({
  slug,
  rows,
  writer,
  today,
}: {
  slug: string;
  rows: LooseContract[];
  writer: ContractWriter;
  /** Today in India, YYYY-MM-DD. */
  today: string;
}) {
  if (rows.length === 0) return null;
  return (
    <section
      aria-labelledby="loose-contracts"
      className="flex flex-col gap-3"
      data-loose-contracts=""
    >
      <h3 id="loose-contracts" className="text-base font-semibold">
        Contracts without a deal
      </h3>
      <p className="text-muted-foreground max-w-3xl text-sm">
        These were agreed before the panel. Correct a mistake here; the audit
        log keeps what it was.{" "}
        {writer === "finance"
          ? "The Business Head and the Head of Sales change dates and fees."
          : writer === "sales"
            ? "Finance changes the GST rate and the payment terms."
            : null}
      </p>
      {rows.map((row) => {
        const name = row.number ?? "without a number";
        return (
          <div
            key={row.id}
            data-contract={row.id}
            className="flex min-w-0 flex-col gap-3 rounded-lg border p-3 text-sm"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold break-words">Contract {name}</h4>
              <StatusChip enumName="contract_status" value={row.status} />
            </div>
            <p>
              {day(row.start_on, "No start date")} to{" "}
              {day(row.end_on, "no end date")}
              {row.term_months
                ? `, ${row.term_months} committed months`
                : ""}. {fees(row)}. {pricing(row)}. GST{" "}
              {row.gst_rate === null ? "not recorded" : `${row.gst_rate}%`},{" "}
              {row.payment_terms_days === null
                ? "payment terms not recorded"
                : `${row.payment_terms_days} days to pay`}
              .
            </p>
            {feesApart(row, today).map((apart) => (
              <p key={apart.fee} className="text-status-attention">
                Its services add up to a {apart.fee} fee of{" "}
                {formatRupees(apart.lines)}, the contract says{" "}
                {formatRupees(apart.contract)}.
              </p>
            ))}
            <RecordForm
              title={`Correct contract ${name}`}
              openLabel={`Correct contract ${name}`}
              fields={fieldsOf(writer, row)}
              initial={{
                number: words(row.number),
                start_on: row.start_on,
                end_on: words(row.end_on),
                term_months: words(row.term_months),
                monthly_fee: money(row.monthly_fee),
                one_time_fee: money(row.one_time_fee),
                ...pricingValues(row),
                gst_rate: words(row.gst_rate),
                payment_terms_days: words(row.payment_terms_days),
              }}
              base={row.updated_at}
              action={correctContract.bind(null, slug, row.id)}
              submitLabel="Save contract"
            />
            {row.lines.length === 0 ? (
              <p className="text-muted-foreground">
                No services in this contract yet.
              </p>
            ) : (
              <ul
                aria-label={`Services in contract ${name}`}
                className="flex flex-col gap-2"
              >
                {row.lines.map((line) => {
                  const service = line.service_name ?? "Service not known";
                  return (
                    <li key={line.id} className="flex flex-col gap-1">
                      <span>
                        <span className="font-medium">{service}</span> ·{" "}
                        {fees(line)}
                        {line.start_on || line.end_on
                          ? ` · ${day(line.start_on, "start of the contract")} to ${day(line.end_on, "no end date")}`
                          : ""}
                      </span>
                      {writer !== "finance" ? (
                        <RecordForm
                          title={`Correct ${service} in contract ${name}`}
                          openLabel={`Correct ${service} in contract ${name}`}
                          fields={LINE}
                          initial={{
                            monthly_fee: money(line.monthly_fee),
                            one_time_fee: money(line.one_time_fee),
                            start_on: words(line.start_on),
                            end_on: words(line.end_on),
                          }}
                          base={line.updated_at}
                          action={correctContractService.bind(
                            null,
                            slug,
                            row.id,
                            line.id,
                          )}
                          submitLabel="Save service"
                        />
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** "Hybrid: 10% of ad spend, cap ₹5,00,000", or that the terms are missing. */
function pricing(row: LooseContract): string {
  const terms = performanceText(row.performance_terms);
  const model = enumLabel("pricing_model", row.pricing_model);
  if (terms) return `${model}: ${terms}`;
  return earns(row.pricing_model)
    ? `${model}, performance terms ${NO_TERMS.toLowerCase()}`
    : model;
}

function fees(row: Pick<LooseLine, "monthly_fee" | "one_time_fee">): string {
  return (
    [
      row.monthly_fee === null
        ? null
        : `${formatRupees(row.monthly_fee)} a month`,
      row.one_time_fee === null
        ? null
        : `${formatRupees(row.one_time_fee)} once`,
    ]
      .filter(Boolean)
      .join(" and ") || "No fee recorded"
  );
}
