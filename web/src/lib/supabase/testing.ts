// A stand-in for the REST API in unit tests (imported by *.test.ts only): it filters, orders and cuts rows as PostgREST
// does, and gives at most `maxRows` an answer, whatever was asked for. It understands only what the loaders use, and
// throws on anything else, so a test cannot pass on a filter that was passed over.

export type Row = Record<string, unknown>;

interface Order {
  column: string;
  ascending: boolean;
  nullsFirst: boolean;
}
export interface Asked {
  table: string;
  /** Rows the answer held. */
  rows: number;
  /** The longest `.in()` list, which stands in the address. */
  ids: number;
}

const compare = (a: unknown, b: unknown) =>
  a === b ? 0 : (a as string) < (b as string) ? -1 : 1;

/** `created_at.lt."x",and(created_at.eq."x",id.lt.y)`: the one shape used. */
function either(filter: string): (row: Row) => boolean {
  const found =
    /^(\w+)\.lt\."([^"]+)",and\((\w+)\.eq\."([^"]+)",(\w+)\.lt\.([\w-]+)\)$/.exec(
      filter,
    );
  if (!found) throw new Error(`testing: .or(${filter}) is not understood`);
  const [, a, before, b, at, c, id] = found;
  return (row) =>
    compare(row[a], before) < 0 || (row[b] === at && compare(row[c], id) < 0);
}

export function fakeRest(
  tables: Record<string, Row[]>,
  { maxRows = 1000 }: { maxRows?: number } = {},
) {
  const asked: Asked[] = [];
  const from = (table: string) => {
    if (!tables[table]) throw new Error(`testing: no table ${table}`);
    let rows = tables[table];
    const orders: Order[] = [];
    let window: [number, number] = [0, Infinity];
    let ids = 0;
    let counting = false;
    const answer = () => {
      // Only the number: `max_rows` does not touch it.
      if (counting) {
        asked.push({ table, rows: 0, ids });
        return { data: [], count: rows.length, error: null };
      }
      const sorted = [...rows].sort((a, b) => {
        for (const { column, ascending, nullsFirst } of orders) {
          const [x, y] = [a[column] ?? null, b[column] ?? null];
          if (x === null || y === null) {
            if (x !== y) return (x === null) === nullsFirst ? -1 : 1;
            continue;
          }
          const order = compare(x, y);
          if (order !== 0) return ascending ? order : -order;
        }
        return 0;
      });
      const data = sorted
        .slice(window[0], window[1] + 1)
        .slice(0, maxRows)
        .map(withEmbeds);
      asked.push({ table, rows: data.length, ids });
      return { data, count: null as number | null, error: null };
    };
    const keep = (test: (row: Row) => boolean) => {
      rows = rows.filter(test);
      return query;
    };
    // `alias:table(columns)`: the rows of another table that point here, as `thread_id`. One whose table the test did
    // not give is left out, as a record the person cannot read is.
    const embeds = new Map<
      string,
      {
        table: string;
        tests: [string, unknown][];
        order?: Order;
        limit: number;
      }
    >();
    const withEmbeds = (row: Row): Row => {
      const out = { ...row };
      for (const [alias, e] of embeds) {
        const { column, ascending } = e.order ?? {
          column: "",
          ascending: true,
        };
        out[alias] = tables[e.table]
          .filter(
            (r) =>
              r.thread_id === row.id && e.tests.every(([c, v]) => r[c] === v),
          )
          .sort((a, b) => compare(a[column], b[column]) * (ascending ? 1 : -1))
          .slice(0, e.limit);
      }
      return out;
    };
    const embed = (alias: string) => {
      const found = embeds.get(alias);
      if (!found) throw new Error(`testing: ${alias} is not in the select`);
      return found;
    };
    const query = {
      select: (
        columns = "*",
        options: { count?: "exact"; head?: boolean } = {},
      ) => {
        if (options.head) counting = true;
        for (const [, alias, of] of columns.matchAll(/(\w+):(\w+)\(/g))
          if (tables[of])
            embeds.set(alias, { table: of, tests: [], limit: Infinity });
        return query;
      },
      eq: (c: string, v: unknown) => {
        const [alias, column] = c.split(".");
        if (!column) return keep((row) => row[c] === v);
        embed(alias).tests.push([column, v]);
        return query;
      },
      neq: (c: string, v: unknown) => keep((row) => row[c] !== v),
      not: (c: string, operator: string, v: string | null) => {
        if (operator === "is") return keep((row) => (row[c] ?? null) !== v);
        if (operator !== "in" || v === null)
          throw new Error(`testing: not ${operator}`);
        const left = new Set(v.slice(1, -1).split(","));
        return keep((row) => !left.has(row[c] as string));
      },
      is: (c: string, v: null) => keep((row) => (row[c] ?? null) === v),
      gte: (c: string, v: unknown) => keep((row) => compare(row[c], v) >= 0),
      lte: (c: string, v: unknown) => keep((row) => compare(row[c], v) <= 0),
      lt: (c: string, v: unknown) => keep((row) => compare(row[c], v) < 0),
      in: (c: string, list: readonly unknown[]) => {
        ids = Math.max(ids, list.length);
        const wanted = new Set(list);
        return keep((row) => wanted.has(row[c]));
      },
      filter: (c: string, operator: string, v: string) => {
        if (operator !== "in") throw new Error(`testing: filter ${operator}`);
        const list = v.slice(1, -1).split(",");
        ids = Math.max(ids, list.length);
        const wanted = new Set(list);
        return keep((row) => wanted.has(row[c] as string));
      },
      or: (filter: string) => keep(either(filter)),
      order: (
        column: string,
        options: {
          ascending?: boolean;
          nullsFirst?: boolean;
          referencedTable?: string;
        } = {},
      ) => {
        const ascending = options.ascending ?? true;
        if (options.referencedTable) {
          embed(options.referencedTable).order = {
            column,
            ascending,
            nullsFirst: !ascending,
          };
          return query;
        }
        orders.push({
          column,
          ascending,
          // As Postgres: nulls last going up, first going down.
          nullsFirst: options.nullsFirst ?? !ascending,
        });
        return query;
      },
      limit: (count: number, options: { referencedTable?: string } = {}) => {
        if (options.referencedTable) {
          embed(options.referencedTable).limit = count;
          return query;
        }
        window = [0, count - 1];
        return query;
      },
      range: (first: number, last: number) => {
        window = [first, last];
        return query;
      },
      maybeSingle: async () => {
        const { data } = answer();
        return { data: data[0] ?? null, error: null };
      },
      then: <T, F = never>(
        done?:
          ((value: ReturnType<typeof answer>) => T | PromiseLike<T>) | null,
        failed?: ((reason: unknown) => F | PromiseLike<F>) | null,
      ) => Promise.resolve().then(answer).then(done, failed),
    };
    return query;
  };
  return { from, asked, tables };
}
