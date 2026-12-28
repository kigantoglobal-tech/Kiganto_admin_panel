/**
 * Money, date and time formatting for the panel (G-08, G-09, G-10).
 *
 * - Money arrives as whole paise: `number` (PostgREST sends `bigint` columns as
 *   JSON numbers) or `bigint`. It is never turned into a float: every step works
 *   on integers or digit strings. Rupees are shown with Indian grouping (₹1,25,000).
 * - Times arrive in UTC (`timestamptz` ISO strings or `Date`) and are shown in
 *   Asia/Kolkata. A date-only string ("2027-01-05", a `date` column) is a calendar
 *   day in India, so it is read as midnight IST.
 * - `null` and `undefined` are missing data. They render as the missing marker
 *   (or a label the caller passes, such as "data incomplete"), never as ₹0 or 0.
 * - Malformed input (a float for paise, an unparsable timestamp) is a bug in the
 *   caller and throws a `RangeError`, so it is never shown as a wrong value.
 */

/** Default text for a missing value. Callers pass a label instead where a word helps. */
export const MISSING = "—";

/** The G-10 wording for missing data, so every page says it the same way. */
export const MISSING_LABEL = {
  update: "Update not submitted",
  incomplete: "data incomplete",
  notReviewed: "not reviewed",
} as const;

/** One full stop, not two, where a sentence ends with a name that has its own: "Account Manager Dev S." */
export const oneStop = (text: string): string =>
  text.replace(/(?<!\.)\.\.(?!\.)/g, ".");

/** After a day ("28 Dec 18:30", "Mon 28 Dec, 11:00") or "cut-off": only the times the rules of the database write. */
const RULE_CLOCK =
  /(?<=\b\d{1,2} [A-Z][a-z]{2},? |\bcut-off )([01]\d|2[0-3]):([0-5]\d)\b/g;

/**
 * A sentence of the alert rules as the panel writes: "6:30 pm" for 18:30, and
 * one full stop after "Dev S.". The database keeps its own words
 * (alerts.at_text), so this is only for showing.
 */
export const ruleText = (text: string): string =>
  oneStop(
    text.replace(RULE_CLOCK, (_, hour: string, minute: string) => {
      const h = Number(hour);
      return `${h % 12 === 0 ? 12 : h % 12}:${minute} ${h < 12 ? "am" : "pm"}`;
    }),
  );

// ---------------------------------------------------------------- money

/** Whole paise. `number` must be a safe integer. */
export type Paise = number | bigint;

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const HUNDRED = BigInt(100);
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
/** 1 lakh rupees in paise. */
const LAKH_PAISE = BigInt(10_000_000);
/** 1 crore rupees in paise. */
const CRORE_PAISE = BigInt(1_000_000_000);

function toBigPaise(value: Paise): bigint {
  if (typeof value === "bigint") return value;
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Money must be whole paise, got ${value}`);
  }
  return BigInt(value);
}

/** Divides a non-negative amount and rounds half up. */
function divRound(value: bigint, divisor: bigint): bigint {
  return (value + divisor / TWO) / divisor;
}

/** Groups a string of digits the Indian way: 1,25,000 and 1,23,45,67,890. */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${head},${digits.slice(-3)}`;
}

export interface MoneyOptions {
  /**
   * How paise are shown:
   * - `"auto"` (default): only when the amount is not whole rupees (₹1,25,000 and ₹1,25,000.50);
   * - `"always"`: always two decimals, for invoices and payments (₹1,25,000.00);
   * - `"never"`: rounded half away from zero to whole rupees, for tables and totals.
   */
  paise?: "auto" | "always" | "never";
  /** Text for a missing value. Default {@link MISSING}. */
  missing?: string;
}

