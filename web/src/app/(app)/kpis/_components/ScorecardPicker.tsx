import { Button } from "@/components/ui/button";
import { type AppRole, roleLabel } from "@/lib/enums";
import { INPUT } from "../../tasks/_components/fieldStyle";
import {
  type Scope,
  type ScorecardChoice,
  scopeKey,
  type ScopeType,
} from "../_lib/model";

const GROUPS: readonly { type: ScopeType; label: string }[] = [
  { type: "company", label: "Company" },
  { type: "unit", label: "Units" },
  { type: "department", label: "Departments" },
  { type: "person", label: "People" },
];

/** Whose scorecard: only those the viewer may open (public.kpi_scorecards). Works without JavaScript. */
export function ScorecardPicker({
  choices,
  current,
  currentName,
  finished,
}: {
  choices: readonly ScorecardChoice[];
  current: Scope | null;
  /** Its name when it is open; null when there is none to show. */
  currentName: string | null;
  finished: boolean;
}) {
  const open = current && currentName ? scopeKey(current) : "";
  // Somebody who left, or a closed department, is no choice but can be open by its link.
  const listed = choices.some(
    (c) => scopeKey({ type: c.scope_type, id: c.scope_id }) === open,
  );
  return (
    <form
      action="/kpis"
      aria-label="Whose scorecard"
      className="flex flex-wrap items-end gap-2"
    >
      {finished ? <input type="hidden" name="period" value="finished" /> : null}
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor="scorecard-of" className="text-sm font-medium">
          Scorecard of
        </label>
        <select
          key={open}
          id="scorecard-of"
          name="of"
          defaultValue={open}
          className={`${INPUT} max-w-full`}
        >
          {listed ? null : (
            <option value={open} disabled={open === ""}>
              {open === "" ? "Choose one" : currentName}
            </option>
          )}
          {GROUPS.map(({ type, label }) => {
            const options = choices.filter((c) => c.scope_type === type);
            return options.length === 0 ? null : (
              <optgroup key={type} label={label}>
                {options.map((c) => {
                  const value = scopeKey({ type, id: c.scope_id });
                  const role =
                    type === "person" && c.detail
                      ? ` (${roleLabel(c.detail as AppRole)})`
                      : "";
                  return (
                    <option key={value} value={value}>
                      {c.name}
                      {role}
                    </option>
                  );
                })}
              </optgroup>
            );
          })}
        </select>
      </div>
      <Button type="submit" variant="outline">
        Show
      </Button>
    </form>
  );
}
