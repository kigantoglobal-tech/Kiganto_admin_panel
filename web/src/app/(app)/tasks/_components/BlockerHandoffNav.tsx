import Link from "next/link";
import { pillClass } from "@/components/data/pill";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import type { AppRole } from "@/lib/enums";
import { handoffsAccess, tasksAccess } from "../_lib/access";

export type WorkPage =
  "/tasks" | "/tasks?tab=templates" | "/handoffs" | "/blockers";

/** The work registers next to each other (docs/02 F8, F9): the ones the role opens. */
export function BlockerHandoffNav({
  role,
  current,
}: {
  role: AppRole;
  current: WorkPage;
}) {
  const links: { href: WorkPage; label: string }[] = [
    { href: "/tasks", label: "Tasks" },
    ...(tasksAccess(role) === "own"
      ? []
      : [{ href: "/tasks?tab=templates", label: "Recurring work" } as const]),
    ...(handoffsAccess(role)
      ? ([
          { href: "/handoffs", label: "Handoffs" },
          { href: "/blockers", label: "Blockers" },
        ] as const)
      : []),
  ];
  if (links.length === 1) return null;
  return (
    <nav aria-label="Work registers" className="flex flex-wrap gap-1">
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={link.href === current ? "page" : undefined}
          className={pillClass(link.href === current)}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

/** The line over the title of these pages: the registers on the left, the remarks of the page on the right. */
export function WorkBar({
  role,
  current,
  pageKey,
}: {
  role: AppRole;
  current: WorkPage;
  /** Handoffs and blockers have no remarks of their own page. */
  pageKey?: string;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <BlockerHandoffNav role={role} current={current} />
      {pageKey ? (
        <PageRemarksBar pageKey={pageKey} className="sm:ml-auto" />
      ) : null}
    </div>
  );
}

/** A filter chip that is a link (filters live in the URL, docs/09 §3). */
export function FilterLink({
  href,
  active,
  scroll,
  children,
}: {
  href: string;
  active: boolean;
  /** false: the page stays where it is, for filters further down on it. */
  scroll?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={scroll}
      aria-current={active ? "true" : undefined}
      className={pillClass(active)}
    >
      {children}
    </Link>
  );
}
