import { z } from "zod";

// Shared by the signing Server Function (attachment-action.ts, which may
// export only async functions) and its tests.

/** Seconds a download link works (BUILD_PLAN P1-T10: short, chosen by the server). */
export const SIGNED_URL_SECONDS = 60;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Exactly the object names of the bucket's policies: thread/<thread>/<uuid>/<file> and chat/<chat>/<uuid>/<file>. */
export const pathSchema = z
  .string()
  .max(300)
  .regex(new RegExp(`^(?:thread|chat)/${UUID}/${UUID}/[^/]{1,200}$`));

export type SignResult =
  { status: "ok"; url: string } | { status: "denied" } | { status: "error" };
