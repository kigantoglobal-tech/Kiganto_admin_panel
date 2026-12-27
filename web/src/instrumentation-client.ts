/**
 * Runs in the browser before the app starts (Next.js instrumentation-client).
 *
 * zod tries `new Function` once to see whether it may build faster checks. The
 * content security policy refuses that (lib/security-headers.ts): zod carries
 * on without it, but the browser reports a violation. This tells zod not to
 * try. It is zod's own setting (`z.config({ jitless: true })`), set where zod
 * keeps it, so that pages without a form do not load zod for it.
 */
const store = globalThis as {
  __zod_globalConfig?: { jitless?: boolean };
};
store.__zod_globalConfig = { ...store.__zod_globalConfig, jitless: true };

export {};