/** Paise as rupees with Indian grouping and the ₹ sign, e.g. ₹1,25,000. */
export function formatRupees(
  value: Paise | null | undefined,
  options: MoneyOptions = {},
): string {
  if (value === null || value === undefined) return options.missing ?? MISSING;
  const mode = options.paise ?? "auto";
  const amount = toBigPaise(value);
  const negative = amount < ZERO;
  const abs = negative ? -amount : amount;

  let rupees = abs / HUNDRED;
  let paise = abs % HUNDRED;
  if (mode === "never") {
    if (paise * TWO >= HUNDRED) rupees += ONE;
    paise = ZERO;
  }
  const showPaise = mode === "always" || (mode === "auto" && paise !== ZERO);
  const text = `₹${groupIndian(rupees.toString())}${
    showPaise ? `.${paise.toString().padStart(2, "0")}` : ""
  }`;
  return negative && (rupees !== ZERO || paise !== ZERO) ? `-${text}` : text;
}

/**
 * Short form for KPI tiles (docs/09 §1): ₹1.25L for lakhs, ₹2.5Cr for crores,
 * at most two decimals, rounded half up. Below 1 lakh it is the whole-rupee form
 * (₹45,000). The unit is chosen after rounding, so ₹99,999.50 shows as ₹1L and
 * ₹99,99,500 as ₹1Cr.
 */
export function formatRupeesCompact(
  value: Paise | null | undefined,
  options: Pick<MoneyOptions, "missing"> = {},
): string {
  if (value === null || value === undefined) return options.missing ?? MISSING;
  const amount = toBigPaise(value);
  const abs = amount < ZERO ? -amount : amount;
  if (divRound(abs, HUNDRED) * HUNDRED < LAKH_PAISE) {
    return formatRupees(amount, { paise: "never" });
  }

  // Hundredths of a lakh; crore once that rounds to 100 lakh or more.
  let hundredths = divRound(abs, LAKH_PAISE / HUNDRED);
  let unit = "L";
  if (hundredths >= HUNDRED * HUNDRED) {
    hundredths = divRound(abs, CRORE_PAISE / HUNDRED);
    unit = "Cr";
  }
  const whole = groupIndian((hundredths / HUNDRED).toString());
  const fraction = (hundredths % HUNDRED)
    .toString()
    .padStart(2, "0")
    .replace(/0+$/, "");
  const sign = amount < ZERO ? "-" : "";
  return `${sign}₹${whole}${fraction ? `.${fraction}` : ""}${unit}`;
}

/**
 * The shortest form, for a table with many amounts, as the prototype has it:
 * ₹52.8K for thousands (one decimal, rounded half up), then lakhs and crores
 * as {@link formatRupeesCompact}. Below ₹1,000 it is whole rupees.
 */
export function formatRupeesShort(
  value: Paise | null | undefined,
  options: Pick<MoneyOptions, "missing"> = {},
): string {
  if (value === null || value === undefined) return options.missing ?? MISSING;
  const amount = toBigPaise(value);
  const abs = amount < ZERO ? -amount : amount;
  if (divRound(abs, HUNDRED) < HUNDRED * BigInt(10))
    return formatRupees(amount, { paise: "never" });
  // Tenths of a thousand; from 100 thousand on it is a lakh.
  const tenths = divRound(abs, HUNDRED * HUNDRED);
  if (tenths >= HUNDRED * BigInt(10))
    return formatRupeesCompact(
      abs < LAKH_PAISE ? (amount < ZERO ? -LAKH_PAISE : LAKH_PAISE) : amount,
    );
  const rest = tenths % BigInt(10);
  return `${amount < ZERO ? "-" : ""}₹${tenths / BigInt(10)}${rest === ZERO ? "" : `.${rest}`}K`;
}

/**
 * Paise as a plain rupee string for form fields and CSV files (G-08): no sign
 * symbol, no grouping, and paise only when there are any ("125000", "125000.50").
 * {@link parseRupees} reads it back to the same paise.
 */
export function toRupeesString(value: Paise): string {
  const amount = toBigPaise(value);
  const abs = amount < ZERO ? -amount : amount;
  const paise = abs % HUNDRED;
  const text = `${abs / HUNDRED}${
    paise === ZERO ? "" : `.${paise.toString().padStart(2, "0")}`
  }`;
  return amount < ZERO ? `-${text}` : text;
}

