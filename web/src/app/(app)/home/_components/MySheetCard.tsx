import { CircleAlert, ExternalLink, Sheet } from "lucide-react";
import { HomeSection, NotLoaded } from "@/components/home/parts";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate, formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import {
  isSheetLink,
  parseErrors,
  sheetStatusText,
} from "@/app/(app)/people/_components/SheetStep.schema";
import { MySheetCreate } from "./MySheetCard.Create";

/**
 * My Google Sheet on Home (P1-T22, docs/02 F28): the person's own sheet, its
 * link, when it was last read, and the red cells to fix with the reason in
 * plain words. When the sheet is theirs to make, the "Create my Google Sheet"
 * button. Read as the person (RLS: their own sheet and rows). Nothing shows
 * for someone without a sheet.
 */

export const RED_ROWS_SHOWN = 10;

export interface MySheetData {
  sheet: {
    id: string;
    status: string | null;
    setup_by: string | null;
    url: string | null;
    last_synced_at: string | null;
    rows_synced: number;
    rows_invalid: number;
    make_requested_at: string | null;
  };
  labels: Record<string, string>;
  red: {
    id: string;
    sheet_row: number | null;
    row_date: string | null;
    errors: { col_key: string; message: string; raw?: string }[];
  }[];
}

export async function loadMySheet(
  personId: string,
): Promise<MySheetData | null | "error"> {
  const supabase = await createClient();
  const ws = await supabase
    .from("work_sheets_public")
    .select(
      "id, status, setup_by, url, last_synced_at, rows_synced, rows_invalid, make_requested_at",
    )
    .eq("person_id", personId)
    .neq("status", "archived")
    .limit(1);
  if (ws.error) return "error";
  const s = ws.data?.[0];
  if (!s || !s.id) return null;
  const [cols, red] = await Promise.all([
    supabase
      .from("work_sheet_columns")
      .select("col_key, label")
      .eq("work_sheet_id", s.id),
    supabase
      .from("work_sheet_rows")
      .select("id, sheet_row, row_date, errors")
      .eq("work_sheet_id", s.id)
      .eq("status", "invalid")
      .order("sheet_row")
      .limit(RED_ROWS_SHOWN),
  ]);
  if (cols.error || red.error) return "error";
  return {
    sheet: {
      id: s.id,
      status: s.status,
      setup_by: s.setup_by,
      url: s.url,
      last_synced_at: s.last_synced_at,
      rows_synced: s.rows_synced ?? 0,
      rows_invalid: s.rows_invalid ?? 0,
      make_requested_at: s.make_requested_at,
    },
    labels: Object.fromEntries(
      (cols.data ?? []).map((c) => [c.col_key, c.label]),
    ),
    red: (red.data ?? []).map((r) => ({
      id: r.id,
      sheet_row: r.sheet_row,
      row_date: r.row_date,
      errors: parseErrors(r.errors),
    })),
  };
}

export function MySheetView({ data }: { data: MySheetData }) {
  const { sheet, red, labels } = data;
  const mine =
    sheet.status === "pending" &&
    sheet.setup_by === "joiner" &&
    sheet.make_requested_at === null;
  return (
    <HomeSection
      id="my-sheet"
      title="My Google Sheet"
      description="One row a day. A good row counts as that day's daily update."
    >
      <div
        className="flex flex-col gap-2"
        data-sheet-state={sheet.status ?? ""}
      >
        <p className="flex items-center gap-2 text-sm">
          <Sheet aria-hidden="true" className="size-4 shrink-0" />
          {sheetStatusText(
            sheet.status,
            sheet.setup_by,
            sheet.make_requested_at !== null,
          )}
          .
        </p>
        {mine ? <MySheetCreate /> : null}
        {sheet.url && isSheetLink(sheet.url) ? (
          <a
            href={sheet.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline"
          >
            Open my Google Sheet
            <ExternalLink aria-hidden="true" className="size-3.5" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
        {sheet.status !== "pending" ? (
          <p className="text-muted-foreground text-sm">
            {sheet.last_synced_at
              ? `Last read ${formatDateTime(sheet.last_synced_at)}: ${sheet.rows_synced} rows.`
              : "Not read yet."}
          </p>
        ) : null}
        {sheet.rows_invalid > 0 ? (
          <div className="flex flex-col gap-1" data-red-rows="">
            <p className="text-destructive flex items-center gap-1.5 text-sm font-medium">
              <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
              {sheet.rows_invalid === 1
                ? "1 row has a red cell. Fix it in the sheet; it is read again within 15 minutes."
                : `${sheet.rows_invalid} rows have red cells. Fix them in the sheet; they are read again within 15 minutes.`}
            </p>
            <ul className="flex flex-col gap-0.5 text-sm">
              {red.flatMap((r) =>
                r.errors.map((e) => (
                  <li key={`${r.id}-${e.col_key}`}>
                    Row {r.sheet_row ?? "?"}
                    {r.row_date ? ` (${formatDate(r.row_date)})` : ""},{" "}
                    {labels[e.col_key] ?? e.col_key}: {e.message}
                    {e.raw ? ` (you typed "${e.raw}")` : ""}
                  </li>
                )),
              )}
            </ul>
          </div>
        ) : null}
      </div>
    </HomeSection>
  );
}

export async function MySheetCard() {
  const me = await requireMe();
  const data = await loadMySheet(me.person.id);
  if (data === null) return null;
  if (data === "error")
    return (
      <HomeSection id="my-sheet" title="My Google Sheet">
        <NotLoaded what="Your Google Sheet" />
      </HomeSection>
    );
  return <MySheetView data={data} />;
}
