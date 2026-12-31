import type { BrandCardRow } from "@/components/home/data";
import { type AppRole, type EnumValue, enumLabel } from "@/lib/enums";
import { formatRupees } from "@/lib/format";
import { SAVED_BEFORE_RULE } from "@/lib/once";
import { isTop } from "@/lib/top";
import { BRANCHES, type Branch, shortName } from "@/lib/units";

/**
 * The Brands page, pure parts: who sees what of the commercial side, what a
 * brand buys, what it pays, and where a pitch stands (docs/02 F3, F4; docs/04
 * §3 note 24). The database decides; this only leaves out what would be empty.
 */

// ------------------------------------------------------------------- access

export interface MatrixAccess {
  /** "all": what each team does, fees and pitches. "branches": the four branches only, no fee and no pitch. */
  sees: "all" | "branches";
  /** Only the brands this person is the Account Manager of. */
  managed: boolean;
  /** May log a pitch (service_pitches_insert). */
  logs: boolean;
}

/** The cross-sell matrix. Null: not of this role. */
export function matrixAccess(role: AppRole): MatrixAccess | null {
  if (isTop(role) || role === "sales_head")
    return { sees: "all", managed: false, logs: true };
  if (role === "account_manager")
    return { sees: "all", managed: true, logs: true };
  // Reads contracts, fees and pitches, and logs none.
  if (role === "finance") return { sees: "all", managed: false, logs: false };
  // No contracts, fees or pitches; the branches stand on every brand card too.
  if (role === "sales_ops")
    return { sees: "branches", managed: false, logs: false };
  return null;
}

/** Whether "nobody buys it" can be said of the company, and not only of the brands this person opens. */
export function seesEveryBrand(role: AppRole): boolean {
  return (
    isTop(role) ||
    role === "sales_head" ||
    role === "finance" ||
    role === "sales_ops"
  );
}

// ----------------------------------------------------------------- services

export interface CatalogueService {
  id: string;
  code: string;
  name: string;
  active: boolean;
  department: { id: string; code: string } | null;
  unit: string | null;
}

/** The columns of the matrix: departments.code, with the branch and the short word over the column. */
export const COLUMNS: readonly {
  department: string;
  unit: Branch;
  head: string;
  /** What is pitched, in a sentence. */
  name: string;
}[] = [
  {
    department: "social_media",
    unit: "agency",
    head: "Social",
    name: "Social media",
  },
  {
    department: "performance_ads",
    unit: "agency",
    head: "Ads",
    name: "Performance ads",
  },
  { department: "seo", unit: "agency", head: "SEO", name: "SEO" },
  {
    department: "influencer",
    unit: "agency",
    head: "Influencers",
    name: "Influencers",
  },
  {
    department: "studio",
    unit: "studio",
    head: "Studio",
    name: "Kiganto Studio",
  },
  { department: "ai", unit: "ai_studio", head: "AI", name: "Kiganto AI" },
  { department: "tech", unit: "tech", head: "Tech", name: "Kiganto Tech" },
];

export function columnName(department: string | null): string {
  return (
    COLUMNS.find((column) => column.department === department)?.name ??
    "A service"
  );
}

/** A row of contract_services_public. */
export interface ContractLine {
  contract_id: string;
  brand_id: string | null;
  service_id: string;
  start_on: string | null;
  end_on: string | null;
  monthly_fee: number | null;
  one_time_fee: number | null;
}

/** A row of contracts_public. */
export interface Contract {
  id: string;
  brand_id: string;
  status: EnumValue<"contract_status">;
  start_on: string;
  end_on: string | null;
  monthly_fee: number | null;
  one_time_fee: number | null;
}

/** What a brand buys of one team. */
export interface Bought {
  service: CatalogueService;
  /** Null: it runs today. Else why it does not: "Paused", "Contract in draft", "Starts later". */
  waits: string | null;
}

export interface BrandFees {
  /** A month, over everything that runs today; null when no monthly fee is recorded. */
  monthly: number | null;
  /** Running lines or contracts with no fee of any kind recorded. */
  missing: number;
  /** By branch; null: it runs, but its share of the fee is not recorded. */
  units: Partial<Record<Branch, number | null>>;
}

export interface BrandFacts {
  bought: Bought[];
  fees: BrandFees;
}

const before = (day: string | null, today: string) =>
  day !== null && day < today;
const after = (day: string | null, today: string) =>
  day !== null && day > today;

/**
 * What one brand buys and pays, from its contracts and their lines. A fee
 * counts as in private.home_fees_on: what runs today, each contract with the
 * higher of its own fee and the sum of its lines. A contract that has ended or
 * was cancelled is not there at all.
 */
