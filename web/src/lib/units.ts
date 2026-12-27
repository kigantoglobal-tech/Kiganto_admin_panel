/**
 * A unit that delivers work to clients: every one but Management and Shared
 * functions. The Operations Head oversees these by role (Q-35); the database
 * decides it, in private.works_for_clients.
 */
export function worksForClients(unitCode: string): boolean {
  return unitCode !== "management" && unitCode !== "shared";
}
