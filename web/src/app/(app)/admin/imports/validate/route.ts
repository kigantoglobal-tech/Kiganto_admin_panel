import type { NextRequest } from "next/server";
import { handleValidate } from "../_lib/routes";

// POST /admin/imports/validate: check a CSV as the signed-in person (P1-T18).
// handleValidate checks the origin and runs requireMe() first.
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  return handleValidate(request);
}
