import { type AppRole, roleLabel } from "@/lib/enums";

/**
 * Who reads the audit log (docs/04 §3): the Founder and the Business Head every
 * entry but an unfinished review about themselves, the Portal Admin those of
 * the configuration tables. The one place in the panel that says so, and UI
 * only: the policy audit_log_select decides every row (G-04).
 */
export const AUDIT_READERS = [
  "founder",
  "business_head",
  "portal_admin",
] as const satisfies readonly AppRole[];

export function readsAudit(role: AppRole): boolean {
  return (AUDIT_READERS as readonly AppRole[]).includes(role);
}

/** "the Founder and the Portal Admin", for a sentence. */
export function auditReadersText(): string {
  const names = AUDIT_READERS.map((role) => `the ${roleLabel(role)}`);
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
