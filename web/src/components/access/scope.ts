/** The record named in the query, if any: one brand slug or one project code. */
export function requestedScope(
  query: Record<string, string | string[] | undefined>,
): { scopeType: "brand" | "project"; reference: string } | null {
  for (const scopeType of ["brand", "project"] as const) {
    const value = query[scopeType];
    if (
      typeof value === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value)
    ) {
      return { scopeType, reference: value };
    }
  }
  return null;
}

/** The /no-access link for a record the person cannot open. */
export function noAccessHref(
  scopeType: "brand" | "project",
  reference: string,
): string {
  return `/no-access?${scopeType}=${encodeURIComponent(reference)}`;
}
