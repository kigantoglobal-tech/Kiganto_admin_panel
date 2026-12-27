"use client";

import { ErrorState } from "@/components/data/ErrorState";

/**
 * A page inside the shell failed: the shell stays, the page shows the shared
 * error state with Try again. The error itself is not shown (G-06).
 */
export default function AppError({
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return <ErrorState retry={retry} />;
}