export function brandFacts(
  brandId: string,
  contracts: readonly Contract[],
  lines: readonly ContractLine[],
  services: ReadonlyMap<string, CatalogueService>,
  today: string,
): BrandFacts {
  const bought = new Map<string, Bought>();
  const units = new Map<Branch, number | null>();
  let monthly: number | null = null;
  let missing = 0;
  for (const contract of contracts) {
    if (
      contract.brand_id !== brandId ||
      contract.status === "ended" ||
      contract.status === "cancelled" ||
      before(contract.end_on, today)
    )
      continue;
    const mine = lines.filter(
      (line) => line.contract_id === contract.id && !before(line.end_on, today),
    );
    const contractWaits =
      contract.status === "draft"
        ? "Contract in draft"
        : contract.status === "paused"
          ? "Paused"
          : after(contract.start_on, today)
            ? "Starts later"
            : null;
    const running: ContractLine[] = [];
    for (const line of mine) {
      const waits =
        contractWaits ?? (after(line.start_on, today) ? "Starts later" : null);
      if (waits === null) running.push(line);
      const service = services.get(line.service_id);
      if (!service) continue;
      const known = bought.get(service.id);
      if (!known || (known.waits !== null && waits === null))
        bought.set(service.id, { service, waits });
    }
    if (contractWaits !== null) continue;

    const noContractFee =
      contract.monthly_fee === null && contract.one_time_fee === null;
    const ofLines = running.reduce((sum, l) => sum + (l.monthly_fee ?? 0), 0);
    const rest = Math.max((contract.monthly_fee ?? 0) - ofLines, 0);
    if (
      contract.monthly_fee !== null ||
      running.some((line) => line.monthly_fee !== null)
    )
      monthly = (monthly ?? 0) + ofLines + rest;
    missing +=
      running.length === 0
        ? Number(noContractFee)
        : noContractFee
          ? running.filter(
              (l) => l.monthly_fee === null && l.one_time_fee === null,
            ).length
          : 0;

    // The share of a branch: known when every line of it says so, or when the whole contract is of one branch.
    const branches = new Set(
      running.map((line) => services.get(line.service_id)?.unit ?? null),
    );
    for (const { code } of BRANCHES) {
      if (!branches.has(code)) continue;
      const own = running.filter(
        (line) => services.get(line.service_id)?.unit === code,
      );
      const sum = own.reduce((all, l) => all + (l.monthly_fee ?? 0), 0);
      const unsaid = own.some(
        (l) => l.monthly_fee === null && l.one_time_fee === null,
      );
      const open =
        branches.size === 1 ? noContractFee && unsaid : rest > 0 || unsaid;
      const share = open ? null : branches.size === 1 ? sum + rest : sum;
      const known = units.get(code);
      units.set(
        code,
        share === null || known === null ? null : (known ?? 0) + share,
      );
    }
  }
  return {
    bought: [...bought.values()].sort((a, b) =>
      a.service.name.localeCompare(b.service.name),
    ),
    fees: { monthly, missing, units: Object.fromEntries(units) },
  };
}

/** The branches whose monthly fee is under the minimum. Paid once, not by the month: nothing to compare. */
export function underMinimum(
  fees: BrandFees,
  minimum: number,
): { unit: Branch; fee: number }[] {
  return BRANCHES.flatMap(({ code }) => {
    const fee = fees.units[code];
    return fee && fee < minimum ? [{ unit: code, fee }] : [];
  });
}

/** "Studio ₹25,000". */
export const unitFee = (unit: Branch, fee: number): string =>
  `${shortName(unit)} ${formatRupees(fee, { paise: "never" })}`;

/**
 * How many client brands buy each service today (services.id). Somebody who
 * reads no contracts does not know which of them have ended: a line counts for
 * them only when its branch works for the brand today, as its card says.
 */
export function buyers(
  cards: readonly Pick<BrandCardRow, "id" | "kind" | "units">[],
  lines: readonly ContractLine[],
  services: ReadonlyMap<string, CatalogueService>,
  facts: ReadonlyMap<string, BrandFacts> | null,
  today: string,
): Map<string, number> {
  const brands = new Map<string, Set<string>>();
  const add = (service: string, brand: string) =>
    brands.set(service, (brands.get(service) ?? new Set()).add(brand));
  const clients = new Map(
    cards.filter((card) => card.kind === "client").map((c) => [c.id, c]),
  );
  for (const line of lines) {
    const card = line.brand_id ? clients.get(line.brand_id) : undefined;
    if (!card) continue;
    const read = facts?.get(card.id);
    if (read) {
      if (
        read.bought.some(
          (b) => b.service.id === line.service_id && b.waits === null,
        )
      )
        add(line.service_id, card.id);
      continue;
    }
    const unit = services.get(line.service_id)?.unit;
    if (
      unit &&
      card.units.includes(unit) &&
      !before(line.end_on, today) &&
      !after(line.start_on, today)
    )
      add(line.service_id, card.id);
  }
  return new Map([...brands].map(([id, set]) => [id, set.size]));
}

