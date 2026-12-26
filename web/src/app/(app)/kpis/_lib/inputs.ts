import spec from "./kpi-inputs.generated.json";

/**
 * What a KPI reads and who fills it, from the spec (docs/06). The file is
 * written by spec/spec.py, never by hand. Import it in server files only: it
 * holds every KPI.
 */
export interface KpiInput {
  table: string;
  column: string;
  meaning: string;
  filledBy: string[];
}

const COLUMNS = spec.columns as Record<
  string,
  { meaning: string; filled_by: string[] }
>;
const KPIS = spec.kpis as Record<string, string[]>;

export function inputsOf(code: string): KpiInput[] {
  return (KPIS[code] ?? []).flatMap((name) => {
    const [table, column] = name.split(".");
    const entry = COLUMNS[name];
    return entry
      ? [
          {
            table,
            column,
            meaning: entry.meaning,
            filledBy: entry.filled_by,
          },
        ]
      : [];
  });
}
