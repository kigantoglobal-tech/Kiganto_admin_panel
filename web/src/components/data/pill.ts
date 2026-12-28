import { cn } from "@/lib/utils";

/** A tab or a quick filter (docs/09 §1): 32 px, plain grey text, the current one a filled pill. No "use client": server pages call it. */
export function pillClass(active = false, className?: string): string {
  return cn(
    "inline-flex min-h-8 items-center rounded-full border px-3 text-[13px] font-medium transition-colors pointer-coarse:min-h-11",
    active
      ? "bg-accent border-input text-foreground"
      : "text-muted-foreground hover:bg-accent hover:text-foreground border-transparent",
    className,
  );
}
