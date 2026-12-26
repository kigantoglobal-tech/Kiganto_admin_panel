import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

/** An error on the sign-in page: an icon and words, never colour alone (docs/09 §1). */
export function LoginAlert({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="border-destructive/40 bg-destructive/5 text-foreground flex items-start gap-2 rounded-lg border px-3 py-2 text-sm"
    >
      <CircleAlert
        aria-hidden="true"
        className="text-destructive mt-0.5 size-4 shrink-0"
      />
      <span>{children}</span>
    </p>
  );
}