const RUPEES_INPUT = /^(-)?\s*(?:₹|rs\.?)?\s*(\d[\d,]*)(?:\.(\d{1,2}))?$/i;
const INDIAN_GROUPS = /^\d{1,2}(,\d{2})*,\d{3}$/;
const WESTERN_GROUPS = /^\d{1,3}(,\d{3})+$/;

/**
 * Reads a rupee amount typed in a form or a CSV cell and returns whole paise,
 * using string and integer maths only. Accepts "125000", "1,25,000.50",
 * "125,000.5", "₹ 1,25,000", "Rs. 500" and a leading minus. Returns `null` for
 * anything else: empty text, more than two decimals, misplaced commas, letters,
 * exponents, or an amount too large to be a safe integer of paise.
 */
export function parseRupees(input: string): number | null {
  const match = RUPEES_INPUT.exec(input.trim());
  if (!match) return null;
  const [, minus, whole, decimals = ""] = match;
  if (
    whole.includes(",") &&
    !INDIAN_GROUPS.test(whole) &&
    !WESTERN_GROUPS.test(whole)
  ) {
    return null;
  }
  const abs =
    BigInt(whole.replace(/,/g, "")) * HUNDRED + BigInt(decimals.padEnd(2, "0"));
  if (abs > MAX_SAFE) return null;
  return minus && abs !== ZERO ? -Number(abs) : Number(abs);
}

// ---------------------------------------------------------------- time

export const IST_TIME_ZONE = "Asia/Kolkata";

/** A moment in time: a `Date`, a `timestamptz` ISO string, or a `date` string. */
export type Instant = Date | string;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** IST is UTC+05:30 all year (no daylight saving). Only used to read date-only strings. */
const IST_OFFSET = 330 * MINUTE;

// "2027-01-04T19:00:00Z", "2027-01-04T19:00:00.123456+00:00", "2027-01-04 19:00:00+00", "2027-01-05".
const ISO_INSTANT =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?))?$/i;

function zoneOffsetMs(zone: string): number {
  if (zone.toUpperCase() === "Z") return 0;
  const sign = zone.startsWith("-") ? -1 : 1;
  const digits = zone.slice(1).replace(":", "");
  const hours = Number(digits.slice(0, 2));
  const minutes = Number(digits.slice(2) || "0");
  if (hours > 23 || minutes > 59) return Number.NaN;
  return sign * (hours * HOUR + minutes * MINUTE);
}

/** Reads an {@link Instant} without `Date.parse`, so a string without a zone is never taken as local time. */
function toEpochMs(value: Instant): number {
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isNaN(ms)) throw new RangeError("Invalid Date");
    return ms;
  }
  const match = ISO_INSTANT.exec(value.trim());
  if (!match) {
    throw new RangeError(
      `Not an ISO timestamp with a zone or a date: "${value}"`,
    );
  }
  const [, y, mo, d, h, mi, s = "0", frac = "", zone] = match;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = h === undefined ? 0 : Number(h);
  const minute = mi === undefined ? 0 : Number(mi);
  const second = Number(s);
  const ms = Number(frac.slice(0, 3).padEnd(3, "0"));
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new RangeError(`Not a real date or time: "${value}"`);
  }
  const offset = zone === undefined ? IST_OFFSET : zoneOffsetMs(zone);
  if (Number.isNaN(offset)) {
    throw new RangeError(`Not a valid zone offset: "${value}"`);
  }
  return Date.UTC(year, month - 1, day, hour, minute, second, ms) - offset;
}

const IST_PARTS = new Intl.DateTimeFormat("en-IN", {
  timeZone: IST_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});

interface IstParts {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  /** 0 to 23. */
  hour: number;
  minute: number;
  /** 0 (Sunday) to 6. */
  weekday: number;
}

