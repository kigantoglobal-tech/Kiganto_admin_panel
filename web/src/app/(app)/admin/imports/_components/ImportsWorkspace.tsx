"use client";

import {
  CircleCheck,
  Download,
  FileUp,
  Info,
  LoaderCircle,
  Play,
  TriangleAlert,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { Button, buttonVariants } from "@/components/ui/button";
import { humanizeEnumValue } from "@/lib/enums";
import { formatDateTime, formatRupees } from "@/lib/format";
import { answerOr } from "@/lib/keep-typed";
import { cn } from "@/lib/utils";
import { cancelImport } from "../actions";
import type { ImportsAccess } from "../_lib/access";
import {
  type ErrorCode,
  type HistoryRow,
  type Import,
  type ImportStatus,
  MAX_BODY_BYTES,
  MAX_CSV_CHARS,
  type Problem,
  type Template,
} from "../_lib/contract";
import { csvDataUrl, templateCsv } from "../_lib/csv";
import { errorText } from "../_lib/messages";
import { postImport } from "./client-api";
import { ImportHistory } from "./ImportHistory";
import { ProblemsTable } from "./ProblemsTable";

/**
 * /admin/imports (P1-T18): choose a sheet, download its template, upload a
 * CSV, check it, apply the same file when every row passed, and see and
 * cancel past imports.
 *
 * The function keeps no files, so the checked text is kept here, by import
 * id, until it is applied. After a reload the page asks for the file again.
 * Every call goes to this app's own route handlers, which call the function
 * as the person; RLS decides who may load what.
 */

export interface ImportsWorkspaceProps {
  access: Exclude<ImportsAccess, "none">;
  /** The sheets this person may load, in load order; null when the templates could not be loaded. */
  sheets: Template[] | null;
  history: HistoryRow[] | null;
  meId: string;
  /** The history holds every import, not only the person's own (Founder, Business Head, Portal Admin). */
  everyImport?: boolean;
  /** The server's time when the page was rendered (ISO), for "stalled" and the year in dates. */
  now: string;
}

type Step = "check" | "apply" | "cancel";

interface Current {
  fileName: string;
  phase: "checking" | "applying" | "done";
  step: Step;
  import?: Import;
  /** The checked text of this ready import is kept here, so Apply can send it. */
  canApply?: boolean;
  error?: {
    code: ErrorCode;
    status?: ImportStatus;
    retryAfterSeconds?: number;
  };
}

interface Kept {
  csv: string;
  fileName: string;
}

const FIELD =
  "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-3 text-sm outline-none focus-visible:ring-3 disabled:opacity-50";

export function sheetLabel(sheet: string): string {
  return `${humanizeEnumValue(sheet)} (${sheet}.csv)`;
}

/**
 * Failed applies after which the import is still ready and the checked file
 * still applies as it is (round 2 contract): the page keeps the file text.
 */
const KEEPS_FILE: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "rate_limited",
  "import_busy",
  "apply_not_finished",
]);

function rowsText(count: number | null): string {
  if (count === null) return "rows";
  return `${count.toLocaleString("en-IN")} ${count === 1 ? "row" : "rows"}`;
}

