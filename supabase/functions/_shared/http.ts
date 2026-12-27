// Outcomes of one outside call, shared by the channel adapters (push, email, WhatsApp).
// detail is a short code (http_429, timeout, network, mock, ...), never a response body: bodies can echo
// addresses or tokens, and the code goes into notifications.*_detail and sync_runs.error.

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface SendResult {
  ok: boolean;
  /** Worth trying again later (rate limit, server error, timeout, network). */
  retry: boolean;
  detail: string | null;
}

export const SEND_TIMEOUT_MS = 15_000;

/** 2xx ok; 408, 425, 429 and 5xx retry; any other status fails for good. */
export function fromStatus(status: number): SendResult {
  if (status >= 200 && status < 300) return { ok: true, retry: false, detail: null };
  const retry = status === 408 || status === 425 || status === 429 || status >= 500;
  return { ok: false, retry, detail: `http_${status}` };
}

/**
 * POST with a timeout. A timeout or network error becomes a retryable result, never an exception. So does a
 * redirect: these addresses never send one, and following it could carry a token to another host.
 */
export async function post(
  fetchFn: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number = SEND_TIMEOUT_MS,
): Promise<{ status: number } | SendResult> {
  try {
    const res = await fetchFn(url, { ...init, method: "POST", redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    // Drain the body so the connection is released; its content is never logged or stored.
    await res.body?.cancel().catch(() => {});
    return { status: res.status };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return {
      ok: false,
      retry: true,
      detail: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network",
    };
  }
}

/** A request's body, or null as soon as it is larger than `limit`, whatever Content-Length says. */
export async function readBody(req: Request, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(req.headers.get("content-length") ?? "0") > limit) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