// ------------------------------------------------------------------ pitches

export interface Pitch {
  id: string;
  brand_id: string;
  brand: { name: string; slug: string } | null;
  /** departments.code. */
  department: string | null;
  /** The one service that was offered; null: the team's work in general. */
  service: string | null;
  pitched_by: string;
  pitcher: string | null;
  pitched_on: string;
  outcome: EnumValue<"pitch_outcome">;
  answered_by: string | null;
  outcome_at: string | null;
  note: string | null;
}

/** Newest first; of one day the one logged last. The reads come in this order. */
export function pitchOf(
  pitches: readonly Pitch[],
  brandId: string,
  department: string,
): Pitch | null {
  const mine = pitches.filter(
    (p) =>
      p.brand_id === brandId &&
      p.department === department &&
      p.outcome !== "cancelled",
  );
  return mine.find((p) => p.outcome === "waiting") ?? mine[0] ?? null;
}

/** May set or correct the outcome (service_pitches_update): the two at the top, and whoever logged it. */
export function changesPitch(
  me: { role: AppRole; personId: string },
  pitch: Pick<Pitch, "pitched_by" | "outcome">,
): boolean {
  return (
    pitch.outcome !== "cancelled" &&
    (isTop(me.role) ||
      (matrixAccess(me.role)?.logs === true &&
        pitch.pitched_by === me.personId))
  );
}

/** Waiting ones first, then the newest. */
export function inLogOrder(pitches: readonly Pitch[]): Pitch[] {
  return [
    ...pitches.filter((p) => p.outcome === "waiting"),
    ...pitches.filter((p) => p.outcome !== "waiting"),
  ];
}

export const outcomeWord = (outcome: Pitch["outcome"]): string =>
  outcome === "cancelled"
    ? "Logged by mistake"
    : enumLabel("pitch_outcome", outcome);

/** Plain words for a refused write. Only the database's own messages are matched (G-06). */
export function pitchErrorMessage(
  error: { code?: string | null; message?: string | null } | null,
): string {
  const text = error?.message ?? "";
  if (SAVED_BEFORE_RULE[0].test(text)) return SAVED_BEFORE_RULE[1];
  if (error?.code === "23505")
    return "Already pitched, no answer yet. It is in the pitch log.";
  if (/cancelled pitch does not change/.test(text))
    return "This pitch was taken back as logged by mistake. Log a new one.";
  if (/on or after the day it was made/.test(text))
    return "Choose today or an earlier day.";
  if (/not made before the brand came to us/.test(text))
    return "Choose a day since this brand is with us.";
  if (/Our own brands are not pitched to/.test(text))
    return "This is one of our own brands. A pitch is for a client.";
  if (/Choose a team that sells a service/.test(text))
    return "This service is not sold any more. Choose another one.";
  if (error?.code === "42501")
    return "You cannot do this. A pitch is logged by the Founder, the Business Head, the Head of Sales or the brand's Account Manager, and changed by whoever logged it.";
  return "This could not be saved. Try again in a moment.";
}

// ------------------------------------------------------------------- access

/** The brand somebody asks for: the end of a link, or the name written the way the panel makes an address of it. */
export function brandReference(typed: string): string {
  const link = /\/brands\/([A-Za-z0-9][A-Za-z0-9_-]*)/.exec(typed);
  if (link) return link[1];
  return typed
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60)
    .replace(/-$/, "");
}

// ------------------------------------------------------------ billing rules

/** The two parts of settings.billing_rules, in paise. */
export const MONTHLY = "min_monthly_per_category_paise";
export const DEED = "min_per_deed_paise";

/** Null: not set, or not read. A part that is not set is null too. */
export function readRules(
  value: unknown,
): { monthly: number | null; deed: number | null } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const part = (name: string) => {
    const amount = (value as Record<string, unknown>)[name];
    return typeof amount === "number" ? amount : null;
  };
  return { monthly: part(MONTHLY), deed: part(DEED) };
}
