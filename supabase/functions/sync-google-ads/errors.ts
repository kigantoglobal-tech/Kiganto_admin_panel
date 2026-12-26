// Google Ads errors to what the runner does (P3-T03, docs/08 "Google Ads API"). Google names its errors. The
// framework stores a provider's number, so ours is made from Google's own list: the field of GoogleAdsError.ErrorCode
// times 100 plus the enum's value (1 request, 5 query, 9 authorization, 10 internal, 11 quota, 17 authentication,
// 66 header). Google's text is never read or kept: it can hold an account.

import { type Classify, type LostStatus, SyncError } from "../_shared/connector.ts";

/** The sign-in is refused: nothing on this connection works. */
const REFUSED = {
  AUTHENTICATION_ERROR: 1702,
  GOOGLE_ACCOUNT_DELETED: 1709,
  GOOGLE_ACCOUNT_COOKIE_INVALID: 1710,
  NOT_ADS_USER: 1714,
  OAUTH_TOKEN_INVALID: 1715,
  OAUTH_TOKEN_EXPIRED: 1716,
  OAUTH_TOKEN_DISABLED: 1717,
  OAUTH_TOKEN_REVOKED: 1718,
  OAUTH_TOKEN_HEADER_INVALID: 1719,
  TWO_STEP_VERIFICATION_NOT_ENROLLED: 1723,
  ADVANCED_PROTECTION_NOT_ENROLLED: 1724,
  GOOGLE_ACCOUNT_AUTHENTICATION_FAILED: 1725,
};
/** We cannot read this account. */
const NO_ACCESS = {
  INVALID_CUSTOMER_ID: 116,
  REQUESTED_METRICS_FOR_MANAGER: 559,
  USER_PERMISSION_DENIED: 902,
  INVALID_LOGIN_CUSTOMER_ID_SERVING_CUSTOMER_ID_COMBINATION: 911,
  ACCESS_DENIED_FOR_ACCOUNT_TYPE: 925,
  CUSTOMER_NOT_FOUND: 1708,
};
/** Nobody can: it is not set up, cancelled or suspended. */
const CLOSED = {
  INCOMPLETE_SIGNUP: 908,
  CUSTOMER_NOT_ENABLED: 924,
  ACTION_NOT_PERMITTED_FOR_SUSPENDED_ACCOUNT: 928,
};
/** Our Google Cloud project or our settings. Never an account's fault, so no account's status changes. */
const OURS = {
  UNSUPPORTED_VERSION: 138,
  CLOUD_PROJECT_NOT_FOUND: 139,
  PROJECT_DISABLED: 905,
  MISSING_TOS: 909,
  SERVICE_ACCESS_DENIED: 912,
  CLOUD_PROJECT_NOT_UNDER_ORGANIZATION: 927,
  CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION: 932,
  ORGANIZATION_NOT_RECOGNIZED: 1726,
  ORGANIZATION_NOT_APPROVED: 1727,
  INVALID_LOGIN_CUSTOMER_ID: 6603,
};
const LIMIT = {
  RESOURCE_EXHAUSTED: 1102,
  RESOURCE_TEMPORARILY_EXHAUSTED: 1104,
  EXCESSIVE_SHORT_TERM_QUERY_RESOURCE_CONSUMPTION: 1105,
  EXCESSIVE_LONG_TERM_QUERY_RESOURCE_CONSUMPTION: 1106,
};
const BAD_MOMENT = { INTERNAL_ERROR: 1002, TRANSIENT_ERROR: 1004, DEADLINE_EXCEEDED: 1005 };

/** The code of a fault that we see before Google would say it. */
export const faultCode = (name: keyof typeof NO_ACCESS | keyof typeof OURS): string =>
  `google.${({ ...NO_ACCESS, ...OURS } as Record<string, number>)[name]}`;

/** A quota error that names no wait: the daily limit. The next run asks again, not this one: every try counts too. */
const QUOTA_WAIT_MS = 60_000;

type Json = Record<string, unknown>;
const part = (v: unknown): Json => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Json) : {});
const parts = (v: unknown): Json[] => (Array.isArray(v) ? v.map(part) : []);

/** The names of a GoogleAdsFailure's errors, and the longest wait they ask for. searchStream sends it in a list. */
function failure(body: unknown): { names: string[]; waitMs: number | null } {
  const error = part((Array.isArray(body) ? parts(body).find((b) => b.error) : part(body))?.error);
  const errors = parts(error.details).flatMap((detail) => parts(detail.errors));
  const waits = errors.map((e) => /^(\d{1,7})(?:\.\d+)?s$/.exec(String(part(part(e.details).quotaErrorDetails).retryDelay)));
  return {
    names: errors.flatMap((e) => Object.values(part(e.errorCode)).map(String)),
    waitMs: waits.reduce<number | null>((most, w) => (w ? Math.max(most ?? 0, (Number(w[1]) + 1) * 1000) : most), null),
  };
}

/** What a refusal of this query says about the account. */
export interface Says {
  /** It is the question about the account itself. */
  account?: boolean;
  /** The account's own status said already that it is cancelled, suspended or closed. */
  closed?: boolean;
}

/**
 * Only the question about the account itself says whether we have access to it; a refusal further on is a fault to
 * look at, not a lost account, unless the account is closed by its own status and Google repeats that. A 403 without a name we know marks no account either: Google also says 403
 * when the project may not use the API.
 */
export const classify = ({ account = false, closed = false }: Says): Classify => (status, body, headers) => {
  const { names, waitMs } = failure(body);
  const codeIn = (list: Record<string, number>): string | null => {
    const name = names.find((n) => Object.hasOwn(list, n));
    return name === undefined ? null : `google.${list[name]}`;
  };
  const lost = (state: LostStatus, sure: boolean) => (sure ? { status: state } : {});
  const found = (list: Record<string, number>, make: (code: string) => SyncError): SyncError | null => {
    const code = codeIn(list);
    return code === null ? null : make(code);
  };
  const limited = (code: string) => {
    const after = Number(headers.get("retry-after") ?? NaN) * 1000;
    return new SyncError("rate_limit", code, { retryAfterMs: waitMs ?? (after >= 0 ? after : QUOTA_WAIT_MS) });
  };
  return found(NO_ACCESS, (code) => new SyncError("target", code, lost("access_removed", account))) ??
    found(CLOSED, (code) => new SyncError("target", code, lost("disconnected", account || closed))) ??
    found(OURS, (code) => new SyncError("target", code)) ??
    found(REFUSED, (code) => new SyncError("auth", code)) ??
    found(LIMIT, limited) ??
    found(BAD_MOMENT, (code) => new SyncError("retry", code)) ??
    (status === 429 ? limited("http_429") : status === 403 ? new SyncError("target", "http_403") : null);
};

/**
 * The token endpoint: a 4xx is about the key itself (revoked, deleted, wrong), so nothing on the connection works. It
 * says 400 for most of them; stored as http_401, "the token was refused", because http_400 is also a query that Google
 * did not understand, and that is no reason to make a new key.
 */
export const classifyToken: Classify = (status) =>
  status >= 400 && status < 500 && ![408, 425, 429].includes(status) ? new SyncError("auth", "http_401") : null;
