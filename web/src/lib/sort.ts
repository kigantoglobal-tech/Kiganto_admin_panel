/**
 * The order of a list, in the address (docs/09 §3): ?sort=due, or ?sort=-due
 * the other way round. Only the columns a page names are taken.
 */
export interface Sort<K extends string> {
  key: K;
  down: boolean;
}

export function sortOf<K extends string>(
  asked: string | undefined,
  keys: readonly K[],
): Sort<K> | null {
  const down = asked?.startsWith("-") ?? false;
  const key = keys.find((k) => k === (down ? asked?.slice(1) : asked));
  return key ? { key, down } : null;
}

export function sortText<K extends string>(sort: Sort<K> | null): string {
  return sort ? `${sort.down ? "-" : ""}${sort.key}` : "";
}

/** What a press on a column head asks for: that column, and the other way round the second time. */
export function pressed<K extends string>(key: K, sort: Sort<K> | null) {
  return { key, down: sort?.key === key && !sort.down };
}

/** Sorts rows already read; what is missing stands last either way (G-10). */
export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: Sort<K>,
  value: (row: T, key: K) => string | number | null | undefined,
): T[] {
  const way = sort.down ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = value(a, sort.key) ?? null;
    const y = value(b, sort.key) ?? null;
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return typeof x === "number" && typeof y === "number"
      ? (x - y) * way
      : String(x).localeCompare(String(y), "en-IN") * way;
  });
}