export function ImportsWorkspace({
  access,
  sheets,
  history,
  meId,
  everyImport = false,
  now,
}: ImportsWorkspaceProps) {
  const router = useRouter();
  const ids = useId();
  const nowDate = new Date(now);
  const [sheet, setSheet] = useState<string>(sheets?.[0]?.sheet ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [current, setCurrent] = useState<Current | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const kept = useRef(new Map<string, Kept>());
  const pendingApply = useRef<HistoryRow | null>(null);
  const reapplyInput = useRef<HTMLInputElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const working =
    current?.phase === "checking" || current?.phase === "applying";
  const template = sheets?.find((item) => item.sheet === sheet) ?? null;
  const offered = (name: string) => sheets?.some((s) => s.sheet === name);

  useEffect(() => {
    if (current?.phase === "done") resultHeading.current?.focus();
  }, [current]);

  /** The file's text, within the function's limits. An empty file goes on: the function records why it failed. */
  async function readFile(
    chosen: File,
  ): Promise<{ text: string } | { error: ErrorCode }> {
    if (chosen.size > MAX_BODY_BYTES) return { error: "file_too_large" };
    try {
      const text = await chosen.text();
      return text.length > MAX_CSV_CHARS
        ? { error: "file_too_large" }
        : { text };
    } catch {
      return { error: "bad_request" };
    }
  }

  async function check(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    if (!template) {
      setFormError("Choose a sheet.");
      return;
    }
    if (!file) {
      setFormError("Choose a CSV file to check.");
      return;
    }
    setFormError(null);
    const fileName = file.name;
    setCurrent({ fileName, phase: "checking", step: "check" });
    const read = await readFile(file);
    if ("error" in read) {
      setCurrent({
        fileName,
        phase: "done",
        step: "check",
        error: { code: read.error },
      });
      return;
    }
    const csv = read.text;
    const outcome = await postImport("/admin/imports/validate", {
      sheet: template.sheet,
      file_name: fileName,
      csv,
    });
    if (outcome.ok && outcome.import.status === "ready") {
      kept.current.set(outcome.import.id, { csv, fileName });
    }
    finish(fileName, "check", outcome);
  }

  function finish(
    fileName: string,
    step: Step,
    outcome: Awaited<ReturnType<typeof postImport>>,
  ) {
    if (outcome.ok) {
      if (outcome.import.status !== "ready") {
        kept.current.delete(outcome.import.id);
      }
      setCurrent({
        fileName,
        phase: "done",
        step,
        import: outcome.import,
        canApply:
          outcome.import.status === "ready" &&
          kept.current.has(outcome.import.id),
      });
    } else {
      setCurrent({
        fileName,
        phase: "done",
        step,
        import: outcome.import,
        error: {
          code: outcome.error,
          status: outcome.status,
          retryAfterSeconds: outcome.retryAfterSeconds,
        },
      });
    }
    router.refresh();
  }

  async function apply(importId: string, text: Kept) {
    setNotice(null);
    setCurrent({ fileName: text.fileName, phase: "applying", step: "apply" });
    const outcome = await postImport("/admin/imports/apply", {
      import_id: importId,
      csv: text.csv,
    });
    if (!outcome.ok && !KEEPS_FILE.has(outcome.error)) {
      // A refused or unknown apply: the file must be chosen again.
      kept.current.delete(importId);
    }
    finish(text.fileName, "apply", outcome);
  }

  function applyFromHistory(row: HistoryRow) {
    const text = kept.current.get(row.id);
    if (text) {
      void apply(row.id, text);
      return;
    }
    pendingApply.current = row;
    reapplyInput.current?.click();
  }

  async function reapplyChosen(event: React.ChangeEvent<HTMLInputElement>) {
    const row = pendingApply.current;
    const chosen = event.target.files?.[0];
    event.target.value = "";
    pendingApply.current = null;
    if (!row || !chosen) return;
    const read = await readFile(chosen);
    if ("error" in read) {
      setCurrent({
        fileName: chosen.name,
        phase: "done",
        step: "apply",
        error: { code: read.error },
      });
      return;
    }
    await apply(row.id, { csv: read.text, fileName: chosen.name });
  }

  async function cancel(id: string, fileName: string) {
    setBusyId(id);
    setNotice(null);
    const result = await answerOr(cancelImport(id), () => ({
      ok: false as const,
      reason: "error" as const,
    }));
    setBusyId(null);
    if (result.ok) {
      kept.current.delete(id);
      setNotice({
        tone: "ok",
        text: `${fileName} was cancelled. Nothing was written.`,
      });
      if (current?.import?.id === id) setCurrent(null);
    } else {
      setNotice({
        tone: "error",
        text:
          result.reason === "not_cancellable"
            ? `${fileName} can no longer be cancelled. Its status has changed: see the history.`
            : `${fileName} could not be cancelled just now. Try again in a moment.`,
      });
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Imports</h1>
        <p className="text-muted-foreground max-w-3xl text-sm">
          Load records from a CSV file. Every row is checked first, with your
          own access; nothing is written until every row passes and you apply
          the file.
        </p>
      </div>

      <section aria-labelledby={`${ids}-load`} className="flex flex-col gap-4">
        <h2 id={`${ids}-load`} className="text-lg font-semibold">
          Load a file
        </h2>
        {access === "read" ? (
          <InfoBox>
            Your role can see the import history but not load files. HR loads
            people and their private details, Finance loads invoices and
            payments, and the Portal Admin loads the basic lists: units,
            departments, sectors, services and sign-in domains.
          </InfoBox>
        ) : sheets === null ? (
          <ErrorState
            className="mx-0"
            title="The import templates could not be loaded"
            description="The import service did not answer. Nothing was changed. Try again in a moment."
          />
        ) : sheets.length === 0 ? (
          <InfoBox>
            Your role may not load any sheet at the moment. Ask the Portal Admin
            if you need to.
          </InfoBox>
        ) : (
          <form
            onSubmit={(event) => void check(event)}
            className="bg-card flex flex-col gap-4 rounded-xl border p-4 md:p-5"
            noValidate
          >
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-sheet`} className="text-sm font-medium">
                  Sheet
                </label>
                <select
                  id={`${ids}-sheet`}
                  className={FIELD}
                  value={sheet}
                  disabled={working}
                  onChange={(event) => setSheet(event.target.value)}
                >
                  {sheets.map((item) => (
                    <option key={item.sheet} value={item.sheet}>
                      {sheetLabel(item.sheet)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${ids}-file`} className="text-sm font-medium">
                  CSV file
                </label>
                <input
                  id={`${ids}-file`}
                  type="file"
                  accept=".csv,text/csv"
                  disabled={working}
                  aria-describedby={formError ? `${ids}-form-error` : undefined}
                  onChange={(event) => {
                    setFile(event.target.files?.[0] ?? null);
                    setFormError(null);
                  }}
                  className={cn(
                    FIELD,
                    "file:text-foreground h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-transparent file:text-sm file:font-medium",
                  )}
                />
              </div>
            </div>

            {template ? (
              <div className="bg-surface-2 flex flex-col gap-2 rounded-lg p-3 text-sm">
                <p>
                  <span className="font-medium">Columns: </span>
                  <span className="font-mono text-xs break-words">
                    {template.columns.join(", ")}
                  </span>
                </p>
                {template.columns.includes("monthly_cost_inr") ? (
                  <p className="text-muted-foreground">
                    monthly_cost_inr is the full monthly cost of one person in
                    rupees: 85000 is {formatRupees(8_500_000)}. No commas or ₹
                    sign.
                  </p>
                ) : null}
                <div>
                  <a
                    href={csvDataUrl(templateCsv(template.columns))}
                    download={`${template.sheet}.csv`}
                    className={buttonVariants({
                      variant: "outline",
                      size: "sm",
                    })}
                  >
                    <Download aria-hidden="true" />
                    Download the {template.sheet}.csv template
                  </a>
                </div>
              </div>
            ) : null}

            <details className="text-sm">
              <summary className="text-link cursor-pointer font-medium">
                How to fill the file
              </summary>
              <ul className="text-muted-foreground mt-2 flex list-disc flex-col gap-1 pl-5">
                <li>
                  Keep the header row of the template. Columns the template does
                  not have are refused.
                </li>
                <li>Dates as YYYY-MM-DD. Times as YYYY-MM-DD HH:MM in IST.</li>
                <li>
                  Money in rupees in the columns ending in _inr: 35000.50 is{" "}
                  {formatRupees(3_500_050)}. No commas or ₹ sign.
                </li>
                <li>
                  Yes or no columns take true or false. Lists are separated by
                  ;.
                </li>
                <li>
                  Columns ending in _email, _slug or _code refer to another
                  record: a person by work email, a brand by slug, a unit or
                  department by code. contract_number and invoice_number name a
                  contract or an invoice by its number.
                </li>
                <li>
                  At most {rowsText(2_000)} ({rowsText(150)} for people) and
                  2,000,000 characters per file. Load sheets in the order of the
                  list: later sheets refer to earlier ones.
                </li>
                {offered("brand_members") ? (
                  <li>
                    Brands and brand members: only the Founder, the Business
                    Head and the Head of Sales add brands. The Digital Marketing
                    Head, the Operations Head and the Team Lead add people only
                    to brands that already have a contract with a service of
                    their unit or department, so until contracts are entered the
                    Business Head loads brand_members.csv.
                  </li>
                ) : null}
                {offered("contracts") ? (
                  <li>
                    Contracts of clients from before the panel: load
                    contracts.csv, then contract_services.csv. Each contract
                    needs its number and the status it has now. If it is active
                    or paused, give the end it has now, or leave the end and the
                    term empty when it runs on. GST and payment terms are taken
                    as the file has them; left out, they are 18 percent and 7
                    days. Clients whose contract came from a deal in the panel
                    are refused. Nobody gets a message. A mistake is corrected
                    on the brand&apos;s Billing tab.
                  </li>
                ) : null}
                {offered("sows") ? (
                  <li>
                    What those clients have signed: load sows.csv with one row
                    for each contract, then sow_items.csv with one row for each
                    thing you deliver and how many a month. Only for contracts
                    that were loaded from a file, and only what was signed
                    before that day. It counts from the day you load it: earlier
                    months are not opened. Until something is delivered on it, a
                    mistake can be taken back for 30 days, on the brand&apos;s
                    page under This month.
                  </li>
                ) : null}
                {offered("payments") ? (
                  <li>
                    Payments: name the invoice by its number, with the client
                    beside it. A payment with the same invoice, amount, date and
                    reference as one that is there is refused. Read what the
                    check asks before you apply: it cannot tell two payments
                    apart when one has no reference.
                  </li>
                ) : null}
                {offered("holidays") ? (
                  <li>
                    Holidays: one row for each day. A day that is on the list
                    already is refused, so leave it out.
                  </li>
                ) : null}
                <li>
                  Never put passwords, bank, card, PAN or Aadhaar numbers in any
                  file.
                </li>
              </ul>
            </details>

            {formError ? (
              <p
                id={`${ids}-form-error`}
                role="alert"
                className="text-status-critical text-sm"
              >
                {formError}
              </p>
            ) : null}

            <div>
              <Button type="submit" disabled={working}>
                <FileUp aria-hidden="true" />
                Check file
              </Button>
            </div>
          </form>
        )}

        <input
          ref={reapplyInput}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => void reapplyChosen(event)}
        />

        <div aria-live="polite">
          {current ? (
            <Result
              current={current}
              now={nowDate}
              headingRef={resultHeading}
              canApply={current.canApply === true}
              onApply={() => {
                const id = current.import?.id;
                const text = id ? kept.current.get(id) : undefined;
                if (id && text) void apply(id, text);
              }}
              onCancel={() => {
                if (current.import) {
                  void cancel(current.import.id, current.import.file_name);
                }
              }}
              busy={busyId !== null || working}
            />
          ) : null}
        </div>
      </section>

      <section
        aria-labelledby={`${ids}-history`}
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-1">
          <h2 id={`${ids}-history`} className="text-lg font-semibold">
            History
          </h2>
          <p className="text-muted-foreground text-sm">
            {access === "read"
              ? "Every import, newest first."
              : everyImport
                ? "Every import, newest first. You can apply or cancel your own. To apply a ready import after a reload, choose the same file again."
                : "Your imports, newest first. To apply a ready import after a reload, choose the same file again."}
          </p>
        </div>
        <div aria-live="polite">
          {notice ? (
            <p
              role={notice.tone === "error" ? "alert" : "status"}
              className={cn(
                "rounded-lg border px-3 py-2 text-sm",
                notice.tone === "error"
                  ? "text-status-critical border-status-critical/40"
                  : "text-status-ok border-status-ok/40",
              )}
            >
              {notice.text}
            </p>
          ) : null}
        </div>
        {history === null ? (
          <ErrorState
            className="mx-0"
            title="The import history could not be loaded"
            description="Nothing was changed. Try again in a moment."
          />
        ) : history.length === 0 ? (
          <EmptyState title="No imports yet" icon={FileUp}>
            Files you check show here with their status, row counts and when
            they were applied.
          </EmptyState>
        ) : (
          <ImportHistory
            rows={history}
            now={nowDate}
            actions={{
              canAct: access === "upload",
              meId,
              busyId: busyId ?? (working ? "working" : null),
              onApply: applyFromHistory,
              onCancel: (row) => void cancel(row.id, row.file_name),
            }}
          />
        )}
      </section>
    </div>
  );
}

function InfoBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-card text-muted-foreground flex items-start gap-3 rounded-xl border p-4 text-sm">
      <Info aria-hidden="true" className="text-link mt-0.5 size-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

function Result({
  current,
  now,
  headingRef,
  canApply,
  onApply,
  onCancel,
  busy,
}: {
  current: Current;
  now: Date;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  canApply: boolean;
  onApply: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  const heading = "text-base font-semibold outline-none";
  if (current.phase !== "done") {
    return (
      <div
        role="status"
        className="bg-card flex items-center gap-2 rounded-xl border p-4 text-sm"
      >
        <LoaderCircle
          aria-hidden="true"
          className="size-4 animate-spin motion-reduce:animate-none"
        />
        {current.phase === "checking"
          ? `Checking ${current.fileName}. Every row is tried with your access; this can take a minute for a large file.`
          : `Applying ${current.fileName}. Every row is checked again before anything is written.`}
      </div>
    );
  }

  const record = current.import;
  if (current.error) {
    const text = errorText(current.error.code, {
      step: current.step,
      status: current.error.status,
      retryAfterSeconds: current.error.retryAfterSeconds,
    });
    return (
      <div
        role="alert"
        className="bg-card border-status-critical/40 flex flex-col gap-3 rounded-xl border p-4"
      >
        <div className="flex items-start gap-3">
          <TriangleAlert
            aria-hidden="true"
            className="text-status-critical mt-0.5 size-5 shrink-0"
          />
          <div className="flex flex-col gap-1">
            <h3 ref={headingRef} tabIndex={-1} className={heading}>
              {current.fileName}: {text.title}
            </h3>
            <p className="text-muted-foreground text-sm">{text.detail}</p>
          </div>
        </div>
        {record && (record.errors ?? []).length > 0 ? (
          <ProblemsTable
            problems={record.errors ?? []}
            fileName={record.file_name}
          />
        ) : null}
      </div>
    );
  }

  if (!record) return null;
  const problems = record.errors ?? [];
  switch (record.status) {
    case "ready":
      return (
        <div className="bg-card border-status-ok/40 flex flex-col gap-3 rounded-xl border p-4">
          <div className="flex items-start gap-3">
            <CircleCheck
              aria-hidden="true"
              className="text-status-ok mt-0.5 size-5 shrink-0"
            />
            <div className="flex flex-col gap-1">
              <h3 ref={headingRef} tabIndex={-1} className={heading}>
                {record.file_name}: every row passed the check
              </h3>
              <p className="text-muted-foreground text-sm">
                {rowsText(record.rows_ok)} will be written when you apply, and
                nothing before that. Apply checks every row again and writes
                them all in one go, or none.
              </p>
            </div>
          </div>
          <Notes notes={problems} />
          <div className="flex flex-wrap gap-2">
            {canApply ? (
              <Button type="button" onClick={onApply} disabled={busy}>
                <Play aria-hidden="true" />
                Apply {rowsText(record.rows_ok)}
              </Button>
            ) : (
              <p className="text-muted-foreground text-sm">
                To apply it, use Apply in the history and choose the same file.
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={busy}
            >
              <X aria-hidden="true" />
              Cancel import
            </Button>
          </div>
        </div>
      );
    case "applied":
      return (
        <div className="bg-card border-status-ok/40 flex items-start gap-3 rounded-xl border p-4">
          <CircleCheck
            aria-hidden="true"
            className="text-status-ok mt-0.5 size-5 shrink-0"
          />
          <div className="flex flex-col gap-1">
            <h3 ref={headingRef} tabIndex={-1} className={heading}>
              {record.file_name}: {rowsText(record.rows_ok)} written
            </h3>
            <p className="text-muted-foreground text-sm">
              Applied{" "}
              {formatDateTime(record.applied_at, { now, missing: "just now" })},
              in one go.
            </p>
            <Notes notes={problems} />
          </div>
        </div>
      );
    case "failed":
      return (
        <div className="bg-card border-status-critical/40 flex flex-col gap-3 rounded-xl border p-4">
          <div className="flex items-start gap-3">
            <TriangleAlert
              aria-hidden="true"
              className="text-status-critical mt-0.5 size-5 shrink-0"
            />
            <div className="flex flex-col gap-1">
              <h3 ref={headingRef} tabIndex={-1} className={heading}>
                {record.file_name}: nothing was written
              </h3>
              <p className="text-muted-foreground text-sm">
                {record.rows_total === null
                  ? "The file could not be checked."
                  : `${rowsText(record.rows_total)} checked: ${(record.rows_ok ?? 0).toLocaleString("en-IN")} passed, ${(record.rows_error ?? 0).toLocaleString("en-IN")} with problems.`}{" "}
                Fix the file and check it again: an import with problems is
                never applied.
              </p>
            </div>
          </div>
          {problems.length > 0 ? (
            <ProblemsTable problems={problems} fileName={record.file_name} />
          ) : null}
        </div>
      );
    case "cancelled":
    case "validating":
      return (
        <div className="bg-card flex items-start gap-3 rounded-xl border p-4">
          <Info
            aria-hidden="true"
            className="text-link mt-0.5 size-5 shrink-0"
          />
          <h3 ref={headingRef} tabIndex={-1} className={heading}>
            {record.status === "cancelled"
              ? `${record.file_name} was cancelled. Nothing was written.`
              : `${record.file_name} is still being checked. See the history.`}
          </h3>
        </div>
      );
  }
}

/**
 * What the check says about a file that passed: nothing is refused, but
 * somebody should look, such as services that do not add up to their
 * contract's fee.
 */
function Notes({ notes }: { notes: readonly Problem[] }) {
  if (notes.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium">Please look at this</p>
      <ul
        aria-label="Notes of the check"
        className="flex list-disc flex-col gap-1 pl-5"
      >
        {notes.map((note) => (
          <li key={note.message} className="break-words">
            {note.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
