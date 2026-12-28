/** The tabs of /people. Holidays has its own address, with the same row of tabs. */
export const PEOPLE_TABS = [
  { id: "directory", label: "Employee master", href: "/people" },
  { id: "joiners", label: "Joiners", href: "/people?tab=joiners" },
  { id: "leave", label: "Leave", href: "/people?tab=leave" },
  { id: "reviews", label: "Reviews", href: "/people?tab=reviews" },
  { id: "hr-requests", label: "HR requests", href: "/people?tab=hr-requests" },
  { id: "policies", label: "Policies", href: "/people?tab=policies" },
  { id: "holidays", label: "Holidays", href: "/people/holidays" },
] as const;
