/**
 * A unit that delivers work to clients: every one but Management and Shared
 * functions. The Operations Head oversees these by role (Q-35); the database
 * decides it, in private.works_for_clients.
 */
export function worksForClients(unitCode: string): boolean {
  return unitCode !== "management" && unitCode !== "shared";
}

/**
 * The branches of the company, with these names and in this order wherever a
 * branch is shown or offered (user decision, 28 Dec 2026): business_units.code,
 * the name people read and its icon in the menu (nav-icons.tsx). Kiganto Agency
 * has four parts, its departments.
 */
export const BRANCHES = [
  { code: "agency", name: "Kiganto Agency", icon: "Layers" },
  { code: "studio", name: "Kiganto Studio", icon: "Clapperboard" },
  { code: "ai_studio", name: "Kiganto AI", icon: "Bot" },
  { code: "tech", name: "Kiganto Tech", icon: "Cpu" },
] as const;
export type Branch = (typeof BRANCHES)[number]["code"];

export function isBranch(code: string): code is Branch {
  return BRANCHES.some((branch) => branch.code === code);
}
export function branchOf(code: Branch): (typeof BRANCHES)[number] {
  return BRANCHES.find((branch) => branch.code === code) as never;
}

/** "Agency" for Kiganto Agency: where the company's name is clear, as on a brand card. */
export const shortName = (code: Branch): string =>
  branchOf(code).name.replace("Kiganto ", "");

/** `departments.code` of the branches, in the order of the menu (private.menu_order has the same list). */
export const DELIVERY_DEPARTMENTS = [
  "social_media",
  "performance_ads",
  "seo",
  "influencer",
  "studio",
  "ai",
  "tech",
] as const;
export type DeliveryDepartment = (typeof DELIVERY_DEPARTMENTS)[number];

const placeOf = (code: string | null | undefined): number => {
  const at = (DELIVERY_DEPARTMENTS as readonly unknown[]).indexOf(code);
  return at < 0 ? DELIVERY_DEPARTMENTS.length : at;
};

/** Compares two department codes: the order of the menu; 0 for two that are not in it. */
export function menuOrder(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  return placeOf(a) - placeOf(b);
}

/** Departments in the order of the menu, then the others by name. A new list. */
export function inMenuOrder<
  T extends { code?: string | null; name: string | null },
>(departments: readonly T[]): T[] {
  return [...departments].sort(
    (a, b) =>
      menuOrder(a.code, b.code) || (a.name ?? "").localeCompare(b.name ?? ""),
  );
}
