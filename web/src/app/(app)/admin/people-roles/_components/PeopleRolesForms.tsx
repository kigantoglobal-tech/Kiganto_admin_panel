"use client";

import { useActionState } from "react";
import type { PeopleFormState } from "@/app/(app)/people/actions";
import {
  FilledNotice,
  useFilled,
  useFilledAction,
} from "@/app/(app)/people/_components/Filled";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { type AppRole, roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { useSaidAction } from "@/app/(app)/people/_components/useSaidAction";
import { keepTyped } from "@/lib/keep-typed";
import { endGrant, giveRemit, saveExit, savePlace } from "../actions";
import { placeValue, type Unit } from "../_lib/model";

const FORM = "flex max-w-xl flex-col gap-4";

function Message({ state }: { state: PeopleFormState }) {
  if (state.error)
    return (
      <p role="alert" className="text-status-critical text-sm break-words">
        {state.error}
      </p>
    );
  if (state.saved)
    return (
      <p role="status" className="text-status-ok text-sm">
        {state.message ?? "Saved."}
      </p>
    );
  return null;
}

export interface PlaceNow {
  role: AppRole;
  unit_id: string;
  department_id: string | null;
  manager_id: string | null;
}

/** Role, unit with department, and manager, saved together. */
export function PlaceForm({
  id,
  current,
  roles,
  units,
  managers,
  fixed,
  hrWaits = false,
}: {
  id: string;
  current: PlaceNow;
  roles: readonly AppRole[];
  units: readonly Unit[];
  managers: readonly { id: string; name: string }[];
  /** What the reader may not change for this person. */
  fixed: { place: boolean; manager: boolean };
  /** The Founder approves whoever the reader makes HR. */
  hrWaits?: boolean;
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(savePlace, filled);
  const v = state.values ?? {};
  const f = state.fields ?? {};
  const was = filled.start;
  const place = placeValue(was.unit_id, was.department_id);
  return (
    <form
      action={action}
      className={FORM}
      aria-label="Role, department and manager"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="was" value={JSON.stringify(was)} />
      {fixed.place ? <input type="hidden" name="place" value={place} /> : null}
      {fixed.manager ? (
        <input type="hidden" name="manager_id" value={was.manager_id ?? ""} />
      ) : null}
      <div key={filled.round} className="flex flex-col gap-4">
        <Field
          id="place-role"
          label="Role"
          error={f.role}
          hint={
            roles.length === 1
              ? "Only the Business Head or the Founder changes this role."
              : hrWaits
                ? "Their access, home page, KPIs and get-started steps follow the role at once. HR is different: the Founder approves it first, and until then they keep the role they have."
                : "Their access, home page, KPIs and get-started steps follow the role at once."
          }
        >
          <FormSelect
            id="place-role"
            name="role"
            defaultValue={v.role ?? was.role}
            className={INPUT}
          >
            {(roles.includes(was.role) ? roles : [was.role, ...roles]).map(
              (role) => (
                <option key={role} value={role}>
                  {roleLabel(role)}
                </option>
              ),
            )}
          </FormSelect>
        </Field>
        {fixed.place ? (
          <p className="text-sm">
            The Business Head or the Founder moves a Team Lead or the head of a
            unit to another place.
          </p>
        ) : (
          <Field
            id="place-place"
            label="Unit and department"
            error={f.place}
            hint="A Team Lead and an employee need a department."
          >
            <FormSelect
              id="place-place"
              name="place"
              defaultValue={v.place ?? place}
              className={INPUT}
            >
              {units.map((unit) => (
                <optgroup key={unit.id} label={unit.name}>
                  {unit.departments.map((d) => (
                    <option key={d.id} value={placeValue(unit.id, d.id)}>
                      {`${d.name} (${unit.name})`}
                    </option>
                  ))}
                  <option value={placeValue(unit.id, null)}>
                    {`${unit.name}, no department`}
                  </option>
                </optgroup>
              ))}
            </FormSelect>
          </Field>
        )}
        {fixed.manager ? (
          <p className="text-sm">
            The Business Head or the Founder changes who this person reports to.
          </p>
        ) : (
          <Field
            id="place-manager"
            label="Manager"
            error={f.manager_id}
            hint="Leave and access requests that wait go to the new manager."
          >
            <FormSelect
              id="place-manager"
              name="manager_id"
              defaultValue={v.manager_id ?? was.manager_id ?? ""}
              className={INPUT}
            >
              <option value="">No manager</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </FormSelect>
          </Field>
        )}
      </div>
      <Message state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" disabled={pending || filled.loading}>
          {pending ? "Saving" : "Save role and place"}
        </Button>
      </div>
    </form>
  );
}

export interface ExitNow {
  exit_on: string | null;
  employment_status: string;
}

/** The last working day, leaving now, and taking either back. */
export function ExitForm({
  id,
  name,
  current,
  work,
  bringsBack = true,
}: {
  id: string;
  name: string;
  current: ExitNow;
  /** False: only the Business Head or the Founder takes an exit back. */
  bringsBack?: boolean;
  /** What is still with them: "3 tasks, 1 brand", or empty. */
  work: string;
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(saveExit, filled);
  const v = state.values ?? {};
  const was = filled.start;
  const gone = was.employment_status === "exited";
  const set = was.exit_on !== null || gone;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm">
        {gone
          ? `${name} has left${was.exit_on ? `, last working day ${formatDate(was.exit_on)}` : ""}. They cannot sign in.`
          : was.exit_on
            ? `Last working day ${formatDate(was.exit_on)}. Access ends by itself after it.`
            : "No last working day is set."}
        {gone && !bringsBack
          ? " Only the Business Head or the Founder brings them back in this role."
          : ""}
      </p>
      <form
        action={action}
        className={FORM}
        aria-label={
          set ? "Change the last working day" : "Set the last working day"
        }
      >
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="was" value={JSON.stringify(was)} />
        <div key={filled.round} className="flex flex-col gap-4">
          <Field
            id="exit-day"
            label="Last working day"
            error={state.fields?.exit_on}
          >
            <input
              id="exit-day"
              name="exit_on"
              type="date"
              defaultValue={v.exit_on ?? was.exit_on ?? ""}
              className={INPUT}
            />
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="left"
              className="mt-0.5 size-4 shrink-0"
              defaultChecked={state.values ? v.left === "on" : gone}
            />
            <span>
              They have already left: end their access now
              <span className="text-muted-foreground block text-xs">
                They are signed out at once and cannot sign in again. Without a
                day, today is their last.
              </span>
            </span>
          </label>
          {work ? (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="confirmed"
                className="mt-0.5 size-4 shrink-0"
                defaultChecked={v.confirmed === "on"}
              />
              <span className="min-w-0 break-words">
                {`I know that this is still with ${name}: ${work}`}
              </span>
            </label>
          ) : null}
        </div>
        <Message state={state} />
        <FilledNotice filled={filled} state={state} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={pending || filled.loading}>
            {pending ? "Saving" : "Save the last day"}
          </Button>
          {set && (!gone || bringsBack) ? (
            <Button
              type="submit"
              variant="outline"
              name="back"
              value="yes"
              disabled={pending || filled.loading}
            >
              {gone ? "They work here again" : "They are staying"}
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

export function EndGrantButton({ id, what }: { id: string; what: string }) {
  const [state, action, pending] = useSaidAction(
    endGrant,
    () => `Access to ${what} ended.`,
  );
  return (
    <form action={action} aria-label={`End access to ${what}`}>
      <input type="hidden" name="id" value={id} />
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`${pending ? "Ending" : "End"} access to ${what}`}
      >
        {pending ? "Ending" : "End"}
      </Button>
      <Message state={state} />
    </form>
  );
}

/** What an Operations Head does not oversee by role: Management, Shared functions, or a department of theirs. */
export function RemitForm({
  id,
  units,
}: {
  id: string;
  units: readonly Unit[];
}) {
  const [state, action, pending] = useActionState(
    keepTyped(giveRemit, "harmless"),
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form action={action} className={FORM} aria-label="Give more to oversee">
      <input type="hidden" name="id" value={id} />
      <Field id="remit-scope" label="Unit or department" error={f.scope}>
        <FormSelect
          id="remit-scope"
          name="scope"
          defaultValue={v.scope ?? ""}
          className={INPUT}
        >
          <option value="">Choose what to oversee</option>
          {units.map((unit) => (
            <optgroup key={unit.id} label={unit.name}>
              <option value={`unit:${unit.id}`}>
                {`${unit.name}, the whole unit`}
              </option>
              {unit.departments.map((d) => (
                <option key={d.id} value={`department:${d.id}`}>
                  {`${d.name} (${unit.name})`}
                </option>
              ))}
            </optgroup>
          ))}
        </FormSelect>
      </Field>
      <Field id="remit-reason" label="Why" error={f.reason}>
        <input
          id="remit-reason"
          name="reason"
          maxLength={500}
          defaultValue={v.reason ?? ""}
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Give it"}
        </Button>
      </div>
    </form>
  );
}
