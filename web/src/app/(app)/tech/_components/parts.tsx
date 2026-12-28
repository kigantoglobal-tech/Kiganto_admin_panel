import Link from "next/link";
import type { ReactNode } from "react";
import { type Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import type { ProjectRef } from "../_lib/data";
import { KIND_ONE, type RecordKind, techPlace } from "../_lib/model";

export const LINK = "text-link underline-offset-4 hover:underline";

export function projectHref(code: string): string {
  return `/tech/projects/${encodeURIComponent(code)}`;
}

/**
 * The remarks of a defect, release, incident, evaluation or milestone. They
 * are not a remark record of their own (spec threads.record_type), so they
 * sit on the project, anchored to the row, as blockers and handoffs do: the
 * same people read both.
 */
export function RecordBadge({
  kind,
  id,
  project,
  label,
}: {
  kind: RecordKind | "milestones";
  id: string;
  project: ProjectRef;
  label: string;
}) {
  const branch = techPlace(project.unit?.code);
  return (
    <ThreadBadge
      recordType="project"
      recordId={project.id}
      anchor={`${kind === "milestones" ? "milestone" : KIND_ONE[kind]}:${id}`}
      label={label}
      place={`${project.code} · ${branch.name}`}
      startPageKey={branch.key}
      goTo={
        kind === "milestones"
          ? projectHref(project.code)
          : `/tech/${kind}/${id}`
      }
    />
  );
}

export function ProjectLink({ project }: { project: ProjectRef }) {
  return (
    <Link href={projectHref(project.code)} className={LINK}>
      <span className="tabular-nums">{project.code}</span> {project.name}
    </Link>
  );
}

export function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

export function Section({
  id,
  title,
  actions,
  children,
}: {
  id: string;
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="text-base font-semibold">
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

/**
 * A wide table scrolls inside its own box, so the page never does (375 px).
 * `relative` keeps the screen-reader text of its heading in the box too: that
 * text is absolutely positioned and would widen the page otherwise.
 */
export function Table({
  label,
  head,
  children,
}: {
  label: string;
  head: readonly string[];
  children: ReactNode;
}) {
  return (
    <ScrollRegion
      label={`${label}, scrolls sideways`}
      className="rounded-xl border"
    >
      <table className="w-full text-[13px]" aria-label={label}>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {head.map((name) => (
              <th
                key={name}
                scope="col"
                className="px-3 py-2 font-medium whitespace-nowrap"
              >
                {name === "Remarks" ? (
                  <span className="sr-only">{name}</span>
                ) : (
                  name
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </ScrollRegion>
  );
}
export const CELL = "px-3 py-1.5";

export function Filter({
  name,
  label,
  all,
  options,
  value,
}: {
  name: string;
  label: string;
  all: string;
  options: readonly Option[];
  value: string | null;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={`filter-${name}`} className="text-xs font-medium">
        {label}
      </label>
      <select
        id={`filter-${name}`}
        name={name}
        defaultValue={value ?? ""}
        className={`${INPUT} max-w-60`}
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function FilterTick({
  name,
  label,
  checked,
}: {
  name: string;
  label: string;
  checked: boolean;
}) {
  return (
    <label className="flex h-9 items-center gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        value="1"
        defaultChecked={checked}
        className="size-4"
      />
      {label}
    </label>
  );
}

/** A page of this module with a title and a panel: no access, not found. */
export function TechNoAccess({
  title,
  heading,
  children,
}: {
  title: string;
  heading?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <NoAccess
        title={heading}
        actions={
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            Go to home
          </Link>
        }
      >
        {children ??
          "Kiganto AI and Kiganto Tech are for the people who deliver, manage or sell their projects. Ask your manager if you need to see one."}
      </NoAccess>
    </div>
  );
}
