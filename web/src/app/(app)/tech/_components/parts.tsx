import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { BackLink as BackToList } from "@/components/layout/BackLink";
import type { ReactNode } from "react";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Th } from "@/components/data/Table";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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

/** For an approver who may not read the value (docs/04 §6). */
export function HiddenValue() {
  return (
    <p className="max-w-xl text-sm">
      The project may have a value that you cannot see here. Your approval
      covers it too; ask the Business Head if you need to know it.
    </p>
  );
}

/** The way back to a list, above the title of a record. */
export function BackLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <BackToList href={href} className={`${LINK} w-fit text-sm`}>
      {children}
    </BackToList>
  );
}

/** A form that is not needed every day, behind a small button. */
export function Disclosure({
  label,
  about,
  children,
}: {
  label: string;
  /** For screen readers, when the page has the same label more than once. */
  about?: string;
  children: ReactNode;
}) {
  return (
    <details className="max-w-full min-w-0 text-sm open:w-full">
      <summary
        className={cn(
          buttonVariants({ variant: "outline", size: "sm" }),
          "w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden",
        )}
      >
        {label} {about ? <span className="sr-only">{about}</span> : null}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

/** Two buttons of one row, side by side on a wide screen. */
export const ROW_ACTIONS =
  "group/badge flex flex-wrap items-center gap-1.5 sm:flex-nowrap";

/** The heads of a list, "Remarks" for screen readers only. */
export function Head({ names }: { names: readonly string[] }) {
  return (
    <thead>
      <tr>
        {names.map((name) => (
          <Th key={name}>
            {name === "Remarks" ? (
              <span className="sr-only">{name}</span>
            ) : (
              name
            )}
          </Th>
        ))}
      </tr>
    </thead>
  );
}

/** A page of this module with a title and a panel: no access, not found. */
export function TechNoAccess({
  title,
  lede = "The projects of Kiganto AI and Kiganto Tech, from the proposal to live.",
  heading,
  children,
}: {
  title: string;
  lede?: string;
  heading?: string;
  children?: ReactNode;
}) {
  return (
    <Page>
      <PageHead title={title} lede={lede} />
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
    </Page>
  );
}
