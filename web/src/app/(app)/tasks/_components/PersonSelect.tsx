"use client";

import { type ComponentProps, useState } from "react";
import { FormSelect } from "@/components/forms/FormSelect";
import type { Option, PersonOption } from "../_lib/data";
import { INPUT } from "./fieldStyle";

/** From so many people on there is a field to find one. */
const FIND_FROM = 10;

/**
 * Who does the task: everybody the person can see, each under the name of
 * their department, with a field that shortens the list by a name or a
 * department. Whoever is chosen stays in the list, so finding never changes
 * what the form sends.
 */
export function PersonSelect({
  people,
  departments,
  none,
  defaultValue,
  onChoose,
  ...select
}: {
  people: readonly PersonOption[];
  departments: readonly Option[];
  /** The first line, for nobody. */
  none?: string;
  defaultValue: string;
  onChoose?: (person: PersonOption | null) => void;
} & Omit<
  ComponentProps<"select">,
  "value" | "defaultValue" | "onChange" | "className" | "children"
>) {
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState<{ from: string; id: string } | null>(
    null,
  );
  // A new default is another start: the select below is made anew with it.
  const chosen = picked?.from === defaultValue ? picked.id : defaultValue;
  const wanted = find.trim().toLowerCase();
  const nameOf = new Map(departments.map((d) => [d.id, d.label]));
  const group = (person: PersonOption) =>
    nameOf.get(person.departmentId ?? "") ?? "";
  const matches = (person: PersonOption) =>
    `${person.label} ${group(person)}`.toLowerCase().includes(wanted);
  const found = people.filter(matches);
  const shown = people.filter(
    (person) => person.id === chosen || matches(person),
  );
  const groups = [
    ...departments.map((d) => ({
      label: d.label,
      people: shown.filter((person) => group(person) === d.label),
    })),
    { label: "", people: shown.filter((person) => group(person) === "") },
  ].filter((entry) => entry.people.length > 0);
  const option = (person: PersonOption) => (
    <option key={person.id} value={person.id}>
      {person.label}
    </option>
  );
  return (
    <>
      {people.length >= FIND_FROM ? (
        <>
          <input
            type="search"
            value={find}
            onChange={(event) => setFind(event.target.value)}
            // Enter looks here, and does not send the form.
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
            placeholder="Find by name or department"
            aria-label="Find by name or department"
            aria-controls={select.id}
            autoComplete="off"
            className={INPUT}
          />
          <p
            role="status"
            className="text-muted-foreground text-xs empty:hidden"
          >
            {wanted === ""
              ? ""
              : found.length === 0
                ? "Nobody has this in their name or department."
                : `${found.length} ${found.length === 1 ? "person" : "people"} in the list below.`}
          </p>
        </>
      ) : null}
      <FormSelect
        {...select}
        defaultValue={defaultValue}
        className={INPUT}
        onChange={(event) => {
          const id = event.target.value;
          setPicked({ from: defaultValue, id });
          onChoose?.(people.find((person) => person.id === id) ?? null);
        }}
      >
        {none ? <option value="">{none}</option> : null}
        {groups.map((entry) =>
          entry.label ? (
            <optgroup key={entry.label} label={entry.label}>
              {entry.people.map(option)}
            </optgroup>
          ) : (
            entry.people.map(option)
          ),
        )}
      </FormSelect>
    </>
  );
}
