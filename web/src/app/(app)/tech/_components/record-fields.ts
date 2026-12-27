import { isoToIstLocal } from "@/app/(app)/calendar/_lib/schema";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import type { Defect, Evaluation, Incident, Release } from "../_lib/data";
import type { Severity } from "../_lib/model";
import type { FieldSpec } from "./TechForm";

/**
 * The fields of each record's form, new or stored. The Team Lead's columns
 * (spec "filled by") are offered to the lead side only; the database refuses
 * them from anyone else.
 */
export interface FieldContext {
  /** private.leads_tech_project: the lead side of the project. */
  lead: boolean;
  /** People who can open the project. */
  fixers: Option[];
  releases: Option[];
  hours: readonly { severity: Severity; hours: number }[];
  /** Today and now in India, as the date and time fields hold them. */
  today: string;
  now: string;
}

const NO_SECRETS = "No passwords, keys or client logins.";
const severities = ENUM_VALUES.severity.map((s) => ({
  id: s as string,
  label: enumLabel("severity", s),
}));

function fixTimes(hours: FieldContext["hours"]): string {
  if (hours.length === 0)
    return "It sets the day the defect is to be fixed by.";
  const parts = hours.map(
    (h) => `${enumLabel("severity", h.severity).toLowerCase()} ${h.hours}`,
  );
  return `Time to fix, in working hours: ${parts.join(", ")}.`;
}

/** The people offered, with the one stored kept in the list even when they can no longer be named. */
function withStored(
  options: Option[],
  id: string | null,
  label: string | undefined,
): Option[] {
  return !id || options.some((o) => o.id === id)
    ? options
    : [{ id, label: label ?? "The current one" }, ...options];
}

export function defectFields(c: FieldContext, row?: Defect): FieldSpec[] {
  const title: FieldSpec = {
    name: "title",
    label: "What goes wrong",
    value: row?.title,
    hint: NO_SECRETS,
    required: true,
  };
  const severity: FieldSpec = {
    name: "severity",
    label: "Severity",
    type: "select",
    value: row?.severity,
    empty: row ? undefined : "Choose a severity",
    options: severities,
    hint: fixTimes(c.hours),
    required: true,
  };
  const reported: FieldSpec = {
    name: "reported_on",
    label: "Reported on",
    type: "date",
    value: row?.reported_on ?? c.today,
    max: c.today,
    required: true,
  };
  const owner: FieldSpec = {
    name: "owner_id",
    label: "Fixer (optional)",
    type: "select",
    value: row?.owner_id ?? "",
    empty: "Nobody yet",
    options: withStored(c.fixers, row?.owner_id ?? null, row?.owner?.name),
    hint: c.lead
      ? "People who can open the project and have signed in at least once."
      : "Take it yourself, or leave it for the Team Lead to give out.",
  };
  if (!row) return [title, severity, reported, owner];
  if (!c.lead) return [title];
  if (row.status === "open") return [title, severity, reported, owner];
  return [
    title,
    owner,
    ...(row.resolved_on
      ? [
          {
            name: "resolved_on",
            label: "Fixed on",
            type: "date",
            value: row.resolved_on,
            max: c.today,
            required: true,
          } as const,
        ]
      : []),
  ];
}

export function releaseFields(c: FieldContext, row?: Release): FieldSpec[] {
  return [
    { name: "version", label: "Version", value: row?.version, required: true },
    {
      name: "released_at",
      label: "Released at (India time)",
      type: "datetime-local",
      value: row ? isoToIstLocal(row.released_at) : c.now,
      max: c.now,
      required: true,
    },
    {
      name: "notes",
      label: "What shipped (optional)",
      type: "textarea",
      value: row?.notes ?? "",
      hint: NO_SECRETS,
    },
    ...(row && c.lead
      ? [
          {
            name: "rolled_back",
            label: "Rolled back",
            type: "checkbox",
            value: row.rolled_back ? "on" : "",
            hint: "Whether it caused an incident comes from the incidents that name it.",
          } as const,
        ]
      : []),
  ];
}

export function incidentFields(c: FieldContext, row?: Incident): FieldSpec[] {
  const times: FieldSpec[] = [
    {
      name: "started_at",
      label: "Started at (India time)",
      type: "datetime-local",
      value: row ? isoToIstLocal(row.started_at) : c.now,
      max: c.now,
      required: true,
    },
    {
      name: "restored_at",
      label: "Restored at (India time, empty while it is not)",
      type: "datetime-local",
      value: row?.restored_at ? isoToIstLocal(row.restored_at) : "",
      max: c.now,
    },
  ];
  const severity: FieldSpec = {
    name: "severity",
    label: "Severity",
    type: "select",
    value: row?.severity,
    empty: row ? undefined : "Choose a severity",
    options: severities,
    required: true,
  };
  if (!c.lead)
    return row ? (row.restored_at ? [] : times) : [severity, ...times];
  return [
    severity,
    ...times,
    {
      name: "cause",
      label: "Root cause (optional)",
      type: "textarea",
      value: row?.cause ?? "",
      hint: NO_SECRETS,
    },
    {
      name: "release_id",
      label: "Release that caused it (optional)",
      type: "select",
      value: row?.release_id ?? "",
      empty: "None named",
      options: withStored(
        c.releases,
        row?.release_id ?? null,
        row?.release?.version,
      ),
    },
  ];
}

export function evaluationFields(
  c: FieldContext,
  row?: Evaluation,
): FieldSpec[] {
  if (row && !c.lead) return [];
  return [
    {
      name: "metric",
      label: "Metric",
      value: row?.metric,
      hint: "For example accuracy, groundedness or task success. Use the same name each time.",
      required: true,
    },
    {
      name: "value",
      label: "Result",
      type: "number",
      value: row ? String(row.value) : "",
      required: true,
    },
    ...(c.lead
      ? [
          {
            name: "target",
            label: "Target (optional)",
            type: "number",
            value: row?.target != null ? String(row.target) : "",
            hint: row
              ? undefined
              : "Left empty, it takes the target of this metric's latest run.",
          } as const,
        ]
      : []),
    {
      name: "run_at",
      label: "Run at (India time)",
      type: "datetime-local",
      value: row ? isoToIstLocal(row.run_at) : c.now,
      max: c.now,
      required: true,
    },
    {
      name: "release_id",
      label: "Release (optional)",
      type: "select",
      value: row?.release_id ?? "",
      empty: "None named",
      options: withStored(
        c.releases,
        row?.release_id ?? null,
        row?.release?.version,
      ),
    },
  ];
}
