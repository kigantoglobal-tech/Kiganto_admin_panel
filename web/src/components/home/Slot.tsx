import { type ReactNode, Suspense } from "react";

/**
 * The place of one section (P4-T10): it loads on its own, so a slow one never
 * holds back the rest of the home. Until then it says so.
 */
export function Slot({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div
          data-home-loading=""
          className="bg-card text-muted-foreground rounded-xl border p-4 text-sm"
        >
          Loading this part of your home…
        </div>
      }
    >
      {children}
    </Suspense>
  );
}
