// Timeout and retry for calls that are safe to repeat (backend-engineer rule: 15 s timeout, 3 retries
// with backoff). Used for the database RPCs of dispatch and digest. Sends to push, email and WhatsApp
// are not retried in the run: the database schedules their retries (delivery.backoff, at most 4 tries).

export const CALL_TIMEOUT_MS = 15_000;

export async function withRetry<T>(
  attempt: (signal: AbortSignal) => Promise<T>,
  options: {
    tries?: number;
    timeoutMs?: number;
    baseMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<T> {
  const tries = options.tries ?? 4;
  const timeoutMs = options.timeoutMs ?? CALL_TIMEOUT_MS;
  const baseMs = options.baseMs ?? 500;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let lastError: unknown;
  for (let i = 0; i < tries; i += 1) {
    try {
      return await attempt(AbortSignal.timeout(timeoutMs));
    } catch (error) {
      lastError = error;
      if (i < tries - 1) await sleep(baseMs * 2 ** i);
    }
  }
  throw lastError;
}
