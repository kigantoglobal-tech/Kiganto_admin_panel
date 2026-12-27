import type { NextRequest } from "next/server";
import { handleApply } from "../_lib/routes";

// POST /admin/imports/apply: apply a checked import with the same file again
// (P1-T18). handleApply checks the origin and runs requireMe() first.
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  return handleApply(request);
}
