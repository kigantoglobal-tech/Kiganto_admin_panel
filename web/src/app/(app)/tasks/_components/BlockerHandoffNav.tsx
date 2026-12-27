import Link from "next/link";
import { cn } from "@/lib/utils";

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
    <nav aria-label="Work registers" className="flex flex-wrap gap-2 text-sm">
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={link.href === current ? "page" : undefined}
          className={cn(
            "h-8 rounded-full border px-3 leading-8",
            link.href === current
              ? "bg-selected text-link border-transparent font-medium"
              : "hover:bg-muted",
          )}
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
      className={cn(
        "h-8 rounded-full border px-3 text-sm leading-8",
        active
          ? "bg-selected text-link border-transparent font-medium"
          : "hover:bg-muted",
      )}
    >
      {children}
    </Link>
  );
}
