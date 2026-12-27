"use client";

import { RotateCw, TriangleExclamationPoint } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface ErrorStateProps {
  title?: string;
  description?: string;
  /** What Retry does. By default the page asks the server again. */
  retry?: () => void;
  className?: string;
}

/**
 * The shared error state (docs/09 §5): a plain message and Retry, never a
 * stack trace or a database message (G-06, no silent failures).
 */
export function ErrorState({
  title = "Something went wrong",
  description = "This part of Kiganto OS could not be loaded. What was saved before is not lost, but text on this page that was not saved may be. Try again in a moment.",
  retry,
  className,
}: ErrorStateProps) {
  const router = useRouter();
  return (
    <div
      role="alert"
      className={cn(
        "bg-card text-card-foreground mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-xl border p-6 text-center shadow-sm sm:p-8",
        className,
      )}
    >
      <span className="text-status-critical flex size-11 items-center justify-center rounded-full border">
        <TriangleExclamationPoint aria-hidden="true" className="size-5" />
      </span>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted-foreground text-sm">{description}</p>
      <Button
        type="button"
        variant="outline"
        className="mt-1"
        onClick={() => (retry ? retry() : router.refresh())}
      >
        <RotateCw aria-hidden="true" />
        Try again
      </Button>
    </div>
  );
}
