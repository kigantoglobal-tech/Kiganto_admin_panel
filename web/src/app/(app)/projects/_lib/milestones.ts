import { ENUM_VALUES, type EnumValue } from "@/lib/enums";

/** A status sent by a form, or null when it is not one. */
export function milestoneStatus(
  value: unknown,
): EnumValue<"milestone_status"> | null {
  return ENUM_VALUES.milestone_status.find((s) => s === value) ?? null;
}

/** An accepted or cancelled milestone is not accepted (again). */
export function canStillBeAccepted(
  status: EnumValue<"milestone_status">,
): boolean {
  return status !== "accepted" && status !== "cancelled";
}
