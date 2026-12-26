import type { EnumValue } from "@/lib/enums";

/** An accepted or cancelled milestone is not accepted (again). */
export function canStillBeAccepted(
  status: EnumValue<"milestone_status">,
): boolean {
  return status !== "accepted" && status !== "cancelled";
}
