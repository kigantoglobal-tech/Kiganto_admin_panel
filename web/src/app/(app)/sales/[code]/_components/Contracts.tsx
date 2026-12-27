import { endHint } from "@/app/(app)/billing/_lib/life";
import { StatusChip } from "@/components/data/StatusChip";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees } from "@/lib/format";
import { ActionButton } from "../../_components/ActionButton";
import {
  pricingFields,
  pricingValues,
} from "../../_components/contract-fields";
import { money, words } from "../../_components/fields";
import { type FieldSpec, RecordForm } from "../../_components/RecordForm";
import { HIDDEN, type SalesAccess } from "../../_lib/access";
import type { Contract, ContractLine, DealPage } from "../../_lib/data";
import { earns, NO_TERMS, performanceText } from "../../_lib/performance";
import {
  activateContract,
  type DealRef,
  saveContract,
  saveContractLine,
  signContract,
} from "../../actions";
import { Fact, Facts, FileLink, Muted, Section } from "./parts";
import { BelowMinimum } from "./Proposals";

const NO_PRICE = "No price yet";

const contractFields = (terms?: unknown): FieldSpec[] => [
  { name: "number", label: "Contract number" },
  ...pricingFields(terms),
  { name: "start_on", label: "Start date", type: "date", required: true },
  {
    name: "end_on",
    label: "End date",
    type: "date",
    hint: "Empty means it keeps running.",
  },
  { name: "term_months", label: "Committed months", type: "number" },
  { name: "monthly_fee", label: "Monthly fee (rupees)", type: "money" },
  { name: "one_time_fee", label: "One-time fee (rupees)", type: "money" },
];

const contractValues = (row: Contract) => ({
  number: words(row.number),
  ...pricingValues(row),
  start_on: row.start_on,
  end_on: words(row.end_on),
  term_months: words(row.term_months),
  monthly_fee: money(row.monthly_fee),
  one_time_fee: money(row.one_time_fee),
});

const lineValues = (row: ContractLine) => ({
  service_id: row.service_id,
  monthly_fee: money(row.monthly_fee),
  one_time_fee: money(row.one_time_fee),
  start_on: words(row.start_on),
  end_on: words(row.end_on),
});