/** The wall-clock parts in Asia/Kolkata. Names are mapped here, not by ICU, so output is the same everywhere. */
function istParts(epochMs: number): IstParts {
  const parts: Record<string, number> = {};
  for (const part of IST_PARTS.formatToParts(epochMs)) {
    if (part.type !== "literal") parts[part.type] = Number(part.value);
  }
  const { year, month, day } = parts;
  return {
    year,
    month,
    day,
    hour: parts.hour % 24,
    minute: parts.minute,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

export interface DateOptions {
  /** Text for a missing value. Default {@link MISSING}. */
  missing?: string;
  /** "auto" (default) adds the year when it is not the current IST year. */
  year?: "auto" | "always" | "never";
  /** The current time, for tests. Default: now. */
  now?: Date;
}

export interface TimeOptions {
  /** Text for a missing value. Default {@link MISSING}. */
  missing?: string;
  /** Adds " IST" where the zone could be unclear, e.g. in emails or for people abroad. */
  zone?: boolean;
}

function dateText(p: IstParts, options: DateOptions): string {
  const text = `${WEEKDAYS[p.weekday]} ${p.day} ${MONTHS[p.month - 1]}`;
  const mode = options.year ?? "auto";
  const showYear =
    mode === "always" ||
    (mode === "auto" &&
      istParts((options.now ?? new Date()).getTime()).year !== p.year);
  return showYear ? `${text} ${p.year}` : text;
}

function timeText(p: IstParts, options: TimeOptions): string {
  const hour12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const minute = String(p.minute).padStart(2, "0");
  const text = `${hour12}:${minute} ${p.hour < 12 ? "am" : "pm"}`;
  return options.zone ? `${text} IST` : text;
}

/** The IST calendar date, e.g. "Wed 24 Dec" (docs/09 §1), with the year when it is not this year. */
export function formatDate(
  value: Instant | null | undefined,
  options: DateOptions = {},
): string {
  if (value === null || value === undefined) return options.missing ?? MISSING;
  return dateText(istParts(toEpochMs(value)), options);
}

/** The IST time, e.g. "6:00 pm", or "6:00 pm IST" with `zone`. */
export function formatTime(
  value: Instant | null | undefined,
  options: TimeOptions = {},
): string {
  if (value === null || value === undefined) return options.missing ?? MISSING;
  return timeText(istParts(toEpochMs(value)), options);
}

/** Date and time in IST, e.g. "Tue 5 Jan, 12:30 am". */
export function formatDateTime(
  value: Instant | null | undefined,
  options: DateOptions & TimeOptions = {},
): string {
  if (value === null || value === undefined) return options.missing ?? MISSING;
  const p = istParts(toEpochMs(value));
  return `${dateText(p, options)}, ${timeText(p, options)}`;
}

/**
 * The IST calendar day as "YYYY-MM-DD", for grouping by day (chat day
 * separators, "today" checks). It takes no missing value: there is no day to group by.
 */
export function istDateKey(value: Instant): string {
  const p = istParts(toEpochMs(value));
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/**
 * Time from `now` in plain words (G-14): "just now", "1 minute ago", "3 hours ago",
 * "2 days ago", "in 1 hour", "in 2 days". Counts whole elapsed units (rounded
 * down). From 7 days away it shows the date instead ("Wed 24 Dec").
 */
export function formatRelative(
  value: Instant | null | undefined,
  options: { missing?: string; now?: Date } = {},
): string {
  if (value === null || value === undefined) return options.missing ?? MISSING;
  const now = options.now ?? new Date();
  const diff = toEpochMs(value) - now.getTime();
  const abs = Math.abs(diff);
  const future = diff > 0;

  if (abs < MINUTE) return future ? "in under a minute" : "just now";
  if (abs >= 7 * DAY) return formatDate(value, { now });

  const [count, unit] =
    abs < HOUR
      ? [Math.floor(abs / MINUTE), "minute"]
      : abs < DAY
        ? [Math.floor(abs / HOUR), "hour"]
        : [Math.floor(abs / DAY), "day"];
  const amount = `${count} ${unit}${count === 1 ? "" : "s"}`;
  return future ? `in ${amount}` : `${amount} ago`;
}
