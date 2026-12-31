"use client";

import { Plus, Save, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { writesDailyUpdates } from "@/app/(app)/updates/_lib/access";
import {
  type Filled,
  FilledNotice,
  useFilled,
} from "@/app/(app)/people/_components/Filled";
import { Button } from "@/components/ui/button";
import { type AppRole, roleLabel } from "@/lib/enums";
import { answerOr, asMessage } from "@/lib/keep-typed";
import { saveRoleProfile } from "../actions";
import {
  editsKpis,
  editsHome,
  editsSetup,
  HOME_PAGES,
  JOINER_CATEGORIES,
  type JoinerItem,
  MAX_CAPACITY,
  MAX_DUE_DAYS,
  MAX_ITEMS,
  MAX_STEPS,
  OWNER_CODES,
  type ProfileAccess,
  type ProfileRow,
  ownerLabel,
  profileFromRow,
  profileProblem,
  type Step,
} from "../_lib/profile";

export interface KpiOption {
  code: string;
  name: string;
  role: AppRole | null;
  /** Set for a department scorecard KPI: added by department, not on the role profile. */
  department_code: string | null;
}

const field = "bg-background h-9 rounded-lg border px-2 disabled:opacity-60";

function toInt(value: string): number {
  return value.trim() === "" ? Number.NaN : Number(value);
}

/**
 * The editor for one role profile. Parts the person may not change are shown
 * read-only (the Portal Admin: everything but the home layout; the Founder,
 * the Business Head and HR: the home layout). The form checks the same rules
 * as the database before saving; the database still decides.
 */
export function RoleProfileEditor({
  access,
  row,
  kpis,
}: {
  access: Exclude<ProfileAccess, "none">;
  row: ProfileRow;
  kpis: KpiOption[];
}) {
  const filled = useFilled(row);
  return (
    <Editor key={filled.round} access={access} filled={filled} kpis={kpis} />
  );
}

function Editor({
  access,
  filled,
  kpis,
}: {
  access: Exclude<ProfileAccess, "none">;
  filled: Filled<ProfileRow>;
  kpis: KpiOption[];
}) {
  // What the fields were filled from; a refresh or a save does not refill them.
  const [profile] = useState(() => profileFromRow(filled.start));
  const [stale, setStale] = useState(false);
  const router = useRouter();
  const ids = { home: useId(), daily: useId(), capacity: useId() };
  const [homePage, setHomePage] = useState(profile.home_page);
  const [daily, setDaily] = useState(profile.daily_update_required);
  const [capacity, setCapacity] = useState(
    String(profile.capacity_points_per_week),
  );
  const [kpiCodes, setKpiCodes] = useState<string[]>(profile.default_kpi_codes);
  const [steps, setSteps] = useState<Step[]>(profile.get_started_steps);
  const [items, setItems] = useState<JoinerItem[]>(profile.joiner_items);
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [busy, startTransition] = useTransition();

  const setup = editsSetup(access);
  const kpisEditable = editsKpis(access);
  const roleName = roleLabel(profile.role);
  const kpiChoices = kpis.filter(
    (kpi) =>
      (kpi.role === profile.role && kpi.department_code === null) ||
      kpiCodes.includes(kpi.code),
  );

  function editStep(index: number, patch: Partial<Step>) {
    setSteps((list) =>
      list.map((step, i) => (i === index ? { ...step, ...patch } : step)),
    );
  }
  function editItem(index: number, patch: Partial<JoinerItem>) {
    setItems((list) =>
      list.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  }

  return (
    <form
      aria-label={`${roleName} role profile`}
      noValidate
      className="flex flex-col gap-5 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        const edit = {
          role: profile.role,
          home_page: homePage,
          daily_update_required: daily,
          capacity_points_per_week: toInt(capacity),
          default_kpi_codes: kpiCodes,
          get_started_steps: steps,
          joiner_items: items,
        };
        const problem = profileProblem(
          edit,
          kpis.map((kpi) => kpi.code),
        );
        if (problem) {
          setMessage({ tone: "error", text: problem });
          return;
        }
        startTransition(async () => {
          const result = await answerOr(
            saveRoleProfile(edit, filled.start),
            asMessage,
            "harmless",
          );
          setStale(!result.ok && result.stale === true);
          if (result.ok) {
            filled.stored(result.stored);
            setMessage({
              tone: "ok",
              text: `${roleName} profile saved. It applies to the next person who joins or moves into the role.`,
            });
            router.refresh();
          } else {
            setMessage({ tone: "error", text: result.message });
          }
        });
      }}
    >
      <section
        aria-labelledby="rp-basics"
        className="bg-card flex flex-col gap-4 rounded-xl border p-4"
      >
        <h2 id="rp-basics" className="text-base font-semibold">
          {roleName}: home and defaults
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.home} className="font-medium">
              Home layout
            </label>
            <select
              id={ids.home}
              value={homePage}
              disabled={!editsHome(access)}
              aria-describedby={
                !editsHome(access) ? `${ids.home}-hint` : undefined
              }
              onChange={(event) => setHomePage(event.target.value)}
              className={field}
            >
              {HOME_PAGES.some((page) => page.value === homePage) ? null : (
                <option value={homePage}>
                  The role&apos;s own layout ({homePage})
                </option>
              )}
              {HOME_PAGES.map((page) => (
                <option key={page.value} value={page.value}>
                  {page.label}
                </option>
              ))}
            </select>
            {!editsHome(access) ? (
              <span
                id={`${ids.home}-hint`}
                className="text-muted-foreground text-xs"
              >
                Set by the Portal Admin.
              </span>
            ) : null}
          </div>
          {writesDailyUpdates(profile.role) ? (
            <label htmlFor={ids.daily} className="flex items-center gap-2 pt-6">
              <input
                id={ids.daily}
                type="checkbox"
                checked={daily}
                disabled={!setup}
                onChange={(event) => setDaily(event.target.checked)}
                className="size-4"
              />
              <span className="font-medium">Daily update required</span>
            </label>
          ) : (
            <p className="pt-6">This role writes no daily updates.</p>
          )}
          <label htmlFor={ids.capacity} className="flex flex-col gap-1">
            <span className="font-medium">Capacity (points a week)</span>
            <input
              id={ids.capacity}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_CAPACITY}
              value={capacity}
              disabled={!setup}
              onChange={(event) => setCapacity(event.target.value)}
              className={field}
            />
          </label>
        </div>
      </section>

      <section
        aria-labelledby="rp-kpis"
        className="bg-card flex flex-col gap-3 rounded-xl border p-4"
      >
        <h2 id="rp-kpis" className="text-base font-semibold">
          KPI scorecard
        </h2>
        <p className="text-muted-foreground -mt-1">
          {profile.role === "team_lead"
            ? "A Team Lead also gets their department's scorecard, added by department."
            : "Targets are set later by the manager; until then the KPIs show as tracking only."}
        </p>
        {setup && !kpisEditable ? (
          <p className="text-muted-foreground" data-kpis-readonly="">
            The Founder or the Business Head chooses the KPIs on a role&apos;s
            scorecard.
          </p>
        ) : null}
        {kpiChoices.length === 0 ? (
          <p className="text-muted-foreground" data-empty="">
            No KPIs are defined for this role.
          </p>
        ) : (
          <fieldset
            className="grid gap-2 sm:grid-cols-2"
            disabled={!kpisEditable}
          >
            <legend className="sr-only">
              KPIs on the {roleName} scorecard
            </legend>
            {kpiChoices.map((kpi) => (
              <label key={kpi.code} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={kpiCodes.includes(kpi.code)}
                  onChange={(event) =>
                    setKpiCodes((codes) =>
                      event.target.checked
                        ? [...codes, kpi.code]
                        : codes.filter((code) => code !== kpi.code),
                    )
                  }
                />
                <span>
                  <span className="font-mono text-xs">{kpi.code}</span>{" "}
                  {kpi.name}
                </span>
              </label>
            ))}
          </fieldset>
        )}
      </section>

      <section
        aria-labelledby="rp-steps"
        className="bg-card flex flex-col gap-3 rounded-xl border p-4"
      >
        <h2 id="rp-steps" className="text-base font-semibold">
          Get-started steps
        </h2>
        <p className="text-muted-foreground -mt-1">
          Shown on the person&apos;s home page from their first sign-in. Due
          days count their working days from then. The first daily update,
          notifications and policies steps tick themselves.
        </p>
        {steps.length === 0 ? (
          <p className="text-muted-foreground" data-empty="">
            No steps yet.
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {steps.map((step, index) => {
              const n = index + 1;
              return (
                <li
                  key={index}
                  className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[8rem_1fr_10rem_auto_5rem_auto] sm:items-end"
                >
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Code</span>
                    <input
                      aria-label={`Step ${n} code`}
                      value={step.code}
                      disabled={!setup}
                      onChange={(event) =>
                        editStep(index, { code: event.target.value })
                      }
                      className={`${field} font-mono text-xs`}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Label</span>
                    <input
                      aria-label={`Step ${n} label`}
                      value={step.label}
                      maxLength={200}
                      disabled={!setup}
                      onChange={(event) =>
                        editStep(index, { label: event.target.value })
                      }
                      className={field}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Page</span>
                    <input
                      aria-label={`Step ${n} page`}
                      value={step.link_path}
                      disabled={!setup}
                      onChange={(event) =>
                        editStep(index, { link_path: event.target.value })
                      }
                      className={`${field} font-mono text-xs`}
                    />
                  </label>
                  <label className="flex items-center gap-2 pb-2">
                    <input
                      type="checkbox"
                      aria-label={`Step ${n} required`}
                      checked={step.required}
                      disabled={!setup}
                      onChange={(event) =>
                        editStep(index, { required: event.target.checked })
                      }
                      className="size-4"
                    />
                    <span className="text-xs font-medium">Required</span>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Due days</span>
                    <input
                      aria-label={`Step ${n} due working days`}
                      type="number"
                      min={0}
                      max={MAX_DUE_DAYS}
                      value={
                        Number.isNaN(step.due_working_days)
                          ? ""
                          : step.due_working_days
                      }
                      disabled={!setup}
                      onChange={(event) =>
                        editStep(index, {
                          due_working_days: toInt(event.target.value),
                        })
                      }
                      className={field}
                    />
                  </label>
                  {setup ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove step ${n}`}
                      onClick={() =>
                        setSteps((list) => list.filter((_, i) => i !== index))
                      }
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
        {setup ? (
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={steps.length >= MAX_STEPS}
            onClick={() =>
              setSteps((list) => [
                ...list,
                {
                  code: "",
                  label: "",
                  link_path: "/",
                  required: false,
                  due_working_days: 1,
                },
              ])
            }
          >
            <Plus aria-hidden="true" />
            Add step
          </Button>
        ) : null}
      </section>

      <section
        aria-labelledby="rp-items"
        className="bg-card flex flex-col gap-3 rounded-xl border p-4"
      >
        <h2 id="rp-items" className="text-base font-semibold">
          Joiner checklist
        </h2>
        <p className="text-muted-foreground -mt-1">
          Made for HR, IT and the manager when someone joins in this role. Due
          days count working days from the joining date. Role items are also
          added when someone moves into the role.
        </p>
        {items.length === 0 ? (
          <p className="text-muted-foreground" data-empty="">
            No checklist items yet.
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {items.map((item, index) => {
              const n = index + 1;
              return (
                <li
                  key={index}
                  className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_8rem_11rem_5rem_auto] sm:items-end"
                >
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Item</span>
                    <input
                      aria-label={`Checklist item ${n}`}
                      value={item.item}
                      maxLength={200}
                      disabled={!setup}
                      onChange={(event) =>
                        editItem(index, { item: event.target.value })
                      }
                      className={field}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Category</span>
                    <select
                      aria-label={`Checklist item ${n} category`}
                      value={item.category}
                      disabled={!setup}
                      onChange={(event) =>
                        editItem(index, {
                          category: event.target
                            .value as JoinerItem["category"],
                        })
                      }
                      className={field}
                    >
                      {JOINER_CATEGORIES.map((category) => (
                        <option key={category.value} value={category.value}>
                          {category.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Owner</span>
                    <select
                      aria-label={`Checklist item ${n} owner`}
                      value={item.owner}
                      disabled={!setup}
                      onChange={(event) =>
                        editItem(index, { owner: event.target.value })
                      }
                      className={field}
                    >
                      {OWNER_CODES.map((code) => (
                        <option key={code} value={code}>
                          {ownerLabel(code, roleLabel)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-medium">Due days</span>
                    <input
                      aria-label={`Checklist item ${n} due working days`}
                      type="number"
                      min={0}
                      max={MAX_DUE_DAYS}
                      value={
                        Number.isNaN(item.due_working_days)
                          ? ""
                          : item.due_working_days
                      }
                      disabled={!setup}
                      onChange={(event) =>
                        editItem(index, {
                          due_working_days: toInt(event.target.value),
                        })
                      }
                      className={field}
                    />
                  </label>
                  {setup ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove checklist item ${n}`}
                      onClick={() =>
                        setItems((list) => list.filter((_, i) => i !== index))
                      }
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        )}
        {setup ? (
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={items.length >= MAX_ITEMS}
            onClick={() =>
              setItems((list) => [
                ...list,
                {
                  item: "",
                  category: "hr",
                  owner: "hr",
                  due_working_days: 1,
                },
              ])
            }
          >
            <Plus aria-hidden="true" />
            Add item
          </Button>
        ) : null}
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          <Save aria-hidden="true" />
          {busy ? "Saving" : `Save ${roleName} profile`}
        </Button>
        <p
          role="status"
          aria-live="polite"
          className={
            message?.tone === "error"
              ? "text-destructive"
              : "text-muted-foreground"
          }
        >
          {message?.text ?? ""}
        </p>
      </div>
      <FilledNotice filled={filled} state={{ stale }} />
    </form>
  );
}
