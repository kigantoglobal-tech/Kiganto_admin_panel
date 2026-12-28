import Link from "next/link";
import { pillClass } from "@/components/data/pill";

const LINKS = [
  { href: "/tasks", label: "Tasks" },
  { href: "/handoffs", label: "Handoffs" },
  { href: "/blockers", label: "Blockers" },
] as const;

/** The work registers next to each other (docs/02 F8, F9): tasks, handoffs, blockers. */
export function BlockerHandoffNav({
  current,
}: {
  current: "/tasks" | "/handoffs" | "/blockers";
}) {
  return (
    <nav aria-label="Work registers" className="flex flex-wrap gap-1">
      {LINKS.map((link) => (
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

/** A filter chip that is a link (filters live in the URL, docs/09 §3). */
export function FilterLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={pillClass(active)}
    >
      {children}
    </Link>
  );
}
