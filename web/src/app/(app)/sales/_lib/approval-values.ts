import { humanizeEnumValue } from "@/lib/enums";
import { formatDate, formatRupees, MISSING } from "@/lib/format";

/**
 * What an approver approves, as the database hands it out and gets it back
 * unchanged (`seen`). Every key is shown, also one this page has no wording
 * for yet, so nobody approves a value that was not on the screen.
 */
export type Seen = Record<string, unknown>;

export interface ApprovalRow {
  key: string;
  label: string;
  /** One line per entry; service lines have several. */
  lines: string[];
  /** Set for http(s) links only. */
  href?: string;
  /** The contract is not at the price or the term on this screen. */
  warn?: boolean;
}

const LABELS: Readonly<Record<string, string>> = {
  version: "SOW version",
  proposal_version: "Price from proposal version",
  value: "Total value",
  monthly_value: "Monthly value",
  monthly_fee: "Monthly fee",
  one_time_fee: "One-time fee",
  contract_monthly_fee: "Monthly fee on the contract",
  contract_one_time_fee: "One-time fee on the contract",
  contract_fee_differs: "Contract fee against the price",
  contract_pricing: "Pricing on the contract",
  contract_pricing_differs: "Contract pricing against the proposal",
  start_on: "Start date",
  end_on: "End date",
  term_months: "Term",
  contract_terms: "Term on the contract",
  contract_term_differs: "Contract term against the SOW",
  services: "Services",
  service: "Service",
  items: "Deliverables",
  contract_services: "Services in the contract",
  file_url: "File",
  reporting_cadence: "Reporting",
  sent_on: "Sent on",
  quantity_per_month: "A month",
  below_billing_rule: "Billing minimum",
};

const MONEY = /(^|_)(value|fee|amount|total|price|paise)$/;
const DATE = /_on$/;
/** The contract's keys: what an empty one means, and what a difference means. */
const CONTRACT: Readonly<Record<string, { none: string; differs?: string }>> = {
  contract_monthly_fee: { none: "No contract fee yet" },
  contract_one_time_fee: { none: "No contract fee yet" },
  contract_terms: { none: "No contract yet" },
  contract_pricing: { none: "No contract yet" },
  contract_pricing_differs: {
    none: "No contract yet",
    differs:
      "Different: the contract earns on performance, the proposal states a fixed price",
  },
  contract_fee_differs: {
    none: "No contract fee yet",
    differs: "Different: the contract fee is not the price of the proposal",
  },
  contract_term_differs: {
    none: "No contract yet",
    differs:
      "Different: the contract does not have the dates and months of the SOW and the proposal",
  },
};

function labelOf(key: string): string {
  return LABELS[key] ?? humanizeEnumValue(key.replace(/_(id|url)$/, ""));
}

/** Performance terms as words, such as "rate: 10, basis: ad_spend_pct". Null when there are none. */
export function performanceText(terms: unknown): string | null {
  if (terms === null || terms === undefined || terms === "") return null;
  if (typeof terms !== "object") return String(terms);
  const parts = Object.entries(terms as Seen).map(
    ([key, value]) =>
      `${key.replace(/_/g, " ")}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`,
  );
  return parts.length > 0 ? parts.join(", ") : null;
}

function pricingText(pricing: Seen): string {
  const terms = performanceText(pricing.performance_terms);
  return (
    humanizeEnumValue(String(pricing.pricing_model)) +
    (terms ? `, performance terms ${terms}` : "")
  );
}

/** One contract's term, such as "1 Feb 2027 to 31 Jan 2028, 12 months". */
function termText(term: Seen): string {
  const day = (value: unknown, missing: string) =>
    typeof value === "string" ? formatDate(value, { year: "always" }) : missing;
  const months = term.term_months;
  return [
    `${day(term.start_on, "no start date")} to ${day(term.end_on, "no end date")}`,
    typeof months === "number"
      ? text("term_months", months, {})
      : "months not set",
  ].join(", ");
}

export type Names = Readonly<Record<string, string>>;

function text(key: string, value: unknown, names: Names): string {
  const contract = CONTRACT[key];
  if (contract) {
    if (
      value === null ||
      value === undefined ||
      (Array.isArray(value) && value.length === 0)
    )
      return contract.none;
    if (contract.differs && typeof value === "boolean")
      return value ? contract.differs : "No difference";
    if (key === "contract_terms" && typeof value === "object")
      return termText(value as Seen);
    if (key === "contract_pricing" && typeof value === "object")
      return pricingText(value as Seen);
  }
  if (key === "below_billing_rule") {
    if (value === true) return "Below the minimum";
    if (value === false) return "At or above the minimum";
    return "No price yet";
  }
  if (value === null || value === undefined || value === "") {
    if (MONEY.test(key)) return "No price yet";
    if (/url$/.test(key)) return "No file yet";
    return MISSING;
  }
  if (typeof value === "number") {
    if (MONEY.test(key) && Number.isSafeInteger(value))
      return formatRupees(value);
    if (key === "term_months") return `${value} month${value === 1 ? "" : "s"}`;
    return String(value);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") {
    if (DATE.test(key) && /^\d{4}-\d{2}-\d{2}$/.test(value))
      return formatDate(value, { year: "always" });
    return names[value] ?? value;
  }
  if (Array.isArray(value)) {
    return value.length === 0
      ? "None"
      : value.map((item) => text("", item, names)).join(", ");
  }
  return Object.entries(value as Seen)
    .filter(([, inner]) => inner !== null && inner !== "")
    .map(([name, inner]) => `${labelOf(name)}: ${text(name, inner, names)}`)
    .join(" · ");
}

/** The values as rows, in a steady order: price, term, services, dates, file first. */
export function approvalRows(seen: Seen, names: Names = {}): ApprovalRow[] {
  const order = Object.keys(LABELS);
  const rank = (key: string) => {
    const at = order.indexOf(key);
    return at === -1 ? order.length : at;
  };
  return Object.keys(seen)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((key) => {
      const value = seen[key];
      const objects =
        Array.isArray(value) &&
        value.some((item) => typeof item === "object" && item !== null);
      return {
        key,
        label: labelOf(key),
        lines: objects
          ? (value as unknown[]).map((item) => text(key, item, names))
          : [text(key, value, names)],
        href:
          typeof value === "string" && /^https?:\/\//i.test(value)
            ? value
            : undefined,
        warn: value === true && CONTRACT[key]?.differs !== undefined,
      };
    });
}

/** The keys whose shown text differs, to mark them after a change. */
export function changedKeys(
  before: Seen,
  after: Seen,
  names: Names = {},
): string[] {
  const was = new Map(
    approvalRows(before, names).map((row) => [row.key, row.lines.join("\n")]),
  );
  return approvalRows(after, names)
    .filter((row) => was.get(row.key) !== row.lines.join("\n"))
    .map((row) => row.key);
}