/** Pro forma and payments (read only: Finance and the Account Manager record them in Billing, P2-T06). */
export function Invoices({
  page,
  access,
  now,
}: {
  page: DealPage;
  access: SalesAccess;
  now: Date;
}) {
  return (
    <Section id="payment" title="Pro forma and payment">
      {!access.seesPrices ? (
        <Muted>{HIDDEN}</Muted>
      ) : page.deal.brand_id === null ? (
        <Muted>
          Invoices belong to a brand, and the brand is created when onboarding
          starts. Until then, write in the note when you move the deal that the
          pro forma was sent or the payment came in, and on which day. Leave out
          the amounts: everyone who can open the deal reads its notes, also
          people who may not see prices.
        </Muted>
      ) : page.invoices.length === 0 ? (
        <Muted>No invoices recorded for this brand yet.</Muted>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {page.invoices.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {enumLabel("invoice_kind", row.kind)}{" "}
                {row.number ?? "without a number"}
              </span>
              <StatusChip enumName="invoice_status" value={row.status} />
              <span>
                {formatRupees(row.total, { missing: "Amount not recorded" })}
              </span>
              <span className="text-muted-foreground">
                {row.paid_on
                  ? `Paid ${formatDate(row.paid_on, { now })}`
                  : `Sent: ${formatDate(row.sent_on, { now, missing: "not yet" })}`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function Contracts({
  page,
  dealRef,
  access,
  now,
}: {
  page: DealPage;
  dealRef: DealRef;
  access: SalesAccess;
  now: Date;
}) {
  const { contracts, contractLines, services, deal } = page;
  const lineFields: FieldSpec[] = [
    {
      name: "service_id",
      label: "Service",
      type: "select",
      required: true,
      options: [
        { value: "", label: "Choose a service" },
        ...services.map((item) => ({ value: item.id, label: item.name })),
      ],
    },
    { name: "monthly_fee", label: "Monthly fee (rupees)", type: "money" },
    { name: "one_time_fee", label: "One-time fee (rupees)", type: "money" },
    { name: "start_on", label: "Start date", type: "date" },
    { name: "end_on", label: "End date", type: "date" },
  ];
  return (
    <Section id="contracts" title="Contract">
      {!access.seesContracts ? (
        <Muted>{HIDDEN}</Muted>
      ) : contracts.length === 0 ? (
        <Muted>
          {deal.brand_id === null
            ? "No contract yet. It belongs to the brand, which is created when onboarding starts."
            : "No contract yet."}
        </Muted>
      ) : (
        contracts.map((row) => {
          const lines = contractLines.filter(
            (line) => line.contract_id === row.id,
          );
          const editable =
            access.editsContracts &&
            row.status !== "ended" &&
            row.status !== "cancelled";
          return (
            <div
              key={row.id}
              data-contract={row.id}
              className="flex flex-col gap-3 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">
                  {row.number ?? "Contract without a number"}
                </h3>
                <StatusChip enumName="contract_status" value={row.status} />
              </div>
              <Facts>
                <Fact label="Pricing model">
                  {enumLabel("pricing_model", row.pricing_model)}
                </Fact>
                {earns(row.pricing_model) ||
                performanceText(row.performance_terms) ? (
                  <Fact label="Performance terms">
                    {performanceText(row.performance_terms) ?? NO_TERMS}
                  </Fact>
                ) : null}
                <Fact label="Monthly fee">
                  {formatRupees(row.monthly_fee, { missing: NO_PRICE })}
                </Fact>
                <Fact label="One-time fee">
                  {formatRupees(row.one_time_fee, { missing: "None" })}
                </Fact>
                <Fact label="Dates">
                  {formatDate(row.start_on, { year: "always" })} to{" "}
                  {formatDate(row.end_on, {
                    year: "always",
                    missing: "no end date",
                  })}
                </Fact>
                <Fact label="Committed months">
                  {row.term_months ?? "Not set yet"}
                </Fact>
                <Fact label="Renewal">
                  {formatDate(row.renewal_on, {
                    now,
                    missing: "No date yet",
                  })}
                </Fact>
                <Fact label="Signed">
                  {formatDate(row.signed_on, {
                    now,
                    missing: "Not signed yet",
                  })}
                </Fact>
                <Fact label="Sales deed">
                  <FileLink
                    url={row.signed_deed_url}
                    missing="No file yet"
                    label="Open sales deed"
                  />
                </Fact>
              </Facts>
              <BelowMinimum below={row.below_billing_rule} />
              {lines.length === 0 ? (
                <Muted>No services in this contract yet.</Muted>
              ) : (
                <ul
                  aria-label="Services in this contract"
                  className="flex flex-col gap-2 text-sm"
                >
                  {lines.map((line) => (
                    <li key={line.id} className="flex flex-col gap-1">
                      <span>
                        <span className="font-medium">
                          {line.service_name ?? "Service not known"}
                        </span>{" "}
                        ·{" "}
                        {[
                          line.monthly_fee !== null
                            ? `${formatRupees(line.monthly_fee)} a month`
                            : null,
                          line.one_time_fee !== null
                            ? `${formatRupees(line.one_time_fee)} once`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || NO_PRICE}
                      </span>
                      {editable ? (
                        <RecordForm
                          title={`Edit contract service: ${line.service_name ?? "service"}`}
                          openLabel={`Edit ${line.service_name ?? "service"}`}
                          fields={lineFields}
                          initial={lineValues(line)}
                          base={line.updated_at}
                          action={saveContractLine.bind(
                            null,
                            dealRef,
                            row.id,
                            line.id,
                          )}
                          submitLabel="Save service"
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {editable ? (
                <>
                  <RecordForm
                    title="Add a contract service"
                    openLabel="Add a service"
                    fields={lineFields}
                    adds
                    action={saveContractLine.bind(null, dealRef, row.id, null)}
                    submitLabel="Add service"
                  />
                  <RecordForm
                    title="Edit the contract"
                    openLabel="Edit the contract"
                    fields={contractFields(row.performance_terms).map(
                      (field) =>
                        field.name === "end_on"
                          ? { ...field, hint: endHint(row) }
                          : field,
                    )}
                    initial={contractValues(row)}
                    base={row.updated_at}
                    action={saveContract.bind(null, dealRef, row.id)}
                    submitLabel="Save contract"
                  />
                  {row.signed_on === null ? (
                    <RecordForm
                      title="Mark the contract as signed"
                      openLabel="Mark contract as signed"
                      fields={[
                        {
                          name: "signed_on",
                          label: "Deed signed on",
                          type: "date",
                          required: true,
                        },
                        {
                          name: "signed_deed_url",
                          label: "Signed deed (Drive)",
                          type: "url",
                        },
                      ]}
                      base={row.updated_at}
                      action={signContract.bind(null, dealRef, row.id)}
                      submitLabel="Save as signed deed"
                    />
                  ) : null}
                  {row.status === "draft" ? (
                    <ActionButton
                      label="Make contract active"
                      action={activateContract.bind(
                        null,
                        dealRef,
                        row.id,
                        row.updated_at,
                      )}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          );
        })
      )}
      {access.editsContracts && deal.brand_id !== null ? (
        <>
          <Muted>
            Until the deal is active, a fee, a pricing model, performance terms,
            a date or a number of months other than the approved one clears the
            approval of the SOW. Once the SOW is signed, the deal cannot move to
            onboarding or active until the contract matches again, or a new SOW
            version is approved and signed. Taking the contract off or
            cancelling it does not change that. The Business Head and the
            Founder are told.
          </Muted>
          <Muted>
            Enter the fee on the contract first, then add its services. Without
            a fee on the contract its services add up, so each one you save is a
            new total that they are told about. Services that add up to more
            than the fee count as the price.
          </Muted>
          <RecordForm
            title="New contract"
            openLabel="Add a contract"
            fields={contractFields()}
            initial={{ pricing_model: "retainer" }}
            adds
            action={saveContract.bind(null, dealRef, null)}
            submitLabel="Add contract"
          />
        </>
      ) : null}
    </Section>
  );
}
