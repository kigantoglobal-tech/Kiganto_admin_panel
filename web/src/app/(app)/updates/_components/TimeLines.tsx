"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import {
  dayTotal,
  type LineDraft,
  lineName,
  pickOf,
  taskLabel,
  type TimeChoices,
  type TimeLine,
  toDrafts,
} from "../_lib/lines";

const FIELD = `${INPUT} w-full`;

/**
 * The optional time lines of my daily update: a task or a client, and the
 * hours. The tasks I moved that day are one tap away. The lines go with the
 * form as one hidden value, so they are saved with the update or not at all.
 */
export function TimeLines({
  stored,
  choices,
  errors,
}: {
  stored: readonly TimeLine[];
  choices: TimeChoices;
  errors: Readonly<Record<string, string>>;
}) {
  const [lines, setLines] = useState<LineDraft[]>(() => toDrafts(stored));
  const added = useRef(0);
  const box = useRef<HTMLFieldSetElement>(null);
  // Where the focus goes once the list has changed.
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (!next.current) return;
    box.current?.querySelector<HTMLElement>(`[id="${next.current}"]`)?.focus();
    next.current = null;
  }, [lines]);

  const add = (pick: string) => {
    const key = `new-${(added.current += 1)}`;
    next.current = pick ? `du-hours-${key}` : `du-pick-${key}`;
    setLines((was) => [...was, { key, pick, hours: "" }]);
  };
  const change = (key: string, part: Partial<LineDraft>) =>
    setLines((was) =>
      was.map((line) => (line.key === key ? { ...line, ...part } : line)),
    );
  const remove = (key: string) => {
    next.current = "du-add-line";
    setLines((was) => was.filter((line) => line.key !== key));
  };

  // As they were when the lines were filled in: a refresh must not take away the choice a line shows.
  const [{ tasks, brands }] = useState(choices);
  if (tasks.length + brands.length + lines.length === 0)
    return <input type="hidden" name="lines" value="[]" />;

  const moved = tasks.filter((task) => task.moved);
  const open = tasks.filter((task) => !task.moved);
  const offered = new Set([
    ...tasks.map((task) => `task:${task.id}`),
    ...brands.map((brand) => `brand:${brand.id}`),
  ]);
  const kept = stored.filter((line) => !offered.has(pickOf(line)));
  const quick = moved
    .filter((task) => !lines.some((line) => line.pick === `task:${task.id}`))
    .slice(0, 5);
  const total = dayTotal(lines);

  return (
    <fieldset
      ref={box}
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-3"
      aria-describedby="du-lines-hint"
    >
      <legend className="px-1 text-sm font-medium">
        Time per task or client (optional)
      </legend>
      <p id="du-lines-hint" className="text-muted-foreground text-xs">
        Hours as a number, for example 1.5. The client&apos;s Account Manager
        sees the lines of that client, never the rest of your update.
      </p>
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      {lines.length > 0 ? (
        <ul className="flex flex-col gap-3" aria-label="Time lines">
          {lines.map((line, index) => {
            const error = errors[`lines.${line.key}`];
            const errorId = `du-line-error-${line.key}`;
            const invalid = error
              ? { "aria-invalid": true as const, "aria-describedby": errorId }
              : {};
            const of = <span className="sr-only"> of line {index + 1}</span>;
            return (
              <li
                key={line.key}
                className="relative flex flex-wrap items-end gap-2"
              >
                <div className="flex w-full min-w-0 flex-col gap-1 sm:w-auto sm:flex-1">
                  <label
                    htmlFor={`du-pick-${line.key}`}
                    className="text-xs font-medium"
                  >
                    Task or client{of}
                  </label>
                  <select
                    id={`du-pick-${line.key}`}
                    value={line.pick}
                    onChange={(event) =>
                      change(line.key, { pick: event.target.value })
                    }
                    className={FIELD}
                    {...invalid}
                  >
                    <option value="">Choose a task or a client</option>
                    {kept.length > 0 ? (
                      <optgroup label="In this update">
                        {kept.map((item) => (
                          <option key={item.id} value={pickOf(item)}>
                            {lineName(item)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {moved.length > 0 ? (
                      <optgroup label="Tasks you moved that day">
                        {moved.map((task) => (
                          <option key={task.id} value={`task:${task.id}`}>
                            {taskLabel(task)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {open.length > 0 ? (
                      <optgroup label="Your open tasks">
                        {open.map((task) => (
                          <option key={task.id} value={`task:${task.id}`}>
                            {taskLabel(task)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {brands.length > 0 ? (
                      <optgroup label="Clients, without a task">
                        {brands.map((brand) => (
                          <option key={brand.id} value={`brand:${brand.id}`}>
                            {brand.name}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </select>
                </div>
                <div className="flex w-24 flex-col gap-1">
                  <label
                    htmlFor={`du-hours-${line.key}`}
                    className="text-xs font-medium"
                  >
                    Hours{of}
                  </label>
                  <input
                    id={`du-hours-${line.key}`}
                    inputMode="decimal"
                    autoComplete="off"
                    maxLength={6}
                    value={line.hours}
                    onChange={(event) =>
                      change(line.key, { hours: event.target.value })
                    }
                    className={FIELD}
                    {...invalid}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-10"
                  aria-label={`Take off line ${index + 1}`}
                  onClick={() => remove(line.key)}
                >
                  <X aria-hidden="true" />
                  Take off
                </Button>
                {error ? (
                  <p
                    id={errorId}
                    className="text-status-critical w-full text-sm"
                  >
                    {error}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {quick.map((task) => (
          <Button
            key={task.id}
            type="button"
            variant="outline"
            className="h-10 max-w-full min-w-0"
            onClick={() => add(`task:${task.id}`)}
          >
            <Plus aria-hidden="true" />
            <span className="truncate">
              {task.key} · {task.title}
            </span>
          </Button>
        ))}
        <Button
          id="du-add-line"
          type="button"
          variant="outline"
          className="h-10"
          onClick={() => add("")}
        >
          <Plus aria-hidden="true" />
          Add a line
        </Button>
      </div>
      {total ? (
        <p className="text-muted-foreground text-sm" data-lines-total="">
          {total} in all
        </p>
      ) : null}
      {errors.lines ? (
        <p className="text-status-critical text-sm">{errors.lines}</p>
      ) : null}
    </fieldset>
  );
}
